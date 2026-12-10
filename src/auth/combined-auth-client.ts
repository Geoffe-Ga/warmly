/**
 * Warmly's own accounts and Creekmasons accounts behind one
 * {@link AuthClient} (ADR-0018). Whichever way this browser signed in is the
 * session the app uses. Registration, email sign-in and password resets are
 * Warmly's own; a Creekmasons account does those on the account app.
 */
import type { AuthClient, AuthSession } from "./auth-client";
import type { CreekmasonsAccount } from "./creekmasons-account";

/** What this needs of {@link CreekmasonsAccount}. */
export type CreekmasonsSession = Pick<
  CreekmasonsAccount,
  "active" | "session" | "reauthenticate" | "signOut"
>;

/** See the module comment. */
export class CombinedAuthClient implements AuthClient {
  readonly #own: AuthClient;
  readonly #creekmasons: CreekmasonsSession;

  constructor(own: AuthClient, creekmasons: CreekmasonsSession) {
    this.#own = own;
    this.#creekmasons = creekmasons;
  }

  isSignedIn(): Promise<boolean> {
    return this.#creekmasons.active()
      ? Promise.resolve(true)
      : this.#own.isSignedIn();
  }

  currentSession(): Promise<AuthSession | undefined> {
    return this.#creekmasons.active()
      ? this.#creekmasons.session()
      : this.#own.currentSession();
  }

  register(email: string, password: string): Promise<void> {
    return this.#own.register(email, password);
  }

  completeVerification(): Promise<boolean> {
    return this.#own.completeVerification();
  }

  signIn(email: string, password: string): Promise<void> {
    return this.#own.signIn(email, password);
  }

  reauthenticate(password: string): Promise<void> {
    return this.#creekmasons.active()
      ? this.#creekmasons.reauthenticate(password)
      : this.#own.reauthenticate(password);
  }

  async signOut(): Promise<void> {
    await Promise.all([this.#creekmasons.signOut(), this.#own.signOut()]);
  }

  requestPasswordReset(email: string): Promise<void> {
    return this.#own.requestPasswordReset(email);
  }

  completePasswordReset(newPassword: string): Promise<void> {
    return this.#own.completePasswordReset(newPassword);
  }
}
