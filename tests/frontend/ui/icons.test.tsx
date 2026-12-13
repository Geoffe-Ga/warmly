import { cleanup, render } from "@testing-library/preact";
import { afterEach, describe, expect, it } from "vitest";

import {
  Icon,
  IconFilter,
  ROUGHEN_FILTER_ID,
} from "../../../src/ui/icons/Icon";
import { ICON_NAMES } from "../../../src/ui/icons/names";
import css from "../../../src/styles.css?raw";

afterEach(() => {
  cleanup();
});

/** The one `<svg>` a render put in the page. */
function onlySvg(container: Element): SVGElement {
  const found = container.querySelectorAll("svg");
  expect(found).toHaveLength(1);
  return found[0] as SVGElement;
}

describe("Icon", () => {
  it("has exactly the ten icons of the set", () => {
    expect([...ICON_NAMES].sort()).toEqual([
      "cards",
      "check",
      "collections",
      "devices",
      "heart",
      "journal",
      "lock",
      "reflect",
      "settings",
      "sync",
    ]);
  });

  it.each(ICON_NAMES)("draws %s as lines on a 24 unit grid", (name) => {
    const { container } = render(<Icon name={name} />);
    const svg = onlySvg(container);

    expect(svg.getAttribute("viewBox")).toBe("0 0 24 24");
    expect(svg.getAttribute("data-icon")).toBe(name);
    const line = svg.querySelector("path.icon__line");
    expect(line?.getAttribute("d")).toMatch(/^M/);
  });

  it.each(ICON_NAMES)(
    "hides %s from assistive technology and from the tab order",
    (name) => {
      const { container } = render(<Icon name={name} />);
      const svg = onlySvg(container);

      expect(svg.getAttribute("aria-hidden")).toBe("true");
      expect(svg.getAttribute("focusable")).toBe("false");
      expect(svg.querySelector("title")).toBeNull();
    },
  );

  it("draws no two icons alike", () => {
    const drawn = ICON_NAMES.map((name) => {
      const { container } = render(<Icon name={name} />);
      return onlySvg(container).querySelector(".icon__line")?.getAttribute("d");
    });

    expect(new Set(drawn).size).toBe(ICON_NAMES.length);
  });

  it("roughens every icon with the one shared filter", () => {
    const { container } = render(<Icon name="heart" />);

    expect(onlySvg(container).querySelector("g")?.getAttribute("filter")).toBe(
      `url(#${ROUGHEN_FILTER_ID})`,
    );
  });

  it("sets no colour itself: lines and wash are coloured by the stylesheet", () => {
    const { container } = render(<Icon name="lock" />);
    const svg = onlySvg(container);

    for (const element of [svg, ...svg.querySelectorAll("*")]) {
      for (const attribute of ["fill", "stroke", "style", "color"]) {
        expect(element.hasAttribute(attribute)).toBe(false);
      }
    }
    expect(svg.querySelector("path.icon__wash")).not.toBeNull();
  });

  it("gives an open shape no wash", () => {
    const { container } = render(<Icon name="check" />);

    expect(container.querySelector(".icon__wash")).toBeNull();
  });
});

describe("IconFilter", () => {
  it("defines the fixed roughening filter, hidden and taking no room", () => {
    const { container } = render(<IconFilter />);
    const svg = onlySvg(container);

    expect(svg.getAttribute("aria-hidden")).toBe("true");
    expect(svg.getAttribute("focusable")).toBe("false");
    expect(svg.getAttribute("width")).toBe("0");
    expect(svg.getAttribute("height")).toBe("0");
    const filter = svg.querySelector(`filter#${ROUGHEN_FILTER_ID}`);
    // The whole 24 unit grid and a margin, so no drawing is clipped.
    expect(filter?.getAttribute("filterUnits")).toBe("userSpaceOnUse");
    expect(
      ["x", "y", "width", "height"].map((name) => filter?.getAttribute(name)),
    ).toEqual(["-2", "-2", "28", "28"]);
    const noise = filter?.querySelector("feTurbulence");
    expect(noise?.getAttribute("baseFrequency")).toBe("0.9");
    expect(noise?.getAttribute("numOctaves")).toBe("1");
    expect(noise?.getAttribute("seed")).toBe("4");
    expect(
      filter?.querySelector("feDisplacementMap")?.getAttribute("scale"),
    ).toBe("1.8");
  });

  it("moves nothing: the filter has no animation", () => {
    const { container } = render(<IconFilter />);

    expect(
      container.querySelector("animate, animateTransform, set"),
    ).toBeNull();
  });
});

describe("icon styles", () => {
  /** The declarations of the first rule with this selector. */
  function rule(selector: string, source = css): string {
    const start = source.indexOf(`${selector} {`);
    expect(start).toBeGreaterThan(-1);
    return source.slice(start, source.indexOf("}", start));
  }

  it("draws in plum with a plum-surface wash, from tokens", () => {
    expect(rule("\n.icon")).toContain("color: var(--color-plum)");
    expect(rule("\n.icon__line")).toContain("stroke: currentColor");
    expect(rule("\n.icon__line")).toContain("stroke-width: 1.75");
    expect(rule("\n.icon__line")).toContain("stroke-linecap: round");
    expect(rule("\n.icon__line")).toContain("stroke-linejoin: round");
    expect(rule("\n.icon__wash")).toContain("fill: var(--color-plum-surface)");
  });

  it("takes the words' colour on a filled button, where plum would not show", () => {
    expect(css).toMatch(
      /\.button--primary \.icon,\s*\.button--danger \.icon \{\s*color: inherit;/,
    );
  });

  it("falls back to the system text colour, with no wash, in forced colours", () => {
    const start = css.indexOf("@media (forced-colors: active)");
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start);

    expect(rule(".icon", block)).toContain("color: CanvasText");
    expect(rule(".icon__wash", block)).toContain("fill: none");
  });

  it("never animates an icon", () => {
    const iconRules = [...css.matchAll(/\.icon[\w-]*[^{}]*\{[^}]*\}/g)].map(
      (match) => match[0],
    );

    expect(iconRules.length).toBeGreaterThan(0);
    for (const text of iconRules) {
      expect(text).not.toMatch(/animation|transition/);
    }
  });
});
