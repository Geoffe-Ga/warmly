/**
 * Motion (issue #159): parts rise on arrival, a picture's lines draw in,
 * the heart beats after a save, and none of it happens for a person who
 * asked their device for less motion. Every other spec runs with less
 * motion asked for (playwright.config.ts).
 */
import { expect, test, type Page } from "../fixtures/test";

import { onboard } from "./account";

/** The animation the browser computed for the first match. */
async function animation(page: Page, selector: string): Promise<string> {
  return page
    .locator(selector)
    .first()
    .evaluate((element) => getComputedStyle(element).animationName);
}

test.describe("motion (#159)", () => {
  test("nothing animates for a person who asked for less motion", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await onboard(page);
    await page.getByRole("link", { name: "Journal" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Journal");

    for (const selector of [
      "main > h1",
      "main > .stack > *",
      ".illustration__draws",
      ".app-heart",
    ]) {
      expect(await animation(page, selector), selector).toBe("none");
    }
    expect(
      await page
        .locator(".illustration__draws")
        .first()
        .evaluate((element) => getComputedStyle(element).strokeDasharray),
    ).toBe("none");
  });

  test("a screen's parts rise and the picture draws in; the next arrival runs it again", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await onboard(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Warmly");

    expect(await animation(page, "main > h1")).toMatch(/^rise-[ab]$/);
    expect(await animation(page, 'main nav[aria-label="Primary"]')).toMatch(
      /^rise-[ab]$/,
    );
    expect(await animation(page, ".illustration__draws")).toBe("draw");
    const before = await page.locator("main").getAttribute("data-arrival");

    await page.getByRole("link", { name: "Journal" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Journal");
    // Focus is on the heading at once, while its animation is still young.
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    const after = await page.locator("main").getAttribute("data-arrival");
    expect(after).not.toBe(before);
    expect(await animation(page, "main > h1")).toBe(`rise-${after ?? ""}`);
    // The heart is still until something is saved.
    expect(await animation(page, ".app-heart")).toBe("none");
  });

  test("when its animation is over, a part is exactly where it is without one", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await onboard(page);
    const heading = page.getByRole("heading", { level: 1 });
    await expect(heading).toHaveText("Warmly");
    await heading.evaluate((element) =>
      Promise.all(element.getAnimations().map((each) => each.finished)),
    );
    const moved = await heading.evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.opacity, style.transform];
    });

    expect(moved).toEqual(["1", "none"]);
  });

  test("the heart beats after a draft is saved", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await onboard(page);
    await page.getByRole("link", { name: "Journal" }).click();
    await page.getByRole("link", { name: "Write a new entry" }).click();
    await expect(page.locator(".app-heart")).toHaveClass("app-heart");

    await page.getByRole("textbox").first().fill("A synthetic thought.");
    await expect(page.getByText("Saved on this device")).toBeVisible();

    await expect(page.locator(".app-heart")).toHaveClass(
      /app-heart app-heart--[ab]/,
    );
    expect(await animation(page, ".app-heart")).toMatch(/^beat-[ab]$/);
  });
});
