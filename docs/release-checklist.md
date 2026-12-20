# Release checklist

Things that must be true before real users are onboarded, and that no test in
this repository can prove because they live outside it. Each item says where
it came from and where the work is tracked. Issue #68 completes this list for
the whole product; items are added here as the work that creates them lands.

## Authentication (`docs/security/authentication.md`, ADR-0018, ADR-0019)

Creekmasons is the only way to sign in.

- [ ] **Every deployed environment** sets `WARMLY_ENV=production` (the
      API image does), `WARMLY_CLERK_ISSUER`,
      `WARMLY_CLERK_AUTHORIZED_PARTIES` and `WARMLY_APP_ORIGIN`. Without
      them the API does not start in production. On Railway they are in
      the [runbook](runbooks/railway.md#warmly-api). Tracked in #61.
- [ ] **The Clerk Production instance requires a verified email address** at
      sign-up. That is the control; the API's `email_verified` check is
      defence in depth.
- [ ] **The session token carries `"email_verified": "{{user.email_verified}}"`**
      (Dashboard, Sessions, Customize session token). Without it every
      token is refused.
- [ ] **A feature with the slug in `WARMLY_CLERK_REQUIRED_FEATURE`**
      (default `warmly`) is attached to each Workshop plan that includes
      Warmly, and production Billing is connected to Stripe. Every account
      needs it, or a grant from the owner (next item), Geoff's own
      included.
- [ ] **The session token carries
      `"workshop": "{{user.public_metadata.workshop}}"`**, and a live token
      shows it: an object holding the list for an account with a grant,
      nothing that grants for an account without one. A signed-in browser
      cannot change its own public metadata (ADR-0021).
- [ ] **`WARMLY_CLERK_AUTHORIZED_PARTIES` is exactly Warmly's origin**, and
      the instance allows redirects back to it.
- [ ] **Only the publishable key** appears in any `VITE_` variable. Tracked
      in #61.
- [ ] **A build made with `--mode e2e` cannot be published.** It contains the
      in-memory test doubles. Tracked in #61.
- [ ] **Clerk loads under the production Content Security Policy.** Before
      `VITE_CLERK_PUBLISHABLE_KEY` is set in any deployed environment, open
      the deployed sign-in page with the browser console open, sign in with
      a Creekmasons account and confirm that no CSP violation is reported
      (`connect-src`, `img-src`, `frame-src`, `style-src`, `worker-src`).
      The automated tests use a stand-in for Clerk, so they cannot show
      this. If Clerk needs another origin, add it to
      `config/security-headers.ts` narrowly, never as a wildcard.
- [ ] **A person has signed in on the deployed app** with a real
      Creekmasons account, against the Production instance. No script does
      this: `scripts/smoke.sh` signs in as nobody, and the automated tests
      sign their own tokens, so this is the only check of the real token
      path. By hand: sign in, and confirm the API accepts the token (the
      sync status reaches "All changes saved"), which shows that its
      issuer (`iss`), authorized party (`azp`) and the plan's feature
      (`u:warmly` in `fea`) are accepted. Then: `403 billing.plan_required`
      for an account without the plan or a grant, revoke a device straight
      after entering the password (which shows `fva` is counted), and sign
      out. Until it has been done, the claim names and values (`sts`,
      `fva`, `fea`) rest on Clerk's documentation.

## Hosting on Railway (ADR-0020, `docs/runbooks/railway.md`)

- [ ] **Backups are on**: the project is on Railway Pro with Geoff's yes,
      the `Postgres` service has the daily and weekly schedules, and the
      monthly schedule is off (PRD §9, 30-day retention). Until then there
      are no backups, and no real user may be onboarded. A restore has
      been tried on a separate target (issue 65). The owner decided on
      2026-12-20 to wait until more people use Warmly, so this stays
      unticked on purpose.
- [ ] **`scripts/smoke.sh` passes** against
      `https://warmly.geoffe-gallinger.com` and
      `https://api.warmly.geoffe-gallinger.com` after the first deploy and
      after every deploy since.
- [ ] **The pre-deploy step connects with `sslmode=require`** on Railway's
      private network. If it does not, nothing deploys; decide then
      whether the private network's own isolation is accepted, in a new
      ADR, never by dropping `sslmode` silently.
- [ ] **The database has no public TCP proxy**: Railway's `Postgres`
      service has no public networking.
- [ ] **The API still answers after a second deploy**, which shows that
      `WARMLY_API_LOGIN_PASSWORD` keeps its value, or is rotated safely,
      from one deploy to the next.
- [ ] **The deployed app's headers come from `_headers` on every path**,
      the fallback page included (the smoke check's deep-link check), and
      the Website was built with Node 24.
- [ ] **Unauthenticated floods are an accepted risk** or have a fix:
      Railway has no rate limiting in front of the API (threat model).

## Trusted-device unlock (issue #20, `docs/adr/0004-trusted-device-unlock.md`)

- [ ] **Checked on a real iPhone**, in Safari and as an installed app: set a
      device passphrase, lock, unlock; reload; leave the app in the background
      for more than 30 minutes and confirm it is locked on return. The
      automated tests use the WebKit engine, not Safari on iOS. Tracked in
      #66.

## Device identity and request signing (issue #21, `docs/adr/0005-device-identity-and-pairing.md`)

- [ ] **Checked on a real iPhone**, in Safari and as an installed app: create
      an account, open Manage Devices and confirm the device is listed and
      marked as this device; reload, unlock and confirm it is still the same
      single device. Safari can clear IndexedDB for a site that is not used
      for a while, which would make the device register again as a new one.
      Tracked in #66.
- [ ] **Signed requests work against the deployed API**: the path the API
      sees must be the path the browser signed, so a proxy or CDN in front of
      it must not rewrite paths or query strings. Tracked in #61.
- [ ] **The API servers' clocks are synchronised** (NTP). A request is
      refused when its timestamp is more than 5 minutes from the server's
      clock. Tracked in #61.
- [ ] **No recovery envelope in the production database lacks an enrollment
      key** (`device_enrollment_key IS NULL` returns no rows). An
      account without one can never register a device. Tracked in #61.

## Device pairing (issue #22, `docs/adr/0005-device-identity-and-pairing.md`)

- [ ] **Checked with two real devices**, one of them an iPhone: start on the
      new device, type the code on the other, confirm the new device unlocks
      and appears in Manage Devices. Type the confirmation code on the new device. Repeat with a wrong code and confirm
      both devices say the request was cancelled. Tracked in #66.
- [ ] **Checked with a screen reader** (VoiceOver): the code on the new
      device is read digit by digit, and the approval form's fields and
      errors are announced. Tracked in #66.

## Device revocation (issue #23, `docs/adr/0005-device-identity-and-pairing.md`)

- [ ] **A live token's `fva` claim counts the password just entered** after
      Clerk's reverification, so that revoking a device works against the
      real instance. The automated tests sign their own tokens. An account
      with no password cannot revoke from inside Warmly yet (ADR-0019).
- [ ] **Checked with two real devices**: remove one from the other and
      confirm the removed one is signed out on its next action and shows the
      explanation; remove the device in use and confirm it is signed out at
      once. Tracked in #66.

## The README (`README.md`, `tests/docs/test_readme.py`)

A test checks that the README's links point at files that exist and that it
carries no line about progress. Whether what it says is complete and true is
a person's check.

- [ ] **"What it does" has been read against the app.** Everything a person
      can do in the app is in the list, and nothing in the list is missing
      from the app.
- [ ] **The privacy model and the AI section promise only what the code
      keeps**, in the same words as the privacy page where they overlap.
