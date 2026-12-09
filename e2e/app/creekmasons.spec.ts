/**
 * Signing in with a Creekmasons account, and a plan that leaves Warmly out
 * (ADR-0018).
 *
 * The `e2e` build stands in for Clerk and the account app: "leaving for the
 * account app" signs the one synthetic account in and comes straight back.
 * The in-page server refuses sync, as the API does, while the test takes
 * Warmly out of the plan. Nothing leaves the browser.
 */
import AxeBuilder from "@axe-core/playwright";

import { expect, test } from "../fixtures/test";

import { onboardWithCreekmasons } from "./account";

const NO_PLAN_KEY = "warmly.fake.creekmasons.no-plan";

test.describe("a Creekmasons account", () => {
  test("signs in, makes its own recovery key, and opens the journal", async ({
    page,
  }) => {
    await onboardWithCreekmasons(page);

    await expect(page.getByRole("button", { name: "Lock" })).toBeVisible();
    await expect(page.locator(".plan-notice")).toBeHidden();
  });

  test("without Warmly in its plan, keeps the writing and says why it isn't syncing", async ({
    page,
  }) => {
    await page.addInitScript((key) => {
      localStorage.setItem(key, "1");
    }, NO_PLAN_KEY);

    await onboardWithCreekmasons(page);

    const notice = page.locator(".plan-notice");
    await expect(notice).toContainText("plan doesn't include Warmly");
    await expect(notice).not.toContainText(/\$|€|£|per month/);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations).toEqual([]);

    await notice.getByRole("link", { name: "What this means" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Your plan doesn't include Warmly",
    );
    await expect(
      page.getByRole("link", { name: "See the Workshop plans" }),
    ).toHaveAttribute("href", "https://auth.creekmasons.example/pricing");
  });
});
