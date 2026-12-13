import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "../fixtures/test";

import { onboard, openMenu } from "./account";

const WCAG_22_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const GALLERY = "/dev/components";

/**
 * Open the gallery and wait until the app has finished starting, so a test
 * never measures the brief "Opening Warmly" screen instead.
 */
async function openGallery(page: Page): Promise<void> {
  await page.goto(GALLERY);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Component gallery",
  );
}

test.describe("component kit (UI-001..008, AC-23)", () => {
  test("has no detectable WCAG 2.2 AA violations", async ({ page }) => {
    await openGallery(page);

    const results = await new AxeBuilder({ page })
      .withTags(WCAG_22_AA)
      .analyze();

    expect(results.violations).toEqual([]);
  });

  test("has no violations with the confirm dialog open", async ({ page }) => {
    await openGallery(page);
    await page.getByRole("button", { name: "Delete sample" }).click();
    await expect(page.getByRole("alertdialog")).toBeVisible();

    const results = await new AxeBuilder({ page })
      .withTags(WCAG_22_AA)
      .analyze();

    expect(results.violations).toEqual([]);
  });

  test("the dialog traps focus, closes on Escape and restores focus", async ({
    page,
  }) => {
    await openGallery(page);
    const opener = page.getByRole("button", { name: "Delete sample" });
    await opener.click();
    const dialog = page.getByRole("alertdialog");
    const cancel = dialog.getByRole("button", { name: "Cancel" });
    const confirm = dialog.getByRole("button", { name: "Delete sample" });

    await expect(cancel).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(confirm).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(cancel).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
    await expect(page.getByText("You cancelled.")).toBeVisible();
  });

  test("every control meets the 44 by 44 pixel touch target", async ({
    page,
  }) => {
    await openGallery(page);

    // A checkbox is tapped through the label that wraps it, so the label is
    // the target that is measured.
    const controls = page.locator(
      "main button, main input:not([type=checkbox]), main textarea, main label:has(input[type=checkbox])",
    );
    await expect(
      page.locator("main input[type=checkbox]:not(label input)"),
    ).toHaveCount(0);
    expect(
      await page.locator("main label:has(input[type=checkbox])").count(),
    ).toBeGreaterThan(0);
    const count = await controls.count();
    expect(count).toBeGreaterThan(0);
    for (let index = 0; index < count; index += 1) {
      const box = await controls.nth(index).boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  });

  test("content reflows at 320 pixels wide without horizontal scrolling", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openGallery(page);

    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );

    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("honours a reduced-motion preference", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openGallery(page);

    const duration = await page
      .getByRole("button", { name: "Primary" })
      .evaluate((element) => getComputedStyle(element).transitionDuration);

    expect(duration).toBe("0s");
  });
});

/** What the browser computed for one property of the first match. */
async function computed(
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

/** The font faces the page has loaded, as "Family weight". */
async function loadedFaces(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts]
      .filter((face) => face.status === "loaded")
      .map((face) => `${face.family.replace(/"/g, "")} ${face.weight}`)
      .sort();
  });
}

/** Press a button with the mouse and read its lip and offset while held. */
async function whilePressed(page: Page, name: string): Promise<string[]> {
  const button = page.getByRole("button", { name, exact: true });
  await button.hover();
  await page.mouse.down();
  const style = await button.evaluate((element) => {
    const { boxShadow, transform } = getComputedStyle(element);
    return [boxShadow, transform];
  });
  await page.mouse.up();
  return style;
}

test.describe("the look the owner chose (#154)", () => {
  test("headings are Instrument Serif and everything else Instrument Sans, loaded from this origin", async ({
    page,
  }) => {
    const fonts: string[] = [];
    page.on("request", (request) => {
      if (request.resourceType() === "font") {
        fonts.push(request.url());
      }
    });
    await openGallery(page);

    expect(await loadedFaces(page)).toEqual([
      "Instrument Sans 400",
      "Instrument Sans 600",
      "Instrument Serif 400",
    ]);
    expect(await computed(page, "h1", "font-family")).toMatch(
      /^"?Instrument Serif"?,/,
    );
    expect(await computed(page, "h2", "font-family")).toMatch(
      /^"?Instrument Serif"?,/,
    );
    expect(await computed(page, "h2", "font-weight")).toBe("400");
    expect(await computed(page, "body", "font-family")).toMatch(
      /^"?Instrument Sans"?,/,
    );
    expect(fonts.length).toBeGreaterThan(0);
    const origin = new URL(page.url()).origin;
    for (const url of fonts) {
      expect(new URL(url).origin).toBe(origin);
      expect(url).toMatch(/\.woff2$/);
    }
  });

  test("the page heading is 2.5rem in ink with a 2px wavy coral underline 0.22em below", async ({
    page,
  }) => {
    await openGallery(page);

    expect(await computed(page, "h1", "font-size")).toBe("40px");
    expect(await computed(page, "h1", "color")).toBe("rgb(46, 42, 43)");
    expect(await computed(page, "h1", "text-decoration-line")).toBe(
      "underline",
    );
    expect(await computed(page, "h1", "text-decoration-style")).toBe("wavy");
    expect(await computed(page, "h1", "text-decoration-color")).toBe(
      "rgb(227, 93, 122)",
    );
    expect(await computed(page, "h1", "text-decoration-thickness")).toBe("2px");
    // 0.22em of 40px
    expect(
      Number.parseFloat(await computed(page, "h1", "text-underline-offset")),
    ).toBeCloseTo(8.8, 1);
  });

  test("a button stands on a 3px lip that collapses when pressed, and an unavailable one lies flat", async ({
    page,
  }) => {
    await openGallery(page);
    const lips = {
      Primary: "rgb(104, 31, 48) 0px 3px 0px 0px",
      Secondary: "rgb(168, 104, 122) 0px 3px 0px 0px",
      Danger: "rgb(100, 14, 27) 0px 3px 0px 0px",
    };
    for (const [name, lip] of Object.entries(lips)) {
      const button = page.getByRole("button", { name, exact: true });
      expect(
        await button.evaluate((element) => getComputedStyle(element).boxShadow),
        name,
      ).toBe(lip);
    }

    // Pressed: no lip, and 3px lower, where the lip was.
    expect(await whilePressed(page, "Secondary")).toEqual([
      "none",
      "matrix(1, 0, 0, 1, 0, 3)",
    ]);

    const unavailable = page.getByRole("button", { name: "Unavailable" });
    expect(
      await unavailable.evaluate((element) => {
        const { boxShadow, borderTopStyle } = getComputedStyle(element);
        return [boxShadow, borderTopStyle];
      }),
    ).toEqual(["none", "dashed"]);
    expect(await whilePressed(page, "Unavailable")).toEqual(["none", "none"]);
  });

  test("the focus ring is still a 3px solid ring", async ({ page }) => {
    await openGallery(page);
    const button = page.getByRole("button", { name: "Primary", exact: true });
    // A key press first, so the browser treats the focus as keyboard focus
    // (`:focus-visible`), the case the ring is for.
    await page.keyboard.press("Shift");
    await button.focus();

    await expect(button).toBeFocused();
    expect(
      await button.evaluate((element) => {
        const { outlineStyle, outlineWidth } = getComputedStyle(element);
        return [outlineStyle, outlineWidth];
      }),
    ).toEqual(["solid", "3px"]);
  });

  test("a card is a borderless blush tint with rounder corners, and a field in it keeps its border", async ({
    page,
  }) => {
    await openGallery(page);
    const field = ".card .field__control";

    expect(await computed(page, ".card", "border-top-width")).toBe("0px");
    expect(await computed(page, ".card", "background-color")).toBe(
      "rgb(254, 240, 242)",
    );
    expect(await computed(page, ".card", "border-top-left-radius")).toBe(
      "18px",
    );
    expect(await computed(page, field, "border-top-width")).toBe("2px");
    expect(await computed(page, field, "border-top-color")).toBe(
      "rgb(168, 104, 122)",
    );
  });

  test("Home's tiles are borderless on blush with rounder corners, and a device's labels are plum", async ({
    page,
  }) => {
    await onboard(page);
    const tile = 'nav[aria-label="Primary"] .action';

    expect(await computed(page, tile, "border-top-width")).toBe("0px");
    expect(await computed(page, tile, "background-color")).toBe(
      "rgb(253, 228, 232)",
    );
    expect(await computed(page, tile, "border-top-left-radius")).toBe("18px");

    await openMenu(page);
    await page.getByRole("link", { name: "Manage Devices" }).click();
    await expect(page.locator(".detail-list dt").first()).toBeVisible();
    expect(await computed(page, ".detail-list dt", "color")).toBe(
      "rgb(109, 59, 99)",
    );
  });

  test("icons are plum lines with a pale wash, roughened by the one filter, and stay still (#156)", async ({
    page,
  }) => {
    await openGallery(page);
    const icon = '.icon-samples svg[data-icon="lock"]';

    expect(await computed(page, `${icon} .icon__line`, "stroke")).toBe(
      "rgb(109, 59, 99)",
    );
    expect(await computed(page, `${icon} .icon__wash`, "fill")).toBe(
      "rgb(236, 219, 232)",
    );
    expect(await computed(page, icon, "width")).toBe("24px");
    expect(await computed(page, icon, "animation-name")).toBe("none");
    expect(await page.locator("filter#icon-roughen").count()).toBe(1);
    // On a filled button plum would not show: the icon takes the words' colour.
    expect(await computed(page, ".button--primary .icon__line", "stroke")).toBe(
      await computed(page, ".button--primary:has(.icon)", "color"),
    );
  });

  test("in forced colours an icon is the system text colour with no wash (#156)", async ({
    page,
  }) => {
    await page.emulateMedia({ forcedColors: "active" });
    await openGallery(page);
    const icon = '.icon-samples svg[data-icon="lock"]';

    expect(await computed(page, `${icon} .icon__wash`, "fill")).toBe("none");
    // The system's text colour, whatever it is: no longer the plum token.
    expect(await computed(page, `${icon} .icon__line`, "stroke")).not.toBe(
      "rgb(109, 59, 99)",
    );
  });

  test("the Letters picture leads Home in a blush band, clear of the heading, at 320px (#157)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await onboard(page);
    const picture = page.locator("svg.illustration");

    await expect(picture).toHaveCount(1);
    expect(await computed(page, "svg.illustration", "height")).toBe("170px");
    expect(await computed(page, "svg.illustration", "background-color")).toBe(
      "rgb(253, 228, 232)",
    );
    expect(await computed(page, ".illustration__envelope", "stroke")).toBe(
      "rgb(46, 42, 43)",
    );
    const band = await picture.boundingBox();
    const heading = await page.getByRole("heading", { level: 1 }).boundingBox();
    expect(band).not.toBeNull();
    expect(heading).not.toBeNull();
    expect((band?.y ?? 0) + (band?.height ?? 0)).toBeLessThanOrEqual(
      heading?.y ?? 0,
    );
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
  });

  for (const width of [320, 390, 1280]) {
    test(`Home's three actions are equal squares in one row at ${String(width)}px, with nothing spilling out (#158)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await onboard(page);
      const tiles = page.locator('nav[aria-label="Primary"] .action--square');
      await expect(tiles).toHaveCount(3);

      const boxes = await tiles.evaluateAll((elements) =>
        elements.map((element) => {
          const box = element.getBoundingClientRect();
          return {
            top: Math.round(box.top),
            width: Math.round(box.width),
            height: Math.round(box.height),
            spills: element.scrollHeight > element.clientHeight + 1,
          };
        }),
      );
      // One row, equal widths and heights, at least as tall as wide.
      expect(new Set(boxes.map((box) => box.top)).size).toBe(1);
      expect(new Set(boxes.map((box) => box.width)).size).toBe(1);
      expect(new Set(boxes.map((box) => box.height)).size).toBe(1);
      for (const box of boxes) {
        expect(box.height).toBeGreaterThanOrEqual(box.width);
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.spills).toBe(false);
      }
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(0);
      await expect(
        page.getByRole("link", { name: "Prepare for a Conversation" }),
      ).toBeVisible();
    });
  }

  test("narrower than 320px, Home's actions are rows again and nothing scrolls sideways (#158)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 280, height: 800 });
    await onboard(page);

    const tops = await page
      .locator('nav[aria-label="Primary"] .action--square')
      .evaluateAll((elements) =>
        elements.map((element) =>
          Math.round(element.getBoundingClientRect().top),
        ),
      );
    expect(new Set(tops).size).toBe(3);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
  });
});
