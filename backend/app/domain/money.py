"""Deterministic money arithmetic: integer cents, Decimal quantities, explicit rounding."""

import re
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

_NUM = re.compile(r"^-?\d+(\.\d+)?$")


def parse_money(value: str | None) -> int | None:
    """'1234.5' -> 123450 cents (half-up). Returns None if not a plain decimal."""
    if value is None:
        return None
    t = re.sub(r"\s", "", value)
    if not _NUM.match(t):
        return None
    return int((Decimal(t) * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def parse_user_money(value: str) -> int | None:
    """Accepts German ('1.234,56') or English ('1,234.56') notation, optional € sign."""
    t = re.sub(r"[€\s]", "", value or "")
    if re.search(r",\d{1,2}$", t):
        t = t.replace(".", "").replace(",", ".")
    else:
        t = t.replace(",", "")
    return parse_money(t)


def to_decimal(value: str | float | int | Decimal | None, default: str = "0") -> Decimal:
    try:
        return Decimal(str(value)) if value is not None and str(value).strip() != "" else Decimal(default)
    except InvalidOperation:
        return Decimal(default)


def line_net(quantity: Decimal, unit_price_cents: int) -> int:
    return int((Decimal(quantity) * unit_price_cents).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def vat_of(net_cents: int, rate_pct: Decimal) -> int:
    """VAT rounded half away from zero (ROUND_HALF_UP on Decimal is away-from-zero)."""
    return int((Decimal(net_cents) * Decimal(rate_pct) / 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def fmt(cents: int, currency: str = "EUR") -> str:
    sign = "-" if cents < 0 else ""
    euros, rest = divmod(abs(cents), 100)
    return f"{sign}{euros:,}".replace(",", ".") + f",{rest:02d} " + ("€" if currency == "EUR" else currency)


def cents_to_str(cents: int) -> str:
    sign = "-" if cents < 0 else ""
    euros, rest = divmod(abs(cents), 100)
    return f"{sign}{euros}.{rest:02d}"
