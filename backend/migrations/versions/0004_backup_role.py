"""Read-only backup role.

Forced row-level security hides all rows from the table owner, so pg_dump needs a dedicated role with
BYPASSRLS. The role is created by an administrator (BYPASSRLS requires superuser), e.g.:

    CREATE ROLE opus_backup LOGIN PASSWORD '…' BYPASSRLS;

This migration grants it read-only access. It has no write privileges at all.

Revision ID: 0004
Revises: 0003
"""

import os

from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

ROLE = os.environ.get("OPUS_BACKUP_DB_ROLE", "opus_backup")


def upgrade() -> None:
    op.execute(f"""
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{ROLE}') THEN
        GRANT USAGE ON SCHEMA public TO {ROLE};
        GRANT SELECT ON ALL TABLES IN SCHEMA public TO {ROLE};
        GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO {ROLE};
        ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO {ROLE};
      END IF;
    END $$;
    """)


def downgrade() -> None:
    op.execute(f"""
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{ROLE}') THEN
        REVOKE SELECT ON ALL TABLES IN SCHEMA public FROM {ROLE};
        REVOKE SELECT ON ALL SEQUENCES IN SCHEMA public FROM {ROLE};
      END IF;
    END $$;
    """)
