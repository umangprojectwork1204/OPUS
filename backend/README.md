# OPUS backend

FastAPI · SQLAlchemy 2 · Alembic · PostgreSQL 16 · pytest. Python ≥ 3.11.

## Run without Docker
```bash
python3 -m venv .venv && .venv/bin/pip install -e ".[dev]"
# PostgreSQL with two roles: opus_owner (owns tables, runs migrations) and opus_app (runtime, RLS applies)
createuser opus_owner -P; createuser opus_app -P; createdb -O opus_owner opus
export OPUS_DATABASE_URL=postgresql+psycopg://opus_app:opus@localhost:5432/opus
export OPUS_MIGRATION_DATABASE_URL=postgresql+psycopg://opus_owner:opus@localhost:5432/opus
.venv/bin/alembic upgrade head
.venv/bin/python -m app.seed
.venv/bin/uvicorn app.main:app --reload      # http://localhost:8000/docs
```

## Tests
Tests need a PostgreSQL database `opus_test` owned by `opus_owner` (default `localhost:5433`, override with `OPUS_TEST_PG_HOST/PORT/DB`). The suite drops and re-creates the schema, migrates and seeds.
```bash
.venv/bin/pytest
```

## Configuration (`OPUS_*` environment variables)
| Variable | Default | Notes |
|---|---|---|
| `ENV` | development | `production` disables `/docs` and requires a real `JWT_SECRET` |
| `DATABASE_URL` / `MIGRATION_DATABASE_URL` | local | runtime vs. owner role |
| `JWT_SECRET` | dev value | ≥ 32 chars |
| `STORAGE_DIR` | `./var/storage` | original documents (write-once) |
| `EXTRACTOR` | heuristic | `heuristic` · `ollama` · `ensemble` |
| `LLM_PROVIDER` | none | `ollama` enables LLM summaries and RAG answer generation |
| `OLLAMA_URL` / `OLLAMA_MODEL` | `localhost:11434` / `qwen2.5:7b-instruct` | any local instruct model |

## Layout
```
app/domain/      pure business logic (money, validation, matching, workflow, XRechnung parser)
app/extraction/  PDF text, rule-based + LLM extractors, ensemble pipeline
app/agents/      exception analyst (read-only)
app/knowledge/   policy RAG (BM25, citations, role filtering)
app/routers/     HTTP API
app/services.py  orchestration: persistence + rules + workflow + audit
migrations/      Alembic (0002 = RLS policies and grants)
```

## Scheduled jobs
```bash
python -m app.jobs poll-mailbox --tenant musterwerk     # IMAP: OPUS_IMAP_HOST/PORT/USER/PASSWORD/FOLDER
python -m app.jobs retry-exports --tenant musterwerk    # retries failed export jobs
```

## Database roles
`opus_owner` (migrations) · `opus_app` (runtime, RLS forced, audit append-only) · `opus_backup` (read-only, BYPASSRLS, for `pg_dump`). Create them with `../scripts/ci-db-setup.sh`.

## Load test
`python scripts/loadtest.py --users 10 --seconds 20` — results in `../docs/release-checklist.md`.
