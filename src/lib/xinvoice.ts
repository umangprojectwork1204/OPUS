// Deterministic parser for structured e-invoices (XRechnung UBL and UN/CEFACT CII syntax).
// Values read from structured XML get confidence 1.0 and an XML-path source reference.
// NOTE: this reads the data; it does NOT perform full EN 16931 / XRechnung schematron
// validation (that requires the official KoSIT validator — planned for the backend).
import { parseMoney } from "./money";
import type { Evidence, HeaderField, InvoiceLine, SourceFormat } from "./types";

export interface ParsedInvoice {
  format: SourceFormat;
  number: string;
  supplierName: string;
  supplierVatId: string;
  issueDate: string;
  dueDate: string;
  currency: string;
  poNumber: string;
  lines: InvoiceLine[];
  netCents: number;
  vatCents: number;
  grossCents: number;
  evidence: Partial<Record<HeaderField, Evidence>>;
}

export class ParseError extends Error {}

const kids = (el: Element, name: string) => Array.from(el.children).filter((c) => c.localName === name);

/** Follow a path of direct-child local names, ignoring namespaces. */
function at(el: Element | undefined | null, path: string): Element | undefined {
  let cur: Element | undefined = el ?? undefined;
  for (const part of path.split("/")) {
    if (!cur) return undefined;
    cur = kids(cur, part)[0];
  }
  return cur;
}
const text = (el: Element | undefined | null, path: string) => at(el, path)?.textContent?.trim() ?? "";

const isoFrom102 = (s: string) => (/^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : s);

const ev = (source: string): Evidence => ({ confidence: 1, source });

function money(s: string, label: string): number {
  const v = parseMoney(s);
  if (v === null) throw new ParseError(`Could not read amount for ${label}.`);
  return v;
}

export function parseStructuredInvoice(xml: string): ParsedInvoice {
  if (xml.length > 5_000_000) throw new ParseError("XML file is too large.");
  if (/<!DOCTYPE/i.test(xml)) throw new ParseError("DOCTYPE declarations are not allowed (XXE protection).");
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new ParseError("The file is not well-formed XML.");
  const root = doc.documentElement;
  if (root.localName === "Invoice") return parseUbl(root);
  if (root.localName === "CrossIndustryInvoice") return parseCii(root);
  throw new ParseError(`Unsupported XML root <${root.localName}>. Expected UBL Invoice or CII CrossIndustryInvoice.`);
}

function parseUbl(root: Element): ParsedInvoice {
  const party = at(root, "AccountingSupplierParty/Party");
  const supplierName = text(party, "PartyLegalEntity/RegistrationName") || text(party, "PartyName/Name");
  const vat = kids(party ?? root, "PartyTaxScheme")
    .map((p) => text(p, "CompanyID"))
    .find(Boolean) ?? "";
  const lines: InvoiceLine[] = kids(root, "InvoiceLine").map((l, i) => {
    const qtyEl = at(l, "InvoicedQuantity");
    return {
      id: `L${i + 1}`,
      sku: text(l, "Item/SellersItemIdentification/ID") || undefined,
      description: text(l, "Item/Name") || text(l, "Item/Description") || `Line ${i + 1}`,
      quantity: Number(qtyEl?.textContent ?? "0"),
      unit: qtyEl?.getAttribute("unitCode") ?? "C62",
      unitPriceCents: money(text(l, "Price/PriceAmount"), `line ${i + 1} price`),
      vatRate: Number(text(l, "Item/ClassifiedTaxCategory/Percent") || "0"),
    };
  });
  const vatTotal = kids(root, "TaxTotal")
    .map((t) => parseMoney(text(t, "TaxAmount")))
    .find((v) => v !== null);
  return {
    format: "xrechnung-ubl",
    number: text(root, "ID"),
    supplierName,
    supplierVatId: vat,
    issueDate: text(root, "IssueDate"),
    dueDate: text(root, "DueDate") || text(root, "PaymentMeans/PaymentDueDate"),
    currency: text(root, "DocumentCurrencyCode") || "EUR",
    poNumber: text(root, "OrderReference/ID"),
    lines,
    netCents: money(text(root, "LegalMonetaryTotal/TaxExclusiveAmount"), "net total"),
    vatCents: vatTotal ?? 0,
    grossCents: money(text(root, "LegalMonetaryTotal/TaxInclusiveAmount"), "gross total"),
    evidence: {
      number: ev("cbc:ID (BT-1)"),
      supplierName: ev("cac:AccountingSupplierParty (BT-27)"),
      supplierVatId: ev("cac:PartyTaxScheme/cbc:CompanyID (BT-31)"),
      issueDate: ev("cbc:IssueDate (BT-2)"),
      dueDate: ev("cbc:DueDate (BT-9)"),
      poNumber: ev("cac:OrderReference/cbc:ID (BT-13)"),
      netCents: ev("cbc:TaxExclusiveAmount (BT-109)"),
      vatCents: ev("cac:TaxTotal/cbc:TaxAmount (BT-110)"),
      grossCents: ev("cbc:TaxInclusiveAmount (BT-112)"),
    },
  };
}

function parseCii(root: Element): ParsedInvoice {
  const tx = at(root, "SupplyChainTradeTransaction");
  const agreement = at(tx, "ApplicableHeaderTradeAgreement");
  const settlement = at(tx, "ApplicableHeaderTradeSettlement");
  const seller = at(agreement, "SellerTradeParty");
  const vat = kids(seller ?? root, "SpecifiedTaxRegistration")
    .map((r) => at(r, "ID"))
    .find((id) => id && (id.getAttribute("schemeID") ?? "VA") === "VA")
    ?.textContent?.trim() ?? "";
  const sums = at(settlement, "SpecifiedTradeSettlementHeaderMonetarySummation");
  const lines: InvoiceLine[] = tx
    ? kids(tx, "IncludedSupplyChainTradeLineItem").map((l, i) => {
        const qtyEl = at(l, "SpecifiedLineTradeDelivery/BilledQuantity");
        return {
          id: `L${i + 1}`,
          sku: text(l, "SpecifiedTradeProduct/SellerAssignedID") || undefined,
          description: text(l, "SpecifiedTradeProduct/Name") || `Line ${i + 1}`,
          quantity: Number(qtyEl?.textContent ?? "0"),
          unit: qtyEl?.getAttribute("unitCode") ?? "C62",
          unitPriceCents: money(
            text(l, "SpecifiedLineTradeAgreement/NetPriceProductTradePrice/ChargeAmount"),
            `line ${i + 1} price`,
          ),
          vatRate: Number(text(l, "SpecifiedLineTradeSettlement/ApplicableTradeTax/RateApplicablePercent") || "0"),
        };
      })
    : [];
  return {
    format: "xrechnung-cii",
    number: text(root, "ExchangedDocument/ID"),
    supplierName: text(seller, "Name"),
    supplierVatId: vat,
    issueDate: isoFrom102(text(root, "ExchangedDocument/IssueDateTime/DateTimeString")),
    dueDate: isoFrom102(text(settlement, "SpecifiedTradePaymentTerms/DueDateDateTime/DateTimeString")),
    currency: text(settlement, "InvoiceCurrencyCode") || "EUR",
    poNumber: text(agreement, "BuyerOrderReferencedDocument/IssuerAssignedID"),
    lines,
    netCents: money(text(sums, "TaxBasisTotalAmount"), "net total"),
    vatCents: money(text(sums, "TaxTotalAmount"), "VAT total"),
    grossCents: money(text(sums, "GrandTotalAmount"), "gross total"),
    evidence: {
      number: ev("rsm:ExchangedDocument/ram:ID (BT-1)"),
      supplierName: ev("ram:SellerTradeParty/ram:Name (BT-27)"),
      supplierVatId: ev("ram:SpecifiedTaxRegistration[VA] (BT-31)"),
      issueDate: ev("ram:IssueDateTime (BT-2)"),
      dueDate: ev("ram:DueDateDateTime (BT-9)"),
      poNumber: ev("ram:BuyerOrderReferencedDocument (BT-13)"),
      netCents: ev("ram:TaxBasisTotalAmount (BT-109)"),
      vatCents: ev("ram:TaxTotalAmount (BT-110)"),
      grossCents: ev("ram:GrandTotalAmount (BT-112)"),
    },
  };
}
