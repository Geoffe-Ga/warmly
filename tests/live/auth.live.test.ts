/**
 * The sign-in smoke test: the app's real auth client and the API's real
 * token check against a real Supabase Auth server (issue 78; PRD §2.1, §8,
 * SEC-006).
 *
 * Everywhere else the auth server is a stand-in. This is the one place
 * where what the code assumes about the server (the names of its errors,
 * where a token says the address was verified, what a used link does) is
 * checked against the server itself.
 *
 * It runs against the local stack (`scripts/auth-stack.sh up`) or a hosted
 * project, and is started by `scripts/smoke-auth.sh`. The steps run in
 * order and share one synthetic account. Nothing here is a real person's.
 */
import { beforeAll, describe, expect, it } from "vitest";

import { AuthError, type AuthClient } from "../../src/auth/auth-client";
import {
  NEW_PASSWORD_PATH,
  SESSION_STORAGE_KEY,
  VERIFY_RETURN_PATH,
  createSupabaseAuthClient,
} from "../../src/auth/supabase-auth-client";
import { mailboxFor, type Mailbox } from "./mailbox";
import { smokeSettings, type SmokeSettings } from "./settings";

// Assembled from words so no credential-shaped literal sits in the repository.
const FIRST_PASSWORD = ["harbour", "lantern", "thistle", "ninety"].join(" ");
const NEW_PASSWORD = ["meadow", "copper", "willow", "eleven"].join(" ");
const WRONG_PASSWORD = ["not", "the", "right", "one"].join(" ");
const ASYMMETRIC = ["ES256", "RS256"];

let settings: SmokeSettings;
let mailbox: Mailbox;
/** This run's own tag, so each run makes fresh accounts. */
const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
let address: string;

/** A client as a freshly loaded page would make it, at a path. */
function pageAt(path: string, fetcher?: typeof fetch): AuthClient {
  window.history.replaceState(null, "", path);
  return createSupabaseAuthClient(
    { url: settings.projectUrl, publishableKey: settings.publishableKey },
    fetcher === undefined ? {} : { fetch: fetcher },
  );
}

/** What the server answers when an emailed link is opened. */
async function open(link: string): Promise<URL> {
  const response = await fetch(link, { redirect: "manual" });
  const location = response.headers.get("location");
  expect(
    location,
    `opening the link answered ${String(response.status)} with no redirect`,
  ).not.toBeNull();
  return new URL(location ?? "", window.location.origin);
}

async function codeOf(attempt: Promise<unknown>): Promise<string> {
  try {
    await attempt;
  } catch (error) {
    return error instanceof AuthError
      ? error.code
      : `unexpected: ${String(error)}`;
  }
  return "no error";
}

function decoded(part: string): Record<string, unknown> {
  const padded = part.replaceAll("-", "+").replaceAll("_", "/");
  return JSON.parse(atob(padded)) as Record<string, unknown>;
}

async function authJson(path: string): Promise<Record<string, unknown>> {
  const response = await fetch(`${settings.projectUrl}/auth/v1/${path}`, {
    headers: { apikey: settings.publishableKey },
  });
  expect(response.status, `GET /auth/v1/${path}`).toBe(200);
  return (await response.json()) as Record<string, unknown>;
}

async function apiCode(token: string | undefined): Promise<string> {
  const response = await fetch(`${settings.apiOrigin}/v1/devices`, {
    headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
  });
  const body = (await response.json()) as { code?: string };
  return `${String(response.status)} ${body.code ?? "(no code)"}`;
}

beforeAll(() => {
  settings = smokeSettings(process.env);
  mailbox = mailboxFor(settings);
  address = settings.addressPattern.replace("{tag}", tag);
  localStorage.clear();
});

describe("the project is set up as the app and the API need", () => {
  it("signs tokens with an asymmetric key", async () => {
    const { keys } = (await authJson(".well-known/jwks.json")) as {
      keys: { alg?: string }[];
    };

    // The API refuses a token signed with a shared secret.
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect(ASYMMETRIC).toContain(key.alg);
    }
  });

  it("makes an address be confirmed before it can sign in", async () => {
    const found = await authJson("settings");

    // "Confirm email" is what stops an unverified address getting a token.
    expect(found["mailer_autoconfirm"]).toBe(false);
    expect(found["disable_signup"]).toBe(false);
    expect((found["external"] as { email?: boolean }).email).toBe(true);
  });
});

describe("a new account", () => {
  let page: AuthClient;

  it("is registered without being signed in", async () => {
    page = pageAt("/welcome");

    await page.register(address, FIRST_PASSWORD);

    expect(await page.isSignedIn()).toBe(false);
    expect(await page.currentSession()).toBeUndefined();
  });

  it("cannot continue before the emailed link is opened", async () => {
    expect(await page.completeVerification()).toBe(false);
    expect(await page.isSignedIn()).toBe(false);
  });

  it("continues once the link has been opened, in any browser", async () => {
    const link = await mailbox.linkFor(address, "confirm your address");

    const returned = await open(link);

    // The link comes back to the app's verify screen.
    expect(returned.origin + returned.pathname).toBe(
      window.location.origin + VERIFY_RETURN_PATH,
    );
    expect(await page.completeVerification()).toBe(true);
    expect(await page.isSignedIn()).toBe(true);
  });
});

describe("the token a signed-in account holds", () => {
  let token: string;
  let userId: string;

  it("says what the API's check expects of it", async () => {
    const session = await pageAt("/").currentSession();
    expect(session).toBeDefined();
    token = session?.accessToken ?? "";
    userId = session?.userId ?? "";
    const [header = "", payload = ""] = token.split(".");
    const claims = decoded(payload);
    const { keys } = (await authJson(".well-known/jwks.json")) as {
      keys: { kid?: string }[];
    };

    expect(ASYMMETRIC).toContain(decoded(header)["alg"]);
    expect(keys.map((key) => key.kid)).toContain(decoded(header)["kid"]);
    expect(claims["iss"]).toBe(`${settings.projectUrl}/auth/v1`);
    expect([claims["aud"]].flat()).toContain("authenticated");
    expect(claims["role"]).toBe("authenticated");
    expect(claims["sub"]).toBe(userId);
    expect(userId).toMatch(/^[0-9a-f-]{36}$/);
    expect(
      (claims["user_metadata"] as { email_verified?: unknown }).email_verified,
    ).toBe(true);
    expect(typeof claims["exp"]).toBe("number");
    expect(typeof claims["iat"]).toBe("number");
  });

  it("is accepted by the API, which refuses no token and a made-up one", async () => {
    // The request is not signed by a device, so the API still refuses it,
    // but for that reason and not because of the token.
    const accepted = await apiCode(token);

    expect(accepted).not.toContain("auth.");
    expect(accepted).toMatch(/^(401|403) device\./);
    expect(await apiCode(undefined)).toBe("401 auth.missing_token");
    expect(await apiCode(`${token.slice(0, -6)}AAAAAA`)).toBe(
      "401 auth.invalid_token",
    );
  });
});

describe("signing out and in again", () => {
  it("ends the session, and the password starts a new one", async () => {
    const page = pageAt("/");

    await page.signOut();
    expect(await page.isSignedIn()).toBe(false);
    await page.signIn(address, FIRST_PASSWORD);

    expect(await page.isSignedIn()).toBe(true);
    await page.signOut();
  });
});

describe("what a stranger can learn", () => {
  it("is nothing from a wrong password: an account and no account answer alike", async () => {
    const page = pageAt("/sign-in");
    const nobody = settings.addressPattern.replace("{tag}", `${tag}-nobody`);

    expect(await codeOf(page.signIn(address, WRONG_PASSWORD))).toBe(
      "invalid_credentials",
    );
    expect(await codeOf(page.signIn(nobody, WRONG_PASSWORD))).toBe(
      "invalid_credentials",
    );
    expect(await page.isSignedIn()).toBe(false);
  });

  it("is nothing from registering an address that already has an account", async () => {
    const page = pageAt("/welcome");

    // The same call, and the same result, as for a new address.
    await page.register(address, WRONG_PASSWORD);

    expect(await page.isSignedIn()).toBe(false);
    // And the verify screen waits, as it does for an unopened link.
    expect(await page.completeVerification()).toBe(false);
    expect(await page.isSignedIn()).toBe(false);
  });
});

describe("a forgotten password", () => {
  let link: string;
  let code: string;

  it("is replaced through an emailed link, and the old one stops working", async () => {
    await pageAt("/sign-in/reset").requestPasswordReset(address);
    link = await mailbox.linkFor(address, "reset your password");
    const returned = await open(link);
    expect(returned.origin + returned.pathname).toBe(
      window.location.origin + NEW_PASSWORD_PATH,
    );
    code = returned.searchParams.get("code") ?? "";
    expect(code, "the link came back without a one-time code").not.toBe("");

    // The page the link opens: the code is in its address.
    const page = pageAt(`${NEW_PASSWORD_PATH}?code=${code}`);
    await page.completePasswordReset(NEW_PASSWORD);

    // Setting the password signs nobody in.
    expect(await page.isSignedIn()).toBe(false);
    expect(await codeOf(page.signIn(address, FIRST_PASSWORD))).toBe(
      "invalid_credentials",
    );
    await page.signIn(address, NEW_PASSWORD);
    expect(await page.isSignedIn()).toBe(true);
    await page.signOut();
  });

  it("cannot be replaced a second time with the same link", async () => {
    const again = await open(link);

    // The server sends the person back with no code this time.
    expect(again.searchParams.get("code")).toBeNull();
    expect(
      await codeOf(
        pageAt(NEW_PASSWORD_PATH).completePasswordReset(FIRST_PASSWORD),
      ),
    ).toBe("reset_link_invalid");
    // Nor with the code the first opening gave.
    expect(
      await codeOf(
        pageAt(`${NEW_PASSWORD_PATH}?code=${code}`).completePasswordReset(
          FIRST_PASSWORD,
        ),
      ),
    ).toBe("reset_link_invalid");
    expect(
      await codeOf(pageAt("/sign-in").signIn(address, FIRST_PASSWORD)),
    ).toBe("invalid_credentials");
  });
});

describe("signing out with no connection", () => {
  it("still signs this device out, and it stays signed out after a reload", async () => {
    await pageAt("/sign-in").signIn(address, NEW_PASSWORD);
    expect(await pageAt("/").isSignedIn()).toBe(true);
    const offline: typeof fetch = () =>
      Promise.reject(new TypeError("Failed to fetch"));

    await pageAt("/", offline).signOut();

    // A reload: a new client, reading what the last one left in storage.
    expect(await pageAt("/").isSignedIn()).toBe(false);
    const left = Array.from({ length: localStorage.length }, (_, index) =>
      localStorage.key(index),
    ).filter((key) => key?.startsWith(SESSION_STORAGE_KEY));
    expect(left).toEqual([]);
  });
});
