# Warmly

A private, journal-like **PWA for reflecting on your own relationship** and for
preparing calm, constructive face-to-face conversations.

A person records their own experiences over time, asks questions about their own
history, and turns selected entries into editable **conversation cards** to read
aloud or print. Each account is completely independent: there is no partner linking,
sharing or household data, and no account can see another's writing.

The product specification is
[`docs/plans/relationship_communication_agent_prd.md`](docs/plans/relationship_communication_agent_prd.md).
It is the source of truth for scope, security invariants and acceptance criteria.
[`docs/README.md`](docs/README.md) is the index of every other document.

## What it does

- **Journal.** Each entry answers three prompts (_What's going well? / What would you
  like to improve? / Since your last entry, how has your partner helped you feel
  loved?_), with an optional check-in of feelings the person ticks. Drafts are saved
  as they are typed. Entries can be listed, read, searched on the device, edited in
  place and deleted for good.
- **Reflect.** The person asks their own question about their journal and gets an
  answer that cites the entries it rests on. Every citation is checked against what
  was sent, and an answer that fails a check is refused whole. A reflection can hold
  follow-up questions, be finished into a read-only state, and be deleted.
- **Prepare for a Conversation.** Collections of conversation cards. A card can be
  written by hand, or drafted from journal entries the person ticks, as labelled
  parts (observation, feeling, need, request, appreciation, curiosity). A learning
  mode explains each part and what it rests on. Every card can be rewritten,
  reordered, presented one at a time and printed.
- **After a conversation.** An optional private note, written only when the person
  chooses to. Nothing asks for one.
- **Devices.** A recovery key made at sign-up, pairing a new device from an unlocked
  one, removing a device, a manual lock that is always one press away, and a lock
  after 30 minutes without activity.
- **Offline.** The app installs, and writing, reading, searching and cards work with
  no connection. Changes sync when there is one. A record changed in two places is
  shown to the person, who chooses; the app never picks a winner.
- **Help and privacy pages** that say in fixed words what Warmly is not (therapy, a
  crisis service, a judge) and where its privacy ends.

Deliberately **not** included: partner sharing, scores, streaks, notifications,
diagnosis, automatic or background AI, voice, and any reading of journal text for the
app's own purposes.

### AI

AI runs only when the person presses the button for it and agrees, in a dialog that
says what will be sent and where, to that one request. Nothing is retried and there
is no second provider to fall back to. Editing or deleting a journal entry removes
what AI built from it; nothing is regenerated.

**The person brings their own AI provider.** In Settings they save their own API key
for OpenAI or Anthropic. It is encrypted on the device like a journal entry, and it
chooses the provider: requests go from the browser straight to that provider, with
that key, and are charged to the person's own account. A Warmly server never relays
AI requests. With no key saved, the AI features are off and everything else works.
Development and end-to-end builds answer with a stand-in and never call a real
provider. The risks of keeping a key in a browser, and what each provider keeps,
are in [ADR-0007](docs/adr/0007-ai-provider-browser-access.md); the app says them
to the person before a key is saved.

## Privacy model

- **Encrypted on the device.** Journal entries, cards, reflections and notes are
  encrypted in the browser before they are stored or synced. The servers hold
  ciphertext and the least metadata that sync needs, and cannot read it.
- **Keys stay with the person.** A password reset alone cannot decrypt anything: the
  recovery key or a paired device is needed. The root key leaves a device only
  through pairing, encrypted to the new device, after a code has been typed.
- **Every request is signed by a device.** The API checks the account's access token
  and a signature from one of its devices on every route but health, and a removed
  device is refused at once.
- **Sync never overwrites.** Changes use compare-and-swap on a revision. A refused
  change stays on the device until the person settles it, and a deletion is durable:
  a deleted record never comes back.
- **Local storage is encrypted too.** IndexedDB holds records only as encrypted
  envelopes, with no search index and no decrypted cache. Search is built in memory
  and is gone when the app locks.
- **A strict Content Security Policy**, no analytics, and a service worker that
  caches only the public app shell.

The threat model, with the risks that remain, is in
[`docs/security/threat-model.md`](docs/security/threat-model.md).

## Architecture

| Layer       | Technology                       | Responsibility                                          |
| ----------- | -------------------------------- | ------------------------------------------------------- |
| Frontend    | TypeScript PWA (Preact, Vite)    | UI, encryption, local storage and search, sync, AI gate |
| Backend     | Python FastAPI                   | Sync of ciphertext, devices, recovery envelopes         |
| Data / Auth | PostgreSQL, Clerk (Creekmasons)  | Owner-only rows of ciphertext; identity                 |
| CI          | GitHub Actions                   | Quality gates, security scans, the release gate         |

- **Frontend.** Encryption uses WebCrypto only. Records are kept in IndexedDB, the
  app is installed through `vite-plugin-pwa`, and every AI request goes through one
  gateway.
- **Backend.** Routes under `/v1/sync/*` take and give ciphertext for the signed-in
  owner only, and are rate limited per account and per device. It never sees
  plaintext.
- **Data / Auth.** Every table denies by default and allows a row to its owner
  alone. A Creekmasons account (Clerk) is the only way to sign in.
- **CI.** Every gate listed below, a secret scan and static analysis. The release
  gate passes only when every required check has succeeded.

Diagrams of the system, the keys, sync and deletion are in
[`docs/architecture/overview.md`](docs/architecture/overview.md). Decisions are
recorded in [`docs/adr/`](docs/adr/README.md).

## Repository layout

```
warmly/
├── docs/                  # PRD (plans/), ADRs, architecture, security notes, runbooks, support
├── DESIGN.md              # Design system; mirrors the tokens in src/styles.css
├── warmly/                # FastAPI backend: api/, auth/, schemas/, middleware/, db/
├── supabase/migrations/   # Forward-only SQL migrations, applied by `python -m warmly.db.migrate`
├── openapi/               # Committed API contract, exported from the code
├── src/                   # TypeScript PWA: app/, ui/, domain/, storage/, sync/, crypto/,
│                          #   devices/, auth/, ai/, api/ (generated types)
├── config/                # Build-time config shared with tests (security headers, CSP)
├── public/, index.html    # PWA icons and entry; vite.config.ts holds build, manifest and SW
├── tests/                 # pytest (test_*.py); tests/frontend/ Vitest
├── e2e/                   # Playwright + axe: production/ (the real build), app/ (the build
│                          #   with test doubles), pwa/ (installed and offline)
├── scripts/               # Quality gates; root scripts run both languages
│   ├── python/            #   Python-only gates
│   ├── typescript/        #   TypeScript-only gates
│   └── release/           #   Release gate, policy guard, scans, traceability
├── release/               # required-checks.yml: what a release must pass
├── tools/contract/        # Isolated toolchain that generates src/api/schema.d.ts
├── plans/architecture/    # import-linter layer rules for the Python backend
├── .github/workflows/     # CI, release policy and AI code review
└── .claude/               # Agent context: docs, skills, subagents
```

## Getting started

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt -r requirements-dev.txt
npm install
npx playwright install chromium webkit   # browsers for E2E (once)
pre-commit install
docker compose -f docker-compose.dev.yml up -d    # local PostgreSQL
export WARMLY_TEST_DATABASE_URL=postgresql://warmly_admin@127.0.0.1:5432/postgres
python -m warmly.db.migrate                       # create the schema in warmly_dev
./scripts/check-all.sh     # Python gates, then TypeScript gates
```

Migrations are forward-only: there is no down migration. To undo a change, add
a new migration.

The database tests need a real PostgreSQL and fail, rather than skip, when
`WARMLY_TEST_DATABASE_URL` is not set. Each run creates and drops its own database.

## Quality gates

Each root script under `scripts/` runs the Python variant and then the TypeScript
variant. Call `scripts/python/<gate>.sh` or `scripts/typescript/<gate>.sh` to run just one.

| Command | Purpose |
| --- | --- |
| `./scripts/check-all.sh` | Every gate; must exit 0 before you commit |
| `./scripts/test.sh` / `coverage.sh` | Unit tests with ≥90% coverage (pytest, Vitest) |
| `./scripts/e2e.sh` | Playwright E2E + axe accessibility on desktop Chromium and mobile Safari |
| `./scripts/lint.sh` / `typecheck.sh` / `format.sh` | Static checks and formatting |
| `./scripts/contract.sh` | Regenerate the OpenAPI contract and its TypeScript types (`--check` fails if either is stale) |
| `./scripts/security.sh` / `complexity.sh` | Bandit, pip-audit, radon/xenon |
| `./scripts/mutation.sh` | **Optional**, release-time only (see below) |

**Merge workflow:** local `check-all` passes → CI green → code review LGTM.

**Mutation testing is not a per-PR or per-CI requirement.** It is an advisory check
you can run when cutting a final release. CI runs it automatically when a GitHub
Release is published, or on manual dispatch with `run_mutation` checked. A score below
the 80% target produces a warning and never blocks the release.

Frontend dev server: `npm run dev`. Production build: `npm run build`, then `npm run preview`.

### Running the API locally

```bash
python -m warmly.main          # serves http://127.0.0.1:8000
curl http://127.0.0.1:8000/v1/health
```

Every route except health and readiness needs `Authorization: Bearer <access token>`
and a request signed by one of the account's devices. The contract lives in
`openapi/warmly.v1.json` and is served at `/v1/openapi.json`.

After changing a route or model, run `./scripts/contract.sh` and commit the regenerated
`openapi/warmly.v1.json` and `src/api/schema.d.ts`. Never edit either by hand. Runtime
dependencies are pinned with hashes: edit `requirements.in`, then run
`pip-compile --generate-hashes --strip-extras --output-file requirements.txt requirements.in`.

### Accounts and sign-in

Creekmasons is the only way to sign in
([ADR-0019](docs/adr/0019-creekmasons-only-sign-in.md)). By default `npm run dev`
uses an in-memory stand-in for the Creekmasons account: nothing is sent anywhere and
nothing you type is real. How the pieces fit is described in
[docs/security/authentication.md](docs/security/authentication.md).

To sign in with a real Creekmasons account, set the variables listed, commented out,
in `.env.example`: three `VITE_` values for the build, and `WARMLY_CLERK_ISSUER` and
`WARMLY_CLERK_AUTHORIZED_PARTIES` for the API. In production the API does not start
without them; elsewhere, leaving them unset makes it refuse every token. Every
account needs the Workshop plan's `warmly` feature to sync, or access the Workshop's
owner granted it ([ADR-0021](docs/adr/0021-access-the-owner-grants.md)), and
[ADR-0018](docs/adr/0018-creekmasons-sign-in-and-workshop-plan.md) says what the API
checks. Use only the **publishable** key in the frontend: a Clerk secret key never
goes in a `VITE_` variable or in this repository. Clerk is identity only and never
holds a key.

## License

MIT.
