/**
 * The single route table for Warmly (ADR-0001).
 *
 * This module is plain data with no UI imports, so the router, the screens and
 * the Playwright accessibility sweep can all read the same list.
 *
 * Privacy rule (PRD SEC-007): a URL may carry opaque record IDs only. Journal
 * text, search queries and card text must never be placed in a path or query
 * string, so parameters are restricted to {@link OPAQUE_ID}.
 */

/** Identifier of every screen in the MVP. */
export type RouteId =
  | "home"
  | "journal"
  | "journal-new"
  | "journal-entry"
  | "journal-edit"
  | "after-conversation"
  | "sync-conflicts"
  | "reflect"
  | "reflect-session"
  | "prepare"
  | "collection"
  | "card"
  | "suggest-cards"
  | "present"
  | "print"
  | "settings"
  | "devices"
  | "approve-device"
  | "rotate-recovery-key"
  | "onboarding"
  | "verify-email"
  | "recovery-key"
  | "sign-in"
  | "sign-in-creekmasons"
  | "reset-password"
  | "new-password"
  | "recover"
  | "add-device"
  | "device-revoked"
  | "trust-device"
  | "locked"
  | "help"
  | "privacy"
  | "workshop-plan";

/**
 * Who may see a screen:
 * - `public`: signed-out visitors (sign-in and registration).
 * - `locked`: a signed-in user whose data is still locked (unlock, recovery).
 * - `private`: an unlocked user. Everything that can show private content.
 * - `open`: anyone, in any state. Only for screens of fixed words that
 *   show nothing private, such as what the product is and is not.
 */
export type RouteAccess = "public" | "locked" | "private" | "open";

/** One entry in the route table. */
export interface RouteDef {
  /** Stable identifier used to look up the screen component. */
  readonly id: RouteId;
  /** Path pattern. Segments starting with `:` are opaque-ID parameters. */
  readonly path: string;
  /** Screen title: shown as the page heading and in the document title. */
  readonly title: string;
  /** One sentence describing what the finished screen will do. */
  readonly summary: string;
  /** Which session state may see this screen. */
  readonly access: RouteAccess;
}

/** A navigation link: a visible label and the path it leads to. */
export interface NavItem {
  readonly label: string;
  readonly path: string;
}

/** Values substituted into the `:name` segments of a route path. */
export type RouteParams = Readonly<Record<string, string>>;

/** What a path parameter may look like: an opaque record ID, never user text. */
export const OPAQUE_ID = /^[A-Za-z0-9-]{1,64}$/;

/** Every MVP screen, in the order the product presents them. */
export const ROUTES: readonly RouteDef[] = [
  {
    id: "home",
    path: "/",
    title: "Warmly",
    summary: "Your private journal and conversation aid.",
    access: "private",
  },
  {
    id: "journal",
    path: "/journal",
    title: "Journal",
    summary: "Your entries in date order, with search.",
    access: "private",
  },
  {
    id: "journal-new",
    path: "/journal/new",
    title: "New journal entry",
    summary: "Three questions to answer in your own words.",
    access: "private",
  },
  {
    id: "journal-entry",
    path: "/journal/entries/:id",
    title: "Journal entry",
    summary: "One entry, which you can read, edit or delete.",
    access: "private",
  },
  {
    id: "journal-edit",
    path: "/journal/entries/:id/edit",
    title: "Edit journal entry",
    summary: "Change what one of your entries says.",
    access: "private",
  },
  {
    id: "after-conversation",
    path: "/journal/after-conversation/:id",
    title: "After a conversation",
    summary: "Three optional questions for after a conversation you had.",
    access: "private",
  },
  {
    id: "sync-conflicts",
    path: "/sync/conflicts",
    title: "Changed in two places",
    summary: "Choose between two versions of an entry.",
    access: "private",
  },
  {
    id: "reflect",
    path: "/reflect",
    title: "Reflect",
    summary: "Ask your own question about your own journal.",
    access: "private",
  },
  {
    id: "reflect-session",
    path: "/reflect/sessions/:id",
    title: "Reflection",
    summary: "One private conversation about your journal.",
    access: "private",
  },
  {
    id: "prepare",
    path: "/prepare",
    title: "Prepare for a Conversation",
    summary: "Your private collections of conversation cards.",
    access: "private",
  },
  {
    id: "collection",
    path: "/prepare/collections/:id",
    title: "Collection",
    summary: "The cards in one collection, in the order you chose.",
    access: "private",
  },
  {
    id: "card",
    path: "/prepare/collections/:id/cards/:cardId",
    title: "Card",
    summary: "One conversation card, which you can rewrite freely.",
    access: "private",
  },
  {
    id: "suggest-cards",
    path: "/prepare/collections/:id/suggest",
    title: "Suggest cards",
    summary: "Pick journal entries and ask AI to draft cards from them.",
    access: "private",
  },
  {
    id: "present",
    path: "/prepare/collections/:id/present",
    title: "Presentation",
    summary: "One card at a time, in large text.",
    access: "private",
  },
  {
    id: "print",
    path: "/prepare/collections/:id/print",
    title: "Print",
    summary: "A clean printable copy of one collection.",
    access: "private",
  },
  {
    id: "settings",
    path: "/settings",
    title: "Settings",
    summary: "Your account, AI provider and privacy settings.",
    access: "private",
  },
  {
    id: "devices",
    path: "/settings/devices",
    title: "Manage Devices",
    summary: "The devices that can open your journal.",
    access: "private",
  },
  {
    id: "approve-device",
    path: "/settings/devices/approve",
    title: "Approve a new device",
    summary: "Let a device you are signing in on open your journal.",
    access: "private",
  },
  {
    id: "rotate-recovery-key",
    path: "/settings/recovery-key",
    title: "Replace your recovery key",
    summary: "Swap your recovery key for a new one. The old key stops working.",
    access: "private",
  },

  {
    id: "onboarding",
    path: "/welcome",
    title: "Create your account",
    summary:
      "Your journal is private to you. Start with an email and a password.",
    access: "public",
  },
  {
    id: "verify-email",
    path: "/welcome/verify",
    title: "Check your email",
    summary: "Confirm your email address to continue.",
    access: "public",
  },
  {
    id: "recovery-key",
    path: "/welcome/recovery-key",
    title: "Save your recovery key",
    summary: "The only way back into your journal if you lose your devices.",
    access: "locked",
  },
  {
    id: "sign-in",
    path: "/sign-in",
    title: "Sign in",
    summary: "Sign in to your own account.",
    access: "public",
  },
  {
    id: "sign-in-creekmasons",
    path: "/sign-in/creekmasons",
    title: "Sign in with Creekmasons",
    summary: "Finish signing in with your Creekmasons account.",
    access: "public",
  },
  {
    id: "reset-password",
    path: "/sign-in/reset",
    title: "Reset your password",
    summary: "Get a link to choose a new password.",
    access: "public",
  },
  {
    id: "new-password",
    path: "/sign-in/new-password",
    title: "Choose a new password",
    summary: "Set a new password from the link we emailed you.",
    access: "public",
  },
  {
    id: "recover",
    path: "/recover",
    title: "Unlock with your recovery key",
    summary: "Use your recovery key to open your journal on this device.",
    access: "locked",
  },
  {
    id: "add-device",
    path: "/recover/another-device",
    title: "Approve from another device",
    summary:
      "Open your journal here with the help of a device you already use.",
    access: "locked",
  },
  {
    id: "device-revoked",
    path: "/removed",
    title: "This device was removed",
    summary: "This device can no longer open or sync your journal.",
    access: "public",
  },
  {
    id: "trust-device",
    path: "/unlock/trust-device",
    title: "Unlock this device more easily",
    summary:
      "Set a passphrase so this device can unlock without your recovery key.",
    access: "private",
  },
  {
    id: "locked",
    path: "/locked",
    title: "Warmly is locked",
    summary: "Your journal is closed. Unlock it to continue.",
    access: "locked",
  },
  {
    id: "help",
    path: "/help",
    title: "What Warmly is and is not",
    summary:
      "Warmly is a private journal and a memory aid. It is not therapy, a crisis service or a judge.",
    access: "open",
  },
  {
    id: "privacy",
    path: "/privacy",
    title: "Privacy and its limits",
    summary:
      "What Warmly keeps private, what it cannot, and what happens to what you write.",
    access: "open",
  },
  {
    id: "workshop-plan",
    path: "/plan",
    title: "Your plan doesn't include Warmly",
    summary:
      "A Creekmasons account syncs with Warmly when its plan includes it.",
    access: "open",
  },
];

/** The three primary Home actions, exactly as PRD UX-001 specifies. */
export const PRIMARY_ACTIONS: readonly NavItem[] = [
  { label: "Journal", path: "/journal" },
  { label: "Reflect", path: "/reflect" },
  { label: "Prepare for a Conversation", path: "/prepare" },
];

/** Secondary navigation (PRD UX-001): collections, settings, devices. */
export const SECONDARY_NAV: readonly NavItem[] = [
  { label: "Collections", path: "/prepare" },
  { label: "Settings", path: "/settings" },
  { label: "Manage Devices", path: "/settings/devices" },
];

/**
 * Every link in the menu: the secondary navigation, then the two pages
 * that say what Warmly is and what is private.
 */
export const MENU_NAV: readonly NavItem[] = [
  ...SECONDARY_NAV,
  { label: "What Warmly is and is not", path: "/help" },
  { label: "Privacy and its limits", path: "/privacy" },
];

/**
 * Build the concrete path for a route.
 *
 * @param id - The route to link to.
 * @param params - A value for each `:name` segment in the route's path.
 * @returns The path, ready to use as an `href`.
 * @throws Error if a parameter is missing or is not an opaque ID.
 */
export function pathFor(id: RouteId, params: RouteParams = {}): string {
  const route = ROUTES.find((candidate) => candidate.id === id);
  if (!route) {
    throw new Error(`Unknown route: ${id}`);
  }
  return route.path.replace(/:([A-Za-z]+)/g, (_segment, name: string) => {
    const value = params[name];
    if (value === undefined) {
      throw new Error(`Missing parameter "${name}" for route ${id}`);
    }
    if (!OPAQUE_ID.test(value)) {
      throw new Error(`Parameter "${name}" must be an opaque ID`);
    }
    return value;
  });
}
