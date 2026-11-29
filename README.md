# OPUS

**AI-assisted invoice processing and approval automation, built for German businesses.**
**KI-gestützte Eingangsrechnungsprüfung mit menschlicher Freigabe – für Unternehmen in Deutschland.**

OPUS captures incoming invoices, checks them with transparent deterministic rules, matches them against purchase orders **and goods receipts** (three-way match), routes exceptions to the right people and records every step in a tamper-evident audit trail. AI assists; rules decide; people approve.

> **Status 0.2** — Independent portfolio project. Synthetic data only. Not certified; no GDPR/GoBD/tax compliance claimed. Not affiliated with SAP or any ERP vendor.

## Two ways to run it (both €0)

| | Browser demo (frontend) | Full stack (backend) |
|---|---|---|
| What | Landing page + complete demo app; logic runs in the browser | FastAPI + PostgreSQL API with real auth, tenancy, storage, AI pipeline |
| Data | `localStorage`, synthetic | PostgreSQL, synthetic seed |
| Hosting | Any free static host | Local Docker (free); cloud hosting later |
| Run | `npm install && npm run dev` | `docker compose up -d db api` |

## Features

| Area | Browser demo | Backend |
|---|---|---|
| Identity & tenancy | Role switcher (4 roles) | Argon2 passwords, JWT, lockout, revocation, **PostgreSQL row-level security**, 2 demo tenants |
| Intake | XRechnung UBL/CII, PDF (manual capture) | + SHA-256 dedupe, write-once storage, magic-byte checks, XXE-safe parsing |
| Extraction | Deterministic XML | + PDF: rule-based extractor, **local LLM via Ollama** (optional), ensemble with grounding checks |
| Validation | 12 rules (`DE-AP-1.1.0`), bilingual explanations | same rules in Python (source of truth) |
| Matching | Two-/three-way, goods receipts, cumulative over-invoicing | same |
| Workflow | Exception → submit → approve/return/reject, threshold, separation of duties | + optimistic locking, explicit state machine |
| AI | Exception assistant (read-only), policy Q&A with citations | + agent run log, optional LLM summaries/answers, role-filtered retrieval |
| Audit | Hash-chained log | SHA-256 chain, append-only DB grants, verify endpoint |
| Analytics & admin | Dashboard, settings, permission matrix | KPI API with metric definitions, users/roles API, settings versioning |
| UX | German/English, dark mode, ⌘K palette, responsive | OpenAPI docs at `/docs` |

## Quick start — browser demo
```bash
npm install
npm run dev          # http://localhost:3000
npm test             # 26 unit tests
npm run build        # static site in ./out (deploy anywhere for free)
```

## Quick start — backend
```bash
docker compose up -d db api                    # API → http://localhost:8000/docs
docker compose exec api python -m app.seed     # demo data (password: OpusDemo2026!)
# optional local AI (needs ~5 GB RAM):
docker compose --profile ai up -d ollama
docker compose exec ollama ollama pull qwen2.5:7b-instruct
# then set OPUS_EXTRACTOR=ensemble and OPUS_LLM_PROVIDER=ollama for the api service
```
Without Docker: see `backend/README.md`.

Demo logins (backend): `lena.fischer@musterwerk.example` (clerk), `jonas.weber@…` (approver), `miriam.koch@…` (finance manager), `tobias.braun@…` (admin), `anna.schulz@…` (auditor), `max.muster@beispiel.example` (other tenant).

## Tests
- Frontend: 26 Vitest tests (money, rules, three-way matching, permissions, CSV).
- Backend: 54 pytest tests against real PostgreSQL — including RLS isolation, append-only audit, XXE, lockout, separation of duties, optimistic locking, goods-receipt release, LLM grounding (mocked), agent read-only guarantee, RAG permission filtering.

## Free deployment (frontend)
Vercel Hobby (non-commercial), Cloudflare Pages or Netlify: build `npm run build`, output `out/`.

## Documentation
`docs/architecture.md` · `docs/security.md` · `docs/api.md` · `docs/master/DECISION_LOG.md` · `docs/master/CHANGELOG.md` · `CLAUDE.md`
