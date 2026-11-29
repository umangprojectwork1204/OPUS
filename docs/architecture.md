# OPUS — Architecture (v0.2)

Status: **Implemented** for phases 2–10 (backend) and the browser demo. Owner: 01 Product Requirements & Architecture.

## Overview

```
┌──────────────────────────┐        ┌───────────────────────────────────────────────┐
│ Next.js static frontend  │  HTTPS │ FastAPI (modular monolith)  /api/v1            │
│ (free static hosting)    │ ─────▶ │  auth · invoices · master data · admin ·      │
│ demo mode: in-browser    │  JWT   │  analytics · agents · knowledge                │
│ store mirrors the domain │        │                                               │
└──────────────────────────┘        │  services.py ── domain/ (pure, tested)        │
                                    │     │            money · validation ·          │
                                    │     │            matching · workflow · xinvoice│
                                    │     ├─ extraction/ heuristic · ollama · ensemble│
                                    │     ├─ agents/ exception_analyst (read-only)   │
                                    │     ├─ knowledge/ rag (BM25 + citations)       │
                                    │     └─ audit.py (SHA-256 chain)                │
                                    └──────────────┬──────────────┬─────────────────┘
                                                   │              │
                                     PostgreSQL 16 (RLS)     Object storage (local FS,
                                     opus_app = non-owner     S3-compatible later)
                                                   │
                                     Ollama (optional, local LLM — data never leaves the machine)
```

## Key decisions
| Decision | Why |
|---|---|
| Modular monolith (one FastAPI app, clear packages) | One developer; module boundaries matter more than service boundaries. |
| Pure domain layer (`app/domain`) without ORM | Business rules are deterministic, versioned and unit-testable without a database. |
| PostgreSQL row-level security + app-level filters | Two independent tenant-isolation layers; the runtime DB role is not the table owner, so RLS cannot be bypassed by the API. |
| Append-only audit table, SHA-256 hash chain per tenant | Tamper evidence; `UPDATE`/`DELETE` are not granted to the runtime role. |
| Integer cents, `Decimal` quantities | No floating-point money. |
| Optimistic locking (`version` column) | Two approvers cannot decide on stale data. |
| Extraction behind an `Extractor` interface | Rules today, local LLM optional, hosted model later without changing callers. |
| Synchronous processing for MVP | Simpler and deterministic; a job queue (e.g. Arq/Redis) is planned when volume requires it. |

## Invoice state machine
```
received ─▶ awaiting_approval ─▶ approved ─▶ exported
    │            │   ▲  │
    │            │   │  └─▶ rejected
    ├─▶ exception ┴───┘
    │       ▲  └─▶ rejected
    └─▶ on_hold (no goods receipt) ── goods receipt posted ─▶ re-checked
returned ◀── awaiting_approval   (returned ─▶ awaiting_approval after correction)
```
Transitions are enforced by `domain/workflow.py::assert_transition`.

## Request flow (upload)
1. `POST /api/v1/invoices/upload` → JWT verified, membership re-checked (revocation), permission `invoice:upload`.
2. Tenant-bound DB transaction (`SET LOCAL app.tenant_id`).
3. Size / extension / magic-byte checks → SHA-256 duplicate-file check → write-once storage.
4. XML → `xinvoice.parse` (defusedxml) · PDF → text layer → `extraction.pipeline`.
5. Validation (`DE-AP-1.1.0`) + two/three-way matching → status routing → audit events.

## Repository layout
```
backend/   FastAPI app, Alembic migrations, tests (pytest, PostgreSQL)
src/       Next.js app (landing page + demo), domain logic mirrored in TypeScript
docs/      architecture, security, API, decisions, changelog
docker-compose.yml   local stack (db, api, optional ollama)
```
