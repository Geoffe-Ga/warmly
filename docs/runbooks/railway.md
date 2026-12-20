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

`0.0.0.0` means every network interface of the container. That is right
on Railway, where the only way in is Railway's public proxy, which ends
TLS and passes the request on. The image is not meant to be run directly
on a network you do not trust: it serves plain HTTP and expects something
in front of it to provide TLS. What the API can and cannot know about a
caller behind that proxy is in
[ADR-0020](../adr/0020-host-warmly-on-railway.md), under Consequences.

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
  refuses to start if either is still set. That protects the running
  server, not the dashboard: the pre-deploy container and the server
  share one set of variables, so **anyone who can open this project in
  Railway can read the database owner's URL** and the login password
  there. Keep the project's members to the people who may hold that. Who
  they are is in Railway (the project's Settings, Members) and is not
  recorded here. Whether Railway can give a variable to the pre-deploy
  step alone has not been checked; if it can, move these two there.

  On your own machine the same refusal applies: with either variable
  exported in a shell, anything that imports `warmly.main` stops with
  `SettingsError`, pytest's collection included. Unset them (`unset
  WARMLY_MIGRATION_DATABASE_URL WARMLY_API_LOGIN_PASSWORD`) after running
  the release step by hand.

  If the release step reaches the database and fails there, the deploy log
  gets the database driver's own error. For a failed connection that names
  the host, the port and the user, and not the password
  (`tests/deploy/test_release_settings.py` holds a case). Treat the deploy
  log as something only the project's members read.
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
| Builder | Railpack, told to build the Node app by the variable `RAILPACK_CONFIG_FILE` below |
| Build command | empty (Railpack runs the install command set below, `npm ci`, then `npm run build`, which type-checks, builds and checks the artefact) |
| Output directory | `dist`, from the variable `RAILPACK_SPA_OUTPUT_DIR` below |
| Fallback file | `index.html`: Railpack's own rule for a single-page app, with nothing to set |
| Public networking | Custom domain `warmly.geoffe-gallinger.com` |

| Variable | Value |
| --- | --- |
| `VITE_API_ORIGIN` | `https://api.warmly.geoffe-gallinger.com` |
| `VITE_CREEKMASONS_ACCOUNT_URL` | `https://auth.geoffe-gallinger.com` |
| `VITE_CLERK_FRONTEND_API` | `https://clerk.geoffe-gallinger.com` |
| `VITE_CLERK_PUBLISHABLE_KEY` | the Production instance's `pk_live_…` key, from the Clerk dashboard |
| `RAILPACK_NODE_VERSION` | `24` (the version CI uses) |
| `RAILPACK_CONFIG_FILE` | `deploy/website/railpack.json` |
| `RAILPACK_SPA_OUTPUT_DIR` | `dist` |
| `RAILPACK_NODE_NPM_INSTALL` | `npm ci` |

Every `VITE_` value is built into the app and readable by anyone. The
publishable key is public by design; **never put a Clerk secret key
(`sk_…`) or any password here.**

**`RAILPACK_CONFIG_FILE`** is needed because Railpack picks one language
for a repository and tries Python before Node. The root holds both
(`requirements.txt` for the API, `package.json` for the app), so left alone
Railpack installs the API's Python packages and never runs `npm run build`:
the first deploy failed that way. The file names the Node provider and
nothing else. If the path is wrong the build stops; it does not fall back.
**`RAILPACK_SPA_OUTPUT_DIR`** is the folder Railway publishes, and setting
it also makes Railpack treat the app as a single-page app whatever else it
detects.

**`RAILPACK_NODE_NPM_INSTALL`** makes Railpack install the app's packages
with `npm ci`, as CI does, where its own choice is `npm install`. `npm ci`
installs exactly the versions `package-lock.json` names and stops if that
file disagrees with `package.json`, so a deploy cannot be built from
packages CI never tested. The owner said yes to this setting on
2026-12-20. A test holds the value to CI's install command.

Railway gives a Website an address of its own as well
(`warmly-web-production.up.railway.app`). It is not the app's origin: Clerk
and the API's CORS name only the custom domain, so nobody can sign in
there. It cannot be removed: Railway refuses, because a Website must keep
a Railway domain. What Railway sends from that address has not been looked
at.

The build writes `dist/_headers` with the Content Security Policy and the
other security headers from `config/security-headers.ts`. Railway's Website
reads that file and sends those headers on every path
([seen on the first deploys](#what-the-first-deploys-showed)); the smoke
check fails if it ever stops.
The build fails, and nothing is published, if
the policy lacks `frame-ancestors 'none'`, does not name
`VITE_API_ORIGIN` in `connect-src`, or the output holds source maps or
test doubles. The service worker never answers `/.well-known/` or a path
that looks like a file with the app.

## Creating it, in order

1. **Project.** New empty project, named `warmly`. Its one environment is
   `production`.
2. **Postgres.** Add Railway's PostgreSQL. Name the service `Postgres`.
   Remove any TCP proxy, and every backup schedule the template turns on
   ([Backups](#backups)).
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

How long it can take: each of its six checks is tried up to 10 times, 6
seconds apart (`SMOKE_ATTEMPTS`, `SMOKE_DELAY_SECONDS`), so that a deploy
still starting is not called a failure. A deploy that is up answers in
seconds. One that is down takes several minutes to report: about five
when requests fail at once, longer when they time out.

No shared cache sits in front of the API. Its answers to the app's origin
carry `Vary: Origin`, so that a cache which did sit there would not give
one origin's answer to another. If a cache or CDN is ever put in front of
the API, it must honour `Vary: Origin` and must not cache answers to
requests that carry `Authorization`.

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

The same rule covers a release step that fails part way. Migrations and
the login role are two steps, not one transaction: if the step fails
after its migrations are applied, Railway does not start the new
deployment, and the **previous deployment keeps serving against the newer
schema**. Expand-then-contract is what makes that safe. Fix the cause and
deploy again: both steps can be run again.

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

**There are none.** Railway's Postgres backups and point-in-time recovery
need the Pro plan, which costs money (20 dollars a month at the least,
where the current plan is 5, as Railway's pricing page said on
2026-12-20). The owner decided on 2026-12-20 to wait until more people use
Warmly. Until then, if this database is lost, the server's copy of every
journal is lost with it, and only a device that still holds its records
can send them again.

If the owner later decides to buy Pro:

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

## What the first deploys showed

The project was created on 2026-12-12. The deploys that day, of commits
`d23f36c` and `6875c6c`, showed what follows. It is what was seen on that
day, not a promise: a version number, a server name or a header that
Railway chooses can change without notice.

- `sslmode=require` connects on Railway's private network. Railway's
  Postgres (18.7; the tests run on 16) makes its own certificate, and the
  pre-deploy step applied all nine migrations over it.
- `secret()` takes the alphabet argument. Railway replaces the expression
  with a value when the variable is saved, so the password stays the same
  from deploy to deploy until someone saves a new expression. The second
  deploy applied no migrations and the API could use its database again.
- The API's image builds from `deploy/api/Dockerfile`, its pre-deploy step
  made the login role, and Railway's healthcheck on `/v1/ready` passed.
- The API answers on its custom domain with no target port set on it (it
  listens on 8080).
- Railpack takes this repository for a Python app: the Website's first
  build installed the API's packages and failed, and nothing was
  published. That is why `RAILPACK_CONFIG_FILE` exists. Given
  `deploy/website/railpack.json`, Railpack builds the Website with Node 24
  (24.22.3 that day), installs the development dependencies
  `npm run build` needs, and the artefact check runs and passes.
- Railway publishes the files in `dist` to its own edge and serves them
  from there (`server: railway-hikari`). Railpack's web server is built
  into the image but is not what answers, so what it would or would not
  do with `_headers` does not matter.
- The Website sends the headers in `_headers` on every path tried: the
  root, a deep link, the service worker, the manifest and a path with no
  file. `/_headers` itself is not served: like any path with no file, it
  gets `index.html` with status 200.
- Every response from the Website carries
  `cache-control: public, max-age=0, must-revalidate, s-maxage=31536000`:
  a browser asks again each time, and Railway's edge keeps its own copy.
- The smoke check passed against both custom domains, once the DNS
  records existed and Railway had issued both certificates.

The deploy of commit `f2bf254` on 2026-12-18 changed the app's files and
its headers. Railway's edge served the new build: 21 minutes after the
merge, with the checks on `main` run in between, the root sent the new
Content Security Policy and named a new script, and that script held the
new code. How soon after the deploy itself the edge changed over was not
measured.

Still to see or do:

- how soon Railway's edge serves a new build's files. Compare the `etag`
  of `/` just before a deploy and just after it;
- whether to send Railway's own address for the Website to the custom
  domain. Railway refused to remove it ("A Website needs a Railway
  domain"), so a copy of the app that nobody can sign in to stays
  reachable there ([`warmly-web`](#warmly-web));
- backups ([above](#backups)), and a rollback, which has not been tried.
