"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ChevronDown, PackageSearch, Search } from "lucide-react";
import { Card, EmptyState, PageHeader, Pill, StatusBadge, cn, inputCls } from "@/components/ui";
import { useStore } from "@/lib/store";
import { formatMoney, lineNet } from "@/lib/money";
import { formatDate } from "@/lib/format";

export default function PurchaseOrdersPage() {
  const { state } = useStore();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return state.pos.filter((p) => !t || [p.number, p.supplierName, ...p.lines.map((l) => l.description)].some((x) => x.toLowerCase().includes(t)));
  }, [state.pos, q]);

  return (
    <div className="animate-in">
      <PageHeader title="Purchase orders" description="Mock PO register used for two-way matching. In production this would be synced from the ERP." />
      <Card>
        <div className="border-b border-slate-100 p-3 dark:border-slate-800">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search PO, supplier, item…" className={cn(inputCls, "pl-9")} aria-label="Search purchase orders" />
          </div>
        </div>
        {list.length === 0 ? (
          <EmptyState icon={<PackageSearch className="size-5" />} title="No purchase orders found" text="Try a different search term." />
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {list.map((p) => {
              const net = p.lines.reduce((s, l) => s + lineNet(l.quantity, l.unitPriceCents), 0);
              const linked = state.invoices.filter((i) => i.poNumber.toUpperCase() === p.number.toUpperCase());
              const isOpen = open === p.number;
              return (
                <li key={p.number}>
                  <button onClick={() => setOpen(isOpen ? null : p.number)} aria-expanded={isOpen} className="flex w-full items-center gap-4 px-5 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{p.number}</p>
                      <p className="truncate text-sm text-slate-500">{p.supplierName} · {formatDate(p.orderDate)} · {p.buyer}</p>
                    </div>
                    <Pill tone={linked.length ? "blue" : "slate"}>{linked.length} invoice{linked.length === 1 ? "" : "s"}</Pill>
                    <span className="tabular hidden w-28 text-right text-sm font-medium sm:block">{formatMoney(net)}</span>
                    <ChevronDown className={cn("size-4 text-slate-400 transition", isOpen && "rotate-180")} />
                  </button>
                  {isOpen && (
                    <div className="animate-in space-y-4 bg-slate-50/60 px-5 py-4 dark:bg-slate-800/20">
                      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                        <table className="w-full text-sm">
                          <thead className="text-left text-xs text-slate-500"><tr><th className="px-3 py-2">SKU</th><th className="px-3 py-2">Item</th><th className="px-3 py-2 text-right">Qty</th><th className="px-3 py-2 text-right">Unit price</th><th className="px-3 py-2 text-right">Net</th></tr></thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {p.lines.map((l) => (
                              <tr key={l.sku}><td className="px-3 py-2 font-mono text-xs">{l.sku}</td><td className="px-3 py-2">{l.description}</td><td className="tabular px-3 py-2 text-right">{l.quantity}</td><td className="tabular px-3 py-2 text-right">{formatMoney(l.unitPriceCents)}</td><td className="tabular px-3 py-2 text-right">{formatMoney(lineNet(l.quantity, l.unitPriceCents))}</td></tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      {linked.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {linked.map((i) => (
                            <Link key={i.id} href={`/app/invoice/?id=${i.id}`} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm hover:border-brand-300 dark:border-slate-700 dark:bg-slate-900">
                              {i.id} <StatusBadge status={i.status} />
                            </Link>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
