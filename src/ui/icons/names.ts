/**
 * The names of the icons in the set (issue #156). Plain data, apart from
 * the drawings, so the route table can name an icon without importing UI.
 */

/** Every icon in the set. */
export const ICON_NAMES = [
  "journal",
  "reflect",
  "cards",
  "collections",
  "lock",
  "sync",
  "devices",
  "settings",
  "heart",
  "check",
] as const;

/** The name of an icon in the set. */
export type IconName = (typeof ICON_NAMES)[number];
