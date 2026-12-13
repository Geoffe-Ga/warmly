/**
 * Settings opens with links to its own sections (issue #142): following
 * one moves focus and the view to that section, stays on Settings, and
 * Back returns to where the person was.
 */
import { expect, test, type Page } from "../fixtures/test";

import { onboard, openInApp, unlockThisDevice } from "./account";

const SECTIONS = [
  "Privacy and status",
  "Recovery key",
  "Account key fingerprint",
  "AI provider",
  "Storage on this device",
];

function sectionLinks(page: Page) {
  return page.getByRole("navigation", { name: "On this page" });
}

/** How far down the page a heading's top edge is, in the viewport. */
function topOf(page: Page, name: string): Promise<number> {
  return page
    .getByRole("heading", { name, level: 2 })
    .evaluate((heading) => heading.getBoundingClientRect().top);
}

async function openSettings(page: Page): Promise<void> {
  await onboard(page);
  await openInApp(page, "/settings");
  await expect(sectionLinks(page).getByRole("link")).toHaveCount(
    SECTIONS.length,
  );
}

test.describe("Settings' links to its own sections", () => {
  test("lists every section, in page order", async ({ page }) => {
    await openSettings(page);

    await expect(sectionLinks(page).getByRole("link")).toHaveText(SECTIONS);
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(SECTIONS);
  });

  test("each link moves keyboard focus and the view to its section's heading", async ({
    page,
  }) => {
    await openSettings(page);
    const height = page.viewportSize()?.height ?? 720;

    for (const name of [...SECTIONS].reverse()) {
      await sectionLinks(page).getByRole("link", { name }).click();

      await expect(page.getByRole("heading", { name, level: 2 })).toBeFocused();
      const top = await topOf(page, name);
      expect(top, `${name} is in view`).toBeGreaterThanOrEqual(-1);
      expect(top, `${name} is in view`).toBeLessThan(height);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        "Settings",
      );
    }
  });

  test("works from the keyboard alone", async ({ page }) => {
    await openSettings(page);

    await sectionLinks(page).getByRole("link", { name: "AI provider" }).focus();
    await page.keyboard.press("Enter");

    await expect(
      page.getByRole("heading", { name: "AI provider", level: 2 }),
    ).toBeFocused();
  });

  test("adds one history entry at most, and Back returns to the top of Settings", async ({
    page,
  }) => {
    await openSettings(page);
    const entries = await page.evaluate(() => window.history.length);

    const link = sectionLinks(page).getByRole("link", {
      name: "Storage on this device",
    });
    await link.click();
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    await link.click();

    expect(await page.evaluate(() => window.history.length)).toBe(entries + 1);
    expect(new URL(page.url()).hash).toBe("#storage-on-this-device");

    await page.goBack();

    expect(new URL(page.url()).pathname).toBe("/settings");
    expect(new URL(page.url()).hash).toBe("");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Settings",
    );
    await expect(sectionLinks(page)).toBeVisible();

    // Forward goes to the section again, with focus on its heading.
    await page.goForward();
    await expect(
      page.getByRole("heading", { name: "Storage on this device" }),
    ).toBeFocused();
  });

  test("a reload with a section in the address shows the locked screen, then Settings again, never 'not found'", async ({
    page,
  }) => {
    await openSettings(page);
    await sectionLinks(page)
      .getByRole("link", { name: "Recovery key" })
      .click();

    await page.reload();

    await expect(page.getByText(/not found/i)).toHaveCount(0);
    await expect(page.getByLabel("Device passphrase")).toBeVisible();
    await unlockThisDevice(page);
    await expect(
      page.getByRole("navigation", { name: "Primary" }),
    ).toBeVisible();
    await expect(page.getByText(/not found/i)).toHaveCount(0);
    await openInApp(page, "/settings");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Settings",
    );
  });
});
