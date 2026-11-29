import { matchInvoice, type MatchResult } from "./matching";
import { summarize, validateInvoice, type RuleResult, type ValidationContext } from "./validation";
import type { Invoice, InvoiceStatus, PurchaseOrder } from "./types";

export interface Evaluation {
  rules: RuleResult[];
  match: MatchResult;
  errors: number;
  warnings: number;
  /** Short human-readable reasons why the invoice needs attention */
  reasons: string[];
}

export function evaluate(inv: Invoice, ctx: ValidationContext & { pos: PurchaseOrder[] }): Evaluation {
  const rules = validateInvoice(inv, ctx);
  const match = matchInvoice(inv, ctx.pos, ctx.settings);
  const { errors, warnings } = summarize(rules);
  const reasons: string[] = [];
  for (const r of rules) if (r.severity === "error") reasons.push(r.name);
  if (match.outcome === "mismatch") reasons.push("PO mismatch");
  if (match.outcome === "po_not_found") reasons.push("PO not found");
  if (match.outcome === "no_po_reference") reasons.push("No PO reference");
  if (rules.find((r) => r.id === "R11" && r.severity === "warning")) reasons.push("Low confidence");
  return { rules, match, errors, warnings, reasons };
}

/** Status after automatic processing: clean invoices go straight to approval. */
export function ingestStatus(ev: Evaluation): InvoiceStatus {
  const lowConfidence = ev.rules.some((r) => r.id === "R11" && r.severity === "warning");
  const duplicateWarning = ev.rules.some((r) => r.id === "R09" && r.severity !== "pass");
  const matchOk = ev.match.outcome === "matched" || ev.match.outcome === "within_tolerance";
  return ev.errors === 0 && matchOk && !lowConfidence && !duplicateWarning ? "awaiting_approval" : "exception";
}
