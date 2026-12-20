# ADR-0023: The person's provider key is one private record

- **Status:** Accepted
- **Date:** 2026-12-13; confirmed by the owner on 2026-12-20
- **PRD references:** §0 invariants 1, 3 and 5, §4.2 [SEC-004, SEC-009],
  §7 (`AccountSettings`), AC-05, AC-22
- **Decision register:** D-17
- **Issue:** #42
- **Related:** [ADR-0007](0007-ai-provider-browser-access.md) (calling a
  provider from the browser, accepted 2026-12-15),
  [ADR-0006](0006-sync-protocol.md), [ADR-0014](0014-local-encrypted-store.md)

## Context

To use an AI provider a person gives Warmly their own API key (ADR-0007).
The key has to be on each of their devices, must never reach a Warmly
server in a readable form, and must be replaceable and deletable
everywhere. The PRD sketches an `AccountSettings` record holding a
"provider choice" and "encrypted credential refs", and says no more.

Three things needed deciding: what the key is stored as, how the choice of
provider is stored, and what "the key is never exposed" can honestly mean
in a browser.

## Decision

### The key is an ordinary private record

A saved key is a record of kind `provider-credential`, envelope type 7,
holding the provider, the key and when it was saved
(`src/domain/settings/credential.ts`). It goes through `RecordStore` like
a journal entry, so everything already decided for private records holds
for it without new code or a new server route:

- encrypted on the device under the account's root key, bound to its
  owner, ID and type (ADR-0003);
- synced as ciphertext to the same account's authorised devices only
  (ADR-0006); the server never learns even which provider it is for;
- changed in two places, both versions are kept until the person chooses
  (invariant 5), on the "Changed in two places" screen;
- deleted, it is a tombstone, gone from every device and never back
  under its ID.

### The saved key is the choice of provider

There is no second record that says which provider is in use. One key is
saved at a time, and its provider is the provider. Saving a key for
another provider replaces the saved one, in the same record.

A separate "chosen provider" setting would be a second record that can
disagree with the first: a choice pointing at a key that was deleted on
another device, or two devices choosing differently. Each of those would
need a rule for which wins, and the app has no such rules by design.

Two devices that each save a first key while apart leave two records.
Nothing picks between them. Settings shows both, says so, and offers no
way to save another until the person has deleted down to one
(`ProviderCredentials.save` refuses with `SeveralKeysError`). When the
gateway comes to use a key (issue #44), more than one is the same as
none.

### What "never exposed" means here

- The key is read in one module, `src/ai/credentials.ts`. Everything else
  gets a label from `describeCredential`: the provider and the key's last
  four characters, and those only for a key of 20 characters or more.
- The typed key lives in the input and nowhere else on the page. The form
  uses `SecretField`, which has no `value` prop and reports no edits. The
  key is read once when the form is sent, and the input is emptied at
  once, saved or not.
- It is never put in a URL, `localStorage`, `sessionStorage`, an error
  message, the console or the tab channel. Tests look for a canary in
  each, in what IndexedDB holds and in what is sent to sync.
- Saving a key calls no provider and no network. Whether a key works is
  found out only when the person asks for something (issue #44).

What this does **not** mean: while Warmly is unlocked, the decrypted key
is in the page's memory, with the journal and the root key that could
decrypt it anyway. ADR-0007 lists that as a risk the owner must accept.
Wrapping the key a second time under the same root key would add no
protection, so it is not done.

### Offered in production once ADR-0007 was accepted

While ADR-0007 was not accepted no build could call a real provider, so
a production build offered no form: a saved key would have done nothing.
`providerKeysOffered()` (`src/ai/config.ts`) follows
`REAL_PROVIDERS_ACCEPTED`, and a test holds that constant to ADR-0007's
status line. The owner accepted ADR-0007 on 2026-12-15, so a production
build now offers the form and calls the provider the saved key belongs
to. Other builds offer the form too, saying plainly that they use the
test provider whatever key is saved.

## Alternatives considered

- **An `AccountSettings` record with the choice, and a credential record
  per provider.** More faithful to the PRD's sketch. Rejected for the
  disagreements described above; one key at a time covers what the PRD
  asks for (one active provider) with one record.
- **A fixed ID per provider**, so two devices cannot make two records.
  Rejected: a deleted record never comes back under its ID, so a person
  who deleted their key could never save one for that provider again.
- **Keeping the key out of sync, on one device only.** Rejected: AC-22
  asks for it on the person's own devices, and typing a long key into a
  phone is where mistakes and pasted-into-the-wrong-app leaks happen.
- **A second layer of encryption for the key**, opened only at the moment
  of a call. Rejected as described: same root key, same memory.

## Consequences

- No server change, no migration and no new sync rule.
- The record store keeps decrypted records in memory while unlocked, and
  the key is one of them. Locking drops it with the rest.
- Replacing a key the other device also replaced puts a provider key on
  the "Changed in two places" screen, which shows both by label and never
  shows either key.
- Type number 7 is taken. 8 is the next free one.
- There is no "Test connection" button, by the owner's decision on
  2026-12-20. A real test would be a request charged to the person's
  account, and the first request they send already names what is wrong
  with a key. `validateConfig` makes no network call.
