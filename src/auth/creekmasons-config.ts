/**
 * Where the Creekmasons account lives, read from the build's environment
 * (ADR-0018). Creekmasons is the Workshop's shared account, run on a Clerk
 * instance. It is identity only: it never touches a key.
 */

/** The settings Warmly needs to sign someone in with Creekmasons. */
export interface CreekmasonsConfig {
  /** Origin of the account app, which owns sign-in and the pricing page. */
  readonly accountUrl: string;
  /**
   * Origin of the Clerk instance's Frontend API. It is the `iss` of every
   * session token, and the one extra origin the page may connect to for it.
   */
  readonly frontendApi: string;
  /** The instance's publishable key. Public by design. */
  readonly publishableKey: string;
}

// An exact https origin: scheme, a literal host name, an optional port.
const HTTPS_ORIGIN = /^https:\/\/[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/;
// Clerk's publishable keys. A secret key (`sk_`) never matches.
const PUBLISHABLE_KEY = /^pk_(live|test)_[A-Za-z0-9+/=_-]{1,512}$/;

function origin(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.endsWith("/") ? value.slice(0, -1) : value;
  return HTTPS_ORIGIN.test(trimmed) ? trimmed : undefined;
}

function publishableKey(value: unknown): string | undefined {
  return typeof value === "string" && PUBLISHABLE_KEY.test(value)
    ? value
    : undefined;
}

/**
 * Read the Creekmasons settings.
 *
 * Every value must be present and well formed, or Creekmasons sign-in is off:
 * a half-configured build never offers a way in that cannot work.
 *
 * @param env - The build-time variables.
 * @returns The settings, or `undefined` when Creekmasons is off.
 */
export function readCreekmasonsConfig(
  env: Readonly<Record<string, unknown>>,
): CreekmasonsConfig | undefined {
  const accountUrl = origin(env["VITE_CREEKMASONS_ACCOUNT_URL"]);
  const frontendApi = origin(env["VITE_CLERK_FRONTEND_API"]);
  const key = publishableKey(env["VITE_CLERK_PUBLISHABLE_KEY"]);
  if (
    accountUrl === undefined ||
    frontendApi === undefined ||
    key === undefined
  ) {
    return undefined;
  }
  return { accountUrl, frontendApi, publishableKey: key };
}
