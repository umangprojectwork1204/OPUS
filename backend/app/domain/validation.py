"""Deterministic, versioned invoice validation rules. Engineering checks — not tax or legal advice."""

import re
from dataclasses import asdict, dataclass
from datetime import date
from decimal import Decimal

from .money import fmt, line_net, vat_of
from .types import InvoiceData, PriorInvoice

RULESET_VERSION = "DE-AP-1.2.0"
ALLOWED_DE_VAT_RATES = {Decimal("0"), Decimal("7"), Decimal("19")}


@dataclass
class RuleResult:
    id: str
    name: str
    severity: str  # pass | warning | error | skipped
    message: str

    def as_dict(self) -> dict:
        return asdict(self)


@dataclass
class ValidationContext:
    today: date
    prior_invoices: list[PriorInvoice]
    known_vat_ids: set[str]
    low_confidence_pct: int = 85


def is_valid_vat_id(vat_id: str) -> bool:
    v = re.sub(r"\s", "", vat_id).upper()
    if v.startswith("DE"):
        return re.fullmatch(r"DE\d{9}", v) is not None
    return re.fullmatch(r"[A-Z]{2}[0-9A-Z]{2,12}", v) is not None


def computed_totals(inv: InvoiceData) -> tuple[int, int, dict[Decimal, int]]:
    by_rate: dict[Decimal, int] = {}
    for line in inv.lines:
        by_rate[line.vat_rate] = by_rate.get(line.vat_rate, 0) + line_net(line.quantity, line.unit_price_cents)
    net = sum(by_rate.values())
    vat = sum(vat_of(n, r) for r, n in by_rate.items())
    return net, vat, by_rate


def _norm(s: str) -> str:
    return re.sub(r"\s", "", s).upper()


def validate(inv: InvoiceData, ctx: ValidationContext) -> list[RuleResult]:
    r: list[RuleResult] = []
    cur = inv.currency

    missing = [
        label
        for label, value in [
            ("invoice number", inv.invoice_number),
            ("supplier name", inv.supplier_name),
            ("supplier VAT ID", inv.supplier_vat_id),
            ("issue date", inv.issue_date),
            ("gross total", inv.gross_cents),
        ]
        if not value
    ]
    r.append(RuleResult("R01", "Required fields present", "error" if missing else "pass",
                        f"Missing: {', '.join(missing)}." if missing else "All mandatory header fields are present."))

    if not inv.supplier_vat_id:
        r.append(RuleResult("R02", "Supplier VAT ID format", "skipped", "No VAT ID to check."))
    else:
        ok = is_valid_vat_id(inv.supplier_vat_id)
        r.append(RuleResult("R02", "Supplier VAT ID format", "pass" if ok else "error",
                            f"{inv.supplier_vat_id} has a valid format (format check only, not a VIES lookup)." if ok
                            else f"{inv.supplier_vat_id} does not match the expected format (DE + 9 digits)."))

    net, vat, by_rate = computed_totals(inv)
    if not inv.lines:
        r.append(RuleResult("R03", "Line items sum to net total", "warning", "No line items captured."))
    else:
        diff = net - inv.net_cents
        r.append(RuleResult("R03", "Line items sum to net total", "pass" if diff == 0 else "error",
                            f"Line items add up to {fmt(net, cur)}." if diff == 0 else
                            f"Line items add up to {fmt(net, cur)}, but the invoice states {fmt(inv.net_cents, cur)} "
                            f"(difference {fmt(diff, cur)})."))

    sum_diff = inv.net_cents + inv.vat_cents - inv.gross_cents
    r.append(RuleResult("R04", "Net + VAT = gross", "pass" if sum_diff == 0 else "error",
                        f"{fmt(inv.net_cents, cur)} + {fmt(inv.vat_cents, cur)} = {fmt(inv.gross_cents, cur)}." if sum_diff == 0
                        else f"{fmt(inv.net_cents, cur)} + {fmt(inv.vat_cents, cur)} ≠ stated gross {fmt(inv.gross_cents, cur)}."))

    if not inv.lines:
        r.append(RuleResult("R05", "VAT amount consistent with rates", "skipped", "Needs line items."))
    else:
        d = abs(vat - inv.vat_cents)
        ok = d <= len(by_rate)  # allow 1 cent rounding per rate
        r.append(RuleResult("R05", "VAT amount consistent with rates", "pass" if ok else "error",
                            f"Calculated VAT {fmt(vat, cur)} matches the stated amount." if ok
                            else f"Calculated VAT is {fmt(vat, cur)}, stated VAT is {fmt(inv.vat_cents, cur)}."))

    odd = sorted({line.vat_rate for line in inv.lines} - ALLOWED_DE_VAT_RATES)
    r.append(RuleResult("R06", "VAT rates recognised",
                        "skipped" if not inv.lines else "warning" if odd else "pass",
                        f"Unusual VAT rate(s): {', '.join(f'{x}%' for x in odd)} — please check." if odd
                        else "All rates are 0%, 7% or 19%."))

    if inv.issue_date and inv.due_date:
        ok = inv.due_date >= inv.issue_date
        r.append(RuleResult("R07", "Due date after issue date", "pass" if ok else "error",
                            "Payment terms are plausible." if ok else "The due date is before the issue date."))
    else:
        r.append(RuleResult("R07", "Due date after issue date", "skipped", "Due date not stated."))

    if inv.issue_date:
        ok = inv.issue_date <= ctx.today
        r.append(RuleResult("R08", "Issue date not in the future", "pass" if ok else "error",
                            "Issue date is plausible." if ok else "Issue date lies in the future."))
    else:
        r.append(RuleResult("R08", "Issue date not in the future", "skipped", "No issue date."))

    exact = next((p for p in ctx.prior_invoices
                  if inv.invoice_number and _norm(p.invoice_number) == _norm(inv.invoice_number)
                  and _norm(p.supplier_vat_id) == _norm(inv.supplier_vat_id)), None)
    similar = None if exact else next((p for p in ctx.prior_invoices
                                       if p.supplier_vat_id == inv.supplier_vat_id and p.gross_cents == inv.gross_cents
                                       and p.issue_date == inv.issue_date and inv.gross_cents), None)
    r.append(RuleResult("R09", "Duplicate check", "error" if exact else "warning" if similar else "pass",
                        f"Same supplier and invoice number as {exact.ref} — possible duplicate." if exact else
                        f"Same supplier, amount and date as {similar.ref} — please confirm it is not a duplicate." if similar
                        else "No duplicate found."))

    known = _norm(inv.supplier_vat_id) in {_norm(v) for v in ctx.known_vat_ids}
    r.append(RuleResult("R10", "Supplier in master data", "pass" if known else "warning",
                        "Supplier is registered in master data." if known else "Supplier VAT ID not found in master data."))

    threshold = ctx.low_confidence_pct / 100
    low = [k for k, e in (inv.evidence or {}).items()
           if e and float(e.get("confidence", 1)) < threshold and k not in inv.reviewed_fields]
    r.append(RuleResult("R11", "Extraction confidence", "warning" if low else "pass",
                        f"{len(low)} field(s) below {ctx.low_confidence_pct}% confidence need review: {', '.join(sorted(low))}."
                        if low else "All fields are confident or have been reviewed."))

    # R12 (new in 1.1.0): currency must be EUR for the German MVP scope
    r.append(RuleResult("R12", "Currency supported", "pass" if inv.currency == "EUR" else "warning",
                        "EUR invoice." if inv.currency == "EUR" else f"Currency {inv.currency} is outside the MVP scope (EUR)."))
    # R13 (new in 1.2.0): structured e-invoice conformance (selected EN 16931 / XRechnung rules)
    if not inv.structured:
        r.append(RuleResult("R13", "E-invoice conformance", "skipped",
                            "Not a structured e-invoice (PDF/paper). Check whether an e-invoice was required for this transaction."))
    elif inv.conformance_failures:
        r.append(RuleResult("R13", "E-invoice conformance", "warning",
                            f"{inv.conformance_failures} selected EN 16931/XRechnung rule(s) failed — see conformance details."))
    else:
        r.append(RuleResult("R13", "E-invoice conformance", "pass",
                            "Selected EN 16931/XRechnung rules passed (subset; not a full KoSIT validation)."))
    return r


def counts(results: list[RuleResult]) -> tuple[int, int]:
    return (sum(1 for x in results if x.severity == "error"), sum(1 for x in results if x.severity == "warning"))
