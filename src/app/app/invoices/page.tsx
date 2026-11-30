"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { Download, FileCode2, FileText, Inbox, Search, Upload } from "lucide-react";
import { Button, Card, EmptyState, LinkButton, Modal, PageHeader, StatusBadge, cn, inputCls } from "@/components/ui";
import { MatchBadge } from "@/components/match-badge";
import { useToast } from "@/components/toast";
import { useStore } from "@/lib/store";
import { formatMoney } from "@/lib/money";
import { formatDate, relativeTime } from "@/lib/format";
import { useT, type MessageKey } from "@/lib/i18n";
import type { Invoice } from "@/lib/types";

const TABS: { key: string; label: MessageKey | "all" }[] = [
  { key: "all", label: "all" },
  { key: "open", label: "status.exception" },
  { key: "awaiting_approval", label: "status.awaiting_approval" },
  { key: "approved", label: "status.approved" },
  { key: "exported", label: "status.exported" },
  { key: "rejected", label: "status.rejected" },
];

function matches(inv: Invoice, tab: string) {
  if (tab === "all") return true;
  if (tab === "open") return ["exception", "returned", "on_hold"].includes(inv.status);
  return inv.status === tab;
}

export default function InvoicesPage() {
  return (
    <Suspense>
      <InvoicesInner />
    </Suspense>
  );
}

function InvoicesInner() {
  const { state, evaluationOf, exportApproved, check } = useStore();
  const { t, L, locale } = useT();
  const toast = useToast();
  const params = useSearchParams();
  const router = useRouter();
  const statusParam = params.get("status") ?? "all";
  const tab = ["exception", "returned", "on_hold"].includes(statusParam) ? "open" : statusParam;
  const [q, setQ] = useState(params.get("q") ?? "");
  const [exportOpen, setExportOpen] = useState(false);

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    return [...state.invoices]
      .filter((i) => matches(i, tab))
      .filter((i) => !term || [i.id, i.number, i.supplierName, i.poNumber, i.supplierVatId].some((x) => x.toLowerCase().includes(term)))
      .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
  }, [state.invoices, tab, q]);

  const approved = state.invoices.filter((i) => i.status === "approved");
  const canExport = check("export");

  const doExport = async () => {
    const res = await exportApproved(approved.map((i) => i.id));
    if (!res.ok || !res.csv) return toast(res.reason ?? "Export failed", "error");
    const blob = new Blob(["﻿" + res.csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `opus-export-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    setExportOpen(false);
    toast(L(`${approved.length} invoice(s) exported to CSV.`, `${approved.length} Rechnung(en) als CSV exportiert.`));
  };

  const setTab = (k: string) => router.replace(k === "all" ? "/app/invoices/" : `/app/invoices/?status=${k}`);

  return (
    <div className="animate-in">
      <PageHeader
        title={t("nav.invoices")}
        description={L("All incoming invoices with their processing outcome.", "Alle Eingangsrechnungen mit Verarbeitungsergebnis.")}
        actions={
          <>
            <Button variant="secondary" onClick={() => setExportOpen(true)} disabled={!approved.length || !canExport.ok} title={canExport.reason}>
              <Download className="size-4" /> {L("Export approved", "Freigegebene exportieren")} ({approved.length})
            </Button>
            <LinkButton href="/app/upload/"><Upload className="size-4" /> {t("nav.upload")}</LinkButton>
          </>
        }
      />

      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-3 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800">
          <div className="-mx-1 flex gap-1 overflow-x-auto px-1" role="tablist">
            {TABS.map((tb) => {
              const n = state.invoices.filter((i) => matches(i, tb.key)).length;
              return (
                <button
                  key={tb.key}
                  role="tab"
                  aria-selected={tab === tb.key}
                  onClick={() => setTab(tb.key)}
                  className={cn(
                    "flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium",
                    tab === tb.key ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900" : "text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800",
                  )}
                >
                  {tb.label === "all" ? L("All", "Alle") : t(tb.label)}
                  <span className={cn("tabular text-xs", tab === tb.key ? "opacity-70" : "text-slate-400")}>{n}</span>
                </button>
              );
            })}
          </div>
          <div className="relative lg:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={L("Search number, supplier, PO…", "Nummer, Lieferant, Bestellung suchen…")} className={cn(inputCls, "pl-9")} aria-label={L("Search invoices", "Rechnungen suchen")} />
          </div>
        </div>

        {list.length === 0 ? (
          <EmptyState icon={<Inbox className="size-5" />} title={L("No invoices here", "Keine Rechnungen")} text={q ? t("nav.noResults", { q }) : L("There are no invoices with this status.", "Es gibt keine Rechnungen mit diesem Status.")} />
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-left text-xs font-medium uppercase tracking-wide text-slate-500 dark:border-slate-800">
                    <th className="px-5 py-3">{t("common.invoice")}</th>
                    <th className="px-3 py-3">{t("common.supplier")}</th>
                    <th className="px-3 py-3">{t("common.issued")}</th>
                    <th className="px-3 py-3 text-right">{t("common.gross")}</th>
                    <th className="px-3 py-3">{t("common.poMatch")}</th>
                    <th className="px-3 py-3">{t("common.checks")}</th>
                    <th className="px-5 py-3">{t("common.status")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {list.map((i) => {
                    const ev = evaluationOf(i);
                    return (
                      <tr key={i.id} className="group cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40" onClick={() => router.push(`/app/invoice/?id=${i.id}`)}>
                        <td className="px-5 py-3">
                          <Link href={`/app/invoice/?id=${i.id}`} className="flex items-center gap-3" onClick={(e) => e.stopPropagation()}>
                            <span className="grid size-8 place-items-center rounded-lg bg-slate-100 text-slate-500 dark:bg-slate-800">
                              {i.format === "pdf" ? <FileText className="size-4" /> : <FileCode2 className="size-4" />}
                            </span>
                            <span>
                              <span className="block font-medium group-hover:text-brand-600 dark:group-hover:text-brand-400">{i.id}</span>
                              <span className="block text-xs text-slate-500">{i.number || "—"} · {relativeTime(i.receivedAt, Date.now(), locale)}</span>
                            </span>
                          </Link>
                        </td>
                        <td className="max-w-56 truncate px-3 py-3">{i.supplierName || <span className="text-slate-400">{t("common.unknownSupplier")}</span>}</td>
                        <td className="tabular px-3 py-3 text-slate-600 dark:text-slate-400">{formatDate(i.issueDate)}</td>
                        <td className="tabular px-3 py-3 text-right font-medium">{formatMoney(i.grossCents, i.currency)}</td>
                        <td className="px-3 py-3"><MatchBadge outcome={ev.match.outcome} /></td>
                        <td className="px-3 py-3 text-xs">
                          {ev.errors ? <span className="text-rose-600 dark:text-rose-400">{t("common.errors", { n: ev.errors })}</span> : ev.warnings ? <span className="text-amber-600 dark:text-amber-400">{t("common.warnings", { n: ev.warnings })}</span> : <span className="text-emerald-600 dark:text-emerald-400">{t("common.allPassed")}</span>}
                        </td>
                        <td className="px-5 py-3"><StatusBadge status={i.status} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {/* Mobile cards */}
            <ul className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
              {list.map((i) => (
                <li key={i.id}>
                  <Link href={`/app/invoice/?id=${i.id}`} className="block px-4 py-3.5 active:bg-slate-50">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">{i.id}</span>
                      <span className="tabular font-medium">{formatMoney(i.grossCents, i.currency)}</span>
                    </div>
                    <p className="mt-0.5 truncate text-sm text-slate-500">{i.supplierName || t("common.unknownSupplier")}</p>
                    <div className="mt-2 flex items-center gap-2"><StatusBadge status={i.status} /><MatchBadge outcome={evaluationOf(i).match.outcome} /></div>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      <Modal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        title={L("Export approved invoices", "Freigegebene Rechnungen exportieren")}
        footer={<><Button variant="secondary" onClick={() => setExportOpen(false)}>{t("common.cancel")}</Button><Button onClick={doExport}><Download className="size-4" /> {L("Download CSV", "CSV herunterladen")}</Button></>}
      >
        <p className="text-sm text-slate-600 dark:text-slate-400">
          {L(`${approved.length} approved invoice(s) totalling`, `${approved.length} freigegebene Rechnung(en) über`)} <strong className="tabular text-slate-900 dark:text-white">{formatMoney(approved.reduce((s, i) => s + i.grossCents, 0))}</strong> {L("will be written to a CSV file (semicolon-separated, German number format) and marked as Exported. This is recorded in the audit log.", "werden in eine CSV-Datei (Semikolon, deutsches Zahlenformat) geschrieben und als exportiert markiert. Der Vorgang wird protokolliert.")}
        </p>
        <p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-500 dark:bg-slate-800/60">{L("The export prepares data for an ERP import. OPUS does not post entries or trigger payments.", "Der Export bereitet Daten für einen ERP-Import vor. OPUS bucht nicht und löst keine Zahlungen aus.")}</p>
      </Modal>
    </div>
  );
}
