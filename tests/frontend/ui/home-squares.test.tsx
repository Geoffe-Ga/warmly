/**
 * Home's three actions as three squares, an icon above each label
 * (issue #158, pick 5 of the look in #154; PRD UX-001).
 */
import { cleanup, screen, within } from "@testing-library/preact";
import { afterEach, describe, expect, it } from "vitest";

import { PRIMARY_ACTIONS } from "../../../src/app/routes";
import { breakable } from "../../../src/ui/screens/Home";
import css from "../../../src/styles.css?raw";
import { heading, renderApp, testServices } from "../app/helpers";

afterEach(() => {
  cleanup();
});

const SOFT_HYPHEN = "\u00AD";

/** The declarations of the first rule with this selector. */
function rule(selector: string, source = css): string {
  const start = source.indexOf(`${selector} {`);
  expect(start).toBeGreaterThan(-1);
  return source.slice(start, source.indexOf("}", start));
}

async function primaryLinks(): Promise<HTMLElement[]> {
  await renderApp("/", testServices("unlocked"));
  return within(
    screen.getByRole("navigation", { name: "Primary" }),
  ).getAllByRole("link");
}

describe("Home's squares", () => {
  it("shows exactly the three primary actions, each one link named by its label (UX-001)", async () => {
    const links = await primaryLinks();

    expect(links.map((link) => link.getAttribute("href"))).toEqual(
      PRIMARY_ACTIONS.map((action) => action.path),
    );
    for (const action of PRIMARY_ACTIONS) {
      expect(screen.getByRole("link", { name: action.label })).toBeDefined();
    }
  });

  it("makes each a square tile: an icon, then its label", async () => {
    const links = await primaryLinks();

    for (const link of links) {
      expect(link.getAttribute("class")).toBe("action action--square");
      const [first, second] = [...link.children];
      expect(first?.getAttribute("class")).toBe("icon");
      expect(first?.getAttribute("aria-hidden")).toBe("true");
      expect(second?.getAttribute("class")).toBe("action__label");
    }
    expect(links[0]?.closest("ul")?.getAttribute("class")).toBe(
      "action-list action-list--squares",
    );
  });

  it("names a link by its words alone: no aria-label to drift from what is seen", async () => {
    const links = await primaryLinks();

    for (const link of links) {
      expect(link.hasAttribute("aria-label")).toBe(false);
    }
  });

  it("shows a short label once, as it is", async () => {
    const [journal] = await primaryLinks();

    expect(journal?.textContent).toBe("Journal");
    expect(journal?.querySelector("span[aria-hidden]")).toBeNull();
  });

  it("shows the long label with a place to break, and names the link by the plain label", async () => {
    const link = (await primaryLinks())[2];
    const seen = link?.querySelector(".action__label");
    const named = link?.querySelector(".visually-hidden");

    expect(seen?.getAttribute("aria-hidden")).toBe("true");
    expect(seen?.textContent).toBe(`Prepare for a Conver${SOFT_HYPHEN}sation`);
    expect(named?.textContent).toBe("Prepare for a Conversation");
    // What is seen and what is named differ by the invisible break alone.
    expect(seen?.textContent.replaceAll(SOFT_HYPHEN, "")).toBe(
      named?.textContent,
    );
  });

  it("adds nothing else to Home: no counts, entries or suggestions", async () => {
    await primaryLinks();
    const main = screen.getByRole("main");

    expect(within(main).getAllByRole("link")).toHaveLength(3);
    expect(within(main).queryAllByRole("button")).toHaveLength(0);
    expect(within(main).getAllByRole("heading")).toEqual([heading()]);
  });

  it("moves focus to the heading on arrival, as before", async () => {
    await renderApp("/journal", testServices("unlocked"));
    (await screen.findByRole("link", { name: "Warmly home" })).click();

    await screen.findByRole("navigation", { name: "Primary" });
    expect(document.activeElement).toBe(heading());
  });
});

describe("breakable", () => {
  it("still finds its word in the labels Home shows", () => {
    // If a label is reworded, the place to break must be named again.
    expect(
      PRIMARY_ACTIONS.filter(
        (action) => breakable(action.label) !== action.label,
      ).map((action) => action.label),
    ).toEqual(["Prepare for a Conversation"]);
  });

  it("lets Conversation break after Conver, and changes nothing else", () => {
    expect(breakable("Prepare for a Conversation")).toBe(
      `Prepare for a Conver${SOFT_HYPHEN}sation`,
    );
    expect(breakable("Journal")).toBe("Journal");
    expect(breakable("Reflect")).toBe("Reflect");
  });
});

describe("square styles", () => {
  it("lays the three out in one row of equal columns that may shrink", () => {
    expect(rule("\n.action-list--squares")).toContain(
      "grid-template-columns: repeat(3, minmax(0, 1fr))",
    );
  });

  it("makes a cell at least as tall as it is wide, and lets it grow", () => {
    expect(rule("\n.action-list--squares > li::before")).toContain(
      "padding-block-end: 100%",
    );
    expect(rule("\n.action--square")).not.toMatch(
      /aspect-ratio|\n\s+(?:min-)?height:/,
    );
  });

  it("stacks the icon above a centred label", () => {
    const square = rule("\n.action--square");

    expect(square).toContain("flex-direction: column");
    expect(square).toContain("text-align: center");
  });

  it("goes back to rows, with whole words, when narrower than 320px of default text", () => {
    const start = css.indexOf("@media (max-width: 19.99rem)");
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start);

    expect(rule(".action-list--squares", block)).toContain(
      "grid-template-columns: minmax(0, 1fr)",
    );
    expect(rule(".action--square", block)).toContain("flex-direction: row");
    expect(rule(".action--square", block)).toContain("hyphens: none");
  });
});
