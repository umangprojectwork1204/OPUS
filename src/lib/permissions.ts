// Explicit, least-privilege permission checks. In the real backend these run server-side;
// in this static demo they run in the browser and are enforced by the store.
import type { Evaluation } from "./evaluate";
import type { Invoice, Role, Settings, User } from "./types";

export type Action =
  | "upload"
  | "correct"
  | "submit"
  | "approve"
  | "reject"
  | "return"
  | "export"
  | "comment"
  | "settings";

export interface Decision {
  ok: boolean;
  reason?: string;
}

const ROLE_ACTIONS: Record<Role, Action[]> = {
  clerk: ["upload", "correct", "submit", "export", "comment"],
  approver: ["approve", "reject", "return", "comment"],
  manager: ["approve", "reject", "return", "export", "comment", "settings"],
  admin: ["settings", "comment"],
  auditor: [],
};

export const ROLE_LABEL: Record<Role, string> = {
  clerk: "AP Clerk",
  approver: "Approver",
  manager: "Finance Manager",
  admin: "System Admin",
  auditor: "Auditor",
};

export function roleCan(role: Role, action: Action): boolean {
  return ROLE_ACTIONS[role].includes(action);
}

export function can(
  user: User,
  action: Action,
  inv?: Invoice,
  ctx?: { settings: Settings; evaluation?: Evaluation; lang?: "en" | "de" },
): Decision {
  const L = (en: string, de: string) => (ctx?.lang === "de" ? de : en);
  if (!roleCan(user.role, action)) {
    return { ok: false, reason: L(`${ROLE_LABEL[user.role]}s cannot ${action} invoices.`, "Für Ihre Rolle nicht erlaubt.") };
  }
  if (!inv) return { ok: true };

  switch (action) {
    case "correct":
      if (!["exception", "returned", "on_hold"].includes(inv.status))
        return { ok: false, reason: L("Only invoices in review, returned or on hold can be edited.", "Nur Rechnungen in Prüfung, Wartestellung oder zurückgegebene Rechnungen sind bearbeitbar.") };
      return { ok: true };
    case "submit":
      if (!["exception", "returned", "on_hold"].includes(inv.status))
        return { ok: false, reason: L("Invoice is not waiting for AP review.", "Die Rechnung wartet nicht auf Prüfung durch die Buchhaltung.") };
      if (ctx?.evaluation && ctx.evaluation.errors > 0)
        return { ok: false, reason: L("Resolve all validation errors before sending to approval.", "Vor dem Senden zur Freigabe alle Prüffehler beheben.") };
      if (ctx?.evaluation?.match.outcome === "awaiting_goods_receipt")
        return { ok: false, reason: L("Waiting for goods receipt — the invoice is released automatically once goods are posted.", "Wartet auf Wareneingang – die Rechnung wird nach Buchung des Wareneingangs automatisch freigegeben.") };
      return { ok: true };
    case "approve": {
      if (inv.status !== "awaiting_approval") return { ok: false, reason: L("Invoice is not awaiting approval.", "Die Rechnung wartet nicht auf Freigabe.") };
      if (ctx && inv.grossCents > ctx.settings.secondApprovalThresholdCents && user.role !== "manager")
        return { ok: false, reason: L("Amount exceeds your approval limit — Finance Manager approval required.", "Betrag über Ihrem Freigabelimit – Freigabe durch die Leitung Finanzen erforderlich.") };
      const touched =
        inv.uploadedBy === user.id ||
        inv.corrections.some((c) => c.by === user.id) ||
        inv.varianceAccepted?.by === user.id;
      if (touched) return { ok: false, reason: L("Separation of duties: you edited or submitted this invoice.", "Funktionstrennung: Sie haben diese Rechnung bearbeitet oder eingereicht.") };
      return { ok: true };
    }
    case "reject":
    case "return":
      if (!["awaiting_approval", "exception", "on_hold"].includes(inv.status))
        return { ok: false, reason: L("Invoice is already decided.", "Über die Rechnung wurde bereits entschieden.") };
      return { ok: true };
    case "export":
      if (inv.status !== "approved") return { ok: false, reason: L("Only approved invoices can be exported.", "Nur freigegebene Rechnungen können exportiert werden.") };
      return { ok: true };
    default:
      return { ok: true };
  }
}
