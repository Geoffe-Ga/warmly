import { describe, expect, it } from "vitest";

import { readCreekmasonsConfig } from "../../../src/auth/creekmasons-config";

const ENV = {
  VITE_CREEKMASONS_ACCOUNT_URL: "https://auth.example.test",
  VITE_CLERK_FRONTEND_API: "https://clerk.example.test",
  VITE_CLERK_PUBLISHABLE_KEY: "pk_live_example",
};

describe("Creekmasons configuration (ADR-0018)", () => {
  it("reads the account app, the Clerk Frontend API and the publishable key", () => {
    expect(readCreekmasonsConfig(ENV)).toEqual({
      accountUrl: "https://auth.example.test",
      frontendApi: "https://clerk.example.test",
      publishableKey: "pk_live_example",
    });
  });

  it("drops one trailing slash from each origin", () => {
    const config = readCreekmasonsConfig({
      ...ENV,
      VITE_CREEKMASONS_ACCOUNT_URL: "https://auth.example.test/",
      VITE_CLERK_FRONTEND_API: "https://clerk.example.test/",
    });
    expect(config?.accountUrl).toBe("https://auth.example.test");
    expect(config?.frontendApi).toBe("https://clerk.example.test");
  });

  it("accepts a test instance's key", () => {
    expect(
      readCreekmasonsConfig({
        ...ENV,
        VITE_CLERK_PUBLISHABLE_KEY: "pk_test_abc",
      })?.publishableKey,
    ).toBe("pk_test_abc");
  });

  it.each(Object.keys(ENV))("is off when %s is missing or empty", (name) => {
    expect(
      readCreekmasonsConfig({ ...ENV, [name]: undefined }),
    ).toBeUndefined();
    expect(readCreekmasonsConfig({ ...ENV, [name]: "" })).toBeUndefined();
  });

  it.each([
    [
      "an http account app",
      "VITE_CREEKMASONS_ACCOUNT_URL",
      "http://auth.example.test",
    ],
    [
      "an account app with a path",
      "VITE_CREEKMASONS_ACCOUNT_URL",
      "https://auth.example.test/sign-in",
    ],
    [
      "an http Frontend API",
      "VITE_CLERK_FRONTEND_API",
      "http://clerk.example.test",
    ],
    [
      "a Frontend API with a query",
      "VITE_CLERK_FRONTEND_API",
      "https://clerk.example.test?x=1",
    ],
    ["a secret key", "VITE_CLERK_PUBLISHABLE_KEY", "sk_live_abc"],
    ["a key with spaces", "VITE_CLERK_PUBLISHABLE_KEY", "pk_live_a b"],
    ["a value that is not text", "VITE_CLERK_PUBLISHABLE_KEY", 42],
  ])("is off for %s", (_label, name, value) => {
    expect(readCreekmasonsConfig({ ...ENV, [name]: value })).toBeUndefined();
  });
});
