# Authentication

- **Source:** PRD §2.1 (accounts), §8, §4.2 [SEC-006]; issue #18;
  [ADR-0018](../adr/0018-creekmasons-sign-in-and-workshop-plan.md)
  (Creekmasons accounts).
- **Scope:** who a request is from. What a user may decrypt is a separate
  question, answered by keys the server never sees (ADR-0003).

## The short version

1. The browser talks to Supabase Auth directly, using the auth-only client
   package. It registers, verifies the email address, signs in and resets
   passwords there. Warmly's API never receives a password.
2. Supabase Auth gives the browser a short-lived **access token** (a JWT) signed
   with the project's private key.
3. The browser sends that token to the Warmly API as
   `Authorization: Bearer <token>`.
4. The API checks the signature against the project's **public** keys and
   takes the owner from the token's `sub` claim. Nothing else in a request can
   name the owner.

A password proves identity only. It never derives or unlocks a key (PRD
DEV-006), and resetting it does not unlock a journal.

A second way in, a **Creekmasons account**, works the same way with a
different issuer: the Workshop's Clerk instance signs a short-lived session
token, and the API checks it against that instance's public keys. It is
switched off unless configured. See
[Creekmasons accounts](#creekmasons-accounts-clerk) below.

## What the API checks on every request

Every `/v1` route except `/v1/health` and `/v1/ready` requires a token.
`warmly/auth/verifier.py` refuses a token unless all of these hold:

| Check | Why |
| --- | --- |
| Algorithm is `ES256` or `RS256` | Only asymmetric signatures. `HS256` and `none` are never accepted, which rules out key-confusion attacks. |
| The `kid` names a key the provider publishes | The API never guesses which key to try. |
| The signature verifies | The token was issued by the provider and not altered. |
| `iss` equals `WARMLY_AUTH_ISSUER` exactly | A token from another project is worthless. |
| `aud` includes `WARMLY_AUTH_AUDIENCE` | Default `authenticated`. |
| `exp` and `iat` are present; not expired (30 s leeway) | Bounded lifetime. |
| `role` is `authenticated` and `is_anonymous` is not true | Service and anonymous tokens cannot act as a user. |
| `sub` is a UUID | It becomes the owner ID. |
| `user_metadata.email_verified` is `true` | See below. |

A refused request gets `401` with a problem body whose `code` is
`auth.missing_token`, `auth.invalid_token` or `auth.email_not_verified`. The
reason a token failed is not reported in any more detail, and neither the
token nor the reason is logged.

If the signing keys cannot be fetched and the needed key is not cached, the
answer is `503 auth.unavailable`, not `401`: the fault is the server's, and
the client should keep its session and try again.

### The device signature

A valid token says who is calling. Every route behind the token, apart from
the few a device must call before it is registered, also requires a signature
from one of the account's registered devices over the method, path, body
hash, a timestamp and a nonce. A stolen token alone is therefore not enough.
The message format, the checks, the exempt routes and how a device registers
are in [ADR-0005](../adr/0005-device-identity-and-pairing.md). A refusal is
`401` with `device.missing_signature`, `device.stale_request`,
`device.not_authorized` or `device.revoked`.

Revoking a device also needs the first factor (the password) to have been
verified in the last five minutes. The API reads that from the token's `amr`
claim (Supabase) or `fva` claim (Clerk) and answers
`403 auth.reauthentication_required` otherwise. The five-minute rule is
written once, in `warmly/api/devices.py`.

### Signing keys

Keys come from `<issuer>/.well-known/jwks.json`. They are cached for ten
minutes. A token naming an unknown key triggers one fresh fetch, so key
rotation works without a wait, but fetches are never less than 30 seconds
apart, so a flood of made-up key IDs cannot make the API hammer the provider.
With Creekmasons switched on, a key ID is looked up in both issuers' sets,
each under its own 30-second floor.
During a provider outage, keys already cached keep working for up to an
hour, then are dropped, so a key the provider withdrew cannot stay trusted
for the whole of a long outage. For up to 30 seconds after a successful fetch,
a token signed with a key published since then is refused; a client that
retries succeeds. A fresh cached
key is returned without waiting, even while another request is blocked on a
slow fetch.

### Email verification: where the guarantee really comes from

The requirement is that only a verified address can use the API. Two controls
enforce it, and the first is the one that matters:

1. **The project setting "Confirm email" must be on.** With it on, Supabase
   Auth does not issue a session to an unconfirmed account, so no token exists
   to present.
2. The API also requires `user_metadata.email_verified` to be `true`. This is
   defence in depth: it catches a project where the setting was turned off.
   It is not sufficient alone, because a signed-in user can edit their own
   `user_metadata`.

Whoever operates the Supabase project must keep "Confirm email" on. It is the
first item in [the release checklist](../release-checklist.md).

## Creekmasons accounts (Clerk)

Decided in [ADR-0018](../adr/0018-creekmasons-sign-in-and-workshop-plan.md).
The Workshop at geoffe-gallinger.com has one account for all its apps, run
on a Clerk instance. Clerk is identity only: nothing about keys or
encryption changes.

**Choosing the verifier.** No claim is read before a signature is checked.
`warmly/auth/issuers.py` reads only the token's header: the algorithm must
be `RS256` or `ES256` and the key ID a string, or the token is refused
before any key is looked up. The key ID is then looked up in each trusted
issuer's key set, under the cache rules below, and the token goes to the
one issuer that publishes it. A key ID that both issuers publish, or
neither, is refused (`401 auth.invalid_token`). When one issuer's keys
cannot be fetched, a token whose key the other issuer publishes still goes
to the other, so one provider's outage does not lock out the other's
accounts; a token whose key no reachable issuer publishes is a `503
auth.unavailable`, since the API cannot tell whose it is. The chosen
verifier checks the signature with that key and the exact `iss`, so a
token signed by one issuer but naming the other is refused. Both verifiers
share the same signature checks (`verified_claims` in
`warmly/auth/verifier.py`) and the same key cache rules (keys from
`<issuer>/.well-known/jwks.json`).

**What `warmly/auth/clerk.py` checks**, on top of the signature:

| Check | Why |
| --- | --- |
| `iss` equals `WARMLY_CLERK_ISSUER` exactly | The instance's Frontend API, e.g. `https://clerk.geoffe-gallinger.com`. |
| `exp`, `iat`, `nbf` present and valid (30 s leeway); no `aud` | Clerk session tokens are short-lived and carry no audience. |
| `v` is `2` | The session token format this code was written for. |
| `sts` is absent or `active` | A `pending` session has not finished signing in. |
| `azp` is in `WARMLY_CLERK_AUTHORIZED_PARTIES`, exactly | A token minted for another Workshop app is worthless here. |
| No `act` claim | Impersonation tokens never reach a journal's sync. |
| `sub` is a Clerk user ID (`user_…`) | It is turned into the owner ID. |
| `email_verified` is `true` | A custom claim; see below. |

**The owner ID** is `UUIDv5(379d40df-3257-43cc-a894-9f7395b1f05e, iss + "|" +
sub)` (`clerk_owner_id`). It never changes; the fixture
`tests/fixtures/owner-id/clerk-v1.json` pins it for the API and the browser.
**The same person signing in with a Warmly account and with a Creekmasons
account has two separate Warmly accounts.** Nothing links or merges them.

**Email verification.** As with Supabase, the control is the instance
setting: the Clerk instance must require a verified email address at
sign-up. As defence in depth the instance adds a custom session-token claim
`"email_verified": "{{user.email_verified}}"`, and the API refuses a Clerk
token where it is not exactly `true` (`401 auth.email_not_verified`). An
instance without the claim is refused entirely.

**A recent sign-in.** `fva[0]` is the minutes since the first factor was
verified, when the token was issued. The API turns it into a time
(`iat - fva[0] * 60`) and applies the same five-minute rule. `fva` counts
whole minutes, so a fresh token passes with `fva[0]` up to 5.

**The Workshop plan.** Clerk Billing lists the account's features in `fea`.
A Creekmasons account whose `fea` lacks `u:<WARMLY_CLERK_REQUIRED_FEATURE>`
gets `403 billing.plan_required` (`warmly/api/plan.py`) from every signed-in
route except listing devices and revoking one, which never need a plan.
Warmly's own accounts are never gated. 403 rather than 402: RFC 9110
reserves 402 and gives it no meaning clients can rely on.
`tests/api/test_workshop_plan.py` runs every route in the contract, so a new
route is gated unless it is added to the exempt list on purpose.

## What the browser client does and does not do

`src/auth/supabase-auth-client.ts`:

- Uses `@supabase/auth-js` only. The browser never calls the Supabase Data API.
- Never reads a session out of a URL (`detectSessionInUrl` is off). The
  one-time code in an email link is used for exactly one thing: letting the
  person who opened a reset link choose a new password. The code is taken out
  of the address bar and history when the page loads, and kept in memory
  only. No session exists until the new password is submitted.
- Setting a new password requires a reset link accepted on that page. An
  ordinary signed-in session is not enough, and the link's session is ended
  as soon as the password is set.
- Signing out removes the local session before the server is contacted, so it
  works offline. The client then removes the stored session itself as well,
  whatever the library reported. A test runs the real library against a
  server that fails, errors or succeeds, and checks that nothing is left.
- A reset link must be opened in the browser that asked for it, because the
  other half of the exchange is kept there. Opened anywhere else it is
  refused, and the message says to open it on the same device.
- Holds the password typed at registration in memory until the address is
  verified, so the user does not type it twice. It is never stored, and it is
  dropped on verification, sign-in or sign-out.
- Never reveals whether an address has an account: registering an existing
  address and asking for a reset for an unknown one look the same as the
  normal case.
- Never shows or logs the provider's error text.

### Creekmasons in the browser

`src/auth/creekmasons-account.ts` and `src/auth/clerk-browser.ts`:

- **Continue with your Creekmasons account** sends the person to
  `<account app>/sign-in?redirect_url=<Warmly origin>/sign-in/creekmasons`.
  Back there, Warmly asks Clerk for a fresh session token. It reads the
  token's `iss` and `sub` only to name the account's local databases with
  the same owner ID as the API; it proves nothing. The API verifies it.
- **No `state` value on the return trip, deliberately.** Warmly finishes a
  sign-in only when this browser asked for one: the click stores
  `pending` in its own `localStorage`, which another site cannot set, and
  a visit to `/sign-in/creekmasons` without it does nothing. What it then
  reads is the Clerk session that already exists in this browser, kept by
  Clerk on the account app's origin. A `state` value would only prove that
  the trip began here, which `pending` already proves. It could not show
  which Clerk account signed in: that session is set on the account app,
  not on this redirect. Keeping someone else's account out of a browser is
  the account app's own sign-in protection. Even then, a journal started
  under another person's account is encrypted with keys made on this
  device, so that person cannot read it without this device's approval or
  the recovery key shown here.
- Clerk's SDK (`@clerk/clerk-js`, its `no-rhc` build, which loads no code
  from another origin) is a separate file fetched only by someone who uses
  this option. It is left out of the service worker's cache, so the
  first-visit budget is unchanged. Clerk's telemetry is off.
- `localStorage` keeps which account signed in this way under
  `warmly.creekmasons`: an owner ID, never a token. Clerk keeps its own
  session.
- While Clerk cannot be reached, the owner is still known, so the journal
  unlocks offline; requests to the API are not sent until a token is
  available.
- Signing out of Warmly also ends the Creekmasons session in this browser.
- Proving the first factor again, before revoking a device, uses Clerk's
  reverification with the account's password.
- When the API answers `billing.plan_required`, sync stops and a line under
  the header says why, with a link to `/plan`, which links to `<account
  app>/pricing`. Warmly names no plan and no price.

The session (access and refresh token) is kept by the client library in
`localStorage` under `warmly.auth`. That is a credential for the account, not
for the journal: without a device key or the recovery key it decrypts nothing.
The strict Content Security Policy is the control against script that could
read it. Binding each request to a device key is planned in #21.

## Configuration

| Variable | Where | Meaning |
| --- | --- | --- |
| `WARMLY_AUTH_ISSUER` | API | `<project URL>/auth/v1`. Required in production, and must be `https` on another machine. |
| `WARMLY_AUTH_AUDIENCE` | API | Defaults to `authenticated`. |
| `VITE_SUPABASE_URL` | Frontend build | The project URL. Also sets the one extra `connect-src` origin in the CSP. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Frontend build | The publishable key. Public by design. Never the secret or service-role key. |
| `WARMLY_CLERK_ISSUER` | API | The Clerk instance's Frontend API origin, e.g. `https://clerk.geoffe-gallinger.com`. Unset: every Clerk token is refused. In production it must be `https` on another machine, and must differ from `WARMLY_AUTH_ISSUER`. |
| `WARMLY_CLERK_AUTHORIZED_PARTIES` | API | Comma-separated origins allowed in `azp`, e.g. `https://warmly.geoffe-gallinger.com`. Required when the issuer is set; `https` only in production. |
| `WARMLY_CLERK_REQUIRED_FEATURE` | API | The Clerk Billing feature slug that grants Warmly. Defaults to `warmly`. |
| `VITE_CREEKMASONS_ACCOUNT_URL` | Frontend build | The account app's origin, e.g. `https://auth.geoffe-gallinger.com`. Sign-in and pricing pages are there. |
| `VITE_CLERK_FRONTEND_API` | Frontend build | The Clerk Frontend API origin, the same value as `WARMLY_CLERK_ISSUER`. Also adds it to `connect-src`. |
| `VITE_CLERK_PUBLISHABLE_KEY` | Frontend build | The instance's publishable key (`pk_live_…`). Public by design. Never a secret key. |

Without the two Supabase `VITE_` variables, a production build says accounts
are not available, and every other build uses the in-memory double. Without
all three Creekmasons variables, a production build does not offer
Creekmasons, and every other build uses its in-memory double.

## Before real users: tracked follow-ups

| What | Why | Tracked in |
| --- | --- | --- |
| Smoke-test the real client and verifier against a live Supabase project | Claim names and error codes were taken from the client library's source, not from a live project | #78 |
| Keep **Confirm email** on, use an asymmetric signing key, register the two redirect URLs | The API's `email_verified` check alone is not a control | #78 (dev project), #68 (release checklist), #61 (deploy pipeline) |
| Every deployed environment, including staging and previews, sets `WARMLY_ENV=production` and `WARMLY_AUTH_ISSUER` | Outside production the API defaults to the local development issuer | #61 |
| Check the `amr` claim against a live project | Revoking a device needs a timed `password` entry in `amr`; the shape was taken from the client library's types, not from a live token | #78 |
| Load the auth client on demand | It is imported statically and adds to the first download | #63 |
| Smoke-test the Clerk verifier and the Creekmasons flow against Geoff's Clerk Production instance | Every Clerk claim name and value (`sts`, `fva`, `fea`, the `email_verified` shortcode's type) was taken from Clerk's documentation, not from a live token | ADR-0018 |
| Configure the Clerk instance: require a verified email address; add the `email_verified` session-token claim; attach a `warmly` feature to the Workshop plan(s); allow redirects to Warmly's origin; connect Stripe for production Billing | The API's checks assume each of these | ADR-0018 |

## Tests

No test contacts a real auth provider. Backend tests sign tokens with a key
pair generated in the test run (`tests/auth/tokens.py`), Supabase-shaped and
Clerk-shaped (`clerk_signer`). Frontend tests drive
the client through a scripted stand-in for the provider's API.
