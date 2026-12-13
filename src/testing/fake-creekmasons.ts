/**
 * An in-memory Creekmasons account for development, unit tests and the
 * `e2e` build (ADR-0018). It must never be part of a production build;
 * `services.tsx` selects it behind a compile-time condition.
 *
 * The real {@link CreekmasonsAccount} runs on top of it: only Clerk and the
 * account app are stood in for. "Leaving for the account app" signs a
 * synthetic user in at once and comes straight back. Tokens are shaped like
 * Clerk's but signed by nothing: no server ever sees them.
 *
 * Signed-in state is kept in `sessionStorage`, so a second tab is a second
 * device. The user is {@link FAKE_CREEKMASONS_USER} unless
 * {@link FAKE_CREEKMASONS_USER_KEY} names another, for a test with two
 * accounts. Setting {@link FAKE_NO_PLAN_KEY} in `localStorage` makes the
 * account's plan leave Warmly out.
 */
import { ApiError } from "../api/client";
import { AuthError } from "../auth/auth-client";
import {
  CREEKMASONS_RETURN_PATH,
  CreekmasonsAccount,
  type AccountLocation,
  type ClerkBrowser,
} from "../auth/creekmasons-account";
import type { SyncTransport } from "../sync/transport";

/** The stand-in Clerk instance. Never contacted. */
export const FAKE_CREEKMASONS_ISSUER = "https://clerk.creekmasons.example";
/** The stand-in account app. Never contacted. */
export const FAKE_CREEKMASONS_ACCOUNT = "https://auth.creekmasons.example";
/** The synthetic Creekmasons user signed in unless a test names another. */
export const FAKE_CREEKMASONS_USER = "user_fakeCreekmasons1";
/**
 * Set in `sessionStorage` to the Clerk user ID (`user_` and letters or
 * digits) the account app should sign in as next.
 */
export const FAKE_CREEKMASONS_USER_KEY = "warmly.fake.creekmasons.user";
/** Every synthetic user's password, for proving the first factor again. */
export const FAKE_CREEKMASONS_PASSWORD = "creekmasons fake password";
/** Set to "1" in `localStorage` to take Warmly out of the plan. */
export const FAKE_NO_PLAN_KEY = "warmly.fake.creekmasons.no-plan";

const SESSION_KEY = "warmly.fake.creekmasons.session";

function encode(value: unknown): string {
  return btoa(JSON.stringify(value))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

function fakeToken(user: string): string {
  return [
    encode({ alg: "none", typ: "fake" }),
    encode({ iss: FAKE_CREEKMASONS_ISSUER, sub: user }),
    "unsigned",
  ].join(".");
}

/** Clerk's session, kept in `sessionStorage`. */
class FakeClerkBrowser implements ClerkBrowser {
  readonly #session: Storage;

  constructor(session: Storage) {
    this.#session = session;
  }

  token(): Promise<string | undefined> {
    const user = this.#session.getItem(SESSION_KEY);
    return Promise.resolve(user === null ? undefined : fakeToken(user));
  }

  reverify(password: string): Promise<void> {
    return password === FAKE_CREEKMASONS_PASSWORD
      ? Promise.resolve()
      : Promise.reject(new AuthError("invalid_credentials"));
  }

  signOut(): Promise<void> {
    this.#session.removeItem(SESSION_KEY);
    return Promise.resolve();
  }
}

/**
 * Build the stand-in.
 *
 * @param session - This tab's storage.
 * @param location - The page's location, left for the return path.
 * @returns A real {@link CreekmasonsAccount} on a stand-in Clerk.
 */
export function createFakeCreekmasons(
  session: Storage,
  location: AccountLocation,
): CreekmasonsAccount {
  const browser = new FakeClerkBrowser(session);
  return new CreekmasonsAccount({
    config: {
      accountUrl: FAKE_CREEKMASONS_ACCOUNT,
      frontendApi: FAKE_CREEKMASONS_ISSUER,
    },
    loadBrowser: () => Promise.resolve(browser),
    storage: session,
    location: {
      origin: location.origin,
      // The account app "signs in" at once and sends the person back.
      assign: () => {
        session.setItem(
          SESSION_KEY,
          session.getItem(FAKE_CREEKMASONS_USER_KEY) ?? FAKE_CREEKMASONS_USER,
        );
        location.assign(CREEKMASONS_RETURN_PATH);
      },
    },
  });
}

/**
 * Refuse sync the way the API refuses a Creekmasons account without the
 * plan, while `lacksPlan` says so.
 *
 * @param transport - The in-memory server's transport.
 * @param lacksPlan - Whether the signed-in account's plan leaves Warmly out.
 * @param onPlanRequired - Told on each refusal, as the API client would.
 * @returns The gated transport.
 */
export function fakePlanGate(
  transport: SyncTransport,
  lacksPlan: () => boolean,
  onPlanRequired: () => void,
): SyncTransport {
  const check = (): void => {
    if (lacksPlan()) {
      onPlanRequired();
      throw new ApiError("plan_required");
    }
  };
  return {
    push: async (operations) => {
      check();
      return transport.push(operations);
    },
    pull: async (cursor) => {
      check();
      return transport.pull(cursor);
    },
  };
}
