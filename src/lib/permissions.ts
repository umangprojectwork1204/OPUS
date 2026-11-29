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
};

export const ROLE_LABEL: Record<Role, string> = {
  clerk: "AP Clerk",
  approver: "Approver",
  manager: "Finance Manager",
  admin: "System Admin",
};

export function roleCan(role: Role, action: Action): boolean {
  return ROLE_ACTIONS[role].includes(action);
}

export function can(
  user: User,
  action: Action,
  inv?: Invoice,
  ctx?: { settings: Settings; evaluation?: Evaluation },
): Decision {
  if (!roleCan(user.role, action)) {
    return { ok: false, reason: `${ROLE_LABEL[user.role]}s cannot ${action} invoices.` };
  }
  if (!inv) return { ok: true };

  switch (action) {
    case "correct":
      if (!["exception", "returned"].includes(inv.status))
        return { ok: false, reason: "Only invoices in Exception or Returned can be edited." };
      return { ok: true };
    case "submit":
      if (!["exception", "returned"].includes(inv.status))
        return { ok: false, reason: "Invoice is not waiting for AP review." };
      if (ctx?.evaluation && ctx.evaluation.errors > 0)
        return { ok: false, reason: "Resolve all validation errors before sending to approval." };
      return { ok: true };
    case "approve": {
      if (inv.status !== "awaiting_approval") return { ok: false, reason: "Invoice is not awaiting approval." };
      if (ctx && inv.grossCents > ctx.settings.secondApprovalThresholdCents && user.role !== "manager")
        return { ok: false, reason: "Amount exceeds your approval limit — Finance Manager approval required." };
      const touched =
        inv.uploadedBy === user.id ||
        inv.corrections.some((c) => c.by === user.id) ||
        inv.varianceAccepted?.by === user.id;
      if (touched) return { ok: false, reason: "Separation of duties: you edited or submitted this invoice." };
      return { ok: true };
    }
    case "reject":
    case "return":
      if (!["awaiting_approval", "exception"].includes(inv.status))
        return { ok: false, reason: "Invoice is already decided." };
      return { ok: true };
    case "export":
      if (inv.status !== "approved") return { ok: false, reason: "Only approved invoices can be exported." };
      return { ok: true };
    default:
      return { ok: true };
  }
}
