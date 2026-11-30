# Decision log

Status values: **Proposed** · **Accepted** · **Superseded**.
Discovery answers were given by the project owner on 2026-11-29 (see `DISCOVERY.md`).

| ID | Date | Decision | Status |
|---|---|---|---|
| ADR-0001 | 2026-11-29 | Zero-cost constraint: only free tiers and open-source tools | Accepted |
| ADR-0002 | 2026-11-29 | Demo 1 is a static, browser-only Next.js app with synthetic data | Accepted |
| ADR-0003 | 2026-11-29 | Primary goal: job portfolio; target segment: German Mittelstand manufacturer, AP team 2–10 | Accepted |
| ADR-0004 | 2026-11-29 | Formats: XRechnung UBL + CII (done) → PDF via AI extraction → ZUGFeRD | Accepted |
| ADR-0005 | 2026-11-29 | Next matching level: three-way match (invoice + PO + goods receipt) | Accepted |
| ADR-0006 | 2026-11-29 | Approval: Approver up to threshold, Finance Manager above; separation of duties | Accepted |
| ADR-0007 | 2026-11-29 | Canonical module IDs follow thread registry 00–15 | Accepted |
| ADR-0008 | 2026-11-29 | PDF extraction uses a local open-weight model (e.g. via Ollama); swappable provider interface | Accepted |
| ADR-0009 | 2026-11-29 | UI language: German + English switch | Accepted |
| ADR-0010 | 2026-11-29 | Backend: Python FastAPI + PostgreSQL, Docker; frontend stays Next.js | Accepted |
| ADR-0011 | 2026-11-29 | Tenant isolation in two layers: app filters + PostgreSQL RLS with non-owner runtime role | Accepted |
| ADR-0012 | 2026-11-29 | Backend domain logic is the source of truth; browser demo mirrors it for the free public demo | Accepted |
| ADR-0013 | 2026-11-29 | Invoices awaiting goods receipt cannot be submitted manually; they are released by posting the receipt | Accepted |
| ADR-0014 | 2026-11-30 | Conformance: own subset of EN 16931/XRechnung rules + optional official KoSIT validator; never claim full validation | Accepted |
| ADR-0015 | 2026-11-30 | Machine access via tenant-bound, hashed, scoped API keys | Accepted |
| ADR-0016 | 2026-11-30 | Exports run as idempotent jobs through a vendor-neutral adapter interface; no real ERP without authorization | Accepted |
| ADR-0017 | 2026-11-30 | Frontend live mode selected at build time; demo mode remains the free public site | Accepted |
| ADR-0018 | 2026-11-30 | Backups via a read-only BYPASSRLS role; RLS stays forced for owner and app | Accepted |

---

## ADR-0001 — Zero-cost constraint
**Decision:** Open-source libraries and free hosting tiers only (Vercel Hobby / Cloudflare Pages / Netlify for the frontend).
**Consequences:** Free tiers have usage limits; Vercel Hobby is non-commercial. Revisit before any real company pilot.

## ADR-0002 — Static browser-only Demo 1
**Decision:** Demo 1 runs entirely in the browser with synthetic data. Domain logic is pure TypeScript and will be mirrored in the Python backend.
**Consequences:** No real auth or tenant isolation yet; permission checks are illustrative only.

## ADR-0003 — Portfolio first, Mittelstand manufacturer as reference customer
**Consequences:** Prioritise code quality, architecture docs, tests and a polished demo over sales features. Owner capacity: 10–20 h/week, no fixed deadline.

## ADR-0004 — Format order
XRechnung is parsed deterministically (no AI). PDF invoices go through AI extraction with human review. ZUGFeRD after that. Scans/OCR later.

## ADR-0005 — Three-way match
Add `GoodsReceipt` entities; match invoiced quantity against *received* quantity, not only ordered quantity. Two-way match remains as a fallback when no receipt exists (configurable).

## ADR-0006 — Two-level threshold approval
Unchanged from the demo. Cost-centre routing and configurable rules are out of scope for now.

## ADR-0008 — Local AI model for PDF extraction
**Context:** €0 budget; GDPR-friendly story wanted.
**Options:** local open model; free cloud tier; paid API later; no AI.
**Decision:** Run an open-weight model locally (e.g. via Ollama). Extraction sits behind an `Extractor` interface so a hosted API can be plugged in later without code changes elsewhere.
**Consequences:** Works on the owner's machine and in Docker; the public static demo cannot run it, so the public site keeps the manual-capture path (or shows pre-recorded extraction results, clearly labelled). Output must be schema-validated; arithmetic is always re-checked by deterministic rules.

## ADR-0009 — German + English UI
Add an i18n layer with message files `de` and `en`; German number/date/currency formats regardless of language.

## ADR-0010 — FastAPI + PostgreSQL backend
**Context:** Owner's strongest language is Python; AI/PDF ecosystem is Python; enterprise portfolio signal.
**Decision:** FastAPI, SQLAlchemy 2 + Alembic, PostgreSQL (with row-level security as second tenant guard), object storage via MinIO locally, pytest. Docker Compose for local run. Frontend remains the Next.js app, calling the API.
**Consequences:** Domain rules (money, validation, matching) are ported to Python as the single source of truth; the TypeScript copies become UI-side previews only. Free public hosting for a backend is limited — local Docker demo + recorded video is the primary showcase; free-tier hosting evaluated later.

## ADR-0011 — Two-layer tenant isolation
**Decision:** Every query filters by `tenant_id` in code, and PostgreSQL RLS policies (`FORCE ROW LEVEL SECURITY`) compare `tenant_id` with `app.tenant_id`, set per transaction. The API connects as `opus_app`, which owns no tables, so policies always apply.
**Consequences:** A missing filter in code cannot leak data across tenants; tests verify unscoped queries return nothing. Seeding/migrations use the owner role.

## ADR-0012 — Demo mirrors backend
**Decision:** The public static demo keeps a TypeScript copy of validation/matching/permissions so it runs for free without a server. Python is authoritative; behaviour changes are made in Python first and mirrored.
**Consequences:** Duplication risk, mitigated by matching test scenarios on both sides. Next step: an API mode for the frontend.

## ADR-0013 — No manual bypass of missing goods receipt
**Context:** Found during UI review: an on-hold invoice could be submitted with a justification, bypassing the three-way check.
**Decision:** Submission is refused while the match outcome is `awaiting_goods_receipt` (409 in API, disabled in UI). Posting the goods receipt re-checks and routes the invoice automatically. Services without physical receipt should use a PO with service-entry confirmation (future) or a non-PO justification.

## ADR-0014 — Conformance checking
**Decision:** OPUS checks a documented subset of EN 16931/XRechnung business rules on the terms it parses (rule R13, warning level) and can call the official KoSIT validator if one is configured. Results record their source (`opus-subset` vs `kosit`).
**Consequences:** Honest, useful signal without bundling Java; full validation requires operating the KoSIT validator.

## ADR-0015 — API keys
**Decision:** Keys have the form `opk_<tenant-uuid>_<secret>`. Only SHA-256 hashes are stored. The embedded tenant ID lets the key be resolved inside a tenant-bound transaction, so RLS also protects key lookup. Keys carry scopes (`intake:email`, `intake:upload`, `po:import`) and act on behalf of the creating admin (admins cannot approve → separation of duties holds).

## ADR-0016 — Export jobs and adapters
**Decision:** Exports are jobs with a client-supplied idempotency key; adapters (mock ERP, signed webhook; CSV stays as direct download) implement one interface. Failures are retried up to `OPUS_EXPORT_MAX_ATTEMPTS`, then dead-lettered; manual re-drive is audited. Webhook targets must be https and public in production (SSRF guard).

## ADR-0017 — Live vs demo mode
**Decision:** `NEXT_PUBLIC_API_URL` at build time selects the API-backed store; otherwise the in-browser demo store is used. Both implement the same `StoreValue` contract, so pages are shared. Tokens are kept in `sessionStorage` (tab-scoped).
**Consequences:** XSS would expose the session token → keep strict output encoding (React) and add a Content-Security-Policy on the hosting platform.

## ADR-0018 — Backup role
**Context:** Found in the restore drill: forced RLS hides all rows from the table owner, so `pg_dump` exported nothing.
**Decision:** Dedicated `opus_backup` role with `BYPASSRLS` and SELECT-only grants (migration 0004). RLS remains forced for owner and runtime role.
