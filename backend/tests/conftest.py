"""Test setup: a dedicated PostgreSQL database, migrated and seeded once per session.

Uses the real runtime role (non-owner) so row-level security is exercised exactly as in production.
Set OPUS_TEST_PG_HOST/PORT to point elsewhere; tests that need Postgres are skipped if it is unreachable."""

import os
import tempfile

import pytest

HOST = os.environ.get("OPUS_TEST_PG_HOST", "localhost")
PORT = os.environ.get("OPUS_TEST_PG_PORT", "5433")
DB = os.environ.get("OPUS_TEST_PG_DB", "opus_test")
os.environ["OPUS_DATABASE_URL"] = f"postgresql+psycopg://opus_app:opus@{HOST}:{PORT}/{DB}"
os.environ["OPUS_MIGRATION_DATABASE_URL"] = f"postgresql+psycopg://opus_owner:opus@{HOST}:{PORT}/{DB}"
os.environ["OPUS_STORAGE_DIR"] = tempfile.mkdtemp(prefix="opus-test-storage-")
os.environ["OPUS_EXTRACTOR"] = "heuristic"
os.environ["OPUS_LLM_PROVIDER"] = "none"

from sqlalchemy import create_engine, text  # noqa: E402

from app.seed import DEMO_PASSWORD  # noqa: E402


def _pg_available() -> bool:
    try:
        with create_engine(os.environ["OPUS_MIGRATION_DATABASE_URL"]).connect() as c:
            c.execute(text("SELECT 1"))
        return True
    except Exception:
        return False


PG = _pg_available()
requires_pg = pytest.mark.skipif(not PG, reason="PostgreSQL test database not reachable")


@pytest.fixture(scope="session")
def seeded():
    if not PG:
        pytest.skip("PostgreSQL test database not reachable")
    from alembic import command
    from alembic.config import Config

    from app.seed import seed

    eng = create_engine(os.environ["OPUS_MIGRATION_DATABASE_URL"])
    with eng.begin() as c:
        c.execute(text("DROP SCHEMA public CASCADE"))
        c.execute(text("CREATE SCHEMA public"))
    eng.dispose()
    cfg = Config(os.path.join(os.path.dirname(__file__), "..", "alembic.ini"))
    cfg.set_main_option("script_location", os.path.join(os.path.dirname(__file__), "..", "migrations"))
    command.upgrade(cfg, "head")
    seed()
    return True


@pytest.fixture(scope="session")
def client(seeded):
    from fastapi.testclient import TestClient

    from app.main import app

    return TestClient(app)


@pytest.fixture(scope="session")
def tokens(client):
    out = {}
    for role, email in [("clerk", "lena.fischer"), ("approver", "jonas.weber"), ("manager", "miriam.koch"),
                        ("admin", "tobias.braun"), ("auditor", "anna.schulz")]:
        r = client.post("/api/v1/auth/login", json={"email": f"{email}@musterwerk.example", "password": DEMO_PASSWORD})
        assert r.status_code == 200, r.text
        out[role] = r.json()["access_token"]
    r = client.post("/api/v1/auth/login", json={"email": "max.muster@beispiel.example", "password": DEMO_PASSWORD})
    out["other_tenant"] = r.json()["access_token"]
    return out


def auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}
