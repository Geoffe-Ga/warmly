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

/**
 * Read the settings.
 *
 * @param env - The process environment.
 * @returns The settings, with the local stack's values for what is unset.
 * @throws Error if a hosted project is named without a way to read its mail.
 */
export function smokeSettings(
  env: Readonly<Record<string, string | undefined>>,
): SmokeSettings {
  const projectUrl = (
    env["WARMLY_SMOKE_SUPABASE_URL"] ?? LOCAL_PROJECT
  ).replace(/\/+$/, "");
  const local = projectUrl === LOCAL_PROJECT;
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
    publishableKey: env["WARMLY_SMOKE_PUBLISHABLE_KEY"] ?? "local-stack",
    apiOrigin: (
      env["WARMLY_SMOKE_API_ORIGIN"] ?? "http://127.0.0.1:8000"
    ).replace(/\/+$/, ""),
    mailCatcherUrl,
    linkFile,
    addressPattern,
  };
}
