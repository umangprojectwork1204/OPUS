"""Plain data structures used by the pure domain functions (no ORM, easy to unit test)."""

from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal


@dataclass
class LineData:
    description: str
    quantity: Decimal
    unit_price_cents: int
    vat_rate: Decimal
    sku: str = ""
    unit: str = "H87"
    line_no: int = 0


@dataclass
class InvoiceData:
    ref: str  # display id, used in explanations
    invoice_number: str
    supplier_name: str
    supplier_vat_id: str
    issue_date: date | None
    due_date: date | None
    currency: str
    po_number: str
    net_cents: int
    vat_cents: int
    gross_cents: int
    lines: list[LineData] = field(default_factory=list)
    evidence: dict = field(default_factory=dict)
    reviewed_fields: set[str] = field(default_factory=set)
    received_at: datetime | None = None
    structured: bool = False
    conformance_failures: int | None = None  # None = not checked


@dataclass
class PriorInvoice:
    ref: str
    invoice_number: str
    supplier_vat_id: str
    gross_cents: int
    issue_date: date | None


@dataclass
class POLineData:
    id: str
    sku: str
    description: str
    quantity: Decimal
    unit: str
    unit_price_cents: int


@dataclass
class POData:
    number: str
    supplier_vat_id: str
    supplier_name: str
    lines: list[POLineData]


@dataclass
class MatchSettings:
    price_tolerance_pct: Decimal = Decimal("2")
    qty_tolerance_pct: Decimal = Decimal("0")
    require_goods_receipt: bool = True
