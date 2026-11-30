"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ChevronDown, PackageCheck, PackageSearch, Search, Truck } from "lucide-react";
import { Button, Card, EmptyState, Modal, PageHeader, Pill, StatusBadge, cn, inputCls } from "@/components/ui";
import { useToast } from "@/components/toast";
import { useStore } from "@/lib/store";
import { useT } from "@/lib/i18n";
import { formatMoney, lineNet } from "@/lib/money";
import { formatDate } from "@/lib/format";
import { receivedQty } from "@/lib/matching";
import type { PurchaseOrder } from "@/lib/types";

export default function PurchaseOrdersPage() {
  const { state, check, postGoodsReceipt } = useStore();
  const { t } = useT();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [grFor, setGrFor] = useState<PurchaseOrder | null>(null);
  const [qty, setQty] = useState<Record<string, string>>({});
  const canPost = check("upload").ok;

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    return state.pos.filter((p) => !term || [p.number, p.supplierName, ...p.lines.map((l) => l.description)].some((x) => x.toLowerCase().includes(term)));
  }, [state.pos, q]);

  const openGr = (po: PurchaseOrder) => {
    const rec = receivedQty(po, state.receipts);
    setQty(Object.fromEntries(po.lines.map((l) => [l.sku, String(Math.max(0, l.quantity - (rec[l.sku] ?? 0)))])));
    setGrFor(po);
  };
  const submitGr = async () => {
    if (!grFor) return;
    const lines = grFor.lines.map((l) => ({ sku: l.sku, quantity: Number((qty[l.sku] ?? "0").replace(",", ".")) || 0 }));
    const r = await postGoodsReceipt(grFor.number, lines);
    if (!r.ok) return toast(r.reason ?? "Error", "error");
    toast(r.released?.length ? t("po.grPostedReleased", { gr: r.number!, ids: r.released.join(", ") }) : t("po.grPosted", { gr: r.number! }));
    setGrFor(null);
  };

  return (
    <div className="animate-in">
      <PageHeader title={t("po.title")} description={t("po.description")} />
      <Card>
        <div className="border-b border-slate-100 p-3 dark:border-slate-800">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("po.search")} className={cn(inputCls, "pl-9")} aria-label={t("po.search")} />
          </div>
        </div>
        {list.length === 0 ? (
          <EmptyState icon={<PackageSearch className="size-5" />} title={t("po.none")} text={t("common.tryOther")} />
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {list.map((p) => {
              const net = p.lines.reduce((s, l) => s + lineNet(l.quantity, l.unitPriceCents), 0);
              const linked = state.invoices.filter((i) => i.poNumber.toUpperCase() === p.number.toUpperCase());
              const rec = receivedQty(p, state.receipts);
              const fully = p.lines.every((l) => (rec[l.sku] ?? 0) >= l.quantity);
              const none = p.lines.every((l) => !(rec[l.sku] ?? 0));
              const grs = state.receipts.filter((r) => r.poNumber === p.number);
              const isOpen = open === p.number;
              return (
                <li key={p.number}>
                  <button onClick={() => setOpen(isOpen ? null : p.number)} aria-expanded={isOpen} className="flex w-full items-center gap-3 px-5 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{p.number}</p>
                      <p className="truncate text-sm text-slate-500">{p.supplierName} · {formatDate(p.orderDate)} · {p.buyer}</p>
                    </div>
                    <Pill tone={fully ? "green" : none ? "amber" : "blue"}>
                      <Truck className="size-3" /> {fully ? t("po.received") : none ? t("po.notReceived") : t("po.partial")}
                    </Pill>
                    <Pill tone={linked.length ? "blue" : "slate"}>{t("po.invoiceCount", { n: linked.length })}</Pill>
                    <span className="tabular hidden w-28 text-right text-sm font-medium sm:block">{formatMoney(net)}</span>
                    <ChevronDown className={cn("size-4 shrink-0 text-slate-400 transition", isOpen && "rotate-180")} />
                  </button>
                  {isOpen && (
                    <div className="animate-in space-y-4 bg-slate-50/60 px-5 py-4 dark:bg-slate-800/20">
                      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                        <table className="w-full text-sm">
                          <thead className="text-left text-xs text-slate-500">
                            <tr><th className="px-3 py-2">SKU</th><th className="px-3 py-2">{t("common.item")}</th><th className="px-3 py-2 text-right">{t("po.ordered")}</th><th className="px-3 py-2 text-right">{t("po.receivedQty")}</th><th className="px-3 py-2 text-right">{t("common.unitPrice")}</th><th className="px-3 py-2 text-right">{t("common.net")}</th></tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {p.lines.map((l) => (
                              <tr key={l.sku}>
                                <td className="px-3 py-2 font-mono text-xs">{l.sku}</td>
                                <td className="px-3 py-2">{l.description}</td>
                                <td className="tabular px-3 py-2 text-right">{l.quantity}</td>
                                <td className={cn("tabular px-3 py-2 text-right", (rec[l.sku] ?? 0) < l.quantity && "text-amber-700 dark:text-amber-400")}>{rec[l.sku] ?? 0}</td>
                                <td className="tabular px-3 py-2 text-right">{formatMoney(l.unitPriceCents)}</td>
                                <td className="tabular px-3 py-2 text-right">{formatMoney(lineNet(l.quantity, l.unitPriceCents))}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="text-slate-500">{t("po.receipts")}:</span>
                        {grs.length === 0 ? <span className="text-slate-500">—</span> : grs.map((g) => <Pill key={g.number}>{g.number} · {formatDate(g.date)}</Pill>)}
                        {canPost && !fully && (
                          <Button size="sm" className="ml-auto" onClick={() => openGr(p)}><PackageCheck className="size-3.5" /> {t("po.postGr")}</Button>
                        )}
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

      <Modal
        open={!!grFor}
        onClose={() => setGrFor(null)}
        title={grFor ? t("po.grTitle", { po: grFor.number }) : ""}
        footer={<><Button variant="secondary" onClick={() => setGrFor(null)}>{t("common.cancel")}</Button><Button onClick={submitGr}><PackageCheck className="size-4" /> {t("po.postGr")}</Button></>}
      >
        <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">{t("po.grHint")}</p>
        <div className="space-y-2">
          {grFor?.lines.map((l) => (
            <label key={l.sku} className="flex items-center gap-3 text-sm">
              <span className="min-w-0 flex-1 truncate">{l.description} <span className="text-xs text-slate-400">({l.sku})</span></span>
              <input value={qty[l.sku] ?? ""} onChange={(e) => setQty({ ...qty, [l.sku]: e.target.value })} inputMode="decimal" className={cn(inputCls, "tabular w-24 text-right")} aria-label={l.description} />
            </label>
          ))}
        </div>
      </Modal>
    </div>
  );
}
