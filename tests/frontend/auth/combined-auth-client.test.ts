import { describe, expect, it, vi } from "vitest";

import type { AuthClient, AuthSession } from "../../../src/auth/auth-client";
import { CombinedAuthClient } from "../../../src/auth/combined-auth-client";

const OWN: AuthSession = { userId: "own", accessToken: "own-token" };
const CREEKMASONS: AuthSession = { userId: "cm", accessToken: "cm-token" };

function own(): AuthClient {
  return {
    isSignedIn: vi.fn(() => Promise.resolve(true)),
    currentSession: vi.fn(() => Promise.resolve(OWN)),
    register: vi.fn(() => Promise.resolve()),
    completeVerification: vi.fn(() => Promise.resolve(true)),
    signIn: vi.fn(() => Promise.resolve()),
    reauthenticate: vi.fn(() => Promise.resolve()),
    signOut: vi.fn(() => Promise.resolve()),
    requestPasswordReset: vi.fn(() => Promise.resolve()),
    completePasswordReset: vi.fn(() => Promise.resolve()),
  };
}

function creekmasons(active: boolean) {
  return {
    active: vi.fn(() => active),
    session: vi.fn(() => Promise.resolve(CREEKMASONS)),
    reauthenticate: vi.fn(() => Promise.resolve()),
    signOut: vi.fn(() => Promise.resolve()),
  };
}

describe("Warmly's own accounts beside Creekmasons (ADR-0018)", () => {
  it("uses Warmly's own account when Creekmasons is not how this browser signed in", async () => {
    const base = own();
    const client = new CombinedAuthClient(base, creekmasons(false));

    await expect(client.currentSession()).resolves.toBe(OWN);
    await expect(client.isSignedIn()).resolves.toBe(true);
    await client.reauthenticate("pw");
    expect(base.reauthenticate).toHaveBeenCalledWith("pw");
  });

  it("uses the Creekmasons session when that is how this browser signed in", async () => {
    const base = own();
    vi.mocked(base.isSignedIn).mockResolvedValue(false);
    const other = creekmasons(true);
    const client = new CombinedAuthClient(base, other);

    await expect(client.isSignedIn()).resolves.toBe(true);
    await expect(client.currentSession()).resolves.toBe(CREEKMASONS);
    await client.reauthenticate("pw");
    expect(other.reauthenticate).toHaveBeenCalledWith("pw");
    expect(base.reauthenticate).not.toHaveBeenCalled();
  });

  it("signs out of both", async () => {
    const base = own();
    const other = creekmasons(true);
    await new CombinedAuthClient(base, other).signOut();
    expect(base.signOut).toHaveBeenCalled();
    expect(other.signOut).toHaveBeenCalled();
  });

  it("leaves registration, email sign-in and password resets to Warmly's own accounts", async () => {
    const base = own();
    const client = new CombinedAuthClient(base, creekmasons(true));

    await client.register("a@example.test", "pw");
    await client.completeVerification();
    await client.signIn("a@example.test", "pw");
    await client.requestPasswordReset("a@example.test");
    await client.completePasswordReset("new");

    expect(base.register).toHaveBeenCalledWith("a@example.test", "pw");
    expect(base.completeVerification).toHaveBeenCalled();
    expect(base.signIn).toHaveBeenCalledWith("a@example.test", "pw");
    expect(base.requestPasswordReset).toHaveBeenCalledWith("a@example.test");
    expect(base.completePasswordReset).toHaveBeenCalledWith("new");
  });
});
