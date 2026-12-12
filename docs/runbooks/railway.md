# Running Warmly on Railway

How Warmly's production runs on Railway ([ADR-0020](../adr/0020-host-warmly-on-railway.md)):
every setting and variable, the order to create them in, the domains, the
check after a deploy, rollback, rotating the API's database password, and
turning on backups.

An agent creates the project through Railway's API, because Geoff asked for
that on 2026-12-12. Every setting it makes is one listed here, so each step
can also be done, or checked, by hand in Railway's dashboard. After that an
agent changes the project only when Geoff has said so for that change, and
anything that costs money (moving to Pro, [backups](#backups)) waits for
its own yes. The API token is given to the agent's session and nowhere
else: nothing in this repository holds one, and it is never printed, logged
or put in a message.

## What runs where

| Service | What it is | Address |
| --- | --- | --- |
| `Postgres` | Railway's PostgreSQL | private network only: `postgres.railway.internal` |
| `warmly-api` | The FastAPI API, built from `deploy/api/Dockerfile` | `https://api.warmly.geoffe-gallinger.com` |
| `warmly-web` | A static Website serving the PWA's `dist/` | `https://warmly.geoffe-gallinger.com` |

The service name `Postgres` matters: the API's variables refer to it as
`${{Postgres.…}}`. If it has another name, use that name in every
reference.

## Settings and variables

Values in `code` are typed exactly as shown. `${{…}}` is Railway's
reference syntax: Railway fills it in, and nobody copies a password.

### `Postgres`

| Setting | Value |
| --- | --- |
| Template | PostgreSQL (Railway's own) |
| Service name | `Postgres` |
| Public networking | None. If Settings → Networking shows a TCP proxy, remove it: nothing outside the project needs the database. |
| Variables | Railway's own (`PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`, `DATABASE_URL`). Change none. |
| Backups | Off until the project is on Pro and Geoff says yes ([Backups](#backups)). |

### `warmly-api`

| Setting | Value |
| --- | --- |
| Source | GitHub repository `Geoffe-Ga/warmly`, branch `main` |
| Root directory | empty (the repository root) |
| Wait for CI | On |
| Builder | Dockerfile, chosen by the variable `RAILWAY_DOCKERFILE_PATH` below |
| Pre-deploy command | `python -m warmly.db.release` |
| Start command | empty (the image's own: `python -m warmly.entrypoint`) |
| Healthcheck path | `/v1/ready` |
| Replicas | 1 |
| Serverless (sleep when idle) | Off |
| Public networking | Custom domain `api.warmly.geoffe-gallinger.com` on the port Railway gives the service (it sets `PORT`, and the API listens on it) |

| Variable | Value |
| --- | --- |
| `RAILWAY_DOCKERFILE_PATH` | `deploy/api/Dockerfile` |
| `WARMLY_API_LOGIN_PASSWORD` | `${{ secret(32, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789") }}` |
| `WARMLY_MIGRATION_DATABASE_URL` | `${{Postgres.DATABASE_URL}}?sslmode=require` |
| `WARMLY_DATABASE_URL` | `postgresql://warmly_api_login:${{WARMLY_API_LOGIN_PASSWORD}}@${{Postgres.PGHOST}}:${{Postgres.PGPORT}}/${{Postgres.PGDATABASE}}?sslmode=require` |
| `WARMLY_APP_ORIGIN` | `https://warmly.geoffe-gallinger.com` |
| `WARMLY_CLERK_ISSUER` | `https://clerk.geoffe-gallinger.com` |
| `WARMLY_CLERK_AUTHORIZED_PARTIES` | `https://warmly.geoffe-gallinger.com` |
| `WARMLY_CLERK_REQUIRED_FEATURE` | `warmly` (the default; set it to make it visible) |

Set by the image, not here: `WARMLY_ENV=production`, `WARMLY_HOST=0.0.0.0`,
`WARMLY_PORT=8080` (used only if `PORT` is missing). The API listens on
IPv4 only, so it is not reachable over Railway's private network; nothing
needs that, because the browser calls it through its public domain.

Why each one is the way it is:

- **`WARMLY_API_LOGIN_PASSWORD`** must be 32 to 128 letters and digits;
  the release step refuses anything else, so the password never needs
  quoting inside `WARMLY_DATABASE_URL`. The alphabet argument to
  `secret()` has not been tried; if Railway rejects it, use
  `${{ secret(32) }}` and check the first deploy's pre-deploy log. If the
  release step refuses the value, it says so without printing it.
- **`WARMLY_MIGRATION_DATABASE_URL`** is the database owner's URL. Only
  the pre-deploy step reads it. Railway's `DATABASE_URL` has no `sslmode`,
  and in production every database URL must say `require`, `verify-ca`
  or `verify-full`, so `?sslmode=require` is added.
- **`WARMLY_DATABASE_URL`** is the API's own connection, as
  `warmly_api_login`, which can do nothing but what the `warmly_api` role
  may, under row-level security. The release step checks that this URL
  names that role with that password before it changes anything.
- **The two release variables are present in the API's service** because
  Railway gives the pre-deploy container the service's variables. The
  API's entrypoint removes both before the server starts, and the server
  refuses to start if either is still set.
- **`WARMLY_APP_ORIGIN`** is the one origin whose pages may read the
  API's answers. It must also be in `WARMLY_CLERK_AUTHORIZED_PARTIES`, or
  the API does not start.

### `warmly-web`

| Setting | Value |
| --- | --- |
| Service type | Website |
| Source | GitHub repository `Geoffe-Ga/warmly`, branch `main` |
| Root directory | empty (the repository root) |
| Wait for CI | On |
| Builder | Railpack |
| Build command | empty (Railpack runs `npm run build`, which type-checks, builds and checks the artefact) |
| Output directory | `dist` |
| Fallback file | `index.html` |
| Public networking | Custom domain `warmly.geoffe-gallinger.com` |

| Variable | Value |
| --- | --- |
| `VITE_API_ORIGIN` | `https://api.warmly.geoffe-gallinger.com` |
| `VITE_CREEKMASONS_ACCOUNT_URL` | `https://auth.geoffe-gallinger.com` |
| `VITE_CLERK_FRONTEND_API` | `https://clerk.geoffe-gallinger.com` |
| `VITE_CLERK_PUBLISHABLE_KEY` | the Production instance's `pk_live_…` key, from the Clerk dashboard |
| `RAILPACK_NODE_VERSION` | `24` (the version CI uses) |

Every `VITE_` value is built into the app and readable by anyone. The
publishable key is public by design; **never put a Clerk secret key
(`sk_…`) or any password here.**

The build writes `dist/_headers` with the Content Security Policy and the
other security headers from `config/security-headers.ts`, and the Website
serves them on every path. The build fails, and nothing is published, if
the policy lacks `frame-ancestors 'none'`, does not name
`VITE_API_ORIGIN` in `connect-src`, or the output holds source maps or
test doubles. The service worker never answers `/.well-known/` or a path
that looks like a file with the app.

## Creating it, in order

1. **Project.** New empty project, named `warmly`. Its one environment is
   `production`.
2. **Postgres.** Add Railway's PostgreSQL. Name the service `Postgres`.
   Remove any TCP proxy.
3. **API.** Add a service from the GitHub repository. Before its first
   deploy finishes, set every setting and variable in the
   [`warmly-api` table](#warmly-api). A deploy that starts before the
   variables are set fails in its pre-deploy step and serves nothing;
   redeploy once they are set.
4. **API domain.** Add the custom domain `api.warmly.geoffe-gallinger.com`
   and create the two DNS records Railway shows: a `CNAME` for `api.warmly`
   and a `TXT` record that proves the domain is yours. Wait until Railway
   shows the certificate as issued.
5. **Website.** Add a Website service from the same repository, with the
   [`warmly-web` table](#warmly-web).
6. **App domain.** Add `warmly.geoffe-gallinger.com` the same way: its
   `CNAME` and `TXT` records, then wait for the certificate.
7. **Check.** Run the smoke check (next section).
8. **Clerk.** Work through the authentication items of the
   [release checklist](../release-checklist.md) against the deployed app.

## After every deploy: the smoke check

```bash
scripts/smoke.sh https://warmly.geoffe-gallinger.com https://api.warmly.geoffe-gallinger.com
```

It needs only `curl`, signs in as nobody and changes nothing. It checks:

- `GET /v1/health` and `GET /v1/ready` on the API answer 200;
- the app's root and a deep link (`/journal`) answer 200 with the
  Content Security Policy (`frame-ancestors 'none'`, and `connect-src`
  naming the API), HSTS and `nosniff`;
- a CORS preflight from the app's origin is allowed for exactly that
  origin;
- a preflight from any other origin gets no allow headers.

Exit 0 means all passed, 1 that a check failed (each failure is named),
2 that it could not run, 64 wrong arguments. Railway's own healthcheck
(`/v1/ready`) already holds a deploy back until the API can use its
database; the smoke check adds what Railway cannot see.

## Rollback

In the service's Deployments list, pick the last good deployment and
redeploy it. For the API the pre-deploy step runs again: it applies no
migration the older image does not know, and it never undoes one.

That is safe only while migrations are **expand, then contract**: a
migration adds what the new code needs without breaking the old code,
and what the old code needed is removed only in a later release, once no
deployment running it remains. If a release cannot be rolled back that
way, stop deploying, keep the data, and fix forward (PRD §10). Never
restore a backup to undo a release.

## Rotating the API's database password

1. In `warmly-api`'s variables, replace `WARMLY_API_LOGIN_PASSWORD` with a
   fresh `${{ secret(32, "…") }}` (the same expression as above).
2. Deploy. The pre-deploy step sets the new password on
   `warmly_api_login`, and the new API connects with it. The old
   deployment's open connections keep working until it stops.

Nobody sees the password at any step. To rotate the database owner's
password, use Railway's own option on the `Postgres` service; the
references in `warmly-api` follow it on the next deploy.

## Backups

**There are none until this section is done.** Railway's Postgres backups
and point-in-time recovery need the Pro plan, which costs money, so they
wait for Geoff's yes.

When he says yes:

1. Move the project to Pro.
2. On the `Postgres` service's Backups tab, turn on the **daily** and
   **weekly** schedules. Leave **monthly** off: it keeps a backup longer
   than the PRD's 30-day retention (§9), and an older backup is one more
   place deleted ciphertext could come back from.
3. Turn on point-in-time recovery if the plan offers it, and note its
   window here.
4. Restoring is not written yet: it must go to a separate target first
   and replay the deletion ledger before anything is cut over (PRD §9,
   issue 65).

## What has not been checked

None of this has run against Railway yet. Before real users, check:

- that `sslmode=require` connects on Railway's private network (if the
  server offers no TLS, the pre-deploy step fails and nothing deploys);
- that `secret()` takes the alphabet argument and keeps its value from
  one deploy to the next: after a second deploy, `/v1/ready` must still
  answer 200;
- that Railpack builds the Website with Node 24, installs the development
  dependencies `npm run build` needs, and has `bash` for the artefact
  check (if not, the build fails; nothing wrong is published);
- that the Website serves `_headers` on the fallback page, which the
  smoke check's deep-link check shows.
