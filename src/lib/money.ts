// Deterministic money helpers. All amounts are integer cents.

/** Parse a decimal string such as "1234.5" or "-12.345" into integer cents (half-up). */
export function parseMoney(input: string | null | undefined): number | null {
  if (input == null) return null;
  const t = input.trim().replace(/\s/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  const negative = t.startsWith("-");
  const [intPart, frac = ""] = t.replace("-", "").split(".");
  let cents = Number(intPart) * 100 + Number((frac + "00").slice(0, 2));
  if (frac.length > 2 && Number(frac[2]) >= 5) cents += 1;
  return negative ? -cents : cents;
}

/** Parse a user-entered amount in German or English notation ("1.234,56" or "1234.56"). */
export function parseUserMoney(input: string): number | null {
  let t = input.trim().replace(/[€\s]/g, "");
  if (/,\d{1,2}$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  else t = t.replace(/,/g, "");
  return parseMoney(t);
}

/** Line net = quantity × unit price, rounded to the cent. Quantity may have up to 3 decimals. */
export function lineNet(quantity: number, unitPriceCents: number): number {
  const milli = Math.round(quantity * 1000);
  return Math.round((milli * unitPriceCents) / 1000);
}

/** VAT for a net amount at a percentage rate, rounded half away from zero. */
export function vatOf(netCents: number, ratePct: number): number {
  const raw = (netCents * ratePct) / 100;
  return Math.sign(raw) * Math.round(Math.abs(raw));
}

export function formatMoney(cents: number, currency = "EUR"): string {
  return new Intl.NumberFormat("de-DE", { style: "currency", currency }).format(cents / 100);
}

export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2);
}
