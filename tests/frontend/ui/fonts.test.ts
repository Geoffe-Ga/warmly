import { describe, expect, it } from "vitest";

import { parseTokens } from "../../../src/ui/contrast";
import css from "../../../src/styles.css?raw";

/**
 * The two typefaces the owner picked (#154): Instrument Serif for headings
 * and Instrument Sans for everything else. They ship with the app, from
 * this origin only (CSP `font-src 'self'`), so nothing is fetched from
 * another host and the app is whole offline.
 */

// The files in src/fonts/, read as text: enough to see a file's signature.
const FILES = import.meta.glob<string>("../../../src/fonts/*", {
  eager: true,
  query: "?raw",
  import: "default",
});

function fontFile(name: string): string | undefined {
  return FILES[`../../../src/fonts/${name}`];
}

interface Face {
  readonly family: string;
  readonly weight: string;
  readonly style: string;
  readonly display: string;
  readonly sources: readonly string[];
}

/** One property of an `@font-face` block, without quotes. */
function property(block: string, name: string): string {
  const value = new RegExp(`${name}\\s*:\\s*([^;]+);`).exec(block)?.[1] ?? "";
  return value.trim().replace(/["']/g, "");
}

function faces(sheet: string): Face[] {
  return [...sheet.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((match) => {
    const block = match[1] ?? "";
    return {
      family: property(block, "font-family"),
      weight: property(block, "font-weight"),
      style: property(block, "font-style"),
      display: property(block, "font-display"),
      sources: [...block.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)].map(
        (url) => url[1] ?? "",
      ),
    };
  });
}

const declared = faces(css);
const tokens = parseTokens(css);

describe("the typefaces (#154 pick 1)", () => {
  it("declares exactly Instrument Serif 400 and Instrument Sans 400 and 600, upright", () => {
    expect(
      declared.map((face) => `${face.family} ${face.weight} ${face.style}`),
    ).toEqual([
      "Instrument Serif 400 normal",
      "Instrument Sans 400 normal",
      "Instrument Sans 600 normal",
    ]);
  });

  it("shows text in a fallback font while a face loads", () => {
    for (const face of declared) {
      expect(face.display, face.family).toBe("swap");
    }
  });

  it("loads each face from a woff2 file that ships with the app, never from another host", () => {
    for (const face of declared) {
      expect(face.sources, face.family).toHaveLength(1);
      const [source] = face.sources;
      expect(source).toMatch(/^\.\/fonts\/[a-z0-9-]+\.woff2$/);
      const file = fontFile((source ?? "").replace("./fonts/", ""));
      expect(file, source).toBeDefined();
      // A woff2 file starts with its signature.
      expect(file?.slice(0, 4)).toBe("wOF2");
    }
    expect(css).not.toMatch(/url\(\s*["']?(?:https?:)?\/\//);
  });

  it("keeps each family's SIL Open Font License beside its files", () => {
    for (const family of ["instrument-serif", "instrument-sans"]) {
      const licence = fontFile(`OFL-${family}.txt`);
      expect(licence).toContain("SIL Open Font License, Version 1.1");
    }
  });

  it("sets headings in Instrument Serif and everything else in Instrument Sans, each with fallbacks", () => {
    const stack = (name: string): string =>
      (tokens[name] ?? "").replace(/\s+/g, " ");
    expect(stack("--font-heading")).toMatch(/^"instrument serif", .+, serif$/);
    expect(stack("--font-body")).toMatch(/^"instrument sans", .+, sans-serif$/);
  });
});
