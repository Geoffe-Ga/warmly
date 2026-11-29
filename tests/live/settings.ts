/**
 * Where the sign-in smoke test points, read from the environment
 * (`scripts/smoke-auth.sh` sets it). The defaults are the local stack that
 * `scripts/auth-stack.sh up` starts.
 */

/** Everything the smoke test needs to know about where it runs. */
export interface SmokeSettings {
  /** The Supabase project's URL. Its auth server is at `/auth/v1`. */
  readonly projectUrl: string;
  /** The project's publishable key. Public by design. */
  readonly publishableKey: string;
  /** The Warmly API's origin. */
  readonly apiOrigin: string;
  /** The local mail catcher, or nothing when a person reads the mail. */
  readonly mailCatcherUrl: string | undefined;
  /** The file a person's pasted links are read from, when there is no catcher. */
  readonly linkFile: string | undefined;
  /**
   * The address to register, with `{tag}` where a fresh tag goes, so each
   * run makes a new account. For example `me+{tag}@example.com`.
   */
  readonly addressPattern: string;
}

const LOCAL_PROJECT = "http://127.0.0.1:54321";
// The local auth server does not look at the key, so any word will do.
const LOCAL_KEY = "local-stack";

/**
 * Say what kind of key this is, from the key alone.
 *
 * A project has keys of two kinds. The publishable one (also called the
 * anon key) is public by design. The secret one (also called the
 * service-role key) can read and change every account, and must never be
 * given to this test, to a script or to an agent. Older projects give both
 * as signed tokens that look alike until the role inside is read.
 *
 * @param key - The key as given.
 * @returns `publishable`, `secret`, or `unknown` when it is neither form.
 */
export function keyKind(key: string): "publishable" | "secret" | "unknown" {
  if (key.startsWith("sb_publishable_")) {
    return "publishable";
  }
  if (key.startsWith("sb_secret_")) {
    return "secret";
  }
  const [, payload] = key.split(".");
  if (key.startsWith("eyJ") && payload !== undefined) {
    try {
      const claims = JSON.parse(
        atob(payload.replaceAll("-", "+").replaceAll("_", "/")),
      ) as { role?: unknown };
      return claims.role === "anon" ? "publishable" : "secret";
    } catch {
      return "unknown";
    }
  }
  return "unknown";
}

/** Whether an address is an https one. An address that is not one is not. */
function isHttps(url: string): boolean {
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

/** Whether a project URL is the local stack's, however it is written. */
function isLocalProject(url: string): boolean {
  try {
    const { hostname, port, protocol } = new URL(url);
    return (
      protocol === "http:" &&
      port === "54321" &&
      ["127.0.0.1", "localhost"].includes(hostname)
    );
  } catch {
    return false;
  }
}

/**
 * Read the settings.
 *
 * @param env - The process environment.
 * @returns The settings, with the local stack's values for what is unset.
 * @throws Error if a hosted project is named without a publishable key, a
 *   way to read its mail, or an address pattern.
 */
export function smokeSettings(
  env: Readonly<Record<string, string | undefined>>,
): SmokeSettings {
  const given = (env["WARMLY_SMOKE_SUPABASE_URL"] ?? LOCAL_PROJECT).replace(
    /\/+$/,
    "",
  );
  const local = isLocalProject(given);
  // The local server issues tokens under one spelling of its address.
  const projectUrl = local ? LOCAL_PROJECT : given;
  const publishableKey =
    env["WARMLY_SMOKE_PUBLISHABLE_KEY"] ?? (local ? LOCAL_KEY : "");
  if (!local && !isHttps(given)) {
    throw new Error(
      "WARMLY_SMOKE_SUPABASE_URL must be an https address: a hosted project is never reached in the clear.",
    );
  }
  if (!local && keyKind(publishableKey) !== "publishable") {
    // Said without the key: it may be one that must not be shown.
    throw new Error(
      "WARMLY_SMOKE_PUBLISHABLE_KEY is not a publishable key. Use the project's publishable (anon) key, never its secret or service-role key.",
    );
  }
  const mailCatcherUrl =
    env["WARMLY_SMOKE_MAIL_URL"] ??
    (local ? "http://127.0.0.1:54324" : undefined);
  const linkFile = env["WARMLY_SMOKE_LINK_FILE"];
  if (mailCatcherUrl === undefined && linkFile === undefined) {
    throw new Error(
      "A hosted project needs WARMLY_SMOKE_LINK_FILE: run scripts/smoke-auth.sh, which sets it.",
    );
  }
  const addressPattern =
    env["WARMLY_SMOKE_ADDRESS"] ??
    (local ? "smoke-{tag}@example.test" : undefined);
  if (addressPattern === undefined || !addressPattern.includes("{tag}")) {
    throw new Error(
      "WARMLY_SMOKE_ADDRESS must be an address you can read, with {tag} in it, such as me+{tag}@example.com.",
    );
  }
  return {
    projectUrl,
    publishableKey,
    apiOrigin: (
      env["WARMLY_SMOKE_API_ORIGIN"] ?? "http://127.0.0.1:8000"
    ).replace(/\/+$/, ""),
    mailCatcherUrl,
    linkFile,
    addressPattern,
  };
}
