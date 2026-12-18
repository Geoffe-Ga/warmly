import { expect } from "vitest";
import { render, screen, waitFor } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";

import { App } from "../../../src/app/App";
import { createLockHooks } from "../../../src/app/lock-hooks";
import { createOnboarding } from "../../../src/app/onboarding";
import type { Services } from "../../../src/app/services";
import { createSession, type SessionState } from "../../../src/app/session";
import { createRevocationSignal } from "../../../src/devices/revocation";
import { createEventBus } from "../../../src/domain/events";
import { browserPersistence } from "../../../src/storage/persistence";
import type { JournalEntry } from "../../../src/domain/journal/types";
import { MemoryRecordStore } from "../../../src/storage/record-store";
import { ProviderCredentials } from "../../../src/ai/credentials";
import { createGateway } from "../../../src/ai/gateway";
import { createPlanSignal } from "../../../src/api/plan-signal";
import { createUpdates } from "../../../src/app/updates";
import {
  CREEKMASONS_RETURN_PATH,
  type CreekmasonsAccount,
} from "../../../src/auth/creekmasons-account";
import { SyncEngine } from "../../../src/sync/engine";
import { SyncScheduler } from "../../../src/sync/scheduler";
import type { SyncSource } from "../../../src/sync/source";
import { UNAVAILABLE_TRANSPORT } from "../../../src/sync/transport";
import { RecordCardsStore } from "../../../src/domain/cards/store";
import { DEPENDENCY_RULES } from "../../../src/domain/dependency-rules";
import { Invalidator } from "../../../src/domain/deps/invalidate";
import { CitedPassage } from "../../../src/domain/reflect/passage";
import { RecordReflectSessions } from "../../../src/domain/reflect/sessions";
import { FakeAuthClient } from "../../../src/testing/fake-auth-client";
import { createFakeCreekmasons } from "../../../src/testing/fake-creekmasons";
import { FakeDeviceDirectory } from "../../../src/testing/fake-device-directory";
import { FakeDevicePairing } from "../../../src/testing/fake-device-pairing";
import {
  FAKE_DEVICE_PASSPHRASE,
  FakeKeyVault,
} from "../../../src/testing/fake-key-vault";

/** Services built on the in-memory doubles, with the doubles exposed. */
export interface TestServices extends Services {
  readonly auth: FakeAuthClient;
  readonly vault: FakeKeyVault;
  readonly devices: FakeDeviceDirectory;
  readonly pairing: FakeDevicePairing;
  readonly records: MemoryRecordStore;
}

/** A sync source with nothing in it, for tests of screens. */
const NOTHING_TO_SYNC: SyncSource = {
  pending: () => Promise.resolve([]),
  acknowledge: () => Promise.resolve(),
  applyPage: () => Promise.resolve([]),
  cursor: () => Promise.resolve("0"),
  forgetCursor: () => Promise.resolve(),
  parkedCount: () => Promise.resolve(0),
  pendingCount: () => Promise.resolve(0),
  subscribe: () => () => undefined,
};

/** Sample values for the `:id` segments of parameterised routes. */
export const SAMPLE_PARAMS = { id: "sample-1", cardId: "sample-2" };

// Assembled from words so no credential-shaped literal sits in the repository.
const SYNTHETIC_PHRASE = ["correct", "horse", "battery"].join(" ");

/** A synthetic account used across the account tests. Nothing here is real. */
export const ACCOUNT = {
  email: "sam@example.com",
  password: SYNTHETIC_PHRASE,
};

/**
 * Build services for a test.
 *
 * @param state - The session state to start in.
 * @returns Services backed by fresh doubles.
 */
export function testServices(state: SessionState = "signed_out"): TestServices {
  const vault = new FakeKeyVault();
  const records = new MemoryRecordStore();
  const revocation = createRevocationSignal();
  const devices = new FakeDeviceDirectory();
  devices.password = ACCOUNT.password;
  devices.onThisDeviceRevoked = revocation.report;
  const credentials = new ProviderCredentials(records);
  return {
    auth: new FakeAuthClient(),
    creekmasons: undefined,
    plan: createPlanSignal(),
    vault,
    devices,
    revocation,
    records,
    forgetThisDevice: () => {
      vault.forgetThisDevice();
      return Promise.resolve();
    },
    pairing: new FakeDevicePairing(vault),
    session: createSession(state),
    onboarding: createOnboarding(),
    lockHooks: createLockHooks(),
    events: createEventBus(),
    persistence: browserPersistence(undefined),
    updates: createUpdates(),
    ai: createGateway(credentials),
    credentials,
    cards: new RecordCardsStore(records),
    reflect: new RecordReflectSessions(records),
    passage: new CitedPassage(),
    invalidation: new Invalidator(records, DEPENDENCY_RULES),
    sync: new SyncScheduler(
      new SyncEngine(NOTHING_TO_SYNC, UNAVAILABLE_TRANSPORT),
    ),
  };
}

/** Test services that sign in with the stand-in Creekmasons account. */
export type CreekmasonsServices = TestServices & {
  readonly creekmasons: CreekmasonsAccount;
};

/**
 * Build services for a test that signs in with Creekmasons (ADR-0019). The
 * stand-in account app never navigates: where it would send the page is
 * recorded in `left`.
 *
 * @param state - The session state to start in.
 * @returns The services, and the addresses the page was sent to.
 */
export function creekmasonsServices(state: SessionState = "signed_out"): {
  services: CreekmasonsServices;
  left: string[];
} {
  const left: string[] = [];
  const services = {
    ...testServices(state),
    creekmasons: createFakeCreekmasons(sessionStorage, {
      origin: "https://warmly.example.test",
      assign: (url) => {
        left.push(url);
      },
    }),
  };
  return { services, left };
}

/**
 * Sign in with the stand-in Creekmasons account and come back: what pressing
 * "Continue with your Creekmasons account" and returning from the account app
 * does.
 *
 * @param services - Services from {@link creekmasonsServices}.
 * @returns The services in use.
 */
export async function returnFromCreekmasons(
  services: CreekmasonsServices,
): Promise<CreekmasonsServices> {
  services.creekmasons.begin();
  await renderApp(CREEKMASONS_RETURN_PATH, services);
  return services;
}

/**
 * Finish creating an account's keys, as onboarding does once the user has
 * confirmed the recovery key. Leaves the vault unlocked on a trusted device.
 *
 * @param vault - The vault double.
 */
export async function setUpKeys(vault: FakeKeyVault): Promise<void> {
  await vault.createAccountKeys();
  await vault.confirmRecoveryKey();
  await vault.trustThisDevice(FAKE_DEVICE_PASSPHRASE);
}

/** Point the browser at a path before the app renders. */
export function visit(path: string): void {
  window.history.replaceState(null, "", path);
}

/**
 * Render the app at a path and wait until it has finished starting up.
 *
 * @param path - Where to start.
 * @param services - Services to inject; defaults to a signed-out set.
 * @returns The services in use.
 */
export async function renderApp(
  path: string,
  services: TestServices = testServices(),
): Promise<TestServices> {
  visit(path);
  render(<App services={services} />);
  await waitFor(() => {
    expect(heading().textContent).not.toBe("Opening Warmly");
  });
  return services;
}

/**
 * Open the menu in the top bar, where the secondary navigation, Sync now
 * and Sign out are while unlocked.
 */
export async function openMenu(): Promise<void> {
  await userEvent.click(screen.getByRole("button", { name: "Menu" }));
}

/** The screen's single page heading. */
export function heading(): HTMLElement {
  return screen.getByRole("heading", { level: 1 });
}

/**
 * Watch, or stand in for, the store's writes of journal entries. Writes of
 * any other kind of record go to the real store untouched.
 *
 * @param records - The store double.
 * @param write - Given each entry and the real `put` for it.
 */
export function onEntryPut(
  records: MemoryRecordStore,
  write: (entry: JournalEntry, put: () => Promise<void>) => Promise<void>,
): void {
  const put = records.put.bind(records);
  records.put = (kind, record) =>
    kind === "journal-entry"
      ? write(record as JournalEntry, () => put(kind, record))
      : put(kind, record);
}

/**
 * Make the store's `reload` answer with a journal entry of the test's
 * choosing.
 *
 * @param records - The store double.
 * @param load - Returns what `reload` should find.
 */
export function onEntryReload(
  records: MemoryRecordStore,
  load: () => Promise<JournalEntry | undefined>,
): void {
  records.reload = (() => load()) as MemoryRecordStore["reload"];
}
