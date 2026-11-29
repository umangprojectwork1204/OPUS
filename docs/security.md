# OPUS — Security & privacy controls (v0.2)

> Engineering controls only. No claim of GDPR, GoBD or tax compliance; these require qualified review.

| Area | Control | Where | Tested |
|---|---|---|---|
| Passwords | Argon2id; policy ≥ 12 chars, mixed case, digit | `security.py` | ✓ |
| Login abuse | Generic errors, constant-time dummy hash, lockout after 5 failures (15 min), per-IP rate limit | `routers/auth.py` | ✓ |
| Sessions | Short-lived JWT (HS256), `token_version` revocation, membership re-checked on every request | `deps.py` | ✓ |
| Authorization | Role → permission map (least privilege); admins cannot approve | `permissions.py` | ✓ |
| Resource rules | Approval threshold, separation of duties, state-machine guards, optimistic locking | `domain/workflow.py`, `services.py` | ✓ |
| Tenant isolation | App-level `tenant_id` filters **and** PostgreSQL RLS (forced, non-owner runtime role) | `db.py`, migration `0002` | ✓ |
| Audit | Append-only (no UPDATE/DELETE grant), SHA-256 chain per tenant, verification endpoint | `audit.py` | ✓ |
| File upload | Size limit, extension ↔ magic-byte match, SHA-256 dedupe, server-generated storage keys, write-once files, `nosniff` on download | `services.py`, `storage.py` | ✓ |
| XML | defusedxml, DTDs/entities forbidden (XXE, billion laughs) | `domain/xinvoice.py` | ✓ |
| CSV export | Formula-injection guard, German number format | `routers/invoices.py` | ✓ |
| AI extraction | Untrusted document delimited; schema-constrained output; Pydantic validation; grounding check (value must occur in document); deterministic arithmetic re-check | `extraction/ollama.py` | ✓ (mocked) |
| AI agent | Read-only tool allowlist, call budget, caller's permissions, schema-gated output, logged runs, proposal only | `agents/exception_analyst.py` | ✓ |
| RAG | Role filter **before** ranking, passages treated as data, answers require valid citations, refusal when no source | `knowledge/rag.py` | ✓ |
| Errors | Uniform error body with correlation ID; internals never leaked | `errors.py` | ✓ |
| Headers | `nosniff`, `X-Frame-Options: DENY`, `no-referrer`, `no-store`; CORS allowlist | `main.py` | ✓ |
| Privacy | Data minimisation (e-mails only visible to user admins), configurable retention date per document, local LLM (no third-party processor) | various | partial |

## Known gaps (tracked)
- No MFA yet; no refresh tokens (re-login after 60 min).
- Malware scanning of uploads (e.g. ClamAV) not yet integrated.
- In-memory IP rate limit is per process — use a shared store (Redis) when scaling out.
- The browser demo enforces permissions client-side only — it is a demonstration, not a security boundary.
- Retention deletion job and data-subject export not implemented.
