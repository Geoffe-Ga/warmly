# ADR-0011: Hosting and environments: Cloudflare Pages for the app, Fly.io for the API, Supabase for accounts and data, two isolated environments

- **Status:** Accepted; amended 2026-12-11 (production only for now, and
  an encrypted backup before every migration; see "Amendment" below)
- **Date:** 2026-12-09
- **PRD references:** §10 [REL-001..012], §11 [AC-24], §9 (backups,
  tracked in ADR-0012 and #65), §13

## Context

Nothing is deployed yet (issue 61). The release gates exist (#63,
[release-gates runbook](../runbooks/release-gates.md)) but nothing runs
after them. The PRD asks for production smoke checks after a release,
rollback or a halt when they fail, and strict isolation between
development and production (§10).

The owner decided the following on 2026-11-26. This ADR records those
decisions with the options they were chosen from, and makes the decisions
left to the implementation.

- The app on **Cloudflare Pages**, the API on **Fly.io**, accounts and data
  on **Supabase** (Postgres and Auth).
- **Two environments**, development and production, each with its own
  Supabase project, its own Fly app and its own Pages project.
- Production sign-up is **invite-only**.
- Production is served at **`https://warmly.geoffe-gallinger.com`**, an
  origin of its own, so nothing else on geoffe-gallinger.com shares its
  storage, service worker or cookies.

The owner's site is already on Cloudflare (DNS and Pages). The owner has a
Fly.io account whose organization is used for another project; which
organization the Warmly apps go in is the owner's call (see the
[environments runbook](../runbooks/environments.md)).

Prices and limits below were read from each provider's own pages in
December 2026. They change; check them again before relying on them.

## Options

### The app (static files and the service worker)

#### Option A1: Cloudflare Pages (chosen)

Static assets are free and unlimited on every plan. The free plan allows
500 builds a month, 20,000 files per site and 100 custom domains per
project ([Pages limits][cf-pages-limits]). Builds can run in GitHub
Actions and be uploaded directly ([direct upload with CI][cf-direct-upload]),
so the build runs where the gates run. Any earlier production deployment
can be restored at once ([rollbacks][cf-rollbacks]). Pages Functions can
proxy a path to another origin ([Functions routing][cf-functions-routing]);
requests that reach a Function are billed as Workers requests, 100,000 a
day free ([Workers pricing][cf-workers-pricing]). A `_headers` file sets
response headers on static assets, but not on responses from Functions
([headers][cf-headers]).

- **Cost:** $0 at this scale.
- **For:** the owner's DNS and site are already there, so a custom domain
  needs no outside DNS change; instant rollback; a same-origin proxy is
  available.
- **Against:** Functions add a second runtime to keep in mind; the
  free-plan Functions quota is daily.

#### Option A2: Netlify

Static hosting with the same `_headers` and redirect-proxy model. The Free
plan is metered in credits (300 a month); Personal is $9 a month and Pro
$20 per member a month ([Netlify pricing][netlify-pricing]).

- **For:** mature, similar feature set.
- **Against:** the DNS is on Cloudflare, so it is a second provider for
  one site; the credit model makes the free ceiling harder to reason about.

### The API (FastAPI, one process)

#### Option B1: Fly.io (chosen)

Runs the Docker image on Machines. There is no free allowance: a
`shared-cpu-1x` Machine with 256 MB is about $2.19 a month and with 512 MB
about $3.69 a month when running all month; a stopped Machine costs only
its root file system ([Fly.io pricing][fly-pricing]). A shared IPv4
address is free. Deploy tokens can be limited to one app
([access tokens][fly-tokens]). `fly deploy --image` releases an image that
was built elsewhere ([fly deploy][fly-deploy]), and HTTP health checks are
declared in `fly.toml` ([configuration][fly-config]).

- **Cost:** about $4 a month for production kept running (512 MB, at least
  one Machine), and a few cents to a dollar for development, which stops
  when idle.
- **For:** a Docker image is portable to any other host; per-app deploy
  tokens; Machines stop when idle.
- **Against:** no free tier; one more account to keep.

#### Option B2: Render

A web service from a Docker image. The free instance (512 MB) spins down
after inactivity; the smallest paid instance is $7 a month for 0.5 CPU and
512 MB ([Render pricing][render-pricing]).

- **For:** simple; a free tier for development.
- **Against:** about twice the cost for production; the free instance's
  cold start is long enough to fail a smoke check.

### Accounts and data

#### Option C1: Supabase (chosen; already decided in ADR-0002)

Postgres and Auth in one project. The Free plan allows two active
projects, which are paused after a week without activity and have no
backups; Pro is $25 a month per organization and includes $10 of compute
credits and seven days of daily backups ([Supabase pricing][sb-pricing],
[backups][sb-backups]). Point-in-time recovery is an add-on. The direct
database connection is IPv6 only; GitHub-hosted runners have no IPv6, so
the deploy connects through the **session pooler**, which supports IPv4
and prepared statements ([connecting to Postgres][sb-connect]).

- **Cost:** $0 for development on the Free plan. Production needs Pro
  ($25 a month) before real users, because Free has no backups (PRD §9,
  #65).
- **Against:** a paused free project fails the development smoke check
  until it is restored; the owner restores it from the dashboard.

#### Option C2: Neon or another managed Postgres, with a separate auth provider

- **Against:** splits accounts from data, and ADR-0002, the auth verifier
  and the sign-in runbook are written for Supabase. Not pursued.

## Comparison

| | Pages + Fly + Supabase (chosen) | Netlify + Render + Supabase |
| --- | --- | --- |
| Monthly cost, both environments, before real users | about $4 (Fly production) | about $7 (Render production) |
| Monthly cost with production backups | about $29 | about $32 to $41 |
| DNS change outside Cloudflare | none | needed |
| Instant rollback of the app | yes | yes |
| Instant rollback of the API | `fly deploy --image` of the previous image | redeploy |
| Same-origin API proxy | Pages Function | redirect proxy |

## Decision

1. **Hosting** as the owner decided: Cloudflare Pages, Fly.io, Supabase.
   Supabase in `us-west-1` and Fly.io in `sjc` (San Jose), so the API and
   its database are close. The owner may pick another pair when creating
   the projects; both settings must move together.

2. **The API is reached through the app's own origin.** A Pages Function
   at `/v1/*` (`deploy/pages/functions/v1/[[path]].ts`) passes each request
   to the environment's Fly app, named in the Pages variable
   `WARMLY_API_UPSTREAM`. `_routes.json` sends only `/v1/*` to the
   Function, so every other request stays a free static request.

   Compared with a second origin (`VITE_API_ORIGIN` pointing at
   `*.fly.dev` and CORS on the API):

   - `connect-src` stays `'self'` plus the Supabase origin. No new origin
     is trusted and the API needs no CORS policy, so there is no
     allow-list to get wrong.
   - The browser makes no preflight request, which halves the round trips
     for signed requests.
   - The Fly app's own address stays public (Fly routes to it), but the
     app never names it, and the API's checks do not depend on where a
     request came from.
   - The cost: every API request passes through a Function. At this scale
     it is inside the free daily quota, and the proxy is about 100 lines
     with its own tests. `_headers` does not apply to Function responses,
     so the API's own security headers (from
     `warmly/middleware/security_headers.py`) are what the browser sees for
     `/v1/*`.

   `VITE_API_ORIGIN` is set to the environment's own origin, because the
   app requires a non-empty API origin. That adds the app's own origin to
   `connect-src` explicitly; it is the same origin as `'self'`, so it
   trusts nothing new.

3. **(Removed 2026-12-11, see "Amendment".) The development origin was `https://dev.warmly.geoffe-gallinger.com`**,
   not the Pages project's `*.pages.dev` address.

   - It is stable. A `pages.dev` name is taken first come, first served
     and may get a random suffix.
   - It mirrors production's shape, so the same `_headers`, the same proxy
     and the same sign-in redirects are tested in development.
   - A sign-in provider's production instance (the Creekmasons sign-in
     work) accepts only subdomains of the owner's domain.
   - It is still its own origin, so development and production never share
     storage, a service worker or keys.

   The `pages.dev` address keeps working; it is not registered as a
   sign-in redirect, so signing in there fails safely.

4. **Every deployed API runs with `WARMLY_ENV=production`**, development
   included: it is set in the image and in both `fly.toml` files. The
   settings then refuse a local database, an unencrypted connection and a
   missing or non-https issuer in every environment.

5. **Pipeline.** `.github/workflows/deploy.yml`, after CI passes on main:

   - **Plan** (`scripts/deploy/plan.sh`) deploys only a push to main in
     this repository whose CI succeeded, or a run started by hand on main.
   - **Build** makes the API image once. The deploy releases that image
     and checks its ID before pushing it.
   - **The environment** (`deploy-environment.yml`): back up the database
     (amended 2026-12-11), migrate it, release the API, build and verify
     the app, publish it, then smoke check the public origin
     (`scripts/smoke.sh`).
   - **Production** runs only after the Release Gate passes for the same
     commit, and only when the repository variable `production_enabled`
     is `true`. Until the owner sets it, nothing is deployed. (Before the
     amendment it also waited for development to pass.)

6. **Production is locked three ways**, so a single mistake cannot reach
   it:

   1. the plan's `deploy` output, `true` only when production is switched
      on;
   2. each production job's `if:`;
   3. `scripts/deploy/check-target.sh`, run by the backup, the migration
      step, the API release step and again just before the app is
      published.

   Production's credentials also exist only in the GitHub `production`
   environment.

7. **An e2e build is never published.** The deploy builds with a fixed
   `--mode production`. `_headers` and `_routes.json` are written only by a
   production build, and `scripts/deploy/verify-artefact.sh` refuses a
   folder without them, with a source map, or with any of the test
   doubles' marks.

## Amendment: production only, and a backup before every migration (2026-12-11)

The owner decided that Warmly deploys to production only for now. Two
people use it, so a second Supabase project, Fly app, Pages project and
GitHub environment cost more upkeep than they catch.

- **Removed:** the `development` deploy job, `deploy/fly/development.toml`,
  the development origin (decision 3) and the GitHub `development`
  environment. `scripts/deploy/check-target.sh` accepts only
  `production`. The Clerk development instance stays: production is
  cloned from it, and it serves local sign-in work.
- **What is lost:** a deploy is no longer rehearsed before it reaches
  production. The Release Gate, the smoke check after the deploy and the
  halt on failure still apply, and migrations still must expand first
  (ADR-0002).
- **Added:** `scripts/deploy/backup-database.sh` runs before every
  migration, because production is on Supabase's Free plan, which keeps
  no backups. It dumps `warmly_private` (every table the migrations
  create) with `pg_dump` from a Postgres 17 image pinned by digest, checks
  `pg_restore` can read the dump, encrypts it with AES-256 using the
  GitHub secret `WARMLY_BACKUP_PASSPHRASE`, and keeps it as a workflow
  artifact for 90 days. The repository is public and so are its
  artifacts, which is why only the encrypted file is kept. If any of this
  fails, nothing is migrated. Before the first migration the schema does
  not exist; the script leaves a note and lets the migration run.
- **Still open:** this is a backup before each change, not the verified
  30-day window AC-25 asks for. Accounts (Supabase's `auth` schema) are
  not in it. Daily backups, by Supabase Pro or a scheduled dump, are
  still needed before more people use Warmly (`docs/release-checklist.md`).
- **Bring development back** by adding a `development` job that calls
  `deploy-environment.yml` before the Release Gate, its Fly settings file,
  and `development` in `check-target.sh`; the reusable workflow was kept
  for that.

## Consequences

- **The app is built per environment, not once.** Vite writes each
  environment's public settings (the Supabase project URL and publishable
  key) into the bundle and the CSP, so the development build cannot be
  published to production. Each environment builds the same commit with
  the same locked dependencies and fixed mode, and the verifier checks
  each result. Building once would need the app to read its settings at
  run time, which changes `src/` and the CSP; that is left for later.
- **Rollback is not automatic yet.** A failed production deploy halts:
  `rollback-or-halt` fails the run and changes nothing more. Deciding
  whether the previous release is data-compatible and redeploying it is
  #64. Until then the owner follows "When a production deploy fails" in
  the runbook.
- **Backups are not verified by the pipeline.** That is #65 (ADR-0012).
  Production needs the Supabase Pro plan before real users.
- **Migrations run before the new API is released**, so they must stay
  backward compatible for one release: expand, migrate, contract
  (ADR-0002). A failed migration stops the deploy before the API changes.
- **The migration uses an administrator connection** held only in the
  GitHub environment; the API runs as the least-privilege login role from
  ADR-0002, whose connection string is a Fly secret that GitHub never
  holds.
- **Not checked by any test here:** the Docker image was not built in this
  change (no Docker daemon was available), and nothing has been deployed.
  The first run of the workflow, by hand, is the first real test.
- **Revisit** if Functions requests exceed the free daily quota, if
  development's Supabase project keeps pausing, or if the app gains
  runtime configuration (then build the app once).

[cf-pages-limits]: https://developers.cloudflare.com/pages/platform/limits/
[cf-direct-upload]: https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/
[cf-rollbacks]: https://developers.cloudflare.com/pages/configuration/rollbacks/
[cf-functions-routing]: https://developers.cloudflare.com/pages/functions/routing/
[cf-workers-pricing]: https://developers.cloudflare.com/workers/platform/pricing/
[cf-headers]: https://developers.cloudflare.com/pages/configuration/headers/
[netlify-pricing]: https://www.netlify.com/pricing/
[fly-pricing]: https://fly.io/docs/about/pricing/
[fly-tokens]: https://fly.io/docs/security/tokens/
[fly-deploy]: https://fly.io/docs/flyctl/deploy/
[fly-config]: https://fly.io/docs/reference/configuration/
[render-pricing]: https://render.com/pricing
[sb-pricing]: https://supabase.com/pricing
[sb-backups]: https://supabase.com/docs/guides/platform/backups
[sb-connect]: https://supabase.com/docs/guides/database/connecting-to-postgres
