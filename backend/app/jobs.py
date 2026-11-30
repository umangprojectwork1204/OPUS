"""Command-line jobs for cron / systemd timers (free, no queue infrastructure needed).

    python -m app.jobs poll-mailbox --tenant musterwerk     # fetch UNSEEN mails via IMAP (OPUS_IMAP_* env)
    python -m app.jobs retry-exports --tenant musterwerk    # retry failed export jobs
"""

import argparse
import imaplib
import logging
import os
import sys

from sqlalchemy import select

from .config import get_settings
from .db import tenant_session
from .deps import Ctx
from .errors import ApiError
from .models import ExportJob, Membership, Tenant, User

log = logging.getLogger("opus.jobs")


def _system_ctx(slug: str) -> Ctx:
    """Acts as the tenant's first admin, labelled as a scheduled job in the audit trail."""
    with tenant_session(None, get_settings().migration_database_url) as s:
        t = s.execute(select(Tenant).where(Tenant.slug == slug)).scalar_one_or_none()
        if not t:
            raise SystemExit(f"Unknown tenant '{slug}'")
        m = s.execute(select(Membership).where(Membership.tenant_id == t.id, Membership.role == "admin")).scalars().first()
        if not m:
            raise SystemExit("Tenant has no admin to own scheduled jobs.")
        u = s.get(User, m.user_id)
        return Ctx(u.id, t.id, "integration", f"Scheduled job (owner {u.name})", u.email, "job")


def poll_mailbox(ctx: Ctx, imap=None, limit: int = 50) -> list[dict]:
    """Fetch unseen messages, process each, mark as seen only after it was stored."""
    from .routers.integrations import process_email

    if imap is None:
        imap = imaplib.IMAP4_SSL(os.environ["OPUS_IMAP_HOST"], int(os.environ.get("OPUS_IMAP_PORT", "993")))
        imap.login(os.environ["OPUS_IMAP_USER"], os.environ["OPUS_IMAP_PASSWORD"])
    imap.select(os.environ.get("OPUS_IMAP_FOLDER", "INBOX"))
    _, data = imap.search(None, "UNSEEN")
    results = []
    for num in (data[0].split() if data and data[0] else [])[:limit]:
        _, msg_data = imap.fetch(num, "(RFC822)")
        raw = next((p[1] for p in msg_data if isinstance(p, tuple)), b"")
        try:
            with tenant_session(ctx.tenant_id) as s:
                results.append(process_email(s, ctx, raw))
        except ApiError as e:
            results.append({"status": "error", "code": e.code, "message": e.message})
        imap.store(num, "+FLAGS", "\\Seen")
    return results


def retry_exports(ctx: Ctx) -> list[dict]:
    from .routers.integrations import _job_out, run_job

    out = []
    with tenant_session(ctx.tenant_id) as s:
        for job in s.execute(select(ExportJob).where(ExportJob.tenant_id == ctx.tenant_id, ExportJob.status == "failed")).scalars():
            out.append(_job_out(run_job(s, ctx, job)))
    return out


def main(argv: list[str] | None = None) -> None:
    p = argparse.ArgumentParser()
    p.add_argument("command", choices=["poll-mailbox", "retry-exports"])
    p.add_argument("--tenant", required=True)
    a = p.parse_args(argv)
    ctx = _system_ctx(a.tenant)
    res = poll_mailbox(ctx) if a.command == "poll-mailbox" else retry_exports(ctx)
    print(f"{a.command}: {len(res)} item(s)")
    for r in res:
        print(" ", r.get("status"), r.get("id", ""), r.get("last_error", "") or r.get("message", ""))


if __name__ == "__main__":
    main(sys.argv[1:])
