/**
 * A person's own key for an AI provider, as a private record (PRD SEC-004,
 * §7 `AccountSettings`; ADR-0023).
 *
 * It is an ordinary private record with a type number of its own, so it is
 * encrypted on the device, synced only to the same account's authorised
 * devices, settled by the person when changed in two places, and gone from
 * every device once deleted, exactly like a journal entry.
 *
 * The saved key is also the choice of provider: there is no second record
 * saying which provider is in use. One key is saved at a time.
 *
 * The key itself is read in one place only (`src/ai/credentials.ts`).
 * Everything else that needs to speak of a credential uses
 * {@link describeCredential}, which never returns it.
 */
import { PROVIDERS, type RealProviderId } from "../../ai/config";

/** The longest key accepted. Real keys are far shorter. */
export const MAX_KEY_LENGTH = 512;

/**
 * A key shorter than this shows none of its characters: its last four
 * would be too large a share of it.
 */
export const SHOW_ENDING_FROM = 20;

const ENDING_LENGTH = 4;
// Printable ASCII with no spaces: what an API key is made of, and what an
// HTTP header can carry as it is. A saved key is checked against this
// when it is read back as well, so making it stricter would make keys
// already saved unreadable: only ever loosen it.
const KEY_FORM = /^[\x21-\x7e]+$/;

/** A saved key for one provider. */
export interface ProviderCredential {
  readonly id: string;
  readonly provider: RealProviderId;
  /** The key. Never shown, logged, or put in a URL or in storage as it is. */
  readonly key: string;
  /** When it was saved or last replaced, as an ISO 8601 instant. */
  readonly updatedAt: string;
}

/** Why a typed key cannot be saved. */
export type KeyProblem = "empty" | "not_a_key" | "too_long";

/** A credential as it may be shown: never the key. */
export interface CredentialLabel {
  readonly id: string;
  readonly provider: RealProviderId;
  /** The provider's name, for example "OpenAI". */
  readonly name: string;
  /**
   * The key's last four characters, or `undefined` for a key too short to
   * show any of.
   */
  readonly ending: string | undefined;
}

/**
 * Whether a value names a real provider.
 *
 * @param value - Anything.
 * @returns Whether it is one of the providers in `PROVIDERS`.
 */
export function isRealProviderId(value: unknown): value is RealProviderId {
  return typeof value === "string" && Object.hasOwn(PROVIDERS, value);
}

/**
 * Remove what surrounds a pasted key: spaces and line ends.
 *
 * @param typed - What was typed or pasted.
 * @returns The key.
 */
export function tidyKey(typed: string): string {
  return typed.trim();
}

/**
 * Say why a key cannot be saved. This checks its form only: whether a
 * provider accepts it is never asked here.
 *
 * @param key - The key, already tidied with {@link tidyKey}.
 * @returns The problem, or `undefined` when it can be saved.
 */
export function keyProblem(key: string): KeyProblem | undefined {
  if (key === "") {
    return "empty";
  }
  if (key.length > MAX_KEY_LENGTH) {
    return "too_long";
  }
  return KEY_FORM.test(key) ? undefined : "not_a_key";
}

/**
 * Whether a decrypted value is a saved credential.
 *
 * @param value - What was decrypted.
 * @returns Whether it has the record's shape and a key that could be saved.
 */
export function isProviderCredential(
  value: unknown,
): value is ProviderCredential {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const { id, provider, key, updatedAt } = value as Record<string, unknown>;
  return (
    typeof id === "string" &&
    isRealProviderId(provider) &&
    typeof key === "string" &&
    keyProblem(key) === undefined &&
    typeof updatedAt === "string"
  );
}

/**
 * Make a credential to save.
 *
 * @param provider - Whose key it is.
 * @param key - The key, tidied and checked.
 * @param now - The time of saving.
 * @returns The record, under a new ID.
 */
export function newCredential(
  provider: RealProviderId,
  key: string,
  now: Date,
): ProviderCredential {
  return {
    id: crypto.randomUUID(),
    provider,
    key,
    updatedAt: now.toISOString(),
  };
}

/**
 * What may be said about a saved credential: whose it is and how it ends.
 *
 * @param credential - The record.
 * @returns The label. It does not hold the key.
 */
export function describeCredential(
  credential: ProviderCredential,
): CredentialLabel {
  return {
    id: credential.id,
    provider: credential.provider,
    name: PROVIDERS[credential.provider].name,
    ending:
      credential.key.length >= SHOW_ENDING_FROM
        ? credential.key.slice(-ENDING_LENGTH)
        : undefined,
  };
}

/**
 * A credential in words, for a list or a choice between versions.
 *
 * @param label - The label.
 * @returns For example "OpenAI key ending in 1234".
 */
export function credentialWords(label: CredentialLabel): string {
  return label.ending === undefined
    ? `${label.name} key`
    : `${label.name} key ending in ${label.ending}`;
}
