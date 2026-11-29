// Exception Analyst (browser port of backend/app/agents/exception_analyst.py).
// Read-only: it only inspects the evaluation and policies and returns a PROPOSAL. It never changes data.
import type { Evaluation } from "./evaluate";
import { search, MIN_SCORE, type Citation } from "./knowledge";
import type { Invoice, Role } from "./types";

export type AnalystAction =
  | "approve_with_justification"
  | "correct_data"
  | "request_credit_note"
  | "contact_supplier"
  | "wait_for_goods_receipt"
  | "assign_purchase_order"
  | "reject_duplicate"
  | "no_action_needed";

export interface AnalystOutput {
  causes: { code: string; text: string }[];
  action: AnalystAction;
  citations: Citation[];
  toolsCalled: string[];
}

export function analyse(inv: Invoice, ev: Evaluation, role: Role): AnalystOutput {
  const tools = ["get_invoice", "get_validation_results", "get_match_result"];
  const causes = ev.rules.filter((r) => r.severity === "error" || r.severity === "warning").map((r) => ({ code: r.id, text: r.message }));
  ev.match.lines.forEach((l, i) => {
    if (l.outcome === "mismatch" || l.outcome === "unmatched") causes.push({ code: `LINE-${i + 1}`, text: l.note });
  });
  if (["awaiting_goods_receipt", "no_po_reference", "po_not_found"].includes(ev.match.outcome)) causes.push({ code: "MATCH", text: ev.match.explanation[0] ?? "" });
  const ids = new Set(causes.map((c) => c.code));
  const o = ev.match.outcome;
  let action: AnalystAction = "no_action_needed";
  if (ids.has("R09")) action = "reject_duplicate";
  else if (["R01", "R03", "R04", "R05", "R07", "R11"].some((x) => ids.has(x))) action = "correct_data";
  else if (o === "awaiting_goods_receipt") action = "wait_for_goods_receipt";
  else if (o === "no_po_reference" || o === "po_not_found") action = "assign_purchase_order";
  else if (o === "mismatch") action = ev.match.lines.some((l) => l.note.includes("Unit price") || l.note.includes("Einzelpreis")) ? "request_credit_note" : "contact_supplier";
  else if (ids.has("R02") || ids.has("R10")) action = "contact_supplier";
  const queries: Record<AnalystAction, string> = {
    reject_duplicate: "Dubletten Rechnungsnummer Lieferant",
    correct_data: "Returning invoices Accounts Payable corrected",
    wait_for_goods_receipt: "Dreiwegeabgleich Wareneingang Wartestellung",
    assign_purchase_order: "Rechnungen ohne Bestellung Rahmenvertrag",
    request_credit_note: "Toleranzen Preisabweichungen Gutschrift",
    contact_supplier: "Mengen Wareneingang Toleranzen",
    approve_with_justification: "approval limits",
    no_action_needed: "approval limits",
  };
  tools.push("search_policies");
  const citations = search(role, queries[action], 2).filter((c) => c.score >= MIN_SCORE);
  return { causes: causes.slice(0, 8), action, citations, toolsCalled: tools };
}
