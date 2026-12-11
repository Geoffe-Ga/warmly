# Environments: production

How Warmly is hosted, every setting the deploy reads and where it is
kept, and the one-time steps a person takes to set it up. The decisions
behind this page are in [ADR-0011](../adr/0011-hosting-and-environments.md).

Warmly has one environment, production, for now (ADR-0011, amended
2026-12-11): two people use it, so there is no development deploy. The
Clerk development instance stays, for local sign-in work and because
production is cloned from it.

A person does every step on this page. An agent must not create accounts,
projects or tokens, must never be given a secret listed here, and must
not change DNS.

## What runs where

| | Production |
| --- | --- |
| Address | `https://warmly.geoffe-gallinger.com` |
| App | Cloudflare Pages project `warmly` |
| API | Fly.io app `warmly-api` |
| Accounts and data | Supabase project `warmly-prod` (Free plan) |
| Sign-up | Invite-only |
| Deployed | On every merge to main that CI passes, once `production_enabled` is `true` and the Release Gate passes |
| Backups | Encrypted, before every migration, kept 90 days ("Backups" below) |

The names are suggestions. If you choose others, use them consistently in
the settings below.

The app calls the API at its own address: `/v1/*` on the app's origin is
passed by a Pages Function to the Fly app. The API runs with
`WARMLY_ENV=production`, so it refuses unsafe settings.

## The pipeline

`.github/workflows/deploy.yml` runs after CI finishes on main, or by hand
from the Actions tab (**Deploy → Run workflow**, on `main`).

1. **Plan.** Deploys only a push to main in this repository whose CI
   succeeded, or a run started by hand on main, and only while
   `production_enabled` is `true`. Otherwise the run ends here.
2. **Build the API image** and, alongside it, the **Release Gate** for the
   same commit.
3. **Production**: back up the database, keep the backup, migrate the
   database, release the API, build and check the app, publish it, then
   smoke check `https://warmly.geoffe-gallinger.com`.
4. **Rollback or halt**: if a step fails, the run fails and nothing more
   changes (automatic rollback is #64).

**Migrations run before the API is released, and the two are not one
step.** If the release fails after a migration, the database is ahead of
the API that is still running. So every migration must work with the
release before it: add first (a new column, table or index the old API
ignores), switch the API over in a later release, and only then remove
what is no longer read. Never rename or drop something the running
release still uses in the same change. The rollback rule in #64 builds on
this.

Every pull request also builds the API image (CI job **API Image (Docker
build)**, a required check), so the first build is never the one main
deploys.

The smoke check (`scripts/smoke.sh`) asks `/v1/health` and `/v1/ready`
for a good answer and checks that `/` carries the security headers. It is
given no secret.

## Every setting, by name

No value is written here. Secrets are marked **secret**; everything else
is a plain variable. Public values (a publishable key, a project URL) are
variables so they appear in logs and can be checked.

### GitHub: repository variable

Settings → Secrets and variables → Actions → **Variables** → Repository.

| Name | Meaning |
| --- | --- |
| `production_enabled` | `true` lets the pipeline deploy to production. Unset or any other value: nothing is deployed. Leave it unset until every step of the one-time setup is done. |

### GitHub: environment `production`

Settings → Environments → `production`.

| Name | Kind | Service | Value comes from |
| --- | --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | **secret** | Cloudflare | A token with only *Account → Cloudflare Pages → Edit* on the owner's account (step 4) |
| `CLOUDFLARE_ACCOUNT_ID` | variable | Cloudflare | The account ID shown in the dashboard |
| `CLOUDFLARE_PAGES_PROJECT` | variable | Cloudflare | `warmly` |
| `FLY_API_TOKEN` | **secret** | Fly.io | A deploy token for `warmly-api` only (step 3) |
| `FLY_APP` | variable | Fly.io | `warmly-api` |
| `WARMLY_ORIGIN` | variable | Warmly | `https://warmly.geoffe-gallinger.com` (no trailing slash) |
| `WARMLY_MIGRATION_DATABASE_URL` | **secret** | Supabase | The **session pooler** connection string for the `postgres` user, ending `?sslmode=require` (step 1) |
| `WARMLY_BACKUP_PASSPHRASE` | **secret** | Warmly | A new random passphrase of at least 32 characters, also saved in your password manager. Every backup is encrypted with it and cannot be read without it (step 5) |
| `WARMLY_AUTH_ISSUER` | variable | Supabase | `<project URL>/auth/v1` |
| `VITE_SUPABASE_URL` | variable | Supabase | The project URL, `https://<project ref>.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | variable | Supabase | The publishable key, starting `sb_publishable_`. Never the secret or service-role key |
| `VITE_CLERK_FRONTEND_API` | variable, optional | Clerk | Added by the Creekmasons sign-in PR. Unset: that sign-in is off |
| `VITE_CLERK_PUBLISHABLE_KEY` | variable, optional | Clerk | Added by the Creekmasons sign-in PR. The Production instance's publishable key, starting `pk_live_` (public, never the secret key). Unset: off |
| `VITE_CREEKMASONS_ACCOUNT_URL` | variable, optional | Creekmasons | Added by the Creekmasons sign-in PR. Unset: off |
| `WARMLY_CLERK_ISSUER` | variable, optional | Clerk | Added by the Creekmasons sign-in PR. Unset: off |
| `WARMLY_CLERK_AUTHORIZED_PARTIES` | variable, optional | Clerk | Added by the Creekmasons sign-in PR. Unset: off |
| `WARMLY_CLERK_REQUIRED_FEATURE` | variable, optional | Clerk | Added by the Creekmasons sign-in PR. Unset: off |

`WARMLY_ORIGIN` is also passed to the app as `VITE_API_ORIGIN`, because
the app reaches the API through its own origin.

### Fly.io: app secret

Set on the Fly app, never in GitHub.

| Name | App | Value |
| --- | --- | --- |
| `WARMLY_DATABASE_URL` | `warmly-api` | The session pooler connection string for the API's login role (`warmly_api_login.<project ref>` as the user), ending `?sslmode=require` (step 2) |

`WARMLY_ENV=production` is set in the image and in `deploy/fly/production.toml`.
`WARMLY_AUTH_ISSUER` and the optional Clerk settings are passed by the
deploy.

### Cloudflare Pages: project variable

Set on the Pages project: Settings → Variables and Secrets →
**Production**.

| Name | Project | Value |
| --- | --- | --- |
| `WARMLY_API_UPSTREAM` | `warmly` | `https://warmly-api.fly.dev` (no trailing slash) |

A change here applies to the next deployment, not the current one.

## One-time setup

Do these in order.

### 1. Supabase project

Create one project, `warmly-prod` (`us-west-1` pairs with Fly.io's `sjc`;
if you pick another region, pick the nearest Fly region and change
`primary_region` in `deploy/fly/production.toml`). Save the database
password in your password manager.

In the project:

1. Authentication → Sign In / Providers → Email: keep **Confirm email** on.
2. Authentication → JWT Keys (Signing Keys): create an asymmetric key
   (ECC P-256, which is ES256, or RSA) and rotate to it, so tokens are no
   longer signed with the shared secret. The API accepts only ES256 and
   RS256 ([authentication](../security/authentication.md)).
3. Authentication → URL Configuration:
   - **Site URL**: `https://warmly.geoffe-gallinger.com`.
   - **Redirect URLs**: add exactly
     `https://warmly.geoffe-gallinger.com/welcome/verify` and
     `https://warmly.geoffe-gallinger.com/sign-in/new-password`.
4. Project Settings → API Keys: copy the **publishable** key
   (`sb_publishable_...`) and the project URL. Do not copy the secret key
   anywhere.
5. Connect → **Session pooler**: copy the connection string for the
   `postgres` user (the host differs by project; copy it, do not compose
   it). Add `?sslmode=require` at the end. That is
   `WARMLY_MIGRATION_DATABASE_URL`.

6. Optional, while sign-up is still open: run the hosted
   [sign-in smoke test](sign-in-smoke-test.md#run-it-against-a-hosted-project)
   against this project. It needs `http://localhost:4175/welcome/verify`
   and `http://localhost:4175/sign-in/new-password` added to the redirect
   URLs for the run. Afterwards remove those two, and delete the test
   accounts under Authentication → Users.
7. Authentication → Sign In / Providers: turn **Allow new users to sign
   up** off. To let someone in, use Authentication → Users → **Invite
   user**. This invite flow has not been tried against a live project
   (#78); check it with your own second address before inviting anyone.
8. Authentication → Emails → SMTP Settings: set up your own mail
   provider before inviting anyone. Supabase's built-in sender is for
   testing, is heavily rate-limited and may only deliver to your own
   team's addresses ([custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp)).
9. The project stays on the **Free** plan for now, which keeps no
   backups. The deploy backs up before every migration ("Backups"
   below). Before more people use Warmly, move to **Pro** or add
   scheduled backups (`docs/release-checklist.md`, AC-25).

A Free-plan project pauses after a week without use. If the smoke check
fails with `/v1/ready` not ready, restore the project from the dashboard
and run the deploy again.

### 2. The API's database login (before the first deploy)

In the project's SQL editor, run (choose a new, long password):

```sql
CREATE ROLE warmly_api NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
CREATE ROLE warmly_api_login LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS PASSWORD '<new password>';
GRANT warmly_api TO warmly_api_login;
```

The first statement makes the role the baseline migration would make,
with the same attributes; the migration accepts it already existing. The
login can do nothing until it switches to `warmly_api` ([ADR-0002](../adr/0002-backend-data-access.md)).

The API's connection string is the session pooler string from step 1.5
with the user changed to `warmly_api_login.<project ref>` and the
password changed to the new one. You set it on Fly in step 3.

### 3. Fly.io app

Pick the organization for Warmly (your call: the existing one, or a new
one so Warmly's billing and tokens are separate). Then, with `flyctl`
signed in as you:

```bash
fly apps create warmly-api --org <org>
fly secrets set --stage --app warmly-api WARMLY_DATABASE_URL='<login URL from step 2>'
fly tokens create deploy --app warmly-api --expiry 2160h
```

The token can deploy only this app. Put it in the environment's
`FLY_API_TOKEN`. `--expiry 2160h` is 90 days; put a reminder in your
calendar to make new ones. Type the secret values at the prompt or paste
them; do not save them in a file in the repository.

### 4. Cloudflare Pages project and domain

With `wrangler` signed in as you:

```bash
npx wrangler pages project create warmly --production-branch=main
```

Then in the dashboard (Workers & Pages → `warmly`):

1. Custom domains → **Set up a custom domain**:
   `warmly.geoffe-gallinger.com`. Cloudflare adds the DNS record because
   the zone is in the same account.
2. Settings → Variables and Secrets → Production: add
   `WARMLY_API_UPSTREAM` (see above).

Create the API token: My Profile → API Tokens → **Create Custom Token**.
Permissions: *Account → Cloudflare Pages → Edit*, and nothing else.
Account Resources: *Include → your account*. Optionally an expiry date.
Copy the account ID from the dashboard's account home.

### 5. GitHub environment

Settings → Environments → **New environment** → `production`. In it:

1. Deployment branches and tags → **Selected branches and tags** → add
   `main`. No other branch can then read its secrets.
2. Do not add required reviewers: the PRD allows no routine human
   approval (§10). The Release Gate and `production_enabled` are the
   controls.
3. Add the secrets and variables from the table above. For
   `WARMLY_BACKUP_PASSPHRASE`, let your password manager make a random
   one of 32 characters or more, save it there under "Warmly backups",
   and paste the same value into the secret.

### 6. Turning production on, and the first deploy

When the steps above are done, set the repository variable
`production_enabled` to `true`, then Actions → **Deploy** → Run workflow →
`main`. Watch for:

- **Back up the database, encrypted**: on the first run it says there is
  nothing to back up yet.
- **Migrate the database**: applies the migrations to `warmly-prod`.
- **Release the API**, **Publish the app**, then **Smoke check
  (production)**.

Then open `https://warmly.geoffe-gallinger.com` and sign in. From then on
every merge to main that passes CI and the Release Gate is deployed.

To switch production off again, delete the variable or set it to
anything else. A run already past the plan still stops at the next
`check-target.sh`.

## Backups

The Free plan keeps no backups, so every deploy backs up the database
before it migrates (`scripts/deploy/backup-database.sh`):

- It dumps the `warmly_private` schema, which holds every table the
  migrations create, with `pg_dump` from a pinned Postgres 17 image. The
  dump is checked with `pg_restore --list`, then encrypted with AES-256
  using `WARMLY_BACKUP_PASSPHRASE`.
- The encrypted file is kept on the run as the artifact
  `database-backup-production-<commit>-<attempt>` for 90 days. The
  repository is public, so its artifacts are too; only the encrypted file
  is ever kept.
- If the backup fails or cannot be kept, nothing is migrated and the
  deploy stops.
- It does not include accounts (Supabase's `auth` schema) and is not a
  daily backup. See `docs/release-checklist.md`.

### Restoring a backup

Do this from your own computer, with `gpg` and the Postgres 17 client
tools installed. Restoring replaces the data, so switch production off
first (`production_enabled`), so no deploy runs meanwhile.

1. Actions → **Deploy** → the run before the change you want to undo →
   Artifacts → download `database-backup-production-…` and unzip it.
2. Decrypt it; gpg asks for the passphrase from your password manager:

   ```bash
   gpg --output warmly.dump --decrypt warmly-<time>.dump.gpg
   ```

3. Check it, then put it back in place of the schema, in one
   transaction (if anything fails, nothing changes). Use the session
   pooler URL for the `postgres` user (the one in
   `WARMLY_MIGRATION_DATABASE_URL`), pasted at the prompt rather than
   saved:

   ```bash
   pg_restore --list warmly.dump
   read -rs WARMLY_DATABASE_URL && export WARMLY_DATABASE_URL
   { echo 'BEGIN;'
     echo 'DROP SCHEMA IF EXISTS warmly_private CASCADE;'
     pg_restore --no-owner --file=- warmly.dump
     echo 'COMMIT;'
   } | psql --no-psqlrc -v ON_ERROR_STOP=1 --dbname="$WARMLY_DATABASE_URL"
   ```

   The schema's tables, rows, row-level security policies and grants to
   the API's role come back as they were at the backup; anything a later
   migration added to the schema is gone.

4. Delete `warmly.dump`, and deploy the release that matches the
   restored schema (see "When a production deploy fails").

## When a production deploy fails

The run fails and the **Rollback or halt** job says so. Nothing is
rolled back automatically yet (#64). Check which step failed:

- **Release Gate**: a required check did not pass for that commit. Fix it
  on main; nothing in production changed.
- **Back up the database** or **Keep the backup**: nothing changed. Read
  the step's error, which names what is missing or failed, and run the
  deploy again.
- **Migrate the database**: the database may be partly migrated. Each
  migration runs in its own transaction, so a failed one left no trace,
  but earlier ones in the same run stay. Do not roll the API back past a
  migration it needs. Fix forward, or restore the backup taken just
  before ("Restoring a backup").
- **Release the API**: Fly keeps the previous release running if the new
  Machines fail their health check. To go back by hand:
  `fly releases --app warmly-api`, then
  `fly deploy --app warmly-api --config deploy/fly/production.toml --image registry.fly.io/warmly-api:<previous commit>`.
- **Publish the app** or **Smoke check**: in the Pages project,
  Deployments → the previous production deployment → **Rollback**.
- If the previous release cannot run against the migrated database, stop:
  switch production off, keep the data, and write down what happened
  without secrets (PRD §10).

## Rotating a secret

- **Cloudflare or Fly token**: make a new one, replace it in the GitHub
  environment, then delete the old one in Cloudflare or with
  `fly tokens revoke`.
- **Migration URL**: change the `postgres` password in Supabase, then
  update `WARMLY_MIGRATION_DATABASE_URL`.
- **Backup passphrase**: make a new one and replace it in your password
  manager and the GitHub secret. Keep the old one too, for as long as
  backups made with it are kept (90 days).
- **API login**: `ALTER ROLE warmly_api_login PASSWORD '<new>'`, then
  `fly secrets set --app <app> WARMLY_DATABASE_URL='<new URL>'`, which
  restarts the API.
