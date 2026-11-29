// Deterministic, versioned validation rules. No AI is involved here.
// These are engineering checks, not tax or legal advice. Mirrors backend/app/domain/validation.py.
import { lineNet, vatOf, formatMoney } from "./money";
import type { Invoice, Settings, Supplier } from "./types";

export const RULESET_VERSION = "DE-AP-1.1.0";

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
  lang?: "en" | "de";
}

const ALLOWED_DE_VAT_RATES = [0, 7, 19];

export const RULE_NAMES: Record<string, [string, string]> = {
  R01: ["Required fields present", "Pflichtangaben vorhanden"],
  R02: ["Supplier VAT ID format", "Format der USt-IdNr."],
  R03: ["Line items sum to net total", "Positionen ergeben Nettosumme"],
  R04: ["Net + VAT = gross", "Netto + USt. = Brutto"],
  R05: ["VAT amount consistent with rates", "USt.-Betrag passt zu Steuersätzen"],
  R06: ["VAT rates recognised", "Steuersätze bekannt"],
  R07: ["Due date after issue date", "Fälligkeit nach Rechnungsdatum"],
  R08: ["Issue date not in the future", "Rechnungsdatum nicht in der Zukunft"],
  R09: ["Duplicate check", "Dublettenprüfung"],
  R10: ["Supplier in master data", "Lieferant im Stammdatensatz"],
  R11: ["Extraction confidence", "Erkennungssicherheit"],
  R12: ["Currency supported", "Währung unterstützt"],
};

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
  const de = ctx.lang === "de";
  const L = (en: string, d: string) => (de ? d : en);
  const r: RuleResult[] = [];
  const add = (id: string, severity: Severity, message: string) => r.push({ id, name: RULE_NAMES[id][de ? 1 : 0], severity, message });
  const m = (c: number) => formatMoney(c, inv.currency);

  const missing: string[] = [];
  if (!inv.number) missing.push(L("invoice number", "Rechnungsnummer"));
  if (!inv.supplierName) missing.push(L("supplier name", "Lieferantenname"));
  if (!inv.supplierVatId) missing.push(L("supplier VAT ID", "USt-IdNr."));
  if (!inv.issueDate) missing.push(L("issue date", "Rechnungsdatum"));
  if (!inv.grossCents) missing.push(L("gross total", "Bruttobetrag"));
  add("R01", missing.length ? "error" : "pass", missing.length ? L(`Missing: ${missing.join(", ")}.`, `Fehlt: ${missing.join(", ")}.`) : L("All mandatory header fields are present.", "Alle Pflichtangaben sind vorhanden."));

  if (!inv.supplierVatId) add("R02", "skipped", L("No VAT ID to check.", "Keine USt-IdNr. vorhanden."));
  else {
    const ok = isValidVatId(inv.supplierVatId);
    add("R02", ok ? "pass" : "error", ok
      ? L(`${inv.supplierVatId} has a valid format (format check only, not a VIES lookup).`, `${inv.supplierVatId} hat ein gültiges Format (nur Formatprüfung, keine VIES-Abfrage).`)
      : L(`${inv.supplierVatId} does not match the expected format (DE + 9 digits).`, `${inv.supplierVatId} entspricht nicht dem erwarteten Format (DE + 9 Ziffern).`));
  }

  const calc = computedTotals(inv);
  if (inv.lines.length === 0) add("R03", "warning", L("No line items captured.", "Keine Positionen erfasst."));
  else {
    const diff = calc.net - inv.netCents;
    add("R03", diff === 0 ? "pass" : "error", diff === 0
      ? L(`Line items add up to ${m(calc.net)}.`, `Die Positionen ergeben ${m(calc.net)}.`)
      : L(`Line items add up to ${m(calc.net)}, but the invoice states ${m(inv.netCents)} (difference ${m(diff)}).`, `Die Positionen ergeben ${m(calc.net)}, die Rechnung nennt ${m(inv.netCents)} (Differenz ${m(diff)}).`));
  }

  const sumDiff = inv.netCents + inv.vatCents - inv.grossCents;
  add("R04", sumDiff === 0 ? "pass" : "error", sumDiff === 0
    ? `${m(inv.netCents)} + ${m(inv.vatCents)} = ${m(inv.grossCents)}.`
    : L(`${m(inv.netCents)} + ${m(inv.vatCents)} ≠ stated gross ${m(inv.grossCents)}.`, `${m(inv.netCents)} + ${m(inv.vatCents)} ≠ angegebener Bruttobetrag ${m(inv.grossCents)}.`));

  if (inv.lines.length === 0) add("R05", "skipped", L("Needs line items.", "Benötigt Positionen."));
  else {
    const ok = Math.abs(calc.vat - inv.vatCents) <= calc.byRate.size;
    add("R05", ok ? "pass" : "error", ok
      ? L(`Calculated VAT ${m(calc.vat)} matches the stated amount.`, `Berechnete USt. ${m(calc.vat)} stimmt mit dem angegebenen Betrag überein.`)
      : L(`Calculated VAT is ${m(calc.vat)}, stated VAT is ${m(inv.vatCents)}.`, `Berechnete USt. ${m(calc.vat)}, angegeben ${m(inv.vatCents)}.`));
  }

  const odd = [...new Set(inv.lines.map((l) => l.vatRate))].filter((x) => !ALLOWED_DE_VAT_RATES.includes(x));
  add("R06", inv.lines.length === 0 ? "skipped" : odd.length ? "warning" : "pass", odd.length
    ? L(`Unusual VAT rate(s): ${odd.join("%, ")}% — please check.`, `Ungewöhnliche(r) Steuersatz/-sätze: ${odd.join(" %, ")} % — bitte prüfen.`)
    : L("All rates are 0%, 7% or 19%.", "Alle Sätze sind 0 %, 7 % oder 19 %."));

  if (inv.issueDate && inv.dueDate) {
    const ok = inv.dueDate >= inv.issueDate;
    add("R07", ok ? "pass" : "error", ok ? L("Payment terms are plausible.", "Zahlungsziel ist plausibel.") : L("The due date is before the issue date.", "Die Fälligkeit liegt vor dem Rechnungsdatum."));
  } else add("R07", "skipped", L("Due date not stated.", "Keine Fälligkeit angegeben."));

  if (inv.issueDate) {
    const ok = inv.issueDate <= ctx.today;
    add("R08", ok ? "pass" : "error", ok ? L("Issue date is plausible.", "Rechnungsdatum ist plausibel.") : L("Issue date lies in the future.", "Rechnungsdatum liegt in der Zukunft."));
  }

  // Only earlier invoices count, so the original is never flagged.
  const others = ctx.invoices.filter((o) => o.id !== inv.id && o.tenantId === inv.tenantId && o.status !== "rejected" && o.receivedAt < inv.receivedAt);
  const exact = others.find((o) => o.number.trim().toUpperCase() === inv.number.trim().toUpperCase() && o.supplierVatId.replace(/\s/g, "") === inv.supplierVatId.replace(/\s/g, ""));
  const similar = !exact && others.find((o) => o.supplierVatId === inv.supplierVatId && o.grossCents === inv.grossCents && o.issueDate === inv.issueDate);
  add("R09", exact ? "error" : similar ? "warning" : "pass", exact
    ? L(`Same supplier and invoice number as ${exact.id} — possible duplicate.`, `Gleicher Lieferant und gleiche Rechnungsnummer wie ${exact.id} — mögliche Dublette.`)
    : similar
      ? L(`Same supplier, amount and date as ${similar.id} — please confirm it is not a duplicate.`, `Gleicher Lieferant, Betrag und Datum wie ${similar.id} — bitte Dublette ausschließen.`)
      : L("No duplicate found.", "Keine Dublette gefunden."));

  const known = ctx.suppliers.some((s) => s.vatId === inv.supplierVatId);
  add("R10", known ? "pass" : "warning", known ? L("Supplier is registered in master data.", "Lieferant ist im Stammdatensatz angelegt.") : L("Supplier VAT ID not found in master data.", "USt-IdNr. nicht im Lieferantenstamm gefunden."));

  const corrected = new Set(inv.corrections.map((c) => c.field as string));
  const unresolved = Object.entries(inv.evidence).filter(([k, e]) => e && e.confidence < ctx.settings.lowConfidenceThreshold && !corrected.has(k)).map(([k]) => k);
  const pct = Math.round(ctx.settings.lowConfidenceThreshold * 100);
  add("R11", unresolved.length ? "warning" : "pass", unresolved.length
    ? L(`${unresolved.length} field(s) below ${pct}% confidence need review.`, `${unresolved.length} Feld(er) unter ${pct} % Erkennungssicherheit müssen geprüft werden.`)
    : L("All fields are confident or have been reviewed.", "Alle Felder sind sicher erkannt oder geprüft."));

  add("R12", inv.currency === "EUR" ? "pass" : "warning", inv.currency === "EUR" ? L("EUR invoice.", "Rechnung in EUR.") : L(`Currency ${inv.currency} is outside the MVP scope (EUR).`, `Währung ${inv.currency} liegt außerhalb des MVP-Umfangs (EUR).`));
  return r;
}

export function summarize(results: RuleResult[]) {
  return {
    errors: results.filter((x) => x.severity === "error").length,
    warnings: results.filter((x) => x.severity === "warning").length,
    passed: results.filter((x) => x.severity === "pass").length,
  };
}
