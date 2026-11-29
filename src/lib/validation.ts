// Deterministic, versioned validation rules. No AI is involved here.
// These are engineering checks, not tax or legal advice.
import { lineNet, vatOf, formatMoney } from "./money";
import type { Invoice, Settings, Supplier } from "./types";

export const RULESET_VERSION = "DE-AP-1.0.0";

export type Severity = "pass" | "warning" | "error" | "skipped";

export interface RuleResult {
  id: string;
  name: string;
  severity: Severity;
  message: string;
}

export interface ValidationContext {
  invoices: Invoice[];
  suppliers: Supplier[];
  settings: Settings;
  today: string; // YYYY-MM-DD
}

const ALLOWED_DE_VAT_RATES = [0, 7, 19];

export function isValidVatId(vatId: string): boolean {
  const v = vatId.replace(/\s/g, "").toUpperCase();
  if (v.startsWith("DE")) return /^DE\d{9}$/.test(v);
  return /^[A-Z]{2}[0-9A-Z]{2,12}$/.test(v);
}

export function computedTotals(inv: Invoice) {
  const byRate = new Map<number, number>();
  for (const l of inv.lines) {
    byRate.set(l.vatRate, (byRate.get(l.vatRate) ?? 0) + lineNet(l.quantity, l.unitPriceCents));
  }
  let net = 0;
  let vat = 0;
  for (const [rate, n] of byRate) {
    net += n;
    vat += vatOf(n, rate);
  }
  return { net, vat, gross: net + vat, byRate };
}

export function validateInvoice(inv: Invoice, ctx: ValidationContext): RuleResult[] {
  const r: RuleResult[] = [];
  const cur = inv.currency;

  // R01 Required fields
  const missing: string[] = [];
  if (!inv.number) missing.push("invoice number");
  if (!inv.supplierName) missing.push("supplier name");
  if (!inv.supplierVatId) missing.push("supplier VAT ID");
  if (!inv.issueDate) missing.push("issue date");
  if (!inv.grossCents) missing.push("gross total");
  r.push({
    id: "R01",
    name: "Required fields present",
    severity: missing.length ? "error" : "pass",
    message: missing.length ? `Missing: ${missing.join(", ")}.` : "All mandatory header fields are present.",
  });

  // R02 VAT ID format
  if (!inv.supplierVatId) {
    r.push({ id: "R02", name: "Supplier VAT ID format", severity: "skipped", message: "No VAT ID to check." });
  } else {
    const ok = isValidVatId(inv.supplierVatId);
    r.push({
      id: "R02",
      name: "Supplier VAT ID format",
      severity: ok ? "pass" : "error",
      message: ok
        ? `${inv.supplierVatId} has a valid format (format check only, not a VIES lookup).`
        : `${inv.supplierVatId} does not match the expected format (DE + 9 digits).`,
    });
  }

  // R03 Line items sum to stated net
  const calc = computedTotals(inv);
  if (inv.lines.length === 0) {
    r.push({ id: "R03", name: "Line items sum to net total", severity: "warning", message: "No line items captured." });
  } else {
    const diff = calc.net - inv.netCents;
    r.push({
      id: "R03",
      name: "Line items sum to net total",
      severity: diff === 0 ? "pass" : "error",
      message:
        diff === 0
          ? `Line items add up to ${formatMoney(calc.net, cur)}.`
          : `Line items add up to ${formatMoney(calc.net, cur)}, but the invoice states ${formatMoney(inv.netCents, cur)} (difference ${formatMoney(diff, cur)}).`,
    });
  }

  // R04 Net + VAT = gross
  const sumDiff = inv.netCents + inv.vatCents - inv.grossCents;
  r.push({
    id: "R04",
    name: "Net + VAT = gross",
    severity: sumDiff === 0 ? "pass" : "error",
    message:
      sumDiff === 0
        ? `${formatMoney(inv.netCents, cur)} + ${formatMoney(inv.vatCents, cur)} = ${formatMoney(inv.grossCents, cur)}.`
        : `${formatMoney(inv.netCents, cur)} + ${formatMoney(inv.vatCents, cur)} ≠ stated gross ${formatMoney(inv.grossCents, cur)}.`,
  });

  // R05 VAT amount consistent with rates (±1 cent per rate for rounding)
  if (inv.lines.length === 0) {
    r.push({ id: "R05", name: "VAT amount consistent with rates", severity: "skipped", message: "Needs line items." });
  } else {
    const diff = Math.abs(calc.vat - inv.vatCents);
    r.push({
      id: "R05",
      name: "VAT amount consistent with rates",
      severity: diff <= calc.byRate.size ? "pass" : "error",
      message:
        diff <= calc.byRate.size
          ? `Calculated VAT ${formatMoney(calc.vat, cur)} matches the stated amount.`
          : `Calculated VAT is ${formatMoney(calc.vat, cur)}, stated VAT is ${formatMoney(inv.vatCents, cur)}.`,
    });
  }

  // R06 VAT rates are standard German rates
  const odd = [...new Set(inv.lines.map((l) => l.vatRate))].filter((x) => !ALLOWED_DE_VAT_RATES.includes(x));
  r.push({
    id: "R06",
    name: "VAT rates recognised",
    severity: inv.lines.length === 0 ? "skipped" : odd.length ? "warning" : "pass",
    message: odd.length
      ? `Unusual VAT rate(s): ${odd.join("%, ")}% — please check (may be legitimate, e.g. foreign supplier).`
      : "All rates are 0%, 7% or 19%.",
  });

  // R07 Due date not before issue date
  if (inv.issueDate && inv.dueDate) {
    const ok = inv.dueDate >= inv.issueDate;
    r.push({
      id: "R07",
      name: "Due date after issue date",
      severity: ok ? "pass" : "error",
      message: ok ? "Payment terms are plausible." : "The due date is before the issue date.",
    });
  } else {
    r.push({ id: "R07", name: "Due date after issue date", severity: "skipped", message: "Due date not stated." });
  }

  // R08 Issue date not in the future
  if (inv.issueDate) {
    const ok = inv.issueDate <= ctx.today;
    r.push({
      id: "R08",
      name: "Issue date not in the future",
      severity: ok ? "pass" : "error",
      message: ok ? "Issue date is plausible." : "Issue date lies in the future.",
    });
  }

  // R09 Duplicate detection — only earlier invoices count, so the original is never flagged.
  const others = ctx.invoices.filter(
    (o) =>
      o.id !== inv.id && o.tenantId === inv.tenantId && o.status !== "rejected" && o.receivedAt < inv.receivedAt,
  );
  const exact = others.find(
    (o) =>
      o.number.trim().toUpperCase() === inv.number.trim().toUpperCase() &&
      o.supplierVatId.replace(/\s/g, "") === inv.supplierVatId.replace(/\s/g, ""),
  );
  const similar =
    !exact &&
    others.find(
      (o) =>
        o.supplierVatId === inv.supplierVatId && o.grossCents === inv.grossCents && o.issueDate === inv.issueDate,
    );
  r.push({
    id: "R09",
    name: "Duplicate check",
    severity: exact ? "error" : similar ? "warning" : "pass",
    message: exact
      ? `Same supplier and invoice number as ${exact.id} — possible duplicate.`
      : similar
        ? `Same supplier, amount and date as ${similar.id} — please confirm it is not a duplicate.`
        : "No duplicate found.",
  });

  // R10 Supplier known in master data
  const known = ctx.suppliers.some((s) => s.vatId === inv.supplierVatId);
  r.push({
    id: "R10",
    name: "Supplier in master data",
    severity: known ? "pass" : "warning",
    message: known ? "Supplier is registered in master data." : "Supplier VAT ID not found in master data.",
  });

  // R11 Low-confidence extracted fields
  const low = Object.entries(inv.evidence)
    .filter(([, e]) => e && e.confidence < ctx.settings.lowConfidenceThreshold)
    .map(([k]) => k);
  const corrected = new Set(inv.corrections.map((c) => c.field as string));
  const unresolved = low.filter((k) => !corrected.has(k));
  r.push({
    id: "R11",
    name: "Extraction confidence",
    severity: unresolved.length ? "warning" : "pass",
    message: unresolved.length
      ? `${unresolved.length} field(s) below ${Math.round(ctx.settings.lowConfidenceThreshold * 100)}% confidence need review.`
      : "All fields are confident or have been reviewed.",
  });

  return r;
}

export function summarize(results: RuleResult[]) {
  return {
    errors: results.filter((x) => x.severity === "error").length,
    warnings: results.filter((x) => x.severity === "warning").length,
    passed: results.filter((x) => x.severity === "pass").length,
  };
}
