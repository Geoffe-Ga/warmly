import { describe, expect, it } from "vitest";

import {
  NON_TEXT_PAIRS,
  TEXT_PAIRS,
  contrastRatio,
  mixColours,
  parseEveningTokens,
  parseTokens,
  withoutTokenBlocks,
} from "../../../src/ui/contrast";
import page from "../../../index.html?raw";
import css from "../../../src/styles.css?raw";

const tokens = parseTokens(css);
const evening = parseEveningTokens(css);

describe("contrastRatio", () => {
  it("is 21 for black on white and 1 for identical colours", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#e35d7a", "#e35d7a")).toBe(1);
  });

  it("does not depend on argument order", () => {
    expect(contrastRatio("#2e2a2b", "#fff7f8")).toBe(
      contrastRatio("#fff7f8", "#2e2a2b"),
    );
  });

  it("accepts three-digit hex colours", () => {
    expect(contrastRatio("#000", "#fff")).toBeCloseTo(21, 5);
  });

  it("rejects a value that is not a hex colour", () => {
    expect(() => contrastRatio("coral", "#fff")).toThrow(/hex colour/i);
  });
});

describe("mixColours", () => {
  it("returns the first colour at full weight and the second at none", () => {
    expect(mixColours("#a8324e", "#000000", 1)).toBe("#a8324e");
    expect(mixColours("#a8324e", "#000000", 0)).toBe("#000000");
  });

  it("mixes each channel in sRGB and rounds to the nearest whole value", () => {
    // 255 * 0.5 = 127.5, which rounds up to 128 (0x80).
    expect(mixColours("#ffffff", "#000000", 0.5)).toBe("#808080");
    expect(mixColours("#fde4e8", "#ffffff", 0.55)).toBe("#fef0f2");
  });

  it("rejects a weight outside 0 to 1 and a value that is not a hex colour", () => {
    expect(() => mixColours("#fff", "#000", 1.5)).toThrow(/weight/i);
    expect(() => mixColours("#fff", "#000", -0.1)).toThrow(/weight/i);
    expect(() => mixColours("plum", "#000", 0.5)).toThrow(/hex colour/i);
  });
});

describe("parseTokens", () => {
  it("reads custom properties from the :root block", () => {
    expect(
      parseTokens(":root { --color-ink: #2E2A2B; --space: 1rem; }"),
    ).toEqual({ "--color-ink": "#2e2a2b", "--space": "1rem" });
  });

  it("fails loudly when there is no :root block", () => {
    expect(() => parseTokens("body { color: red; }")).toThrow(/:root/);
  });
});

describe("design tokens (UI-001, WCAG 2.2 AA)", () => {
  it("keeps the PRD brand references", () => {
    expect(tokens["--color-coral"]).toBe("#e35d7a");
    expect(tokens["--color-blush"]).toBe("#fde4e8");
    expect(tokens["--color-soft-pink"]).toBe("#f7a7b5");
    expect(tokens["--color-paper"]).toBe("#fff7f8");
    expect(tokens["--color-ink"]).toBe("#2e2a2b");
  });

  it("keeps the owner's plum: text and icons, and a pale wash (#154)", () => {
    expect(tokens["--color-plum"]).toBe("#6d3b63");
    expect(tokens["--color-plum-surface"]).toBe("#ecdbe8");
  });

  it("tints a card with blush at 55% on the white surface (#154)", () => {
    expect(tokens["--color-card"]).toBe(
      mixColours(token("--color-blush"), token("--color-surface"), 0.55),
    );
  });

  it.each([
    ["--color-lip-primary", "--color-coral-strong"],
    ["--color-lip-danger", "--color-danger"],
  ])(
    "draws %s as %s mixed 38%% of the way toward black (#154)",
    (lip, fill) => {
      expect(tokens[lip]).toBe(mixColours(token(fill), "#000000", 0.62));
    },
  );

  it("checks plum, and everything a card holds, against each background it is drawn on", () => {
    const backgrounds = [
      "--color-paper",
      "--color-surface",
      "--color-blush",
      "--color-plum-surface",
      "--color-card",
    ];
    for (const background of backgrounds) {
      expect(TEXT_PAIRS).toContainEqual(["--color-plum", background]);
    }
    for (const text of [
      "--color-ink",
      "--color-ink-muted",
      "--color-coral-text",
      "--color-danger",
    ]) {
      expect(TEXT_PAIRS).toContainEqual([text, "--color-card"]);
    }
    // A field, a button or a choice inside a card keeps a 3:1 boundary.
    expect(NON_TEXT_PAIRS).toContainEqual([
      "--color-border-strong",
      "--color-card",
    ]);
    expect(NON_TEXT_PAIRS).toContainEqual(["--color-focus", "--color-card"]);
  });

  it.each(TEXT_PAIRS)("%s on %s meets 4.5:1 for text", (fg, bg) => {
    expect(contrastRatio(token(fg), token(bg))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(NON_TEXT_PAIRS)("%s against %s meets 3:1 for UI", (fg, bg) => {
    expect(contrastRatio(token(fg), token(bg))).toBeGreaterThanOrEqual(3);
  });

  it("shows why the brand coral is not used for text", () => {
    expect(
      contrastRatio(token("--color-coral"), token("--color-paper")),
    ).toBeLessThan(4.5);
  });

  it("uses only tokens for colour outside the two theme blocks", () => {
    const rules = withoutTokenBlocks(css);

    expect(rules).not.toMatch(/:root\s*\{/);
    expect(rules.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
  });

  it("sets no colour in a component: every colour comes from the stylesheet's tokens", () => {
    const sources = import.meta.glob<string>("../../../src/**/*.{ts,tsx}", {
      eager: true,
      query: "?raw",
      import: "default",
    });
    const found: string[] = [];
    for (const [path, source] of Object.entries(sources)) {
      // A hex colour, a colour function, or an inline style that sets a
      // colour. Hashes and IDs are longer than a colour and are not hit.
      // It does not catch a colour given by name ("red"), or one built up
      // from parts: it is a guard against the usual slip, not a proof.
      const hits =
        source.match(
          /["'`]#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})["'`]|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix)\(|style=\{\{[^}]*(?:color|background)/g,
        ) ?? [];
      for (const hit of hits) {
        found.push(`${path}: ${hit}`);
      }
    }

    expect(Object.keys(sources).length).toBeGreaterThan(50);
    expect(found).toEqual([]);
  });
});

// PRD UI-001 as amended on 2026-12-06 (ADR-0022): the device's light or
// dark setting decides, and every pair passes in both.
describe("the evening theme (UI-001, ADR-0022)", () => {
  it("keeps the owner's three picks: paper, ink and wine (#154)", () => {
    expect(evening["--color-paper"]).toBe("#221b1e");
    expect(evening["--color-ink"]).toBe("#f7ebee");
    expect(evening["--color-coral-text"]).toBe("#f08ca2");
  });

  it("gives every colour token an evening value, and sets nothing else", () => {
    const colours = Object.keys(tokens).filter((name) =>
      name.startsWith("--color-"),
    );

    expect(Object.keys(evening).sort()).toEqual(colours.sort());
  });

  it("derives the card tint and the button lips the way the day theme does", () => {
    expect(evening["--color-card"]).toBe(
      mixColours(
        eveningToken("--color-blush"),
        eveningToken("--color-surface"),
        0.55,
      ),
    );
    expect(evening["--color-lip-primary"]).toBe(
      mixColours(eveningToken("--color-coral-strong"), "#000000", 0.62),
    );
    expect(evening["--color-lip-danger"]).toBe(
      mixColours(eveningToken("--color-danger"), "#000000", 0.62),
    );
  });

  it.each(TEXT_PAIRS)("%s on %s meets 4.5:1 for text", (fg, bg) => {
    expect(
      contrastRatio(eveningToken(fg), eveningToken(bg)),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it.each(NON_TEXT_PAIRS)("%s against %s meets 3:1 for UI", (fg, bg) => {
    expect(
      contrastRatio(eveningToken(fg), eveningToken(bg)),
    ).toBeGreaterThanOrEqual(3);
  });

  it("follows the device and stores no choice: the only switch is the media query", () => {
    expect(css).toMatch(
      /@media screen and \(prefers-color-scheme: dark\) \{\s*:root \{\s*color-scheme: dark;/,
    );
    expect(css.match(/prefers-color-scheme/g)).toHaveLength(1);
    expect(css).not.toMatch(/data-theme/);
  });

  it("gives the browser's bar the brand coral by day and the evening paper by night", () => {
    const themeColour = (scheme: string): string | undefined =>
      new RegExp(
        `<meta\\s+name="theme-color"\\s+content="(#[0-9a-fA-F]{6})"\\s+media="\\(prefers-color-scheme: ${scheme}\\)"`,
      )
        .exec(page)?.[1]
        ?.toLowerCase();

    expect(themeColour("light")).toBe(tokens["--color-coral"]);
    expect(themeColour("dark")).toBe(evening["--color-paper"]);
    expect(page).toMatch(/<meta name="color-scheme" content="light dark"/);
  });

  it("leaves print to the day theme: the evening block is for screens only", () => {
    expect(css).toMatch(/:root \{\s*color-scheme: light;/);
    expect(css).not.toMatch(/@media \(prefers-color-scheme/);
  });
});

describe("parseEveningTokens", () => {
  it("reads the :root block inside the dark colour scheme query", () => {
    expect(
      parseEveningTokens(
        ":root { --color-ink: #000; } @media screen and (prefers-color-scheme: dark) { :root { --color-ink: #FFF; } }",
      ),
    ).toEqual({ "--color-ink": "#fff" });
  });

  it("fails loudly when there is no evening block", () => {
    expect(() => parseEveningTokens(":root { --color-ink: #000; }")).toThrow(
      /evening/,
    );
  });
});

describe("withoutTokenBlocks", () => {
  it("removes both theme blocks and keeps the rules", () => {
    expect(
      withoutTokenBlocks(
        ":root { --a: #000; } @media screen and (prefers-color-scheme: dark) { :root { --a: #fff; } } body { color: var(--a); }",
      ).trim(),
    ).toBe("body { color: var(--a); }");
  });
});

function eveningToken(name: string): string {
  const value = evening[name];
  if (value === undefined) {
    throw new Error(`Unknown evening token ${name}`);
  }
  return value;
}

function token(name: string): string {
  const value = tokens[name];
  if (value === undefined) {
    throw new Error(`Unknown token ${name}`);
  }
  return value;
}
