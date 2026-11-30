"""Selected EN 16931 / XRechnung business-rule checks for structured e-invoices.

IMPORTANT: this is a deliberately small, simplified subset of the official rules, implemented on the
business terms OPUS reads. It is NOT a replacement for full schema + schematron validation with the
official KoSIT validator (see app/integrations/kosit.py). Passing these checks does not mean an
invoice is a compliant e-invoice.
"""

from dataclasses import asdict, dataclass

from .money import line_net
from .xinvoice import ParsedInvoice

XRECHNUNG_MARKER = "urn:xeinkauf.de:kosit:xrechnung"
CONFORMANCE_VERSION = "OPUS-EN16931-subset-1.0"


@dataclass
class ConformanceResult:
    rule: str
    level: str  # ok | fail
    message: str
    source: str = "opus-subset"

    def as_dict(self) -> dict:
        return asdict(self)


def check(p: ParsedInvoice) -> list[ConformanceResult]:
    out: list[ConformanceResult] = []

    def req(rule: str, ok: bool, what: str):
        out.append(ConformanceResult(rule, "ok" if ok else "fail", f"{what} {'present' if ok else 'missing'}."))

    # EN 16931 core
    req("BR-01", bool(p.customization_id), "Specification identifier (BT-24)")
    req("BR-02", bool(p.invoice_number), "Invoice number (BT-1)")
    req("BR-03", p.issue_date is not None, "Invoice issue date (BT-2)")
    req("BR-04", bool(p.type_code), "Invoice type code (BT-3)")
    req("BR-05", bool(p.currency), "Invoice currency code (BT-5)")
    req("BR-06", bool(p.supplier_name), "Seller name (BT-27)")
    req("BR-07", bool(p.buyer_name), "Buyer name (BT-44)")
    req("BR-09", bool(p.seller_country), "Seller country code (BT-40)")
    req("BR-11", bool(p.buyer_country), "Buyer country code (BT-55)")
    req("BR-16", len(p.lines) > 0, "At least one invoice line (BG-25)")

    if p.line_net_sum_cents is not None and p.lines:
        s = sum(line_net(l.quantity, l.unit_price_cents) for l in p.lines)
        out.append(ConformanceResult("BR-CO-10", "ok" if s == p.line_net_sum_cents else "fail",
                                     "Sum of line net amounts equals BT-106." if s == p.line_net_sum_cents
                                     else f"Sum of line net amounts ({s / 100:.2f}) differs from BT-106 ({p.line_net_sum_cents / 100:.2f})."))
    ok = p.net_cents + p.vat_cents == p.gross_cents
    out.append(ConformanceResult("BR-CO-15", "ok" if ok else "fail",
                                 "BT-112 equals BT-109 + BT-110." if ok else "Total with VAT (BT-112) ≠ total without VAT (BT-109) + VAT (BT-110)."))

    # XRechnung (German CIUS) — only when the document claims to be XRechnung
    if XRECHNUNG_MARKER in p.customization_id:
        req("BR-DE-1", bool(p.payment_means_code), "Payment instructions (BG-16)")
        req("BR-DE-2", p.seller_contact, "Seller contact (BG-6)")
        req("BR-DE-15", bool(p.buyer_reference), "Buyer reference / Leitweg-ID (BT-10)")
    else:
        out.append(ConformanceResult("BR-DE-21", "fail",
                                     "Specification identifier (BT-24) does not identify the XRechnung standard."))

    # OPUS own payment check (credit transfer needs an account)
    if p.payment_means_code in ("30", "58"):
        out.append(ConformanceResult("OPUS-PAY-1", "ok" if p.payee_iban else "fail",
                                     "Credit transfer with payee account (BT-84)." if p.payee_iban
                                     else "Credit transfer (BT-81 = 30/58) without payee account (BT-84)."))
    return out


def failures(results: list[dict]) -> int:
    return sum(1 for r in results if r.get("level") == "fail")
