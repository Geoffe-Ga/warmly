/**
 * The person's own provider key, in the browser: saved encrypted, shown
 * only by its provider and last four characters, kept across a reload,
 * settled by the person when changed in two places, and deleted for good
 * (PRD SEC-004, AC-22; ADR-0023).
 *
 * This build is not a production build: it offers the form, and uses the
 * stand-in whatever key is saved, so nothing here reaches a provider.
 */
import { expect, test, type Page } from "../fixtures/test";

import { onboard, openInApp, unlockThisDevice } from "./account";
import { parkStoredVersion } from "./conflict";

// A made-up key, built from parts so that nothing key-shaped is written
// down, even a false one (the secret scan would stop on it).
const KEY = ["sk", "CANARY", "abcdefghij", "1234"].join("-");
const OTHER_KEY = "sk-ant-CANARY-klmnopqrst-5678";

/** Everything IndexedDB holds for this page, as text. */
function storedText(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const settled = <T>(request: IDBRequest<T>): Promise<T> =>
      new Promise((resolve, reject) => {
        request.onsuccess = () => {
          resolve(request.result);
        };
        request.onerror = () => {
          reject(new Error("a database request failed"));
        };
      });
    const text = (value: unknown): string => {
      if (value instanceof Uint8Array) {
        return new TextDecoder().decode(value);
      }
      if (value instanceof ArrayBuffer) {
        return new TextDecoder().decode(new Uint8Array(value));
      }
      if (Array.isArray(value)) {
        return value.map(text).join(" ");
      }
      if (typeof value === "object" && value !== null) {
        return Object.entries(value)
          .map(([key, inner]) => `${key} ${text(inner)}`)
          .join(" ");
      }
      return String(value);
    };
    const parts: string[] = [];
    for (const { name } of await indexedDB.databases()) {
      const database = await settled(indexedDB.open(name ?? ""));
      for (const store of database.objectStoreNames) {
        const rows = await settled(
          database.transaction(store).objectStore(store).getAll(),
        );
        parts.push(store, text(rows));
      }
      database.close();
    }
    return parts.join(" ");
  });
}

async function saveKey(page: Page, key: string): Promise<void> {
  await page.getByLabel(/API key$/).fill(key);
  await page
    .getByRole("button", { name: /^(Save key|Replace the saved key)$/ })
    .click();
}

test.describe("the provider key (SEC-004, AC-22)", () => {
  test("is saved encrypted, shown by its last four characters only, kept across a reload, and deleted when asked", async ({
    page,
  }) => {
    await onboard(page);
    await openInApp(page, "/settings");

    await saveKey(page, KEY);

    await expect(
      page.getByText("Saved: OpenAI key ending in 1234", { exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel(/API key$/)).toHaveValue("");
    expect(await page.content()).not.toContain("CANARY");
    expect(page.url()).not.toContain("CANARY");
    const stored = await storedText(page);
    expect(stored).toContain("records");
    expect(stored).not.toContain("CANARY");
    expect(
      await page.evaluate(() =>
        JSON.stringify({ ...localStorage, ...sessionStorage }),
      ),
    ).not.toContain("CANARY");

    await page.reload();
    await unlockThisDevice(page);
    await expect(
      page.getByRole("navigation", { name: "Primary" }),
    ).toBeVisible();
    await openInApp(page, "/settings");
    await expect(
      page.getByText("Saved: OpenAI key ending in 1234", { exact: true }),
    ).toBeVisible();
    expect(await page.content()).not.toContain("CANARY");

    await page
      .getByRole("button", { name: "Delete key: OpenAI key ending in 1234" })
      .click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete key" })
      .click();

    await expect(page.getByText("The key was deleted.")).toBeVisible();
    await expect(page.getByText(/^Saved:/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Save key" })).toBeVisible();
  });

  test("a key that cannot be saved is refused at the field, and none of it stays on the page", async ({
    page,
  }) => {
    await onboard(page);
    await openInApp(page, "/settings");

    await saveKey(page, "sk CANARY with spaces");

    const field = page.getByLabel(/API key$/);
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toBeFocused();
    await expect(page.getByText(/doesn't look like an API key/)).toBeVisible();
    await expect(field).toHaveValue("");
    expect(await page.content()).not.toContain("CANARY");
  });

  test("replaced here and on another device, both versions wait for the person, and neither key is shown", async ({
    page,
    context,
  }) => {
    await onboard(page);
    await openInApp(page, "/settings");
    await saveKey(page, KEY);
    await expect(page.locator(".sync-status [role=status]")).toHaveText(
      "All changes saved",
    );
    await parkStoredVersion(page);
    await context.setOffline(true);
    await page.getByRole("radio", { name: "Anthropic" }).check();
    await saveKey(page, OTHER_KEY);
    await expect(
      page.getByText("Saved: Anthropic key ending in 5678", { exact: true }),
    ).toBeVisible();

    await openInApp(page, "/sync/conflicts");

    const item = page.getByRole("region", { name: "A provider key" });
    await expect(item).toContainText("Anthropic key ending in 5678");
    await expect(item).toContainText("OpenAI key ending in 1234");
    expect(await page.content()).not.toContain("CANARY");

    await item.getByRole("button", { name: "Keep the other version" }).click();
    await expect(
      page.getByText(
        "The other device's version of the provider key was kept.",
      ),
    ).toBeVisible();
    await openInApp(page, "/settings");
    await expect(
      page.getByText("Saved: OpenAI key ending in 1234", { exact: true }),
    ).toBeVisible();
  });
});
