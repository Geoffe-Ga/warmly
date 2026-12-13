# ADR-0019: Creekmasons is the only sign-in

- **Status:** Accepted; the consequence that no account is free of the
  plan is amended by [ADR-0021](0021-access-the-owner-grants.md): the
  Workshop's owner can grant an account access without payment.
- **Date:** 2026-12-12
- **PRD references:** §2.1 (accounts), §4.2 [SEC-006], §8 (API and
  operational boundaries)
- **Supersedes:** the two-issuer part of ADR-0018 (Warmly's own accounts
  beside Creekmasons) and the Supabase Auth part of ADR-0002 (the browser
  signs in with Supabase)
- **Decision register:** ends D-26 (invite-only Warmly accounts)
- **Related:** ADR-0003 (keys), ADR-0005 (device identity),
  [authentication](../security/authentication.md)

## Context

ADR-0018 added Creekmasons, the Workshop's shared Clerk account, as a
second way to sign in beside Warmly's own email-and-password accounts on
Supabase Auth. On 2026-12-12 Geoff decided to move Warmly to Railway.
Supabase would then be kept only for sign-in, a whole hosted service with
its own keys, settings, email delivery and smoke test, for a second kind
of account that no real person has: production has never launched, so
there is nothing to migrate.

PRD §8 asks for "narrowly scoped auth integration" and to "minimize
duplicated authentication surfaces". Two issuers are two surfaces: two key
sets, a router choosing between them, two ways to prove a recent sign-in,
two sets of screens.

## Options

### Option 1: Keep both issuers on Railway

Run Supabase Auth (or self-hosted GoTrue) beside the API on Railway, as
today. It keeps invite-only free accounts, at the cost of a second
service to host, configure and keep patched, its email delivery, and every
check in ADR-0018 that exists only because there are two issuers.

### Option 2: Creekmasons only (chosen)

The API trusts one issuer, the Creekmasons Clerk instance. The browser
signs in only through the account app. Warmly's own registration,
verification and password-reset screens go, and with them the Supabase
client, the local auth stack and the smoke test.

### Option 3: Warmly's own accounts only

Drop Creekmasons instead. It contradicts the reason ADR-0018 exists:
Warmly is one of the Workshop's paid apps, paid for through the shared
account.

## Comparison

| Dimension | 1: both | 2: Creekmasons only | 3: own only |
| --- | --- | --- | --- |
| Hosted auth services | Two | One (Clerk) | One (Supabase) |
| Verifiers in the API | Two and a router | One | One |
| Sign-in screens in Warmly | Six | Two: one action and the return page | Five |
| Paid through the Workshop | Yes | Yes | No |
| Free invite-only accounts | Yes | No | Yes |

## Decision

**The Creekmasons Clerk instance is the only issuer Warmly trusts, and the
account app is the only place to sign in.**

- The API verifies Clerk session tokens exactly as ADR-0018 describes:
  the same checks, the same key cache, and the same owner,
  `UUIDv5(379d40df-…, iss + "|" + sub)`. The namespace and the derivation
  do not change. The Supabase verifier, the two-issuer router
  (`warmly/auth/issuers.py`) and `WARMLY_AUTH_ISSUER` /
  `WARMLY_AUTH_AUDIENCE` are removed.
- In production the API refuses to start without `WARMLY_CLERK_ISSUER`
  and `WARMLY_CLERK_AUTHORIZED_PARTIES`. Outside production it starts with
  no configuration and refuses every token.
- The browser's auth client is the Creekmasons account itself. A build
  with no Clerk instance configured has nobody to sign in and says so.
  The sign-in screen has one action, **Continue with your Creekmasons
  account**, and says that Warmly uses that account and that the journal
  stays encrypted on the device.
- The database, its migrations in `supabase/migrations` and the runner
  are unchanged. The baseline still takes every privilege from Supabase's
  browser roles; that stays, because an applied migration is never
  edited.

## Consequences

- **Every account needs the Workshop plan's `warmly` feature.** There is
  no account the plan gate does not apply to. Geoff grants his own in the
  Clerk dashboard.
- **The invite-only free accounts of D-26 go away.** There is no free
  Warmly account outside the plan.
- **A Clerk outage stops new sign-ins and sync**, because nothing else can
  sign anyone in. Journals already on a device stay readable offline: the
  keys never depended on the server, and unlocking is local.
- **Revoking a device needs a first factor verified in the last five
  minutes** (ADR-0005), read from Clerk's `fva` claim. Warmly refreshes it
  with Clerk's password reverification. **A Creekmasons account that signs
  in only with an email code has no password, so it cannot revoke a device
  from inside Warmly yet.** It can still list its devices and see what can
  reach the account. Closing the gap needs a reverification step that
  works without a password; it is not built here.
- **The same person has one Warmly account**, not two, so ADR-0018's
  warning about two unrelated accounts no longer applies.
- **Fewer surfaces to keep strict:** one verifier, one key set, one rule
  for a recent sign-in, and no Warmly password handling at all. Password
  rules, email verification and resets are the account app's.
- ADR-0018's "before real users" checks against the live Clerk instance
  still stand; they now gate every account.
