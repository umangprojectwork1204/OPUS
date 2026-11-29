"""Pure domain tests: no database required."""

from datetime import date, timedelta
from decimal import Decimal as D
from pathlib import Path

import httpx
import pytest

from app.domain import matching, validation, workflow, xinvoice
from app.domain.money import line_net, parse_money, parse_user_money, vat_of
from app.domain.types import InvoiceData, LineData, MatchSettings, POData, POLineData, PriorInvoice
from app.extraction.base import ExtractionResult, FieldValue
from app.extraction.heuristic import HeuristicExtractor
from app.extraction.ollama import LlmUnavailable, OllamaExtractor
from app.extraction.pdf_text import pdf_text
from app.extraction.pipeline import combine, extract_text
from app.samples import SampleInvoice, SampleLine, to_pdf, to_ubl

SAMPLES = Path(__file__).resolve().parents[2] / "public" / "samples"
TODAY = date(2026, 11, 29)


def inv(**kw) -> InvoiceData:
    base = dict(ref="INV-1", invoice_number="A-1", supplier_name="Kessler", supplier_vat_id="DE811234567",
                issue_date=TODAY - timedelta(days=3), due_date=TODAY + timedelta(days=27), currency="EUR", po_number="PO-1",
                net_cents=10000, vat_cents=1900, gross_cents=11900,
                lines=[LineData("Welle", D(10), 1000, D(19), sku="KP-1")])
    base.update(kw)
    return InvoiceData(**base)


def ctx(**kw):
    return validation.ValidationContext(today=TODAY, prior_invoices=kw.get("prior", []), known_vat_ids={"DE811234567"})


def rule(results, rid):
    return next(r for r in results if r.id == rid)


# ---------------- money
def test_money_parsing_and_rounding():
    assert parse_money("1234.5") == 123450
    assert parse_money("0.005") == 1
    assert parse_money("12,50") is None
    assert parse_user_money("1.234,56 €") == 123456
    assert parse_user_money("1,234.56") == 123456
    assert line_net(D("0.5"), 333) == 167
    assert vat_of(271750, D(19)) == 51633
    assert vat_of(-271750, D(19)) == -51633


# ---------------- validation
def test_clean_invoice_passes_all_rules():
    res = validation.validate(inv(), ctx())
    assert validation.counts(res) == (0, 0)


@pytest.mark.parametrize("change,rid", [
    ({"gross_cents": 12000}, "R04"),
    ({"net_cents": 9000, "gross_cents": 10900}, "R03"),
    ({"vat_cents": 1500, "gross_cents": 11500}, "R05"),
    ({"due_date": TODAY - timedelta(days=10)}, "R07"),
    ({"issue_date": TODAY + timedelta(days=1)}, "R08"),
    ({"supplier_vat_id": "DE123"}, "R02"),
    ({"invoice_number": ""}, "R01"),
])
def test_rule_errors(change, rid):
    assert rule(validation.validate(inv(**change), ctx()), rid).severity == "error"


def test_duplicates_exact_and_similar():
    prior = [PriorInvoice("INV-0", "a-1", "DE811234567", 11900, TODAY - timedelta(days=3))]
    assert rule(validation.validate(inv(), ctx(prior=prior)), "R09").severity == "error"
    prior = [PriorInvoice("INV-0", "OTHER", "DE811234567", 11900, TODAY - timedelta(days=3))]
    assert rule(validation.validate(inv(), ctx(prior=prior)), "R09").severity == "warning"


def test_low_confidence_until_reviewed():
    i = inv(evidence={"invoice_number": {"confidence": 0.6, "source": "x"}})
    assert rule(validation.validate(i, ctx()), "R11").severity == "warning"
    i.reviewed_fields = {"invoice_number"}
    assert rule(validation.validate(i, ctx()), "R11").severity == "pass"


# ---------------- three-way matching
PO = POData("PO-1", "DE811234567", "Kessler", [POLineData("pl1", "KP-1", "Welle", D(10), "H87", 1000)])


def test_three_way_exact_match():
    m = matching.match(inv(), PO, MatchSettings(), received_qty={"pl1": D(10)})
    assert m.outcome == "matched" and m.match_type == "3-way"


def test_three_way_flags_invoice_above_received_quantity():
    m = matching.match(inv(), PO, MatchSettings(), received_qty={"pl1": D(8)})
    assert m.outcome == "mismatch"
    assert "goods receipts only cover 8" in " ".join(m.lines[0].notes)


def test_two_way_would_miss_what_three_way_catches():
    m = matching.match(inv(), PO, MatchSettings(require_goods_receipt=False), received_qty={"pl1": D(8)})
    assert m.outcome == "matched"


def test_no_goods_receipt_holds_invoice():
    assert matching.match(inv(), PO, MatchSettings(), received_qty={}).outcome == "awaiting_goods_receipt"


def test_cumulative_over_invoicing_detected():
    m = matching.match(inv(), PO, MatchSettings(), received_qty={"pl1": D(10)}, previously_invoiced_qty={"pl1": D(10)})
    assert m.outcome == "mismatch"


def test_price_tolerance():
    i = inv(lines=[LineData("Welle", D(10), 1015, D(19), sku="KP-1")], net_cents=10150, vat_cents=1929, gross_cents=12079)
    assert matching.match(i, PO, MatchSettings(), {"pl1": D(10)}).outcome == "within_tolerance"
    i.lines[0].unit_price_cents = 1100
    assert matching.match(i, PO, MatchSettings(), {"pl1": D(10)}).outcome == "mismatch"


def test_supplier_mismatch_and_missing_po():
    assert matching.match(inv(supplier_vat_id="DE999999999"), PO, MatchSettings(), {"pl1": D(10)}).outcome == "mismatch"
    assert matching.match(inv(po_number=""), None, MatchSettings()).outcome == "no_po_reference"
    assert matching.match(inv(), None, MatchSettings()).outcome == "po_not_found"


# ---------------- workflow
def test_state_machine_rejects_illegal_transitions():
    workflow.assert_transition("awaiting_approval", "approved")
    with pytest.raises(workflow.TransitionError):
        workflow.assert_transition("exported", "approved")
    with pytest.raises(workflow.TransitionError):
        workflow.assert_transition("exception", "approved")  # must be submitted first


def test_approval_rules():
    import uuid

    a, b = uuid.uuid4(), uuid.uuid4()
    base = dict(status="awaiting_approval", gross_cents=100_000, threshold_cents=2_500_000, uploaded_by=b, corrected_by=set(), submitted_by=None)
    assert workflow.check_approval(role="approver", user_id=a, **base).ok
    assert not workflow.check_approval(role="clerk", user_id=a, **base).ok
    assert not workflow.check_approval(role="approver", user_id=a, **(base | {"gross_cents": 3_000_000})).ok
    assert workflow.check_approval(role="manager", user_id=a, **(base | {"gross_cents": 3_000_000})).ok
    assert not workflow.check_approval(role="approver", user_id=a, **(base | {"corrected_by": {a}})).ok


# ---------------- XRechnung parsing
def test_parse_ubl_and_cii_samples():
    u = xinvoice.parse((SAMPLES / "xrechnung-ubl-clean.xml").read_bytes())
    assert (u.format, u.invoice_number, u.gross_cents, len(u.lines)) == ("xrechnung-ubl", "KP-RE-2026-04777", 724710, 2)
    c = xinvoice.parse((SAMPLES / "xrechnung-cii-price-variance.xml").read_bytes())
    assert (c.format, c.supplier_vat_id, c.issue_date, c.vat_cents) == ("xrechnung-cii", "DE256781234", date(2026, 11, 24), 51633)


def test_parser_blocks_xxe_and_garbage():
    evil = b'<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><Invoice>&e;</Invoice>'
    with pytest.raises(xinvoice.ParseError):
        xinvoice.parse(evil)
    with pytest.raises(xinvoice.ParseError):
        xinvoice.parse(b"<not-closed>")
    with pytest.raises(xinvoice.ParseError):
        xinvoice.parse(b"<Other/>")


def test_generated_ubl_roundtrip():
    s = SampleInvoice("T-1", "Kessler Präzisionsteile GmbH", "DE811234567", TODAY, TODAY + timedelta(days=30), "PO-1",
                      [SampleLine("KP-1", "Welle & Lager <Set>", D(3), 1999)])
    p = xinvoice.parse(to_ubl(s))
    assert p.lines[0].description == "Welle & Lager <Set>" and p.gross_cents == s.totals()[2]


# ---------------- PDF extraction
def _sample_pdf() -> tuple[bytes, SampleInvoice]:
    s = SampleInvoice("WIB-2026-9", "Weserland Industriebedarf GmbH", "DE317654298", date(2026, 11, 20), date(2026, 12, 20),
                      "PO-2026-1104", [SampleLine("WI-5", "Handschuhe", D(60), 890)])
    return to_pdf(s), s


def test_heuristic_extracts_german_pdf():
    data, s = _sample_pdf()
    r = HeuristicExtractor().extract(pdf_text(data))
    net, vat, gross = s.totals()
    assert r.get("invoice_number") == "WIB-2026-9"
    assert r.get("supplier_vat_id") == "DE317654298"
    assert r.get("po_number") == "PO-2026-1104"
    assert r.get("issue_date") == date(2026, 11, 20) and r.get("due_date") == date(2026, 12, 20)
    assert (r.get("net_cents"), r.get("vat_cents"), r.get("gross_cents")) == (net, vat, gross)
    assert r.fields["gross_cents"].confidence == 0.97  # arithmetic cross-check passed
    assert r.get("supplier_name") == "Weserland Industriebedarf GmbH"


def test_empty_text_layer_requires_manual_capture():
    r = HeuristicExtractor().extract("")
    assert not r.fields and r.warnings


def _fake_ollama(content: str | None, status: int = 200) -> OllamaExtractor:
    def handler(request: httpx.Request) -> httpx.Response:
        if content is None:
            raise httpx.ConnectError("down")
        return httpx.Response(status, json={"message": {"content": content}})
    return OllamaExtractor(url="http://ollama", model="test", client=httpx.Client(transport=httpx.MockTransport(handler)))


def test_llm_values_are_grounding_checked():
    data, _ = _sample_pdf()
    text = pdf_text(data)
    out = '{"invoice_number": "WIB-2026-9", "supplier_vat_id": "DE000000000", "gross_total": "635,46", "lines": []}'
    r = _fake_ollama(out).extract(text)
    assert r.fields["invoice_number"].confidence == 0.9          # found in document
    assert r.fields["supplier_vat_id"].confidence == 0.4         # hallucinated → low confidence
    assert "NOT found" in r.fields["supplier_vat_id"].source


def test_llm_invalid_output_falls_back_to_rules():
    data, _ = _sample_pdf()
    text = pdf_text(data)
    with pytest.raises(LlmUnavailable):
        _fake_ollama('{"invoice_number": 123456789012345678901234567890123456789012345678901234567890123}').extract(text)
    r = extract_text(text, mode="ollama", llm=_fake_ollama(None))
    assert r.method == "heuristic-1.0" and any("unavailable" in w for w in r.warnings)


def test_ensemble_agreement_and_disagreement():
    a = ExtractionResult("a", {"invoice_number": FieldValue("X-1", 0.9, "a"), "po_number": FieldValue("PO-1", 0.9, "a")})
    b = ExtractionResult("b", {"invoice_number": FieldValue("X-1", 0.88, "b"), "po_number": FieldValue("PO-7", 0.88, "b")})
    c = combine(a, b)
    assert c.fields["invoice_number"].confidence >= 0.97
    assert c.fields["po_number"].confidence == 0.5 and "disagree" in c.fields["po_number"].source
