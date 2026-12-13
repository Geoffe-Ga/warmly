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

/** The saved provider key, as screens may see and change it. */
export class ProviderCredentials {
  readonly #records: RecordStore;

  /**
   * @param records - The private records.
   */
  constructor(records: RecordStore) {
    this.#records = records;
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
