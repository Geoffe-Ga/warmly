# ADR-0021: Access the Workshop's owner grants without payment

- **Status:** Proposed. It waits on Geoff's acceptance; nothing here is
  merged before that.
- **Date:** 2026-12-13
- **PRD references:** §2.1 (accounts), §4.2 [SEC-006], §8 (API and
  operational boundaries); §0 invariant 3
- **Amends, once accepted:** the consequence of
  [ADR-0019](0019-creekmasons-only-sign-in.md) that no account is free of
  the plan
- **Related:** [ADR-0018](0018-creekmasons-sign-in-and-workshop-plan.md)
  (the Workshop plan), [authentication](../security/authentication.md)

## Context

Every Warmly account is a Creekmasons account, and every account needs the
`warmly` feature of a paid Workshop plan: `u:warmly` in the session token's
`fea` claim (ADR-0018, ADR-0019). Clerk Billing puts it there.

On 2026-12-13 Geoff asked for two things. He wants an account of his own
that uses every Workshop app without paying himself. And he wants to let
beta testers use the apps without paying.

Three facts about today, read from the Clerk Production instance on
2026-12-13:

- Billing is off there. It has no plan and no feature.
- Billing in production takes payments only through the owner's own Stripe
  account, which is not connected. Connecting it is Geoff's decision and
  has not been made.
- So no token carries `fea`, and no account can sync: not a tester's, and
  not Geoff's.

Two rules from earlier decisions limit the answer. The API learns who is
calling, and what they may do, only from the verified token; it holds no
secret and asks Clerk nothing per request (ADR-0018, which rejected that as
its option 3). And PRD §8 asks for few authentication surfaces.

What follows about Clerk comes from its documentation source
(`github.com/clerk/clerk-docs`, commit `1dac195` of 2026-12-11), read on
2026-12-13. None of it has been checked against a live token yet.

- **Public metadata** on a user can be read by the browser and the
  backend, and set only on the backend: through the Backend API, which
  needs the instance's secret key, or in the Dashboard. **Unsafe
  metadata** is the only metadata a browser can write, and the only one
  that can be set during sign-up.
- An instance can add **custom claims** to its session tokens, built from
  shortcodes such as `{{user.public_metadata.some_key}}`. Clerk's own
  claims (`fea`, `azp`, `sub` and the rest) cannot be overridden by a
  custom claim.
- Custom claims must stay under about **1.2 KB**, or the browser drops the
  session cookie and sign-in breaks.
- A session token is refreshed every 60 seconds.
- Billing has its own way to give paid features free: a **complimentary
  price** of $0, which the owner moves one subscriber onto by hand in the
  Dashboard or through the Backend API. Taking it away takes effect at the
  end of the billing period. Clerk says of Billing that it "regularly
  introduces new features and UI changes".

## Options

### Option 1: A grant in the account's public metadata, carried by a custom claim (chosen)

The owner writes a short list of apps on the Clerk user. The instance
copies it into every session token of that user. The API accepts it beside
`fea`.

It works with Billing off. It is one more check on a token the API already
verifies, with no new secret, service or network call. Each Workshop app
has to make the same check.

### Option 2: Clerk Billing's complimentary price

Turn Billing on, make the Workshop plan, and move each free account onto a
$0 price in the Dashboard. The token then lists `u:warmly` like a paying
account's, and no app changes at all.

It cannot start until Stripe is connected, so it does not let anyone in
today. Each free account is a subscription to manage by hand in Billing's
pages, and ending one takes until the period ends.

### Option 3: A list of accounts in the API's configuration

A variable such as `WARMLY_FREE_ACCOUNTS` naming Clerk user IDs. It needs
nothing from Clerk. But every change is a redeploy, each Workshop app
keeps its own list, and the list is a second place, outside the account
system, that says who may come in.

### Option 4: Ask Clerk about each request

Already rejected in ADR-0018: a secret key on the API, a call or a cache
per request, and Clerk's outages becoming sync's.

## Comparison

| Dimension | 1: grant in metadata | 2: complimentary price | 3: list in configuration |
| --- | --- | --- | --- |
| Works while Billing is off | Yes | No | Yes |
| Change in each app | One more check on the same token | None | Its own list and variable |
| Who can grant | The Clerk Dashboard, or a tool holding the instance's secret key | The Clerk Dashboard (Billing), or the Backend API | Whoever sets the API's variables |
| Takes effect | The next token: within about a minute | At once | At the next deploy |
| Ends | The next token | The end of the billing period | At the next deploy |
| One grant for every Workshop app | Yes | Yes, through the plan's features | No |
| Secrets the API holds | None | None | None |
| Rests on | The instance's claim template | Billing and a connected Stripe account | Nothing outside the API |

## Decision

**An account may use Warmly if its verified token lists `u:warmly` in
`fea`, or names `warmly` or `*` in `workshop.grants`.**

### Where a grant lives

In the Clerk user's public metadata:

```json
{ "workshop": { "grants": ["warmly"] } }
```

`grants` is a list of app names. An app's name is its feature slug, the
value of `WARMLY_CLERK_REQUIRED_FEATURE` (default `warmly`), without the
`u:` prefix. The one other value is `"*"`: every Workshop app, including
ones added later. It is meant for the owner's own account.

### How it reaches the API

The instance's session token gets one more custom claim, beside
`email_verified`:

```json
{
  "email_verified": "{{user.email_verified}}",
  "workshop": "{{user.public_metadata.workshop}}"
}
```

### What the API checks (`warmly/auth/clerk.py`)

- `workshop` must be an object, its `grants` a list, and every item of the
  list a string. Anything else grants nothing, including a list that
  holds one thing that is not a string. A missing claim grants nothing.
- Names are compared exactly: no case folding, no trimming, no patterns.
  `*` is the only wildcard, and only as a whole item.
- `*` can never be an app's own name: `WARMLY_CLERK_REQUIRED_FEATURE`
  refuses a value that is or holds `*`.
- A grant only adds. An account whose plan includes Warmly keeps it
  whatever `workshop` holds.
- Every other check is unchanged and comes first: the signature, the
  issuer, the authorized party, no impersonation, a verified email
  address. A grant passes none of them.
- The plan gate is unchanged: the same routes, the same exempt routes,
  the same `403 billing.plan_required` for an account with neither.

### What is not built

- **No admin in Warmly.** A grant opens what a paid plan opens and nothing
  else. The owner's account is an ordinary Warmly account: it cannot see
  another account's records, and no one's keys leave their devices
  (invariant 3, ADR-0003).
- **Nothing in Warmly's browser code reads the grant.** The app learns
  what it may do from the API's answers, as before.
- No expiry date on a grant, and no grant for part of Warmly.

## Consequences

- **Geoff and testers can use Warmly before Billing exists.** Granting and
  taking back each reach the API at the account's next token, within
  about a minute. When a grant is removed, sync stops and what is on the
  person's devices stays readable, exactly as when a plan lapses.
- **A grant is as trustworthy as two things on the Clerk instance.** One
  is who can write public metadata: the Dashboard's members, and anything
  that holds the instance's secret key (the account app). The other is
  the claim template: one that built `workshop` from *unsafe* metadata
  would let anyone grant themselves access. Both were already trusted:
  whoever controls the instance can give any account a plan. The API
  still holds no secret.
- **A second way to be allowed in**, so one more thing to keep strict and
  to test, here and in every Workshop app that honours grants. The
  account app's repository says how an app does it
  (`docs/onboarding-an-app.md` there; its ADR 0002 is this decision seen
  from that side).
- **Clerk Billing does not know about grants.** Its reports show paying
  subscribers only. Who holds a grant is a question for the instance's
  user list.
- **The token grows** by the claim. A list of a few short names is far
  below the 1.2 KB limit. Nothing else belongs under `workshop` in public
  metadata unless it must be in every token.
- **Option 2 opens when Billing does.** Then the two can run side by side,
  or grants can be retired in favour of complimentary prices. That is a
  later decision; it should be looked at again when production Billing is
  connected.

## Before real users: what must be checked against the live instance

Added to the checks ADR-0018 already lists.

| What | Why |
| --- | --- |
| The `workshop` claim of an account with a grant is an object holding the list | The shortcode and its dot notation are documented; this value's JSON form has not been seen |
| The `workshop` claim of an account with no such metadata is absent, null or empty | Any of these grants nothing, but it should be known which |
| A signed-in browser cannot change its own public metadata | Clerk documents it as backend-only; the whole decision rests on it |
| The session cookie is still set for an account with a grant | Custom claims have a size limit |
