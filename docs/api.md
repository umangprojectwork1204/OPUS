# OPUS API (v1) — overview

Interactive OpenAPI docs: `http://localhost:8000/docs` (disabled when `OPUS_ENV=production`).
All endpoints except login require `Authorization: Bearer <token>`. Errors: `{"error": {"code", "message", "details", "correlation_id"}}`.

| Method & path | Permission | Purpose |
|---|---|---|
| `POST /api/v1/auth/login` | — | Sign in (optional `tenant` slug) |
| `GET /api/v1/auth/me` | any | Current user, role, permissions |
| `POST /api/v1/auth/switch-tenant` | member | New token for another organisation |
| `POST /api/v1/auth/logout-all` · `change-password` | any | Revoke sessions / change password |
| `POST /api/v1/invoices/upload` | invoice:upload | Multipart upload (XML or PDF) → processed invoice |
| `GET /api/v1/invoices?status=&q=&limit=&offset=` | invoice:read | List (`status=open` = exception+returned+on_hold) |
| `GET /api/v1/invoices/{id}` | invoice:read | Detail incl. lines, evidence, checks, match, allowed actions |
| `GET /api/v1/invoices/{id}/document` | invoice:read | Original file |
| `PATCH /api/v1/invoices/{id}/fields` | invoice:correct | Correct/verify a field (reason required) |
| `POST /api/v1/invoices/{id}/submit` | invoice:submit | Send to approval (justification if deviations) |
| `POST /api/v1/invoices/{id}/decision` | invoice:decide | approved / rejected / returned (+ `version` for optimistic lock) |
| `POST /api/v1/invoices/{id}/comments` | invoice:comment | Add comment |
| `GET /api/v1/invoices/{id}/history` | invoice:read | Audit events of the invoice |
| `POST /api/v1/invoices/export` | invoice:export | CSV of approved invoices → status exported |
| `GET /api/v1/suppliers` · `POST` | masterdata:read / write | Supplier master data |
| `GET /api/v1/purchase-orders[/{number}]` | masterdata:read | POs with received quantities, receipts, invoices |
| `POST /api/v1/goods-receipts` | masterdata:write | Post goods receipt → re-checks invoices on hold |
| `GET /api/v1/settings` · `PUT` | read / settings:write | Tolerances, threshold, three-way flag (versioned) |
| `GET /api/v1/users` · `POST` · `PUT /users/{id}/role` | read / users:manage | Members and roles |
| `GET /api/v1/roles` | read | Role → permission matrix |
| `GET /api/v1/audit` · `/audit/verify` | audit:read | Audit log, hash-chain verification |
| `GET /api/v1/analytics/overview?days=` | analytics:read | KPIs with metric definitions |
| `POST /api/v1/agents/exception-analyst/{id}` | agent:run | Read-only exception analysis (proposal) |
| `GET /api/v1/agents/runs` | audit:read | Agent run log |
| `GET /api/v1/knowledge` · `POST` | knowledge:read / write | Policy documents (role-restricted) |
| `POST /api/v1/knowledge/ask` | knowledge:read | Cited answer or refusal |
| `GET /health` | — | Liveness + database check |

## Integration endpoints (v0.3)
Machine endpoints authenticate with `X-API-Key` (scoped); user endpoints with the bearer token.

| Method & path | Auth | Purpose |
|---|---|---|
| `GET/POST /api/v1/integrations/api-keys` · `POST …/{id}/revoke` | users:manage | Manage API keys (key shown once) |
| `POST /api/v1/intake/documents` | key scope `intake:upload` | Upload one XML/PDF file |
| `POST /api/v1/intake/email` | key scope `intake:email` | Raw RFC 822 message (`message/rfc822`) |
| `GET /api/v1/intake/emails` | invoice:read | Intake log |
| `POST /api/v1/integrations/purchase-orders` | key scope `po:import` | Import POs from ERP (immutable once imported) |
| `POST /api/v1/purchase-orders/import` | masterdata:write | Same, for signed-in users |
| `GET/POST /api/v1/integrations/connections` | read / integrations:manage | `mock_erp` or `webhook` connectors |
| `POST /api/v1/integrations/export` | invoice:export | Start export job (`idempotency_key` required) |
| `GET /api/v1/integrations/export-jobs` · `POST …/{id}/retry` | read / invoice:export | Job status, retry / re-drive |
| `GET /metrics` | optional bearer `OPUS_METRICS_TOKEN` | Prometheus metrics |

`GET /api/v1/invoices?expand=true` returns full details (used by the UI); invoice details include `conformance`, `history`, `source_channel`, `erp_reference`.

### Webhook signature (receiver side)
```
signature = "sha256=" + HMAC_SHA256(secret, X-OPUS-Timestamp + "." + raw_body)
```
Reject if the timestamp is older than 5 minutes or the signature differs (constant-time compare). Deduplicate on `Idempotency-Key`.
