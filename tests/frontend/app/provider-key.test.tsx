/**
 * The provider-key form on Settings: saving, replacing and deleting the
 * person's own key, without the page ever keeping or showing it (ADR-0023).
 */
import { cleanup, screen, waitFor, within } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import adr from "../../../docs/adr/0007-ai-provider-browser-access.md?raw";
import {
  PROVIDER_DISCLOSURE,
  REAL_PROVIDERS_ACCEPTED,
  providerKeysOffered,
} from "../../../src/ai/config";
import { newCredential } from "../../../src/domain/settings/credential";
import { StorageFullError } from "../../../src/storage/errors";
import { HOW_TO_CONNECT } from "../../../src/ui/screens/settings/AiProvider";
import {
  DELETE_KEY_WARNING,
  KEY_HINT,
  KEY_CONNECTS,
  KEY_NOT_USED_HERE,
  KEY_PROBLEMS,
  KEY_STORAGE,
  SEVERAL_KEYS,
} from "../../../src/ui/screens/settings/ProviderKey";

import { renderApp, testServices, visit, type TestServices } from "./helpers";

// A made-up key, built from parts so that nothing key-shaped is written
// down, even a false one (the secret scan would stop on it).
const KEY = ["sk", "CANARY", "abcdefghij", "1234"].join("-");
const OTHER_KEY = "sk-ant-CANARY-klmnopqrst-5678";

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  visit("/");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

async function openSettings(
  services: TestServices = testServices("unlocked"),
): Promise<TestServices> {
  await renderApp("/settings", services);
  await screen.findByRole("heading", { name: "Your provider key" });
  // The saved keys are read a moment after the rest.
  await screen.findAllByRole("button", {
    name: /Save key|Replace the saved key|Delete key/,
  });
  return services;
}

function keyField(): HTMLInputElement {
  return screen.getByLabelText(/API key$/);
}

async function typeAndSave(key: string): Promise<void> {
  await userEvent.type(keyField(), key);
  await userEvent.click(
    screen.getByRole("button", { name: /Save key|Replace the saved key/ }),
  );
}

describe("the provider-key form (SEC-004, AC-22)", () => {
  it("says what the provider does with what is sent, in its fixed words, before a key is typed", async () => {
    await openSettings();

    for (const sentence of PROVIDER_DISCLOSURE.openai) {
      expect(screen.getByText(sentence)).toBeTruthy();
    }
    expect(screen.getByText(KEY_NOT_USED_HERE)).toBeTruthy();
    expect(screen.getByText(KEY_HINT)).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "terms" }).getAttribute("rel"),
    ).toBe("noopener noreferrer");

    await userEvent.click(screen.getByRole("radio", { name: "Anthropic" }));

    for (const sentence of PROVIDER_DISCLOSURE.anthropic) {
      expect(screen.getByText(sentence)).toBeTruthy();
    }
    expect(screen.queryByText(PROVIDER_DISCLOSURE.openai[1] ?? "")).toBeNull();
    expect(screen.getByLabelText("Anthropic API key")).toBeTruthy();
  });

  it("asks the browser not to remember, correct or show the key", async () => {
    await openSettings();

    const field = keyField();
    expect(field.type).toBe("password");
    expect(field.getAttribute("autocomplete")).toBe("off");
    expect(field.getAttribute("autocapitalize")).toBe("off");
  });

  it("saves a key, then shows only the provider and its last four characters", async () => {
    const services = await openSettings();

    await typeAndSave(KEY);

    expect(
      await screen.findByText("Saved: OpenAI key ending in 1234"),
    ).toBeTruthy();
    expect(screen.getByText("The key was saved.")).toBeTruthy();
    // The page no longer holds the key anywhere: not in the field, not in
    // any attribute, not in any text.
    expect(keyField().value).toBe("");
    expect(document.documentElement.outerHTML).not.toContain("CANARY");
    expect(window.location.href).not.toContain("CANARY");
    expect(
      JSON.stringify({ ...localStorage, ...sessionStorage }),
    ).not.toContain("CANARY");
    expect(await services.records.list("provider-credential")).toMatchObject([
      { provider: "openai", key: KEY },
    ]);
  });

  it("saving calls no provider and no network, and the connected provider does not change", async () => {
    const fetching = vi.spyOn(globalThis, "fetch");
    const services = await openSettings();
    const checked = vi.spyOn(services.ai, "validateConfig");
    const before = services.ai.state();

    await typeAndSave(KEY);
    await screen.findByText("Saved: OpenAI key ending in 1234");

    expect(fetching).not.toHaveBeenCalled();
    expect(checked).not.toHaveBeenCalled();
    expect(services.ai.state()).toEqual(before);
  });

  it("replaces the saved key with one for another provider, in the same record", async () => {
    const services = await openSettings();
    await typeAndSave(KEY);
    await screen.findByText("Saved: OpenAI key ending in 1234");
    const [first] = await services.records.list("provider-credential");

    await userEvent.click(screen.getByRole("radio", { name: "Anthropic" }));
    await typeAndSave(OTHER_KEY);

    expect(
      await screen.findByText("Saved: Anthropic key ending in 5678"),
    ).toBeTruthy();
    expect(screen.queryByText("Saved: OpenAI key ending in 1234")).toBeNull();
    expect(await services.records.list("provider-credential")).toMatchObject([
      { id: first?.id, provider: "anthropic", key: OTHER_KEY },
    ]);
  });

  it.each([
    ["", KEY_PROBLEMS.empty],
    ["two words", KEY_PROBLEMS.not_a_key],
    ["k".repeat(513), KEY_PROBLEMS.too_long],
  ])(
    "does not save %j, says why at the field, and keeps none of it",
    async (typed, words) => {
      const services = await openSettings();

      if (typed !== "") {
        await userEvent.type(keyField(), typed);
      }
      await userEvent.click(screen.getByRole("button", { name: "Save key" }));

      expect(await screen.findByText(words)).toBeTruthy();
      expect(keyField().getAttribute("aria-invalid")).toBe("true");
      expect(await services.records.list("provider-credential")).toEqual([]);
    },
  );

  it("empties the field even when the key could not be stored, and says what happened", async () => {
    const services = await openSettings();
    vi.spyOn(services.records, "put").mockRejectedValue(new StorageFullError());

    await typeAndSave(KEY);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Nothing was changed");
    expect(alert.textContent).toContain(KEY_STORAGE.save.full);
    // The usual storage message says what was typed is still on the page.
    // A key never is, so these words must not say so.
    expect(alert.textContent).toContain("The key was not kept on this page");
    expect(alert.textContent).not.toContain("still on this page");
    expect(keyField().value).toBe("");
    expect(document.documentElement.outerHTML).not.toContain("CANARY");
  });

  it("says what to do when the saved key cannot be deleted", async () => {
    const services = await openSettings();
    await typeAndSave(KEY);
    await screen.findByText("Saved: OpenAI key ending in 1234");
    vi.spyOn(services.records, "delete").mockRejectedValue(
      new StorageFullError(),
    );

    await userEvent.click(screen.getByRole("button", { name: /Delete/ }));
    await userEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: /Delete/,
      }),
    );

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(KEY_STORAGE.delete.full);
    expect(await services.credentials.saved()).toHaveLength(1);
  });

  it("has fixed words for every way storage can refuse a key", () => {
    for (const words of [
      ...Object.values(KEY_STORAGE.save),
      ...Object.values(KEY_STORAGE.delete),
    ]) {
      expect(words).toMatch(/^Warmly couldn't (save|delete) the key, because /);
      expect(words).not.toContain("still on this page");
    }
    expect(new Set(Object.values(KEY_STORAGE.save)).size).toBe(4);
  });

  it("deletes the key only after the person confirms, and says what deleting does not do", async () => {
    const services = await openSettings();
    await typeAndSave(KEY);
    await screen.findByText("Saved: OpenAI key ending in 1234");

    await userEvent.click(
      screen.getByRole("button", {
        name: "Delete key: OpenAI key ending in 1234",
      }),
    );
    const dialog = screen.getByRole("alertdialog");
    expect(
      within(dialog).getByText(new RegExp(DELETE_KEY_WARNING)),
    ).toBeTruthy();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Cancel" }),
    );
    expect(await services.records.list("provider-credential")).toHaveLength(1);

    await userEvent.click(
      screen.getByRole("button", {
        name: "Delete key: OpenAI key ending in 1234",
      }),
    );
    await userEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Delete key",
      }),
    );

    await waitFor(() => {
      expect(screen.queryByText("Saved: OpenAI key ending in 1234")).toBeNull();
    });
    expect(screen.getByText("The key was deleted.")).toBeTruthy();
    expect(await services.records.list("provider-credential")).toEqual([]);
    expect(screen.getByRole("button", { name: "Save key" })).toBeTruthy();
  });

  it("shows both keys when two devices each saved one, chooses neither, and offers no way to add a third", async () => {
    const services = testServices("unlocked");
    const at = new Date("2026-12-13T09:00:00.000Z");
    await services.records.put(
      "provider-credential",
      newCredential("openai", KEY, at),
    );
    await services.records.put(
      "provider-credential",
      newCredential("anthropic", OTHER_KEY, at),
    );

    await openSettings(services);

    expect(document.body.textContent).toContain(SEVERAL_KEYS);
    expect(screen.getByText("Saved: OpenAI key ending in 1234")).toBeTruthy();
    expect(
      screen.getByText("Saved: Anthropic key ending in 5678"),
    ).toBeTruthy();
    expect(screen.queryByLabelText(/API key$/)).toBeNull();
    expect(
      screen.queryByRole("button", { name: /Save key|Replace/ }),
    ).toBeNull();
  });

  it("says so when the saved key cannot be read, and shows nothing as saved", async () => {
    const services = testServices("unlocked");
    vi.spyOn(services.credentials, "saved").mockRejectedValue(new Error("x"));

    await renderApp("/settings", services);

    expect(
      (await screen.findByText(/couldn't read your saved key/)).textContent,
    ).toContain("Nothing was changed");
    expect(screen.queryByText(/^Saved:/)).toBeNull();
  });
});

describe("where the form is offered (ADR-0007)", () => {
  it("is offered by a production build now that the owner has accepted ADR-0007, with how to connect", async () => {
    vi.stubEnv("MODE", "production");

    expect(providerKeysOffered()).toBe(REAL_PROVIDERS_ACCEPTED);

    await renderApp("/settings", testServices("unlocked"));
    await screen.findByRole("heading", { name: "AI provider" });
    expect(screen.getByText(HOW_TO_CONNECT)).toBeTruthy();
    expect(await screen.findByText(KEY_CONNECTS)).toBeTruthy();
    expect(screen.queryByText(KEY_NOT_USED_HERE)).toBeNull();
    expect(
      await screen.findByRole("heading", { name: "Your provider key" }),
    ).toBeTruthy();
  });

  it("is offered by other builds, where it can be tested", () => {
    expect(providerKeysOffered()).toBe(true);
  });

  it("is switched on only together with the ADR's own status", () => {
    const status = /\*\*Status:\*\* (\w+)/.exec(adr)?.[1];

    expect(["Proposed", "Accepted"]).toContain(status);
    expect(REAL_PROVIDERS_ACCEPTED).toBe(status === "Accepted");
  });
});
