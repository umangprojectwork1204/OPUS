"""Seed synthetic demo data through the real pipeline (python -m app.seed).

All organisations, people, VAT IDs and invoices are fictional."""

import argparse
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal as D

from sqlalchemy import select

from . import audit, services
from .config import get_settings
from .db import tenant_session
from .deps import Ctx
from .knowledge import rag
from .models import (
    GoodsReceipt, GRLine, KnowledgeDocument, Membership, POLine, PurchaseOrder, Supplier, Tenant, User,
)
from .samples import SampleInvoice, SampleLine, to_pdf, to_ubl
from .security import hash_password

DEMO_PASSWORD = "OpusDemo2026!"  # noqa: S105 - public password for synthetic demo data only

USERS = [
    ("lena.fischer@musterwerk.example", "Lena Fischer", "clerk", "Accounts Payable Clerk"),
    ("jonas.weber@musterwerk.example", "Jonas Weber", "approver", "Team Lead Procurement"),
    ("miriam.koch@musterwerk.example", "Miriam Koch", "manager", "Head of Finance"),
    ("tobias.braun@musterwerk.example", "Tobias Braun", "admin", "IT Administrator"),
    ("anna.schulz@musterwerk.example", "Anna Schulz", "auditor", "Internal Audit"),
]

SUPPLIERS = [
    ("Kessler Präzisionsteile GmbH", "DE811234567", "Stuttgart", "Machined parts"),
    ("Alpenland Verpackung GmbH", "DE298765431", "Rosenheim", "Packaging"),
    ("Hanse Logistik KG", "DE134567892", "Hamburg", "Freight"),
    ("Brenner Elektrotechnik GmbH", "DE256781234", "Nürnberg", "Electrical"),
    ("Weserland Industriebedarf GmbH", "DE317654298", "Bremen", "MRO supplies"),
    ("Rhein-Ruhr IT Services GmbH", "DE145678923", "Essen", "IT services"),
]

# number, supplier idx, days ago, lines [(sku, desc, qty, price)], received fraction per line (None = no GR)
POS = [
    ("PO-2026-1101", 0, 30, [("KP-1001", "Präzisionswelle Ø20 mm", 200, 1850), ("KP-2040", "Flanschlager FL204", 100, 2390)], [1, 1]),
    ("PO-2026-1102", 1, 29, [("AV-300", "Faltkarton 600×400×400", 1000, 142), ("AV-410", "Stretchfolie 500 mm", 40, 1290)], [1, 1]),
    ("PO-2026-1104", 4, 26, [("WI-5", "Nitril-Handschuhe Gr. L (100 Stk.)", 60, 890), ("WI-9", "Kühlschmierstoff 20 L", 10, 11900)], [1, 1]),
    ("PO-2026-1106", 0, 24, [("KP-3300", "Zahnrad Modul 2, Z=40", 150, 3420)], [1]),
    ("PO-2026-1108", 3, 20, [("BE-90", "Kabelkanal 60×60, 2 m", 100, 1275)], [D("0.8")]),
    ("PO-2026-1110", 0, 16, [("KP-9000", "CNC-Drehteile Baugruppe A", 400, 9850)], [1]),
    ("PO-2026-1111", 3, 14, [("BE-77", "Schütz 3-polig 24 V", 20, 6420), ("BE-31", "Klemmenblock 4 mm²", 500, 62)], None),
    ("PO-2026-1114", 0, 9, [("KP-1001", "Präzisionswelle Ø20 mm", 120, 1850)], [1]),
    ("PO-2026-1116", 4, 7, [("WI-31", "Gehörschutzstöpsel (200 Paar)", 10, 3450)], [1]),
]

# (number, supplier idx or (name, vat), po, format, lines, days_ago, extra)
INVOICES = [
    ("KP-RE-2026-04411", 0, "PO-2026-1101", "ubl", [("KP-1001", "Präzisionswelle Ø20 mm", 200, 1850), ("KP-2040", "Flanschlager FL204", 100, 2390)], 13, {"final": "exported"}),
    ("AV-2026-0871", 1, "PO-2026-1102", "ubl", [("AV-300", "Faltkarton 600×400×400", 1000, 142), ("AV-410", "Stretchfolie 500 mm", 40, 1290)], 12, {"final": "approved"}),
    ("WIB-2026-3307", 4, "PO-2026-1104", "pdf", [("WI-5", "Nitril-Handschuhe Gr. L (100 Stk.)", 60, 890), ("WI-9", "Kühlschmierstoff 20 L", 10, 11900)], 10, {}),
    ("KP-RE-2026-04502", 0, "PO-2026-1106", "ubl", [("KP-3300", "Zahnrad Modul 2, Z=40", 150, 3695)], 8, {}),
    ("BE-24-12011", 3, "PO-2026-1108", "ubl", [("BE-90", "Kabelkanal 60×60, 2 m", 100, 1275)], 6, {}),
    ("HL-55298", 2, "", "pdf", [("HL-FR", "Frachtkosten Hamburg–Stuttgart", 1, 184000)], 5, {}),
    ("KP-RE-2026-04411", 0, "PO-2026-1101", "ubl", [("KP-1001", "Präzisionswelle Ø20 mm", 200, 1850), ("KP-2040", "Flanschlager FL204", 100, 2390)], 4, {"variant": "resend"}),
    ("2026-118", ("Meyer Montageservice", "DE12345"), "", "pdf", [("", "Montage Förderband, 6 Std.", 6, 7800)], 4, {}),
    ("KP-RE-2026-04618", 0, "PO-2026-1110", "ubl", [("KP-9000", "CNC-Drehteile Baugruppe A", 400, 9850)], 3, {}),
    ("BE-24-12190", 3, "PO-2026-1111", "ubl", [("BE-77", "Schütz 3-polig 24 V", 20, 6420), ("BE-31", "Klemmenblock 4 mm²", 500, 62)], 2, {}),
    ("KP-RE-2026-04690", 0, "PO-2026-1114", "ubl", [("KP-1001", "Präzisionswelle Ø20 mm", 120, 1850)], 1, {}),
    ("WIB-2026-3455", 4, "PO-2026-1116", "ubl", [("WI-31", "Gehörschutzstöpsel (200 Paar)", 10, 3450)], 0, {}),
]

KNOWLEDGE = [
    ("AP-Richtlinie Rechnungsprüfung", ["clerk", "approver", "manager", "admin", "auditor"], "Finance", """
# Zweck
Diese Richtlinie beschreibt, wie Eingangsrechnungen bei der Musterwerk GmbH geprüft werden. (Synthetic demo policy.)

# Toleranzen beim Bestellabgleich
Preisabweichungen bis 2 % pro Position gelten als tolerierbar. Höhere Preisabweichungen erfordern eine Gutschrift des Lieferanten oder eine schriftliche Begründung des Einkaufs.
Mengen dürfen die bestellte und die im Wareneingang gebuchte Menge nicht überschreiten. Mehrmengen werden nicht bezahlt, bis ein Wareneingang vorliegt.

# Dreiwegeabgleich
Rechnungen mit Bestellbezug werden erst freigegeben, wenn ein Wareneingang gebucht ist. Fehlt der Wareneingang, wird die Rechnung auf Wartestellung gesetzt und automatisch erneut geprüft.

# Rechnungen ohne Bestellung
Rechnungen ohne Bestellnummer sind nur für Rahmenverträge (z. B. Fracht, Abonnements) zulässig. Die Buchhaltung muss den Rahmenvertrag in der Begründung nennen.

# Dubletten
Rechnungen mit gleicher Rechnungsnummer und gleichem Lieferanten werden als Dublette abgelehnt. Bei gleicher Summe und gleichem Datum ist eine manuelle Prüfung erforderlich.
"""),
    ("Approval Policy", ["clerk", "approver", "manager", "admin", "auditor"], "Finance", """
# Approval limits
Team leads (Approver role) may approve invoices up to 25,000 EUR gross. Invoices above 25,000 EUR require approval by the Head of Finance (Finance Manager role).

# Separation of duties
A person who uploaded, corrected or submitted an invoice may not approve the same invoice. System administrators configure the platform but do not approve invoices.

# Returning and rejecting
Approvers return invoices to Accounts Payable when data must be corrected. Rejection is used for duplicates, invoices addressed to another company, or services not received.
"""),
    ("Lieferanten-Bankdatenänderung (vertraulich)", ["manager", "admin"], "Treasury", """
# Verfahren bei geänderten Bankdaten
Änderungen der Bankverbindung eines Lieferanten werden nie per E-Mail akzeptiert. Die Änderung wird telefonisch über eine bereits bekannte Rufnummer bestätigt (Rückrufverfahren) und im Vier-Augen-Prinzip freigegeben.
"""),
]


def seed(reset: bool = False) -> None:
    url = get_settings().migration_database_url
    today = date.today()
    now = datetime.now(timezone.utc)

    with tenant_session(None, url) as s:
        if s.execute(select(Tenant).where(Tenant.slug == "musterwerk")).scalar_one_or_none():
            if not reset:
                print("Demo data already present (use --reset after recreating the database).")
                return
        mw = Tenant(name="Musterwerk GmbH", slug="musterwerk")
        bsp = Tenant(name="Beispiel AG", slug="beispiel")
        s.add_all([mw, bsp])
        s.flush()
        users = {}
        for email, name, role, title in USERS:
            u = User(email=email, name=name, password_hash=hash_password(DEMO_PASSWORD), locale="de")
            s.add(u)
            s.flush()
            s.add(Membership(tenant_id=mw.id, user_id=u.id, role=role, title=title))
            users[role] = u
        other = User(email="max.muster@beispiel.example", name="Max Muster", password_hash=hash_password(DEMO_PASSWORD))
        s.add(other)
        s.flush()
        s.add(Membership(tenant_id=bsp.id, user_id=other.id, role="clerk", title="Buchhaltung"))
        mw_id, bsp_id = mw.id, bsp.id

    with tenant_session(mw_id, url) as s:
        services.tenant_settings(s, mw_id)
        sups = []
        for name, vat, city, cat in SUPPLIERS:
            sup = Supplier(tenant_id=mw_id, name=name, vat_id=vat, city=city, category=cat)
            s.add(sup)
            sups.append(sup)
        s.flush()
        gr_no = 0
        for number, si, days, lines, received in POS:
            po = PurchaseOrder(tenant_id=mw_id, number=number, supplier_id=sups[si].id, order_date=today - timedelta(days=days),
                               buyer="Jonas Weber", lines=[POLine(tenant_id=mw_id, line_no=i, sku=sku, description=d, quantity=D(q),
                                                                   unit_price_cents=p, vat_rate=D(19))
                                                            for i, (sku, d, q, p) in enumerate(lines, start=1)])
            s.add(po)
            s.flush()
            if received:
                gr_no += 1
                gr = GoodsReceipt(tenant_id=mw_id, number=f"WE-{today:%Y}-{gr_no:04d}", po_id=po.id,
                                  received_date=today - timedelta(days=days - 3), received_by="Lager Werk 1",
                                  lines=[GRLine(tenant_id=mw_id, po_line_id=pl.id, quantity=(pl.quantity * D(str(f))).quantize(D("1")))
                                         for pl, f in zip(po.lines, received, strict=True)])
                s.add(gr)
        for title, roles, owner, content in KNOWLEDGE:
            doc = KnowledgeDocument(tenant_id=mw_id, title=title, allowed_roles=roles, owner=owner, content=content.strip(),
                                    source="Synthetic demo policy", created_by=users["manager"].id)
            rag.index_document(s, doc)
            s.add(doc)

    def ctx(role: str) -> Ctx:
        u = users[role]
        return Ctx(u.id, mw_id, role, u.name, u.email, "seed")

    created: list[tuple[str, int, dict]] = []
    for number, sref, po, fmt, lines, days, extra in INVOICES:
        name, vat = (SUPPLIERS[sref][0], SUPPLIERS[sref][1]) if isinstance(sref, int) else sref
        issue = today - timedelta(days=days + 2)
        sample = SampleInvoice(number, name, vat, issue, issue + timedelta(days=30), po,
                               [SampleLine(sku, d, D(q), p) for sku, d, q, p in lines])
        data = to_ubl(sample) if fmt == "ubl" else to_pdf(sample)
        if extra.get("variant") == "resend":
            data = data.replace(b"Fictional data.", b"Fictional data (resent copy).")
        fname = f"{number.replace('/', '_')}{'-resend' if extra.get('variant') else ''}.{'xml' if fmt == 'ubl' else 'pdf'}"
        with tenant_session(mw_id, url) as s:
            inv = services.ingest(s, ctx("clerk"), fname, data)
            created.append((inv.display_id, days, extra))

    # Decisions, then spread receipt timestamps over the last two weeks (ordering preserved).
    for display_id, days, extra in created:
        with tenant_session(mw_id, url) as s:
            inv = services.get_invoice(s, mw_id, display_id)
            if extra.get("final") in ("approved", "exported") and inv.status == "awaiting_approval":
                services.decide(s, ctx("approver"), inv, "approved", "", None)
            if extra.get("final") == "exported" and inv.status == "approved":
                inv.status, inv.exported_at = "exported", now
                audit.record(s, mw_id, "invoice.exported", actor_id=users["clerk"].id, actor_name=users["clerk"].name,
                             actor_role="clerk", entity_type="invoice", entity_id=inv.display_id, detail="CSV export batch seed.")
            inv.received_at = now - timedelta(days=days, hours=3)
            if inv.decided_at:
                inv.decided_at = inv.received_at + timedelta(hours=6)

    with tenant_session(bsp_id, url) as s:
        services.tenant_settings(s, bsp_id)
        s.add(Supplier(tenant_id=bsp_id, name="Nordlicht Bürobedarf GmbH", vat_id="DE299988776", city="Kiel", category="Office"))
    with tenant_session(bsp_id, url) as s:
        o = s.execute(select(User).where(User.email == "max.muster@beispiel.example")).scalar_one()
        sample = SampleInvoice("NB-7781", "Nordlicht Bürobedarf GmbH", "DE299988776", today - timedelta(days=3), today + timedelta(days=27),
                               "", [SampleLine("NB-1", "Kopierpapier A4 (Karton)", D(20), 2490)])
        services.ingest(s, Ctx(o.id, bsp_id, "clerk", o.name, o.email), "NB-7781.xml", to_ubl(sample))

    print(f"Seeded tenants 'musterwerk' ({len(created)} invoices) and 'beispiel'. Demo password: {DEMO_PASSWORD}")
    for email, _name, role, _ in USERS:
        print(f"  {role:9} {email}")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--reset", action="store_true")
    seed(p.parse_args().reset)
