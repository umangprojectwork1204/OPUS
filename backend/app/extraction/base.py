"""Extraction contracts. Every extractor returns the same typed result with per-field evidence."""

import re
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from typing import Protocol

from ..domain.types import LineData

HEADER_FIELDS = ("invoice_number", "supplier_name", "supplier_vat_id", "issue_date", "due_date",
                 "po_number", "net_cents", "vat_cents", "gross_cents")


@dataclass
class FieldValue:
    value: str | int | date | None
    confidence: float
    source: str


@dataclass
class ExtractionResult:
    method: str
    fields: dict[str, FieldValue] = field(default_factory=dict)
    lines: list[LineData] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    def get(self, name: str, default=None):
        f = self.fields.get(name)
        return f.value if f and f.value not in (None, "") else default

    def evidence(self) -> dict:
        return {k: {"confidence": round(v.confidence, 2), "source": v.source} for k, v in self.fields.items()}


class Extractor(Protocol):
    name: str

    def extract(self, text: str) -> ExtractionResult: ...


# ---------- shared helpers
AMOUNT = r"(-?\d{1,3}(?:\.\d{3})+,\d{2}|-?\d+,\d{2}|-?\d{1,3}(?:,\d{3})+\.\d{2}|-?\d+\.\d{2})"


def parse_amount(s: str) -> int | None:
    from ..domain.money import parse_user_money

    return parse_user_money(s)


def parse_any_date(s: str) -> date | None:
    s = (s or "").strip()
    m = re.fullmatch(r"(\d{1,2})\.(\d{1,2})\.(\d{4})", s)
    try:
        if m:
            return date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
            return date.fromisoformat(s)
    except ValueError:
        return None
    return None


def normalise(s: str) -> str:
    return re.sub(r"[\s.\-/_,]", "", s or "").upper()


def grounded(value: str, text: str) -> bool:
    """Hallucination control: does the extracted value literally occur in the document text?"""
    v = normalise(value)
    return bool(v) and v in normalise(text)


def amount_variants(cents: int) -> list[str]:
    euros, rest = divmod(abs(cents), 100)
    de = f"{euros:,}".replace(",", ".") + f",{rest:02d}"
    return [de, f"{euros},{rest:02d}", f"{euros}.{rest:02d}", f"{euros:,}.{rest:02d}"]


def date_variants(d: date) -> list[str]:
    return [d.strftime("%d.%m.%Y"), d.isoformat(), f"{d.day}.{d.month}.{d.year}"]


def to_decimal(s) -> Decimal:
    try:
        return Decimal(str(s).replace(",", "."))
    except Exception:
        return Decimal(0)
