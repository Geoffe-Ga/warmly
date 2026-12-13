/**
 * The evening theme in a real browser: the device's light or dark setting
 * decides, nothing is stored, and a printed page is the same either way.
 *
 * Whether every pair of colours has enough contrast is a unit test
 * (`tests/frontend/ui/contrast.test.ts`), and every screen is checked
 * with axe in both themes by the sweep (`a11y.spec.ts`). These tests show
 * that a browser really applies the tokens.
 */
import { expect, test, type Page } from "../fixtures/test";

const DAY = { paper: "rgb(255, 247, 248)", ink: "rgb(46, 42, 43)" };
const EVENING = { paper: "rgb(34, 27, 30)", ink: "rgb(247, 235, 238)" };

/** The colours the page itself is drawn in. */
function pageColours(page: Page): Promise<{ paper: string; ink: string }> {
  return page.evaluate(() => {
    const style = getComputedStyle(document.body);
    return { paper: style.backgroundColor, ink: style.color };
  });
}

/** One computed style of the first element a selector matches. */
function colourOf(
  page: Page,
  selector: string,
  property: string,
): Promise<string> {
  return page
    .locator(selector)
    .first()
    .evaluate(
      (element, name) => getComputedStyle(element).getPropertyValue(name),
      property,
    );
}

// PRD UI-001 as amended (ADR-0022)
test.describe("the evening theme (UI-001)", () => {
  test("follows the device: pink paper by day, dark paper and light ink when it asks for dark", async ({
    page,
  }) => {
    await page.goto("/dev/components");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    expect(await pageColours(page)).toEqual(DAY);

    await page.emulateMedia({ colorScheme: "dark" });
    expect(await pageColours(page)).toEqual(EVENING);

    await page.emulateMedia({ colorScheme: "light" });
    expect(await pageColours(page)).toEqual(DAY);
  });

  test("draws a button, an icon and a picture from the evening tokens", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/dev/components");
    await expect(page.locator(".icon-samples").first()).toBeVisible();

    // Wine with paper-dark words on it; plum lines.
    expect(await colourOf(page, ".button--primary", "background-color")).toBe(
      "rgb(240, 140, 162)",
    );
    expect(await colourOf(page, ".button--primary", "color")).toBe(
      "rgb(34, 27, 30)",
    );
    expect(await colourOf(page, ".icon-samples .icon__line", "stroke")).toBe(
      "rgb(227, 181, 218)",
    );

    // The sign-in screen has the picture: its lines are the light ink.
    await page.goto("/");
    await expect(page.locator(".illustration").first()).toBeVisible();
    expect(await colourOf(page, ".illustration__envelope", "stroke")).toBe(
      "rgb(247, 235, 238)",
    );
  });

  test("stores no choice: the theme is not kept in the browser's storage", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/dev/components");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    const stored = await page.evaluate(() => ({
      local: Object.keys(localStorage),
      session: Object.keys(sessionStorage),
      attribute: document.documentElement.getAttribute("data-theme"),
    }));

    expect(stored.local.filter((key) => /theme|scheme/i.test(key))).toEqual([]);
    expect(stored.session.filter((key) => /theme|scheme/i.test(key))).toEqual(
      [],
    );
    expect(stored.attribute).toBeNull();
  });

  test("prints black on white whatever the device's setting (CC-013)", async ({
    page,
  }) => {
    await page.goto("/dev/components");
    await page.emulateMedia({ media: "print", colorScheme: "dark" });

    const printed = await page.evaluate(() => {
      const style = getComputedStyle(document.body);
      const root = getComputedStyle(document.documentElement);
      return {
        background: style.backgroundColor,
        words: style.color,
        paper: root.getPropertyValue("--color-paper").trim(),
      };
    });

    expect(printed.background).toBe("rgb(255, 255, 255)");
    expect(printed.words).toBe("rgb(0, 0, 0)");
    expect(printed.paper).toBe("#fff7f8");
  });
});
