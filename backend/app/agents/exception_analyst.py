"""Phase 8 — Exception Analyst: a narrowly scoped, read-only AI agent.

Purpose:      explain why an invoice is in the exception queue and propose a next step.
Tools:        fixed allowlist of read-only, tenant-scoped functions (below). No write tools exist.
Permissions:  runs with the caller's tenant and role; it cannot see more than the caller.
Limits:       max 6 tool calls, bounded output size, LLM optional with deterministic fallback.
Human control: output is a *proposal*; actions are taken by people through the normal workflow.
Logging:      every run is stored (AgentRun) and recorded in the audit trail.
"""

import json
import time
from typing import Literal

from pydantic import BaseModel, Field, ValidationError
from sqlalchemy.orm import Session

from .. import audit, llm, services
from ..deps import Ctx
from ..knowledge import rag
from ..models import AgentRun, Invoice

AGENT = "exception-analyst"
VERSION = "1.0.0"
MAX_TOOL_CALLS = 6

Action = Literal["approve_with_justification", "correct_data", "request_credit_note", "contact_supplier",
                 "wait_for_goods_receipt", "assign_purchase_order", "reject_duplicate", "no_action_needed"]


class Cause(BaseModel):
    code: str = Field(max_length=40)
    text: str = Field(max_length=400)


class AgentOutput(BaseModel):
    summary: str = Field(max_length=800)
    causes: list[Cause] = Field(max_length=10)
    recommended_action: Action
    rationale: str = Field(max_length=600)
    policy_citations: list[dict] = Field(default_factory=list, max_length=5)
    disclaimer: str = "Proposal only. A human must review and take any action through the approval workflow."


# ---------------------------------------------------------------- tool allowlist (read-only)
def tool_invoice(s, ctx, inv: Invoice) -> dict:
    return {"id": inv.display_id, "status": inv.status, "supplier": inv.supplier_name, "gross_cents": inv.gross_cents,
            "po_number": inv.po_number, "lines": len(inv.lines)}


def tool_validation(s, ctx, inv: Invoice) -> list[dict]:
    run = services.latest_run(s, inv)
    return [r for r in run.results if r["severity"] in ("error", "warning")] if run else []


def tool_match(s, ctx, inv: Invoice) -> dict:
    run = services.latest_run(s, inv)
    return run.match if run else {}


def tool_policies(s, ctx, query: str) -> list[dict]:
    return [{"document": h.doc.title, "section": h.chunk.heading, "excerpt": h.chunk.text[:300], "chunk_id": str(h.chunk.id)}
            for h in rag.search(s, ctx.tenant_id, ctx.role, query, k=2) if h.score >= rag.MIN_SCORE]


TOOLS = {"get_invoice": tool_invoice, "get_validation_results": tool_validation, "get_match_result": tool_match,
         "search_policies": tool_policies}


# ---------------------------------------------------------------- deterministic analysis
def _analyse(inv_t: dict, failed: list[dict], match: dict) -> tuple[list[Cause], str, str]:
    causes = [Cause(code=r["id"], text=r["message"]) for r in failed]
    outcome = match.get("outcome", "")
    for line in match.get("lines", []):
        if line.get("outcome") in ("mismatch", "unmatched"):
            causes.append(Cause(code=f"LINE-{line['line_no']}", text=" ".join(line.get("notes", []))[:400]))
    ids = {c.code for c in causes}
    if "R09" in ids:
        return causes, "reject_duplicate", "A matching earlier invoice exists; paying twice is the main risk."
    if ids & {"R01", "R03", "R04", "R05", "R07", "R11"}:
        return causes, "correct_data", "Captured data is incomplete or inconsistent; verify against the original document first."
    if outcome == "awaiting_goods_receipt":
        return causes, "wait_for_goods_receipt", "Three-way match requires a goods receipt before the invoice can be approved."
    if outcome in ("no_po_reference", "po_not_found"):
        return causes, "assign_purchase_order", "Without a valid PO the invoice cannot be matched; assign the correct PO or justify a non-PO invoice."
    if outcome == "mismatch":
        notes = " ".join(" ".join(l.get("notes", [])) for l in match.get("lines", []))
        if "above" in " ".join(match.get("explanation", [])) or "Unit price" in notes:
            return causes, "request_credit_note", "Invoiced prices exceed the agreed PO prices beyond tolerance."
        return causes, "contact_supplier", "Quantities or lines do not agree with the PO/goods receipts."
    if "R02" in ids or "R10" in ids:
        return causes, "contact_supplier", "Supplier identity could not be confirmed against master data."
    return causes, "no_action_needed", "No blocking issue found."


def run(s: Session, ctx: Ctx, inv: Invoice) -> dict:
    started = time.monotonic()
    calls: list[dict] = []

    def call(name: str, *args):
        if name not in TOOLS:
            raise PermissionError(f"Tool {name} is not on the allowlist")
        if len(calls) >= MAX_TOOL_CALLS:
            raise RuntimeError("Tool-call budget exhausted")
        result = TOOLS[name](s, ctx, *args)
        calls.append({"tool": name, "args": [a if isinstance(a, str) else getattr(a, "display_id", "?") for a in args]})
        return result

    inv_t = call("get_invoice", inv)
    failed = call("get_validation_results", inv)
    match = call("get_match_result", inv)
    causes, action, rationale = _analyse(inv_t, failed, match)
    query = " ".join([c.text for c in causes[:3]] + [action.replace("_", " ")])
    policies = call("search_policies", query) if query.strip() else []

    status, provider = "ok", "deterministic"
    summary = (f"{inv_t['id']} from {inv_t['supplier'] or 'an unknown supplier'} needs attention: "
               + ("; ".join(c.text for c in causes[:3]) if causes else "no blocking issue was found") + ".")
    if llm.enabled():
        facts = json.dumps({"invoice": inv_t, "issues": [c.model_dump() for c in causes],
                            "match_explanation": match.get("explanation", []), "proposed_action": action}, ensure_ascii=False)
        try:
            text = llm.chat("You write a 2-3 sentence plain-language summary for an accounts-payable clerk. Use only the facts "
                            "given as JSON. Do not add numbers that are not in the facts. Do not recommend a different action.",
                            facts)
            if 20 < len(text) < 800:
                summary, provider = text.strip(), "llm"
        except llm.LlmUnavailable:
            status = "fallback"

    out = AgentOutput(summary=summary[:800], causes=causes[:10], recommended_action=action, rationale=rationale,
                      policy_citations=policies[:5])
    try:  # final schema gate — anything invalid is never shown
        out = AgentOutput.model_validate(out.model_dump())
    except ValidationError:
        status = "failed"
    ms = int((time.monotonic() - started) * 1000)
    rec = AgentRun(tenant_id=ctx.tenant_id, agent=AGENT, agent_version=VERSION, provider=provider, invoice_id=inv.id,
                   tools_called=calls, output=out.model_dump(), status=status, latency_ms=ms, created_by=ctx.user_id)
    s.add(rec)
    audit.record(s, ctx.tenant_id, "agent.run", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role,
                 entity_type="invoice", entity_id=inv.display_id,
                 detail=f"{AGENT} v{VERSION} ({provider}) proposed '{action}' using {len(calls)} read-only tool call(s).")
    return {"agent": AGENT, "version": VERSION, "provider": provider, "status": status, "latency_ms": ms,
            "tools_called": calls, **out.model_dump()}
