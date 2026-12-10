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
    constructor(status: number) {
      super("clerk");
      this.status = status;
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
    ClerkAPIResponseError: new (status: number) => Error;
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

    await browser.reverify("correct horse");

    expect(clerk.session?.startVerification).toHaveBeenCalledWith({
      level: "first_factor",
    });
    expect(clerk.session?.attemptFirstFactorVerification).toHaveBeenCalledWith({
      strategy: "password",
      password: "correct horse",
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

  it("signs out of Clerk", async () => {
    const browser = await loadClerkBrowser("pk_test_abc");
    await browser.signOut();
    expect(clerk.signOut).toHaveBeenCalled();
  });
});
