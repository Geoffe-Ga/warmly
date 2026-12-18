/**
 * The frontend's security headers: one definition used by the preview server,
 * the build (which also embeds the policy as a `<meta>` tag) and the E2E tests.
 * The production host configuration must send exactly these headers.
 *
 * PRD §4.2 [SEC-007]: strong CSP, XSS prevention and security headers.
 */

/** Origins the app may connect to besides its own. */
export interface ConnectSources {
  /** Origin of the Warmly API, when it is not served from the app's origin. */
  readonly apiOrigin?: string;
  /**
   * Origin of the Creekmasons Clerk instance's Frontend API (ADR-0018,
   * ADR-0019), the only sign-in service.
   * Only `connect-src`: Clerk's code is served from the app's own origin.
   */
  readonly clerkOrigin?: string;
}

/**
 * Work out the extra origins from the build's environment variables.
 *
 * The Clerk origin is taken from `VITE_CLERK_FRONTEND_API`, the same variable
 * the app reads, so the policy can never allow a different host from the one
 * the app actually calls.
 *
 * @param env - Build-time variables.
 * @returns The origins to allow. Unset variables allow nothing extra.
 * @throws TypeError if `VITE_CLERK_FRONTEND_API` is set but is not a URL.
 */
export function connectSourcesFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): ConnectSources {
  const apiOrigin = env["VITE_API_ORIGIN"];
  const clerkUrl = env["VITE_CLERK_FRONTEND_API"];
  return {
    ...(apiOrigin ? { apiOrigin } : {}),
    ...(clerkUrl ? { clerkOrigin: new URL(clerkUrl).origin } : {}),
  };
}

/**
 * The AI providers a person may send their own text to, with their own
 * key, after agreeing to that one request (ADR-0007). These are the
 * origins in `PROVIDERS` (`src/ai/config.ts`); a test holds the two
 * together. Nothing is sent to either unless the person asks.
 */
export const AI_PROVIDER_ORIGINS: readonly string[] = [
  "https://api.openai.com",
  "https://api.anthropic.com",
];

const SELF = "'self'";
const NONE = "'none'";

// An exact https origin: scheme, a literal host name, an optional port. No
// path, no wildcard and no CSP keyword can match.
const HTTPS_ORIGIN = /^https:\/\/[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/;

function isOrigin(value: string): boolean {
  return HTTPS_ORIGIN.test(value);
}

/**
 * Build the Content Security Policy directives.
 *
 * Everything is denied by default. Scripts and styles load from the app's own
 * origin only, with no inline code and no `eval`. `connect-src` is an explicit
 * allowlist: the app's own services and the two AI providers of ADR-0007.
 *
 * @param sources - Extra origins the app must reach.
 * @returns Directive names mapped to their source lists, in a stable order.
 * @throws Error if a source is not a bare `https://` origin.
 */
export function cspDirectives(
  sources: ConnectSources = {},
): ReadonlyMap<string, readonly string[]> {
  const extra = [sources.apiOrigin, sources.clerkOrigin].filter(
    (origin) => origin !== undefined,
  );
  for (const origin of extra) {
    if (!isOrigin(origin)) {
      throw new Error(`connect-src entries must be https origins: ${origin}`);
    }
  }
  return new Map<string, readonly string[]>([
    ["default-src", [NONE]],
    ["script-src", [SELF]],
    ["style-src", [SELF]],
    ["img-src", [SELF]],
    ["font-src", [SELF]],
    ["manifest-src", [SELF]],
    ["worker-src", [SELF]],
    ["connect-src", [SELF, ...extra, ...AI_PROVIDER_ORIGINS]],
    ["form-action", [SELF]],
    ["base-uri", [NONE]],
    ["frame-ancestors", [NONE]],
  ]);
}

/** Directives a `<meta>` policy cannot express; browsers ignore them there. */
const HEADER_ONLY_DIRECTIVES = new Set(["frame-ancestors"]);

function serialise(directives: Iterable<[string, readonly string[]]>): string {
  return [...directives]
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

/**
 * The policy as an HTTP header value.
 *
 * @param sources - Extra origins the app must reach.
 * @returns The `Content-Security-Policy` header value.
 */
export function cspHeader(sources: ConnectSources = {}): string {
  return serialise(cspDirectives(sources));
}

/**
 * The policy for a `<meta http-equiv>` tag. It is a second line of defence in
 * case a host is misconfigured; `frame-ancestors` only works as a header.
 *
 * @param sources - Extra origins the app must reach.
 * @returns The policy without header-only directives.
 */
export function cspMeta(sources: ConnectSources = {}): string {
  return serialise(
    [...cspDirectives(sources)].filter(
      ([name]) => !HEADER_ONLY_DIRECTIVES.has(name),
    ),
  );
}

/**
 * Every security header the frontend must be served with.
 *
 * @param sources - Extra origins the app must reach.
 * @returns Header names mapped to values.
 */
export function securityHeaders(
  sources: ConnectSources = {},
): Record<string, string> {
  return {
    "Content-Security-Policy": cspHeader(sources),
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Permissions-Policy":
      "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
  };
}
