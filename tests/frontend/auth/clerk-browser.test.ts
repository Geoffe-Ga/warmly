import { beforeEach, describe, expect, it, vi } from "vitest";

const clerk = vi.hoisted(() => ({
  instances: [] as { key: string; loadOptions: unknown }[],
  session: undefined as
    | undefined
    | {
        getToken: ReturnType<typeof vi.fn>;
        startVerification: ReturnType<typeof vi.fn>;
        attemptFirstFactorVerification: ReturnType<typeof vi.fn>;
      },
  loadError: undefined as unknown,
  signOut: vi.fn(() => Promise.resolve()),
}));

vi.mock("@clerk/clerk-js/no-rhc", () => {
  class ClerkAPIResponseError extends Error {
    readonly status: number;
    readonly errors: { code: string }[];
    constructor(status: number, code?: string) {
      super("clerk");
      this.status = status;
      this.errors = code === undefined ? [] : [{ code }];
    }
  }
  class Clerk {
    readonly key: string;
    constructor(key: string) {
      this.key = key;
    }
    get session() {
      return clerk.session;
    }
    load(options: unknown) {
      clerk.instances.push({ key: this.key, loadOptions: options });
      return clerk.loadError === undefined
        ? Promise.resolve()
        : Promise.reject(clerk.loadError);
    }
    signOut() {
      return clerk.signOut();
    }
  }
  return {
    Clerk,
    ClerkAPIResponseError,
    isClerkAPIResponseError: (error: unknown) =>
      error instanceof ClerkAPIResponseError,
  };
});

const { loadClerkBrowser } = await import("../../../src/auth/clerk-browser");
const { ClerkAPIResponseError } =
  (await import("@clerk/clerk-js/no-rhc")) as unknown as {
    ClerkAPIResponseError: new (status: number, code?: string) => Error;
  };

function session() {
  return {
    getToken: vi.fn(() => Promise.resolve<string | null>("token")),
    startVerification: vi.fn(() =>
      Promise.resolve({ status: "needs_first_factor" }),
    ),
    attemptFirstFactorVerification: vi.fn(() =>
      Promise.resolve({ status: "complete" }),
    ),
  };
}

beforeEach(() => {
  clerk.instances.length = 0;
  clerk.session = session();
  clerk.loadError = undefined;
});

describe("Clerk's browser SDK, behind the little Warmly uses (ADR-0018)", () => {
  it("loads the instance with its publishable key and telemetry off", async () => {
    await loadClerkBrowser("pk_test_abc");
    expect(clerk.instances).toEqual([
      { key: "pk_test_abc", loadOptions: { telemetry: false } },
    ]);
  });

  it("reports a Clerk that cannot be loaded as offline", async () => {
    clerk.loadError = new TypeError("Failed to fetch");
    await expect(loadClerkBrowser("pk_test_abc")).rejects.toMatchObject({
      code: "offline",
    });
  });

  it.each([
    ["a server error", () => new ClerkAPIResponseError(503), "offline"],
    [
      "being told to slow down",
      () => new ClerkAPIResponseError(429),
      "offline",
    ],
    [
      "a key Clerk does not accept",
      () => new ClerkAPIResponseError(400),
      "refused",
    ],
  ])("reports loading stopped by %s as %s", async (_label, error, code) => {
    clerk.loadError = error();
    await expect(loadClerkBrowser("pk_test_abc")).rejects.toMatchObject({
      code,
    });
  });

  it.each([
    ["a network failure", () => new TypeError("Failed to fetch"), "offline"],
    ["a server error", () => new ClerkAPIResponseError(502), "offline"],
    [
      "being told to slow down",
      () => new ClerkAPIResponseError(429),
      "offline",
    ],
    ["a refusal", () => new ClerkAPIResponseError(401), "refused"],
    [
      "a session Clerk cannot find",
      () => new ClerkAPIResponseError(404),
      "refused",
    ],
  ])("tells no token because of %s apart: %s", async (_label, error, code) => {
    const browser = await loadClerkBrowser("pk_test_abc");
    clerk.session?.getToken.mockRejectedValueOnce(error());

    await expect(browser.token(false)).rejects.toMatchObject({ code });
  });

  it("asks for a cached or a fresh token", async () => {
    const browser = await loadClerkBrowser("pk_test_abc");

    await expect(browser.token(false)).resolves.toBe("token");
    await browser.token(true);

    expect(clerk.session?.getToken.mock.calls).toEqual([
      [{ skipCache: false }],
      [{ skipCache: true }],
    ]);
  });

  it("has no token without a session", async () => {
    const browser = await loadClerkBrowser("pk_test_abc");
    clerk.session = undefined;
    await expect(browser.token(false)).resolves.toBeUndefined();
    clerk.session = session();
    clerk.session.getToken.mockResolvedValueOnce(null);
    await expect(browser.token(false)).resolves.toBeUndefined();
  });

  it("verifies the first factor with the password", async () => {
    const browser = await loadClerkBrowser("pk_test_abc");

    const typed = "correct horse";
    await browser.reverify(typed);

    expect(clerk.session?.startVerification).toHaveBeenCalledWith({
      level: "first_factor",
    });
    expect(clerk.session?.attemptFirstFactorVerification).toHaveBeenCalledWith({
      strategy: "password",
      password: typed,
    });
  });

  it.each([
    [
      "an unfinished verification",
      () => {
        clerk.session?.attemptFirstFactorVerification.mockResolvedValueOnce({
          status: "needs_second_factor",
        });
      },
      "invalid_credentials",
    ],
    [
      "a refused password",
      () => {
        clerk.session?.attemptFirstFactorVerification.mockRejectedValueOnce(
          new ClerkAPIResponseError(422),
        );
      },
      "invalid_credentials",
    ],
    [
      "too many attempts",
      () => {
        clerk.session?.startVerification.mockRejectedValueOnce(
          new ClerkAPIResponseError(429),
        );
      },
      "rate_limited",
    ],
    [
      "a locked account",
      () => {
        clerk.session?.attemptFirstFactorVerification.mockRejectedValueOnce(
          new ClerkAPIResponseError(403, "user_locked"),
        );
      },
      "rate_limited",
    ],
    [
      "an account with no password",
      () => {
        clerk.session?.startVerification.mockResolvedValueOnce({
          status: "needs_first_factor",
          supportedFirstFactors: [{ strategy: "email_code" }],
        });
      },
      "password_not_set",
    ],
    [
      "a Clerk server error",
      () => {
        clerk.session?.attemptFirstFactorVerification.mockRejectedValueOnce(
          new ClerkAPIResponseError(503),
        );
      },
      "offline",
    ],
    [
      "a network failure",
      () => {
        clerk.session?.startVerification.mockRejectedValueOnce(
          new TypeError("Failed to fetch"),
        );
      },
      "offline",
    ],
    [
      "no session",
      () => {
        clerk.session = undefined;
      },
      "invalid_credentials",
    ],
  ])("explains %s", async (_label, arrange, code) => {
    const browser = await loadClerkBrowser("pk_test_abc");
    arrange();
    await expect(browser.reverify("x")).rejects.toMatchObject({ code });
  });

  it("never sends a password to an account that has none", async () => {
    const browser = await loadClerkBrowser("pk_test_abc");
    clerk.session?.startVerification.mockResolvedValueOnce({
      status: "needs_first_factor",
      supportedFirstFactors: [],
    });

    await expect(browser.reverify("x")).rejects.toMatchObject({
      code: "password_not_set",
    });
    expect(
      clerk.session?.attemptFirstFactorVerification,
    ).not.toHaveBeenCalled();
  });

  it("checks the password when it is one of the account's first factors", async () => {
    const browser = await loadClerkBrowser("pk_test_abc");
    clerk.session?.startVerification.mockResolvedValueOnce({
      status: "needs_first_factor",
      supportedFirstFactors: [
        { strategy: "email_code" },
        { strategy: "password" },
      ],
    });

    await expect(browser.reverify("x")).resolves.toBeUndefined();
  });

  it("checks the password when Clerk does not list the first factors", async () => {
    const browser = await loadClerkBrowser("pk_test_abc");
    clerk.session?.startVerification.mockResolvedValueOnce({
      status: "needs_first_factor",
      supportedFirstFactors: null,
    });

    await expect(browser.reverify("x")).resolves.toBeUndefined();
    expect(
      clerk.session?.attemptFirstFactorVerification,
    ).toHaveBeenCalledOnce();
  });

  it("signs out of Clerk", async () => {
    const browser = await loadClerkBrowser("pk_test_abc");
    await browser.signOut();
    expect(clerk.signOut).toHaveBeenCalled();
  });
});
