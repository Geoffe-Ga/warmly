import { describe, expect, it } from "vitest";

import { createPlanSignal } from "../../../src/api/plan-signal";

describe("whether the account's plan includes Warmly (ADR-0018)", () => {
  it("starts with nothing to say", () => {
    expect(createPlanSignal().required()).toBe(false);
  });

  it("tells listeners when the server refuses the plan, and when that is over", () => {
    const plan = createPlanSignal();
    const seen: boolean[] = [];
    const stop = plan.subscribe(() => {
      seen.push(plan.required());
    });

    plan.report();
    plan.report();
    plan.clear();
    plan.clear();
    stop();
    plan.report();

    expect(seen).toEqual([true, false]);
    expect(plan.required()).toBe(true);
  });
});
