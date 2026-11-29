"""Deterministic two-/three-way matching: invoice ↔ purchase order ↔ goods receipts.

Three-way logic: the billable quantity of a PO line is what was *received* minus what was
*already invoiced* on earlier invoices. Invoicing more than that is a mismatch."""

from dataclasses import asdict, dataclass, field
from decimal import Decimal

from .money import fmt, line_net
from .types import InvoiceData, LineData, MatchSettings, POData, POLineData

OUTCOMES = ("matched", "within_tolerance", "mismatch", "awaiting_goods_receipt", "no_po_reference", "po_not_found")


@dataclass
class LineMatch:
    line_no: int
    description: str
    invoiced_qty: str
    unit_price_cents: int
    po_line_id: str | None = None
    ordered_qty: str | None = None
    received_qty: str | None = None
    previously_invoiced_qty: str | None = None
    po_unit_price_cents: int | None = None
    price_variance_pct: float | None = None
    outcome: str = "unmatched"  # ok | tolerance | mismatch | unmatched
    notes: list[str] = field(default_factory=list)


@dataclass
class MatchResult:
    outcome: str
    match_type: str  # 3-way | 2-way | none
    po_number: str | None
    lines: list[LineMatch]
    explanation: list[str]
    net_variance_cents: int = 0

    def as_dict(self) -> dict:
        return asdict(self)


def _q(d: Decimal) -> str:
    return format(d.normalize(), "f")


def _find_po_line(line: LineData, po: POData, index: int) -> POLineData | None:
    if line.sku:
        for p in po.lines:
            if p.sku == line.sku:
                return p
    for p in po.lines:
        if p.description.lower() == line.description.lower():
            return p
    return po.lines[index] if index < len(po.lines) else None


def match(
    inv: InvoiceData,
    po: POData | None,
    settings: MatchSettings,
    received_qty: dict[str, Decimal] | None = None,
    previously_invoiced_qty: dict[str, Decimal] | None = None,
) -> MatchResult:
    if not inv.po_number:
        return MatchResult("no_po_reference", "none", None, [],
                           ["The invoice does not reference a purchase order. A reviewer must assign one or justify a non-PO invoice."])
    if po is None:
        return MatchResult("po_not_found", "none", inv.po_number, [],
                           [f"Purchase order {inv.po_number} does not exist in the PO register."])

    received_qty = received_qty or {}
    prev = previously_invoiced_qty or {}
    three_way = settings.require_goods_receipt
    explanation: list[str] = []
    hard = False
    tolerance_used = False

    if po.supplier_vat_id.replace(" ", "").upper() != inv.supplier_vat_id.replace(" ", "").upper():
        hard = True
        explanation.append(f"Supplier differs: PO is issued to {po.supplier_name}, invoice comes from {inv.supplier_name}.")

    if three_way and not any(received_qty.get(p.id, Decimal(0)) > 0 for p in po.lines):
        return MatchResult("awaiting_goods_receipt", "3-way", po.number, [],
                           [f"No goods receipt has been posted for {po.number} yet. The invoice is held until goods arrive."])

    if not inv.lines:
        return MatchResult("mismatch", "3-way" if three_way else "2-way", po.number, [],
                           explanation + ["No line items were captured, so line-level matching is not possible. "
                                          "Add the lines or justify the invoice manually."])

    tol_p = Decimal(settings.price_tolerance_pct)
    tol_q = Decimal(settings.qty_tolerance_pct)
    lines: list[LineMatch] = []
    for i, line in enumerate(inv.lines):
        lm = LineMatch(line.line_no or i + 1, line.description, _q(line.quantity), line.unit_price_cents)
        pl = _find_po_line(line, po, i)
        if pl is None:
            hard = True
            lm.notes.append("No matching PO line.")
            lines.append(lm)
            continue
        lm.po_line_id = pl.id
        lm.ordered_qty = _q(pl.quantity)
        lm.po_unit_price_cents = pl.unit_price_cents
        outcome = "ok"

        variance = (Decimal(line.unit_price_cents - pl.unit_price_cents) / pl.unit_price_cents * 100) if pl.unit_price_cents else Decimal(0)
        lm.price_variance_pct = float(round(variance, 1))
        if abs(variance) > tol_p:
            outcome = "mismatch"
            lm.notes.append(f"Unit price {fmt(line.unit_price_cents)} vs PO {fmt(pl.unit_price_cents)} "
                            f"({variance:+.1f}%, tolerance ±{tol_p}%).")
        elif variance != 0:
            outcome = "tolerance"
            lm.notes.append(f"Price {variance:+.1f}% within tolerance.")

        already = prev.get(pl.id, Decimal(0))
        lm.previously_invoiced_qty = _q(already)
        ordered_cap = pl.quantity * (1 + tol_q / 100) - already
        if line.quantity > ordered_cap:
            outcome = "mismatch"
            lm.notes.append(f"Invoiced {_q(line.quantity)} {pl.unit}, but only {_q(max(ordered_cap, Decimal(0)))} "
                            f"remain open on the PO (ordered {_q(pl.quantity)}, already invoiced {_q(already)}).")

        if three_way:
            rec = received_qty.get(pl.id, Decimal(0))
            lm.received_qty = _q(rec)
            billable = rec * (1 + tol_q / 100) - already
            if line.quantity > billable:
                outcome = "mismatch"
                lm.notes.append(f"Invoiced {_q(line.quantity)} {pl.unit}, but goods receipts only cover "
                                f"{_q(max(billable, Decimal(0)))} not yet invoiced (received {_q(rec)}).")
            elif line.quantity < pl.quantity - already and outcome == "ok":
                outcome = "tolerance"
                lm.notes.append(f"Partial invoice: {_q(line.quantity)} of {_q(pl.quantity)} {pl.unit} ordered.")
        elif line.quantity < pl.quantity - already and outcome == "ok":
            outcome = "tolerance"
            lm.notes.append(f"Partial invoice: {_q(line.quantity)} of {_q(pl.quantity)} {pl.unit} ordered.")

        if outcome == "ok":
            lm.notes.append("Matches PO" + (" and goods receipt" if three_way else "") + " exactly.")
        lm.outcome = outcome
        hard = hard or outcome == "mismatch"
        tolerance_used = tolerance_used or outcome == "tolerance"
        lines.append(lm)

    inv_net = sum(line_net(l.quantity, l.unit_price_cents) for l in inv.lines)
    po_net = sum(line_net(Decimal(m.invoiced_qty), m.po_unit_price_cents) for m in lines if m.po_unit_price_cents is not None)
    net_var = inv_net - po_net

    bad = sum(1 for m in lines if m.outcome in ("mismatch", "unmatched"))
    if bad:
        explanation.append(f"{bad} of {len(lines)} line(s) fall outside the agreed tolerance.")
    if net_var:
        explanation.append(f"Invoice net is {fmt(abs(net_var))} {'above' if net_var > 0 else 'below'} the PO price "
                           "for the invoiced quantities.")
    kind = "PO and goods receipts" if three_way else "the PO"
    if not hard and not tolerance_used:
        explanation.append(f"All {len(lines)} line(s) match {kind} ({po.number}) exactly.")
    if not hard and tolerance_used:
        explanation.append(f"All lines match {kind} ({po.number}) within configured tolerances.")

    return MatchResult("mismatch" if hard else "within_tolerance" if tolerance_used else "matched",
                       "3-way" if three_way else "2-way", po.number, lines, explanation, net_var)
