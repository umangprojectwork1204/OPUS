# Changelog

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
