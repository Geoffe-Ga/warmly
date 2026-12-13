/**
 * The account-authentication seam. Screens depend on this interface only, so
 * the Creekmasons account (`creekmasons-account.ts`), the in-memory double and
 * the "unavailable" stand-in are interchangeable.
 *
 * Signing in happens on the Creekmasons account app (ADR-0019), so there is no
 * registration, email sign-in or password reset here.
 *
 * Authentication proves who the user is. It never unlocks their data: that
 * takes key material from the {@link KeyVault} (PRD DEV-006).
 */

/** Why an authentication request failed. */
export type AuthErrorCode =
  | "invalid_credentials"
  | "password_not_set"
  | "rate_limited"
  | "offline"
  | "refused"
  | "unavailable";

/** A failed authentication request, with a code the UI can explain. */
export class AuthError extends Error {
  readonly code: AuthErrorCode;

  constructor(code: AuthErrorCode) {
    super(`Authentication failed: ${code}`);
    this.name = "AuthError";
    this.code = code;
  }
}

/** Who is signed in, and the credential the Warmly API accepts for them. */
export interface AuthSession {
  /** The account's ID. It is the owner every record is bound to. */
  readonly userId: string;
  /**
   * A short-lived access token. Never store or log it. Empty when the
   * sign-in service gave none: the owner is still known, so the journal
   * unlocks, and nothing can be sent.
   */
  readonly accessToken: string;
  /**
   * Set, with an empty token, when the sign-in service was reached and
   * would not give a token. That is not being offline, and waiting does
   * not fix it: the person has to sign in again.
   */
  readonly tokenRefused?: true;
}

/** A signed-in account: who it is, proving it again, and signing out. */
export interface AuthClient {
  /** Whether a signed-in session already exists, for example after a reload. */
  isSignedIn(): Promise<boolean>;
  /** The signed-in session, or `undefined` when signed out. */
  currentSession(): Promise<AuthSession | undefined>;
  /**
   * Prove again that the person at this device is the account's owner,
   * before something that cannot be undone. With Creekmasons this is a
   * fresh check of the first factor, the account's password; the session
   * continues, and its next token says when that check was made (the `fva`
   * claim), which is what the API judges.
   *
   * @throws AuthError `invalid_credentials` if the check does not pass: the
   *   password is wrong, or there is no session to check it against.
   *   `password_not_set` if the account has no password to check.
   *   `rate_limited` (too many attempts, or the account is locked for a
   *   while), `offline` or `refused` if it could not be made.
   */
  reauthenticate(password: string): Promise<void>;
  /**
   * End the session on this device. The local session is always removed,
   * whether or not the server could be told.
   */
  signOut(): Promise<void>;
}

/**
 * Stand-in used by builds with no Creekmasons instance configured. Nobody is
 * ever signed in, and proving the password fails with `unavailable`, so the
 * app says so plainly instead of pretending to sign anyone in.
 */
export class UnavailableAuthClient implements AuthClient {
  isSignedIn(): Promise<boolean> {
    return Promise.resolve(false);
  }

  currentSession(): Promise<AuthSession | undefined> {
    return Promise.resolve(undefined);
  }

  reauthenticate(): Promise<void> {
    return Promise.reject(new AuthError("unavailable"));
  }

  signOut(): Promise<void> {
    return Promise.resolve();
  }
}
