import { describe, expect, it } from "vitest";

import { createOnboarding } from "../../../src/app/onboarding";

describe("onboarding state (DEV-006)", () => {
  it("starts empty", () => {
    const onboarding = createOnboarding();

    expect(onboarding.recoveryKey).toBeUndefined();
  });

  it("holds a recovery key until cleared", () => {
    const onboarding = createOnboarding();

    onboarding.holdRecoveryKey("KEY0-TEST");
    expect(onboarding.recoveryKey).toBe("KEY0-TEST");

    onboarding.clear();
    expect(onboarding.recoveryKey).toBeUndefined();
  });

  it("can be cleared repeatedly", () => {
    const onboarding = createOnboarding();

    onboarding.clear();
    onboarding.clear();

    expect(onboarding.recoveryKey).toBeUndefined();
  });
});
