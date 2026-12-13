/**
 * Signing in with a Creekmasons account (ADR-0018), the only way to sign in
 * to Warmly (ADR-0019).
 *
 * The person signs in on the Workshop's account app, which sends them back
 * to {@link CREEKMASONS_RETURN_PATH}. Warmly then asks Clerk's browser SDK,
 * loaded on demand, for a short-lived session token and sends it to the
 * Warmly API, which verifies it. Nothing here proves anything: the browser
 * reads the token's issuer and subject only to name the account's local
 * databases, exactly as the API names the account.
 *
 * What is kept in storage is which account signed in this way, never a
 * token. Clerk keeps its own session.
 */
import { AuthError } from "./auth-client";
import type { AuthClient, AuthSession } from "./auth-client";
import type { CreekmasonsConfig } from "./creekmasons-config";
import { creekmasonsOwnerId } from "./creekmasons-owner";

/** Where the account app sends the person back to. */
export const CREEKMASONS_RETURN_PATH = "/sign-in/creekmasons";

const STORAGE_KEY = "warmly.creekmasons";
const CLERK_USER = /^user_[A-Za-z0-9]{1,64}$/;

/** The little of Clerk's browser SDK that Warmly uses. */
export interface ClerkBrowser {
  /**
   * The current session's token.
   *
   * @param fresh - Skip Clerk's cache, for claims that must be current.
   * @returns The token, or `undefined` when Clerk has no session. That is
   *   an answer, never "not loaded yet": it ends the Warmly sign-in.
   * @throws AuthError `offline` when Clerk cannot be reached, `refused`
   *   when it answered and would not give a token.
   */
  token(fresh: boolean): Promise<string | undefined>;
  /**
   * Verify the first factor (the password) again.
   *
   * @throws AuthError `invalid_credentials`, `password_not_set`,
   *   `rate_limited`, `offline` or `refused`.
   */
  reverify(password: string): Promise<void>;
  /** End the Clerk session on this browser. */
  signOut(): Promise<void>;
}

/** The storage this needs: `localStorage` in production. */
export type AccountStorage = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem"
>;

/** Where the page is, and how to leave it. */
export interface AccountLocation {
  readonly origin: string;
  assign(url: string): void;
}

/** What {@link CreekmasonsAccount} is built from. */
export interface CreekmasonsDeps {
  readonly config: Pick<CreekmasonsConfig, "accountUrl" | "frontendApi">;
  /** Loads Clerk's browser SDK. Called only when a Clerk session is needed. */
  readonly loadBrowser: () => Promise<ClerkBrowser>;
  readonly storage: AccountStorage;
  readonly location: AccountLocation;
}

type Stored =
  | { readonly state: "pending" }
  | { readonly state: "signed_in"; readonly owner: string };

function readStored(storage: AccountStorage): Stored | undefined {
  try {
    const value: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? "null");
    if (typeof value !== "object" || value === null || !("state" in value)) {
      return undefined;
    }
    if (value.state === "pending") {
      return { state: "pending" };
    }
    if (
      value.state === "signed_in" &&
      "owner" in value &&
      typeof value.owner === "string"
    ) {
      return { state: "signed_in", owner: value.owner };
    }
  } catch {
    // A damaged record is no record.
  }
  return undefined;
}

function claims(token: string): Record<string, unknown> | undefined {
  const parts = token.split(".");
  if (parts.length !== 3) {
    return undefined;
  }
  try {
    const base64 = (parts[1] ?? "").replaceAll("-", "+").replaceAll("_", "/");
    // The payload is UTF-8 JSON in unpadded base64url; atob gives bytes,
    // so decode them as UTF-8 or a non-ASCII claim names the wrong owner.
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const value: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    );
    return typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

/** The Warmly account, signed in with Creekmasons. See the module comment. */
export class CreekmasonsAccount implements AuthClient {
  readonly #deps: CreekmasonsDeps;
  #browser: Promise<ClerkBrowser> | undefined;
  #freshNext = false;
  #finishing: Promise<boolean> | undefined;

  constructor(deps: CreekmasonsDeps) {
    this.#deps = deps;
  }

  /** The account app's pricing page. Plan names and prices live there. */
  get pricingUrl(): string {
    return `${this.#deps.config.accountUrl}/pricing`;
  }

  /** Leave for the account app's sign-in page. */
  begin(): void {
    this.#store({ state: "pending" });
    const back = `${this.#deps.location.origin}${CREEKMASONS_RETURN_PATH}`;
    this.#deps.location.assign(
      `${this.#deps.config.accountUrl}/sign-in?redirect_url=${encodeURIComponent(back)}`,
    );
  }

  /** Whether this browser left to sign in and has not finished. */
  pending(): boolean {
    return readStored(this.#deps.storage)?.state === "pending";
  }

  /** Whether someone is signed in to Warmly with Creekmasons here. */
  active(): boolean {
    return readStored(this.#deps.storage)?.state === "signed_in";
  }

  /** Whether someone is signed in here; see {@link active}. */
  isSignedIn(): Promise<boolean> {
    return Promise.resolve(this.active());
  }

  /** The signed-in session; see {@link session}. */
  currentSession(): Promise<AuthSession | undefined> {
    return this.session();
  }

  /**
   * Finish signing in, back from the account app.
   *
   * @returns `true` if a Creekmasons account is now signed in.
   * @throws AuthError `offline` if Clerk cannot be reached; the sign-in
   *   stays pending, so it can be tried again.
   */
  finish(): Promise<boolean> {
    // A return page can ask twice (a re-run effect, a double mount); both
    // callers share one attempt, so two refusals never race to sign out.
    this.#finishing ??= this.#finish().finally(() => {
      this.#finishing = undefined;
    });
    return this.#finishing;
  }

  async #finish(): Promise<boolean> {
    if (!this.pending()) {
      return false;
    }
    const browser = await this.#load();
    const token = await browser.token(true);
    const owner = token === undefined ? undefined : await this.#owner(token);
    if (owner === undefined) {
      this.#deps.storage.removeItem(STORAGE_KEY);
      if (token !== undefined) {
        await browser.signOut().catch(() => undefined);
      }
      return false;
    }
    this.#store({ state: "signed_in", owner });
    return true;
  }

  /**
   * The signed-in session, if Creekmasons is how this browser signed in.
   *
   * While Clerk gives no token, the owner is still known, so the journal
   * can unlock; the token is empty. If Clerk could not be reached, the API
   * client treats that as offline. If Clerk answered and refused, the
   * session says so (`tokenRefused`), so a fault that will not pass does
   * not look like being offline for ever.
   *
   * Only Clerk saying there is no session, or naming another account, ends
   * the sign-in here. That removes the note of who signed in and nothing
   * else: the journal on this device is not touched.
   *
   * @returns The session, or `undefined`.
   */
  async session(): Promise<AuthSession | undefined> {
    const stored = readStored(this.#deps.storage);
    if (stored?.state !== "signed_in") {
      return undefined;
    }
    let token: string | undefined;
    try {
      const browser = await this.#load();
      token = await browser.token(this.#freshNext);
      this.#freshNext = false;
    } catch (error) {
      const offline = { userId: stored.owner, accessToken: "" };
      return error instanceof AuthError && error.code === "refused"
        ? { ...offline, tokenRefused: true }
        : offline;
    }
    if (token === undefined || (await this.#owner(token)) !== stored.owner) {
      this.#deps.storage.removeItem(STORAGE_KEY);
      return undefined;
    }
    return { userId: stored.owner, accessToken: token };
  }

  /**
   * Verify the password again, so the next token says the first factor is
   * recent.
   *
   * @throws AuthError as {@link ClerkBrowser.reverify}.
   */
  async reauthenticate(password: string): Promise<void> {
    const browser = await this.#load();
    await browser.reverify(password);
    this.#freshNext = true;
  }

  /**
   * Forget the account here, then end the Clerk session on this browser if
   * it can be reached. Never fails.
   */
  async signOut(): Promise<void> {
    const used = readStored(this.#deps.storage) !== undefined;
    this.#deps.storage.removeItem(STORAGE_KEY);
    if (!used && this.#browser === undefined) {
      return;
    }
    try {
      await (await this.#load()).signOut();
    } catch {
      // Signed out here; the Clerk session ends when it expires.
    }
  }

  #store(value: Stored): void {
    this.#deps.storage.setItem(STORAGE_KEY, JSON.stringify(value));
  }

  #load(): Promise<ClerkBrowser> {
    if (this.#browser === undefined) {
      const loading = this.#deps.loadBrowser();
      this.#browser = loading;
      loading.catch(() => {
        if (this.#browser === loading) {
          this.#browser = undefined;
        }
      });
    }
    return this.#browser;
  }

  async #owner(token: string): Promise<string | undefined> {
    const values = claims(token);
    const subject = values?.["sub"];
    if (
      values?.["iss"] !== this.#deps.config.frontendApi ||
      typeof subject !== "string" ||
      !CLERK_USER.test(subject)
    ) {
      return undefined;
    }
    return creekmasonsOwnerId(this.#deps.config.frontendApi, subject);
  }
}
