// Deterministic two-/three-way matching: invoice ↔ purchase order ↔ goods receipts.
// Mirrors backend/app/domain/matching.py (the backend is the source of truth).
import { lineNet, formatMoney } from "./money";
import type { GoodsReceipt, Invoice, InvoiceLine, POLine, PurchaseOrder, Settings } from "./types";

export type MatchOutcome =
  | "matched"
  | "within_tolerance"
  | "mismatch"
  | "awaiting_goods_receipt"
  | "no_po_reference"
  | "po_not_found";

export interface LineMatch {
  line: InvoiceLine;
  poLine?: POLine;
  received: number | null;
  previouslyInvoiced: number;
  priceVariancePct: number | null;
  outcome: "ok" | "tolerance" | "mismatch" | "unmatched";
  note: string;
}

export interface MatchResult {
  outcome: MatchOutcome;
  matchType: "3-way" | "2-way" | "none";
  po?: PurchaseOrder;
  lines: LineMatch[];
  explanation: string[];
  netVarianceCents: number;
}

export interface MatchContext {
  lang?: "en" | "de";
  receipts: GoodsReceipt[];
  /** Earlier, non-rejected invoices (used for cumulative over-invoicing checks) */
  priorInvoices: Invoice[];
}

const round1 = (n: number) => Math.round(n * 10) / 10;

function findPoLine(line: InvoiceLine, po: PurchaseOrder, index: number): POLine | undefined {
  if (line.sku) {
    const bySku = po.lines.find((p) => p.sku === line.sku);
    if (bySku) return bySku;
  }
  return po.lines.find((p) => p.description.toLowerCase() === line.description.toLowerCase()) ?? po.lines[index];
}

export function receivedQty(po: PurchaseOrder, receipts: GoodsReceipt[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const gr of receipts) {
    if (gr.poNumber.toUpperCase() !== po.number.toUpperCase()) continue;
    for (const l of gr.lines) out[l.sku] = (out[l.sku] ?? 0) + l.quantity;
  }
  return out;
}

export function matchInvoice(inv: Invoice, pos: PurchaseOrder[], settings: Settings, ctx: MatchContext = { receipts: [], priorInvoices: [] }): MatchResult {
  const L = (en: string, de: string) => (ctx.lang === "de" ? de : en);
  if (!inv.poNumber) {
    return {
      outcome: "no_po_reference",
      matchType: "none",
      lines: [],
      explanation: [L("The invoice does not reference a purchase order. A reviewer must assign one or justify a non-PO invoice.", "Die Rechnung nennt keine Bestellung. Bitte Bestellung zuordnen oder eine Rechnung ohne Bestellung begründen.")],
      netVarianceCents: 0,
    };
  }
  const po = pos.find((p) => p.number.toUpperCase() === inv.poNumber.toUpperCase());
  if (!po) {
    return { outcome: "po_not_found", matchType: "none", lines: [], explanation: [L(`Purchase order ${inv.poNumber} does not exist in the PO register.`, `Bestellung ${inv.poNumber} ist nicht im Bestellregister vorhanden.`)], netVarianceCents: 0 };
  }
  const threeWay = settings.requireGoodsReceipt;
  const matchType = threeWay ? "3-way" : "2-way";
  const explanation: string[] = [];
  let hard = false;
  let tol = false;

  if (po.supplierVatId !== inv.supplierVatId) {
    hard = true;
    explanation.push(L(`Supplier differs: PO is issued to ${po.supplierName}, invoice comes from ${inv.supplierName}.`, `Lieferant weicht ab: Bestellung an ${po.supplierName}, Rechnung von ${inv.supplierName}.`));
  }

  const received = receivedQty(po, ctx.receipts);
  if (threeWay && !Object.values(received).some((q) => q > 0)) {
    return {
      outcome: "awaiting_goods_receipt",
      matchType,
      po,
      lines: [],
      explanation: [L(`No goods receipt has been posted for ${po.number} yet. The invoice is held until the goods arrive.`, `Zu ${po.number} ist noch kein Wareneingang gebucht. Die Rechnung wartet, bis die Ware eingetroffen ist.`)],
      netVarianceCents: 0,
    };
  }
  if (inv.lines.length === 0) {
    return { outcome: "mismatch", matchType, po, lines: [], explanation: [...explanation, L("No line items were captured, so line-level matching is not possible.", "Keine Positionen erfasst – ein Abgleich auf Positionsebene ist nicht möglich.")], netVarianceCents: 0 };
  }

  // Quantities already invoiced on this PO by earlier invoices
  const prev: Record<string, number> = {};
  for (const p of ctx.priorInvoices) {
    if (p.id === inv.id || p.poNumber.toUpperCase() !== po.number.toUpperCase()) continue;
    p.lines.forEach((l, i) => {
      const pl = findPoLine(l, po, i);
      if (pl) prev[pl.sku] = (prev[pl.sku] ?? 0) + l.quantity;
    });
  }

  const lines: LineMatch[] = inv.lines.map((line, i) => {
    const poLine = findPoLine(line, po, i);
    if (!poLine) {
      hard = true;
      return { line, received: null, previouslyInvoiced: 0, priceVariancePct: null, outcome: "unmatched", note: L("No matching PO line.", "Keine passende Bestellposition.") };
    }
    const notes: string[] = [];
    let outcome: LineMatch["outcome"] = "ok";
    const priceVar = poLine.unitPriceCents === 0 ? 0 : ((line.unitPriceCents - poLine.unitPriceCents) / poLine.unitPriceCents) * 100;
    if (Math.abs(priceVar) > settings.priceTolerancePct) {
      outcome = "mismatch";
      notes.push(L(`Unit price ${formatMoney(line.unitPriceCents)} vs PO ${formatMoney(poLine.unitPriceCents)} (${priceVar > 0 ? "+" : ""}${round1(priceVar)}%, tolerance ±${settings.priceTolerancePct}%)`, `Einzelpreis ${formatMoney(line.unitPriceCents)} statt ${formatMoney(poLine.unitPriceCents)} laut Bestellung (${priceVar > 0 ? "+" : ""}${round1(priceVar)} %, Toleranz ±${settings.priceTolerancePct} %)`));
    } else if (priceVar !== 0) {
      outcome = "tolerance";
      notes.push(L(`Price ${priceVar > 0 ? "+" : ""}${round1(priceVar)}% within tolerance`, `Preis ${priceVar > 0 ? "+" : ""}${round1(priceVar)} % innerhalb der Toleranz`));
    }
    const already = prev[poLine.sku] ?? 0;
    const factor = 1 + settings.qtyTolerancePct / 100;
    const openOnPo = poLine.quantity * factor - already;
    if (line.quantity > openOnPo + 1e-9) {
      outcome = "mismatch";
      notes.push(L(`Invoiced ${line.quantity}, but only ${Math.max(0, openOnPo)} remain open on the PO (ordered ${poLine.quantity}, already invoiced ${already})`, `Berechnet ${line.quantity}, offen sind laut Bestellung nur ${Math.max(0, openOnPo)} (bestellt ${poLine.quantity}, bereits berechnet ${already})`));
    }
    const rec = received[poLine.sku] ?? 0;
    if (threeWay) {
      const billable = rec * factor - already;
      if (line.quantity > billable + 1e-9) {
        outcome = "mismatch";
        notes.push(L(`Goods receipts only cover ${Math.max(0, billable)} not yet invoiced (received ${rec})`, `Wareneingänge decken nur ${Math.max(0, billable)} noch nicht berechnete Einheiten (geliefert ${rec})`));
      }
    }
    if (line.quantity < poLine.quantity - already && outcome === "ok") {
      outcome = "tolerance";
      notes.push(L(`Partial invoice: ${line.quantity} of ${poLine.quantity}`, `Teilrechnung: ${line.quantity} von ${poLine.quantity}`));
    }
    if (outcome === "mismatch") hard = true;
    if (outcome === "tolerance") tol = true;
    return {
      line,
      poLine,
      received: threeWay ? rec : null,
      previouslyInvoiced: already,
      priceVariancePct: round1(priceVar),
      outcome,
      note: notes.join("; ") || (threeWay ? L("Matches PO and goods receipt exactly.", "Stimmt mit Bestellung und Wareneingang überein.") : L("Matches PO exactly.", "Stimmt mit der Bestellung überein.")),
    };
  });

  const invNet = inv.lines.reduce((s, l) => s + lineNet(l.quantity, l.unitPriceCents), 0);
  const poNet = lines.reduce((s, m) => (m.poLine ? s + lineNet(m.line.quantity, m.poLine.unitPriceCents) : s), 0);
  const netVarianceCents = invNet - poNet;
  const bad = lines.filter((l) => l.outcome === "mismatch" || l.outcome === "unmatched").length;
  if (bad) explanation.push(L(`${bad} of ${lines.length} line(s) fall outside the agreed tolerance.`, `${bad} von ${lines.length} Position(en) liegen außerhalb der Toleranz.`));
  if (netVarianceCents !== 0) explanation.push(L(`Invoice net is ${formatMoney(Math.abs(netVarianceCents))} ${netVarianceCents > 0 ? "above" : "below"} the PO price for the invoiced quantities.`, `Der Nettobetrag liegt ${formatMoney(Math.abs(netVarianceCents))} ${netVarianceCents > 0 ? "über" : "unter"} dem Bestellpreis für die berechneten Mengen.`));
  const kind = threeWay ? L("PO and goods receipts", "Bestellung und Wareneingang") : L("the PO", "der Bestellung");
  if (!hard && !tol) explanation.push(L(`All ${lines.length} line(s) match ${kind} (${po.number}) exactly.`, `Alle ${lines.length} Position(en) stimmen mit ${kind} (${po.number}) überein.`));
  if (!hard && tol) explanation.push(L(`All lines match ${kind} (${po.number}) within configured tolerances.`, `Alle Positionen stimmen innerhalb der Toleranzen mit ${kind} (${po.number}) überein.`));

  return { outcome: hard ? "mismatch" : tol ? "within_tolerance" : "matched", matchType, po, lines, explanation, netVarianceCents };
}
