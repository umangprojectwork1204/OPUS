"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, CheckCircle2, Clock, FileText, Gauge, Upload, Zap } from "lucide-react";
import { Card, CardHeader, LinkButton, PageHeader, STATUS_META, StatusBadge } from "@/components/ui";
import { useStore, userName } from "@/lib/store";
import { formatMoney } from "@/lib/money";
import { isoDay, relativeTime } from "@/lib/format";
import type { InvoiceStatus } from "@/lib/types";

export default function Dashboard() {
  const { state, user, evaluationOf } = useStore();
  const inv = state.invoices;

  const kpi = useMemo(() => {
    const routedIds = new Set(state.audit.filter((e) => e.action === "invoice.routed").map((e) => e.invoiceId));
    const touchless = inv.length ? Math.round((inv.filter((i) => routedIds.has(i.id)).length / inv.length) * 100) : 0;
    const decided = inv.filter((i) => i.decidedAt && i.status !== "rejected");
    const avgHours = decided.length
      ? decided.reduce((s, i) => s + (new Date(i.decidedAt!).getTime() - new Date(i.receivedAt).getTime()) / 3600_000, 0) / decided.length
      : 0;
    const approvedValue = inv.filter((i) => i.status === "approved" || i.status === "exported").reduce((s, i) => s + i.grossCents, 0);
    return {
      review: inv.filter((i) => i.status === "exception" || i.status === "returned").length,
      approval: inv.filter((i) => i.status === "awaiting_approval").length,
      touchless,
      avgHours,
      approvedValue,
      routedIds,
    };
  }, [inv, state.audit]);

  const days = useMemo(() => {
    const out: { day: string; label: string; clean: number; exception: number }[] = [];
    for (let d = 13; d >= 0; d--) {
      const date = new Date();
      date.setDate(date.getDate() - d);
      const key = isoDay(date);
      const todays = inv.filter((i) => isoDay(new Date(i.receivedAt)) === key);
      out.push({
        day: key,
        label: new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short" }).format(date),
        clean: todays.filter((i) => kpi.routedIds.has(i.id)).length,
        exception: todays.filter((i) => !kpi.routedIds.has(i.id)).length,
      });
    }
    return out;
  }, [inv, kpi.routedIds]);

  const reasons = useMemo(() => {
    const m = new Map<string, number>();
    inv.filter((i) => i.status === "exception" || i.status === "returned").forEach((i) =>
      evaluationOf(i).reasons.forEach((r) => m.set(r, (m.get(r) ?? 0) + 1)),
    );
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [inv, evaluationOf]);

  const byStatus = (Object.keys(STATUS_META) as InvoiceStatus[]).map((s) => ({ s, n: inv.filter((i) => i.status === s).length }));
  const recent = [...state.audit].reverse().filter((e) => e.action !== "session.switched").slice(0, 7);

  const focus =
    user.role === "clerk"
      ? { n: kpi.review, text: "invoices need your review", href: "/app/invoices/?status=open", cta: "Open review queue" }
      : user.role === "approver" || user.role === "manager"
        ? { n: kpi.approval, text: "invoices are waiting for approval", href: "/app/approvals/", cta: "Go to approvals" }
        : { n: state.audit.length, text: "audit events recorded", href: "/app/audit/", cta: "Open audit log" };

  return (
    <div className="animate-in">
      <PageHeader
        title={`Good ${greeting()}, ${user.name.split(" ")[0]}`}
        description="Overview of incoming invoices for Musterwerk GmbH over the last 14 days."
        actions={<LinkButton href="/app/upload/"><Upload className="size-4" /> Upload invoices</LinkButton>}
      />

      <Card className="mb-6 overflow-hidden">
        <div className="flex flex-col gap-4 bg-gradient-to-r from-brand-600 to-brand-800 px-6 py-5 text-white sm:flex-row sm:items-center sm:justify-between">
          <p className="text-lg"><span className="tabular text-3xl font-semibold">{focus.n}</span> <span className="text-brand-100">{focus.text}</span></p>
          <Link href={focus.href} className="inline-flex h-10 items-center gap-2 self-start rounded-lg bg-white px-4 text-sm font-medium text-brand-700 hover:bg-brand-50 sm:self-auto">
            {focus.cta} <ArrowRight className="size-4" />
          </Link>
        </div>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi icon={AlertTriangle} label="Needs review" value={String(kpi.review)} hint="Exceptions and returned invoices" href="/app/invoices/?status=open" />
        <Kpi icon={Clock} label="Awaiting approval" value={String(kpi.approval)} hint="Ready for a decision" href="/app/approvals/" />
        <Kpi icon={Zap} label="Straight-through rate" value={`${kpi.touchless}%`} hint="Passed all checks automatically" />
        <Kpi icon={Gauge} label="Avg. time to decision" value={`${kpi.avgHours.toFixed(1)} h`} hint={`${formatMoney(kpi.approvedValue)} approved`} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Invoices received" subtitle="Per day, by processing outcome" />
          <VolumeChart days={days} />
        </Card>
        <Card>
          <CardHeader title="Top exception reasons" subtitle="Open invoices only" />
          <div className="space-y-3 p-5">
            {reasons.length === 0 && <p className="py-6 text-center text-sm text-slate-500">No open exceptions 🎉</p>}
            {reasons.map(([r, n]) => (
              <div key={r}>
                <div className="flex justify-between text-sm"><span>{r}</span><span className="tabular font-medium">{n}</span></div>
                <div className="mt-1.5 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800">
                  <div className="h-1.5 rounded-full bg-amber-500" style={{ width: `${(n / reasons[0][1]) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card>
          <CardHeader title="Pipeline" subtitle="Current status of all invoices" />
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {byStatus.map(({ s, n }) => (
              <li key={s}>
                <Link href={`/app/invoices/?status=${s}`} className="flex items-center justify-between px-5 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <StatusBadge status={s} />
                  <span className="tabular text-sm font-medium">{n}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader title="Recent activity" action={<Link href="/app/audit/" className="text-xs font-medium text-brand-600 hover:underline dark:text-brand-400">View audit log</Link>} />
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {recent.map((e) => (
              <li key={e.id} className="flex items-start gap-3 px-5 py-3">
                <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-500 dark:bg-slate-800">
                  {e.action.includes("approved") ? <CheckCircle2 className="size-3.5 text-emerald-600" /> : e.action.includes("exception") ? <AlertTriangle className="size-3.5 text-amber-600" /> : <FileText className="size-3.5" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">
                    <span className="font-medium">{userName(e.actorId)}</span>{" "}
                    <span className="text-slate-500">{e.action.replace(".", " ")}</span>{" "}
                    {e.invoiceId && <Link className="font-medium text-brand-600 hover:underline dark:text-brand-400" href={`/app/invoice/?id=${e.invoiceId}`}>{e.invoiceId}</Link>}
                  </p>
                  <p className="truncate text-xs text-slate-500">{e.detail}</p>
                </div>
                <span className="shrink-0 text-xs text-slate-400">{relativeTime(e.at)}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "morning" : h < 18 ? "afternoon" : "evening";
}

function Kpi({ icon: Icon, label, value, hint, href }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string; hint: string; href?: string }) {
  const body = (
    <Card className="h-full p-5 transition hover:shadow-md">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-500 dark:text-slate-400">{label}</p>
        <Icon className="size-4 text-slate-400" />
      </div>
      <p className="tabular mt-2 text-3xl font-semibold tracking-tight">{value}</p>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</p>
    </Card>
  );
  return href ? <Link href={href} className="block rounded-2xl">{body}</Link> : body;
}

function VolumeChart({ days }: { days: { day: string; label: string; clean: number; exception: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(4, ...days.map((d) => d.clean + d.exception));
  const H = 180;
  const ticks = [0, Math.ceil(max / 2), max];
  return (
    <div className="p-5">
      <div className="mb-4 flex gap-4 text-xs text-slate-600 dark:text-slate-400">
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-brand-500" /> Straight-through</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-amber-400" /> Routed to review</span>
      </div>
      <div className="relative flex gap-2">
        <div className="tabular flex flex-col justify-between pb-6 text-right text-[11px] text-slate-400" style={{ height: H + 24 }}>
          {[...ticks].reverse().map((t) => <span key={t}>{t}</span>)}
        </div>
        <div className="relative flex-1">
          <div className="absolute inset-x-0 top-0 flex flex-col justify-between" style={{ height: H }} aria-hidden>
            {ticks.map((t) => <div key={t} className="border-t border-slate-100 dark:border-slate-800" />)}
          </div>
          <div className="relative flex items-end gap-1.5 sm:gap-2" style={{ height: H }} role="img" aria-label="Invoices received per day">
            {days.map((d, i) => {
              const ch = (d.clean / max) * H;
              const eh = (d.exception / max) * H;
              return (
                <div key={d.day} className="relative flex h-full flex-1 flex-col justify-end" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                  {hover === i && (
                    <div className="absolute bottom-full left-1/2 z-10 mb-2 w-40 -translate-x-1/2 rounded-lg border border-slate-200 bg-white p-2.5 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-800">
                      <p className="font-medium">{d.label}</p>
                      <p className="mt-1 flex justify-between"><span className="text-slate-500">Straight-through</span><span className="tabular">{d.clean}</span></p>
                      <p className="flex justify-between"><span className="text-slate-500">Routed to review</span><span className="tabular">{d.exception}</span></p>
                    </div>
                  )}
                  <div className={`flex flex-col justify-end gap-[2px] transition-opacity ${hover !== null && hover !== i ? "opacity-50" : ""}`}>
                    {d.exception > 0 && <div className="rounded-t-[4px] bg-amber-400" style={{ height: eh - 1 }} />}
                    {d.clean > 0 && <div className={`bg-brand-500 ${d.exception ? "" : "rounded-t-[4px]"}`} style={{ height: ch - (d.exception ? 1 : 0) }} />}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-2 flex gap-1.5 sm:gap-2">
            {days.map((d, i) => (
              <span key={d.day} className="flex-1 text-center text-[10px] text-slate-400">{i % 2 === 1 ? "" : d.label}</span>
            ))}
          </div>
        </div>
      </div>
      <table className="sr-only">
        <caption>Invoices received per day</caption>
        <thead><tr><th>Day</th><th>Straight-through</th><th>Routed to review</th></tr></thead>
        <tbody>{days.map((d) => <tr key={d.day}><td>{d.label}</td><td>{d.clean}</td><td>{d.exception}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
