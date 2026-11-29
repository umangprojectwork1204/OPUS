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
import type { Invoice } from "@/lib/types";

const TABS = [
  { key: "all", label: "All" },
  { key: "open", label: "Needs review" },
  { key: "awaiting_approval", label: "Awaiting approval" },
  { key: "approved", label: "Approved" },
  { key: "exported", label: "Exported" },
  { key: "rejected", label: "Rejected" },
];

function matches(inv: Invoice, tab: string) {
  if (tab === "all") return true;
  if (tab === "open") return inv.status === "exception" || inv.status === "returned";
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
  const toast = useToast();
  const params = useSearchParams();
  const router = useRouter();
  const statusParam = params.get("status") ?? "all";
  const tab = statusParam === "exception" || statusParam === "returned" ? "open" : statusParam;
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

  const doExport = () => {
    const res = exportApproved(approved.map((i) => i.id));
    if (!res.ok || !res.csv) return toast(res.reason ?? "Export failed", "error");
    const blob = new Blob(["﻿" + res.csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `opus-export-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    setExportOpen(false);
    toast(`${approved.length} invoice(s) exported to CSV.`);
  };

  const setTab = (k: string) => router.replace(k === "all" ? "/app/invoices/" : `/app/invoices/?status=${k}`);

  return (
    <div className="animate-in">
      <PageHeader
        title="Invoices"
        description="All incoming invoices with their processing outcome."
        actions={
          <>
            <Button variant="secondary" onClick={() => setExportOpen(true)} disabled={!approved.length || !canExport.ok} title={canExport.reason}>
              <Download className="size-4" /> Export approved ({approved.length})
            </Button>
            <LinkButton href="/app/upload/"><Upload className="size-4" /> Upload</LinkButton>
          </>
        }
      />

      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-3 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800">
          <div className="-mx-1 flex gap-1 overflow-x-auto px-1" role="tablist">
            {TABS.map((t) => {
              const n = state.invoices.filter((i) => matches(i, t.key)).length;
              return (
                <button
                  key={t.key}
                  role="tab"
                  aria-selected={tab === t.key}
                  onClick={() => setTab(t.key)}
                  className={cn(
                    "flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium",
                    tab === t.key ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900" : "text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800",
                  )}
                >
                  {t.label}
                  <span className={cn("tabular text-xs", tab === t.key ? "opacity-70" : "text-slate-400")}>{n}</span>
                </button>
              );
            })}
          </div>
          <div className="relative lg:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search number, supplier, PO…" className={cn(inputCls, "pl-9")} aria-label="Search invoices" />
          </div>
        </div>

        {list.length === 0 ? (
          <EmptyState icon={<Inbox className="size-5" />} title="No invoices here" text={q ? `Nothing matches “${q}”.` : "There are no invoices with this status."} />
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-left text-xs font-medium uppercase tracking-wide text-slate-500 dark:border-slate-800">
                    <th className="px-5 py-3">Invoice</th>
                    <th className="px-3 py-3">Supplier</th>
                    <th className="px-3 py-3">Issued</th>
                    <th className="px-3 py-3 text-right">Gross</th>
                    <th className="px-3 py-3">PO match</th>
                    <th className="px-3 py-3">Checks</th>
                    <th className="px-5 py-3">Status</th>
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
                              <span className="block text-xs text-slate-500">{i.number || "—"} · {relativeTime(i.receivedAt)}</span>
                            </span>
                          </Link>
                        </td>
                        <td className="max-w-56 truncate px-3 py-3">{i.supplierName || <span className="text-slate-400">Unknown</span>}</td>
                        <td className="tabular px-3 py-3 text-slate-600 dark:text-slate-400">{formatDate(i.issueDate)}</td>
                        <td className="tabular px-3 py-3 text-right font-medium">{formatMoney(i.grossCents, i.currency)}</td>
                        <td className="px-3 py-3"><MatchBadge outcome={ev.match.outcome} /></td>
                        <td className="px-3 py-3 text-xs">
                          {ev.errors ? <span className="text-rose-600 dark:text-rose-400">{ev.errors} error{ev.errors > 1 && "s"}</span> : ev.warnings ? <span className="text-amber-600 dark:text-amber-400">{ev.warnings} warning{ev.warnings > 1 && "s"}</span> : <span className="text-emerald-600 dark:text-emerald-400">All passed</span>}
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
                    <p className="mt-0.5 truncate text-sm text-slate-500">{i.supplierName || "Unknown supplier"}</p>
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
        title="Export approved invoices"
        footer={<><Button variant="secondary" onClick={() => setExportOpen(false)}>Cancel</Button><Button onClick={doExport}><Download className="size-4" /> Download CSV</Button></>}
      >
        <p className="text-sm text-slate-600 dark:text-slate-400">
          {approved.length} approved invoice(s) totalling <strong className="tabular text-slate-900 dark:text-white">{formatMoney(approved.reduce((s, i) => s + i.grossCents, 0))}</strong> will be written to a CSV file (semicolon-separated, German number format) and marked as <em>Exported</em>. This is recorded in the audit log.
        </p>
        <p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-500 dark:bg-slate-800/60">The export prepares data for an ERP import. OPUS does not post entries or trigger payments.</p>
      </Modal>
    </div>
  );
}
