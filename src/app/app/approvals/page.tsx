"use client";
import Link from "next/link";
import { CheckCircle2, ChevronRight, Lock, ShieldAlert } from "lucide-react";
import { Card, EmptyState, PageHeader, Pill } from "@/components/ui";
import { MatchBadge } from "@/components/match-badge";
import { useStore, userName } from "@/lib/store";
import { formatMoney } from "@/lib/money";
import { formatDate, relativeTime } from "@/lib/format";
import { ROLE_LABEL } from "@/lib/permissions";

export default function ApprovalsPage() {
  const { state, user, check, evaluationOf } = useStore();
  const queue = state.invoices
    .filter((i) => i.status === "awaiting_approval")
    .sort((a, b) => (a.dueDate || "9").localeCompare(b.dueDate || "9"));
  const isApprover = user.role === "approver" || user.role === "manager";
  const total = queue.reduce((s, i) => s + i.grossCents, 0);

  return (
    <div className="animate-in">
      <PageHeader title="Approvals" description={`${queue.length} invoice(s) · ${formatMoney(total)} awaiting a decision, sorted by due date.`} />

      {!isApprover && (
        <div className="mb-4 flex items-start gap-3 rounded-xl border border-brand-200 bg-brand-50 p-4 text-sm text-brand-900 dark:border-brand-900/60 dark:bg-brand-500/10 dark:text-brand-200">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" />
          <p>You are acting as <strong>{ROLE_LABEL[user.role]}</strong>, so you can view this queue but not decide. Switch to <strong>Jonas Weber (Approver)</strong> or <strong>Miriam Koch (Finance Manager)</strong> at the top right.</p>
        </div>
      )}

      <Card>
        {queue.length === 0 ? (
          <EmptyState icon={<CheckCircle2 className="size-5" />} title="Queue is empty" text="No invoices are waiting for approval. Nice work." />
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
                        {overLimit && <Pill tone="amber">Finance Manager required</Pill>}
                        {i.varianceAccepted && <Pill tone="amber">Justified deviation</Pill>}
                      </div>
                      <p className="mt-0.5 text-sm text-slate-500">
                        {i.id} · {i.number} · {i.poNumber || "no PO"} · submitted {relativeTime(i.varianceAccepted?.at ?? i.receivedAt)}
                        {i.varianceAccepted && <> by {userName(i.varianceAccepted.by)}</>}
                      </p>
                      {isApprover && !d.ok && <p className="mt-1 flex items-center gap-1 text-xs text-slate-500"><Lock className="size-3" /> {d.reason}</p>}
                    </div>
                    <div className="flex items-center gap-4 sm:text-right">
                      <div>
                        <p className="tabular font-semibold">{formatMoney(i.grossCents, i.currency)}</p>
                        <p className={`text-xs ${overdue ? "font-medium text-rose-600" : "text-slate-500"}`}>due {formatDate(i.dueDate)}</p>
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
