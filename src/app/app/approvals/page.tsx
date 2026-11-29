"use client";
import Link from "next/link";
import { CheckCircle2, ChevronRight, Lock, ShieldAlert } from "lucide-react";
import { Card, EmptyState, PageHeader, Pill } from "@/components/ui";
import { MatchBadge } from "@/components/match-badge";
import { useStore, userName } from "@/lib/store";
import { formatMoney } from "@/lib/money";
import { formatDate, relativeTime } from "@/lib/format";
import { useT } from "@/lib/i18n";

export default function ApprovalsPage() {
  const { state, user, check, evaluationOf } = useStore();
  const { t, L, locale } = useT();
  const queue = state.invoices
    .filter((i) => i.status === "awaiting_approval")
    .sort((a, b) => (a.dueDate || "9").localeCompare(b.dueDate || "9"));
  const isApprover = user.role === "approver" || user.role === "manager";
  const total = queue.reduce((s, i) => s + i.grossCents, 0);

  return (
    <div className="animate-in">
      <PageHeader title={t("nav.approvals")} description={L(`${queue.length} invoice(s) · ${formatMoney(total)} awaiting a decision, sorted by due date.`, `${queue.length} Rechnung(en) · ${formatMoney(total)} warten auf Entscheidung, sortiert nach Fälligkeit.`)} />

      {!isApprover && (
        <div className="mb-4 flex items-start gap-3 rounded-xl border border-brand-200 bg-brand-50 p-4 text-sm text-brand-900 dark:border-brand-900/60 dark:bg-brand-500/10 dark:text-brand-200">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" />
          <p>{L("You are acting as", "Sie handeln als")} <strong>{t(`role.${user.role}`)}</strong>{L(", so you can view this queue but not decide. Switch to Jonas Weber (Approver) or Miriam Koch (Finance Manager) at the top right.", " und können diese Liste sehen, aber nicht entscheiden. Wechseln Sie oben rechts zu Jonas Weber (Freigeber) oder Miriam Koch (Leitung Finanzen).")}</p>
        </div>
      )}

      <Card>
        {queue.length === 0 ? (
          <EmptyState icon={<CheckCircle2 className="size-5" />} title={L("Queue is empty", "Keine offenen Freigaben")} text={L("No invoices are waiting for approval.", "Keine Rechnung wartet auf Freigabe.")} />
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {queue.map((i) => {
              const d = check("approve", i);
              const ev = evaluationOf(i);
              const overLimit = i.grossCents > state.settings.secondApprovalThresholdCents;
              const overdue = i.dueDate && i.dueDate < new Date().toISOString().slice(0, 10);
              return (
                <li key={i.id}>
                  <Link href={`/app/invoice/?id=${i.id}`} className="group flex flex-col gap-3 px-5 py-4 hover:bg-slate-50 sm:flex-row sm:items-center dark:hover:bg-slate-800/40">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium group-hover:text-brand-600 dark:group-hover:text-brand-400">{i.supplierName}</span>
                        <MatchBadge outcome={ev.match.outcome} />
                        {overLimit && <Pill tone="amber">{L("Finance Manager required", "Leitung Finanzen erforderlich")}</Pill>}
                        {i.varianceAccepted && <Pill tone="amber">{L("Justified deviation", "Begründete Abweichung")}</Pill>}
                      </div>
                      <p className="mt-0.5 text-sm text-slate-500">
                        {i.id} · {i.number} · {i.poNumber || t("match.no_po_reference")} · {relativeTime(i.varianceAccepted?.at ?? i.receivedAt, Date.now(), locale)}
                        {i.varianceAccepted && <> · {userName(i.varianceAccepted.by)}</>}
                      </p>
                      {isApprover && !d.ok && <p className="mt-1 flex items-center gap-1 text-xs text-slate-500"><Lock className="size-3" /> {d.reason}</p>}
                    </div>
                    <div className="flex items-center gap-4 sm:text-right">
                      <div>
                        <p className="tabular font-semibold">{formatMoney(i.grossCents, i.currency)}</p>
                        <p className={`text-xs ${overdue ? "font-medium text-rose-600" : "text-slate-500"}`}>{L("due", "fällig")} {formatDate(i.dueDate)}</p>
                      </div>
                      <ChevronRight className="size-4 text-slate-300 group-hover:text-slate-500" />
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
