"""Phase 10 — operational KPIs. Every metric is computed from stored facts (no estimates)."""

from collections import Counter
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import services
from ..deps import Ctx, get_db, require
from ..models import AuditEvent, Invoice
from ..permissions import Perm

router = APIRouter(prefix="/analytics", tags=["analytics"])


def _utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


@router.get("/overview")
def overview(days: int = Query(default=14, ge=1, le=365), ctx: Ctx = Depends(require(Perm.ANALYTICS_READ)),
             s: Session = Depends(get_db)):
    since = datetime.now(timezone.utc) - timedelta(days=days)
    invoices = s.execute(select(Invoice).where(Invoice.tenant_id == ctx.tenant_id)).scalars().all()
    straight = set(s.execute(select(AuditEvent.entity_id).where(AuditEvent.tenant_id == ctx.tenant_id,
                                                                AuditEvent.action == "invoice.routed")).scalars())
    status = Counter(i.status for i in invoices)
    recent = [i for i in invoices if _utc(i.received_at) >= since]
    decided = [i for i in invoices if i.decided_at and i.status in ("approved", "exported")]
    hours = sorted((_utc(i.decided_at) - _utc(i.received_at)).total_seconds() / 3600 for i in decided)
    reasons = Counter()
    for i in invoices:
        if i.status in ("exception", "returned", "on_hold"):
            run = services.latest_run(s, i)
            if run:
                reasons.update(services.reasons(run))
    daily = []
    for d in range(days - 1, -1, -1):
        day = (datetime.now(timezone.utc) - timedelta(days=d)).date()
        todays = [i for i in recent if _utc(i.received_at).date() == day]
        daily.append({"date": day.isoformat(), "straight_through": sum(1 for i in todays if i.display_id in straight),
                      "routed_to_review": sum(1 for i in todays if i.display_id not in straight)})
    overdue = sum(1 for i in invoices if i.status in ("awaiting_approval", "exception", "returned", "on_hold")
                  and i.due_date and i.due_date < date.today())
    return {
        "period_days": days,
        "total": len(invoices),
        "received_in_period": len(recent),
        "by_status": dict(status),
        "straight_through_rate": round(100 * sum(1 for i in invoices if i.display_id in straight) / len(invoices), 1) if invoices else 0,
        "median_hours_to_decision": round(hours[len(hours) // 2], 1) if hours else None,
        "approved_value_cents": sum(i.gross_cents for i in decided),
        "open_value_cents": sum(i.gross_cents for i in invoices if i.status in ("awaiting_approval", "exception", "returned", "on_hold")),
        "overdue_open": overdue,
        "exception_reasons": reasons.most_common(8),
        "daily": daily,
        "definitions": {
            "straight_through_rate": "Share of invoices routed to approval automatically, without human correction.",
            "median_hours_to_decision": "Median time from receipt to approval for approved/exported invoices.",
        },
    }
