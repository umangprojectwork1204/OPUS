"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Download,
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
  Sparkles,
  XCircle,
} from "lucide-react";
import { Button, Card, ConfidencePill, EmptyState, Modal, Pill, StatusBadge, cn, inputCls } from "@/components/ui";
import { MatchBadge } from "@/components/match-badge";
import { useToast } from "@/components/toast";
import { useStore, userName } from "@/lib/store";
import { centsToInput, formatMoney, lineNet } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/format";
import { RULESET_VERSION, computedTotals, type Severity } from "@/lib/validation";
import { roleCan } from "@/lib/permissions";
import type { AnalystOutput } from "@/lib/analyst";
import { useT } from "@/lib/i18n";
import { downloadOriginal } from "@/lib/api";
import type { HeaderField, Invoice } from "@/lib/types";

export default function InvoicePage() {
  return (
    <Suspense>
      <InvoiceInner />
    </Suspense>
  );
}

type L = (en: string, de: string) => string;

const FIELDS: { key: HeaderField; en: string; de: string; money?: boolean; date?: boolean }[] = [
  { key: "number", en: "Invoice number", de: "Rechnungsnummer" },
  { key: "supplierName", en: "Supplier", de: "Lieferant" },
  { key: "supplierVatId", en: "Supplier VAT ID", de: "USt-IdNr. Lieferant" },
  { key: "issueDate", en: "Issue date", de: "Rechnungsdatum", date: true },
  { key: "dueDate", en: "Due date", de: "Fälligkeit", date: true },
  { key: "poNumber", en: "PO reference", de: "Bestellnummer" },
  { key: "netCents", en: "Net total", de: "Nettobetrag", money: true },
  { key: "vatCents", en: "VAT total", de: "Umsatzsteuer", money: true },
  { key: "grossCents", en: "Gross total", de: "Bruttobetrag", money: true },
];

type Tab = "data" | "checks" | "match" | "history";

function InvoiceInner() {
  const id = useSearchParams().get("id") ?? "";
  const store = useStore();
  const { t, L } = useT();
  const inv = store.state.invoices.find((i) => i.id === id);
  const [tab, setTab] = useState<Tab>("data");

  if (!inv) {
    return (
      <Card>
        <EmptyState icon={<FileQuestion className="size-5" />} title={L("Invoice not found", "Rechnung nicht gefunden")} text={L(`There is no invoice with ID “${id}”.`, `Es gibt keine Rechnung mit der ID „${id}“.`)} action={<Link href="/app/invoices/" className="text-sm font-medium text-brand-600">{t("nav.invoices")}</Link>} />
      </Card>
    );
  }

  const ev = store.evaluationOf(inv);
  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: "data", label: L("Extracted data", "Erfasste Daten") },
    { key: "checks", label: t("common.checks"), count: ev.errors + ev.warnings || undefined },
    { key: "match", label: t("common.poMatch") },
    { key: "history", label: L("History", "Verlauf") },
  ];
  const open = ["exception", "returned", "on_hold"].includes(inv.status);

  return (
    <div className="animate-in">
      <Link href="/app/invoices/" className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white">
        <ArrowLeft className="size-4" /> {t("nav.invoices")}
      </Link>

      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">{inv.id}</h1>
            <StatusBadge status={inv.status} />
            <MatchBadge outcome={ev.match.outcome} />
          </div>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {inv.supplierName || t("common.unknownSupplier")} · {inv.number || "—"} · {L("received", "eingegangen")} {formatDateTime(inv.receivedAt)}
            {inv.live?.sourceChannel && inv.live.sourceChannel !== "upload" && <> · {L("via", "über")} {inv.live.sourceChannel === "email" ? "E-Mail" : "API"}</>}
            {inv.live?.erpReference && <> · ERP {inv.live.erpReference}</>}
          </p>
        </div>
        <div className="text-left lg:text-right">
          <p className="text-xs uppercase tracking-wide text-slate-500">{L("Gross amount", "Bruttobetrag")}</p>
          <p className="tabular text-3xl font-semibold tracking-tight">{formatMoney(inv.grossCents, inv.currency)}</p>
        </div>
      </div>

      <ActionBar inv={inv} />

      {open && ev.reasons.length > 0 && (
        <div className="mb-6 flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-500/10 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-medium">{inv.status === "on_hold" ? L("Why this invoice is on hold", "Warum diese Rechnung wartet") : L("Why this invoice needs attention", "Warum diese Rechnung geprüft werden muss")}</p>
            <p className="mt-0.5">{ev.reasons.join(" · ")}</p>
          </div>
        </div>
      )}

      {open && <AssistantPanel inv={inv} />}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <DocumentPreview inv={inv} />
        <Card className="min-w-0">
          <div className="flex gap-1 overflow-x-auto border-b border-slate-100 px-3 pt-3 dark:border-slate-800" role="tablist">
            {tabs.map((tb) => (
              <button
                key={tb.key}
                role="tab"
                aria-selected={tab === tb.key}
                onClick={() => setTab(tb.key)}
                className={cn("-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 pb-2.5 pt-1 text-sm font-medium", tab === tb.key ? "border-brand-600 text-brand-700 dark:border-brand-400 dark:text-brand-300" : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200")}
              >
                {tb.label}
                {tb.count ? <span className="tabular rounded-full bg-amber-100 px-1.5 text-[11px] text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">{tb.count}</span> : null}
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

// ---------------------------------------------------------------- AI assistant (read-only proposal)
const ACTION_TEXT: Record<AnalystOutput["action"], [string, string]> = {
  approve_with_justification: ["Send to approval with a written justification.", "Mit schriftlicher Begründung zur Freigabe senden."],
  correct_data: ["Check the captured data against the original document and correct it.", "Erfasste Daten mit dem Original abgleichen und korrigieren."],
  request_credit_note: ["Ask the supplier for a credit note for the price difference.", "Beim Lieferanten eine Gutschrift für die Preisdifferenz anfordern."],
  contact_supplier: ["Clarify quantities or supplier data with the supplier.", "Mengen oder Lieferantendaten mit dem Lieferanten klären."],
  wait_for_goods_receipt: ["Wait for the goods receipt — the invoice is re-checked automatically.", "Wareneingang abwarten – die Rechnung wird automatisch neu geprüft."],
  assign_purchase_order: ["Assign the correct purchase order or justify a non-PO invoice.", "Richtige Bestellung zuordnen oder Rechnung ohne Bestellung begründen."],
  reject_duplicate: ["Reject as duplicate after confirming the earlier invoice.", "Nach Prüfung der früheren Rechnung als Dublette ablehnen."],
  no_action_needed: ["No blocking issue found.", "Kein blockierendes Problem gefunden."],
};

function AssistantPanel({ inv }: { inv: Invoice }) {
  const { runAnalyst } = useStore();
  const { L } = useT();
  const [out, setOut] = useState<AnalystOutput | null>(null);
  return (
    <Card className="mb-6 overflow-hidden">
      <div className="flex flex-col gap-3 bg-gradient-to-r from-brand-50 to-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between dark:from-brand-500/10 dark:to-slate-900">
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-600 text-white"><Sparkles className="size-4" /></span>
          <div>
            <p className="text-sm font-semibold">{L("Exception assistant", "Prüfassistent")}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">{L("Read-only: explains the issue and proposes a next step. It never changes the invoice.", "Nur lesend: erklärt das Problem und schlägt einen nächsten Schritt vor. Ändert die Rechnung nie.")}</p>
          </div>
        </div>
        {!out && <Button size="sm" onClick={async () => setOut(await runAnalyst(inv))}><Sparkles className="size-3.5" /> {L("Explain this invoice", "Rechnung erklären")}</Button>}
      </div>
      {out && (
        <div className="animate-in grid gap-5 px-5 py-4 lg:grid-cols-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{L("Findings", "Befunde")}</p>
            <ul className="mt-2 space-y-1.5 text-sm">
              {out.causes.length === 0 && <li className="text-slate-500">{L("No blocking findings.", "Keine blockierenden Befunde.")}</li>}
              {out.causes.map((c, i) => <li key={i} className="flex gap-2"><span className="mt-0.5 font-mono text-[11px] text-slate-400">{c.code}</span><span>{c.text}</span></li>)}
            </ul>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{L("Proposed next step", "Vorgeschlagener nächster Schritt")}</p>
            <p className="mt-2 rounded-lg border border-brand-200 bg-brand-50 p-3 text-sm font-medium text-brand-900 dark:border-brand-500/30 dark:bg-brand-500/10 dark:text-brand-100">{L(ACTION_TEXT[out.action][0], ACTION_TEXT[out.action][1])}</p>
            {out.citations.length > 0 && (
              <div className="mt-3 space-y-2">
                <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500"><BookOpen className="size-3.5" /> {L("Policy basis", "Richtliniengrundlage")}</p>
                {out.citations.map((c) => (
                  <blockquote key={c.n} className="border-l-2 border-slate-300 pl-3 text-xs text-slate-600 dark:border-slate-600 dark:text-slate-400">
                    <span className="font-medium text-slate-800 dark:text-slate-200">{c.document} — {c.section}:</span> {c.excerpt.slice(0, 220)}{c.excerpt.length > 220 && "…"}
                  </blockquote>
                ))}
              </div>
            )}
            <p className="mt-3 text-[11px] text-slate-500">{L("Tools used (read-only)", "Verwendete Werkzeuge (nur lesend)")}: {out.toolsCalled.join(", ")} · {L("Rule-based in this demo; the backend can use a local AI model.", "In dieser Demo regelbasiert; das Backend kann ein lokales KI-Modell nutzen.")}</p>
          </div>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- actions
function ActionBar({ inv }: { inv: Invoice }) {
  const { user, check, submit, approve, reject, returnToAp, evaluationOf } = useStore();
  const { t, L } = useT();
  const toast = useToast();
  const [modal, setModal] = useState<null | "submit" | "approve" | "reject" | "return">(null);
  const [text, setText] = useState("");
  const ev = evaluationOf(inv);

  const options = [
    { key: "submit" as const, label: t("action.submit"), icon: Send, variant: "primary" as const, d: check("submit", inv) },
    { key: "approve" as const, label: t("action.approve"), icon: Check, variant: "success" as const, d: check("approve", inv) },
    { key: "return" as const, label: t("action.return"), icon: RotateCcw, variant: "secondary" as const, d: check("return", inv) },
    { key: "reject" as const, label: t("action.reject"), icon: XCircle, variant: "secondary" as const, d: check("reject", inv) },
  ];
  const roleAllowed = options.filter((o) => roleCan(user.role, o.key));
  const blocked = roleAllowed.filter((o) => !o.d.ok);
  const needsJustification = (ev.match.outcome !== "matched" && ev.match.outcome !== "within_tolerance") || ev.warnings > 0;

  const [busy, setBusy] = useState(false);
  const run = async () => {
    const fn = { submit: () => submit(inv.id, text), approve: () => approve(inv.id, text), reject: () => reject(inv.id, text), return: () => returnToAp(inv.id, text) }[modal!];
    setBusy(true);
    const res = await fn();
    setBusy(false);
    if (!res.ok) return toast(res.reason ?? "Error", "error");
    toast({ submit: L("Sent to approval.", "Zur Freigabe gesendet."), approve: L("Invoice approved.", "Rechnung freigegeben."), reject: L("Invoice rejected.", "Rechnung abgelehnt."), return: L("Returned to AP.", "An die Buchhaltung zurückgegeben.") }[modal!]);
    setModal(null);
    setText("");
  };

  if (["approved", "exported", "rejected"].includes(inv.status)) {
    return (
      <div className="mb-6 flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm dark:border-slate-800 dark:bg-slate-900">
        <ShieldCheck className="size-4 shrink-0 text-slate-400" />
        <span>
          {inv.status === "rejected" ? L("Rejected", "Abgelehnt") : L("Approved", "Freigegeben")} {L("by", "von")} <strong>{userName(inv.decidedBy)}</strong> {L("on", "am")} {inv.decidedAt ? formatDateTime(inv.decidedAt) : "—"}
          {inv.exportedAt && <> · {L("exported", "exportiert")} {formatDateTime(inv.exportedAt)}</>}. {L("This record is locked.", "Dieser Datensatz ist gesperrt.")}
        </span>
      </div>
    );
  }

  const titles = { submit: t("action.submit"), approve: L("Approve invoice", "Rechnung freigeben"), reject: L("Reject invoice", "Rechnung ablehnen"), return: t("action.return") };

  return (
    <div className="mb-6 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-xs text-slate-500">{L("Acting as", "Handelnd als")} <strong className="text-slate-700 dark:text-slate-300">{user.name}</strong> ({t(`role.${user.role}`)})</span>
        <div className="ml-auto flex flex-wrap gap-2">
          {roleAllowed.length === 0 && <span className="text-sm text-slate-500">{L("No actions for your role — switch role at the top right.", "Keine Aktionen für Ihre Rolle – Rolle oben rechts wechseln.")}</span>}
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
        footer={<><Button variant="secondary" onClick={() => setModal(null)}>{t("common.cancel")}</Button><Button variant={modal === "reject" ? "danger" : modal === "approve" ? "success" : "primary"} onClick={run} disabled={busy}>{t("action.confirm")}</Button></>}
      >
        <div className="space-y-3 text-sm">
          <p className="text-slate-600 dark:text-slate-400">
            {modal === "submit" && (needsJustification
              ? L("This invoice has open warnings or a PO deviation. Explain why it should still go to approval — the approver will see this.", "Die Rechnung hat offene Hinweise oder eine Abweichung zur Bestellung. Begründen Sie, warum sie trotzdem zur Freigabe soll – der Freigeber sieht diese Begründung.")
              : L("All checks passed. The invoice will be routed to an approver.", "Alle Prüfungen bestanden. Die Rechnung wird zur Freigabe weitergeleitet."))}
            {modal === "approve" && <>{L("You are approving", "Sie geben")} <strong className="tabular text-slate-900 dark:text-white">{formatMoney(inv.grossCents)}</strong> {L("to", "an")} <strong className="text-slate-900 dark:text-white">{inv.supplierName}</strong> {L("for export. Approval does not trigger a payment.", "zum Export frei. Die Freigabe löst keine Zahlung aus.")}</>}
            {modal === "reject" && L("Rejection is final for this record. Give a reason the supplier and AP team can act on.", "Die Ablehnung ist endgültig. Geben Sie einen nachvollziehbaren Grund an.")}
            {modal === "return" && L("Tell the AP team what needs to be corrected.", "Teilen Sie der Buchhaltung mit, was korrigiert werden muss.")}
          </p>
          {inv.varianceAccepted && modal === "approve" && (
            <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
              <strong>{L("Justification from", "Begründung von")} {userName(inv.varianceAccepted.by)}:</strong> {inv.varianceAccepted.reason}
            </p>
          )}
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              {modal === "approve" || (modal === "submit" && !needsJustification) ? L("Comment (optional)", "Kommentar (optional)") : L("Reason (required)", "Begründung (Pflicht)")}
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
  const { L } = useT();
  const [showXml, setShowXml] = useState(false);
  const empty = inv.format === "pdf" && !inv.number && inv.lines.length === 0;
  const liveNote = inv.live && inv.format === "pdf"
    ? L(`Extracted on the server with ${inv.live.extractionMethod}. Check low-confidence fields against the original.`, `Serverseitig ausgelesen mit ${inv.live.extractionMethod}. Unsichere Felder mit dem Original abgleichen.`)
    : null;
  return (
    <Card className="min-w-0 self-start">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-3 dark:border-slate-800">
        <p className="flex min-w-0 items-center gap-2 text-sm font-medium">
          {inv.format === "pdf" ? <FileText className="size-4 shrink-0 text-slate-400" /> : <Code2 className="size-4 shrink-0 text-slate-400" />}
          <span className="truncate">{inv.fileName}</span>
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <Pill tone={inv.format === "pdf" ? "slate" : "blue"}>{inv.format === "pdf" ? "PDF" : inv.format === "zugferd" ? "ZUGFeRD" : inv.format === "xrechnung-ubl" ? "XRechnung · UBL" : "XRechnung · CII"}</Pill>
          {inv.live && <Button size="sm" variant="ghost" onClick={() => downloadOriginal(inv.id, inv.fileName)}><Download className="size-3.5" /> {L("Original", "Original")}</Button>}
        </div>
      </div>
      {inv.rawXml && (
        <div className="flex gap-1 px-5 pt-3">
          <Button size="sm" variant={showXml ? "ghost" : "secondary"} onClick={() => setShowXml(false)}>{L("Rendered", "Ansicht")}</Button>
          <Button size="sm" variant={showXml ? "secondary" : "ghost"} onClick={() => setShowXml(true)}>{L("Source XML", "Quell-XML")}</Button>
        </div>
      )}
      <div className="p-5">
        {showXml && inv.rawXml ? (
          <pre className="max-h-[640px] overflow-auto rounded-lg bg-slate-950 p-4 text-[11px] leading-relaxed text-slate-300">{inv.rawXml}</pre>
        ) : empty ? (
          <div className="grid aspect-[1/1.3] place-items-center rounded-lg border-2 border-dashed border-slate-200 p-6 text-center text-sm text-slate-500 dark:border-slate-700">
            <div>
              <FileText className="mx-auto mb-2 size-8 text-slate-300" />
              {liveNote ?? L("The PDF has been stored. In this browser demo, enter the fields manually under Extracted data. The backend extracts PDFs automatically (rules + optional local AI).", "Das PDF ist gespeichert. In dieser Browser-Demo die Felder unter „Erfasste Daten“ manuell eingeben. Das Backend liest PDFs automatisch aus (Regeln + optional lokale KI).")}
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-slate-200 bg-white p-6 font-serif text-[12px] leading-relaxed text-slate-800 shadow-inner dark:border-slate-700 dark:bg-slate-50">
            <div className="flex justify-between gap-4">
              <div>
                <p className="text-base font-bold">{inv.supplierName}</p>
                <p className="text-slate-600">USt-IdNr. {inv.supplierVatId}</p>
              </div>
              <div className="text-right">
                <p className="text-lg font-bold tracking-wide">RECHNUNG</p>
                <p>Nr. {inv.number}</p>
                <p>Datum {formatDate(inv.issueDate)}</p>
              </div>
            </div>
            <div className="mt-5">
              <p className="text-slate-600">An</p>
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
            <p className="mt-6 text-[10px] text-slate-600">Zahlbar bis {formatDate(inv.dueDate)}. {inv.live ? "Darstellung aus erfassten Daten." : "Synthetisches Demo-Dokument."}</p>
            {liveNote && <p className="mt-2 font-sans text-[11px] text-slate-600">{liveNote}</p>}
          </div>
        )}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- tabs
function DataTab({ inv }: { inv: Invoice }) {
  const { check, correct, state } = useStore();
  const { t, L } = useT();
  const toast = useToast();
  const canEdit = check("correct", inv);
  const [editing, setEditing] = useState<{ key: HeaderField; label: string; value: string; verify: boolean } | null>(null);
  const [reason, setReason] = useState("");
  const corrected = new Map(inv.corrections.map((c) => [c.field, c]));
  const calc = computedTotals(inv);
  const lowThreshold = state.settings.lowConfidenceThreshold;

  const save = async () => {
    if (!editing) return;
    const res = await correct(inv.id, editing.key, editing.value, reason || (editing.verify ? L("Verified against source document", "Mit Originalbeleg abgeglichen") : ""));
    if (!res.ok) return toast(res.reason ?? "Error", "error");
    toast(editing.verify ? L("Field marked as verified.", "Feld als geprüft markiert.") : L("Correction saved.", "Korrektur gespeichert."));
    setEditing(null);
    setReason("");
  };

  return (
    <div>
      <dl className="divide-y divide-slate-100 dark:divide-slate-800">
        {FIELDS.map((f) => {
          const label = L(f.en, f.de);
          const raw = inv[f.key] as string | number;
          const display = f.money ? formatMoney(raw as number, inv.currency) : f.date ? formatDate(raw as string) : (raw as string) || "—";
          const evd = inv.evidence[f.key];
          const corr = corrected.get(f.key);
          const low = evd && evd.confidence < lowThreshold && !corr;
          return (
            <div key={f.key} className={cn("grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 py-3 sm:grid-cols-[150px_1fr_auto]", low && "-mx-2 rounded-lg bg-amber-50 px-2 dark:bg-amber-500/10")}>
              <dt className="text-sm text-slate-500 dark:text-slate-400">{label}</dt>
              <dd className="order-3 col-span-2 min-w-0 sm:order-none sm:col-span-1">
                <p className={cn("break-words text-sm font-medium", f.money && "tabular")}>{display}</p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {corr ? <>{corr.from === corr.to ? L("Verified", "Geprüft") : L(`Corrected from “${corr.from || "∅"}”`, `Korrigiert von „${corr.from || "∅"}“`)} {L("by", "von")} {userName(corr.by)} — {corr.reason}</> : evd ? evd.source : L("Not captured", "Nicht erfasst")}
                </p>
              </dd>
              <dd className="flex items-start gap-1.5 justify-self-end">
                {corr ? <Pill tone="green"><CheckCircle2 className="size-3" /> {L("reviewed", "geprüft")}</Pill> : <ConfidencePill value={evd?.confidence} />}
                {canEdit.ok && (
                  <>
                    {low && (
                      <button onClick={() => setEditing({ key: f.key, label, value: f.money ? centsToInput(raw as number) : String(raw), verify: true })} className="rounded-md p-1 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-500/10" aria-label={L(`Verify ${label}`, `${label} bestätigen`)} title={L("Confirm value is correct", "Wert bestätigen")}>
                        <Check className="size-3.5" />
                      </button>
                    )}
                    <button onClick={() => setEditing({ key: f.key, label, value: f.money ? centsToInput(raw as number) : String(raw), verify: false })} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800" aria-label={L(`Edit ${label}`, `${label} bearbeiten`)}>
                      <Pencil className="size-3.5" />
                    </button>
                  </>
                )}
              </dd>
            </div>
          );
        })}
      </dl>

      <h3 className="mb-2 mt-6 text-sm font-semibold">{L("Line items", "Positionen")}</h3>
      {inv.lines.length === 0 ? (
        <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500 dark:bg-slate-800/50">{L("No line items captured.", "Keine Positionen erfasst.")}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500 dark:bg-slate-800/50">
              <tr><th className="px-3 py-2">{t("common.item")}</th><th className="px-3 py-2 text-right">{t("common.qty")}</th><th className="px-3 py-2 text-right">{t("common.unitPrice")}</th><th className="px-3 py-2 text-right">{t("common.vat")}</th><th className="px-3 py-2 text-right">{t("common.net")}</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {inv.lines.map((l) => (
                <tr key={l.id}>
                  <td className="px-3 py-2"><p>{l.description}</p>{l.sku && <p className="text-xs text-slate-500">{l.sku}</p>}</td>
                  <td className="tabular px-3 py-2 text-right">{l.quantity}</td>
                  <td className="tabular px-3 py-2 text-right">{formatMoney(l.unitPriceCents)}</td>
                  <td className="tabular whitespace-nowrap px-3 py-2 text-right">{l.vatRate} %</td>
                  <td className="tabular px-3 py-2 text-right">{formatMoney(lineNet(l.quantity, l.unitPriceCents))}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="text-xs">
              <tr className="border-t border-slate-200 dark:border-slate-700"><td colSpan={4} className="px-3 py-2 text-right text-slate-500">{L("Calculated net / VAT / gross", "Berechnet Netto / USt. / Brutto")}</td><td className="tabular whitespace-nowrap px-3 py-2 text-right">{formatMoney(calc.net)} / {formatMoney(calc.vat)} / {formatMoney(calc.gross)}</td></tr>
            </tfoot>
          </table>
        </div>
      )}

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.verify ? L(`Verify ${editing.label}`, `${editing.label} bestätigen`) : L(`Correct ${editing?.label ?? ""}`, `${editing?.label ?? ""} korrigieren`)}
        footer={<><Button variant="secondary" onClick={() => setEditing(null)}>{t("common.cancel")}</Button><Button onClick={save}>{editing?.verify ? L("Confirm value", "Wert bestätigen") : L("Save correction", "Korrektur speichern")}</Button></>}
      >
        {editing && (
          <div className="space-y-3">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">{L("Value", "Wert")} {editing.key.endsWith("Cents") ? L("(e.g. 1234,56)", "(z. B. 1234,56)") : editing.key.endsWith("Date") ? "(YYYY-MM-DD)" : ""}</span>
              <input value={editing.value} disabled={editing.verify} onChange={(e) => setEditing({ ...editing, value: e.target.value })} className={inputCls} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">{editing.verify ? L("Reason (optional)", "Begründung (optional)") : L("Reason (required)", "Begründung (Pflicht)")}</span>
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={editing.verify ? L("Verified against source document", "Mit Originalbeleg abgeglichen") : L("e.g. digit misread, checked against PDF", "z. B. Ziffer falsch erkannt, mit PDF abgeglichen")} className={inputCls} />
            </label>
            <p className="text-xs text-slate-500">{L("The original value is kept. Your name, the time and the reason are recorded in the audit log. Because you edited this invoice, you will not be able to approve it yourself.", "Der ursprüngliche Wert bleibt erhalten. Name, Zeitpunkt und Begründung werden protokolliert. Da Sie die Rechnung bearbeiten, können Sie sie nicht selbst freigeben.")}</p>
          </div>
        )}
      </Modal>
    </div>
  );
}

const SEV: Record<Severity, { icon: React.ComponentType<{ className?: string }>; cls: string }> = {
  pass: { icon: CheckCircle2, cls: "text-emerald-700 dark:text-emerald-400" },
  warning: { icon: AlertTriangle, cls: "text-amber-500" },
  error: { icon: XCircle, cls: "text-rose-600 dark:text-rose-400" },
  skipped: { icon: CircleSlash, cls: "text-slate-400" },
};

function ChecksTab({ inv }: { inv: Invoice }) {
  const { evaluationOf } = useStore();
  const { t, L } = useT();
  const ev = evaluationOf(inv);
  const order: Severity[] = ["error", "warning", "pass", "skipped"];
  const rules = [...ev.rules].sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity));
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
        <Pill tone="red">{t("common.errors", { n: ev.errors })}</Pill>
        <Pill tone="amber">{t("common.warnings", { n: ev.warnings })}</Pill>
        <Pill tone="green">{ev.rules.filter((r) => r.severity === "pass").length} {L("passed", "bestanden")}</Pill>
        <span className="ml-auto text-slate-500">{L("Ruleset", "Regelwerk")} {inv.live?.validation?.ruleset ?? RULESET_VERSION} · {L("deterministic", "deterministisch")}</span>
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
  const { L } = useT();
  const m = evaluationOf(inv).match;
  const s = state.settings;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <MatchBadge outcome={m.outcome} />
        {m.matchType !== "none" && <Pill>{m.matchType === "3-way" ? L("3-way match", "Dreiwegeabgleich") : L("2-way match", "Zweiwegeabgleich")}</Pill>}
        {m.po && <span className="text-sm">{L("against", "gegen")} <strong>{m.po.number}</strong> · {m.po.supplierName} · {formatDate(m.po.orderDate)} · {m.po.buyer}</span>}
      </div>
      <ul className="mt-4 space-y-1.5 rounded-lg bg-slate-50 p-4 text-sm dark:bg-slate-800/50">
        {m.explanation.map((e) => <li key={e} className="flex gap-2"><Info className="mt-0.5 size-4 shrink-0 text-slate-400" />{e}</li>)}
      </ul>
      <p className="mt-2 text-xs text-slate-500">{L(`Tolerances: price ±${s.priceTolerancePct}%, quantity +${s.qtyTolerancePct}%. Goods receipt required: ${s.requireGoodsReceipt ? "yes" : "no"}.`, `Toleranzen: Preis ±${s.priceTolerancePct} %, Menge +${s.qtyTolerancePct} %. Wareneingang erforderlich: ${s.requireGoodsReceipt ? "ja" : "nein"}.`)}</p>
      {m.lines.length > 0 && (
        <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500 dark:bg-slate-800/50">
              <tr>
                <th className="px-3 py-2">{L("Invoice line", "Rechnungsposition")}</th>
                <th className="px-3 py-2 text-right">{L("Invoiced", "Berechnet")}</th>
                <th className="px-3 py-2 text-right">{L("Ordered", "Bestellt")}</th>
                {m.matchType === "3-way" && <th className="px-3 py-2 text-right">{L("Received", "Geliefert")}</th>}
                <th className="px-3 py-2 text-right">{L("Price inv. / PO", "Preis Rg. / Best.")}</th>
                <th className="px-3 py-2">{L("Result", "Ergebnis")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {m.lines.map((l) => (
                <tr key={l.line.id} className="align-top">
                  <td className="px-3 py-2">{l.line.description}</td>
                  <td className="tabular px-3 py-2 text-right">{l.line.quantity}</td>
                  <td className="tabular px-3 py-2 text-right">{l.poLine?.quantity ?? "—"}</td>
                  {m.matchType === "3-way" && <td className="tabular px-3 py-2 text-right">{l.received ?? "—"}</td>}
                  <td className="tabular whitespace-nowrap px-3 py-2 text-right">{formatMoney(l.line.unitPriceCents)} / {l.poLine ? formatMoney(l.poLine.unitPriceCents) : "—"}</td>
                  <td className="min-w-44 px-3 py-2">
                    <Pill tone={l.outcome === "ok" ? "green" : l.outcome === "tolerance" ? "blue" : "red"}>{l.outcome === "ok" ? L("Match", "Passt") : l.outcome === "tolerance" ? L("Tolerance", "Toleranz") : l.outcome === "unmatched" ? L("No PO line", "Keine Position") : L("Mismatch", "Abweichung")}</Pill>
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
  const { L } = useT();
  const toast = useToast();
  const [text, setText] = useState("");
  const events = state.audit.filter((e) => e.invoiceId === inv.id);
  const post = async () => {
    const r = await addComment(inv.id, text);
    if (!r.ok) return toast(r.reason ?? "Error", "error");
    setText("");
  };
  return (
    <div>
      {check("comment").ok && (
        <div className="mb-6 flex gap-2">
          <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && post()} placeholder={L("Add a comment for the team…", "Kommentar für das Team…")} className={inputCls} maxLength={2000} aria-label={L("Comment", "Kommentar")} />
          <Button onClick={post} disabled={!text.trim()} aria-label={L("Post comment", "Kommentar senden")}><MessageSquare className="size-4" /></Button>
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
