# Documentation

Where each document is. The PRD (§14) lists what the project must
provide; this page maps that list to files, and says plainly what is not
written yet and why.

Start with the [PRD](plans/relationship_communication_agent_prd.md): it
is the source of truth. `CLAUDE.md` at the top of the repository holds
the working rules.

## What the PRD requires

| Required | Where | State |
| --- | --- | --- |
| Architecture diagrams | [architecture/overview.md](architecture/overview.md) | Written |
| Key lifecycle | [architecture/overview.md](architecture/overview.md), [ADR-0003](adr/0003-key-hierarchy-and-envelope.md), [ADR-0004](adr/0004-trusted-device-unlock.md), [ADR-0005](adr/0005-device-identity-and-pairing.md) | Written |
| Threat model | [security/threat-model.md](security/threat-model.md) | Written |
| OpenAPI specification | [`openapi/warmly.v1.json`](../openapi/warmly.v1.json), made from the code ([ADR-0013](adr/0013-api-contract-from-code.md)) | Written; a test fails when it is out of date |
| Encrypted record schema | [ADR-0003](adr/0003-key-hierarchy-and-envelope.md) (envelope), [ADR-0014](adr/0014-local-encrypted-store.md) (local store) | Written |
| Retention and deletion flow | [architecture/overview.md](architecture/overview.md), [ADR-0006](adr/0006-sync-protocol.md) | Written. The 30-day backup limit is not verified (issue 65) |
| Dependency-invalidation cascade | [ADR-0010](adr/0010-dependency-invalidation.md), [architecture/overview.md](architecture/overview.md) | Written |
| Local development and CI | [`README.md`](../README.md), [`CLAUDE.md`](../CLAUDE.md), [runbooks/release-gates.md](runbooks/release-gates.md) | Written |
| Provider compatibility report | [security/provider-compatibility-report.md](security/provider-compatibility-report.md), decided in [ADR-0007](adr/0007-ai-provider-browser-access.md) | **Partly.** Written from each provider's documentation and a spike with no key. OpenAI has been checked with a real key from Node, not from a browser; Anthropic has not been checked with a real key at all (issue 41) |
| Backup and restore drill | [runbooks/railway.md](runbooks/railway.md#backups) says how to turn backups on | **Not written.** There are no backups: the owner decided on 2026-12-20 to wait until more people use Warmly before paying for Railway Pro. No restore has been tried (issue 65) |
| Incident response and rollback runbook | [runbooks/railway.md](runbooks/railway.md#rollback) (rollback only) | **Partly.** Rollback is written but has not been tried on the deployed app; incident response is not written (issue 64) |
| Machine-executable release checklist | [release-checklist.md](release-checklist.md) is a list for people; the checks that are executable today are the Release Gate ([runbooks/release-gates.md](runbooks/release-gates.md)) | **Partly.** The hosting items that can be checked from outside were checked once, on 2026-12-12 ([what the first deploys showed](runbooks/railway.md#what-the-first-deploys-showed)); after a deploy only the smoke check covers them, and a person has to run it |

## Everything else

- **Decisions:** [adr/](adr/README.md).
- **Creekmasons sign-in and the Workshop plan:**
  [ADR-0018](adr/0018-creekmasons-sign-in-and-workshop-plan.md);
  Creekmasons is the only sign-in:
  [ADR-0019](adr/0019-creekmasons-only-sign-in.md);
  access the owner grants without payment:
  [ADR-0021](adr/0021-access-the-owner-grants.md).
- **Security:** [authentication](security/authentication.md), the
  [isolation test matrix](security/isolation-test-matrix.md) (generated),
  the [threat model](security/threat-model.md).
- **Hosting:** Warmly runs on Railway
  ([ADR-0020](adr/0020-host-warmly-on-railway.md)); every setting and
  variable is in the [Railway runbook](runbooks/railway.md).
- **Runbooks:** [Railway](runbooks/railway.md),
  [release gates](runbooks/release-gates.md),
  [sync versions](runbooks/sync-versions.md).
- **Accessibility:** [accessibility.md](accessibility.md): what is checked
  by machine and what no person has checked.
- **Browsers and devices:** [support/browsers.md](support/browsers.md),
  with the manual checks to do on real devices before launch.
- **Acceptance criteria and tests:** [traceability.md](traceability.md)
  (generated).
- **Before real users:** [release-checklist.md](release-checklist.md).
- **Design:** [`DESIGN.md`](../DESIGN.md).

## Writing here

- Describe what was built and tested. Do not claim a security property
  beyond the evidence (PRD §13.9).
- Say what was not checked, and by whom it must be.
- A generated file says so at its top and is never edited by hand.
