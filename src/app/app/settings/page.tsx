"use client";
import { useState } from "react";
import { RotateCcw, Save } from "lucide-react";
import { Button, Card, CardHeader, Modal, PageHeader, Pill, inputCls } from "@/components/ui";
import { useToast } from "@/components/toast";
import { useStore } from "@/lib/store";
import { ROLE_LABEL, roleCan, type Action } from "@/lib/permissions";
import { centsToInput, parseUserMoney } from "@/lib/money";
import { RULESET_VERSION } from "@/lib/validation";
import type { Role } from "@/lib/types";

const MATRIX: { action: Action; label: string }[] = [
  { action: "upload", label: "Upload invoices" },
  { action: "correct", label: "Correct extracted data" },
  { action: "submit", label: "Send to approval" },
  { action: "approve", label: "Approve" },
  { action: "reject", label: "Reject / return" },
  { action: "export", label: "Export to ERP (CSV)" },
  { action: "settings", label: "Change settings" },
];

export default function SettingsPage() {
  const { state, check, updateSettings, resetDemo, users } = useStore();
  const toast = useToast();
  const s = state.settings;
  const [price, setPrice] = useState(String(s.priceTolerancePct));
  const [qty, setQty] = useState(String(s.qtyTolerancePct));
  const [threshold, setThreshold] = useState(centsToInput(s.secondApprovalThresholdCents).replace(".", ","));
  const [conf, setConf] = useState(String(Math.round(s.lowConfidenceThreshold * 100)));
  const [confirmReset, setConfirmReset] = useState(false);
  const allowed = check("settings");

  const save = () => {
    const p = Number(price.replace(",", "."));
    const qn = Number(qty.replace(",", "."));
    const c = Number(conf);
    const t = parseUserMoney(threshold);
    if (!(p >= 0 && p <= 20) || !(qn >= 0 && qn <= 20)) return toast("Tolerances must be between 0 and 20%.", "error");
    if (!(c >= 50 && c <= 99)) return toast("Confidence threshold must be between 50 and 99%.", "error");
    if (t === null || t <= 0) return toast("Enter a valid approval threshold.", "error");
    const r = updateSettings({ priceTolerancePct: p, qtyTolerancePct: qn, secondApprovalThresholdCents: t, lowConfidenceThreshold: c / 100 });
    toast(r.ok ? "Settings saved and logged." : r.reason ?? "Not allowed", r.ok ? "success" : "error");
  };

  return (
    <div className="animate-in">
      <PageHeader title="Settings" description="Business rules and access control for Musterwerk GmbH." />
      {!allowed.ok && (
        <div className="mb-4 rounded-xl border border-brand-200 bg-brand-50 p-4 text-sm text-brand-900 dark:border-brand-900/60 dark:bg-brand-500/10 dark:text-brand-200">
          Read-only: {allowed.reason} Switch to the Finance Manager or System Admin to make changes.
        </div>
      )}
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Matching & approval rules" subtitle={`Validation ruleset ${RULESET_VERSION}`} />
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="Price tolerance (±%)" value={price} onChange={setPrice} disabled={!allowed.ok} hint="Unit price deviation accepted without a mismatch." />
            <Field label="Quantity over-delivery (%)" value={qty} onChange={setQty} disabled={!allowed.ok} hint="0 = invoiced quantity may not exceed the PO." />
            <Field label="Finance Manager approval above (€)" value={threshold} onChange={setThreshold} disabled={!allowed.ok} hint="Gross amounts above this need the Finance Manager." />
            <Field label="Low-confidence threshold (%)" value={conf} onChange={setConf} disabled={!allowed.ok} hint="Extracted fields below this need human review." />
          </div>
          <div className="flex justify-end border-t border-slate-100 px-5 py-3 dark:border-slate-800">
            <Button onClick={save} disabled={!allowed.ok}><Save className="size-4" /> Save changes</Button>
          </div>
        </Card>

        <Card>
          <CardHeader title="Roles & permissions" subtitle="Least privilege, with separation of duties enforced on approval" />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-xs text-slate-500 dark:border-slate-800">
                  <th className="px-5 py-2.5 text-left font-medium">Permission</th>
                  {(["clerk", "approver", "manager", "admin"] as Role[]).map((r) => <th key={r} className="px-2 py-2.5 font-medium">{ROLE_LABEL[r]}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {MATRIX.map((m) => (
                  <tr key={m.action}>
                    <td className="px-5 py-2.5">{m.label}</td>
                    {(["clerk", "approver", "manager", "admin"] as Role[]).map((r) => (
                      <td key={r} className="px-2 py-2.5 text-center">{roleCan(r, m.action) ? <span className="text-emerald-600" aria-label="allowed">●</span> : <span className="text-slate-300 dark:text-slate-700" aria-label="not allowed">○</span>}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500 dark:border-slate-800">
            Demo users: {users.map((u) => `${u.name} (${ROLE_LABEL[u.role]})`).join(" · ")}
          </div>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title="Demo data" subtitle="Everything is stored only in this browser (localStorage)" />
          <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-2 text-xs">
              <Pill>{state.invoices.length} invoices</Pill>
              <Pill>{state.pos.length} purchase orders</Pill>
              <Pill>{state.suppliers.length} suppliers</Pill>
              <Pill>{state.audit.length} audit events</Pill>
            </div>
            <Button variant="secondary" onClick={() => setConfirmReset(true)}><RotateCcw className="size-4" /> Reset demo data</Button>
          </div>
        </Card>
      </div>

      <Modal
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title="Reset demo data?"
        footer={<><Button variant="secondary" onClick={() => setConfirmReset(false)}>Cancel</Button><Button variant="danger" onClick={() => { resetDemo(); setConfirmReset(false); toast("Demo data reset."); }}>Reset</Button></>}
      >
        <p className="text-sm text-slate-600 dark:text-slate-400">All uploads, decisions and audit events in this browser will be replaced with fresh synthetic data. In a real deployment, audit records could never be deleted like this.</p>
      </Modal>
    </div>
  );
}

function Field({ label, value, onChange, disabled, hint }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean; hint: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">{label}</span>
      <input value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} inputMode="decimal" className={`${inputCls} tabular disabled:opacity-60`} />
      <span className="mt-1 block text-xs text-slate-500">{hint}</span>
    </label>
  );
}
