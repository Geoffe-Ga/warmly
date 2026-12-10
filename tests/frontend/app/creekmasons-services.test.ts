import { describe, expect, it, vi } from "vitest";

const clerk = vi.hoisted(() => ({
  load: vi.fn<(key: string) => Promise<unknown>>(() =>
    Promise.resolve({
      token: () => Promise.resolve(undefined),
      reverify: () => Promise.resolve(),
      signOut: () => Promise.resolve(),
    }),
  ),
}));

// The real SDK is never loaded in a unit test.
vi.mock("../../../src/auth/clerk-browser", () => ({
  loadClerkBrowser: clerk.load,
}));

import { createPlanSignal } from "../../../src/api/plan-signal";
import { AccountVault } from "../../../src/crypto/account-vault";
import { CombinedAuthClient } from "../../../src/auth/combined-auth-client";
import { CreekmasonsAccount } from "../../../src/auth/creekmasons-account";
import {
  clearPlanWhenSynced,
  createCreekmasons,
  createKeyServices,
  withCreekmasons,
} from "../../../src/app/services";
import type { SyncState } from "../../../src/sync/engine";
import { FakeAuthClient } from "../../../src/testing/fake-auth-client";

const CREEKMASONS = {
  VITE_CREEKMASONS_ACCOUNT_URL: "https://auth.example.test",
  VITE_CLERK_FRONTEND_API: "https://clerk.example.test",
  VITE_CLERK_PUBLISHABLE_KEY: "pk_test_synthetic",
};

describe("createCreekmasons (ADR-0018)", () => {
  const double = vi.fn(
    () =>
      new CreekmasonsAccount({
        config: { accountUrl: "https://a.test", frontendApi: "https://c.test" },
        loadBrowser: () => Promise.reject(new Error("unused")),
        storage: sessionStorage,
        location: { origin: "https://w.test", assign: () => undefined },
      }),
  );

  it.each(["production", "development"])(
    "uses the real account in a %s build configured with an instance",
    (MODE) => {
      const account = createCreekmasons(
        { ...CREEKMASONS, MODE },
        MODE === "production" ? undefined : double,
      );
      expect(account).toBeInstanceOf(CreekmasonsAccount);
      expect(account?.pricingUrl).toBe("https://auth.example.test/pricing");
    },
  );

  it("loads Clerk's SDK only when a sign-in needs it, with the publishable key", async () => {
    const account = createCreekmasons({ ...CREEKMASONS, MODE: "production" });
    expect(clerk.load).not.toHaveBeenCalled();
    localStorage.setItem("warmly.creekmasons", '{"state":"pending"}');

    await expect(account?.finish()).resolves.toBe(false);

    expect(clerk.load).toHaveBeenCalledWith("pk_test_synthetic");
    localStorage.clear();
  });

  it("never uses the real instance in the e2e build", () => {
    double.mockClear();
    createCreekmasons({ ...CREEKMASONS, MODE: "e2e" }, double);
    expect(double).toHaveBeenCalled();
  });

  it("uses the double in an unconfigured development build", () => {
    double.mockClear();
    createCreekmasons({ MODE: "development" }, double);
    expect(double).toHaveBeenCalled();
  });

  it("is off in an unconfigured production build", () => {
    expect(createCreekmasons({ MODE: "production" })).toBeUndefined();
  });
});

describe("withCreekmasons", () => {
  it("leaves Warmly's own accounts alone when Creekmasons is off", () => {
    const own = new FakeAuthClient();
    expect(withCreekmasons(own, undefined)).toBe(own);
  });

  it("puts both behind one client when it is on", () => {
    const account = createCreekmasons({ ...CREEKMASONS, MODE: "production" });
    expect(withCreekmasons(new FakeAuthClient(), account)).toBeInstanceOf(
      CombinedAuthClient,
    );
  });
});

describe("createKeyServices with Creekmasons only", () => {
  it("runs the real vault on the API when Creekmasons is the only way in", () => {
    const services = createKeyServices(
      { ...CREEKMASONS, VITE_API_ORIGIN: "https://api.example" },
      new FakeAuthClient(),
    );
    expect(services.vault).toBeInstanceOf(AccountVault);
  });
});

describe("clearPlanWhenSynced", () => {
  it("clears the plan once a sync gets through, and only then", () => {
    let state = { status: "failed", waiting: 0 } as unknown as SyncState;
    const listeners: (() => void)[] = [];
    const plan = createPlanSignal();
    plan.report();
    const stop = clearPlanWhenSynced(
      {
        state: () => state,
        subscribe: (listener) => {
          listeners.push(listener);
          return () => undefined;
        },
      },
      plan,
    );

    listeners.forEach((listener) => {
      listener();
    });
    expect(plan.required()).toBe(true);

    state = { status: "synced", waiting: 0 } as unknown as SyncState;
    listeners.forEach((listener) => {
      listener();
    });
    expect(plan.required()).toBe(false);
    expect(typeof stop).toBe("function");
  });
});
