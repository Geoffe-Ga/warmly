# ADR-0018: Creekmasons sign-in beside Warmly's own, and the Workshop plan

- **Status:** Accepted; the two-issuer part (Warmly's own accounts beside
  Creekmasons, and the router between them) is superseded by
  [ADR-0019](0019-creekmasons-only-sign-in.md). The Clerk checks, the owner
  ID and the Workshop plan still stand.
- **Date:** 2026-12-09
- **PRD references:** §2.1 (accounts), §4.2 [SEC-006], §8 (API and
  operational boundaries); §0 invariants 1 and 3
- **Decision register:** D-26 (production sign-up is invite-only)
- **Related:** ADR-0003 (keys), ADR-0004 (unlock), ADR-0005 (device
  identity), [authentication](../security/authentication.md)

## Context

Warmly is to be one of the paid apps in the Workshop at
geoffe-gallinger.com. The Workshop has one account for all its apps,
**Creekmasons**, run on a Clerk instance, and one paid subscription,
handled by Clerk Billing on Stripe. A person should be able to sign in to
Warmly with that account, and pay for Warmly the same way they pay for the
other apps.

Warmly already has its own sign-in: Supabase Auth, email and password,
verified address (PRD §2.1). In production it is invite-only (D-26). It
stays, as a second way in.

Three things constrain the design.

1. **Identity is all an auth provider gives Warmly.** No key, no journal
   text and nothing that can decrypt reaches the server, whichever
   provider signs a person in (invariant 1, ADR-0003). Signing in proves
   who the person is; their journal is still locked until the device
   unlocks it.
2. **The owner comes only from a verified token** (invariant 3,
   `CurrentOwner`). Owner IDs are UUID columns. A Clerk user ID
   (`user_2ab…`) is not a UUID.
3. **PRD §8 asks for one narrowly scoped auth integration and few
   authentication surfaces.** A second provider is a second surface, so
   its checks must be as strict as the first's, and it must be possible to
   switch off.

Clerk's facts below come from its session-token reference, its guide to
verifying a token by hand, its JWT-template shortcodes and its Billing
guide, read on 2026-12-08 and 2026-12-09. Nothing has been checked against
a live Clerk instance yet; that is a tracked follow-up.

## Options

### Option 1: Trust the Clerk instance's session tokens directly (chosen)

The browser gets a short-lived Clerk session token and sends it as the
bearer token. The API verifies it against the instance's published keys,
beside the Supabase keys, and reads the plan from the token's `fea`
claim. No server of Warmly's calls Clerk.

### Option 2: Exchange a Clerk token for a Supabase session

A small service verifies the Clerk token and mints a Supabase session
(third-party auth or a custom token). The API keeps one issuer.

It needs a service holding a signing secret (the very thing the API
avoids holding, see `keys.py`), adds a hop to every sign-in, and the plan
would still have to reach the API somehow. More moving parts for no
security gain.

### Option 3: Ask Clerk's Backend API about each request's plan

The API calls Clerk's Backend API with a secret key to check the
subscription. A secret on the API, a network call per request or a cache
to keep correct, and an outage of Clerk becomes an outage of sync. The
token already carries the answer, signed.

## Comparison

| Dimension | 1: verify Clerk tokens | 2: exchange for Supabase | 3: ask Clerk per request |
| --- | --- | --- | --- |
| Secrets the API holds | None (public keys only) | A token-signing secret | Clerk secret key |
| Extra service | None | One | None |
| Plan check | In the signed token | Still needed | Network call or cache |
| Clerk outage | New sign-ins stop; keys cached as today | Same, plus the service | Sync stops |
| Code | One verifier, one router | Service, deploy, verifier | Client, cache |

## Decision

**The API trusts a second, configured issuer: the Creekmasons Clerk
instance. Its session tokens are verified as strictly as Supabase's,
the owner is a name-based UUID of issuer and user, and an account without
the Warmly feature in its plan cannot sync.**

### Domains

- One Clerk **Production** instance on the domain `geoffe-gallinger.com`.
  Its Frontend API, and so its tokens' `iss`, is
  `https://clerk.geoffe-gallinger.com`.
- The shared account app (creekmasons-auth) is at
  `https://auth.geoffe-gallinger.com`. It owns sign-in, sign-up, the
  account page and the pricing page.
- Warmly is at `https://warmly.geoffe-gallinger.com`, its own origin, on
  purpose: no other Workshop page shares its IndexedDB or
  `localStorage`. (Clerk's session cookie is shared across the domain's
  subdomains; that is what makes one sign-in work for every app.)

### What the API checks (`warmly/auth/clerk.py`)

Configured by `WARMLY_CLERK_ISSUER`, `WARMLY_CLERK_AUTHORIZED_PARTIES` and
`WARMLY_CLERK_REQUIRED_FEATURE` (default `warmly`). **Unset means off:**
every Clerk token is refused. An issuer without an allowlist of parties
stops the API at startup. In production the issuer and every party must
be https, and the issuer must not be on the same machine.

No claim is read before a signature is checked. The verifier is chosen
from the token's header alone (`warmly/auth/issuers.py`): its key ID is
looked up in each trusted issuer's key set, under that set's own caching
and refresh limits, and the token goes to the one issuer that publishes
it. A key ID both issuers publish, or neither, is refused. If one issuer's
keys cannot be fetched, a token whose key the other publishes still goes
to the other; a token whose key no reachable issuer publishes is a `503
auth.unavailable`, because the API cannot tell whose it is. That issuer's
verifier then checks the signature with that key and the exact `iss`, so a
token signed by one issuer but naming the other is refused. The Clerk
verifier refuses the token unless all of these hold:

| Check | Source |
| --- | --- |
| Asymmetric algorithm (`RS256`, `ES256`), a `kid` the instance publishes, a valid signature | Clerk: verify with the instance's public key; same rule as Supabase |
| Keys from `<issuer>/.well-known/jwks.json`, cached and rotated exactly as Supabase's | Clerk recommends this URL over a copied key |
| `iss` equals the configured origin exactly | Clerk: `iss` is the Frontend API URL |
| `exp`, `iat` and `nbf` present and within the same 30-second leeway | Clerk: check `exp` and `nbf` |
| No `aud` | Clerk session tokens have none |
| `v` is the integer `2` | Clerk: session token version |
| `sts` is absent or `active`; `pending` and anything unknown is refused | Clerk: refuse `pending` |
| `azp` is a string in the allowlist, compared exactly; absent is refused | Clerk: `azp` must match a permitted origin; Clerk may omit it when the request had no `Origin`, which Warmly's cross-origin calls always send |
| No `act` claim | Clerk: present only while someone is impersonating the user |
| `sub` matches `user_` and letters and digits | Clerk: the user's ID |
| `email_verified` is exactly `true` | A custom claim (below) |

### The owner

`owner = UUIDv5(379d40df-3257-43cc-a894-9f7395b1f05e, iss + "|" + sub)`.

The namespace never changes: changing it would give every Creekmasons
account a new, empty Warmly account. Including `iss` means a second Clerk
instance can never collide with the first. The owner is still taken only
from the verified token. The browser derives the same value with
WebCrypto from the same fixture (`tests/fixtures/owner-id/clerk-v1.json`),
because it names its local databases after the owner.

**The same person signing in with Warmly's own account and with
Creekmasons has two separate, unrelated Warmly accounts**, with separate
keys, recovery keys and journals. Nothing links them, and nothing should
merge them silently. Moving a journal from one to the other is not
offered.

### A recent sign-in, for revoking a device

Revoking a device needs the first factor in the last five minutes
(ADR-0005). The rule is written once, in `warmly/api/devices.py`, on
`Owner.first_factor_at`. Each verifier fills that field:

- Supabase: the latest timed `password` entry in `amr`.
- Clerk: `iat - fva[0] * 60`, where `fva[0]` is the minutes since the first
  factor was verified, counted when the token was issued; `-1` or any
  other shape means unknown, which is never recent. `fva` counts whole
  minutes, so for a fresh token this accepts `fva[0]` of at most 5.

To refresh it without leaving Warmly, the browser uses Clerk's
reverification (`session.startVerification({ level: "first_factor" })`,
then a password attempt). A Creekmasons account with no password (code or
social sign-in only) cannot do that in Warmly yet; it can revoke from a
device after signing in again. Tracked below.

### Email verification

For Warmly's own accounts nothing changes. For Creekmasons, **the control
is the Clerk instance requiring a verified email address at sign-up**,
which, like "Confirm email" for Supabase, means an unverified account
never gets a session. As defence in depth, the instance adds a custom
session-token claim `"email_verified": "{{user.email_verified}}"` (a
documented shortcode, computed by Clerk, not editable by the user), and
the API refuses a Clerk token where it is not exactly `true` with
`auth.email_not_verified`. An instance without the claim is refused
entirely: that fails closed.

### The Workshop plan (`warmly/api/plan.py`)

Clerk Billing lists the account's enabled features in the token's `fea`
claim, comma-separated and scope-prefixed (`u:` for the user, `o:` for an
organization). A route that needs the plan refuses a Creekmasons account
whose `fea` lacks `u:<WARMLY_CLERK_REQUIRED_FEATURE>` with **`403
billing.plan_required`**. An organization's feature does not count:
Warmly accounts belong to one person.

- **403, not 402.** RFC 9110 reserves 402 for future use and gives it no
  meaning clients may rely on. 403 says what is true: the caller is known
  and may not do this. It is not 401, so the client keeps its session.
- **What needs no plan:** listing devices (`GET /v1/devices`), so the
  person can see what can reach their account, and revoking one (`POST
  /v1/devices/{id}/revoke`), because securing an account is never behind
  a payment. Health and readiness stay public. Everything else that needs
  a signed-in caller, including reading and writing the recovery
  envelope, pairing and sync, needs the plan. A test runs every route in
  the contract, so a new route is gated unless it is listed.
- **Warmly's own accounts are never gated.** They are invite-only (D-26).
- What is already on a device stays readable offline whatever the plan:
  the journal is local and the keys never depended on the server.

The feature is attached to the Workshop plan(s) in the Clerk dashboard.
Plan names and prices live there and on the account app's pricing page,
never in Warmly.

### The browser

- The sign-in screen offers **Continue with your Creekmasons account**. It
  sends the person to `<account app>/sign-in?redirect_url=<Warmly
  origin>/sign-in/creekmasons`. Back in Warmly, that route finishes the
  sign-in.
- Warmly needs a session token for each API call. It gets it from Clerk's
  official browser SDK, `@clerk/clerk-js`, through its `no-rhc` build,
  which never loads code from another origin. It is loaded **on demand**,
  only for a person who chose this option, and is kept out of the service
  worker's precache, so the 150 KB first-visit budget is unchanged. It is
  about 333 KB compressed (version 6.50.1). The person needs a connection
  to sign in anyway; once unlocked, Warmly works offline as before.
- The Clerk Frontend API origin (`VITE_CLERK_FRONTEND_API`) is the one
  extra `connect-src` origin, validated like the Supabase origin. No
  third-party script origin, no inline script and no `eval` is added.
  Clerk's telemetry is switched off.
- When the API answers `billing.plan_required`, sync stops (it is never
  retried on its own) and the app says so calmly, with a link to
  `<account app>/pricing`. The words are fixed; no plan name or price is
  in Warmly.
- Signing out of Warmly also ends the Creekmasons session on this
  browser, so a shared computer does not stay signed in to the Workshop.
- Outside production the in-memory doubles stand in for Clerk, as they
  do for Supabase.

## Consequences

- **More trusted code in the page that holds the keys.** For a person who
  signs in with Creekmasons, Clerk's SDK runs in the same origin as the
  unlocked journal. It is the vendor's own package, pinned, audited by
  `npm audit`, and loaded from Warmly's own origin; the CSP still allows
  scripts only from there. A stricter option, kept for later, is a page on
  the account app's origin, framed by Warmly, that hands Warmly only the
  token; it needs work in creekmasons-auth.
- **A second sign-in surface to keep strict.** Both issuers go through the
  same signature check (`verified_claims`), the same key cache and the
  same recent-sign-in rule.
- **The plan is as fresh as the token**, at most a minute old. A plan that
  lapses takes effect at the next token.
- **Two accounts for one person** is possible and is said plainly in the
  sign-in screen's help and in the authentication notes.
- Switching Creekmasons off (unsetting the variables) refuses those
  accounts at once. Their data stays in the database, owned by their
  derived IDs, and comes back when it is switched on again.

## Before real users: what must be checked against the live instance

| What | Why |
| --- | --- |
| Smoke-test the API's checks and the browser flow against Geoff's Clerk Production instance | Every claim name and value here was taken from Clerk's documentation, not from a live token |
| `sts` for a finished sign-in is absent or `active` | Clerk documents only `pending` |
| `{{user.email_verified}}` yields a boolean | The shortcode is documented; its JSON type is not |
| Redirects back to `warmly.geoffe-gallinger.com` are allowed | Clerk validates `redirect_url` |
| Reverification for code-only accounts | Revoking a device from Warmly needs a password factor today |
