# OPUS

**AI-assisted invoice processing and approval automation, built for German businesses.**
**KI-gestützte Eingangsrechnungsprüfung mit menschlicher Freigabe – für Unternehmen in Deutschland.**

OPUS receives incoming invoices (upload, e-mail or API), reads XRechnung and ZUGFeRD deterministically, extracts PDFs with rules and an optional local AI model, validates them with versioned rules, matches them against purchase orders **and goods receipts**, routes exceptions to the right people, and exports approved invoices to an ERP through idempotent jobs. Every step lands in a tamper-evident audit trail. AI assists; rules decide; people approve.

> **Status 0.3** — Independent portfolio project, synthetic data only. Not certified; no GDPR/GoBD/tax compliance claimed. Not affiliated with SAP or any ERP vendor. See `docs/release-checklist.md` for what is verified and what is open.

## Three ways to run it (all €0)

| | Browser demo | Full stack (live mode) |
|---|---|---|
| What | Landing page + demo app, logic in the browser | Same UI with sign-in against the FastAPI + PostgreSQL backend |
| Data | `localStorage`, synthetic | PostgreSQL, synthetic seed |
| Run | `npm install && npm run dev` | `docker compose up -d db api` + `NEXT_PUBLIC_API_URL=http://localhost:8000 npm run dev` |
| Host | any free static host | your own machine / VM (see `docs/deployment.md`) |

## Feature overview

| Area | What exists |
|---|---|
| Intake | Upload, e-mail (raw RFC 822 endpoint + IMAP poller), machine API with scoped API keys |
| Formats | XRechnung UBL + CII, ZUGFeRD/Factur-X (embedded XML), PDF (rules + optional local LLM with grounding checks) |
| Validation | Ruleset `DE-AP-1.2.0`: 13 rules incl. a documented subset of EN 16931/XRechnung business rules; optional official KoSIT validator connector |
| Matching | Two-/three-way with goods receipts, tolerances, cumulative over-invoicing, automatic release when goods arrive |
| Workflow | Exception → correct → submit → approve/return/reject; approval limits, separation of duties, optimistic locking |
| AI | Read-only exception analyst; policy knowledge base with citations and role filtering; local models only |
| Integrations | ERP adapter interface (mock ERP sandbox, signed webhook), export jobs with idempotency/retries/dead-letter, PO import |
| Security | Argon2id, JWT revocation, lockout, PostgreSQL row-level security, append-only SHA-256 audit chain, XXE/SSRF/CSV-injection guards |
| Operations | JSON logs with correlation IDs, Prometheus `/metrics`, backup/restore scripts (drill done), runbook |
| UX | German/English, dark mode, ⌘K palette, responsive to 375 px, WCAG 2.1 AA automated checks |

## Tests (all run locally on 2026-11-30)
| Suite | Command | Result |
|---|---|---|
| Frontend unit | `npm test` | 26 passed |
| Backend unit/API/security (PostgreSQL) | `cd backend && pytest` | 69 passed |
| Demo E2E | `npm run e2e:demo` | all checks passed |
| Live E2E against API | `npm run e2e:live` | 12/12 passed |
| Accessibility (axe-core, light+dark) | `npm run e2e:a11y` | 0 serious/critical on 10 pages |
| Dependency audits | `pip-audit`, `npm audit --omit=dev` | 0 known vulnerabilities |

CI runs all of the above on GitHub Actions (`.github/workflows/ci.yml`).

## Quick start — backend
```bash
docker compose up -d db api                    # API → http://localhost:8000/docs
docker compose exec api python -m app.seed     # demo data (password: OpusDemo2026!)
```
Demo logins: `lena.fischer@musterwerk.example` (clerk), `jonas.weber@…` (approver), `miriam.koch@…` (finance manager), `tobias.braun@…` (admin), `anna.schulz@…` (auditor), `max.muster@beispiel.example` (other tenant).
Without Docker: `backend/README.md`.

## Documentation
| | |
|---|---|
| `docs/architecture.md` | system overview, state machine |
| `docs/api.md` | endpoints, webhook signatures |
| `docs/security.md` · `docs/privacy.md` | controls, known gaps, privacy drafts |
| `docs/deployment.md` · `docs/runbook.md` | running in production, incidents, backups |
| `docs/release-checklist.md` | Phase 12 gates with evidence, performance numbers |
| `docs/pilot-proposal.md` | template for a pilot with a company |
| `docs/master/DECISION_LOG.md` · `CHANGELOG.md` | decisions (ADR-0001…0018), history |
