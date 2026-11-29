// Deterministic two-way matching: invoice ↔ purchase order, with configurable tolerances.
import { lineNet, formatMoney } from "./money";
import type { Invoice, InvoiceLine, POLine, PurchaseOrder, Settings } from "./types";

export type MatchOutcome = "matched" | "within_tolerance" | "mismatch" | "no_po_reference" | "po_not_found";

export interface LineMatch {
  line: InvoiceLine;
  poLine?: POLine;
  priceVariancePct: number | null;
  qtyVariancePct: number | null;
  outcome: "ok" | "tolerance" | "mismatch" | "unmatched";
  note: string;
}

export interface MatchResult {
  outcome: MatchOutcome;
  po?: PurchaseOrder;
  lines: LineMatch[];
  explanation: string[];
  netVarianceCents: number;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

function findPoLine(line: InvoiceLine, po: PurchaseOrder, index: number): POLine | undefined {
  if (line.sku) {
    const bySku = po.lines.find((p) => p.sku === line.sku);
    if (bySku) return bySku;
  }
  const byDesc = po.lines.find((p) => p.description.toLowerCase() === line.description.toLowerCase());
  return byDesc ?? po.lines[index];
}

export function matchInvoice(inv: Invoice, pos: PurchaseOrder[], settings: Settings): MatchResult {
  if (!inv.poNumber) {
    return {
      outcome: "no_po_reference",
      lines: [],
      explanation: ["The invoice does not reference a purchase order. Route to a reviewer to assign one or approve as a non-PO invoice."],
      netVarianceCents: 0,
    };
  }
  const po = pos.find((p) => p.number.toUpperCase() === inv.poNumber.toUpperCase());
  if (!po) {
    return {
      outcome: "po_not_found",
      lines: [],
      explanation: [`Purchase order ${inv.poNumber} does not exist in the PO register.`],
      netVarianceCents: 0,
    };
  }

  const explanation: string[] = [];
  let hardMismatch = false;
  let toleranceUsed = false;

  if (po.supplierVatId !== inv.supplierVatId) {
    hardMismatch = true;
    explanation.push(`Supplier differs: PO is issued to ${po.supplierName}, invoice comes from ${inv.supplierName}.`);
  }

  const lines: LineMatch[] = inv.lines.map((line, i) => {
    const poLine = findPoLine(line, po, i);
    if (!poLine) {
      hardMismatch = true;
      return { line, priceVariancePct: null, qtyVariancePct: null, outcome: "unmatched", note: "No matching PO line." };
    }
    const priceVar = poLine.unitPriceCents === 0 ? 0 : ((line.unitPriceCents - poLine.unitPriceCents) / poLine.unitPriceCents) * 100;
    const qtyVar = poLine.quantity === 0 ? 0 : ((line.quantity - poLine.quantity) / poLine.quantity) * 100;
    const notes: string[] = [];
    let outcome: LineMatch["outcome"] = "ok";

    if (Math.abs(priceVar) > settings.priceTolerancePct) {
      outcome = "mismatch";
      notes.push(`Unit price ${formatMoney(line.unitPriceCents)} vs PO ${formatMoney(poLine.unitPriceCents)} (${priceVar > 0 ? "+" : ""}${round1(priceVar)}%, tolerance ±${settings.priceTolerancePct}%)`);
    } else if (priceVar !== 0) {
      outcome = "tolerance";
      notes.push(`Price ${priceVar > 0 ? "+" : ""}${round1(priceVar)}% within tolerance`);
    }

    if (qtyVar > settings.qtyTolerancePct) {
      outcome = "mismatch";
      notes.push(`Invoiced ${line.quantity} ${line.unit}, ordered ${poLine.quantity} ${poLine.unit}`);
    } else if (qtyVar < 0) {
      if (outcome === "ok") outcome = "tolerance";
      notes.push(`Partial delivery: ${line.quantity} of ${poLine.quantity} ${poLine.unit}`);
    }

    if (outcome === "mismatch") hardMismatch = true;
    if (outcome === "tolerance") toleranceUsed = true;
    return {
      line,
      poLine,
      priceVariancePct: round1(priceVar),
      qtyVariancePct: round1(qtyVar),
      outcome,
      note: notes.join("; ") || "Matches PO line exactly.",
    };
  });

  const invNet = inv.lines.reduce((s, l) => s + lineNet(l.quantity, l.unitPriceCents), 0);
  const poNetForMatched = lines.reduce(
    (s, m) => (m.poLine ? s + lineNet(m.line.quantity, m.poLine.unitPriceCents) : s),
    0,
  );
  const netVarianceCents = invNet - poNetForMatched;

  const mismatched = lines.filter((l) => l.outcome === "mismatch" || l.outcome === "unmatched").length;
  if (mismatched) explanation.push(`${mismatched} of ${lines.length} line(s) fall outside the agreed tolerance.`);
  if (netVarianceCents !== 0)
    explanation.push(`Invoice net is ${formatMoney(Math.abs(netVarianceCents))} ${netVarianceCents > 0 ? "above" : "below"} the PO price for the invoiced quantities.`);
  if (!hardMismatch && !toleranceUsed) explanation.push(`All ${lines.length} line(s) match ${po.number} exactly.`);
  if (!hardMismatch && toleranceUsed) explanation.push(`All lines match ${po.number} within configured tolerances.`);

  return {
    outcome: hardMismatch ? "mismatch" : toleranceUsed ? "within_tolerance" : "matched",
    po,
    lines,
    explanation,
    netVarianceCents,
  };
}
