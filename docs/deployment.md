# Deployment guide

OPUS has two deployable parts. Both run on free or open-source infrastructure.

| Part | What | Recommended |
|---|---|---|
| Frontend | Static files (`npm run build` → `out/`) | Vercel Hobby, Cloudflare Pages or Netlify |
| Backend | FastAPI + PostgreSQL + file storage | Docker Compose on one Linux VM (own laptop/server for the demo) |

## 1. Public demo (no backend)
Import the GitHub repository into Vercel/Cloudflare/Netlify. Build command `npm run build`, output `out`. Do **not** set `NEXT_PUBLIC_API_URL` → the site runs the in-browser demo with synthetic data.

## 2. Full stack (live mode)
```bash
# on the server (Docker installed)
git clone https://github.com/umangprojectwork1204/OPUS.git && cd OPUS
cp .env.example .env            # then edit secrets (see below)
docker compose up -d db api
docker compose exec api python -m app.seed      # optional demo data
```
Build the frontend against it:
```bash
NEXT_PUBLIC_API_URL=https://api.your-domain.example npm run build   # deploy out/ to the static host
```
and allow that origin on the API: `OPUS_CORS_ORIGINS='["https://your-frontend.example"]'`.

Put a TLS-terminating reverse proxy in front of the API (e.g. Caddy, which obtains free certificates automatically).

### Required production settings
| Variable | Why |
|---|---|
| `OPUS_ENV=production` | disables `/docs`, enforces secrets below |
| `OPUS_JWT_SECRET` | ≥ 32 random chars; signs session tokens |
| `OPUS_SECRET_KEY` | ≥ 32 random chars; encrypts connector secrets — **back it up separately**, without it webhook secrets cannot be decrypted |
| `OPUS_DATABASE_URL` | runtime role `opus_app` (no table ownership → RLS always applies) |
| `OPUS_MIGRATION_DATABASE_URL` | owner role, used only for `alembic upgrade` |
| `OPUS_CORS_ORIGINS` | exact frontend origin(s) |
| `OPUS_LOG_FORMAT=json` | structured logs |
| `OPUS_METRICS_TOKEN` | protects `/metrics` |

Generate secrets with `python -c "import secrets; print(secrets.token_urlsafe(48))"`.

### Database roles
| Role | Purpose | Privileges |
|---|---|---|
| `opus_owner` | owns schema, runs migrations | DDL |
| `opus_app` | runtime API | DML on tenant tables, **INSERT/SELECT only** on `audit_events`; RLS forced |
| `opus_backup` | `pg_dump` | SELECT only, `BYPASSRLS` (created by an administrator) |

`scripts/ci-db-setup.sh` creates them on a fresh server.

### Optional components
| Component | Enable with |
|---|---|
| Local AI extraction (Ollama) | `docker compose --profile ai up -d`, `OPUS_EXTRACTOR=ensemble`, `OPUS_LLM_PROVIDER=ollama` |
| Official XRechnung validation | run the KoSIT validator in daemon mode, set `OPUS_KOSIT_URL` |
| Mailbox intake | cron `python -m app.jobs poll-mailbox --tenant <slug>` with `OPUS_IMAP_HOST/USER/PASSWORD` |
| Export retries | cron `python -m app.jobs retry-exports --tenant <slug>` |

## 3. Upgrades
1. `scripts/backup.sh` (see runbook).
2. `git pull && docker compose build api`.
3. `docker compose run --rm api alembic upgrade head`.
4. `docker compose up -d api` → check `/health`, then `GET /api/v1/audit/verify` as an auditor.

Rollback: redeploy the previous image; if a migration must be reverted, `alembic downgrade -1` (migrations ship with downgrades) or restore the backup taken in step 1.
