"""API and security tests against PostgreSQL (real RLS, real runtime role)."""

import os
from datetime import date
from pathlib import Path

import pytest
from sqlalchemy import create_engine, text

from app.samples import SampleInvoice, SampleLine, to_ubl
from app.seed import DEMO_PASSWORD

from .conftest import auth, requires_pg

pytestmark = requires_pg
API = "/api/v1"
SAMPLES = Path(__file__).resolve().parents[2] / "public" / "samples"


def upload(client, token, name, data):
    return client.post(f"{API}/invoices/upload", headers=auth(token), files={"file": (name, data)})


# ---------------------------------------------------------------- Phase 2: identity & tenancy
def test_login_errors_are_generic_and_lockout_works(client, tokens):
    r1 = client.post(f"{API}/auth/login", json={"email": "nobody@x.example", "password": "x"})
    r2 = client.post(f"{API}/auth/login", json={"email": "anna.schulz@musterwerk.example", "password": "wrong"})
    assert r1.status_code == r2.status_code == 401
    assert r1.json()["error"]["message"] == r2.json()["error"]["message"]
    for _ in range(5):
        client.post(f"{API}/auth/login", json={"email": "max.muster@beispiel.example", "password": "wrong"})
    r = client.post(f"{API}/auth/login", json={"email": "max.muster@beispiel.example", "password": DEMO_PASSWORD})
    assert r.status_code == 423


def test_requests_without_valid_token_are_rejected(client):
    assert client.get(f"{API}/invoices").status_code == 401
    assert client.get(f"{API}/invoices", headers=auth("not-a-jwt")).status_code == 401


def test_me_returns_role_and_permissions(client, tokens):
    r = client.get(f"{API}/auth/me", headers=auth(tokens["approver"])).json()
    assert r["role"] == "approver" and "invoice:decide" in r["permissions"] and "invoice:upload" not in r["permissions"]


def test_tenant_isolation_api(client, tokens):
    mine = client.get(f"{API}/invoices", headers=auth(tokens["other_tenant"])).json()
    assert mine["total"] == 1 and mine["items"][0]["supplier_name"] == "Nordlicht Bürobedarf GmbH"
    musterwerk_uuid = client.get(f"{API}/invoices/INV-1001", headers=auth(tokens["clerk"])).json()["uuid"]
    assert client.get(f"{API}/invoices/{musterwerk_uuid}", headers=auth(tokens["other_tenant"])).status_code == 404


def test_row_level_security_blocks_unscoped_queries():
    eng = create_engine(os.environ["OPUS_DATABASE_URL"])
    with eng.connect() as c:
        assert c.execute(text("SELECT count(*) FROM invoices")).scalar() == 0  # no tenant bound → nothing visible
        tid = c.execute(text("SELECT id FROM tenants WHERE slug='beispiel'")).scalar()
        c.execute(text("SELECT set_config('app.tenant_id', :t, false)"), {"t": str(tid)})
        assert c.execute(text("SELECT count(*) FROM invoices")).scalar() == 1
        assert c.execute(text("SELECT count(DISTINCT tenant_id) FROM audit_events")).scalar() == 1


def test_audit_log_is_append_only_for_app_role():
    eng = create_engine(os.environ["OPUS_DATABASE_URL"])
    with eng.connect() as c:
        with pytest.raises(Exception, match="permission denied"):
            c.execute(text("UPDATE audit_events SET detail='tampered'"))
    with eng.connect() as c:
        with pytest.raises(Exception, match="permission denied"):
            c.execute(text("DELETE FROM audit_events"))


def test_role_permissions_enforced(client, tokens):
    data = (SAMPLES / "xrechnung-ubl-clean.xml").read_bytes()
    assert upload(client, tokens["approver"], "x.xml", data).status_code == 403
    assert client.put(f"{API}/settings", headers=auth(tokens["clerk"]), json={"version": 1}).status_code == 403
    assert client.get(f"{API}/audit", headers=auth(tokens["clerk"])).status_code == 403
    assert client.get(f"{API}/audit", headers=auth(tokens["auditor"])).status_code == 200


# ---------------------------------------------------------------- Phase 3/4: intake
def test_upload_validation(client, tokens):
    t = tokens["clerk"]
    assert upload(client, t, "a.pdf", b"<html>not a pdf").status_code == 415
    assert upload(client, t, "a.xml", b"%PDF-1.4 fake").status_code == 415
    assert upload(client, t, "a.exe", b"MZ\x90\x00").status_code == 415
    assert upload(client, t, "a.xml", b"").status_code == 422
    xxe = b'<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><Invoice>&e;</Invoice>'
    r = upload(client, t, "evil.xml", xxe)
    assert r.status_code == 422 and "not allowed" in r.json()["error"]["message"]


def test_clean_xrechnung_goes_straight_to_approval_and_duplicate_file_is_refused(client, tokens):
    s = SampleInvoice("WIB-2026-5000", "Weserland Industriebedarf GmbH", "DE317654298", date.today(), date.today(), "PO-2026-1104",
                      [SampleLine("WI-5", "Nitril-Handschuhe Gr. L (100 Stk.)", 60, 890), SampleLine("WI-9", "Kühlschmierstoff 20 L", 10, 11900)])
    data = to_ubl(s)
    r = upload(client, tokens["clerk"], "clean.xml", data)
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["status"] == "awaiting_approval" and body["match"]["outcome"] == "matched", body["reasons"]
    r2 = upload(client, tokens["clerk"], "clean-again.xml", data)
    assert r2.status_code == 409 and r2.json()["error"]["details"]["invoice_id"] == body["id"]


def test_invoicing_an_already_billed_po_is_caught(client, tokens):
    r = upload(client, tokens["clerk"], "sample.xml", (SAMPLES / "xrechnung-ubl-clean.xml").read_bytes())
    body = r.json()
    assert body["status"] == "exception" and body["match"]["outcome"] == "mismatch"
    assert "already invoiced" in " ".join(n for l in body["match"]["lines"] for n in l["notes"])


def test_pdf_extraction_end_to_end(client, tokens):
    r = client.get(f"{API}/invoices/INV-1003", headers=auth(tokens["clerk"])).json()
    assert r["format"] == "pdf" and r["extraction_method"] == "heuristic-1.0"
    assert r["invoice_number"] == "WIB-2026-3307" and r["po_number"] == "PO-2026-1104"
    assert r["evidence"]["gross_cents"]["confidence"] >= 0.9
    doc = client.get(f"{API}/invoices/INV-1003/document", headers=auth(tokens["clerk"]))
    assert doc.status_code == 200 and doc.content.startswith(b"%PDF-")


# ---------------------------------------------------------------- Phase 5/6: validation & 3-way matching
def test_seeded_scenarios(client, tokens):
    get = lambda ref: client.get(f"{API}/invoices/{ref}", headers=auth(tokens["clerk"])).json()
    assert get("INV-1004")["match"]["outcome"] == "mismatch"            # price +8 %
    over = get("INV-1005")                                                # invoiced 100, received 80
    assert over["match"]["outcome"] == "mismatch" and over["match"]["match_type"] == "3-way"
    dup = get("INV-1007")
    assert "Duplicate check" in dup["reasons"]
    assert get("INV-1010")["status"] == "on_hold"                         # no goods receipt yet


def test_goods_receipt_releases_held_invoice(client, tokens):
    blocked = client.post(f"{API}/invoices/INV-1010/submit", headers=auth(tokens["clerk"]), json={"justification": "urgent"})
    assert blocked.status_code == 409 and blocked.json()["error"]["code"] == "awaiting_goods_receipt"
    po = client.get(f"{API}/purchase-orders/PO-2026-1111", headers=auth(tokens["clerk"])).json()
    lines = [{"po_line_id": l["id"], "quantity": l["quantity"]} for l in po["lines"]]
    r = client.post(f"{API}/goods-receipts", headers=auth(tokens["clerk"]),
                    json={"po_number": "PO-2026-1111", "received_date": date.today().isoformat(), "lines": lines})
    assert r.status_code == 201 and "INV-1010" in r.json()["rechecked_invoices"]
    inv = client.get(f"{API}/invoices/INV-1010", headers=auth(tokens["clerk"])).json()
    assert inv["status"] == "awaiting_approval" and inv["match"]["outcome"] == "matched"


# ---------------------------------------------------------------- Phase 7: workflow
def test_approval_threshold_and_separation_of_duties(client, tokens):
    big = client.get(f"{API}/invoices/INV-1009", headers=auth(tokens["approver"])).json()
    assert big["actions"]["approve"]["allowed"] is False and "Finance Manager" in big["actions"]["approve"]["reason"]
    r = client.post(f"{API}/invoices/INV-1009/decision", headers=auth(tokens["approver"]), json={"decision": "approved"})
    assert r.status_code == 403
    r = client.post(f"{API}/invoices/INV-1009/decision", headers=auth(tokens["clerk"]), json={"decision": "approved"})
    assert r.status_code == 403
    r = client.post(f"{API}/invoices/INV-1009/decision", headers=auth(tokens["manager"]),
                    json={"decision": "approved", "version": big["version"]})
    assert r.status_code == 200 and r.json()["status"] == "approved"


def test_optimistic_locking(client, tokens):
    inv = client.get(f"{API}/invoices/INV-1012", headers=auth(tokens["approver"])).json()
    r = client.post(f"{API}/invoices/INV-1012/decision", headers=auth(tokens["approver"]),
                    json={"decision": "approved", "version": inv["version"] - 1})
    assert r.status_code == 409


def test_exception_correct_submit_approve_cycle(client, tokens):
    c, a = auth(tokens["clerk"]), auth(tokens["approver"])
    r = client.post(f"{API}/invoices/INV-1004/submit", headers=c, json={"justification": ""})
    assert r.status_code == 422  # PO deviation needs a justification
    r = client.post(f"{API}/invoices/INV-1004/submit", headers=c, json={"justification": "Price increase confirmed by purchasing (mail 20.11.)."})
    assert r.status_code == 200 and r.json()["status"] == "awaiting_approval"
    r = client.post(f"{API}/invoices/INV-1004/decision", headers=a, json={"decision": "returned", "comment": "Attach the supplier mail."})
    assert r.json()["status"] == "returned"
    r = client.patch(f"{API}/invoices/INV-1004/fields", headers=c, json={"field": "po_number", "value": "PO-2026-1106", "reason": "Verified"})
    assert r.status_code == 200 and r.json()["corrections"][-1]["field"] == "po_number"
    assert client.post(f"{API}/invoices/INV-1004/submit", headers=c, json={"justification": "Mail attached in DMS."}).status_code == 200
    # The approver who did not edit can approve; the clerk who edited cannot (role + SoD)
    r = client.post(f"{API}/invoices/INV-1004/decision", headers=a, json={"decision": "approved"})
    assert r.status_code == 200 and r.json()["status"] == "approved"


def test_validation_errors_block_submission(client, tokens):
    r = client.post(f"{API}/invoices/INV-1008/submit", headers=auth(tokens["clerk"]), json={"justification": "please"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "validation_errors"


def test_export_and_state_lock(client, tokens):
    r = client.post(f"{API}/invoices/export", headers=auth(tokens["clerk"]), json={"ids": ["INV-1002"]})
    assert r.status_code == 200 and "AV-2026-0871" in r.text and ";2303,84;" in r.text  # German decimal comma
    assert client.get(f"{API}/invoices/INV-1002", headers=auth(tokens["clerk"])).json()["status"] == "exported"
    r = client.patch(f"{API}/invoices/INV-1002/fields", headers=auth(tokens["clerk"]),
                     json={"field": "invoice_number", "value": "X", "reason": "test"})
    assert r.status_code == 409


def test_audit_chain_verifies(client, tokens):
    r = client.get(f"{API}/audit/verify", headers=auth(tokens["auditor"])).json()
    assert r["ok"] is True and r["events"] > 30


# ---------------------------------------------------------------- Phase 8/9: agent & RAG
def test_agent_is_read_only_and_proposes_allowed_action(client, tokens):
    before = client.get(f"{API}/invoices/INV-1005", headers=auth(tokens["clerk"])).json()
    r = client.post(f"{API}/agents/exception-analyst/INV-1005", headers=auth(tokens["clerk"]))
    assert r.status_code == 200
    out = r.json()
    assert out["recommended_action"] == "contact_supplier"
    assert {c["tool"] for c in out["tools_called"]} <= {"get_invoice", "get_validation_results", "get_match_result", "search_policies"}
    assert "Proposal only" in out["disclaimer"]
    after = client.get(f"{API}/invoices/INV-1005", headers=auth(tokens["clerk"])).json()
    assert before["status"] == after["status"] and before["version"] == after["version"]


def test_rag_cites_sources_and_respects_permissions(client, tokens):
    r = client.post(f"{API}/knowledge/ask", headers=auth(tokens["clerk"]), json={"question": "Welche Toleranz gilt für Preisabweichungen?"}).json()
    assert r["grounded"] and r["citations"][0]["document"] == "AP-Richtlinie Rechnungsprüfung" and "2 %" in r["answer"]
    q = {"question": "Wie werden Änderungen der Bankverbindung eines Lieferanten bestätigt?"}
    clerk = client.post(f"{API}/knowledge/ask", headers=auth(tokens["clerk"]), json=q).json()
    assert all("Bankdaten" not in c["document"] for c in clerk["citations"])
    mgr = client.post(f"{API}/knowledge/ask", headers=auth(tokens["manager"]), json=q).json()
    assert mgr["citations"][0]["document"].startswith("Lieferanten-Bankdaten") and "Rückruf" in mgr["answer"]


def test_rag_refuses_when_sources_do_not_cover_question(client, tokens):
    r = client.post(f"{API}/knowledge/ask", headers=auth(tokens["clerk"]), json={"question": "Wie hoch ist das Kantinenessen-Budget?"}).json()
    assert r["method"] == "refusal" and r["citations"] == []


# ---------------------------------------------------------------- Phase 10: analytics & admin
def test_analytics_and_settings(client, tokens):
    a = client.get(f"{API}/analytics/overview", headers=auth(tokens["manager"])).json()
    assert a["total"] >= 12 and len(a["daily"]) == 14 and "definitions" in a
    s = client.get(f"{API}/settings", headers=auth(tokens["manager"])).json()
    r = client.put(f"{API}/settings", headers=auth(tokens["manager"]), json={"price_tolerance_pct": "3", "version": s["version"]})
    assert r.status_code == 200 and r.json()["price_tolerance_pct"] == "3.00"
    stale = client.put(f"{API}/settings", headers=auth(tokens["manager"]), json={"price_tolerance_pct": "4", "version": s["version"]})
    assert stale.status_code == 409


def test_admin_user_management(client, tokens):
    r = client.post(f"{API}/users", headers=auth(tokens["admin"]),
                    json={"email": "new.person@musterwerk.example", "name": "New Person", "role": "clerk"})
    assert r.status_code == 201 and r.json()["temporary_password"]
    assert client.post(f"{API}/users", headers=auth(tokens["manager"]),
                       json={"email": "x@musterwerk.example", "name": "X Y", "role": "clerk"}).status_code == 403
    users = client.get(f"{API}/users", headers=auth(tokens["clerk"])).json()
    assert all(u["email"] is None for u in users)  # e-mail addresses only for user admins (data minimisation)


def test_error_format_and_headers(client, tokens):
    r = client.get(f"{API}/invoices/INV-9999", headers={**auth(tokens["clerk"]), "X-Request-ID": "test-req-123456"})
    assert r.status_code == 404
    assert r.json()["error"]["correlation_id"] == "test-req-123456"
    assert r.headers["X-Content-Type-Options"] == "nosniff" and r.headers["X-Frame-Options"] == "DENY"


def test_generated_invoice_for_another_tenant_po_is_not_matched(client, tokens):
    s = SampleInvoice("NB-8000", "Nordlicht Bürobedarf GmbH", "DE299988776", date.today(), date.today(), "PO-2026-1101",
                      [SampleLine("KP-1001", "Präzisionswelle Ø20 mm", 1, 1850)])
    r = upload(client, tokens["other_tenant"], "nb.xml", to_ubl(s))
    assert r.status_code == 201 and r.json()["match"]["outcome"] == "po_not_found"  # cannot see Musterwerk's PO
