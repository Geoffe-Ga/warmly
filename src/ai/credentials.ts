/**
 * The person's saved provider key: saving, replacing and deleting it (PRD
 * SEC-004, AC-22; ADR-0023).
 *
 * Screens reach this as `services.credentials` and are only ever given
 * labels: which provider, and how the key ends. Nothing here returns the
 * key. Saving a key makes no network call and asks no provider whether it
 * is good: that would be an AI call nobody asked for.
 *
 * One key is saved at a time, and it is the choice of provider. Two devices
 * that each saved one while apart leave two; this never picks between
 * them. The screen shows both and the person deletes one.
 */
import {
  describeCredential,
  keyProblem,
  newCredential,
  tidyKey,
  type CredentialLabel,
  type KeyProblem,
} from "../domain/settings/credential";
import type { RecordStore } from "../storage/record-store";
import type { RealProviderId } from "./config";

const KIND = "provider-credential";

/** What was typed is not a key that can be saved. Nothing was stored. */
export class KeyRefusedError extends Error {
  readonly problem: KeyProblem;

  constructor(problem: KeyProblem) {
    super(`The key cannot be saved: ${problem}`);
    this.name = "KeyRefusedError";
    this.problem = problem;
  }
}

/**
 * More than one key is saved, so there is no one key to replace. Nothing
 * was stored: the person deletes one first.
 */
export class SeveralKeysError extends Error {
  constructor() {
    super("More than one provider key is saved");
    this.name = "SeveralKeysError";
  }
}

function onlyOne<T>(found: readonly T[]): T | undefined {
  return found.length === 1 ? found[0] : undefined;
}

/** The saved provider key, as screens may see and change it. */
export class ProviderCredentials {
  readonly #records: RecordStore;
  /** Whose key is saved, as last read. Never the key. */
  #chosen: RealProviderId | undefined;
  /** Counts readings, so a slow one cannot undo a later one. */
  #reading = 0;
  readonly #listeners = new Set<() => void>();

  /**
   * The app makes one of these and keeps it for as long as the page is
   * open, so it listens to the records for good and has no way to stop.
   *
   * @param records - The private records.
   */
  constructor(records: RecordStore) {
    this.#records = records;
    // Unlocking, locking, saving, deleting and sync all end here, so the
    // choice follows the stored key and is gone when the keys are.
    records.subscribe(() => {
      void this.#follow();
    });
    void this.#follow();
  }

  async #follow(): Promise<void> {
    const reading = ++this.#reading;
    let next: RealProviderId | undefined;
    try {
      next = onlyOne(await this.#records.list(KIND))?.provider;
    } catch {
      // Locked, or the store cannot be read: no provider is chosen.
      // Every failure is treated the same way on purpose. Choosing none
      // is the safe answer to all of them, and the screens that read
      // the records say what went wrong with the store themselves.
      next = undefined;
    }
    if (reading !== this.#reading || next === this.#chosen) {
      return;
    }
    this.#chosen = next;
    for (const listener of [...this.#listeners]) {
      listener();
    }
  }

  /**
   * Which provider the saved key chooses, as last read from the records.
   * Makes no network call.
   *
   * @returns The provider when exactly one key is saved. `undefined` when
   *   none is, when the app is locked, and when two are saved: the app
   *   never picks between two keys.
   */
  chosen(): RealProviderId | undefined {
    return this.#chosen;
  }

  /**
   * Be told when {@link ProviderCredentials.chosen} changes.
   *
   * @param listener - Called after each change.
   * @returns A function that stops the listener being called.
   */
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /**
   * The saved key, for the one request about to be sent to a provider.
   * Only the gateway's provider adapters are handed this (a test holds
   * that). The key is read from the records each time and kept nowhere.
   *
   * @param provider - The provider the request is going to.
   * @returns The key when exactly one key is saved and it is this
   *   provider's; otherwise `undefined`, and nothing is sent.
   */
  async keyFor(provider: RealProviderId): Promise<string | undefined> {
    const saved = onlyOne(await this.#records.list(KIND));
    return saved?.provider === provider ? saved.key : undefined;
  }

  /**
   * The saved keys, as labels.
   *
   * @returns One label when things are as they should be, none when no
   *   key is saved, and more than one only after two devices each saved a
   *   key while apart. In a fixed order, so a list does not jump about.
   */
  async saved(): Promise<CredentialLabel[]> {
    const found = await this.#records.list(KIND);
    return found
      .map(describeCredential)
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  /**
   * Save a key, in place of the one saved before if there is one.
   *
   * @param provider - Whose key it is.
   * @param typed - The key as typed or pasted.
   * @param now - The time of saving.
   * @returns The saved key's label.
   * @throws KeyRefusedError if it is not a key that can be saved.
   * @throws SeveralKeysError if more than one key is saved.
   * @throws StaleRecordError if the saved key changed meanwhile.
   */
  async save(
    provider: RealProviderId,
    typed: string,
    now: Date = new Date(),
  ): Promise<CredentialLabel> {
    const key = tidyKey(typed);
    const problem = keyProblem(key);
    if (problem !== undefined) {
      throw new KeyRefusedError(problem);
    }
    const existing = await this.#records.list(KIND);
    if (existing.length > 1) {
      throw new SeveralKeysError();
    }
    const [before] = existing;
    const next =
      before === undefined
        ? newCredential(provider, key, now)
        : { ...before, provider, key, updatedAt: now.toISOString() };
    // A replacement is based on the copy just read, so a change that
    // arrived in between is refused and never written over (ADR-0016).
    await this.#records.put(KIND, next, before);
    return describeCredential(next);
  }

  /**
   * Delete a saved key. The deletion syncs, so it goes from every device.
   *
   * @param id - The credential's ID, from its label.
   * @returns Whether there was one to delete.
   */
  async remove(id: string): Promise<boolean> {
    if ((await this.#records.get(KIND, id)) === undefined) {
      return false;
    }
    await this.#records.delete(KIND, id);
    return true;
  }
}
