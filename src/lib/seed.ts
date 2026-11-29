// Synthetic demo data. All companies, people, VAT IDs and invoices are fictional.
import { computedTotals } from "./validation";
import { evaluate, ingestStatus } from "./evaluate";
import { isoDay } from "./format";
import type {
  Evidence,
  GoodsReceipt,
  HeaderField,
  Invoice,
  InvoiceStatus,
  PurchaseOrder,
  Settings,
  SourceFormat,
  Supplier,
  User,
} from "./types";

export const TENANT = { id: "t-musterwerk", name: "Musterwerk GmbH", city: "Stuttgart" };

export const USERS: User[] = [
  { id: "u-clerk", name: "Lena Fischer", initials: "LF", role: "clerk", title: "Accounts Payable Clerk" },
  { id: "u-approver", name: "Jonas Weber", initials: "JW", role: "approver", title: "Team Lead Procurement" },
  { id: "u-manager", name: "Miriam Koch", initials: "MK", role: "manager", title: "Head of Finance" },
  { id: "u-admin", name: "Tobias Braun", initials: "TB", role: "admin", title: "IT Administrator" },
];

export const DEFAULT_SETTINGS: Settings = {
  priceTolerancePct: 2,
  qtyTolerancePct: 0,
  secondApprovalThresholdCents: 2_500_000,
  lowConfidenceThreshold: 0.85,
  requireGoodsReceipt: true,
};

export const SUPPLIERS: Supplier[] = [
  { id: "s1", name: "Kessler Präzisionsteile GmbH", vatId: "DE811234567", city: "Stuttgart", category: "Machined parts" },
  { id: "s2", name: "Alpenland Verpackung GmbH", vatId: "DE298765431", city: "Rosenheim", category: "Packaging" },
  { id: "s3", name: "Hanse Logistik KG", vatId: "DE134567892", city: "Hamburg", category: "Freight" },
  { id: "s4", name: "Brenner Elektrotechnik GmbH", vatId: "DE256781234", city: "Nürnberg", category: "Electrical" },
  { id: "s5", name: "Weserland Industriebedarf GmbH", vatId: "DE317654298", city: "Bremen", category: "MRO supplies" },
  { id: "s6", name: "Rhein-Ruhr IT Services GmbH", vatId: "DE145678923", city: "Essen", category: "IT services" },
];
const S = Object.fromEntries(SUPPLIERS.map((s) => [s.id, s])) as Record<string, Supplier>;

type L = [sku: string, description: string, qty: number, priceCents: number, vat?: number];

function po(number: string, s: Supplier, daysAgo: number, lines: L[], now: Date, buyer = "Jonas Weber"): PurchaseOrder {
  const d = new Date(now);
  d.setDate(d.getDate() - daysAgo);
  return {
    number,
    supplierVatId: s.vatId,
    supplierName: s.name,
    orderDate: isoDay(d),
    buyer,
    status: "open",
    lines: lines.map(([sku, description, quantity, unitPriceCents, vatRate = 19]) => ({
      sku,
      description,
      quantity,
      unit: "H87",
      unitPriceCents,
      vatRate,
    })),
  };
}

export function seedPurchaseOrders(now: Date): PurchaseOrder[] {
  return [
    po("PO-2026-1101", S.s1, 30, [["KP-1001", "Präzisionswelle Ø20 mm", 200, 1850], ["KP-2040", "Flanschlager FL204", 100, 2390]], now),
    po("PO-2026-1102", S.s2, 29, [["AV-300", "Faltkarton 600×400×400", 1000, 142], ["AV-410", "Stretchfolie 500 mm", 40, 1290]], now),
    po("PO-2026-1103", S.s4, 28, [["BE-77", "Schütz 3-polig 24 V", 30, 6420], ["BE-12", "Leitungsschutzschalter B16", 80, 845]], now),
    po("PO-2026-1104", S.s5, 26, [["WI-5", "Nitril-Handschuhe Gr. L (100 Stk.)", 60, 890], ["WI-9", "Kühlschmierstoff 20 L", 10, 11900]], now),
    po("PO-2026-1105", S.s6, 25, [["RR-SUP", "IT-Support Pauschale", 1, 420000], ["RR-LIC", "Endpoint-Lizenzen", 85, 1100]], now),
    po("PO-2026-1106", S.s1, 24, [["KP-3300", "Zahnrad Modul 2, Z=40", 150, 3420]], now),
    po("PO-2026-1107", S.s2, 22, [["AV-300", "Faltkarton 600×400×400", 500, 142]], now),
    po("PO-2026-1108", S.s4, 20, [["BE-90", "Kabelkanal 60×60, 2 m", 100, 1275]], now),
    po("PO-2026-1109", S.s6, 18, [["RR-NB", "Notebook 14\" inkl. Einrichtung", 6, 129000]], now),
    po("PO-2026-1110", S.s1, 16, [["KP-9000", "CNC-Drehteile Baugruppe A", 400, 9850]], now, "Miriam Koch"),
    po("PO-2026-1111", S.s4, 14, [["BE-77", "Schütz 3-polig 24 V", 20, 6420], ["BE-31", "Klemmenblock 4 mm²", 500, 62]], now),
    po("PO-2026-1112", S.s5, 12, [["WI-22", "Schutzbrille klar", 50, 735]], now),
    po("PO-2026-1113", S.s2, 10, [["AV-410", "Stretchfolie 500 mm", 60, 1290]], now),
    po("PO-2026-1114", S.s1, 9, [["KP-1001", "Präzisionswelle Ø20 mm", 120, 1850]], now),
    po("PO-2026-1115", S.s5, 8, [["WI-9", "Kühlschmierstoff 20 L", 6, 11900]], now),
    po("PO-2026-1116", S.s5, 7, [["WI-31", "Gehörschutzstöpsel (200 Paar)", 10, 3450]], now),
    po("PO-2026-1117", S.s4, 6, [["BE-12", "Leitungsschutzschalter B16", 40, 845]], now),
  ];
}

/** Wareneingänge (goods receipts). PO-2026-1116 has none yet → its invoice waits on hold (three-way match). */
export function seedGoodsReceipts(pos: PurchaseOrder[]): GoodsReceipt[] {
  const partial: Record<string, number> = { "PO-2026-1112": 40 };
  let n = 0;
  return pos
    .filter((p) => p.number !== "PO-2026-1116")
    .map((p) => {
      const d = new Date(p.orderDate + "T00:00:00");
      d.setDate(d.getDate() + 3);
      n += 1;
      return {
        number: `WE-2026-${String(n).padStart(4, "0")}`,
        poNumber: p.number,
        date: isoDay(d),
        receivedBy: "Lager Werk 1",
        lines: p.lines.map((l) => ({ sku: l.sku, quantity: partial[p.number] ?? l.quantity })),
      };
    });
}

const PDF_CONF: Record<HeaderField, number> = {
  number: 0.97,
  supplierName: 0.99,
  supplierVatId: 0.96,
  issueDate: 0.98,
  dueDate: 0.94,
  poNumber: 0.95,
  netCents: 0.97,
  vatCents: 0.97,
  grossCents: 0.99,
};
const PDF_SRC: Record<HeaderField, string> = {
  number: "PDF p.1 · header, right block",
  supplierName: "PDF p.1 · letterhead",
  supplierVatId: "PDF p.1 · footer",
  issueDate: "PDF p.1 · header, right block",
  dueDate: "PDF p.1 · payment terms",
  poNumber: "PDF p.1 · reference line",
  netCents: "PDF p.1 · totals table",
  vatCents: "PDF p.1 · totals table",
  grossCents: "PDF p.1 · totals table",
};
const XML_SRC: Record<HeaderField, string> = {
  number: "BT-1 Invoice number",
  supplierName: "BT-27 Seller name",
  supplierVatId: "BT-31 Seller VAT identifier",
  issueDate: "BT-2 Invoice issue date",
  dueDate: "BT-9 Payment due date",
  poNumber: "BT-13 Purchase order reference",
  netCents: "BT-109 Total without VAT",
  vatCents: "BT-110 Total VAT amount",
  grossCents: "BT-112 Total with VAT",
};

function evidenceFor(format: SourceFormat, overrides: Partial<Record<HeaderField, number>> = {}) {
  const e: Partial<Record<HeaderField, Evidence>> = {};
  for (const k of Object.keys(PDF_CONF) as HeaderField[]) {
    e[k] =
      format === "pdf"
        ? { confidence: overrides[k] ?? PDF_CONF[k], source: PDF_SRC[k] }
        : { confidence: 1, source: XML_SRC[k] };
  }
  return e;
}

interface Spec {
  n: string;
  s: Supplier | { name: string; vatId: string };
  hoursAgo: number;
  po: string;
  format: SourceFormat;
  lines: L[];
  dueDays?: number;
  grossAdjust?: number;
  conf?: Partial<Record<HeaderField, number>>;
  final?: { status: InvoiceStatus; by: string; afterHours: number; exportAfterHours?: number; comment?: string };
}

const SPECS: Spec[] = [
  { n: "KP-RE-2026-04411", s: S.s1, hoursAgo: 13 * 24 + 3, po: "PO-2026-1101", format: "xrechnung-ubl", lines: [["KP-1001", "Präzisionswelle Ø20 mm", 200, 1850], ["KP-2040", "Flanschlager FL204", 100, 2390]], final: { status: "exported", by: "u-approver", afterHours: 5, exportAfterHours: 20 } },
  { n: "AV-2026-0871", s: S.s2, hoursAgo: 12 * 24 + 6, po: "PO-2026-1102", format: "xrechnung-cii", lines: [["AV-300", "Faltkarton 600×400×400", 1000, 142], ["AV-410", "Stretchfolie 500 mm", 40, 1290]], final: { status: "exported", by: "u-approver", afterHours: 9, exportAfterHours: 26 } },
  { n: "HL-55102", s: S.s3, hoursAgo: 12 * 24 + 1, po: "", format: "pdf", lines: [["HL-FR", "Frachtkosten Hamburg–München", 1, 152000]], final: { status: "exported", by: "u-manager", afterHours: 22, exportAfterHours: 30, comment: "Framework freight contract, no PO required." } },
  { n: "BE-24-11873", s: S.s4, hoursAgo: 11 * 24 + 2, po: "PO-2026-1103", format: "xrechnung-ubl", lines: [["BE-77", "Schütz 3-polig 24 V", 30, 6420], ["BE-12", "Leitungsschutzschalter B16", 80, 845]], final: { status: "exported", by: "u-approver", afterHours: 3, exportAfterHours: 24 } },
  { n: "WIB-2026-3307", s: S.s5, hoursAgo: 10 * 24 + 4, po: "PO-2026-1104", format: "pdf", lines: [["WI-5", "Nitril-Handschuhe Gr. L (100 Stk.)", 60, 903], ["WI-9", "Kühlschmierstoff 20 L", 10, 11900]], final: { status: "approved", by: "u-approver", afterHours: 7 } },
  { n: "RR-INV-10982", s: S.s6, hoursAgo: 9 * 24 + 5, po: "PO-2026-1105", format: "xrechnung-ubl", lines: [["RR-SUP", "IT-Support Pauschale", 1, 420000], ["RR-LIC", "Endpoint-Lizenzen", 85, 1100]], final: { status: "approved", by: "u-approver", afterHours: 4 } },
  { n: "KP-RE-2026-04502", s: S.s1, hoursAgo: 8 * 24 + 2, po: "PO-2026-1106", format: "xrechnung-ubl", lines: [["KP-3300", "Zahnrad Modul 2, Z=40", 150, 3695]] },
  { n: "AV-2026-0902", s: S.s2, hoursAgo: 8 * 24 + 7, po: "PO-2026-1107", format: "pdf", lines: [["AV-300", "Faltkarton 600×400×400", 500, 142]], final: { status: "rejected", by: "u-approver", afterHours: 6, comment: "Delivered to wrong plant — supplier will reissue to Werk 2." } },
  { n: "BE-24-12011", s: S.s4, hoursAgo: 6 * 24 + 3, po: "PO-2026-1108", format: "xrechnung-cii", lines: [["BE-90", "Kabelkanal 60×60, 2 m", 120, 1275]] },
  { n: "HL-55298", s: S.s3, hoursAgo: 5 * 24 + 6, po: "PO-2026-1999", format: "pdf", lines: [["HL-FR", "Frachtkosten Hamburg–Stuttgart", 1, 184000]] },
  { n: "WIB-2026-3391", s: S.s5, hoursAgo: 5 * 24 + 1, po: "PO-2026-1115", format: "pdf", lines: [["WI-9", "Kühlschmierstoff 20 L", 6, 11900]], grossAdjust: 100 },
  { n: "AV-2026-0871", s: S.s2, hoursAgo: 4 * 24 + 5, po: "PO-2026-1102", format: "xrechnung-ubl", lines: [["AV-300", "Faltkarton 600×400×400", 1000, 142], ["AV-410", "Stretchfolie 500 mm", 40, 1290]] },
  { n: "2026-118", s: { name: "Meyer Montageservice", vatId: "DE12345" }, hoursAgo: 4 * 24 + 2, po: "", format: "pdf", lines: [["", "Montage Förderband, 6 Std.", 6, 7800]] },
  { n: "RR-INV-11040", s: S.s6, hoursAgo: 3 * 24 + 4, po: "PO-2026-1109", format: "pdf", lines: [["RR-NB", "Notebook 14\" inkl. Einrichtung", 6, 129000]], conf: { number: 0.62, dueDate: 0.71 } },
  { n: "KP-RE-2026-04618", s: S.s1, hoursAgo: 3 * 24 + 1, po: "PO-2026-1110", format: "xrechnung-ubl", lines: [["KP-9000", "CNC-Drehteile Baugruppe A", 400, 9850]] },
  { n: "BE-24-12190", s: S.s4, hoursAgo: 2 * 24 + 5, po: "PO-2026-1111", format: "xrechnung-cii", lines: [["BE-77", "Schütz 3-polig 24 V", 20, 6420], ["BE-31", "Klemmenblock 4 mm²", 500, 62]] },
  { n: "WIB-2026-3420", s: S.s5, hoursAgo: 2 * 24 + 2, po: "PO-2026-1112", format: "pdf", lines: [["WI-22", "Schutzbrille klar", 40, 735]] },
  { n: "RR-SUB-2026-11", s: S.s6, hoursAgo: 30, po: "", format: "pdf", lines: [["RR-SAAS", "Cloud-Backup Abonnement", 1, 34900]] },
  { n: "AV-2026-0955", s: S.s2, hoursAgo: 26, po: "PO-2026-1113", format: "xrechnung-ubl", lines: [["AV-410", "Stretchfolie 500 mm", 60, 1290]] },
  { n: "BE-24-12233", s: S.s4, hoursAgo: 20, po: "PO-2026-1117", format: "pdf", lines: [["BE-12", "Leitungsschutzschalter B16", 40, 845]], dueDays: -5 },
  { n: "KP-RE-2026-04690", s: S.s1, hoursAgo: 5, po: "PO-2026-1114", format: "xrechnung-ubl", lines: [["KP-1001", "Präzisionswelle Ø20 mm", 120, 1850]] },
  { n: "WIB-2026-3455", s: S.s5, hoursAgo: 2, po: "PO-2026-1116", format: "xrechnung-cii", lines: [["WI-31", "Gehörschutzstöpsel (200 Paar)", 10, 3450]] },
];

export interface SeedAuditDraft {
  at: string;
  actorId: string;
  action: string;
  invoiceId?: string;
  detail: string;
}

export function seedInvoices(now: Date, pos: PurchaseOrder[], receipts: GoodsReceipt[] = seedGoodsReceipts(pos)): { invoices: Invoice[]; audit: SeedAuditDraft[] } {
  const invoices: Invoice[] = [];
  const audit: SeedAuditDraft[] = [];
  const hoursBefore = (h: number) => new Date(now.getTime() - h * 3600_000);

  SPECS.forEach((spec, i) => {
    const id = `INV-${String(1001 + i)}`;
    const received = hoursBefore(spec.hoursAgo);
    const issue = new Date(received);
    issue.setDate(issue.getDate() - 2);
    const due = new Date(issue);
    due.setDate(due.getDate() + (spec.dueDays ?? 30));
    const lines = spec.lines.map(([sku, description, quantity, unitPriceCents, vatRate = 19], j) => ({
      id: `L${j + 1}`,
      sku: sku || undefined,
      description,
      quantity,
      unit: "H87",
      unitPriceCents,
      vatRate,
    }));
    const inv: Invoice = {
      id,
      tenantId: TENANT.id,
      number: spec.n,
      supplierName: spec.s.name,
      supplierVatId: spec.s.vatId,
      issueDate: isoDay(issue),
      dueDate: isoDay(due),
      currency: "EUR",
      poNumber: spec.po,
      lines,
      netCents: 0,
      vatCents: 0,
      grossCents: 0,
      format: spec.format,
      fileName:
        spec.format === "pdf"
          ? `${spec.n.replace(/[^\w-]/g, "_")}.pdf`
          : `${spec.n.replace(/[^\w-]/g, "_")}_${spec.format === "xrechnung-ubl" ? "ubl" : "cii"}.xml`,
      receivedAt: received.toISOString(),
      uploadedBy: "u-clerk",
      status: "exception",
      evidence: evidenceFor(spec.format, spec.conf),
      corrections: [],
      comments: [],
    };
    const t = computedTotals(inv);
    inv.netCents = t.net;
    inv.vatCents = t.vat;
    inv.grossCents = t.gross + (spec.grossAdjust ?? 0);

    audit.push({ at: received.toISOString(), actorId: "u-clerk", action: "invoice.uploaded", invoiceId: id, detail: `${inv.fileName} uploaded (${spec.format === "pdf" ? "PDF" : "structured XML"}).` });
    const processedAt = new Date(received.getTime() + 40_000).toISOString();
    audit.push({ at: processedAt, actorId: "system", action: "invoice.processed", invoiceId: id, detail: spec.format === "pdf" ? "Fields extracted from PDF; validation and PO matching completed." : "Structured XML parsed; validation and PO matching completed." });
    invoices.push(inv);
  });

  // Evaluate after all invoices exist (duplicate checks need the full set).
  const today = isoDay(now);
  invoices.forEach((inv, i) => {
    const spec = SPECS[i];
    const evaluation = evaluate(inv, { invoices, suppliers: SUPPLIERS, settings: DEFAULT_SETTINGS, today, pos, receipts });
    const auto = ingestStatus(evaluation);
    const processedAt = new Date(new Date(inv.receivedAt).getTime() + 41_000).toISOString();
    audit.push({
      at: processedAt,
      actorId: "system",
      action: auto === "exception" ? "invoice.exception" : auto === "on_hold" ? "invoice.on_hold" : "invoice.routed",
      invoiceId: inv.id,
      detail: auto === "awaiting_approval" ? "All checks passed — routed to approval." : `${auto === "on_hold" ? "Held" : "Routed to exception queue"}: ${evaluation.reasons.join(", ")}.`,
    });
    inv.status = auto;
    if (spec.final) {
      const decided = new Date(new Date(inv.receivedAt).getTime() + spec.final.afterHours * 3600_000);
      if (auto === "exception" && spec.final.status !== "rejected") {
        // e.g. non-PO invoice: AP confirmed and sent to approval
        const sub = new Date(decided.getTime() - 3600_000).toISOString();
        inv.varianceAccepted = { by: "u-clerk", at: sub, reason: "Framework contract — no PO required." };
        audit.push({ at: sub, actorId: "u-clerk", action: "invoice.submitted", invoiceId: inv.id, detail: "Sent to approval with justification: Framework contract — no PO required." });
      }
      inv.status = spec.final.status === "exported" ? "approved" : spec.final.status;
      inv.decidedBy = spec.final.by;
      inv.decidedAt = decided.toISOString();
      if (spec.final.comment) inv.comments.push({ id: `c-${inv.id}`, by: spec.final.by, at: decided.toISOString(), text: spec.final.comment });
      audit.push({
        at: decided.toISOString(),
        actorId: spec.final.by,
        action: spec.final.status === "rejected" ? "invoice.rejected" : "invoice.approved",
        invoiceId: inv.id,
        detail: spec.final.status === "rejected" ? `Rejected: ${spec.final.comment}` : "Approved for payment preparation.",
      });
      if (spec.final.status === "exported" && spec.final.exportAfterHours) {
        const ex = new Date(new Date(inv.receivedAt).getTime() + spec.final.exportAfterHours * 3600_000);
        inv.status = "exported";
        inv.exportedAt = ex.toISOString();
        audit.push({ at: ex.toISOString(), actorId: "u-clerk", action: "invoice.exported", invoiceId: inv.id, detail: "Included in CSV export batch for ERP import." });
      }
    }
  });

  audit.sort((a, b) => a.at.localeCompare(b.at));
  return { invoices, audit };
}
