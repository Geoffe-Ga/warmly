/**
 * Helpers for driving the account flows in the `e2e` build, which uses
 * in-memory doubles for the Creekmasons account and key storage. Signing in
 * is the only way in (ADR-0019): the stand-in account app signs a synthetic
 * user in at once and comes straight back.
 */
import {
  FAKE_CREEKMASONS_PASSWORD,
  FAKE_CREEKMASONS_USER_KEY,
} from "../../src/testing/fake-creekmasons";
import { expect, type Page } from "../fixtures/test";

/** A synthetic device passphrase. */
export const DEVICE_PASSPHRASE = ["lamp", "river", "kettle"].join(" ");

/** The synthetic Creekmasons account. Nothing here is real. */
export const ACCOUNT = {
  /** Its password, for proving the first factor again. */
  password: FAKE_CREEKMASONS_PASSWORD,
};

/** A second synthetic Creekmasons user, for a test with two accounts. */
export const OTHER_USER = "user_fakeCreekmasonsRobin";

/**
 * Sign in with the stand-in Creekmasons account, which comes straight back
 * from the "account app" to wherever signing in leads.
 *
 * @param page - The page to drive.
 * @param user - Which synthetic Clerk user to sign in as; the default one
 *   when omitted.
 */
export async function signIn(page: Page, user?: string): Promise<void> {
  await page.goto("/sign-in");
  if (user !== undefined) {
    await page.evaluate(
      ([key, value]) => {
        sessionStorage.setItem(key, value);
      },
      [FAKE_CREEKMASONS_USER_KEY, user] as const,
    );
  }
  await page
    .getByRole("button", { name: "Continue with your Creekmasons account" })
    .click();
}

/**
 * Sign in for the first time and finish onboarding, ending unlocked on Home.
 *
 * @param page - The page to drive.
 * @param user - Which synthetic Clerk user, for a test with two accounts.
 * @returns The recovery key that was shown.
 */
export async function onboard(page: Page, user?: string): Promise<string> {
  await signIn(page, user);

  const recoveryKey = (
    await page.getByTestId("recovery-key").innerText()
  ).trim();
  await page
    .getByLabel("Type the last group of your key")
    .fill(lastGroup(recoveryKey));
  await page.getByRole("button", { name: "I've saved my key" }).click();
  await trustThisDevice(page);

  await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
  return recoveryKey;
}

/**
 * On the offer to trust this device, set the device passphrase.
 *
 * @param page - The page showing the offer.
 */
export async function trustThisDevice(page: Page): Promise<void> {
  await page.getByLabel("Device passphrase").fill(DEVICE_PASSPHRASE);
  await page.getByLabel("Type it again").fill(DEVICE_PASSPHRASE);
  await page.getByRole("button", { name: "Trust this device" }).click();
}

/**
 * On the offer to trust this device, decline it.
 *
 * @param page - The page showing the offer.
 */
export async function declineDeviceTrust(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Not now" }).click();
}

/**
 * Unlock a trusted device from the locked screen.
 *
 * @param page - The page showing the locked screen.
 */
export async function unlockThisDevice(page: Page): Promise<void> {
  await page.getByLabel("Device passphrase").fill(DEVICE_PASSPHRASE);
  await page.getByRole("button", { name: "Unlock" }).click();
}

/**
 * The last dash-separated group of a recovery key.
 *
 * @param recoveryKey - The key as shown.
 * @returns Its final group.
 */
export function lastGroup(recoveryKey: string): string {
  return recoveryKey.split("-").at(-1) ?? "";
}

/**
 * Read the account key fingerprint from Settings, without reloading.
 *
 * @param page - An unlocked page.
 * @returns The fingerprint shown.
 */
export async function keyFingerprint(page: Page): Promise<string> {
  await openInApp(page, "/settings");
  return (await page.getByTestId("key-fingerprint").innerText()).trim();
}

/**
 * Go to a path without reloading the page, as an in-app link would. A reload
 * would lock the app, because keys live in memory only.
 *
 * @param page - The page to drive.
 * @param path - The in-app path to open.
 */
export async function openInApp(page: Page, path: string): Promise<void> {
  await page.evaluate((target) => {
    window.history.pushState(null, "", target);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, path);
}

/**
 * Open the menu in the top bar, where the secondary navigation, Sync now
 * and Sign out are while unlocked.
 *
 * @param page - An unlocked page.
 */
export async function openMenu(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Menu" }).click();
}
