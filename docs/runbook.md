# Operations runbook

## Health and monitoring
| Check | How | Healthy |
|---|---|---|
| Liveness + DB | `GET /health` | `{"status":"ok","database":true}` |
| Traffic, latency, errors | `GET /metrics` (Prometheus format, bearer `OPUS_METRICS_TOKEN`) | 5xx rate ≈ 0, p95 < 500 ms |
| Audit integrity | `GET /api/v1/audit/verify` (auditor/manager/admin) | `ok: true` |
| Integrations | `GET /api/v1/integrations/export-jobs` | no `dead_letter` jobs |
| Logs | JSON lines on stdout (`OPUS_LOG_FORMAT=json`) | search by `correlation_id` from the error message a user reports |

Every API error body contains a `correlation_id`; the same ID is in the `X-Request-ID` response header and in the access log line.

## Backups
```bash
PGURL=postgresql://opus_backup:***@db:5432/opus STORAGE_DIR=/data scripts/backup.sh /backups
```
Creates `db.dump`, `storage.tar.gz`, `SHA256SUMS`. Schedule daily (cron/systemd timer), keep copies off the server, and **back up `OPUS_SECRET_KEY` separately**.

### Restore (tested 2026-11-30)
```bash
createdb -O opus_owner opus_restore
PGURL=postgresql://opus_owner:***@db:5432/opus_restore STORAGE_DIR=/data-restore scripts/restore.sh /backups/opus-<stamp>
```
Then point the API at the restored database and verify each tenant's audit chain. A restore drill on 2026-11-30 produced identical invoice/document counts, 21 restored RLS policies and intact hash chains for both tenants.

## Incidents
| Symptom | Likely cause | Action |
|---|---|---|
| `/health` → `database:false` | DB down / credentials | check DB container, `OPUS_DATABASE_URL`; API recovers automatically (`pool_pre_ping`) |
| Users get 401 after deploy | `OPUS_JWT_SECRET` changed | expected: users sign in again |
| Webhook connection errors "cannot be decrypted" | `OPUS_SECRET_KEY` changed/lost | restore the key; otherwise re-enter connector secrets |
| Export job `dead_letter` | ERP/webhook down or rejecting | fix cause, then `POST /integrations/export-jobs/{id}/retry` (re-drive is audited); export is idempotent per job |
| Audit verify `ok:false` | data changed outside the app | **security incident**: freeze access, preserve DB copy, compare with last backup, inform data protection officer |
| Suspected credential leak | — | revoke API keys (`/integrations/api-keys/{id}/revoke`), `POST /auth/logout-all` for affected users, rotate `OPUS_JWT_SECRET` (logs everyone out) |
| Email intake rejects mail | sender not on allowlist / duplicate Message-ID | check `GET /intake/emails`; adjust `email_allowed_domains` in settings |

## Routine tasks
- **Rotate API key:** create new key → update gateway → revoke old key.
- **Add user:** admin → `POST /users` (temporary password is returned once; deliver out-of-band).
- **Change role:** `PUT /users/{id}/role` — the user's sessions are revoked automatically.
- **Tolerances / thresholds:** Settings page (versioned, audited).
