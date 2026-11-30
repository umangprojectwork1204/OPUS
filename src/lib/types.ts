// Core domain types for the OPUS demo.
// Monetary values are always integer cents (never binary floating point).

export type Role = "clerk" | "approver" | "manager" | "admin" | "auditor";

export interface User {
  id: string;
  name: string;
  initials: string;
  role: Role;
  title: string;
}

export type InvoiceStatus =
  | "exception" // needs human attention before it can go to approval
  | "on_hold" // waiting for goods receipt (three-way match)
  | "awaiting_approval"
  | "returned" // sent back to AP for correction
  | "approved"
  | "rejected"
  | "exported";

export type SourceFormat = "xrechnung-ubl" | "xrechnung-cii" | "zugferd" | "pdf";

export type HeaderField =
  | "number"
  | "supplierName"
  | "supplierVatId"
  | "issueDate"
  | "dueDate"
  | "poNumber"
  | "netCents"
  | "vatCents"
  | "grossCents";

export interface Evidence {
  /** 0..1 — 1.0 means read deterministically from structured data */
  confidence: number;
  /** Where the value came from, e.g. an XML path or a PDF page/region */
  source: string;
}

export interface InvoiceLine {
  id: string;
  sku?: string;
  description: string;
  quantity: number;
  unit: string;
  unitPriceCents: number;
  vatRate: number; // percent, e.g. 19
}

export interface Correction {
  field: HeaderField;
  from: string;
  to: string;
  by: string; // user id
  at: string; // ISO timestamp
  reason: string;
}

export interface Comment {
  id: string;
  by: string;
  at: string;
  text: string;
}

export interface Invoice {
  id: string;
  tenantId: string;
  number: string;
  supplierName: string;
  supplierVatId: string;
  issueDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD ("" if unknown)
  currency: string;
  poNumber: string;
  lines: InvoiceLine[];
  /** Totals as stated on the document (validated against the lines) */
  netCents: number;
  vatCents: number;
  grossCents: number;
  format: SourceFormat;
  fileName: string;
  receivedAt: string; // ISO
  uploadedBy: string; // user id
  status: InvoiceStatus;
  evidence: Partial<Record<HeaderField, Evidence>>;
  corrections: Correction[];
  comments: Comment[];
  varianceAccepted?: { by: string; at: string; reason: string };
  decidedBy?: string;
  decidedAt?: string;
  exportedAt?: string;
  rawXml?: string;
  /** Present only in live (API) mode: server-side evaluation and allowed actions */
  live?: LiveInvoiceInfo;
}

export interface LiveInvoiceInfo {
  uuid: string;
  version: number;
  actions: Record<string, { allowed: boolean; reason: string }>;
  validation: { ruleset: string; results: { id: string; name: string; severity: string; message: string }[]; errors: number; warnings: number } | null;
  match: Record<string, unknown> | null;
  reasons: string[];
  conformance: { rule: string; level: string; message: string; source?: string }[];
  erpReference: string;
  sourceChannel: string;
  extractionMethod: string;
}

export interface Supplier {
  id: string;
  name: string;
  vatId: string;
  city: string;
  category: string;
}

export interface POLine {
  sku: string;
  description: string;
  quantity: number;
  unit: string;
  unitPriceCents: number;
  vatRate: number;
}

export interface PurchaseOrder {
  number: string;
  supplierVatId: string;
  supplierName: string;
  orderDate: string;
  buyer: string;
  status: "open" | "closed";
  lines: POLine[];
}

export interface GoodsReceipt {
  number: string;
  poNumber: string;
  date: string; // YYYY-MM-DD
  receivedBy: string;
  lines: { sku: string; quantity: number }[];
}

export interface AuditEvent {
  seq: number;
  id: string;
  at: string;
  actorId: string;
  actorName: string;
  role: Role | "system";
  action: string;
  invoiceId?: string;
  detail: string;
  prevHash: string;
  hash: string;
}

export interface Settings {
  priceTolerancePct: number;
  qtyTolerancePct: number;
  secondApprovalThresholdCents: number;
  lowConfidenceThreshold: number;
  requireGoodsReceipt: boolean;
}
