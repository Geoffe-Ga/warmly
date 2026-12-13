/**
 * Where the icons are shown: beside words that already name the link or
 * button, never instead of them (issue #156).
 */
import { cleanup, screen, within } from "@testing-library/preact";
import { afterEach, describe, expect, it } from "vitest";

import { MENU_NAV, PRIMARY_ACTIONS } from "../../../src/app/routes";
import { ROUGHEN_FILTER_ID } from "../../../src/ui/icons/Icon";
import { openMenu, renderApp, testServices } from "../app/helpers";

afterEach(() => {
  cleanup();
});

/** The name of the icon inside an element, if it holds exactly one. */
function iconIn(element: HTMLElement): string | null {
  const icons = element.querySelectorAll("svg.icon");
  expect(icons).toHaveLength(1);
  return icons[0]?.getAttribute("data-icon") ?? null;
}

describe("icons in the app", () => {
  it("defines the roughening filter once, in the shell, on every screen", async () => {
    await renderApp("/sign-in");

    expect(
      document.querySelectorAll(`filter#${ROUGHEN_FILTER_ID}`),
    ).toHaveLength(1);
  });

  it.each([
    ["Journal", "journal"],
    ["Reflect", "reflect"],
    ["Prepare for a Conversation", "cards"],
  ])(
    "shows Home's %s action with the %s icon and the same name",
    async (name, icon) => {
      await renderApp("/", testServices("unlocked"));
      const primary = screen.getByRole("navigation", { name: "Primary" });

      expect(iconIn(within(primary).getByRole("link", { name }))).toBe(icon);
    },
  );

  it("still shows exactly three primary actions (PRD UX-001)", async () => {
    await renderApp("/", testServices("unlocked"));
    const primary = screen.getByRole("navigation", { name: "Primary" });

    expect(
      within(primary)
        .getAllByRole("link")
        .map((link) => link.getAttribute("aria-label")),
    ).toEqual(PRIMARY_ACTIONS.map((action) => action.label));
  });

  it.each([
    ["Collections", "collections"],
    ["Settings", "settings"],
    ["Manage Devices", "devices"],
    ["What Warmly is and is not", "heart"],
    ["Privacy and its limits", "lock"],
  ])(
    "shows the menu's %s link with the %s icon and the same name",
    async (name, icon) => {
      await renderApp("/", testServices("unlocked"));
      await openMenu();
      const secondary = screen.getByRole("navigation", { name: "Secondary" });

      expect(iconIn(within(secondary).getByRole("link", { name }))).toBe(icon);
    },
  );

  it("gives every menu link an icon, so the words line up", () => {
    expect(MENU_NAV.every((item) => item.icon !== undefined)).toBe(true);
  });

  it("shows Lock and Sync now with their icons, named by their words alone", async () => {
    await renderApp("/", testServices("unlocked"));

    expect(iconIn(screen.getByRole("button", { name: "Lock" }))).toBe("lock");
    await openMenu();
    expect(iconIn(screen.getByRole("button", { name: "Sync now" }))).toBe(
      "sync",
    );
  });
});
