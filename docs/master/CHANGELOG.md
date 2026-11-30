# Changelog

## 0.3.0 — 2026-11-30 — Roadmap "Next" + Phases 11–13
**E-invoicing**
- ZUGFeRD / Factur-X: embedded CII XML extracted from hybrid PDFs and parsed deterministically.
- Rule R13 (ruleset DE-AP-1.2.0): selected EN 16931 / XRechnung business rules (BR-01…BR-16, BR-CO-10/15, BR-DE-1/2/15/21) — explicitly a subset.
- Optional connector to the official KoSIT validator (daemon mode); never reports validation that did not happen.

**Integration hub (Phase 11)**
- API keys (hash-only, tenant-bound, scoped, revocable); machine endpoints for document intake and PO import.
- Email intake: raw RFC 822 endpoint + IMAP poller job, Message-ID dedupe, sender-domain allowlist.
- ERP adapter interface with mock ERP sandbox and signed webhook adapter (HMAC-SHA256, timestamp, SSRF guard).
- Export jobs: idempotency keys, retries, dead-letter state, audited manual re-drive; ERP reference stored on invoices.

**Frontend live mode**
- Build with `NEXT_PUBLIC_API_URL` → sign-in screen and the full UI against the API (server-side checks, permissions, audit, agent, knowledge base). Demo mode unchanged.

**Release readiness (Phase 12)**
- E2E suites: `e2e/demo.mjs`, `e2e/live.mjs` (12 checks across 4 roles + 2nd tenant), `e2e/a11y.mjs` (axe-core, WCAG 2.1 AA rules, light/dark).
- Accessibility fixes: contrast tokens for secondary text, success buttons, document preview; valid definition-list markup.
- Mobile fix: settings, upload, knowledge and invoice grids no longer overflow at 375 px.
- Performance: N+1 query removed from invoice list; load test script; results in `docs/release-checklist.md`.
- GitHub Actions CI: lint, unit/API tests, dependency audits, E2E and accessibility.

**Operations (Phase 13)**
- JSON logs with correlation IDs, Prometheus `/metrics`, backup/restore scripts with checksums, read-only `opus_backup` role (migration 0004), restore drill.
- Docs: deployment guide, runbook, release checklist, privacy drafts, pilot proposal template, `.env.example`.

## 0.2.0 — 2026-11-29 — Phases 2–10
**Backend (new, `backend/`)**
- FastAPI + PostgreSQL modular monolith with Alembic migrations and Docker Compose.
- Phase 2: organisations, users, memberships, 5 roles; Argon2id; JWT with revocation; lockout and IP rate limit; PostgreSQL row-level security with a non-owner runtime role.
- Phase 3: secure upload (size, extension/magic-byte, SHA-256 dedupe, write-once storage, retention date).
- Phase 4: XRechnung UBL/CII parser (defusedxml); PDF text extraction; rule-based extractor; optional local LLM (Ollama) with schema validation, prompt-injection framing and grounding checks; ensemble confidence.
- Phase 5–6: ruleset DE-AP-1.1.0 (12 rules, persisted runs); goods receipts and three-way matching incl. cumulative over-invoicing; on-hold status with automatic re-check.
- Phase 7: explicit state machine, approval threshold, separation of duties, optimistic locking, comments, approval decisions table.
- Phase 8: read-only Exception Analyst agent with tool allowlist, budget, logging.
- Phase 9: policy knowledge base with role filtering, BM25 retrieval, citations, refusal.
- Phase 10: analytics API with metric definitions; settings versioning; user/role admin; audit API with SHA-256 chain verification; CSV export.
- 54 pytest tests against PostgreSQL.

**Frontend**
- German/English switch across landing page and app (incl. rule and matching explanations).
- Three-way matching, goods receipts (post from Purchase orders page), on-hold status.
- Exception assistant panel and Knowledge base page.
- Fix: invoices awaiting goods receipt can no longer be sent to approval (frontend and backend).
- Fix: dashboard horizontal overflow on phones.

## 0.1.0 — 2026-11-29 — Demo 1
- Landing page (product, how it works, Germany, AI principles, roadmap).
- App: dashboard, invoices list, invoice detail (document preview, extracted data with evidence and confidence, checks, PO match, history), approvals queue, upload, purchase orders, audit log, settings.
- XRechnung UBL + CII parser; 11 deterministic validation rules (DE-AP-1.0.0); two-way PO matching with tolerances.
- Role switcher (AP Clerk, Approver, Finance Manager, Admin), approval threshold, separation of duties.
- Hash-chained audit log with verification; CSV export with formula-injection guard.
- Dark mode, command palette (Ctrl/⌘ K), responsive layout.
- 22 unit tests (money, rules, matching, permissions, CSV).
