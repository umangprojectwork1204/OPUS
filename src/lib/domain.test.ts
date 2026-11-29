import { describe, expect, it } from "vitest";
import { lineNet, parseMoney, parseUserMoney, vatOf } from "./money";
import { isValidVatId, validateInvoice } from "./validation";
import { matchInvoice } from "./matching";
import { can } from "./permissions";
import { DEFAULT_SETTINGS, SUPPLIERS, USERS, seedGoodsReceipts, seedInvoices, seedPurchaseOrders } from "./seed";
import { evaluate } from "./evaluate";
import { invoicesToCsv } from "./store";
import type { Invoice } from "./types";

const now = new Date("2026-11-29T12:00:00Z");
const pos = seedPurchaseOrders(now);
const receipts = seedGoodsReceipts(pos);
const { invoices } = seedInvoices(now, pos, receipts);
const mctx = { receipts, priorInvoices: [] as Invoice[] };
const byNumber = (n: string, nth = 0) => invoices.filter((i) => i.number === n)[nth];
const ctx = { invoices, suppliers: SUPPLIERS, settings: DEFAULT_SETTINGS, pos, receipts, today: "2026-11-29" };
const rule = (inv: Invoice, id: string) => validateInvoice(inv, ctx).find((r) => r.id === id)!;

describe("money", () => {
  it("parses decimals into integer cents with half-up rounding", () => {
    expect(parseMoney("1234.5")).toBe(123450);
    expect(parseMoney("0.005")).toBe(1);
    expect(parseMoney("-12.344")).toBe(-1234);
    expect(parseMoney("12,50")).toBeNull();
    expect(parseMoney("abc")).toBeNull();
  });
  it("parses German and English user input", () => {
    expect(parseUserMoney("1.234,56")).toBe(123456);
    expect(parseUserMoney("1,234.56")).toBe(123456);
    expect(parseUserMoney("25.000,00 €")).toBe(2500000);
  });
  it("computes line net and VAT without float drift", () => {
    expect(lineNet(3, 1999)).toBe(5997);
    expect(lineNet(0.5, 333)).toBe(167);
    expect(vatOf(271750, 19)).toBe(51633); // 516.325 -> 516.33
    expect(vatOf(-271750, 19)).toBe(-51633);
  });
});

describe("validation rules", () => {
  it("accepts a clean invoice", () => {
    const res = validateInvoice(byNumber("KP-RE-2026-04411"), ctx);
    expect(res.filter((r) => r.severity === "error")).toEqual([]);
  });
  it("detects net + VAT != gross", () => {
    expect(rule(byNumber("WIB-2026-3391"), "R04").severity).toBe("error");
  });
  it("flags the later of two identical invoices as duplicate, never the original", () => {
    expect(rule(byNumber("AV-2026-0871", 0), "R09").severity).toBe("pass");
    expect(rule(byNumber("AV-2026-0871", 1), "R09").severity).toBe("error");
  });
  it("validates VAT ID format", () => {
    expect(isValidVatId("DE811234567")).toBe(true);
    expect(isValidVatId("DE12345")).toBe(false);
    expect(isValidVatId("ATU12345678")).toBe(true);
  });
  it("rejects due date before issue date", () => {
    expect(rule(byNumber("BE-24-12233"), "R07").severity).toBe("error");
  });
  it("warns about low-confidence fields until reviewed", () => {
    const inv = byNumber("RR-INV-11040");
    expect(rule(inv, "R11").severity).toBe("warning");
    const reviewed = { ...inv, corrections: ["number", "dueDate"].map((f) => ({ field: f as "number", from: "x", to: "x", by: "u-clerk", at: "", reason: "ok" })) };
    expect(rule(reviewed, "R11").severity).toBe("pass");
  });
});

describe("PO matching", () => {
  it("matches exactly", () => expect(matchInvoice(byNumber("KP-RE-2026-04411"), pos, DEFAULT_SETTINGS, mctx).outcome).toBe("matched"));
  it("accepts price variance within tolerance", () => expect(matchInvoice(byNumber("WIB-2026-3307"), pos, DEFAULT_SETTINGS, mctx).outcome).toBe("within_tolerance"));
  it("flags price variance above tolerance", () => expect(matchInvoice(byNumber("KP-RE-2026-04502"), pos, DEFAULT_SETTINGS, mctx).outcome).toBe("mismatch"));
  it("flags over-delivery", () => expect(matchInvoice(byNumber("BE-24-12011"), pos, DEFAULT_SETTINGS, mctx).outcome).toBe("mismatch"));
  it("treats partial delivery as tolerance", () => expect(matchInvoice(byNumber("WIB-2026-3420"), pos, DEFAULT_SETTINGS, mctx).outcome).toBe("within_tolerance"));
  it("reports unknown PO and missing PO", () => {
    expect(matchInvoice(byNumber("HL-55298"), pos, DEFAULT_SETTINGS, mctx).outcome).toBe("po_not_found");
    expect(matchInvoice(byNumber("RR-SUB-2026-11"), pos, DEFAULT_SETTINGS, mctx).outcome).toBe("no_po_reference");
  });
  it("respects a looser tolerance setting", () => {
    expect(matchInvoice(byNumber("KP-RE-2026-04502"), pos, { ...DEFAULT_SETTINGS, priceTolerancePct: 10 }, mctx).outcome).toBe("within_tolerance");
  });
});

describe("three-way matching", () => {
  it("holds an invoice until goods are received", () => {
    const inv = byNumber("WIB-2026-3455");
    expect(matchInvoice(inv, pos, DEFAULT_SETTINGS, mctx).outcome).toBe("awaiting_goods_receipt");
    expect(inv.status).toBe("on_hold");
    expect(matchInvoice(inv, pos, { ...DEFAULT_SETTINGS, requireGoodsReceipt: false }, mctx).outcome).toBe("matched");
  });
  it("flags invoiced quantity above received quantity", () => {
    const inv = { ...byNumber("WIB-2026-3420"), lines: byNumber("WIB-2026-3420").lines.map((l) => ({ ...l, quantity: 45 })) };
    const m = matchInvoice(inv, pos, DEFAULT_SETTINGS, mctx);
    expect(m.outcome).toBe("mismatch");
    expect(m.lines[0].note).toContain("Goods receipts only cover 40");
  });
  it("catches cumulative over-invoicing across invoices", () => {
    const first = byNumber("KP-RE-2026-04411");
    const m = matchInvoice({ ...first, id: "X", receivedAt: "2099-01-01" }, pos, DEFAULT_SETTINGS, { receipts, priorInvoices: [first] });
    expect(m.outcome).toBe("mismatch");
  });
});

describe("permissions", () => {
  const [clerk, approver, manager, admin] = USERS;
  const pending = invoices.find((i) => i.status === "awaiting_approval" && i.grossCents < DEFAULT_SETTINGS.secondApprovalThresholdCents)!;
  const big = byNumber("KP-RE-2026-04618");
  const opts = { settings: DEFAULT_SETTINGS };
  it("lets approvers approve but not clerks or admins", () => {
    expect(can(approver, "approve", pending, opts).ok).toBe(true);
    expect(can(clerk, "approve", pending, opts).ok).toBe(false);
    expect(can(admin, "approve", pending, opts).ok).toBe(false);
  });
  it("requires the finance manager above the threshold", () => {
    expect(big.status).toBe("awaiting_approval");
    expect(can(approver, "approve", big, opts).ok).toBe(false);
    expect(can(manager, "approve", big, opts).ok).toBe(true);
  });
  it("enforces separation of duties", () => {
    const edited = { ...pending, corrections: [{ field: "number" as const, from: "a", to: "b", by: approver.id, at: "", reason: "x" }] };
    expect(can(approver, "approve", edited, opts).ok).toBe(false);
  });
  it("blocks submitting while goods receipt is missing", () => {
    const inv = byNumber("WIB-2026-3455");
    expect(can(clerk, "submit", inv, { ...opts, evaluation: evaluate(inv, ctx) }).ok).toBe(false);
  });
  it("blocks submitting while validation errors exist", () => {
    const inv = byNumber("WIB-2026-3391");
    expect(can(clerk, "submit", inv, { ...opts, evaluation: evaluate(inv, ctx) }).ok).toBe(false);
  });
});

describe("seed data", () => {
  it("routes clean invoices to approval and problem invoices to review", () => {
    expect(byNumber("BE-24-12190").status).toBe("awaiting_approval");
    for (const n of ["KP-RE-2026-04502", "BE-24-12011", "HL-55298", "WIB-2026-3391", "2026-118", "RR-INV-11040", "BE-24-12233"]) {
      expect(byNumber(n).status, n).toBe("exception");
    }
  });
});

describe("CSV export", () => {
  it("uses German decimals and neutralises formula injection", () => {
    const inv = { ...byNumber("KP-RE-2026-04411"), supplierName: "=HYPERLINK(\"x\")" };
    const csv = invoicesToCsv([inv]);
    expect(csv).toContain("7247,10");
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
  });
});
