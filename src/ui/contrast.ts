/**
 * WCAG contrast maths and the list of colour pairs the design system uses.
 *
 * The PRD's brand colours are references, not guaranteed-accessible text
 * colours (UI-001). Every text/background and UI/background combination used
 * in `styles.css` is listed here and checked by a unit test in both themes
 * (day and evening, ADR-0022), so a token change that breaks contrast fails
 * the build.
 */

/** A foreground token and the background token it is drawn on. */
export type TokenPair = readonly [foreground: string, background: string];

/** Text pairs: must reach 4.5:1 (WCAG 2.2 AA, 1.4.3). */
export const TEXT_PAIRS: readonly TokenPair[] = [
  ["--color-ink", "--color-paper"],
  ["--color-ink", "--color-blush"],
  ["--color-ink", "--color-surface"],
  ["--color-ink-muted", "--color-paper"],
  ["--color-ink-muted", "--color-surface"],
  ["--color-ink-muted", "--color-blush"],
  ["--color-coral-text", "--color-paper"],
  ["--color-coral-text", "--color-surface"],
  ["--color-coral-text", "--color-blush"],
  ["--color-on-strong", "--color-coral-strong"],
  ["--color-on-strong", "--color-danger"],
  ["--color-danger", "--color-paper"],
  ["--color-danger", "--color-surface"],
  ["--color-success", "--color-paper"],
  ["--color-ink", "--color-success-surface"],
  ["--color-ink", "--color-warning-surface"],
  ["--color-ink", "--color-danger-surface"],
  // Plum: small labels, such as an entry's date, on every background
  ["--color-plum", "--color-paper"],
  ["--color-plum", "--color-surface"],
  ["--color-plum", "--color-blush"],
  ["--color-plum", "--color-plum-surface"],
  ["--color-plum", "--color-card"],
  // What a tinted card holds
  ["--color-ink", "--color-card"],
  ["--color-ink-muted", "--color-card"],
  ["--color-coral-text", "--color-card"],
  ["--color-danger", "--color-card"],
];

/** Borders, focus rings and other non-text UI: must reach 3:1 (1.4.11). */
export const NON_TEXT_PAIRS: readonly TokenPair[] = [
  ["--color-border-strong", "--color-paper"],
  ["--color-border-strong", "--color-surface"],
  ["--color-focus", "--color-paper"],
  ["--color-focus", "--color-surface"],
  ["--color-focus", "--color-blush"],
  ["--color-danger", "--color-danger-surface"],
  ["--color-success", "--color-success-surface"],
  ["--color-warning", "--color-warning-surface"],
  // A field, button or choice inside a tinted card, and its focus ring
  ["--color-border-strong", "--color-card"],
  ["--color-focus", "--color-card"],
  // A banner's edge, and the outline of a control on a blush tile
  ["--color-border-strong", "--color-blush"],
];

function channel(value: number): number {
  const scaled = value / 255;
  return scaled <= 0.04045 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
}

/** The red, green and blue values (0 to 255) of a `#rgb` or `#rrggbb` colour. */
function channels(hex: string): readonly [number, number, number] {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  const digits = match?.[1];
  if (digits === undefined) {
    throw new Error(`Not a hex colour: ${hex}`);
  }
  const full =
    digits.length === 3
      ? [...digits].map((digit) => digit + digit).join("")
      : digits;
  const value = (start: number): number =>
    Number.parseInt(full.slice(start, start + 2), 16);
  return [value(0), value(2), value(4)];
}

function luminance(hex: string): number {
  const weights = [0.2126, 0.7152, 0.0722];
  return channels(hex).reduce(
    (sum, value, index) => sum + (weights[index] ?? 0) * channel(value),
    0,
  );
}

/**
 * Mix two colours in sRGB, as the CSS colour-mixing function does with
 * `in srgb`, rounded to a `#rrggbb` value a token can hold.
 *
 * A derived token (a card's tint, a button's lip) is written out as hex so
 * its contrast can be checked; this is how the test proves the hex is the
 * mix it claims to be.
 *
 * @param first - A `#rgb` or `#rrggbb` colour.
 * @param second - A `#rgb` or `#rrggbb` colour.
 * @param weight - How much of `first`, from 0 to 1; the rest is `second`.
 * @returns The mixed colour as lower-case `#rrggbb`.
 * @throws Error if the weight is outside 0 to 1 or a value is not a hex colour.
 */
export function mixColours(
  first: string,
  second: string,
  weight: number,
): string {
  if (!(weight >= 0 && weight <= 1)) {
    throw new Error(`A mix weight must be from 0 to 1: ${String(weight)}`);
  }
  const a = channels(first);
  const b = channels(second);
  const mixed = a.map((value, index) =>
    Math.round(value * weight + (b[index] ?? 0) * (1 - weight)),
  );
  return `#${mixed.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * WCAG 2 contrast ratio between two colours.
 *
 * @param first - A `#rgb` or `#rrggbb` colour.
 * @param second - A `#rgb` or `#rrggbb` colour.
 * @returns A ratio from 1 (identical) to 21 (black on white).
 * @throws Error if either value is not a hex colour.
 */
export function contrastRatio(first: string, second: string): number {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** The custom properties declared in one block's text, comments removed. */
function declarations(block: string): Record<string, string> {
  const withoutComments = block.replace(/\/\*[\s\S]*?\*\//g, "");
  const tokens: Record<string, string> = {};
  for (const match of withoutComments.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    const name = match[1] ?? "";
    const value = match[2] ?? "";
    tokens[name] = value.trim().toLowerCase();
  }
  return tokens;
}

/**
 * Where the evening theme's `:root` block sits in a stylesheet. It reads
 * up to the first closing brace, so the block must hold declarations only:
 * no nested rule. A test fails if a colour token goes missing that way.
 */
const EVENING_BLOCK =
  /@media\s[^{]*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root\s*\{([^}]*)\}\s*\}/;

/**
 * Read the custom properties declared in a stylesheet's `:root` block:
 * the day theme, and every token that is not a colour.
 *
 * @param css - Stylesheet text.
 * @returns Property names (with the leading `--`) mapped to lower-case values.
 * @throws Error if the stylesheet has no `:root` block.
 */
export function parseTokens(css: string): Record<string, string> {
  const root = /:root\s*\{([^}]*)\}/.exec(css)?.[1];
  if (root === undefined) {
    throw new Error("Stylesheet has no :root block");
  }
  return declarations(root);
}

/**
 * Read the evening theme: the custom properties a stylesheet sets on
 * `:root` when the device asks for a dark colour scheme.
 *
 * @param css - Stylesheet text.
 * @returns Property names (with the leading `--`) mapped to lower-case values.
 * @throws Error if the stylesheet has no evening block.
 */
export function parseEveningTokens(css: string): Record<string, string> {
  const root = EVENING_BLOCK.exec(css)?.[1];
  if (root === undefined) {
    throw new Error("Stylesheet has no evening (dark colour scheme) block");
  }
  return declarations(root);
}

/**
 * A stylesheet with both theme blocks taken out: the rules, which may
 * name a colour only through a token.
 *
 * @param css - Stylesheet text.
 * @returns The text with the day and evening `:root` blocks removed.
 */
export function withoutTokenBlocks(css: string): string {
  return css.replace(EVENING_BLOCK, "").replace(/:root\s*\{[^}]*\}/, "");
}
