import { describe, expect, it, vi } from "vitest";

import { CREEKMASONS_RETURN_PATH } from "../../../src/auth/creekmasons-account";
import { creekmasonsOwnerId } from "../../../src/auth/creekmasons-owner";
import type { SyncTransport } from "../../../src/sync/transport";
import {
  FAKE_CREEKMASONS_ISSUER,
  FAKE_CREEKMASONS_PASSWORD,
  FAKE_CREEKMASONS_USER,
  FAKE_CREEKMASONS_USER_KEY,
  createFakeCreekmasons,
  fakePlanGate,
} from "../../../src/testing/fake-creekmasons";

function setup() {
  const assigned: string[] = [];
  const account = createFakeCreekmasons(sessionStorage, {
    origin: "https://warmly.example.test",
    assign: (url) => {
      assigned.push(url);
    },
  });
  return { account, assigned };
}

describe("the stand-in Creekmasons account", () => {
  it("signs in at once and comes straight back to the return path", async () => {
    sessionStorage.clear();
    const { account, assigned } = setup();

    account.begin();
    expect(assigned).toEqual([CREEKMASONS_RETURN_PATH]);
    await expect(account.finish()).resolves.toBe(true);

    const session = await account.session();
    expect(session?.userId).toBe(
      await creekmasonsOwnerId(FAKE_CREEKMASONS_ISSUER, FAKE_CREEKMASONS_USER),
    );
  });

  it("signs in as the user a test names, as a second account", async () => {
    sessionStorage.clear();
    sessionStorage.setItem(FAKE_CREEKMASONS_USER_KEY, "user_robin");
    const { account } = setup();

    account.begin();
    await account.finish();

    expect((await account.currentSession())?.userId).toBe(
      await creekmasonsOwnerId(FAKE_CREEKMASONS_ISSUER, "user_robin"),
    );
    await expect(account.isSignedIn()).resolves.toBe(true);
  });

  it("is signed out until it has signed in", async () => {
    sessionStorage.clear();
    const { account } = setup();

    await expect(account.isSignedIn()).resolves.toBe(false);
    await expect(account.currentSession()).resolves.toBeUndefined();
  });

  it("checks its synthetic password, and signs out", async () => {
    sessionStorage.clear();
    const { account } = setup();
    account.begin();
    await account.finish();

    await expect(account.reauthenticate("wrong")).rejects.toMatchObject({
      code: "invalid_credentials",
    });
    await expect(
      account.reauthenticate(FAKE_CREEKMASONS_PASSWORD),
    ).resolves.toBeUndefined();
    await account.signOut();
    await expect(account.session()).resolves.toBeUndefined();
  });
});

describe("the stand-in plan gate", () => {
  const inner: SyncTransport = {
    push: vi.fn(() => Promise.resolve([])),
    pull: vi.fn(() =>
      Promise.resolve({ changes: [], cursor: "c", more: false } as never),
    ),
  };

  it("passes requests through while the plan includes Warmly", async () => {
    const report = vi.fn();
    const gate = fakePlanGate(inner, () => false, report);
    await gate.push([]);
    await gate.pull("c");
    expect(report).not.toHaveBeenCalled();
  });

  it("refuses like the API while it does not", async () => {
    const report = vi.fn();
    const gate = fakePlanGate(inner, () => true, report);
    await expect(gate.push([])).rejects.toMatchObject({
      code: "plan_required",
    });
    await expect(gate.pull("c")).rejects.toMatchObject({
      code: "plan_required",
    });
    expect(report).toHaveBeenCalledTimes(2);
  });
});
