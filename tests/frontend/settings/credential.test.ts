/**
 * A saved provider key as a record: what can be saved, and what may be
 * said about it (ADR-0023).
 */
import { describe, expect, it } from "vitest";

import {
  MAX_KEY_LENGTH,
  SHOW_ENDING_FROM,
  credentialWords,
  describeCredential,
  isProviderCredential,
  isRealProviderId,
  keyProblem,
  newCredential,
  tidyKey,
} from "../../../src/domain/settings/credential";

// A made-up key, built from parts so that nothing key-shaped is written
// down, even a false one (the secret scan would stop on it).
const KEY = ["sk", "CANARY", "abcdefghij", "1234"].join("-");
const AT = new Date("2026-12-13T09:00:00.000Z");

describe("a provider key as it is typed (SEC-004)", () => {
  it("loses the spaces and line ends around a pasted key, and nothing else", () => {
    expect(tidyKey(`  ${KEY}\r\n`)).toBe(KEY);
  });

  it.each([
    ["", "empty"],
    ["sk with a space", "not_a_key"],
    ["sk-line\nbreak", "not_a_key"],
    ["sk-é", "not_a_key"],
    ["sk-\u0000", "not_a_key"],
    ["k".repeat(MAX_KEY_LENGTH + 1), "too_long"],
  ])("refuses %j as %s", (key, problem) => {
    expect(keyProblem(key)).toBe(problem);
  });

  it.each([KEY, "k", "k".repeat(MAX_KEY_LENGTH), "sk-ant_api03.A/b+c="])(
    "accepts %j without asking any provider",
    (key) => {
      expect(keyProblem(key)).toBeUndefined();
    },
  );
});

describe("a provider key as a record (SEC-004)", () => {
  it("is made under a new ID each time, for the provider named", () => {
    const first = newCredential("openai", KEY, AT);
    const second = newCredential("openai", KEY, AT);

    expect(first).toEqual({
      id: first.id,
      provider: "openai",
      key: KEY,
      updatedAt: "2026-12-13T09:00:00.000Z",
    });
    expect(first.id).not.toBe(second.id);
    expect(isProviderCredential(first)).toBe(true);
  });

  it.each([
    ["nothing", null],
    ["text", KEY],
    ["no ID", { provider: "openai", key: KEY, updatedAt: "x" }],
    [
      "the stand-in as a provider",
      { id: "a", provider: "fake", key: KEY, updatedAt: "x" },
    ],
    [
      "a provider that is a property of every object",
      { id: "a", provider: "toString", key: KEY, updatedAt: "x" },
    ],
    [
      "an unknown provider",
      { id: "a", provider: "other", key: KEY, updatedAt: "x" },
    ],
    [
      "a key that could not have been saved",
      { id: "a", provider: "openai", key: "a b", updatedAt: "x" },
    ],
    ["an empty key", { id: "a", provider: "openai", key: "", updatedAt: "x" }],
    ["no time", { id: "a", provider: "openai", key: KEY }],
  ])("is not read from %s", (_label, value) => {
    expect(isProviderCredential(value)).toBe(false);
  });

  it("knows the real providers only", () => {
    expect(isRealProviderId("openai")).toBe(true);
    expect(isRealProviderId("anthropic")).toBe(true);
    expect(isRealProviderId("fake")).toBe(false);
    expect(isRealProviderId("constructor")).toBe(false);
    expect(isRealProviderId(1)).toBe(false);
  });
});

describe("what may be said about a saved key (AC-22)", () => {
  it("is the provider and the last four characters, never the key", () => {
    const label = describeCredential(newCredential("anthropic", KEY, AT));

    expect(label).toMatchObject({
      provider: "anthropic",
      name: "Anthropic",
      ending: "1234",
    });
    expect(JSON.stringify(label)).not.toContain("CANARY");
    expect(credentialWords(label)).toBe("Anthropic key ending in 1234");
  });

  it("shows none of a key too short for four characters to be a small part", () => {
    const short = "k".repeat(SHOW_ENDING_FROM - 1);
    const label = describeCredential(newCredential("openai", short, AT));

    expect(label.ending).toBeUndefined();
    expect(credentialWords(label)).toBe("OpenAI key");
    expect(
      describeCredential(
        newCredential("openai", "k".repeat(SHOW_ENDING_FROM - 4) + "wxyz", AT),
      ).ending,
    ).toBe("wxyz");
  });
});
