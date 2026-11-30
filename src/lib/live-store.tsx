"use client";
// Live mode: the same StoreValue contract as the demo, backed by the OPUS API.
// The server is authoritative for validation, matching, permissions and audit; this layer only maps data.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, clearSession, getSession, type Session } from "./api";
import type { AnalystOutput } from "./analyst";
import type { Evaluation } from "./evaluate";
import type { Answer, KnowledgeDoc } from "./knowledge";
import type { LineMatch, MatchOutcome, MatchResult } from "./matching";
import type { Action, Decision } from "./permissions";
import { StoreContext, type State, type StoreValue, type UploadResult } from "./store";
import type {
  AuditEvent, GoodsReceipt, HeaderField, Invoice, PurchaseOrder, Role, Settings, Supplier, User,
} from "./types";
import type { RuleResult, Severity } from "./validation";
import { LoginScreen } from "@/components/login-screen";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = Record<string, any>;

const FIELD_TO_API: Record<HeaderField, string> = {
  number: "invoice_number", supplierName: "supplier_name", supplierVatId: "supplier_vat_id", issueDate: "issue_date",
  dueDate: "due_date", poNumber: "po_number", netCents: "net_cents", vatCents: "vat_cents", grossCents: "gross_cents",
};
const API_TO_FIELD = Object.fromEntries(Object.entries(FIELD_TO_API).map(([k, v]) => [v, k])) as Record<string, HeaderField>;

const initials = (n: string) => n.split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase();
const err = (e: unknown): Decision => ({ ok: false, reason: e instanceof ApiError ? e.message : "Unexpected error." });

function mapInvoice(d: Any): Invoice {
  const evidence: Invoice["evidence"] = {};
  for (const [k, v] of Object.entries(d.evidence ?? {})) if (API_TO_FIELD[k]) evidence[API_TO_FIELD[k]] = v as any;
  return {
    id: d.id, tenantId: "", number: d.invoice_number ?? "", supplierName: d.supplier_name ?? "", supplierVatId: d.supplier_vat_id ?? "",
    issueDate: d.issue_date ?? "", dueDate: d.due_date ?? "", currency: d.currency, poNumber: d.po_number ?? "",
    lines: (d.lines ?? []).map((l: Any) => ({ id: `L${l.line_no}`, sku: l.sku || undefined, description: l.description, quantity: Number(l.quantity),
      unit: l.unit, unitPriceCents: l.unit_price_cents, vatRate: Number(l.vat_rate) })),
    netCents: d.net_cents, vatCents: d.vat_cents, grossCents: d.gross_cents, format: d.format,
    fileName: d.document?.filename ?? `${d.id}`, receivedAt: d.received_at, uploadedBy: d.uploaded_by ?? "", status: d.status, evidence,
    corrections: (d.corrections ?? []).map((c: Any) => ({ field: API_TO_FIELD[c.field] ?? c.field, from: c.old_value, to: c.new_value, by: c.by, at: c.at, reason: c.reason })),
    comments: (d.comments ?? []).map((c: Any, i: number) => ({ id: `${d.id}-c${i}`, by: c.by, at: c.at, text: c.text })),
    varianceAccepted: d.justification ? { by: d.justification.by, at: "", reason: d.justification.text } : undefined,
    decidedBy: d.decided_by ?? undefined, decidedAt: d.decided_at ?? undefined, exportedAt: d.exported_at ?? undefined,
    live: {
      uuid: d.uuid, version: d.version, actions: d.actions ?? {}, validation: d.validation, match: d.match, reasons: d.reasons ?? [],
      conformance: d.conformance ?? [], erpReference: d.erp_reference ?? "", sourceChannel: d.source_channel ?? "upload",
      extractionMethod: d.extraction_method ?? "",
    },
  };
}

function mapHistory(inv: Any): AuditEvent[] {
  return (inv.history ?? []).map((e: Any) => ({
    seq: e.seq, id: `ev-${e.seq}`, at: e.at, actorId: e.actor, actorName: e.actor, role: e.role, action: e.action,
    invoiceId: inv.id, detail: e.detail, prevHash: e.prev_hash ?? "", hash: e.hash,
  }));
}

interface RawPo { po: PurchaseOrder; lineSku: Record<string, string>; receipts: GoodsReceipt[] }

function mapPo(p: Any): RawPo {
  const lineSku: Record<string, string> = Object.fromEntries(p.lines.map((l: Any) => [l.id, l.sku]));
  return {
    po: { number: p.number, supplierVatId: p.supplier_vat_id, supplierName: p.supplier, orderDate: p.order_date, buyer: p.buyer,
          status: p.status, lines: p.lines.map((l: Any) => ({ sku: l.sku, description: l.description, quantity: Number(l.quantity), unit: l.unit,
          unitPriceCents: l.unit_price_cents, vatRate: Number(l.vat_rate) })) },
    lineSku,
    receipts: p.goods_receipts.map((g: Any) => ({ number: g.number, poNumber: p.number, date: g.date, receivedBy: g.received_by,
      lines: g.lines.map((x: Any) => ({ sku: lineSku[x.po_line_id] ?? x.po_line_id, quantity: Number(x.quantity) })) })),
  };
}

const EMPTY: State = {
  version: 2, invoices: [], pos: [], receipts: [], suppliers: [], audit: [], userId: "",
  settings: { priceTolerancePct: 2, qtyTolerancePct: 0, secondApprovalThresholdCents: 2_500_000, lowConfidenceThreshold: 0.85, requireGoodsReceipt: true },
};

const ACTION_KEY: Partial<Record<Action, string>> = {
  correct: "correct", submit: "submit", approve: "approve", reject: "reject", return: "return", export: "export", comment: "comment",
};
const ACTION_PERM: Record<Action, string> = {
  upload: "invoice:upload", correct: "invoice:correct", submit: "invoice:submit", approve: "invoice:decide", reject: "invoice:decide",
  return: "invoice:decide", export: "invoice:export", comment: "invoice:comment", settings: "settings:write",
};

export function LiveStoreProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [checked, setChecked] = useState(false);
  const [state, setState] = useState<State>(EMPTY);
  const [users, setUsers] = useState<User[]>([]);
  const [docs, setDocs] = useState<KnowledgeDoc[]>([]);
  const [chain, setChain] = useState<StoreValue["auditChain"]>(null);
  const [hydrated, setHydrated] = useState(false);
  const [loadError, setLoadError] = useState<string>();
  const raw = useRef<{ pos: RawPo[]; settingsVersion: number }>({ pos: [], settingsVersion: 1 });

  useEffect(() => {
    setSession(getSession());
    setChecked(true);
    const end = () => { setSession(null); setHydrated(false); setState(EMPTY); };
    window.addEventListener("opus-session-ended", end);
    return () => window.removeEventListener("opus-session-ended", end);
  }, []);

  const refresh = useCallback(async () => {
    const s = getSession();
    if (!s) return;
    try {
      const canAudit = s.permissions.includes("audit:read");
      const [inv, pos, sups, st, us, kb, audit, verify] = await Promise.all([
        api<Any>("/invoices?expand=true&limit=200"),
        api<Any[]>("/purchase-orders"),
        api<Any[]>("/suppliers"),
        api<Any>("/settings"),
        api<Any[]>("/users"),
        api<Any[]>("/knowledge"),
        canAudit ? api<Any>("/audit?limit=500") : Promise.resolve(null),
        canAudit ? api<Any>("/audit/verify") : Promise.resolve(null),
      ]);
      const rawPos = pos.map(mapPo);
      raw.current = { pos: rawPos, settingsVersion: st.version };
      const settings: Settings = {
        priceTolerancePct: Number(st.price_tolerance_pct), qtyTolerancePct: Number(st.qty_tolerance_pct),
        secondApprovalThresholdCents: st.approval_threshold_cents, lowConfidenceThreshold: st.low_confidence_pct / 100,
        requireGoodsReceipt: st.require_goods_receipt,
      };
      let events: AuditEvent[];
      if (audit) {
        events = audit.items.map((e: Any) => ({ seq: e.seq, id: `ev-${e.seq}`, at: e.at, actorId: e.actor, actorName: e.actor, role: e.role,
          action: e.action, invoiceId: e.entity_type === "invoice" ? e.entity_id : undefined, detail: e.detail, prevHash: e.prev_hash, hash: e.hash }));
      } else {
        const seen = new Map<number, AuditEvent>();
        inv.items.flatMap(mapHistory).forEach((e: AuditEvent) => seen.set(e.seq, e));
        events = [...seen.values()];
      }
      events.sort((a, b) => a.seq - b.seq);
      setState({
        version: 2, invoices: inv.items.map(mapInvoice), pos: rawPos.map((p) => p.po), receipts: rawPos.flatMap((p) => p.receipts),
        suppliers: sups.map((x): Supplier => ({ id: x.id, name: x.name, vatId: x.vat_id, city: x.city, category: x.category })),
        audit: events, settings, userId: s.user.id,
      });
      setUsers(us.map((u): User => ({ id: u.id, name: u.name, initials: initials(u.name), role: u.role as Role, title: u.title })));
      setDocs(kb.map((d): KnowledgeDoc => ({ id: d.id, title: d.title, owner: d.owner, version: d.version, allowedRoles: d.allowed_roles, content: d.content })));
      setChain(verify ? { ok: verify.ok, brokenAtSeq: verify.broken_at_seq ?? undefined, events: verify.events } : null);
      setLoadError(undefined);
    } catch (e) {
      setLoadError(e instanceof ApiError ? e.message : "Could not load data.");
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (session) refresh();
  }, [session, refresh]);

  const user: User = useMemo(
    () => session
      ? { id: session.user.id, name: session.user.name, initials: initials(session.user.name), role: session.tenant.role as Role,
          title: session.tenant.tenant_name }
      : { id: "", name: "", initials: "", role: "clerk", title: "" },
    [session],
  );

  const evaluationOf = useCallback((inv: Invoice): Evaluation => {
    const v = inv.live?.validation;
    const rules: RuleResult[] = (v?.results ?? []).map((r) => ({ ...r, severity: r.severity as Severity }));
    for (const c of inv.live?.conformance ?? []) {
      if (c.level === "fail") rules.push({ id: c.rule, name: "EN 16931 / XRechnung", severity: "warning", message: c.message });
    }
    const m = (inv.live?.match ?? {}) as Any;
    const po = state.pos.find((p) => p.number.toUpperCase() === String(m.po_number ?? "").toUpperCase());
    const rawPo = raw.current.pos.find((p) => p.po.number === po?.number);
    const lines: LineMatch[] = (m.lines ?? []).map((l: Any) => {
      const line = inv.lines.find((x) => x.id === `L${l.line_no}`) ?? inv.lines[0];
      const sku = l.po_line_id ? rawPo?.lineSku[l.po_line_id] : undefined;
      return {
        line, poLine: po?.lines.find((p) => p.sku === sku), received: l.received_qty == null ? null : Number(l.received_qty),
        previouslyInvoiced: Number(l.previously_invoiced_qty ?? 0), priceVariancePct: l.price_variance_pct ?? null,
        outcome: l.outcome, note: (l.notes ?? []).join(" "),
      };
    });
    const match: MatchResult = {
      outcome: (m.outcome ?? "no_po_reference") as MatchOutcome, matchType: m.match_type ?? "none", po, lines,
      explanation: m.explanation ?? [], netVarianceCents: m.net_variance_cents ?? 0,
    };
    return { rules, match, errors: v?.errors ?? 0, warnings: v?.warnings ?? 0, reasons: inv.live?.reasons ?? [] };
  }, [state.pos]);

  const check = useCallback((action: Action, inv?: Invoice): Decision => {
    const key = ACTION_KEY[action];
    if (inv?.live && key) {
      const a = inv.live.actions[key];
      return a ? { ok: a.allowed, reason: a.reason || undefined } : { ok: false, reason: "Not available." };
    }
    return session?.permissions.includes(ACTION_PERM[action]) ? { ok: true } : { ok: false, reason: "Not permitted for your role." };
  }, [session]);

  /** Runs a mutation, then reloads from the server (the server is the source of truth). */
  const run = useCallback(async (fn: () => Promise<unknown>): Promise<Decision> => {
    try {
      await fn();
      await refresh();
      return { ok: true };
    } catch (e) {
      await refresh();
      return err(e);
    }
  }, [refresh]);

  const find = useCallback((id: string) => state.invoices.find((i) => i.id === id), [state.invoices]);

  const value = useMemo<StoreValue>(() => ({
    mode: "live", hydrated, loadError, state, user, users, evaluationOf, check, refresh,
    setUser: () => {},
    resetDemo: () => {},
    knowledgeDocs: docs,
    auditChain: chain,
    logout: () => clearSession(),
    upload: async (files) => {
      const out: UploadResult[] = [];
      for (const f of files) {
        const form = new FormData();
        form.append("file", f, f.name);
        try {
          const d = await api<Any>("/invoices/upload", { form });
          out.push({ fileName: f.name, ok: true, invoiceId: d.id,
            message: d.status === "awaiting_approval" ? "Processed — sent to approval" : d.status === "on_hold" ? "Processed — on hold until goods arrive" : "Processed — needs review" });
        } catch (e) {
          out.push({ fileName: f.name, ok: false, invoiceId: e instanceof ApiError ? (e.details.invoice_id as string | undefined) : undefined,
            message: e instanceof ApiError ? e.message : "Upload failed." });
        }
      }
      await refresh();
      return out;
    },
    correct: (id, field, v, reason) => run(() => api(`/invoices/${id}/fields`, { method: "PATCH", json: { field: FIELD_TO_API[field], value: v, reason, version: find(id)?.live?.version } })),
    submit: (id, justification) => run(() => api(`/invoices/${id}/submit`, { json: { justification: justification ?? "" } })),
    approve: (id, comment) => run(() => api(`/invoices/${id}/decision`, { json: { decision: "approved", comment: comment ?? "", version: find(id)?.live?.version } })),
    reject: (id, reason) => run(() => api(`/invoices/${id}/decision`, { json: { decision: "rejected", comment: reason, version: find(id)?.live?.version } })),
    returnToAp: (id, reason) => run(() => api(`/invoices/${id}/decision`, { json: { decision: "returned", comment: reason, version: find(id)?.live?.version } })),
    addComment: (id, text) => run(() => api(`/invoices/${id}/comments`, { json: { text } })),
    exportApproved: async (ids) => {
      try {
        const csv = await api<string>("/invoices/export", { json: { ids }, text: true });
        await refresh();
        return { ok: true, csv: csv.replace(/^﻿/, "") };
      } catch (e) {
        return { ok: false, reason: err(e).reason };
      }
    },
    updateSettings: (p) => run(() => api("/settings", { method: "PUT", json: {
      price_tolerance_pct: p.priceTolerancePct?.toString(), qty_tolerance_pct: p.qtyTolerancePct?.toString(),
      approval_threshold_cents: p.secondApprovalThresholdCents, low_confidence_pct: p.lowConfidenceThreshold !== undefined ? Math.round(p.lowConfidenceThreshold * 100) : undefined,
      require_goods_receipt: p.requireGoodsReceipt, version: raw.current.settingsVersion,
    } })),
    postGoodsReceipt: async (poNumber, lines) => {
      const rp = raw.current.pos.find((p) => p.po.number === poNumber);
      if (!rp) return { ok: false, reason: "Purchase order not found." };
      const idBySku = Object.fromEntries(Object.entries(rp.lineSku).map(([id, sku]) => [sku, id]));
      const today = new Date().toISOString().slice(0, 10);
      try {
        const r = await api<Any>("/goods-receipts", { json: { po_number: poNumber, received_date: today,
          lines: lines.filter((l) => l.quantity > 0).map((l) => ({ po_line_id: idBySku[l.sku], quantity: String(l.quantity) })) } });
        await refresh();
        return { ok: true, number: r.number, released: r.rechecked_invoices };
      } catch (e) {
        return { ok: false, reason: err(e).reason };
      }
    },
    runAnalyst: async (inv) => {
      const r = await api<Any>(`/agents/exception-analyst/${inv.id}`, { method: "POST" });
      await refresh();
      return {
        causes: r.causes, action: r.recommended_action, toolsCalled: r.tools_called.map((t: Any) => t.tool),
        citations: (r.policy_citations ?? []).map((c: Any, i: number) => ({ n: i + 1, docId: c.chunk_id, document: c.document, section: c.section, excerpt: c.excerpt, score: 0 })),
      } satisfies AnalystOutput;
    },
    ask: async (question) => {
      const r = await api<Any>("/knowledge/ask", { json: { question } });
      return {
        answer: r.answer, method: r.method === "refusal" ? "refusal" : "extractive",
        citations: r.citations.map((c: Any) => ({ n: c.n, docId: c.chunk_id, document: c.document, section: c.section, excerpt: c.excerpt, score: c.score })),
      } satisfies Answer;
    },
  }), [hydrated, loadError, state, user, users, evaluationOf, check, refresh, docs, chain, run, find]);

  if (!checked) return null;
  if (!session) return <LoginScreen onSignedIn={(s) => setSession(s)} />;
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}
