# The sign-in smoke test

Everywhere else in this repository the auth server is a stand-in. This is
the one place where the app's real auth client
(`src/auth/supabase-auth-client.ts`) and the API's real token check
(`warmly/auth/`) meet a real Supabase Auth server. It exists because what
the code assumes about that server was read from a library's source, not
seen (issue 78; PRD §2.1, §8, SEC-006).

It is not part of `./scripts/check-all.sh` or of CI: it needs a server.

## Run it against the local stack

Needs Docker and a PostgreSQL on this machine that the API can use
(`WARMLY_DATABASE_URL`, or the development database of the README). The
run adds Warmly's schema to that database, so the script refuses one that
is not on this machine.

```bash
./scripts/smoke-auth.sh
```

That starts a real auth server, a database for it and a mail catcher
(`supabase/local-auth/compose.yaml`), starts the API trusting that server,
runs the test, and stops and deletes all of it. Nothing needs a person:
the test reads each emailed link from the mail catcher. It takes under a
minute once the images are downloaded.

To keep the stack up and look around:

```bash
./scripts/auth-stack.sh up      # auth at http://127.0.0.1:54321/auth/v1
./scripts/auth-stack.sh down    # mail at http://127.0.0.1:54324
```

The stack's signing key and passwords are made new each time it starts
and are never written to a file. They are handed to the containers
through their environment, so `docker inspect` shows them while the stack
is up; they protect nothing but synthetic accounts. Its database holds
synthetic accounts and is deleted when it stops.

## Run it against a hosted project

A person creates the project. An agent must not, and must never be given
its secret key, its service-role key, its JWT secret or its database
password. The test uses none of them.

In the project's dashboard, once:

- Keep **Confirm email** on.
- Use an asymmetric JWT signing key (ES256 or RS256).
- Add `http://localhost:4175/welcome/verify` and
  `http://localhost:4175/sign-in/new-password` to the allowed redirect
  URLs.

Then:

```bash
export WARMLY_SMOKE_SUPABASE_URL=https://<project>.supabase.co
export WARMLY_SMOKE_PUBLISHABLE_KEY=<the publishable key>
export WARMLY_SMOKE_ADDRESS='you+{tag}@example.com'
./scripts/smoke-auth.sh --hosted
```

`WARMLY_SMOKE_SUPABASE_URL` must be an `https` address.
`WARMLY_SMOKE_ADDRESS` is an address you can read. `{tag}` is replaced
with something new on every run, so each run makes a fresh account (most
mail services deliver `you+anything@` to `you@`).

The run stops twice and says `WAITING`. Each time, open the email it
names, copy the address of the link in it (do not open it), paste it into
the terminal and press Enter. What you paste is not shown as you paste
it. The link is a one-time credential for a synthetic account: it is
handed to the test through a temporary file, is never printed, and the
file is deleted when the run ends.

The script reads the key before anything else and stops unless it is
plainly the publishable one: `sb_publishable_…`, or an older-style token
whose role is `anon`. An older-style service-role key looks the same from
outside, which is why the role is read.

**The hosted run has not yet been done end to end.** Its settings, its
key check and the way a pasted link is taken are tested
(`tests/frontend/smoke/`, `tests/scripts/test_smoke_auth.py`), and its
steps are the ones that pass against the local stack. The first run
against a real project is the first time the two meet: record what
happens on issue 78.

What to expect of a hosted project that this test cannot control:

- **Each run sends two emails.** A project using the provider's built-in
  mailer may allow only a few an hour and may deliver only to the
  project's own team. If a step fails with `rate_limited`, wait and run it
  again.
- **Each run leaves one account behind** in the project. Removing them
  needs the dashboard.

## What it checks

In the order of issue 78's list:

| Step | What is shown |
| --- | --- |
| The project's setup | Tokens are signed with ES256 or RS256, and an address must be confirmed before it can sign in |
| Register a new address | No session exists, and the app cannot continue, before the link is opened |
| Open the emailed link | It returns to `/welcome/verify`, and the app then continues, signed in |
| The token | `iss`, `aud`, `role`, `sub` and `user_metadata.email_verified` are what `warmly/auth/verifier.py` expects, and the token's key is one the project publishes |
| A private API route | The API accepts the token. It refuses the request only for not being signed by a device, and refuses no token and an altered token for what they are |
| Sign out, sign in again | The session ends, and the password starts a new one |
| A wrong password | The same answer for an address with an account and one without |
| Register an address that has an account | The same result as a new address, and the verify screen waits as for an unopened link |
| Reset the password | The link returns to `/sign-in/new-password` with a one-time code; the new password signs in and the old one no longer does; setting it signs nobody in |
| A used reset link | Opening it again gives no code, and neither it nor the first code can set a password |
| Sign out with no connection | The device is signed out, stays so after a reload, and nothing of the session is left in storage |

## What it does not check

- **The screens.** It drives the auth client the screens use, not a
  browser. The screens are tested in `e2e/app/` against the stand-in.
- **A browser's cross-origin rules.** It runs under Node, which has
  none. Whether a browser at the app's origin may call the project and
  the API is a matter of how they are hosted (issue 61).
- **That email arrives** in a real inbox, in good time, and is not marked
  as spam.
- **Anything about the app's own API beyond the token**: registering a
  device, recovery, sync. Those need the app and the API on origins that
  may talk to each other (issue 61).
- **A hosted project's own limits and settings** beyond the two it reads.

## When it fails

A failure names the step. The usual causes:

- `503 auth.unavailable` from the API: it could not fetch the project's
  keys. Is the project URL right, and reachable from where the API runs?
- `401 auth.invalid_token`: the project signs with a shared secret, or
  the API was started for a different project.
- A step about a link times out: no email arrived. Look in the mail
  catcher, or in the project's auth logs.
- An answer the code does not expect (a new error name, a claim that has
  moved): that is what this test is for. Fix the code, with a unit test
  that would have caught it, and say so on issue 78.
