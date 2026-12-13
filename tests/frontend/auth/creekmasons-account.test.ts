import { describe, expect, it, vi } from "vitest";

import { AuthError } from "../../../src/auth/auth-client";
import {
  CREEKMASONS_RETURN_PATH,
  CreekmasonsAccount,
  type ClerkBrowser,
} from "../../../src/auth/creekmasons-account";
import { creekmasonsOwnerId } from "../../../src/auth/creekmasons-owner";
import subjects from "../../fixtures/owner-id/clerk-subjects-v1.json";

const ISSUER = "https://clerk.example.test";
const ACCOUNT = "https://auth.example.test";
const USER = "user_2TestUserAbc123";
const OWNER = "176ec9a9-f9ef-556b-87d8-1bba4dc3944f";

function encode(value: unknown): string {
  return btoa(JSON.stringify(value))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

/** A token-shaped string. The browser never checks a signature: the API does. */
function token(claims: Record<string, unknown> = {}): string {
  return [
    encode({ alg: "RS256", kid: "ins_test" }),
    encode({ iss: ISSUER, sub: USER, ...claims }),
    "signature",
  ].join(".");
}

class FakeBrowser implements ClerkBrowser {
  current: string | undefined = token();
  tokenError: Error | undefined;
  readonly requests: boolean[] = [];
  readonly reverify = vi.fn<(password: string) => Promise<void>>(() =>
    Promise.resolve(),
  );
  readonly signOut = vi.fn(() => {
    this.current = undefined;
    return Promise.resolve();
  });

  token(fresh: boolean): Promise<string | undefined> {
    this.requests.push(fresh);
    return this.tokenError === undefined
      ? Promise.resolve(this.current)
      : Promise.reject(this.tokenError);
  }
}

function setup(options: { load?: () => Promise<ClerkBrowser> } = {}) {
  const browser = new FakeBrowser();
  const storage = new Map<string, string>();
  const assigned: string[] = [];
  const load = vi.fn(options.load ?? (() => Promise.resolve(browser)));
  const account = new CreekmasonsAccount({
    config: { accountUrl: ACCOUNT, frontendApi: ISSUER },
    loadBrowser: load,
    storage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => {
        storage.set(key, value);
      },
      removeItem: (key) => {
        storage.delete(key);
      },
    },
    location: {
      origin: "https://warmly.example.test",
      assign: (url) => {
        assigned.push(url);
      },
    },
  });
  return { account, browser, storage, assigned, load };
}

async function signedIn() {
  const parts = setup();
  parts.account.begin();
  await expect(parts.account.finish()).resolves.toBe(true);
  return parts;
}

describe("leaving for the Creekmasons account app", () => {
  it("goes to its sign-in page, asking to come back to Warmly's return path", () => {
    const { account, assigned } = setup();

    account.begin();

    expect(assigned).toEqual([
      `${ACCOUNT}/sign-in?redirect_url=${encodeURIComponent(
        `https://warmly.example.test${CREEKMASONS_RETURN_PATH}`,
      )}`,
    ]);
    expect(account.pending()).toBe(true);
  });

  it("loads no Clerk code to do it", () => {
    const { account, load } = setup();
    account.begin();
    expect(load).not.toHaveBeenCalled();
  });

  it("says where the plans are, and never names one", () => {
    expect(setup().account.pricingUrl).toBe(`${ACCOUNT}/pricing`);
  });
});

describe("coming back from the account app", () => {
  it("signs in as the account the token names, with the owner the API derives", async () => {
    const { account } = await signedIn();

    expect(account.active()).toBe(true);
    expect(account.pending()).toBe(false);
    await expect(account.session()).resolves.toEqual({
      userId: OWNER,
      accessToken: token(),
    });
    expect(OWNER).toBe(await creekmasonsOwnerId(ISSUER, USER));
  });

  it("asks for a fresh token when it finishes", async () => {
    const { browser } = await signedIn();
    expect(browser.requests[0]).toBe(true);
  });

  it("runs once when asked to finish twice at the same time", async () => {
    const { account, browser, load } = setup();
    account.begin();

    const [first, second] = await Promise.all([
      account.finish(),
      account.finish(),
    ]);

    expect([first, second]).toEqual([true, true]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(browser.requests).toEqual([true]);
    expect(account.active()).toBe(true);
  });

  it("can finish again after an attempt that could not reach Clerk", async () => {
    const { account, browser } = setup();
    account.begin();
    browser.tokenError = new Error("network");
    await expect(account.finish()).rejects.toThrow();

    browser.tokenError = undefined;

    await expect(account.finish()).resolves.toBe(true);
  });

  it("does nothing unless this browser started a Creekmasons sign-in", async () => {
    const { account, load } = setup();

    await expect(account.finish()).resolves.toBe(false);

    expect(load).not.toHaveBeenCalled();
    expect(account.active()).toBe(false);
  });

  it("is not signed in when the account app sent the person back without a session", async () => {
    const { account, browser } = setup();
    browser.current = undefined;
    account.begin();

    await expect(account.finish()).resolves.toBe(false);

    expect(account.active()).toBe(false);
    expect(account.pending()).toBe(false);
  });

  it.each([
    ["another instance", { iss: "https://clerk.other.example.test" }],
    ["a subject that is not a Clerk user", { sub: "org_123" }],
    ["no subject", { sub: undefined }],
  ])(
    "refuses a token from %s and ends that session",
    async (_label, claims) => {
      const { account, browser } = setup();
      browser.current = token(claims);
      account.begin();

      await expect(account.finish()).resolves.toBe(false);

      expect(account.active()).toBe(false);
      expect(browser.signOut).toHaveBeenCalled();
    },
  );

  it.each(["not-a-token", "a.b", "a.%%%.c", `a.${encode("text")}.c`])(
    "refuses a token it cannot read: %s",
    async (value) => {
      const { account, browser } = setup();
      browser.current = value;
      account.begin();

      await expect(account.finish()).resolves.toBe(false);
      expect(account.active()).toBe(false);
    },
  );

  it("reports a Clerk that cannot be reached as offline, and stays pending", async () => {
    const { account } = setup({
      load: () => Promise.reject(new AuthError("offline")),
    });
    account.begin();

    await expect(account.finish()).rejects.toMatchObject({ code: "offline" });
    expect(account.pending()).toBe(true);
  });

  it("tries loading Clerk again after a failed load", async () => {
    const browser = new FakeBrowser();
    let calls = 0;
    const { account } = setup({
      load: () => {
        calls += 1;
        return calls === 1
          ? Promise.reject(new AuthError("offline"))
          : Promise.resolve(browser);
      },
    });
    account.begin();

    await expect(account.finish()).rejects.toBeInstanceOf(AuthError);
    await expect(account.finish()).resolves.toBe(true);
  });
});

describe("a Creekmasons session", () => {
  it("is absent when no one signed in with Creekmasons", async () => {
    const { account, load } = setup();
    await expect(account.session()).resolves.toBeUndefined();
    expect(load).not.toHaveBeenCalled();
  });

  it("uses Clerk's cached token for ordinary requests", async () => {
    const { account, browser } = await signedIn();
    await account.session();
    expect(browser.requests.at(-1)).toBe(false);
  });

  it("keeps the owner but has no token while Clerk cannot be reached, so the journal still unlocks offline", async () => {
    const { account, browser } = await signedIn();
    browser.tokenError = new Error("network");

    await expect(account.session()).resolves.toEqual({
      userId: OWNER,
      accessToken: "",
    });
    expect(account.active()).toBe(true);
  });

  it("says Clerk refused, not that it is offline, when Clerk answered and gave no token", async () => {
    const { account, browser } = await signedIn();
    browser.tokenError = new AuthError("refused");

    await expect(account.session()).resolves.toEqual({
      userId: OWNER,
      accessToken: "",
      tokenRefused: true,
    });
    expect(account.active()).toBe(true);
  });

  it("ends when the Creekmasons session ended elsewhere", async () => {
    const { account, browser } = await signedIn();
    browser.current = undefined;

    await expect(account.session()).resolves.toBeUndefined();
    expect(account.active()).toBe(false);
  });

  it("ends when Clerk now holds a different account", async () => {
    const { account, browser } = await signedIn();
    browser.current = token({ sub: "user_2TestUserXyz789" });

    await expect(account.session()).resolves.toBeUndefined();
    expect(account.active()).toBe(false);
  });

  it("survives a reload: what is kept is the owner, never a token", async () => {
    const { storage } = await signedIn();
    const kept = [...storage.values()].join("");
    expect(kept).toContain(OWNER);
    expect(kept).not.toContain(token().split(".")[1]);
  });

  it("ignores a damaged record of who signed in", async () => {
    const { account, storage } = setup();
    for (const value of [
      "{",
      "null",
      '{"state":"signed_in"}',
      '{"state":"x"}',
    ]) {
      storage.set("warmly.creekmasons", value);
      expect(account.active()).toBe(false);
      expect(account.pending()).toBe(false);
    }
  });
});

describe("proving the first factor again", () => {
  it("asks Clerk to verify the password, then uses a fresh token once", async () => {
    const { account, browser } = await signedIn();

    await account.reauthenticate("correct horse");

    expect(browser.reverify).toHaveBeenCalledWith("correct horse");
    await account.session();
    expect(browser.requests.at(-1)).toBe(true);
    await account.session();
    expect(browser.requests.at(-1)).toBe(false);
  });

  it("passes on Clerk's refusal", async () => {
    const { account, browser } = await signedIn();
    browser.reverify.mockRejectedValueOnce(
      new AuthError("invalid_credentials"),
    );

    await expect(account.reauthenticate("wrong")).rejects.toMatchObject({
      code: "invalid_credentials",
    });
  });

  it("still asks for a fresh token next time when the first try could not reach Clerk", async () => {
    const { account, browser } = await signedIn();
    await account.reauthenticate("correct horse");
    browser.tokenError = new Error("network");
    await expect(account.session()).resolves.toMatchObject({ accessToken: "" });

    browser.tokenError = undefined;
    browser.requests.length = 0;
    await account.session();

    expect(browser.requests).toEqual([true]);
  });
});

describe("reading the account a token names", () => {
  function utf8Token(claims: Record<string, unknown>): string {
    const bytes = new TextEncoder().encode(JSON.stringify(claims));
    const body = btoa(String.fromCodePoint(...bytes))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
    return [encode({ alg: "RS256" }), body, "signature"].join(".");
  }

  it.each([
    ["no padding", "user_abc", {}],
    ["one padding character", "user_abcd", {}],
    ["two padding characters", "user_abcde", {}],
    ["non-ASCII text in another claim", "user_abc", { name: "José 漢字" }],
  ])(
    "derives the owner the API does from a payload with %s",
    async (_, sub, extra) => {
      const { account, browser } = setup();
      browser.current = utf8Token({ iss: ISSUER, sub, ...extra });
      account.begin();

      await expect(account.finish()).resolves.toBe(true);

      await expect(account.session()).resolves.toMatchObject({
        userId: await creekmasonsOwnerId(ISSUER, sub),
      });
    },
  );

  it("refuses a subject that is not a Clerk user ID", async () => {
    const { account, browser } = setup();
    browser.current = utf8Token({ iss: ISSUER, sub: "user_é漢字" });
    account.begin();

    await expect(account.finish()).resolves.toBe(false);
  });

  // The API checks the same file (tests/auth/test_clerk_verifier.py), so
  // the two cannot come to accept different subjects.
  it.each(subjects.accepted)(
    "accepts the subject %j, at an edge of what the API accepts",
    async (sub) => {
      const { account, browser } = setup();
      browser.current = utf8Token({ iss: ISSUER, sub });
      account.begin();

      await expect(account.finish()).resolves.toBe(true);
    },
  );

  it.each(subjects.refused)(
    "refuses the subject %j, as the API does",
    async (sub) => {
      const { account, browser } = setup();
      browser.current = utf8Token({ iss: ISSUER, sub });
      account.begin();

      await expect(account.finish()).resolves.toBe(false);
      expect(account.active()).toBe(false);
    },
  );
});

describe("signing out", () => {
  it("forgets the account first, then ends the Creekmasons session on this browser", async () => {
    const { account, browser } = await signedIn();

    await account.signOut();

    expect(account.active()).toBe(false);
    expect(browser.signOut).toHaveBeenCalled();
  });

  it("is signed out here even when Clerk cannot be reached", async () => {
    const browser = new FakeBrowser();
    let reachable = true;
    const { account } = setup({
      load: () =>
        reachable
          ? Promise.resolve(browser)
          : Promise.reject(new AuthError("offline")),
    });
    account.begin();
    await account.finish();
    browser.signOut.mockRejectedValueOnce(new Error("network"));
    reachable = false;

    await expect(account.signOut()).resolves.toBeUndefined();
    expect(account.active()).toBe(false);
  });

  it("loads no Clerk code for someone who never used Creekmasons", async () => {
    const { account, load } = setup();
    await account.signOut();
    expect(load).not.toHaveBeenCalled();
  });
});
