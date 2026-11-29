import { matchInvoice, type MatchResult } from "./matching";
import { summarize, validateInvoice, type RuleResult, type ValidationContext } from "./validation";
import type { GoodsReceipt, Invoice, InvoiceStatus, PurchaseOrder } from "./types";

export interface Evaluation {
  rules: RuleResult[];
  match: MatchResult;
  errors: number;
  warnings: number;
  /** Short human-readable reasons why the invoice needs attention */
  reasons: string[];
}

export function evaluate(inv: Invoice, ctx: ValidationContext & { pos: PurchaseOrder[]; receipts?: GoodsReceipt[] }): Evaluation {
  const rules = validateInvoice(inv, ctx);
  const prior = ctx.invoices.filter((o) => o.id !== inv.id && o.status !== "rejected" && o.receivedAt < inv.receivedAt);
  const match = matchInvoice(inv, ctx.pos, ctx.settings, { receipts: ctx.receipts ?? [], priorInvoices: prior, lang: ctx.lang });
  const L = (en: string, de: string) => (ctx.lang === "de" ? de : en);
  const { errors, warnings } = summarize(rules);
  const reasons: string[] = [];
  for (const r of rules) if (r.severity === "error") reasons.push(r.name);
  if (match.outcome === "mismatch") reasons.push(L("PO mismatch", "Abweichung zur Bestellung"));
  if (match.outcome === "po_not_found") reasons.push(L("PO not found", "Bestellung unbekannt"));
  if (match.outcome === "no_po_reference") reasons.push(L("No PO reference", "Ohne Bestellbezug"));
  if (match.outcome === "awaiting_goods_receipt") reasons.push(L("Awaiting goods receipt", "Wareneingang fehlt"));
  if (rules.find((r) => r.id === "R11" && r.severity === "warning")) reasons.push(L("Low confidence", "Unsichere Erkennung"));
  return { rules, match, errors, warnings, reasons };
}

/** Status after automatic processing: clean invoices go straight to approval. */
export function ingestStatus(ev: Evaluation): InvoiceStatus {
  const lowConfidence = ev.rules.some((r) => r.id === "R11" && r.severity === "warning");
  const duplicateWarning = ev.rules.some((r) => r.id === "R09" && r.severity !== "pass");
  if (ev.match.outcome === "awaiting_goods_receipt" && ev.errors === 0) return "on_hold";
  const matchOk = ev.match.outcome === "matched" || ev.match.outcome === "within_tolerance";
  return ev.errors === 0 && matchOk && !lowConfidence && !duplicateWarning ? "awaiting_approval" : "exception";
}
