/**
 * Settings opens with links to its own sections (issue #142). A section's
 * name goes in the address, so it is only ever a fixed name.
 */
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Link } from "../../../src/app/navigation";
import { matchRoute } from "../../../src/app/router";
import { SETTINGS_SECTIONS } from "../../../src/ui/screens/Settings";

import { renderApp, testServices, visit } from "./helpers";

const sources = import.meta.glob<string>("../../../src/**/*.{ts,tsx}", {
  eager: true,
  query: "?raw",
  import: "default",
});

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  visit("/");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const ALL = Object.values(SETTINGS_SECTIONS).map((section) => section.label);

function headings(): (string | null)[] {
  return screen
    .getAllByRole("heading", { level: 2 })
    .map((heading) => heading.textContent);
}

async function openSettings() {
  await renderApp("/settings", testServices("unlocked"));
  const nav = await screen.findByRole("navigation", { name: "On this page" });
  // The storage card arrives a moment after the rest.
  await screen.findByRole("heading", { name: "Storage on this device" });
  return within(nav);
}

describe("Settings, grouped under links to its own sections", () => {
  it("lists its sections in page order, each a link to that section's heading", async () => {
    const nav = await openSettings();

    const links = nav.getAllByRole("link");
    const labels = links.map((link) => link.textContent);
    // A section that is not shown (the fingerprint, when it cannot be
    // worked out) has no link; the rest keep the page's order.
    expect(ALL.filter((label) => labels.includes(label))).toEqual(labels);
    expect(labels).toEqual(
      expect.arrayContaining([
        "Privacy and status",
        "Recovery key",
        "AI provider",
        "Storage on this device",
      ]),
    );
    for (const link of links) {
      const id = (link.getAttribute("href") ?? "").slice(1);
      const heading = document.getElementById(id);
      expect(heading?.tagName).toBe("H2");
      expect(heading?.textContent).toBe(link.textContent);
    }
    expect(headings()).toEqual(labels);
  });

  it("moves focus to the section's heading and stays on Settings", async () => {
    const nav = await openSettings();

    fireEvent.click(nav.getByRole("link", { name: "Recovery key" }));

    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Recovery key" }),
    );
    expect(window.location.pathname).toBe("/settings");
    expect(window.location.hash).toBe("#recovery-key");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Settings",
    );
  });

  it("treats Back between sections as the same screen: focus is not taken to the page heading", async () => {
    const nav = await openSettings();
    fireEvent.click(nav.getByRole("link", { name: "AI provider" }));
    const main = screen.getByRole("main");
    const arrival = main.getAttribute("data-arrival");

    // What the browser does on Back: the address loses its fragment.
    window.history.replaceState(null, "", "/settings");
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Settings",
    );
    expect(document.activeElement).not.toBe(
      screen.getByRole("heading", { level: 1 }),
    );
    expect(main.getAttribute("data-arrival")).toBe(arrival);
  });

  it("still shows Settings when the address already names a section", async () => {
    await renderApp("/settings#recovery-key", testServices("unlocked"));

    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe(
      "Settings",
    );
  });

  it("shows the locked screen, not 'not found', when locked with a section in the address", async () => {
    await renderApp("/settings#recovery-key", testServices("signed_in_locked"));

    await waitFor(() => {
      expect(window.location.pathname).not.toBe("/settings");
    });
    expect(screen.queryByText(/not found/i)).toBeNull();
  });

  it("matches a route on the path alone, so a fragment never reaches the route table", () => {
    expect(matchRoute("/settings")?.route.id).toBe("settings");
    expect(matchRoute("/settings#recovery-key")).toBeUndefined();
  });
});

describe("what may go in the address after #", () => {
  it("uses only fixed names for Settings' sections", () => {
    for (const section of Object.values(SETTINGS_SECTIONS)) {
      expect(section.id).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
    }
  });

  it("builds a fragment in one place only, which refuses anything but fixed words", () => {
    // A fragment written into an address, a link or the history: a
    // template or a string that starts with #, or a write to the hash.
    const building =
      /href=\{?["'`]#|["'`]#\$\{|location\.hash\s*=[^=]|(?:push|replace)State\([^)]*#/;
    const found = Object.entries(sources)
      .filter(([, source]) => building.test(source))
      .map(([path]) => path.replace("../../../", ""))
      // A hex colour is also written `#` and a value.
      .filter((path) => path !== "src/ui/contrast.ts");

    expect(Object.keys(sources).length).toBeGreaterThan(50);
    expect(found).toEqual(["src/ui/components/SectionLinks.tsx"]);
  });

  it("keeps Link for whole paths: it is never given a fragment", () => {
    const givenFragment = Object.entries(sources)
      .filter(([, source]) => /<Link\b[^>]*href=\{?["'`][^"'`]*#/.test(source))
      .map(([path]) => path);

    expect(givenFragment).toEqual([]);
    expect(Link).toBeTypeOf("function");
  });
});
