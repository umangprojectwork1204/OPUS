"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  CircleSlash,
  Code2,
  FileQuestion,
  FileText,
  Info,
  MessageSquare,
  Pencil,
  RotateCcw,
  Send,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Button, Card, ConfidencePill, EmptyState, Modal, Pill, StatusBadge, cn, inputCls } from "@/components/ui";
import { MatchBadge } from "@/components/match-badge";
import { useToast } from "@/components/toast";
import { useStore, userName } from "@/lib/store";
import { centsToInput, formatMoney, lineNet } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/format";
import { RULESET_VERSION, computedTotals, type Severity } from "@/lib/validation";
import { ROLE_LABEL, roleCan } from "@/lib/permissions";
import type { HeaderField, Invoice } from "@/lib/types";

export default function InvoicePage() {
  return (
    <Suspense>
      <InvoiceInner />
    </Suspense>
  );
}

const FIELDS: { key: HeaderField; label: string; money?: boolean; date?: boolean }[] = [
  { key: "number", label: "Invoice number" },
  { key: "supplierName", label: "Supplier" },
  { key: "supplierVatId", label: "Supplier VAT ID" },
  { key: "issueDate", label: "Issue date", date: true },
  { key: "dueDate", label: "Due date", date: true },
  { key: "poNumber", label: "PO reference" },
  { key: "netCents", label: "Net total", money: true },
  { key: "vatCents", label: "VAT total", money: true },
  { key: "grossCents", label: "Gross total", money: true },
];

type Tab = "data" | "checks" | "match" | "history";

function InvoiceInner() {
  const id = useSearchParams().get("id") ?? "";
  const store = useStore();
  const inv = store.state.invoices.find((i) => i.id === id);
  const [tab, setTab] = useState<Tab>("data");

  if (!inv) {
    return (
      <Card>
        <EmptyState icon={<FileQuestion className="size-5" />} title="Invoice not found" text={`There is no invoice with ID “${id}” in this organisation.`} action={<Link href="/app/invoices/" className="text-sm font-medium text-brand-600">Back to invoices</Link>} />
      </Card>
    );
  }

  const ev = store.evaluationOf(inv);
  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: "data", label: "Extracted data" },
    { key: "checks", label: "Checks", count: ev.errors + ev.warnings || undefined },
    { key: "match", label: "PO match" },
    { key: "history", label: "History" },
  ];

  return (
    <div className="animate-in">
      <Link href="/app/invoices/" className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white">
        <ArrowLeft className="size-4" /> Invoices
      </Link>

      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">{inv.id}</h1>
            <StatusBadge status={inv.status} />
            <MatchBadge outcome={ev.match.outcome} />
          </div>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {inv.supplierName || "Unknown supplier"} · {inv.number || "no invoice number"} · received {formatDateTime(inv.receivedAt)}
          </p>
        </div>
        <div className="text-left lg:text-right">
          <p className="text-xs uppercase tracking-wide text-slate-500">Gross amount</p>
          <p className="tabular text-3xl font-semibold tracking-tight">{formatMoney(inv.grossCents, inv.currency)}</p>
        </div>
      </div>

      <ActionBar inv={inv} />

      {(inv.status === "exception" || inv.status === "returned") && ev.reasons.length > 0 && (
        <div className="mb-6 flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-500/10 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-medium">Why this invoice needs attention</p>
            <p className="mt-0.5">{ev.reasons.join(" · ")}</p>
          </div>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <DocumentPreview inv={inv} />
        <Card className="min-w-0">
          <div className="flex gap-1 overflow-x-auto border-b border-slate-100 px-3 pt-3 dark:border-slate-800" role="tablist">
            {tabs.map((t) => (
              <button
                key={t.key}
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={cn("-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 pb-2.5 pt-1 text-sm font-medium", tab === t.key ? "border-brand-600 text-brand-700 dark:border-brand-400 dark:text-brand-300" : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200")}
              >
                {t.label}
                {t.count ? <span className="tabular rounded-full bg-amber-100 px-1.5 text-[11px] text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">{t.count}</span> : null}
              </button>
            ))}
          </div>
          <div className="p-5">
            {tab === "data" && <DataTab inv={inv} />}
            {tab === "checks" && <ChecksTab inv={inv} />}
            {tab === "match" && <MatchTab inv={inv} />}
            {tab === "history" && <HistoryTab inv={inv} />}
          </div>
        </Card>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- actions
function ActionBar({ inv }: { inv: Invoice }) {
  const { user, check, submit, approve, reject, returnToAp, evaluationOf } = useStore();
  const toast = useToast();
  const [modal, setModal] = useState<null | "submit" | "approve" | "reject" | "return">(null);
  const [text, setText] = useState("");
  const ev = evaluationOf(inv);

  const options = [
    { key: "submit" as const, label: "Send to approval", icon: Send, variant: "primary" as const, d: check("submit", inv) },
    { key: "approve" as const, label: "Approve", icon: Check, variant: "success" as const, d: check("approve", inv) },
    { key: "return" as const, label: "Return to AP", icon: RotateCcw, variant: "secondary" as const, d: check("return", inv) },
    { key: "reject" as const, label: "Reject", icon: XCircle, variant: "secondary" as const, d: check("reject", inv) },
  ];
  const roleAllowed = options.filter((o) => roleCan(user.role, o.key));
  const blocked = roleAllowed.filter((o) => !o.d.ok);
  const needsJustification = (ev.match.outcome !== "matched" && ev.match.outcome !== "within_tolerance") || ev.warnings > 0;

  const run = () => {
    const fn = { submit: () => submit(inv.id, text), approve: () => approve(inv.id, text), reject: () => reject(inv.id, text), return: () => returnToAp(inv.id, text) }[modal!];
    const res = fn();
    if (!res.ok) return toast(res.reason ?? "Action failed", "error");
    toast({ submit: "Sent to approval.", approve: "Invoice approved.", reject: "Invoice rejected.", return: "Returned to AP." }[modal!]);
    setModal(null);
    setText("");
  };

  if (["approved", "exported", "rejected"].includes(inv.status)) {
    return (
      <div className="mb-6 flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm dark:border-slate-800 dark:bg-slate-900">
        <ShieldCheck className="size-4 text-slate-400" />
        <span>
          {inv.status === "rejected" ? "Rejected" : "Approved"} by <strong>{userName(inv.decidedBy)}</strong> on {inv.decidedAt ? formatDateTime(inv.decidedAt) : "—"}
          {inv.exportedAt && <> · exported {formatDateTime(inv.exportedAt)}</>}. This record is locked.
        </span>
      </div>
    );
  }

  const titles = { submit: "Send to approval", approve: "Approve invoice", reject: "Reject invoice", return: "Return to Accounts Payable" };

  return (
    <div className="mb-6 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-xs text-slate-500">Acting as <strong className="text-slate-700 dark:text-slate-300">{user.name}</strong> ({ROLE_LABEL[user.role]})</span>
        <div className="ml-auto flex flex-wrap gap-2">
          {roleAllowed.length === 0 && <span className="text-sm text-slate-500">No actions available for your role — switch role at the top right.</span>}
          {roleAllowed.map((o) => (
            <Button key={o.key} variant={o.variant} size="sm" disabled={!o.d.ok} title={o.d.reason} onClick={() => setModal(o.key)}>
              <o.icon className="size-3.5" /> {o.label}
            </Button>
          ))}
        </div>
      </div>
      {blocked.length > 0 && (
        <p className="mt-2 flex items-start gap-1.5 border-t border-slate-100 pt-2 text-xs text-slate-500 dark:border-slate-800">
          <Info className="mt-0.5 size-3.5 shrink-0" /> {[...new Set(blocked.map((b) => b.d.reason))].join(" ")}
        </p>
      )}
      <Modal
        open={modal !== null}
        onClose={() => setModal(null)}
        title={modal ? titles[modal] : ""}
        footer={<><Button variant="secondary" onClick={() => setModal(null)}>Cancel</Button><Button variant={modal === "reject" ? "danger" : modal === "approve" ? "success" : "primary"} onClick={run}>Confirm</Button></>}
      >
        <div className="space-y-3 text-sm">
          <p className="text-slate-600 dark:text-slate-400">
            {modal === "submit" && (needsJustification ? "This invoice has open warnings or a PO deviation. Explain why it should still go to approval — the approver will see this." : "All checks passed. The invoice will be routed to an approver.")}
            {modal === "approve" && <>You are approving <strong className="tabular text-slate-900 dark:text-white">{formatMoney(inv.grossCents)}</strong> to <strong className="text-slate-900 dark:text-white">{inv.supplierName}</strong>. Approval prepares the invoice for export; it does not trigger a payment.</>}
            {modal === "reject" && "Rejection is final for this record. Give a reason the supplier and AP team can act on."}
            {modal === "return" && "Tell the AP team what needs to be corrected."}
          </p>
          {inv.varianceAccepted && modal === "approve" && (
            <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
              <strong>Justification from {userName(inv.varianceAccepted.by)}:</strong> {inv.varianceAccepted.reason}
            </p>
          )}
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              {modal === "approve" ? "Comment (optional)" : modal === "submit" && !needsJustification ? "Note (optional)" : "Reason (required)"}
            </span>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} className={inputCls} maxLength={1000} />
          </label>
        </div>
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------- document preview
function DocumentPreview({ inv }: { inv: Invoice }) {
  const [showXml, setShowXml] = useState(false);
  const empty = inv.format === "pdf" && !inv.number && inv.lines.length === 0;
  return (
    <Card className="min-w-0 self-start">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3 dark:border-slate-800">
        <p className="flex min-w-0 items-center gap-2 text-sm font-medium">
          {inv.format === "pdf" ? <FileText className="size-4 shrink-0 text-slate-400" /> : <Code2 className="size-4 shrink-0 text-slate-400" />}
          <span className="truncate">{inv.fileName}</span>
        </p>
        <Pill tone={inv.format === "pdf" ? "slate" : "blue"}>{inv.format === "pdf" ? "PDF" : inv.format === "xrechnung-ubl" ? "XRechnung · UBL" : "XRechnung · CII"}</Pill>
      </div>
      {inv.rawXml && (
        <div className="flex gap-1 px-5 pt-3">
          <Button size="sm" variant={showXml ? "ghost" : "secondary"} onClick={() => setShowXml(false)}>Rendered</Button>
          <Button size="sm" variant={showXml ? "secondary" : "ghost"} onClick={() => setShowXml(true)}>Source XML</Button>
        </div>
      )}
      <div className="p-5">
        {showXml && inv.rawXml ? (
          <pre className="max-h-[640px] overflow-auto rounded-lg bg-slate-950 p-4 text-[11px] leading-relaxed text-slate-300">{inv.rawXml}</pre>
        ) : empty ? (
          <div className="grid aspect-[1/1.3] place-items-center rounded-lg border-2 border-dashed border-slate-200 p-6 text-center text-sm text-slate-500 dark:border-slate-700">
            <div>
              <FileText className="mx-auto mb-2 size-8 text-slate-300" />
              The PDF has been stored. Automatic AI extraction is planned for the backend phase, so enter the fields manually in <strong>Extracted data</strong> for now.
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-slate-200 bg-white p-6 font-serif text-[12px] leading-relaxed text-slate-800 shadow-inner dark:border-slate-700 dark:bg-slate-50">
            <div className="flex justify-between gap-4">
              <div>
                <p className="text-base font-bold">{inv.supplierName}</p>
                <p className="text-slate-500">USt-IdNr. {inv.supplierVatId}</p>
              </div>
              <div className="text-right">
                <p className="text-lg font-bold tracking-wide">RECHNUNG</p>
                <p>Nr. {inv.number}</p>
                <p>Datum {formatDate(inv.issueDate)}</p>
              </div>
            </div>
            <div className="mt-5">
              <p className="text-slate-500">An</p>
              <p>Musterwerk GmbH · Industriestraße 12 · 70565 Stuttgart</p>
              {inv.poNumber && <p className="mt-1">Ihre Bestellung: {inv.poNumber}</p>}
            </div>
            <table className="mt-5 w-full">
              <thead>
                <tr className="border-b border-slate-300 text-left">
                  <th className="py-1 pr-2">Pos.</th><th className="py-1 pr-2">Bezeichnung</th><th className="py-1 pr-2 text-right">Menge</th><th className="py-1 pr-2 text-right">Preis</th><th className="py-1 text-right">Betrag</th>
                </tr>
              </thead>
              <tbody>
                {inv.lines.map((l, i) => (
                  <tr key={l.id} className="border-b border-slate-100 align-top">
                    <td className="py-1 pr-2">{i + 1}</td>
                    <td className="py-1 pr-2">{l.description}</td>
                    <td className="tabular py-1 pr-2 text-right">{l.quantity}</td>
                    <td className="tabular py-1 pr-2 text-right">{formatMoney(l.unitPriceCents)}</td>
                    <td className="tabular py-1 text-right">{formatMoney(lineNet(l.quantity, l.unitPriceCents))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="tabular ml-auto mt-3 w-56 space-y-0.5">
              <p className="flex justify-between"><span>Netto</span><span>{formatMoney(inv.netCents)}</span></p>
              <p className="flex justify-between"><span>USt.</span><span>{formatMoney(inv.vatCents)}</span></p>
              <p className="flex justify-between border-t border-slate-300 pt-1 font-bold"><span>Gesamt</span><span>{formatMoney(inv.grossCents)}</span></p>
            </div>
            <p className="mt-6 text-[10px] text-slate-500">Zahlbar bis {formatDate(inv.dueDate)}. Synthetic demo document.</p>
          </div>
        )}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- tabs
function DataTab({ inv }: { inv: Invoice }) {
  const { check, correct, state } = useStore();
  const toast = useToast();
  const canEdit = check("correct", inv);
  const [editing, setEditing] = useState<{ key: HeaderField; label: string; value: string; verify: boolean } | null>(null);
  const [reason, setReason] = useState("");
  const corrected = new Map(inv.corrections.map((c) => [c.field, c]));
  const calc = computedTotals(inv);
  const lowThreshold = state.settings.lowConfidenceThreshold;

  const save = () => {
    if (!editing) return;
    const res = correct(inv.id, editing.key, editing.value, reason || (editing.verify ? "Verified against source document" : ""));
    if (!res.ok) return toast(res.reason ?? "Could not save", "error");
    toast(editing.verify ? "Field marked as verified." : "Correction saved.");
    setEditing(null);
    setReason("");
  };

  return (
    <div>
      <dl className="divide-y divide-slate-100 dark:divide-slate-800">
        {FIELDS.map((f) => {
          const raw = inv[f.key] as string | number;
          const display = f.money ? formatMoney(raw as number, inv.currency) : f.date ? formatDate(raw as string) : (raw as string) || "—";
          const evd = inv.evidence[f.key];
          const corr = corrected.get(f.key);
          const low = evd && evd.confidence < lowThreshold && !corr;
          return (
            <div key={f.key} className={cn("grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 py-3 sm:grid-cols-[150px_1fr_auto]", low && "-mx-2 rounded-lg bg-amber-50 px-2 dark:bg-amber-500/10")}>
              <dt className="text-sm text-slate-500 dark:text-slate-400">{f.label}</dt>
              <dd className="order-3 col-span-2 min-w-0 sm:order-none sm:col-span-1">
                <p className={cn("break-words text-sm font-medium", f.money && "tabular")}>{display}</p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {corr ? <>{corr.from === corr.to ? "Verified" : `Corrected from “${corr.from || "∅"}”`} by {userName(corr.by)} — {corr.reason}</> : evd ? evd.source : "Not captured"}
                </p>
              </dd>
              <div className="flex items-start gap-1.5 justify-self-end">
                {corr ? <Pill tone="green"><CheckCircle2 className="size-3" /> reviewed</Pill> : <ConfidencePill value={evd?.confidence} />}
                {canEdit.ok && (
                  <>
                    {low && (
                      <button onClick={() => setEditing({ key: f.key, label: f.label, value: f.money ? centsToInput(raw as number) : String(raw), verify: true })} className="rounded-md p-1 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-500/10" aria-label={`Verify ${f.label}`} title="Confirm value is correct">
                        <Check className="size-3.5" />
                      </button>
                    )}
                    <button onClick={() => setEditing({ key: f.key, label: f.label, value: f.money ? centsToInput(raw as number) : String(raw), verify: false })} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800" aria-label={`Edit ${f.label}`}>
                      <Pencil className="size-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </dl>

      <h3 className="mb-2 mt-6 text-sm font-semibold">Line items</h3>
      {inv.lines.length === 0 ? (
        <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500 dark:bg-slate-800/50">No line items captured.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500 dark:bg-slate-800/50">
              <tr><th className="px-3 py-2">Item</th><th className="px-3 py-2 text-right">Qty</th><th className="px-3 py-2 text-right">Unit price</th><th className="px-3 py-2 text-right">VAT</th><th className="px-3 py-2 text-right">Net</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {inv.lines.map((l) => (
                <tr key={l.id}>
                  <td className="px-3 py-2"><p>{l.description}</p>{l.sku && <p className="text-xs text-slate-500">{l.sku}</p>}</td>
                  <td className="tabular px-3 py-2 text-right">{l.quantity}</td>
                  <td className="tabular px-3 py-2 text-right">{formatMoney(l.unitPriceCents)}</td>
                  <td className="tabular px-3 py-2 text-right">{l.vatRate}%</td>
                  <td className="tabular px-3 py-2 text-right">{formatMoney(lineNet(l.quantity, l.unitPriceCents))}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="text-xs">
              <tr className="border-t border-slate-200 dark:border-slate-700"><td colSpan={4} className="px-3 py-2 text-right text-slate-500">Calculated net / VAT / gross</td><td className="tabular whitespace-nowrap px-3 py-2 text-right">{formatMoney(calc.net)} / {formatMoney(calc.vat)} / {formatMoney(calc.gross)}</td></tr>
            </tfoot>
          </table>
        </div>
      )}

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.verify ? `Verify ${editing.label}` : `Correct ${editing?.label ?? ""}`}
        footer={<><Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button><Button onClick={save}>{editing?.verify ? "Confirm value" : "Save correction"}</Button></>}
      >
        {editing && (
          <div className="space-y-3">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Value {editing.key.endsWith("Cents") ? "(e.g. 1234,56)" : editing.key.endsWith("Date") ? "(YYYY-MM-DD)" : ""}</span>
              <input value={editing.value} disabled={editing.verify} onChange={(e) => setEditing({ ...editing, value: e.target.value })} className={inputCls} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Reason {editing.verify ? "(optional)" : "(required)"}</span>
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={editing.verify ? "Verified against source document" : "e.g. OCR misread digit, checked against PDF"} className={inputCls} />
            </label>
            <p className="text-xs text-slate-500">The original value is kept. Your name, the time and the reason are recorded in the audit log. Because you edited this invoice, you will not be able to approve it yourself.</p>
          </div>
        )}
      </Modal>
    </div>
  );
}

const SEV: Record<Severity, { icon: React.ComponentType<{ className?: string }>; cls: string }> = {
  pass: { icon: CheckCircle2, cls: "text-emerald-600 dark:text-emerald-400" },
  warning: { icon: AlertTriangle, cls: "text-amber-500" },
  error: { icon: XCircle, cls: "text-rose-600 dark:text-rose-400" },
  skipped: { icon: CircleSlash, cls: "text-slate-400" },
};

function ChecksTab({ inv }: { inv: Invoice }) {
  const { evaluationOf } = useStore();
  const ev = evaluationOf(inv);
  const order: Severity[] = ["error", "warning", "pass", "skipped"];
  const rules = [...ev.rules].sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity));
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
        <Pill tone="red">{ev.errors} errors</Pill>
        <Pill tone="amber">{ev.warnings} warnings</Pill>
        <Pill tone="green">{ev.rules.filter((r) => r.severity === "pass").length} passed</Pill>
        <span className="ml-auto text-slate-500">Ruleset {RULESET_VERSION} · deterministic</span>
      </div>
      <ul className="space-y-2">
        {rules.map((r) => {
          const S = SEV[r.severity];
          return (
            <li key={r.id} className="flex gap-3 rounded-lg border border-slate-100 p-3 dark:border-slate-800">
              <S.icon className={cn("mt-0.5 size-4 shrink-0", S.cls)} />
              <div className="min-w-0">
                <p className="text-sm font-medium"><span className="mr-1.5 font-mono text-xs text-slate-400">{r.id}</span>{r.name}</p>
                <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">{r.message}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function MatchTab({ inv }: { inv: Invoice }) {
  const { evaluationOf, state } = useStore();
  const m = evaluationOf(inv).match;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <MatchBadge outcome={m.outcome} />
        {m.po && <span className="text-sm">against <strong>{m.po.number}</strong> · {m.po.supplierName} · ordered {formatDate(m.po.orderDate)} by {m.po.buyer}</span>}
      </div>
      <ul className="mt-4 space-y-1.5 rounded-lg bg-slate-50 p-4 text-sm dark:bg-slate-800/50">
        {m.explanation.map((e) => <li key={e} className="flex gap-2"><Info className="mt-0.5 size-4 shrink-0 text-slate-400" />{e}</li>)}
      </ul>
      <p className="mt-2 text-xs text-slate-500">Tolerances: price ±{state.settings.priceTolerancePct}%, quantity +{state.settings.qtyTolerancePct}%. Configurable in Settings.</p>
      {m.lines.length > 0 && (
        <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500 dark:bg-slate-800/50">
              <tr><th className="px-3 py-2">Invoice line</th><th className="px-3 py-2 text-right">Qty inv. / PO</th><th className="px-3 py-2 text-right">Price inv. / PO</th><th className="px-3 py-2">Result</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {m.lines.map((l) => (
                <tr key={l.line.id} className="align-top">
                  <td className="px-3 py-2">{l.line.description}</td>
                  <td className="tabular whitespace-nowrap px-3 py-2 text-right">{l.line.quantity} / {l.poLine?.quantity ?? "—"}</td>
                  <td className="tabular whitespace-nowrap px-3 py-2 text-right">{formatMoney(l.line.unitPriceCents)} / {l.poLine ? formatMoney(l.poLine.unitPriceCents) : "—"}</td>
                  <td className="px-3 py-2">
                    <Pill tone={l.outcome === "ok" ? "green" : l.outcome === "tolerance" ? "blue" : "red"}>{l.outcome === "ok" ? "Match" : l.outcome === "tolerance" ? "Tolerance" : l.outcome === "unmatched" ? "No PO line" : "Mismatch"}</Pill>
                    <p className="mt-1 text-xs text-slate-500">{l.note}</p>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function HistoryTab({ inv }: { inv: Invoice }) {
  const { state, addComment, check } = useStore();
  const toast = useToast();
  const [text, setText] = useState("");
  const events = state.audit.filter((e) => e.invoiceId === inv.id);
  const post = () => {
    const r = addComment(inv.id, text);
    if (!r.ok) return toast(r.reason ?? "Could not add comment", "error");
    setText("");
  };
  return (
    <div>
      {check("comment").ok && (
        <div className="mb-6 flex gap-2">
          <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && post()} placeholder="Add a comment for the team…" className={inputCls} maxLength={2000} />
          <Button onClick={post} disabled={!text.trim()}><MessageSquare className="size-4" /></Button>
        </div>
      )}
      {inv.comments.length > 0 && (
        <div className="mb-6 space-y-2">
          {inv.comments.map((c) => (
            <div key={c.id} className="rounded-lg border border-slate-100 p-3 text-sm dark:border-slate-800">
              <p className="text-xs text-slate-500"><strong className="text-slate-700 dark:text-slate-300">{userName(c.by)}</strong> · {formatDateTime(c.at)}</p>
              <p className="mt-1">{c.text}</p>
            </div>
          ))}
        </div>
      )}
      <ol className="relative space-y-5 border-l border-slate-200 pl-6 dark:border-slate-800">
        {[...events].reverse().map((e) => (
          <li key={e.id} className="relative">
            <span className="absolute -left-[29px] top-1 size-2.5 rounded-full border-2 border-white bg-brand-500 dark:border-slate-900" />
            <p className="text-sm"><span className="font-medium">{e.actorName}</span> <span className="text-slate-500">· {e.action}</span></p>
            <p className="text-sm text-slate-600 dark:text-slate-400">{e.detail}</p>
            <p className="mt-0.5 font-mono text-[11px] text-slate-400">{formatDateTime(e.at)} · #{e.seq} · {e.hash}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
