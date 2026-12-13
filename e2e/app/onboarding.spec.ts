import AxeBuilder from "@axe-core/playwright";

import { expect, test, type Page } from "../fixtures/test";

import {
  declineDeviceTrust,
  DEVICE_PASSPHRASE,
  onboard,
  openMenu,
  signIn,
  trustThisDevice,
  unlockThisDevice,
} from "./account";

const WCAG_22_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function expectNoViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
  expect(results.violations).toEqual([]);
}

test.describe("onboarding (AC-01, AC-23, DEV-006)", () => {
  test("a new user signs in with Creekmasons, saves the recovery key and reaches Home", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(
      page.getByText("Warmly uses your Creekmasons account"),
    ).toBeVisible();
    await expectNoViolations(page);

    await page
      .getByRole("button", { name: "Continue with your Creekmasons account" })
      .click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Save your recovery key",
    );
    await expect(page.getByText("cannot be recovered by anyone")).toBeVisible();
    await expectNoViolations(page);

    const recoveryKey = await page.getByTestId("recovery-key").innerText();
    await page
      .getByLabel("Type the last group of your key")
      .fill(recoveryKey.trim().split("-").at(-1) ?? "");
    await page.getByRole("button", { name: "I've saved my key" }).click();

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Unlock this device more easily",
    );
    await expect(page.getByText("It is not your account")).toBeVisible();
    await expectNoViolations(page);
    await page.getByLabel("Device passphrase").fill("short");
    await page.getByLabel("Type it again").fill("different");
    await page.getByRole("button", { name: "Trust this device" }).click();
    await expect(page.getByText("Use at least 12 characters.")).toBeVisible();
    await expect(page.getByLabel("Device passphrase")).toBeFocused();
    await expectNoViolations(page);
    await trustThisDevice(page);

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Warmly");
    const primary = page.getByRole("navigation", { name: "Primary" });
    // By the name each link is known by: the long label is shown with a
    // place to break, and named by its plain words.
    const links = primary.getByRole("link");
    await expect(links).toHaveCount(3);
    for (const [index, name] of [
      "Journal",
      "Reflect",
      "Prepare for a Conversation",
    ].entries()) {
      await expect(links.nth(index)).toHaveAccessibleName(name);
    }
    await expectNoViolations(page);
  });

  test("signing in asks for no email or password of Warmly's own (ADR-0019)", async ({
    page,
  }) => {
    await page.goto("/sign-in");

    await expect(page.getByRole("main").getByRole("textbox")).toHaveCount(0);
    await expect(page.getByLabel("Password")).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: /Create an account|Forgot/ }),
    ).toHaveCount(0);
  });

  test("returning with no sign-in to finish says so, with a way back", async ({
    page,
  }) => {
    await page.goto("/sign-in/creekmasons");

    await expect(
      page.getByText("There's no sign-in to finish here."),
    ).toBeVisible();
    await expectNoViolations(page);
    await page.getByRole("link", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sign in");
  });

  test("the recovery key is gone after a reload and is never shown again", async ({
    page,
  }) => {
    await signIn(page);
    await expect(page.getByTestId("recovery-key")).toBeVisible();

    await page.reload();

    await expect(page.getByTestId("recovery-key")).toHaveCount(0);
    await expect(page.getByText("shown only once")).toBeVisible();
  });
});

test.describe("lock, unlock and sign out (AC-21, DEV-005)", () => {
  test("Lock hides the private screen at once and Unlock brings Home back", async ({
    page,
  }) => {
    await onboard(page);
    await page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("link", { name: "Journal" })
      .click();
    await expect(page.getByText("Your entries, newest first.")).toBeVisible();

    await page.getByRole("button", { name: "Lock" }).click();

    await expect(page).toHaveURL(/\/locked$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Warmly is locked",
    );
    await expect(page.getByText("Your entries, newest first.")).toHaveCount(0);
    await expect(page.getByRole("navigation")).toHaveCount(0);
    await expectNoViolations(page);

    await page.getByRole("button", { name: "Unlock" }).click();
    await expect(
      page.getByText("Enter this device's passphrase."),
    ).toBeVisible();
    await page.getByLabel("Device passphrase").fill("not the passphrase");
    await page.getByRole("button", { name: "Unlock" }).click();
    await expect(page.getByRole("alert")).toContainText(
      "didn't unlock this device",
    );
    await expectNoViolations(page);
    await unlockThisDevice(page);
    await expect(
      page.getByRole("navigation", { name: "Primary" }),
    ).toBeVisible();
  });

  test("Back after locking does not reveal the private screen", async ({
    page,
  }) => {
    await onboard(page);
    await page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("link", { name: "Journal" })
      .click();
    await page.getByRole("button", { name: "Lock" }).click();

    await page.goBack();

    await expect(page.getByText("Your entries, newest first.")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Warmly is locked",
    );
  });

  test("a reload keeps the user signed in but locked", async ({ page }) => {
    await onboard(page);

    await page.goto("/journal");

    await expect(page).toHaveURL(/\/locked$/);
    await expect(page.getByText("Your entries, newest first.")).toHaveCount(0);
  });

  test("signing out returns to sign in, and the account can sign in again", async ({
    page,
  }) => {
    await onboard(page);

    await openMenu(page);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);

    await signIn(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Warmly is locked",
    );
    await unlockThisDevice(page);
    await expect(
      page.getByRole("navigation", { name: "Primary" }),
    ).toBeVisible();
  });

  test("a trusted device unlocks with its passphrase after a reload, and stores no readable key", async ({
    page,
  }) => {
    await onboard(page);
    await page.reload();

    // Keys live in memory only, so a reload locks. The device is still trusted.
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Warmly is locked",
    );
    await expect(page.getByRole("navigation")).toHaveCount(0);
    await unlockThisDevice(page);
    await expect(
      page.getByRole("navigation", { name: "Primary" }),
    ).toBeVisible();

    // Nothing that can decrypt is in web storage (SYNC-001), and the stored
    // device key cannot be exported.
    const stored = await page.evaluate(async () => {
      const names = (await indexedDB.databases()).map((d) => d.name ?? "");
      const name = names.find((n) => n.startsWith("warmly-device")) ?? "";
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const opening = indexedDB.open(name);
        opening.onsuccess = () => {
          resolve(opening.result);
        };
        opening.onerror = () => {
          reject(new Error("open failed"));
        };
      });
      const records = await new Promise<{ deviceKey: CryptoKey }[]>(
        (resolve, reject) => {
          const request = database
            .transaction("device-keys")
            .objectStore("device-keys")
            .getAll();
          request.onsuccess = () => {
            resolve(request.result as { deviceKey: CryptoKey }[]);
          };
          request.onerror = () => {
            reject(new Error("read failed"));
          };
        },
      );
      const exportable = await crypto.subtle
        .exportKey("raw", records[0]?.deviceKey as CryptoKey)
        .then(
          () => true,
          () => false,
        );
      return {
        records: records.length,
        extractable: records[0]?.deviceKey.extractable,
        exportable,
        webStorage: JSON.stringify({ ...localStorage, ...sessionStorage }),
      };
    });
    expect(stored.records).toBe(1);
    expect(stored.extractable).toBe(false);
    expect(stored.exportable).toBe(false);
    expect(stored.webStorage).not.toContain("deviceKey");
    expect(stored.webStorage).not.toContain(DEVICE_PASSPHRASE);
  });

  test("the recovery-key screen unlocks and is accessible", async ({
    page,
  }) => {
    const recoveryKey = await onboard(page);
    await page.getByRole("button", { name: "Lock" }).click();
    await page
      .getByRole("link", { name: "Use your recovery key instead" })
      .click();
    await expectNoViolations(page);

    await page.getByLabel("Recovery key").fill("wrong-key");
    await page.getByRole("button", { name: "Unlock" }).click();
    await expect(page.getByRole("alert")).toContainText(
      "doesn't look like a recovery key",
    );
    await expectNoViolations(page);

    await page.getByLabel("Recovery key").fill(recoveryKey.toLowerCase());
    await page.getByRole("button", { name: "Unlock" }).click();
    await declineDeviceTrust(page);
    await expect(
      page.getByRole("navigation", { name: "Primary" }),
    ).toBeVisible();
  });
});
