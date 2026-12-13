import { cleanup, render, screen } from "@testing-library/preact";
import { afterEach, describe, expect, it } from "vitest";

import { Illustration } from "../../../src/ui/illustrations/Illustration";
import css from "../../../src/styles.css?raw";
import { heading, renderApp, testServices } from "../app/helpers";

afterEach(() => {
  cleanup();
});

/** The pictures now in the page. */
function pictures(): SVGElement[] {
  return [...document.querySelectorAll<SVGElement>("svg.illustration")];
}

/** Whether `first` comes before `second` in the page. */
function precedes(first: Element, second: Element): boolean {
  return (
    (first.compareDocumentPosition(second) &
      Node.DOCUMENT_POSITION_FOLLOWING) !==
    0
  );
}

describe("Illustration", () => {
  it("is decoration: hidden from assistive technology, with no words in it", () => {
    render(<Illustration name="letters" />);
    const [svg] = pictures();

    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(svg?.getAttribute("focusable")).toBe("false");
    expect(svg?.querySelector("title, desc, text")).toBeNull();
    expect(svg?.textContent).toBe("");
  });

  it("fits its box whole and centred: never cropped, never overflowing", () => {
    render(<Illustration name="letters" />);
    const [svg] = pictures();

    expect(svg?.getAttribute("viewBox")).toBe("100 8 164 96");
    expect(svg?.getAttribute("preserveAspectRatio")).toBe("xMidYMid meet");
  });

  it("is the height of a column by default and taller where it leads a screen", () => {
    render(
      <>
        <Illustration name="letters" />
        <Illustration name="letters" size="lead" />
      </>,
    );

    expect(pictures().map((svg) => svg.getAttribute("class"))).toEqual([
      "illustration illustration--column",
      "illustration illustration--lead",
    ]);
  });

  it("draws Letters: a note, an envelope with its flap, a heart seal and a dotted path", () => {
    render(<Illustration name="letters" />);
    const [svg] = pictures();

    for (const part of [
      "note",
      "envelope",
      "flap",
      "seal",
      "seal-heart",
      "flight",
      "flight-heart",
    ]) {
      expect(svg?.querySelectorAll(`path.illustration__${part}`)).toHaveLength(
        1,
      );
    }
    expect(svg?.querySelectorAll("path.illustration__rule")).toHaveLength(3);
  });

  it("keeps each line that may draw in as a path of its own", () => {
    render(<Illustration name="letters" />);
    const drawn = [
      ...document.querySelectorAll("svg.illustration .illustration__draws"),
    ];

    expect(drawn).toHaveLength(5);
    expect(drawn.every((element) => element.tagName === "path")).toBe(true);
  });

  it("sets no colour itself", () => {
    render(<Illustration name="letters" />);
    const [svg] = pictures();

    for (const element of [svg, ...(svg?.querySelectorAll("*") ?? [])]) {
      for (const attribute of ["fill", "stroke", "style", "color"]) {
        expect(element?.hasAttribute(attribute)).toBe(false);
      }
    }
  });
});

describe("where the picture is shown", () => {
  it("leads Home, above the heading, and Home still has three actions", async () => {
    await renderApp("/", testServices("unlocked"));

    expect(pictures().map((svg) => svg.getAttribute("class"))).toEqual([
      "illustration illustration--lead",
    ]);
    expect(precedes(pictures()[0] as Element, heading())).toBe(true);
    expect(
      screen.getByRole("navigation", { name: "Primary" }).querySelectorAll("a"),
    ).toHaveLength(3);
  });

  it("leads the sign-in screen, above the heading", async () => {
    await renderApp("/sign-in");

    expect(pictures()).toHaveLength(1);
    expect(pictures()[0]?.getAttribute("class")).toContain(
      "illustration--lead",
    );
    expect(precedes(pictures()[0] as Element, heading())).toBe(true);
  });

  it("sits above the empty journal's words", async () => {
    await renderApp("/journal", testServices("unlocked"));
    const words = await screen.findByText("You haven't written anything yet.");

    expect(pictures()).toHaveLength(1);
    expect(pictures()[0]?.getAttribute("class")).toContain(
      "illustration--column",
    );
    expect(precedes(pictures()[0] as Element, words)).toBe(true);
  });

  it("sits above the same words on Reflect, which shares the list of entries", async () => {
    await renderApp("/reflect", testServices("unlocked"));
    const words = await screen.findByText("You haven't written anything yet.");

    expect(pictures()).toHaveLength(1);
    expect(precedes(pictures()[0] as Element, words)).toBe(true);
  });

  it("is not shown on a screen that has work on it", async () => {
    await renderApp("/settings", testServices("unlocked"));

    expect(pictures()).toHaveLength(0);
  });
});

describe("illustration styles", () => {
  /** The declarations of the first rule with this selector. */
  function rule(selector: string, source = css): string {
    const start = source.indexOf(`${selector} {`);
    expect(start).toBeGreaterThan(-1);
    return source.slice(start, source.indexOf("}", start));
  }

  it("is a full-width blush band that cannot widen the page", () => {
    const band = rule("\n.illustration");

    expect(band).toContain("display: block");
    expect(band).toContain("width: 100%");
    expect(band).toContain("background: var(--color-blush)");
    expect(rule("\n.illustration--column")).toContain("height: 7.5rem");
    expect(rule("\n.illustration--lead")).toContain("height: 10.625rem");
  });

  it.each([
    [
      "note",
      "fill: var(--color-surface)",
      "stroke: var(--color-border-strong)",
    ],
    ["rule", "fill: none", "stroke: var(--color-soft-pink)"],
    ["envelope", "fill: var(--color-surface)", "stroke: var(--color-ink)"],
    ["flap", "fill: none", "stroke: var(--color-ink)"],
    ["seal", "fill: var(--color-coral-strong)", "stroke: none"],
    ["seal-heart", "fill: var(--color-on-strong)", "stroke: none"],
    ["flight", "fill: none", "stroke: var(--color-plum)"],
    ["flight-heart", "fill: var(--color-plum)", "stroke: none"],
  ])("colours the %s from tokens", (part, fill, stroke) => {
    const declarations = rule(`\n.illustration__${part}`);

    expect(declarations).toContain(fill);
    expect(declarations).toContain(stroke);
  });

  it("is drawn in the system's colours in forced colours, hearts and seal solid", () => {
    const block = css.slice(
      css.indexOf("@media (forced-colors: active) {\n  .illustration {"),
    );

    expect(rule(".illustration", block)).toContain("background: Canvas");
    expect(rule(".illustration [class]", block)).toContain(
      "stroke: CanvasText",
    );
    expect(rule(".illustration__flight-heart", block)).toContain(
      "fill: CanvasText",
    );
    expect(rule(".illustration .illustration__seal-heart", block)).toContain(
      "fill: Canvas",
    );
  });

  it("dots the flight path", () => {
    expect(rule("\n.illustration__flight")).toMatch(
      /stroke-dasharray: \S+ \S+/,
    );
  });

  it("moves only for people who have not asked for less motion", () => {
    const start = css.indexOf("@media (prefers-reduced-motion: no-preference)");
    const rules = [
      ...css.slice(0, start).matchAll(/\.illustration[\w-]*[^{}]*\{[^}]*\}/g),
    ].map((match) => match[0]);

    expect(start).toBeGreaterThan(-1);
    expect(rules.length).toBeGreaterThan(5);
    for (const text of rules) {
      expect(text).not.toMatch(/animation|transition|dasharray: 1;/);
    }
  });

  it("gives each line that draws in a length of one, so one dash covers it", () => {
    render(<Illustration name="letters" />);

    for (const path of document.querySelectorAll(".illustration__draws")) {
      expect(path.getAttribute("pathLength")).toBe("1");
    }
  });
});
