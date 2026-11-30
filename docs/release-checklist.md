# Release readiness — Phase 12 (status 2026-11-30, v0.3.0)

Legend: ✅ done with evidence · ⚠️ partial · ❌ open. Evidence = command that was actually run.

## Functional
| Gate | Status | Evidence |
|---|---|---|
| Invoice-to-approval flow end to end (demo) | ✅ | `node e2e/demo.mjs` — all checks passed |
| Same flow against the real API, 4 roles + 2nd tenant | ✅ | `node e2e/live.mjs` — 12/12 checks passed |
| Backend unit + API + security tests | ✅ | `pytest` — 69 passed (PostgreSQL 16) |
| Frontend unit tests | ✅ | `npm test` — 26 passed |
| ZUGFeRD / XRechnung UBL+CII intake | ✅ | tests + live E2E |

## Security
| Gate | Status | Evidence |
|---|---|---|
| Tenant isolation (app + RLS) | ✅ | `test_row_level_security_blocks_unscoped_queries`, live E2E other-tenant check |
| Broken access control / SoD / approval limits | ✅ | API tests, live E2E |
| Upload hardening (type, size, XXE) | ✅ | `test_upload_validation`, `test_parser_blocks_xxe_and_garbage` |
| Append-only audit | ✅ | `test_audit_log_is_append_only_for_app_role` |
| Dependency audit | ✅ | `pip-audit`: no known vulnerabilities · `npm audit --omit=dev`: 0 |
| Static security lint | ✅ | `ruff --select S`: 2 findings reviewed (public demo password, OAuth `token_type`) and annotated |
| MFA | ❌ | not implemented |
| Malware scanning of uploads | ❌ | not implemented (ClamAV planned) |
| External penetration test | ❌ | not performed |

## Quality
| Gate | Status | Evidence |
|---|---|---|
| Accessibility (WCAG 2.1 AA rules, axe-core) | ✅ | `node e2e/a11y.mjs` — 10 pages × light/dark, 0 serious/critical (after contrast fixes) |
| Responsive (375 px) | ✅ | demo E2E: no horizontal scroll on 8 pages |
| Performance | ✅ | see below |
| Backup + restore drill | ✅ | runbook, restore verified 2026-11-30 |
| CI | ⚠️ | workflow in `.github/workflows/ci.yml`; first GitHub run pending |

### Performance (local, 4 vCPU container, PostgreSQL on same host, 2 uvicorn workers, 10 concurrent users, 20 s)
| Endpoint | p50 | p95 | p99 |
|---|---|---|---|
| `GET /invoices?limit=50` | 35 ms | 179 ms | 210 ms |
| `GET /invoices/{id}` | 37 ms | 184 ms | 216 ms |
| `GET /analytics/overview` | 41 ms | 231 ms | 271 ms |
Throughput 117 req/s, 0 errors. Before removing an N+1 query and adding a 2nd worker: 46 req/s, p50 168–254 ms. Small dataset (14 invoices) — re-measure with realistic volumes before a pilot. Analytics computes in Python and will need SQL aggregation at scale.

## Compliance & legal (cannot be closed by engineering)
| Gate | Status |
|---|---|
| Legal/tax review of e-invoicing assumptions (BMF guidance, GoBD) | ❌ requires qualified adviser |
| Data processing agreement, records of processing, DPIA decision | ⚠️ drafts in `docs/privacy.md` — require legal review |
| Full XRechnung validation | ⚠️ connector to KoSIT validator exists; validator not bundled |
