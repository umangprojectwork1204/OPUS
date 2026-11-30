"""Deterministic parser for structured e-invoices: XRechnung in UBL and UN/CEFACT CII syntax.

Security: parsed with defusedxml (no external entities, no DTDs, no entity expansion).
Scope: reads the business terms OPUS needs. It does NOT replace full EN 16931 / XRechnung
schematron validation — see domain/conformance.py (selected rules) and integrations/kosit.py
(optional connector to the official KoSIT validator)."""

from dataclasses import dataclass, field
from datetime import date
from xml.etree.ElementTree import Element

from defusedxml import ElementTree as SafeET
from defusedxml.common import DefusedXmlException

from .money import parse_money, to_decimal
from .types import LineData


class ParseError(ValueError):
    pass


@dataclass
class ParsedInvoice:
    format: str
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
    # Additional business terms used for EN 16931 / XRechnung conformance checks
    customization_id: str = ""      # BT-24
    type_code: str = ""             # BT-3
    buyer_reference: str = ""       # BT-10 (Leitweg-ID / buyer reference)
    buyer_name: str = ""            # BT-44
    seller_country: str = ""        # BT-40
    buyer_country: str = ""         # BT-55
    payment_means_code: str = ""    # BT-81
    payee_iban: str = ""            # BT-84
    seller_contact: bool = False    # BG-6 present
    line_net_sum_cents: int | None = None  # BT-106


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _kids(el: Element | None, name: str) -> list[Element]:
    return [c for c in list(el) if _local(c.tag) == name] if el is not None else []


def _at(el: Element | None, path: str) -> Element | None:
    cur = el
    for part in path.split("/"):
        if cur is None:
            return None
        found = _kids(cur, part)
        cur = found[0] if found else None
    return cur


def _text(el: Element | None, path: str) -> str:
    node = _at(el, path)
    return (node.text or "").strip() if node is not None else ""


def _date(s: str) -> date | None:
    s = s.strip()
    try:
        if len(s) == 8 and s.isdigit():  # CII format 102: YYYYMMDD
            return date(int(s[:4]), int(s[4:6]), int(s[6:]))
        return date.fromisoformat(s[:10]) if s else None
    except ValueError as e:
        raise ParseError(f"Invalid date '{s}'.") from e


def _money(s: str, label: str) -> int:
    v = parse_money(s)
    if v is None:
        raise ParseError(f"Could not read amount for {label}.")
    return v


def _ev(source: str) -> dict:
    return {"confidence": 1.0, "source": source}


def parse(xml_bytes: bytes) -> ParsedInvoice:
    if len(xml_bytes) > 5_000_000:
        raise ParseError("XML file is too large.")
    try:
        root = SafeET.fromstring(xml_bytes, forbid_dtd=True)
    except DefusedXmlException as e:
        raise ParseError("Unsafe XML constructs (DTD/entities) are not allowed.") from e
    except SafeET.ParseError as e:
        raise ParseError("The file is not well-formed XML.") from e
    name = _local(root.tag)
    if name == "Invoice":
        return _ubl(root)
    if name == "CrossIndustryInvoice":
        return _cii(root)
    raise ParseError(f"Unsupported XML root <{name}>. Expected UBL Invoice or CII CrossIndustryInvoice.")


def _ubl(root: Element) -> ParsedInvoice:
    party = _at(root, "AccountingSupplierParty/Party")
    vat = next((t for t in (_text(p, "CompanyID") for p in _kids(party, "PartyTaxScheme")) if t), "")
    lines = []
    for i, l in enumerate(_kids(root, "InvoiceLine"), start=1):
        qty_el = _at(l, "InvoicedQuantity")
        lines.append(LineData(
            line_no=i,
            sku=_text(l, "Item/SellersItemIdentification/ID"),
            description=_text(l, "Item/Name") or _text(l, "Item/Description") or f"Line {i}",
            quantity=to_decimal(qty_el.text if qty_el is not None else "0"),
            unit=(qty_el.get("unitCode") if qty_el is not None else None) or "C62",
            unit_price_cents=_money(_text(l, "Price/PriceAmount"), f"line {i} price"),
            vat_rate=to_decimal(_text(l, "Item/ClassifiedTaxCategory/Percent") or "0"),
        ))
    vat_total = next((v for v in (parse_money(_text(t, "TaxAmount")) for t in _kids(root, "TaxTotal")) if v is not None), 0)
    pm = _kids(root, "PaymentMeans")
    extra = dict(
        customization_id=_text(root, "CustomizationID"),
        type_code=_text(root, "InvoiceTypeCode"),
        buyer_reference=_text(root, "BuyerReference"),
        buyer_name=_text(root, "AccountingCustomerParty/Party/PartyLegalEntity/RegistrationName")
        or _text(root, "AccountingCustomerParty/Party/PartyName/Name"),
        seller_country=_text(party, "PostalAddress/Country/IdentificationCode"),
        buyer_country=_text(root, "AccountingCustomerParty/Party/PostalAddress/Country/IdentificationCode"),
        payment_means_code=_text(pm[0], "PaymentMeansCode") if pm else "",
        payee_iban=_text(pm[0], "PayeeFinancialAccount/ID") if pm else "",
        seller_contact=_at(party, "Contact") is not None,
        line_net_sum_cents=parse_money(_text(root, "LegalMonetaryTotal/LineExtensionAmount")),
    )
    return ParsedInvoice(**extra,
        format="xrechnung-ubl",
        invoice_number=_text(root, "ID"),
        supplier_name=_text(party, "PartyLegalEntity/RegistrationName") or _text(party, "PartyName/Name"),
        supplier_vat_id=vat,
        issue_date=_date(_text(root, "IssueDate")),
        due_date=_date(_text(root, "DueDate") or _text(root, "PaymentMeans/PaymentDueDate")),
        currency=_text(root, "DocumentCurrencyCode") or "EUR",
        po_number=_text(root, "OrderReference/ID"),
        net_cents=_money(_text(root, "LegalMonetaryTotal/TaxExclusiveAmount"), "net total"),
        vat_cents=vat_total,
        gross_cents=_money(_text(root, "LegalMonetaryTotal/TaxInclusiveAmount"), "gross total"),
        lines=lines,
        evidence={
            "invoice_number": _ev("BT-1 cbc:ID"),
            "supplier_name": _ev("BT-27 cac:AccountingSupplierParty"),
            "supplier_vat_id": _ev("BT-31 cac:PartyTaxScheme/cbc:CompanyID"),
            "issue_date": _ev("BT-2 cbc:IssueDate"),
            "due_date": _ev("BT-9 cbc:DueDate"),
            "po_number": _ev("BT-13 cac:OrderReference/cbc:ID"),
            "net_cents": _ev("BT-109 cbc:TaxExclusiveAmount"),
            "vat_cents": _ev("BT-110 cac:TaxTotal/cbc:TaxAmount"),
            "gross_cents": _ev("BT-112 cbc:TaxInclusiveAmount"),
        },
    )


def _cii(root: Element) -> ParsedInvoice:
    tx = _at(root, "SupplyChainTradeTransaction")
    agreement = _at(tx, "ApplicableHeaderTradeAgreement")
    settlement = _at(tx, "ApplicableHeaderTradeSettlement")
    seller = _at(agreement, "SellerTradeParty")
    vat = ""
    for reg in _kids(seller, "SpecifiedTaxRegistration"):
        idel = _at(reg, "ID")
        if idel is not None and (idel.get("schemeID") or "VA") == "VA":
            vat = (idel.text or "").strip()
            break
    sums = _at(settlement, "SpecifiedTradeSettlementHeaderMonetarySummation")
    buyer = _at(agreement, "BuyerTradeParty")
    pm = _at(settlement, "SpecifiedTradeSettlementPaymentMeans")
    extra = dict(
        customization_id=_text(root, "ExchangedDocumentContext/GuidelineSpecifiedDocumentContextParameter/ID"),
        type_code=_text(root, "ExchangedDocument/TypeCode"),
        buyer_reference=_text(agreement, "BuyerReference"),
        buyer_name=_text(buyer, "Name"),
        seller_country=_text(seller, "PostalTradeAddress/CountryID"),
        buyer_country=_text(buyer, "PostalTradeAddress/CountryID"),
        payment_means_code=_text(pm, "TypeCode"),
        payee_iban=_text(pm, "PayeePartyCreditorFinancialAccount/IBANID"),
        seller_contact=_at(seller, "DefinedTradeContact") is not None,
        line_net_sum_cents=parse_money(_text(sums, "LineTotalAmount")),
    )
    lines = []
    for i, l in enumerate(_kids(tx, "IncludedSupplyChainTradeLineItem"), start=1):
        qty_el = _at(l, "SpecifiedLineTradeDelivery/BilledQuantity")
        lines.append(LineData(
            line_no=i,
            sku=_text(l, "SpecifiedTradeProduct/SellerAssignedID"),
            description=_text(l, "SpecifiedTradeProduct/Name") or f"Line {i}",
            quantity=to_decimal(qty_el.text if qty_el is not None else "0"),
            unit=(qty_el.get("unitCode") if qty_el is not None else None) or "C62",
            unit_price_cents=_money(_text(l, "SpecifiedLineTradeAgreement/NetPriceProductTradePrice/ChargeAmount"), f"line {i} price"),
            vat_rate=to_decimal(_text(l, "SpecifiedLineTradeSettlement/ApplicableTradeTax/RateApplicablePercent") or "0"),
        ))
    return ParsedInvoice(
        **extra,
        format="xrechnung-cii",
        invoice_number=_text(root, "ExchangedDocument/ID"),
        supplier_name=_text(seller, "Name"),
        supplier_vat_id=vat,
        issue_date=_date(_text(root, "ExchangedDocument/IssueDateTime/DateTimeString")),
        due_date=_date(_text(settlement, "SpecifiedTradePaymentTerms/DueDateDateTime/DateTimeString")),
        currency=_text(settlement, "InvoiceCurrencyCode") or "EUR",
        po_number=_text(agreement, "BuyerOrderReferencedDocument/IssuerAssignedID"),
        net_cents=_money(_text(sums, "TaxBasisTotalAmount"), "net total"),
        vat_cents=_money(_text(sums, "TaxTotalAmount"), "VAT total"),
        gross_cents=_money(_text(sums, "GrandTotalAmount"), "gross total"),
        lines=lines,
        evidence={
            "invoice_number": _ev("BT-1 rsm:ExchangedDocument/ram:ID"),
            "supplier_name": _ev("BT-27 ram:SellerTradeParty/ram:Name"),
            "supplier_vat_id": _ev("BT-31 ram:SpecifiedTaxRegistration[VA]"),
            "issue_date": _ev("BT-2 ram:IssueDateTime"),
            "due_date": _ev("BT-9 ram:DueDateDateTime"),
            "po_number": _ev("BT-13 ram:BuyerOrderReferencedDocument"),
            "net_cents": _ev("BT-109 ram:TaxBasisTotalAmount"),
            "vat_cents": _ev("BT-110 ram:TaxTotalAmount"),
            "gross_cents": _ev("BT-112 ram:GrandTotalAmount"),
        },
    )


HYBRID_NAMES = ("factur-x.xml", "zugferd-invoice.xml", "xrechnung.xml", "zugferd_invoice.xml")


def extract_embedded_xml(pdf_bytes: bytes) -> tuple[str, bytes] | None:
    """Return (attachment name, xml bytes) for ZUGFeRD / Factur-X hybrid PDFs, else None."""
    import io

    from pypdf import PdfReader

    try:
        reader = PdfReader(io.BytesIO(pdf_bytes))
        attachments = reader.attachments  # name -> list[bytes]
    except Exception:
        return None
    for name, payloads in attachments.items():
        if name.lower() in HYBRID_NAMES and payloads:
            data = payloads[0]
            if len(data) <= 5_000_000:
                return name, data
    return None


def parse_hybrid_pdf(pdf_bytes: bytes) -> ParsedInvoice | None:
    """ZUGFeRD / Factur-X: the embedded CII XML is the legally relevant part; parse it deterministically."""
    found = extract_embedded_xml(pdf_bytes)
    if not found:
        return None
    name, xml = found
    parsed = parse(xml)
    parsed.format = "zugferd"
    for ev in parsed.evidence.values():
        ev["source"] = f"{name} (embedded) · {ev['source']}"
    return parsed
