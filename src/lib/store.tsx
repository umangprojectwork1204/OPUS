"use client";
// Client-side demo store. Persists to localStorage so the demo survives reloads,
// enforces permissions on every action and writes a hash-chained audit trail.
// In the production architecture this is replaced by the backend API + PostgreSQL.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { evaluate, ingestStatus, type Evaluation } from "./evaluate";
import { isoDay, uid } from "./format";
import { centsToInput, parseUserMoney } from "./money";
import { can, type Decision } from "./permissions";
import {
  DEFAULT_SETTINGS,
  SUPPLIERS,
  TENANT,
  USERS,
  seedGoodsReceipts,
  seedInvoices,
  seedPurchaseOrders,
  type SeedAuditDraft,
} from "./seed";
import type { AuditEvent, GoodsReceipt, HeaderField, Invoice, PurchaseOrder, Settings, Supplier, User } from "./types";
import { parseStructuredInvoice, ParseError } from "./xinvoice";
import { useT } from "./i18n";
import { analyse, type AnalystOutput } from "./analyst";
import { KNOWLEDGE, answer, type Answer, type KnowledgeDoc } from "./knowledge";

const STORAGE_KEY = "opus-demo-state-v2";
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export interface State {
  version: 2;
  invoices: Invoice[];
  pos: PurchaseOrder[];
  receipts: GoodsReceipt[];
  suppliers: Supplier[];
  audit: AuditEvent[];
  settings: Settings;
  userId: string;
}

// ---------- audit hash chain (tamper-evident, demo-grade; production would use SHA-256 server-side)
function fnv1a(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}
const eventPayload = (e: Omit<AuditEvent, "hash">) =>
  [e.seq, e.at, e.actorId, e.action, e.invoiceId ?? "", e.detail, e.prevHash].join("|");

function appendAudit(audit: AuditEvent[], d: SeedAuditDraft): AuditEvent[] {
  const prev = audit[audit.length - 1];
  const user = USERS.find((u) => u.id === d.actorId);
  const base: Omit<AuditEvent, "hash"> = {
    seq: (prev?.seq ?? 0) + 1,
    id: uid("ev-"),
    at: d.at,
    actorId: d.actorId,
    actorName: user?.name ?? "OPUS system",
    role: user?.role ?? "system",
    action: d.action,
    invoiceId: d.invoiceId,
    detail: d.detail,
    prevHash: prev?.hash ?? "00000000",
  };
  return [...audit, { ...base, hash: fnv1a(eventPayload(base)) }];
}

export function verifyAuditChain(audit: AuditEvent[]): { ok: boolean; brokenAtSeq?: number } {
  let prev = "00000000";
  for (const e of audit) {
    const { hash, ...rest } = e;
    if (e.prevHash !== prev || fnv1a(eventPayload(rest)) !== hash) return { ok: false, brokenAtSeq: e.seq };
    prev = hash;
  }
  return { ok: true };
}

function createInitialState(): State {
  const now = new Date();
  const pos = seedPurchaseOrders(now);
  const receipts = seedGoodsReceipts(pos);
  const { invoices, audit: drafts } = seedInvoices(now, pos, receipts);
  let audit: AuditEvent[] = [];
  audit = appendAudit(audit, {
    at: new Date(now.getTime() - 15 * 86400_000).toISOString(),
    actorId: "system",
    action: "tenant.created",
    detail: `Demo tenant ${TENANT.name} initialised with synthetic data (ruleset DE-AP-1.0.0).`,
  });
  for (const d of drafts) audit = appendAudit(audit, d);
  return { version: 2, invoices, pos, receipts, suppliers: SUPPLIERS, audit, settings: DEFAULT_SETTINGS, userId: "u-clerk" };
}

// ---------- CSV export (semicolon + decimal comma for German spreadsheet tools)
function csvCell(v: string): string {
  let s = v;
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // CSV/formula injection guard
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const csvMoney = (c: number) => centsToInput(c).replace(".", ",");

export function invoicesToCsv(list: Invoice[]): string {
  const header = [
    "opus_id", "invoice_number", "supplier_name", "supplier_vat_id", "issue_date", "due_date",
    "currency", "net", "vat", "gross", "po_number", "approved_by", "approved_at",
  ];
  const rows = list.map((i) =>
    [
      i.id, i.number, i.supplierName, i.supplierVatId, i.issueDate, i.dueDate, i.currency,
      csvMoney(i.netCents), csvMoney(i.vatCents), csvMoney(i.grossCents), i.poNumber,
      USERS.find((u) => u.id === i.decidedBy)?.name ?? "", i.decidedAt ?? "",
    ].map((x) => csvCell(String(x))).join(";"),
  );
  return [header.join(";"), ...rows].join("\r\n");
}

// ---------- context
export interface UploadResult {
  fileName: string;
  ok: boolean;
  invoiceId?: string;
  message: string;
}

type MaybeAsync<T> = T | Promise<T>;

export interface StoreValue {
  mode: "demo" | "live";
  hydrated: boolean;
  loadError?: string;
  state: State;
  user: User;
  users: User[];
  evaluationOf: (inv: Invoice) => Evaluation;
  setUser: (id: string) => void;
  check: (action: Parameters<typeof can>[1], inv?: Invoice) => Decision;
  upload: (files: File[]) => Promise<UploadResult[]>;
  correct: (id: string, field: HeaderField, value: string, reason: string) => MaybeAsync<Decision>;
  submit: (id: string, justification?: string) => MaybeAsync<Decision>;
  approve: (id: string, comment?: string) => MaybeAsync<Decision>;
  reject: (id: string, reason: string) => MaybeAsync<Decision>;
  returnToAp: (id: string, reason: string) => MaybeAsync<Decision>;
  addComment: (id: string, text: string) => MaybeAsync<Decision>;
  exportApproved: (ids: string[]) => MaybeAsync<{ ok: boolean; csv?: string; reason?: string }>;
  updateSettings: (s: Partial<Settings>) => MaybeAsync<Decision>;
  postGoodsReceipt: (poNumber: string, lines: { sku: string; quantity: number }[]) => MaybeAsync<{ ok: boolean; reason?: string; number?: string; released?: string[] }>;
  resetDemo: () => void;
  runAnalyst: (inv: Invoice) => MaybeAsync<AnalystOutput>;
  ask: (question: string) => MaybeAsync<Answer>;
  knowledgeDocs: KnowledgeDoc[];
  /** Server-verified audit chain (live mode); null in demo mode where the page verifies locally */
  auditChain: { ok: boolean; brokenAtSeq?: number; events: number } | null;
  logout?: () => void;
  refresh: () => MaybeAsync<void>;
}

export const StoreContext = createContext<StoreValue | null>(null);

export function DemoStoreProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State>(() => createInitialState());
  const [hydrated, setHydrated] = useState(false);
  const { locale } = useT();
  const langRef = useRef(locale);
  langRef.current = locale;
  const ref = useRef(state);
  ref.current = state;

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as State;
        if (parsed.version === 2 && Array.isArray(parsed.invoices)) {
          ref.current = parsed;
          setState(parsed);
        }
      } else {
        const fresh = createInitialState();
        ref.current = fresh;
        setState(fresh);
      }
    } catch {
      /* storage unavailable — run in memory */
    }
    setHydrated(true);
  }, []);

  const commit = useCallback((next: State) => {
    ref.current = next;
    setState(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* ignore quota / private mode */
    }
  }, []);

  const user = USERS.find((u) => u.id === state.userId) ?? USERS[0];

  const evaluationOf = useCallback(
    (inv: Invoice) =>
      evaluate(inv, {
        invoices: ref.current.invoices,
        suppliers: ref.current.suppliers,
        settings: ref.current.settings,
        pos: ref.current.pos,
        receipts: ref.current.receipts,
        today: isoDay(new Date()),
        lang: locale,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, locale],
  );

  const check = useCallback<StoreValue["check"]>(
    (action, inv) => {
      const u = USERS.find((x) => x.id === ref.current.userId) ?? USERS[0];
      return can(u, action, inv, { settings: ref.current.settings, evaluation: inv ? evaluationOf(inv) : undefined, lang: langRef.current });
    },
    [evaluationOf],
  );

  /** Run a permission-checked mutation on one invoice and append an audit event. */
  const mutate = useCallback(
    (
      id: string,
      action: Parameters<typeof can>[1],
      fn: (inv: Invoice, u: User, now: string) => { inv: Invoice; auditAction: string; detail: string } | string,
    ): Decision => {
      const s = ref.current;
      const inv = s.invoices.find((i) => i.id === id);
      if (!inv) return { ok: false, reason: "Invoice not found." };
      const u = USERS.find((x) => x.id === s.userId) ?? USERS[0];
      const d = check(action, inv);
      if (!d.ok) return d;
      const now = new Date().toISOString();
      const res = fn(structuredClone(inv), u, now);
      if (typeof res === "string") return { ok: false, reason: res };
      const audit = appendAudit(s.audit, { at: now, actorId: u.id, action: res.auditAction, invoiceId: id, detail: res.detail });
      commit({ ...s, invoices: s.invoices.map((i) => (i.id === id ? res.inv : i)), audit });
      return { ok: true };
    },
    [check, commit],
  );

  const upload = useCallback<StoreValue["upload"]>(
    async (files) => {
      const results: UploadResult[] = [];
      for (const file of files) {
        const s = ref.current;
        const u = USERS.find((x) => x.id === s.userId) ?? USERS[0];
        const d = check("upload");
        if (!d.ok) {
          results.push({ fileName: file.name, ok: false, message: d.reason! });
          continue;
        }
        const now = new Date().toISOString();
        const reject = (message: string) => {
          commit({ ...ref.current, audit: appendAudit(ref.current.audit, { at: now, actorId: u.id, action: "upload.rejected", detail: `${file.name}: ${message}` }) });
          results.push({ fileName: file.name, ok: false, message });
        };
        if (file.size > MAX_UPLOAD_BYTES) { reject("File exceeds the 10 MB limit."); continue; }
        if (file.size === 0) { reject("File is empty."); continue; }
        const ext = file.name.toLowerCase().split(".").pop();
        const id = `INV-${1001 + s.invoices.length}`;
        const safeName = file.name.replace(/[^\w.\-() ]/g, "_").slice(0, 120);
        let inv: Invoice;
        try {
          if (ext === "xml") {
            const xml = await file.text();
            const p = parseStructuredInvoice(xml);
            inv = {
              id, tenantId: TENANT.id, number: p.number, supplierName: p.supplierName, supplierVatId: p.supplierVatId,
              issueDate: p.issueDate, dueDate: p.dueDate, currency: p.currency, poNumber: p.poNumber, lines: p.lines,
              netCents: p.netCents, vatCents: p.vatCents, grossCents: p.grossCents, format: p.format, fileName: safeName,
              receivedAt: now, uploadedBy: u.id, status: "exception", evidence: p.evidence, corrections: [], comments: [],
              rawXml: xml.length < 200_000 ? xml : undefined,
            };
          } else if (ext === "pdf") {
            const head = new TextDecoder().decode(await file.slice(0, 5).arrayBuffer());
            if (head !== "%PDF-") { reject("File content is not a PDF (signature check failed)."); continue; }
            inv = {
              id, tenantId: TENANT.id, number: "", supplierName: "", supplierVatId: "", issueDate: "", dueDate: "",
              currency: "EUR", poNumber: "", lines: [], netCents: 0, vatCents: 0, grossCents: 0, format: "pdf",
              fileName: safeName, receivedAt: now, uploadedBy: u.id, status: "exception", evidence: {}, corrections: [], comments: [],
            };
          } else {
            reject("Unsupported file type. Upload XRechnung XML (UBL or CII) or PDF.");
            continue;
          }
        } catch (e) {
          reject(e instanceof ParseError ? e.message : "The file could not be read.");
          continue;
        }
        const cur = ref.current;
        const ev = evaluate(inv, { invoices: [...cur.invoices, inv], suppliers: cur.suppliers, settings: cur.settings, pos: cur.pos, receipts: cur.receipts, today: isoDay(new Date()) });
        inv.status = ingestStatus(ev);
        let audit = appendAudit(cur.audit, { at: now, actorId: u.id, action: "invoice.uploaded", invoiceId: id, detail: `${safeName} uploaded (${inv.format === "pdf" ? "PDF" : "structured XML"}).` });
        audit = appendAudit(audit, {
          at: now, actorId: "system", action: "invoice.processed", invoiceId: id,
          detail: inv.format === "pdf" ? "PDF stored. Automatic extraction is not enabled in the free demo — manual data entry required." : `Structured XML parsed (${inv.lines.length} lines); validation ${"DE-AP-1.0.0"} and PO matching completed.`,
        });
        audit = appendAudit(audit, {
          at: now, actorId: "system", action: inv.status === "awaiting_approval" ? "invoice.routed" : `invoice.${inv.status}`, invoiceId: id,
          detail: inv.status === "awaiting_approval" ? "All checks passed — routed to approval." : `${inv.status === "on_hold" ? "Held" : "Routed to exception queue"}: ${ev.reasons.join(", ") || "review required"}.`,
        });
        commit({ ...cur, invoices: [...cur.invoices, inv], audit });
        results.push({ fileName: file.name, ok: true, invoiceId: id, message: inv.status === "awaiting_approval" ? "Processed — sent to approval" : inv.status === "on_hold" ? "Processed — on hold until goods arrive" : "Processed — needs review" });
      }
      return results;
    },
    [check, commit],
  );

  const correct = useCallback<StoreValue["correct"]>(
    (id, field, value, reason) =>
      mutate(id, "correct", (inv, u, now) => {
        if (!reason.trim()) return "A reason is required for every correction.";
        const money = field === "netCents" || field === "vatCents" || field === "grossCents";
        const before = money ? centsToInput(inv[field] as number) : String(inv[field]);
        if (money) {
          const c = parseUserMoney(value);
          if (c === null) return "Enter a valid amount, e.g. 1234,56.";
          inv[field] = c;
        } else if (field === "issueDate" || field === "dueDate") {
          if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "Use the date format YYYY-MM-DD.";
          inv[field] = value;
        } else {
          inv[field] = value.trim().slice(0, 200);
        }
        const after = money ? centsToInput(inv[field] as number) : String(inv[field]);
        inv.corrections.push({ field, from: before, to: after, by: u.id, at: now, reason: reason.trim() });
        return {
          inv,
          auditAction: before === after ? "field.verified" : "field.corrected",
          detail: before === after ? `${field} verified against source: "${after}". Reason: ${reason}` : `${field}: "${before || "∅"}" → "${after}". Reason: ${reason}`,
        };
      }),
    [mutate],
  );

  const submit = useCallback<StoreValue["submit"]>(
    (id, justification) =>
      mutate(id, "submit", (inv, u, now) => {
        const ev = evaluationOf(inv);
        const needsJustification = (ev.match.outcome !== "matched" && ev.match.outcome !== "within_tolerance") || ev.warnings > 0;
        if (needsJustification && !justification?.trim()) return "Add a justification for the open warnings or PO deviation.";
        if (justification?.trim()) inv.varianceAccepted = { by: u.id, at: now, reason: justification.trim() };
        inv.status = "awaiting_approval";
        return { inv, auditAction: "invoice.submitted", detail: justification ? `Sent to approval with justification: ${justification}` : "Sent to approval." };
      }),
    [mutate, evaluationOf],
  );

  const approve = useCallback<StoreValue["approve"]>(
    (id, comment) =>
      mutate(id, "approve", (inv, u, now) => {
        inv.status = "approved";
        inv.decidedBy = u.id;
        inv.decidedAt = now;
        if (comment?.trim()) inv.comments.push({ id: uid("c-"), by: u.id, at: now, text: comment.trim() });
        return { inv, auditAction: "invoice.approved", detail: comment ? `Approved. Comment: ${comment}` : "Approved for payment preparation." };
      }),
    [mutate],
  );

  const reject = useCallback<StoreValue["reject"]>(
    (id, reason) =>
      mutate(id, "reject", (inv, u, now) => {
        if (!reason.trim()) return "A reason is required to reject an invoice.";
        inv.status = "rejected";
        inv.decidedBy = u.id;
        inv.decidedAt = now;
        inv.comments.push({ id: uid("c-"), by: u.id, at: now, text: reason.trim() });
        return { inv, auditAction: "invoice.rejected", detail: `Rejected: ${reason}` };
      }),
    [mutate],
  );

  const returnToAp = useCallback<StoreValue["returnToAp"]>(
    (id, reason) =>
      mutate(id, "return", (inv, u, now) => {
        if (!reason.trim()) return "Tell AP what needs to be corrected.";
        inv.status = "returned";
        inv.comments.push({ id: uid("c-"), by: u.id, at: now, text: reason.trim() });
        return { inv, auditAction: "invoice.returned", detail: `Returned to AP: ${reason}` };
      }),
    [mutate],
  );

  const addComment = useCallback<StoreValue["addComment"]>(
    (id, text) =>
      mutate(id, "comment", (inv, u, now) => {
        if (!text.trim()) return "Comment is empty.";
        inv.comments.push({ id: uid("c-"), by: u.id, at: now, text: text.trim().slice(0, 2000) });
        return { inv, auditAction: "comment.added", detail: text.trim().slice(0, 140) };
      }),
    [mutate],
  );

  const exportApproved = useCallback<StoreValue["exportApproved"]>(
    (ids) => {
      const s = ref.current;
      const d = check("export");
      if (!d.ok) return { ok: false, reason: d.reason };
      const list = s.invoices.filter((i) => ids.includes(i.id) && i.status === "approved");
      if (!list.length) return { ok: false, reason: "Select at least one approved invoice." };
      const now = new Date().toISOString();
      const csv = invoicesToCsv(list);
      let audit = s.audit;
      for (const i of list) audit = appendAudit(audit, { at: now, actorId: s.userId, action: "invoice.exported", invoiceId: i.id, detail: "Included in CSV export batch for ERP import." });
      commit({ ...s, audit, invoices: s.invoices.map((i) => (list.some((l) => l.id === i.id) ? { ...i, status: "exported", exportedAt: now } : i)) });
      return { ok: true, csv };
    },
    [check, commit],
  );

  const updateSettings = useCallback<StoreValue["updateSettings"]>(
    (patch) => {
      const s = ref.current;
      const d = check("settings");
      if (!d.ok) return d;
      const next = { ...s.settings, ...patch };
      const changes = (Object.keys(patch) as (keyof Settings)[])
        .filter((k) => patch[k] !== s.settings[k])
        .map((k) => `${k}: ${s.settings[k]} → ${patch[k]}`);
      if (!changes.length) return { ok: true };
      const audit = appendAudit(s.audit, { at: new Date().toISOString(), actorId: s.userId, action: "settings.changed", detail: changes.join("; ") });
      commit({ ...s, settings: next, audit });
      return { ok: true };
    },
    [check, commit],
  );

  const setUser = useCallback(
    (id: string) => {
      const s = ref.current;
      if (s.userId === id) return;
      const u = USERS.find((x) => x.id === id);
      if (!u) return;
      const audit = appendAudit(s.audit, { at: new Date().toISOString(), actorId: id, action: "session.switched", detail: `Demo session switched to ${u.name}.` });
      commit({ ...s, userId: id, audit });
    },
    [commit],
  );

  const postGoodsReceipt = useCallback<StoreValue["postGoodsReceipt"]>(
    (poNumber, lines) => {
      const s = ref.current;
      const u = USERS.find((x) => x.id === s.userId) ?? USERS[0];
      if (!check("upload").ok) return { ok: false, reason: "Only AP clerks can post goods receipts in this demo." };
      const po = s.pos.find((p) => p.number === poNumber);
      if (!po) return { ok: false, reason: "Purchase order not found." };
      const clean = lines.filter((l) => l.quantity > 0);
      if (!clean.length) return { ok: false, reason: "Enter at least one received quantity." };
      for (const l of clean) {
        const pl = po.lines.find((x) => x.sku === l.sku);
        const already = s.receipts.filter((r) => r.poNumber === poNumber).flatMap((r) => r.lines).filter((x) => x.sku === l.sku).reduce((a, x) => a + x.quantity, 0);
        if (!pl || already + l.quantity > pl.quantity * 1.1) return { ok: false, reason: `Receipt for ${l.sku} would exceed the ordered quantity by more than 10%.` };
      }
      const now = new Date();
      const gr: GoodsReceipt = { number: `WE-2026-${String(s.receipts.length + 1).padStart(4, "0")}`, poNumber, date: isoDay(now), receivedBy: u.name, lines: clean };
      const receipts = [...s.receipts, gr];
      let audit = appendAudit(s.audit, { at: now.toISOString(), actorId: u.id, action: "goods_receipt.posted", detail: `${gr.number} for ${poNumber}: ${clean.length} line(s).` });
      const released: string[] = [];
      const invoices = s.invoices.map((inv) => {
        if (inv.status !== "on_hold" || inv.poNumber !== poNumber) return inv;
        const ev = evaluate(inv, { invoices: s.invoices, suppliers: s.suppliers, settings: s.settings, pos: s.pos, receipts, today: isoDay(now) });
        const status = ingestStatus(ev);
        released.push(inv.id);
        audit = appendAudit(audit, { at: now.toISOString(), actorId: "system", action: status === "awaiting_approval" ? "invoice.routed" : `invoice.${status}`, invoiceId: inv.id, detail: `Re-checked after ${gr.number}: ${status === "awaiting_approval" ? "all checks passed — routed to approval" : ev.reasons.join(", ")}.` });
        return { ...inv, status };
      });
      commit({ ...s, receipts, invoices, audit });
      return { ok: true, number: gr.number, released };
    },
    [check, commit],
  );

  const resetDemo = useCallback(() => {
    const keepUser = ref.current.userId;
    commit({ ...createInitialState(), userId: keepUser });
  }, [commit]);

  const value = useMemo<StoreValue>(
    () => ({
      mode: "demo", hydrated, state, user, users: USERS, evaluationOf, setUser, check, upload, correct, submit, approve, reject,
      returnToAp, addComment, exportApproved, updateSettings, postGoodsReceipt, resetDemo,
      runAnalyst: (inv: Invoice) => analyse(inv, evaluationOf(inv), user.role),
      ask: (q: string) => answer(user.role, q),
      knowledgeDocs: KNOWLEDGE,
      auditChain: null,
      refresh: () => {},
    }),
    [hydrated, state, user, evaluationOf, setUser, check, upload, correct, submit, approve, reject, returnToAp, addComment, exportApproved, updateSettings, postGoodsReceipt, resetDemo],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useStore must be used inside StoreProvider");
  return ctx;
}

export function userName(id?: string) {
  if (!id) return "—";
  if (id === "system") return "OPUS system";
  return USERS.find((u) => u.id === id)?.name ?? id;
}
