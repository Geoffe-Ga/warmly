import AxeBuilder from "@axe-core/playwright";

import { redirectFor } from "../../src/app/access";
import { ROUTES, pathFor, type RouteDef } from "../../src/app/routes";
import { expect, test } from "../fixtures/test";

const WCAG_22_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const SAMPLE_PARAMS = { id: "sample-1", cardId: "sample-2" };

/**
 * The real production build, built with no Creekmasons instance configured:
 * nobody can sign in here (ADR-0019), so these tests cover what a signed-out
 * visitor sees and what must not be in the bundle.
 */
test.describe("production build: signed-out access (DEV-005)", () => {
  // Asked of the access rules themselves, so a new access level cannot be
  // left out of one list or the other.
  const needsSignIn = (route: RouteDef): boolean =>
    redirectFor(route.access, "signed_out") !== undefined;
  for (const route of ROUTES.filter(needsSignIn)) {
    test(`${route.id} is not reachable signed out`, async ({ page }) => {
      await page.goto(pathFor(route.id, SAMPLE_PARAMS));

      await expect(page).toHaveURL(/\/sign-in$/);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        "Sign in",
      );
    });
  }

  for (const route of ROUTES.filter((route) => !needsSignIn(route))) {
    test(`${route.id} renders and has no WCAG 2.2 AA violations (AC-23)`, async ({
      page,
    }) => {
      await page.goto(pathFor(route.id, SAMPLE_PARAMS));

      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        route.title,
      );
      const results = await new AxeBuilder({ page })
        .withTags(WCAG_22_AA)
        .analyze();
      expect(results.violations).toEqual([]);
    });
  }

  test("links a valid web app manifest for PWA install", async ({ page }) => {
    await page.goto("/sign-in");

    const href = await page
      .locator('link[rel="manifest"]')
      .getAttribute("href");
    expect(href).toBeTruthy();
    const response = await page.request.get(href as string);
    expect(response.ok()).toBe(true);
    const manifest = (await response.json()) as Record<string, unknown>;
    expect(manifest["name"]).toBe("Warmly");
    expect(manifest["display"]).toBe("standalone");
  });

  test("an unknown path shows not-found without echoing the path", async ({
    page,
  }) => {
    await page.goto("/some-private-words-in-the-url");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Page not found",
    );
    await expect(page.locator("body")).not.toContainText("private-words");
  });
});

test.describe("production build: no test doubles or development tools", () => {
  test("sign-in says signing in is unavailable instead of pretending", async ({
    page,
  }) => {
    await page.goto("/sign-in");

    await expect(
      page.getByText("Signing in isn't available in this version of Warmly."),
    ).toBeVisible();
    await expect(
      page.getByRole("button", {
        name: "Continue with your Creekmasons account",
      }),
    ).toHaveCount(0);
    await expect(page.getByLabel("Password")).toHaveCount(0);
  });

  test("the return from the account app says the same", async ({ page }) => {
    await page.goto("/sign-in/creekmasons");

    await expect(
      page.getByText(/isn't available in this version/),
    ).toBeVisible();
  });

  test("the component gallery route does not exist", async ({ page }) => {
    await page.goto("/dev/components");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Page not found",
    );
  });

  test("no served script contains a double, its storage key or the gallery", async ({
    page,
  }) => {
    await page.goto("/sign-in");

    const sources = await page
      .locator("script[src]")
      .evaluateAll((scripts) =>
        scripts.map((script) => (script as HTMLScriptElement).src),
      );
    expect(sources.length).toBeGreaterThan(0);
    for (const source of sources) {
      const body = await (await page.request.get(source)).text();
      expect(body).not.toContain("Component gallery");
      expect(body).not.toContain("warmly.fake.");
      expect(body).not.toContain("FAKE-KEY0");
    }
  });

  test("nothing is written to web storage by a signed-out visit", async ({
    page,
  }) => {
    await page.goto("/sign-in");
    await page.getByRole("link", { name: "What Warmly is and is not" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "What Warmly is and is not",
    );

    const stored = await page.evaluate(() => ({
      session: sessionStorage.length,
      local: localStorage.length,
    }));

    expect(stored).toEqual({ session: 0, local: 0 });
  });
});
