# Environments: development and production

How Warmly is hosted, every setting the deploy reads and where it is
kept, and the one-time steps a person takes to set it up. The decisions
behind this page are in [ADR-0011](../adr/0011-hosting-and-environments.md).

A person does every step on this page. An agent must not create accounts,
projects or tokens, must never be given a secret listed here, and must
not change DNS.

## What runs where

| | Development | Production |
| --- | --- | --- |
| Address | `https://dev.warmly.geoffe-gallinger.com` | `https://warmly.geoffe-gallinger.com` |
| App | Cloudflare Pages project `warmly-dev` | Cloudflare Pages project `warmly` |
| API | Fly.io app `warmly-api-dev` | Fly.io app `warmly-api` |
| Accounts and data | Supabase project `warmly-dev` | Supabase project `warmly-prod` |
| Sign-up | Open | Invite-only |
| Deployed | On every merge to main that CI passes | Only when `production_enabled` is `true`, after development and the Release Gate pass |

The names are suggestions. If you choose others, use them consistently in
the settings below.

The app calls the API at its own address: `/v1/*` on the app's origin is
passed by a Pages Function to the Fly app. Both environments run the API
with `WARMLY_ENV=production`, so each refuses unsafe settings.

## The pipeline

`.github/workflows/deploy.yml` runs after CI finishes on main, or by hand
from the Actions tab (**Deploy → Run workflow**, on `main`).

1. **Plan.** Deploys only a push to main in this repository whose CI
   succeeded, or a run started by hand on main.
2. **Build the API image** once. Both environments release this image.
3. **Development**: migrate its database, release the API, build and check
   the app, publish it, then smoke check
   `https://dev.warmly.geoffe-gallinger.com`.
4. **Release Gate** for the same commit (only if production is on).
5. **Production**: the same steps as development.
6. **Rollback or halt**: if a production step fails, the run fails and
   nothing more changes (automatic rollback is #64). It runs only for
   production: a failed development deploy already stops the run before
   the gate, so production never starts.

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
| `production_enabled` | `true` lets the pipeline deploy to production. Unset or any other value: production is off. Leave it unset until development has deployed and passed its smoke check. |

### GitHub: environment `development` and environment `production`

Settings → Environments → the environment. Each name below is set in
**both** environments, each with that environment's own value.

| Name | Kind | Service | Value comes from |
| --- | --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | **secret** | Cloudflare | A token with only *Account → Cloudflare Pages → Edit* on the owner's account (step 4) |
| `CLOUDFLARE_ACCOUNT_ID` | variable | Cloudflare | The account ID shown in the dashboard |
| `CLOUDFLARE_PAGES_PROJECT` | variable | Cloudflare | `warmly-dev` or `warmly` |
| `FLY_API_TOKEN` | **secret** | Fly.io | A deploy token for that environment's app only (step 3) |
| `FLY_APP` | variable | Fly.io | `warmly-api-dev` or `warmly-api` |
| `WARMLY_ORIGIN` | variable | Warmly | `https://dev.warmly.geoffe-gallinger.com` or `https://warmly.geoffe-gallinger.com` (no trailing slash) |
| `WARMLY_MIGRATION_DATABASE_URL` | **secret** | Supabase | The **session pooler** connection string for the `postgres` user, ending `?sslmode=require` (step 1) |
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

Set on each Fly app, never in GitHub.

| Name | App | Value |
| --- | --- | --- |
| `WARMLY_DATABASE_URL` | `warmly-api-dev`, `warmly-api` | The session pooler connection string for the API's login role (`warmly_api_login.<project ref>` as the user), ending `?sslmode=require` (step 2) |

`WARMLY_ENV=production` is set in the image and in `deploy/fly/*.toml`.
`WARMLY_AUTH_ISSUER` and the optional Clerk settings are passed by the
deploy.

### Cloudflare Pages: project variable

Set on each Pages project: Settings → Variables and Secrets →
**Production**.

| Name | Project | Value |
| --- | --- | --- |
| `WARMLY_API_UPSTREAM` | `warmly-dev`, `warmly` | `https://warmly-api-dev.fly.dev` or `https://warmly-api.fly.dev` (no trailing slash) |

A change here applies to the next deployment, not the current one.

## One-time setup

Do these in order. Development first; production when you are ready.

### 1. Supabase projects

Create two projects, `warmly-dev` and `warmly-prod`, in the same region
(`us-west-1` pairs with Fly.io's `sjc`; if you pick another region, pick
the nearest Fly region and change `primary_region` in both
`deploy/fly/*.toml`). Save each database password in your password
manager.

In **each** project:

1. Authentication → Sign In / Providers → Email: keep **Confirm email** on.
2. Authentication → JWT Keys (Signing Keys): create an asymmetric key
   (ECC P-256, which is ES256, or RSA) and rotate to it, so tokens are no
   longer signed with the shared secret. The API accepts only ES256 and
   RS256 ([authentication](../security/authentication.md)).
3. Authentication → URL Configuration:
   - **Site URL**: the environment's address.
   - **Redirect URLs**: add exactly
     `https://dev.warmly.geoffe-gallinger.com/welcome/verify` and
     `https://dev.warmly.geoffe-gallinger.com/sign-in/new-password` for
     development, and the same two paths on
     `https://warmly.geoffe-gallinger.com` for production.
4. Project Settings → API Keys: copy the **publishable** key
   (`sb_publishable_...`) and the project URL. Do not copy the secret key
   anywhere.
5. Connect → **Session pooler**: copy the connection string for the
   `postgres` user (the host differs by project; copy it, do not compose
   it). Add `?sslmode=require` at the end. That is
   `WARMLY_MIGRATION_DATABASE_URL`.

In **production only**:

6. Authentication → Sign In / Providers: turn **Allow new users to sign
   up** off. To let someone in, use Authentication → Users → **Invite
   user**. This invite flow has not been tried against a live project
   (#78); check it with your own second address before inviting anyone.
7. Authentication → Emails → SMTP Settings: set up your own mail
   provider before inviting anyone. Supabase's built-in sender is for
   testing, is heavily rate-limited and may only deliver to your own
   team's addresses ([custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp)).
8. Move the organization to the **Pro** plan before real users: the Free
   plan has no backups (ADR-0012, #65).

A Free-plan project pauses after a week without use. If the development
smoke check fails with `/v1/ready` not ready, restore the project from
the dashboard and run the deploy again.

### 2. The API's database login (each project, before its first deploy)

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

### 3. Fly.io apps

Pick the organization for Warmly (your call: the existing one, or a new
one so Warmly's billing and tokens are separate). Then, with `flyctl`
signed in as you:

```bash
fly apps create warmly-api-dev --org <org>
fly apps create warmly-api --org <org>

fly secrets set --stage --app warmly-api-dev WARMLY_DATABASE_URL='<development login URL>'
fly secrets set --stage --app warmly-api WARMLY_DATABASE_URL='<production login URL>'

fly tokens create deploy --app warmly-api-dev --expiry 2160h
fly tokens create deploy --app warmly-api --expiry 2160h
```

Each token can deploy only its own app. Put each in its environment's
`FLY_API_TOKEN`. `--expiry 2160h` is 90 days; put a reminder in your
calendar to make new ones. Type the secret values at the prompt or paste
them; do not save them in a file in the repository.

### 4. Cloudflare Pages projects and domains

With `wrangler` signed in as you:

```bash
npx wrangler pages project create warmly-dev --production-branch=main
npx wrangler pages project create warmly --production-branch=main
```

Then in the dashboard (Workers & Pages → the project):

1. Custom domains → **Set up a custom domain**:
   `dev.warmly.geoffe-gallinger.com` on `warmly-dev`,
   `warmly.geoffe-gallinger.com` on `warmly`. Cloudflare adds the DNS
   record because the zone is in the same account.
2. Settings → Variables and Secrets → Production: add
   `WARMLY_API_UPSTREAM` (see above).

Create the API token: My Profile → API Tokens → **Create Custom Token**.
Permissions: *Account → Cloudflare Pages → Edit*, and nothing else.
Account Resources: *Include → your account*. Optionally an expiry date.
Copy the account ID from the dashboard's account home.

### 5. GitHub environments

Settings → Environments → **New environment**, once for `development` and
once for `production`. In each:

1. Deployment branches and tags → **Selected branches and tags** → add
   `main`. No other branch can then read its secrets.
2. Do not add required reviewers: the PRD allows no routine human
   approval (§10). The Release Gate and `production_enabled` are the
   controls.
3. Add the secrets and variables from the table above.

### 6. First development deploy

Actions → **Deploy** → Run workflow → `main`. Watch for:

- **Migrate the database**: applies the migrations to `warmly-dev`.
- **Release the API**, **Publish the app**, then **Smoke check
  (development)**.

Then open `https://dev.warmly.geoffe-gallinger.com`, create an account,
confirm it from the email, and run the
[sign-in smoke test](sign-in-smoke-test.md) against `warmly-dev`.

### 7. Turning production on

When development has deployed cleanly and the production steps above are
done, set the repository variable `production_enabled` to `true`, then
run **Deploy** by hand once. From then on every merge to main that passes
CI goes to development and then, if the Release Gate passes, to
production.

To switch production off again, delete the variable or set it to
anything else. A run already past the plan still stops at the next
`check-target.sh`.

## When a production deploy fails

The run fails and the **Rollback or halt** job says so. Nothing is
rolled back automatically yet (#64). Check which step failed:

- **Release Gate**: a required check did not pass for that commit. Fix it
  on main; nothing in production changed.
- **Migrate the database**: the database may be partly migrated. Each
  migration runs in its own transaction, so a failed one left no trace,
  but earlier ones in the same run stay. Do not roll the API back past a
  migration it needs. Fix forward.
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
- **API login**: `ALTER ROLE warmly_api_login PASSWORD '<new>'`, then
  `fly secrets set --app <app> WARMLY_DATABASE_URL='<new URL>'`, which
  restarts the API.
