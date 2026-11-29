# CLAUDE.md — working rules for OPUS

Read this file and `docs/master/DECISION_LOG.md` before changing anything.

## Product guardrails (non-negotiable)
- Never claim GDPR/GoBD/tax compliance, certification, or SAP/ERP partnership in UI copy, docs or commits.
- No autonomous financial actions: AI may extract/explain/suggest; deterministic rules decide; authorised humans approve.
- Money is **integer cents** (`src/lib/money.ts`). Never use floating point for amounts.
- Business rules live in code (`validation.ts`, `matching.ts`), are versioned (`RULESET_VERSION`) and unit-tested — never in prompts.
- Every state-changing action goes through a permission check (`permissions.ts`) and writes an audit event.
- Demo data is synthetic. Do not add real company names, real VAT IDs or real personal data.

## Backend (backend/)
- Python domain logic in `app/domain` is the source of truth; mirror behaviour changes in `src/lib` for the demo.
- Every new tenant-owned table: `tenant_id` column + add to RLS migration + grants. Never connect the API as table owner.
- All state changes go through `services.py` (workflow transition check + audit record). Never write audit rows directly.
- LLM output is untrusted: schema-validate, grounding-check, and keep arithmetic deterministic.
- Run `cd backend && .venv/bin/pytest` (needs PostgreSQL, see backend/README.md) before reporting done.

## Engineering
- TypeScript strict; Tailwind for styling; reuse components in `src/components/ui.tsx`.
- The site is a static export (`output: "export"`): no server code, no API routes, no dynamic route segments — use query params (`/app/invoice/?id=`).
- Keep it free: no paid services or paid dependencies without an approved decision.
- Before reporting done: `npm test`, `npm run typecheck`, `npm run build` must pass, and you must say which were actually run.
- Small, reviewable changes. Update `docs/master/CHANGELOG.md` for user-visible changes and `DECISION_LOG.md` for decisions.
