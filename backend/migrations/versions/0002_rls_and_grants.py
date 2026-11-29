"""Row-level security on tenant tables, least-privilege grants, append-only audit log.

Revision ID: 0002
Revises: 0001
"""

import os

from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

TENANT_TABLES = [
    "tenant_settings", "suppliers", "purchase_orders", "po_lines", "goods_receipts", "gr_lines",
    "documents", "invoices", "invoice_lines", "field_corrections", "comments", "validation_runs",
    "approval_decisions", "audit_events", "agent_runs", "knowledge_documents", "knowledge_chunks",
]
APP_ROLE = os.environ.get("OPUS_APP_DB_ROLE", "opus_app")


def upgrade() -> None:
    for t in TENANT_TABLES:
        op.execute(f"ALTER TABLE {t} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {t} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {t} "
            f"USING (tenant_id::text = current_setting('app.tenant_id', true)) "
            f"WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true))"
        )
    op.execute(f"""
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{APP_ROLE}') THEN
        GRANT USAGE ON SCHEMA public TO {APP_ROLE};
        GRANT SELECT, UPDATE ON tenants TO {APP_ROLE};
        GRANT SELECT, INSERT, UPDATE ON users, memberships TO {APP_ROLE};
        GRANT SELECT, INSERT, UPDATE, DELETE ON {", ".join(t for t in TENANT_TABLES if t != "audit_events")} TO {APP_ROLE};
        -- Audit log is append-only for the application: no UPDATE, no DELETE.
        GRANT SELECT, INSERT ON audit_events TO {APP_ROLE};
      END IF;
    END $$;
    """)


def downgrade() -> None:
    for t in TENANT_TABLES:
        op.execute(f"DROP POLICY IF EXISTS tenant_isolation ON {t}")
        op.execute(f"ALTER TABLE {t} NO FORCE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {t} DISABLE ROW LEVEL SECURITY")
