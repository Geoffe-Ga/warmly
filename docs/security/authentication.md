# Authentication

- **Source:** PRD §2.1 (accounts), §8, §4.2 [SEC-006]; issue #18;
  [ADR-0018](../adr/0018-creekmasons-sign-in-and-workshop-plan.md)
  (Creekmasons accounts); [ADR-0019](../adr/0019-creekmasons-only-sign-in.md)
  (Creekmasons is the only sign-in);
  [ADR-0021](../adr/0021-access-the-owner-grants.md) (access the owner
  grants without payment).
- **Scope:** who a request is from. What a user may decrypt is a separate
  question, answered by keys the server never sees (ADR-0003).

## The short version

1. A person signs in with their **Creekmasons account**, the one account
   for every app in the Workshop at geoffe-gallinger.com. Signing in, sign-up,
   email verification and passwords all happen on the Creekmasons account
   app, run on a Clerk instance. Warmly has no accounts or passwords of its
   own, and its API never receives a password.
2. Clerk gives the browser a short-lived **session token** (a JWT) signed
   with the instance's private key.
3. The browser sends that token to the Warmly API as
   `Authorization: Bearer <token>`.
4. The API checks the signature against the instance's **public** keys and
   derives the owner from the token's `iss` and `sub`. Nothing else in a
   request can name the owner.

Signing in proves identity only. It never derives or unlocks a key (PRD
DEV-006): the journal stays encrypted on the device until the device
unlocks it or the recovery key is used.

## What the API checks on every request

Every `/v1` route except `/v1/health` and `/v1/ready` requires a token. No
claim is read before the signature is checked. `verified_claims` in
`warmly/auth/verifier.py` does the signature checks; `warmly/auth/clerk.py`
does the rest. A token is refused unless all of these hold:

| Check | Why |
| --- | --- |
| Algorithm is `ES256` or `RS256` | Only asymmetric signatures. `HS256` and `none` are never accepted, which rules out key-confusion attacks. |
| The `kid` names a key the instance publishes | The API never guesses which key to try. |
| The signature verifies | The token was issued by the instance and not altered. |
| `iss` equals `WARMLY_CLERK_ISSUER` exactly | The instance's Frontend API, e.g. `https://clerk.geoffe-gallinger.com`. A token from anywhere else is worthless. |
| `exp`, `iat`, `nbf` present and valid (30 s leeway); no `aud` | Clerk session tokens are short-lived and carry no audience. |
| `v` is `2` | The session token format this code was written for. |
| `sts` is absent or `active` | A `pending` session has not finished signing in. |
| `azp` is in `WARMLY_CLERK_AUTHORIZED_PARTIES`, exactly | A token minted for another Workshop app is worthless here. |
| No `act` claim | Impersonation tokens never reach a journal's sync. |
| `sub` is a Clerk user ID (`user_…`) | It is turned into the owner ID. |
| `email_verified` is `true` | A custom claim; see below. |

A refused request gets `401` with a problem body whose `code` is
`auth.missing_token`, `auth.invalid_token` or `auth.email_not_verified`. The
reason a token failed is not reported in any more detail, and neither the
token nor the reason is logged.

If the signing keys cannot be fetched and the needed key is not cached, the
answer is `503 auth.unavailable`, not `401`: the fault is the server's, and
the client should keep its session and try again.

An API with no Creekmasons instance configured refuses every token. That is
allowed only outside production: in production the API does not start
without `WARMLY_CLERK_ISSUER` and `WARMLY_CLERK_AUTHORIZED_PARTIES`.

### The device signature

A valid token says who is calling. Every route behind the token, apart from
the few a device must call before it is registered, also requires a signature
from one of the account's registered devices over the method, path, body
hash, a timestamp and a nonce. A stolen token alone is therefore not enough.
The message format, the checks, the exempt routes and how a device registers
are in [ADR-0005](../adr/0005-device-identity-and-pairing.md). A refusal is
`401` with `device.missing_signature`, `device.stale_request`,
`device.not_authorized` or `device.revoked`.

Revoking a device also needs the first factor to have been verified in the
last five minutes; see [A recent sign-in](#a-recent-sign-in) below.

### Signing keys

Keys come from `<issuer>/.well-known/jwks.json`. They are cached for ten
minutes. A token naming an unknown key triggers one fresh fetch, so key
rotation works without a wait, but fetches are never less than 30 seconds
apart, so a flood of made-up key IDs cannot make the API hammer the provider.
During a provider outage, keys already cached keep working for up to an
hour, then are dropped, so a key the provider withdrew cannot stay trusted
for the whole of a long outage. For up to 30 seconds after a successful fetch,
a token signed with a key published since then is refused; a client that
retries succeeds. A fresh cached
key is returned without waiting, even while another request is blocked on a
slow fetch.

### The owner ID

`UUIDv5(379d40df-3257-43cc-a894-9f7395b1f05e, iss + "|" + sub)`
(`clerk_owner_id`). It never changes; the fixture
`tests/fixtures/owner-id/clerk-v1.json` pins it for the API and the browser,
which names its local databases after the owner.

### Email verification: where the guarantee really comes from

The requirement is that only a verified address can use the API. Two controls
enforce it, and the first is the one that matters:

1. **The Clerk instance must require a verified email address at sign-up.**
   An unverified account then never gets a session, so no token exists to
   present.
2. As defence in depth the instance adds a custom session-token claim
   `"email_verified": "{{user.email_verified}}"`, and the API refuses a token
   where it is not exactly `true` (`401 auth.email_not_verified`). An
   instance without the claim is refused entirely: that fails closed.

### A recent sign-in

Revoking a device needs the first factor to have been verified in the last
five minutes (ADR-0005); otherwise the answer is
`403 auth.reauthentication_required`. `fva[0]` is the minutes since the first
factor was verified, when the token was issued. The API turns it into a time
(`iat - fva[0] * 60`, `Owner.first_factor_at`) and applies the rule, which is
written once, in `warmly/api/devices.py`. `fva` counts whole minutes, so a
fresh token passes with `fva[0]` up to 5. `-1` or any other shape means
unknown, which is never recent.

The browser refreshes it with Clerk's password reverification. **A
Creekmasons account that signs in only with an email code has no password,
so it cannot revoke a device from inside Warmly yet.** It can still list its
devices. This gap is known and not yet closed (ADR-0019). The remove-device
dialog says so in fixed words (`password_not_set`): the browser sees that
the password is not one of the account's first factors and never sends one.

What the browser reports when a password cannot be confirmed, or a token
cannot be had (`src/auth/clerk-browser.ts`):

| What happened | Reported as | Why |
| --- | --- | --- |
| Clerk not reached, a 5xx, or a 429 for a token | `offline` | It passes with time; the journal still unlocks |
| Clerk answered a token request with any other error | `refused` | Waiting does not fix it. The session has no token and says so (`tokenRefused`), and the API client reports `signed_out`, not `offline`, so sync stops instead of looking offline for ever |
| Clerk has no session | signed out of Warmly | Only the note of who signed in is removed. The journal on the device is not touched |
| Wrong password | `invalid_credentials` | |
| 429 for a password, or the account is locked (Clerk's `user_locked`) | `rate_limited` | Wait, then try again |

### The Workshop plan

Clerk Billing lists the account's features in `fea`. An account whose `fea`
lacks `u:<WARMLY_CLERK_REQUIRED_FEATURE>`, and which the Workshop's owner has
not granted access (below), gets `403 billing.plan_required`
(`warmly/api/plan.py`) from every signed-in route except listing devices and
revoking one, which never need a plan. Every account is gated: there are no
Warmly accounts of another kind (ADR-0019). 403 rather than 402: RFC 9110
reserves 402 and gives it no meaning clients can rely on.
`tests/api/test_workshop_plan.py` runs every route in the contract, so a new
route is gated unless it is added to the exempt list on purpose.

### Access the owner grants

The Workshop's owner can let an account use Warmly without a paid plan
([ADR-0021](../adr/0021-access-the-owner-grants.md)). The grant is a list on
the Clerk user, in its **public** metadata, which a browser can read and
cannot write:

```json
{ "workshop": { "grants": ["warmly"] } }
```

An item is an app's feature slug (`WARMLY_CLERK_REQUIRED_FEATURE`, without
`u:`) or `"*"`, which means every Workshop app. The instance copies the
object into each of the account's session tokens with the custom claim
`"workshop": "{{user.public_metadata.workshop}}"`.

`warmly/auth/clerk.py` reads it from the verified token and nowhere else:

- `workshop` must be an object, `grants` a list, every item a string. Any
  other shape grants nothing, and so does a missing claim.
- Names are compared exactly. `*` counts only as a whole item, and it can
  never be an app's name: the configuration refuses a slug that holds it.
- A grant only adds access, and passes no other check: an unverified
  address, an impersonation token or another origin is refused as always.

A granted account is an ordinary account. It opens what a plan opens, and
nothing else: Warmly has no admin, and no account can read another's.
Granting and taking back reach the API at the account's next token, within
about a minute. The owner grants in the Clerk Dashboard (Users, the user,
User metadata, Public) or with Clerk's Backend API. Warmly has no part in
it. The steps are in the account app's repository
(`Geoffe-Ga/creekmasons-auth`): `docs/granting-access.md` for giving and
taking back access, `docs/onboarding-an-app.md` for how an app joins the
shared account, and `docs/runbooks/production.md` for where it runs.

## What the browser does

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

## Configuration

| Variable | Where | Meaning |
| --- | --- | --- |
| `WARMLY_CLERK_ISSUER` | API | The Clerk instance's Frontend API origin, e.g. `https://clerk.geoffe-gallinger.com`. Required in production, where it must be `https` on another machine. Unset outside production: every token is refused. |
| `WARMLY_CLERK_AUTHORIZED_PARTIES` | API | Comma-separated origins allowed in `azp`, e.g. `https://warmly.geoffe-gallinger.com`. Required with the issuer, and in production; `https` only in production. |
| `WARMLY_CLERK_REQUIRED_FEATURE` | API | The Clerk Billing feature slug that grants Warmly. Defaults to `warmly`. |
| `WARMLY_APP_ORIGIN` | API | The one origin the app is served from, e.g. `https://warmly.geoffe-gallinger.com`: the only origin allowed to call the API from a browser (CORS, ADR-0020). Required in production, where it must be `https` on another machine and one of `WARMLY_CLERK_AUTHORIZED_PARTIES`. Unset outside production: no CORS headers. |
| `VITE_CREEKMASONS_ACCOUNT_URL` | Frontend build | The account app's origin, e.g. `https://auth.geoffe-gallinger.com`. Sign-in and pricing pages are there. |
| `VITE_CLERK_FRONTEND_API` | Frontend build | The Clerk Frontend API origin, the same value as `WARMLY_CLERK_ISSUER`. Also the one extra `connect-src` origin in the CSP. |
| `VITE_CLERK_PUBLISHABLE_KEY` | Frontend build | The instance's publishable key (`pk_live_…`). Public by design. Never a secret key. |

Without all three `VITE_` variables, a production build says signing in is
not available, and every other build uses the in-memory stand-in.

## Before real users: tracked follow-ups

| What | Why | Tracked in |
| --- | --- | --- |
| Smoke-test the verifier and the browser flow against Geoff's Clerk Production instance | Every Clerk claim name and value (`sts`, `fva`, `fea`, the `email_verified` shortcode's type) was taken from Clerk's documentation, not from a live token | ADR-0018 |
| Configure the Clerk instance: require a verified email address; add the `email_verified` and `workshop` session-token claims; attach a `warmly` feature to the Workshop plan(s); allow redirects to Warmly's origin; connect Stripe for production Billing | The API's checks assume each of these | ADR-0018, ADR-0021 |
| Give every account that should use Warmly the `warmly` feature of a plan, or a grant; Geoff's own included | Every account is gated | ADR-0019, ADR-0021 |
| See the `workshop` claim in a live token, with and without a grant, and that a browser cannot change its own public metadata | Taken from Clerk's documentation, not from a live token | ADR-0021 |
| Revoking a device from an account with no password | Reverification in Warmly needs a password today | ADR-0019 |

## Tests

No test contacts a real auth provider. Backend tests sign Clerk-shaped
tokens with a key pair generated in the test run (`tests/auth/tokens.py`).
Frontend and browser tests sign in through an in-memory stand-in for Clerk
and the account app (`src/testing/fake-creekmasons.ts`), which never leaves
the page.
