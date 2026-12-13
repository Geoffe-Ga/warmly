/**
 * A saved provider key on the "Changed in two places" screen: settled by
 * the person, and never shown (PRD SYNC-004, SYNC-005; ADR-0023).
 */
import { cleanup, screen, waitFor, within } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  newCredential,
  type ProviderCredential,
} from "../../../src/domain/settings/credential";

import { renderApp, testServices, visit, type TestServices } from "./helpers";

const AT = new Date("2026-12-13T09:00:00.000Z");
const MINE = newCredential("openai", "sk-CANARY-abcdefghij-1234", AT);
const THEIRS: ProviderCredential = {
  ...MINE,
  provider: "anthropic",
  key: "sk-ant-CANARY-klmnopqrst-5678",
};

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  visit("/");
});

afterEach(() => {
  cleanup();
});

async function parked(theirs?: ProviderCredential): Promise<TestServices> {
  const services = testServices("unlocked");
  await services.records.put("provider-credential", MINE);
  services.records.park(MINE.id, theirs, 2, "provider-credential");
  await renderApp("/sync/conflicts", services);
  return services;
}

function versionUnder(region: HTMLElement, heading: string): HTMLElement {
  return within(region)
    .getByRole("heading", { name: heading })
    .closest(".card") as HTMLElement;
}

describe("a provider key changed in two places (SYNC-004, SYNC-005, AC-22)", () => {
  it("shows each version by its provider and last four characters, never the key, and removes neither", async () => {
    const services = await parked(THEIRS);

    const region = await screen.findByRole("region", {
      name: "A provider key",
    });
    expect(
      within(region).getByText(/replaced here and on another device/),
    ).toBeTruthy();
    expect(versionUnder(region, "On this device").textContent).toContain(
      "OpenAI key ending in 1234",
    );
    expect(versionUnder(region, "On your other device").textContent).toContain(
      "Anthropic key ending in 5678",
    );
    expect(document.documentElement.outerHTML).not.toContain("CANARY");
    expect(
      await services.records.conflicts("provider-credential"),
    ).toHaveLength(1);
    expect(await services.credentials.saved()).toMatchObject([
      { name: "OpenAI" },
    ]);
  });

  it("keeps the version the person chooses", async () => {
    const services = await parked(THEIRS);
    await screen.findByRole("region", { name: "A provider key" });

    await userEvent.click(
      screen.getByRole("button", { name: "Keep the other version" }),
    );

    await screen.findByText(
      "The other device's version of the provider key was kept.",
    );
    await waitFor(() => {
      expect(
        screen.queryByRole("region", { name: "A provider key" }),
      ).toBeNull();
    });
    expect(await services.credentials.saved()).toMatchObject([
      { name: "Anthropic", ending: "5678" },
    ]);
  });

  it("one deleted on the other device can be saved again as a new record, or let go", async () => {
    const services = await parked();
    const region = await screen.findByRole("region", {
      name: "A provider key",
    });
    expect(
      within(region).getByText(
        /deleted on another device after you replaced it here/,
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Discard this version" }),
    ).toBeTruthy();

    await userEvent.click(
      screen.getByRole("button", { name: "Keep mine as a new provider key" }),
    );

    await screen.findByText("Your version was kept as a new provider key.");
    const [kept] = await services.credentials.saved();
    expect(kept).toMatchObject({ name: "OpenAI", ending: "1234" });
    expect(kept?.id).not.toBe(MINE.id);
    expect(document.documentElement.outerHTML).not.toContain("CANARY");
  });
});
