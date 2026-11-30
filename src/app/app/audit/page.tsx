"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Download, Search, ShieldAlert, ShieldCheck } from "lucide-react";
import { Button, Card, PageHeader, Pill, cn, inputCls } from "@/components/ui";
import { useStore, verifyAuditChain } from "@/lib/store";
import { formatDateTime } from "@/lib/format";
import { useT } from "@/lib/i18n";

const PAGE = 50;

export default function AuditPage() {
  const { state, mode, auditChain } = useStore();
  const { t, L } = useT();
  const [q, setQ] = useState("");
  const [type, setType] = useState("all");
  const [limit, setLimit] = useState(PAGE);
  const local = useMemo(() => (mode === "demo" ? verifyAuditChain(state.audit) : null), [state.audit, mode]);
  const chain = mode === "live" ? auditChain : local;
  const types = useMemo(() => [...new Set(state.audit.map((e) => e.action.split(".")[0]))].sort(), [state.audit]);

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return [...state.audit]
      .reverse()
      .filter((e) => type === "all" || e.action.startsWith(type + "."))
      .filter((e) => !t || [e.actorName, e.action, e.detail, e.invoiceId ?? ""].some((x) => x.toLowerCase().includes(t)));
  }, [state.audit, q, type]);

  const download = () => {
    const blob = new Blob([JSON.stringify(state.audit, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `opus-audit-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="animate-in">
      <PageHeader
        title={t("nav.audit")}
        description={L("Append-only record of every upload, correction, decision, export and setting change.", "Unveränderbares Protokoll aller Uploads, Korrekturen, Entscheidungen, Exporte und Einstellungsänderungen.")}
        actions={<Button variant="secondary" onClick={download}><Download className="size-4" /> {L("Export JSON", "JSON exportieren")}</Button>}
      />

      {!chain ? (
        <div className="mb-4 rounded-xl border border-brand-200 bg-brand-50 p-4 text-sm text-brand-900 dark:border-brand-900/60 dark:bg-brand-500/10 dark:text-brand-200">
          {L("Your role sees the history of invoices only. The full audit log and its verification are available to finance managers, administrators and auditors.", "Ihre Rolle sieht nur den Verlauf der Rechnungen. Das vollständige Protokoll und seine Prüfung sind für Leitung Finanzen, Administration und Revision verfügbar.")}
        </div>
      ) : (
      <div className={cn("mb-4 flex items-start gap-3 rounded-xl border p-4 text-sm", chain.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-500/10 dark:text-emerald-200" : "border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900/50 dark:bg-rose-500/10 dark:text-rose-200")}>
        {chain.ok ? <ShieldCheck className="mt-0.5 size-4 shrink-0" /> : <ShieldAlert className="mt-0.5 size-4 shrink-0" />}
        <p>
          {chain.ok ? <><strong>{L("Hash chain verified.", "Hash-Kette geprüft.")}</strong> {L(`All ${state.audit.length} events link to their predecessor, so no entry has been altered or removed.`, `Alle ${state.audit.length} Ereignisse sind mit ihrem Vorgänger verkettet – kein Eintrag wurde verändert oder entfernt.`)}</> : <><strong>{L(`Hash chain broken at event #${chain.brokenAtSeq}.`, `Hash-Kette bei Ereignis #${chain.brokenAtSeq} unterbrochen.`)}</strong></>}
          <span className="mt-0.5 block text-xs opacity-75">{mode === "live" ? L(`Verified on the server: SHA-256 chain over ${auditChain?.events ?? 0} events; the database grants no UPDATE/DELETE on the log.`, `Serverseitig geprüft: SHA-256-Kette über ${auditChain?.events ?? 0} Ereignisse; die Datenbank erlaubt kein UPDATE/DELETE im Protokoll.`) : L("The browser demo uses a lightweight hash; the backend uses SHA-256 and an append-only database table.", "Die Browser-Demo nutzt einen einfachen Hash; das Backend nutzt SHA-256 und eine nur anfügbare Datenbanktabelle.")}</span>
        </p>
      </div>
      )}

      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-3 sm:flex-row dark:border-slate-800">
          <div className="relative flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={L("Search actor, invoice, detail…", "Person, Rechnung, Detail suchen…")} className={cn(inputCls, "pl-9")} aria-label={L("Search audit log", "Protokoll durchsuchen")} />
          </div>
          <select value={type} onChange={(e) => setType(e.target.value)} className={cn(inputCls, "sm:w-48")} aria-label={L("Event type", "Ereignistyp")}>
            <option value="all">{L("All event types", "Alle Ereignistypen")}</option>
            {types.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-left text-xs font-medium uppercase tracking-wide text-slate-500 dark:border-slate-800">
                <th className="px-5 py-3">#</th><th className="px-3 py-3">{L("Time", "Zeit")}</th><th className="px-3 py-3">{L("Actor", "Person")}</th><th className="px-3 py-3">{L("Event", "Ereignis")}</th><th className="px-3 py-3">Detail</th><th className="px-5 py-3">Hash</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {list.slice(0, limit).map((e) => (
                <tr key={e.id} className="align-top">
                  <td className="tabular px-5 py-2.5 text-slate-400">{e.seq}</td>
                  <td className="tabular whitespace-nowrap px-3 py-2.5 text-slate-600 dark:text-slate-400">{formatDateTime(e.at)}</td>
                  <td className="whitespace-nowrap px-3 py-2.5">{e.actorName}</td>
                  <td className="whitespace-nowrap px-3 py-2.5"><Pill tone={e.action.includes("reject") || e.action.includes("rejected") ? "red" : e.action.includes("approved") ? "green" : e.action.includes("exception") || e.action.includes("corrected") ? "amber" : "slate"}>{e.action}</Pill></td>
                  <td className="min-w-72 px-3 py-2.5 text-slate-600 dark:text-slate-400">
                    {e.invoiceId && <Link href={`/app/invoice/?id=${e.invoiceId}`} className="mr-1.5 font-medium text-brand-600 hover:underline dark:text-brand-400">{e.invoiceId}</Link>}
                    {e.detail}
                  </td>
                  <td className="px-5 py-2.5 font-mono text-[11px] text-slate-400">{e.hash}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {list.length > limit && (
          <div className="border-t border-slate-100 p-3 text-center dark:border-slate-800">
            <Button variant="ghost" size="sm" onClick={() => setLimit((l) => l + PAGE)}>{L("Show more", "Mehr anzeigen")} ({list.length - limit})</Button>
          </div>
        )}
      </Card>
    </div>
  );
}
