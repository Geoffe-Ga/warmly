# ADR-0020: Host Warmly on Railway

- **Status:** Accepted
- **Date:** 2026-12-12
- **PRD references:** §8 (API and operational boundaries), §9 [OPS-001..010],
  §10 [REL-001..012], AC-24, AC-25
- **Related:** ADR-0002 (data access), ADR-0005 (signed requests),
  ADR-0019 (Creekmasons only), [runbook](../runbooks/railway.md)

## Context

Warmly has never been deployed. An earlier plan, never merged, put the
app on Cloudflare Pages, the API on Fly.io and the database on Supabase,
with a Pages Function proxying `/v1` so the browser saw one origin. On
2026-12-12 Geoff chose Railway for all three instead. With ADR-0019
there is no Supabase Auth left to keep, so one platform can hold
everything Warmly runs.

This decision fixes where the app, the API and the database run, how a
commit reaches them, and what that costs in the PRD's operational
requirements.

## Options

### Option 1: Pages, Fly and Supabase (the earlier plan)

Three providers, three sets of credentials, a GitHub workflow that
builds once and promotes the same artefact, and a same-origin proxy at
the edge. It keeps Supabase's managed backups, but it is the most to set
up and keep working for one person, and the deploy workflow needs
provider tokens in GitHub.

### Option 2: Railway, app and API on two origins (chosen)

One Railway project in Geoff's account. A **Postgres** service, an API
service built from `deploy/api/Dockerfile`, and a static **Website**
service that serves the PWA's `dist/` with the headers the build writes
to `_headers`. Railway deploys each commit to `main` after CI passes.
The app is at `https://warmly.geoffe-gallinger.com` and the API at
`https://api.warmly.geoffe-gallinger.com`. GitHub holds no Railway token.

### Option 3: Railway, one origin through a proxy service

Add a Caddy (or similar) service in front that serves `dist/` and
proxies `/v1` to the API over the private network. It keeps one origin
and no CORS, at the cost of a fourth service whose configuration is
security-relevant (headers, path handling, request bodies) and must not
rewrite the signed path (ADR-0005). The Website service's `_redirects`
cannot proxy, so this cannot be done without that extra service.

## Comparison

| Dimension | 1: Pages + Fly + Supabase | 2: Railway, two origins | 3: Railway + proxy |
| --- | --- | --- | --- |
| Providers to configure | Three | One | One |
| Services Warmly maintains config for | Proxy Function, API, DB | API, Website, DB | Proxy, API, Website or files in proxy, DB |
| Browser origins | One | Two, CORS for exactly one | One |
| Deploy credentials in GitHub | Yes | None | None |
| Same artefact promoted from development | Yes | No | No |
| 30-day backups available | On a paid Supabase plan | On Railway Pro, with a schedule (below) | Same as 2 |

## Decision

**Warmly runs on Railway as three services: Postgres, the API from
`deploy/api/Dockerfile`, and the PWA as a static Website. The app and the
API are separate origins, and the API allows cross-origin requests from
exactly one origin, `WARMLY_APP_ORIGIN`.**

- **Every commit to `main` deploys** once CI has passed (Railway's "Wait
  for CI"). There is no deploy workflow in GitHub and no Railway token
  in this repository.
- **One image, two commands.** Before each deploy Railway runs
  `python -m warmly.db.release` in its own container: it applies the
  migrations with the database owner's URL
  (`WARMLY_MIGRATION_DATABASE_URL`), then creates or updates the login
  role `warmly_api_login` (LOGIN, NOINHERIT, no superuser, no
  BYPASSRLS, member of `warmly_api` only) with the password in
  `WARMLY_API_LOGIN_PASSWORD`, sent as a SCRAM verifier. If it fails,
  the deploy stops and the previous one keeps serving. The API then
  starts through `warmly.entrypoint`, which removes both of those
  variables from its environment before the application exists.
- **No person handles a database password.** Railway generates the
  owner's password and the login role's, and the API's
  `WARMLY_DATABASE_URL` is built from references to them.
- **CORS** answers a preflight only for `WARMLY_APP_ORIGIN`, with the
  methods and headers the client sends, never with credentials, and
  exposes only `Warmly-Sync-Max`. Every other origin's preflight is
  refused with no allow headers (`warmly/middleware/cors.py`).
- **The PWA build writes `dist/_headers`** from
  `config/security-headers.ts`, so the deployed app gets the same policy
  as the tests. Its `connect-src` names the API origin from
  `VITE_API_ORIGIN`. The build fails if the policy or the artefact is
  wrong (`scripts/deploy/verify-artefact.sh`).
- **`scripts/smoke.sh`** checks both origins after a deploy.

## Consequences

- **Cross-origin, not one origin.** The earlier plan avoided CORS with a
  proxy; this one depends on the one-origin allowlist being right. A
  test holds it, the API refuses to start in production without
  `WARMLY_APP_ORIGIN`, and the origin must also be a Clerk authorized
  party. Requests are signed (ADR-0005) and carry a bearer token, not a
  cookie, so CORS is not what protects them; it decides only which page
  may read the answers.
- **The API never sees a caller's address.** Uvicorn runs behind
  Railway's proxy without `--proxy-headers`, so the address it sees is the
  proxy's and `X-Forwarded-For` is ignored. Nothing uses an address today:
  rate limits are per account and per device, and logs hold no address.
  If anything ever needs one (a limit on callers who are not signed in,
  say), it must trust forwarded headers from Railway's proxy only, which
  means setting `--proxy-headers` with `--forwarded-allow-ips` to the
  proxy's addresses, never to `*`, and a new decision here.
- **No build-once-promote.** Railway builds each service from the
  commit. The image is built on every pull request in CI (the "API
  Image" job), so `main` is never its first build, but the bytes Railway
  runs are its own build of the same commit.
- **One environment.** Only production runs on Railway. Development runs
  locally (`WARMLY_ENV=development`, synthetic data). A Railway
  development environment with its own Postgres can be added later; the
  PRD's separation of development and production holds because they
  share nothing.
- **Backups need Railway Pro and Geoff's yes.** Railway's Postgres
  backups and point-in-time recovery are not on every plan. Until they
  are turned on, **there are no backups**, and production must not take
  real users (release checklist). On 2026-12-20 the owner decided to
  wait until more people use Warmly. When they are turned on: daily and weekly
  schedules only. The **monthly schedule stays off**, because it keeps a
  backup for longer than the PRD's 30-day rolling retention (§9
  [OPS-001..010], AC-25), and an older backup is one more copy that
  deleted ciphertext can come back from. No `pg_dump` job is added: it
  would put a copy of every row somewhere else. Restoring and verifying a
  backup is still issue 65's work.
- **What Railway holds.** Postgres stores only ciphertext and the
  metadata the API needs (owner IDs, device keys' public halves,
  revisions, timestamps). Railway's disk encryption and the TLS of its
  edge are Railway's claims, not checked here. The release step
  connected with `sslmode=require` on Railway's private network on the
  first deploy (2026-12-12), so that connection is encrypted; `require`
  does not check whose certificate the server shows. If the server ever
  offers no TLS, the release step fails and nothing deploys.
- **Railway's builder has to be told the Website is the Node app.**
  Railway builds the Website with Railpack, which picks one language for
  a repository and tries Python before Node; this repository's root holds
  both, and the first deploy built the API's packages and failed.
  `deploy/website/railpack.json` names the Node provider and the service
  variable `RAILPACK_CONFIG_FILE` points Railpack at it (the
  [runbook](../runbooks/railway.md#warmly-web) has the detail).
- **No edge rate limiting.** Railway offers none in front of the API.
  The API's own limits per account and per device still apply; an
  unauthenticated flood reaches the process. Recorded in the threat
  model as an open risk.
- **Rollback is a redeploy** of an earlier deployment in Railway. Its
  pre-deploy step runs again and applies nothing new; a migration is
  never undone. That is safe only while migrations stay
  expand-then-contract (PRD §10).
