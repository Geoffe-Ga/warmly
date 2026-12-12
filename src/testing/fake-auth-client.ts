/**
 * In-memory {@link AuthClient} for unit tests. It must never be part of a
 * production build; the app itself signs in with the stand-in Creekmasons
 * account outside production (`fake-creekmasons.ts`).
 *
 * It keeps the signed-in state in `sessionStorage`, so a page reload behaves
 * like a real signed-in session, and the accounts in `localStorage`, which
 * plays the part of the account service: a second tab is then a second device
 * signing in to the same account. Everything in it is synthetic: there is no
 * server and nothing leaves the page.
 */
import {
  AuthError,
  type AuthClient,
  type AuthSession,
} from "../auth/auth-client";

const STORAGE_KEY = "warmly.fake.auth";
const SERVER_STORAGE_KEY = "warmly.fake.server.accounts";

/**
 * Known accounts as [email, password] pairs, kept in `localStorage` and
 * shared by every tab. A list, not an object keyed by email, so an address
 * such as `__proto__` is just another string. Synthetic values only.
 */
type FakeAccounts = [email: string, password: string][];

function parse<T>(raw: string | null, empty: T): T {
  return raw === null ? empty : (JSON.parse(raw) as T);
}

/** See the module comment. */
export class FakeAuthClient implements AuthClient {
  readonly #session: Storage;
  readonly #server: Storage;

  /**
   * @param session - Holds this tab's signed-in state.
   * @param server - Holds the accounts, standing in for the account service.
   *   A second tab sharing it behaves like a second device.
   */
  constructor(
    session: Storage = sessionStorage,
    server: Storage = localStorage,
  ) {
    this.#session = session;
    this.#server = server;
  }

  #accounts(): FakeAccounts {
    return parse<FakeAccounts>(this.#server.getItem(SERVER_STORAGE_KEY), []);
  }

  #signedIn(): string | null {
    return parse<string | null>(this.#session.getItem(STORAGE_KEY), null);
  }

  #passwordFor(email: string): string | undefined {
    return this.#accounts().find(([known]) => known === email)?.[1];
  }

  isSignedIn(): Promise<boolean> {
    return Promise.resolve(this.#signedIn() !== null);
  }

  /**
   * The fake's account IDs are the account's position in the list, written
   * as a UUID, so they are stable across reloads and obviously synthetic.
   */
  currentSession(): Promise<AuthSession | undefined> {
    const signedIn = this.#signedIn();
    const index = this.#accounts().findIndex(([email]) => email === signedIn);
    return Promise.resolve(
      index < 0
        ? undefined
        : {
            userId: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
            accessToken: "fake-access-token",
          },
    );
  }

  /**
   * Sign in, as the account app would. Not part of {@link AuthClient}: tests
   * use it to set the scene. The first sign-in with an address makes its
   * account; later ones must give the same password.
   *
   * @throws AuthError `invalid_credentials` if the password is wrong.
   */
  signIn(email: string, password: string): Promise<void> {
    const known = this.#passwordFor(email);
    if (known !== undefined && known !== password) {
      return Promise.reject(new AuthError("invalid_credentials"));
    }
    if (known === undefined) {
      this.#server.setItem(
        SERVER_STORAGE_KEY,
        JSON.stringify([...this.#accounts(), [email, password]]),
      );
    }
    this.#session.setItem(STORAGE_KEY, JSON.stringify(email));
    return Promise.resolve();
  }

  reauthenticate(password: string): Promise<void> {
    const signedIn = this.#signedIn();
    return signedIn !== null && this.#passwordFor(signedIn) === password
      ? Promise.resolve()
      : Promise.reject(new AuthError("invalid_credentials"));
  }

  signOut(): Promise<void> {
    this.#session.removeItem(STORAGE_KEY);
    return Promise.resolve();
  }
}
