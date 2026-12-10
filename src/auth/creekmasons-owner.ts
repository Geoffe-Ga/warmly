/**
 * The owner ID of a Creekmasons account (ADR-0018).
 *
 * A Clerk user ID (`user_…`) is not a UUID, so the API names the account by
 * a version 5 UUID of the issuer and the user. The browser derives the same
 * value, because it names its local databases after the owner. Both sides
 * are pinned by `tests/fixtures/owner-id/clerk-v1.json`.
 */

/** Never changes: a new namespace would give every account a new, empty one. */
export const CREEKMASONS_OWNER_NAMESPACE =
  "379d40df-3257-43cc-a894-9f7395b1f05e";

function uuidBytes(uuid: string): Uint8Array<ArrayBuffer> {
  const hex = uuid.replaceAll("-", "");
  const bytes = new Uint8Array(16);
  for (let index = 0; index < 16; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function formatUuid(bytes: Uint8Array): string {
  const hex = [...bytes]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join("-");
}

/**
 * Derive the owner ID: UUIDv5(namespace, `issuer + "|" + subject`).
 *
 * @param issuer - The token's `iss`, the Clerk Frontend API origin.
 * @param subject - The token's `sub`, the Clerk user ID.
 * @returns The owner ID, in lower case.
 */
export async function creekmasonsOwnerId(
  issuer: string,
  subject: string,
): Promise<string> {
  const name = new TextEncoder().encode(`${issuer}|${subject}`);
  const input = new Uint8Array(16 + name.length);
  input.set(uuidBytes(CREEKMASONS_OWNER_NAMESPACE));
  input.set(name, 16);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", input));
  const bytes = digest.slice(0, 16);
  // Version 5 in the high nibble of byte 6; the RFC 4122 variant in byte 8.
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  return formatUuid(bytes);
}
