"use client";
import { useState } from "react";
import { RotateCcw, Save } from "lucide-react";
import { Button, Card, CardHeader, Modal, PageHeader, Pill, inputCls } from "@/components/ui";
import { useToast } from "@/components/toast";
import { useStore } from "@/lib/store";
import { roleCan, type Action } from "@/lib/permissions";
import { centsToInput, parseUserMoney } from "@/lib/money";
import { RULESET_VERSION } from "@/lib/validation";
import { useT } from "@/lib/i18n";
import type { Role } from "@/lib/types";

const MATRIX: { action: Action; en: string; de: string }[] = [
  { action: "upload", en: "Upload invoices, post goods receipts", de: "Rechnungen hochladen, Wareneingänge buchen" },
  { action: "correct", en: "Correct extracted data", de: "Erfasste Daten korrigieren" },
  { action: "submit", en: "Send to approval", de: "Zur Freigabe senden" },
  { action: "approve", en: "Approve", de: "Freigeben" },
  { action: "reject", en: "Reject / return", de: "Ablehnen / zurückgeben" },
  { action: "export", en: "Export to ERP (CSV)", de: "Export ins ERP (CSV)" },
  { action: "settings", en: "Change settings", de: "Einstellungen ändern" },
];
const ROLES: Role[] = ["clerk", "approver", "manager", "admin", "auditor"];

export default function SettingsPage() {
  const { state, check, updateSettings, resetDemo, users, mode } = useStore();
  const { t, L } = useT();
  const toast = useToast();
  const s = state.settings;
  const [price, setPrice] = useState(String(s.priceTolerancePct));
  const [qty, setQty] = useState(String(s.qtyTolerancePct));
  const [threshold, setThreshold] = useState(centsToInput(s.secondApprovalThresholdCents).replace(".", ","));
  const [conf, setConf] = useState(String(Math.round(s.lowConfidenceThreshold * 100)));
  const [gr, setGr] = useState(s.requireGoodsReceipt);
  const [confirmReset, setConfirmReset] = useState(false);
  const allowed = check("settings");

  const save = async () => {
    const p = Number(price.replace(",", "."));
    const qn = Number(qty.replace(",", "."));
    const c = Number(conf);
    const th = parseUserMoney(threshold);
    if (!(p >= 0 && p <= 20) || !(qn >= 0 && qn <= 20)) return toast(L("Tolerances must be between 0 and 20%.", "Toleranzen müssen zwischen 0 und 20 % liegen."), "error");
    if (!(c >= 50 && c <= 99)) return toast(L("Confidence threshold must be between 50 and 99%.", "Schwelle muss zwischen 50 und 99 % liegen."), "error");
    if (th === null || th <= 0) return toast(L("Enter a valid approval threshold.", "Gültige Freigabegrenze eingeben."), "error");
    const r = await updateSettings({ priceTolerancePct: p, qtyTolerancePct: qn, secondApprovalThresholdCents: th, lowConfidenceThreshold: c / 100, requireGoodsReceipt: gr });
    toast(r.ok ? L("Settings saved and logged.", "Einstellungen gespeichert und protokolliert.") : r.reason ?? "Error", r.ok ? "success" : "error");
  };

  return (
    <div className="animate-in">
      <PageHeader title={t("nav.settings")} description={L("Business rules and access control for Musterwerk GmbH.", "Geschäftsregeln und Zugriffsrechte der Musterwerk GmbH.")} />
      {!allowed.ok && (
        <div className="mb-4 rounded-xl border border-brand-200 bg-brand-50 p-4 text-sm text-brand-900 dark:border-brand-900/60 dark:bg-brand-500/10 dark:text-brand-200">
          {L("Read-only for your role. Switch to the Finance Manager or System Admin to make changes.", "Für Ihre Rolle nur lesbar. Wechseln Sie zur Leitung Finanzen oder Systemadministration, um Änderungen vorzunehmen.")}
        </div>
      )}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title={L("Matching & approval rules", "Abgleich- und Freigaberegeln")} subtitle={`${L("Validation ruleset", "Prüfregelwerk")} ${RULESET_VERSION}`} />
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label={L("Price tolerance (±%)", "Preistoleranz (±%)")} value={price} onChange={setPrice} disabled={!allowed.ok} hint={L("Unit price deviation accepted without a mismatch.", "Akzeptierte Abweichung des Einzelpreises.")} />
            <Field label={L("Quantity over-delivery (%)", "Mengenüberschreitung (%)")} value={qty} onChange={setQty} disabled={!allowed.ok} hint={L("0 = invoiced quantity may not exceed ordered/received.", "0 = berechnete Menge darf bestellte/gelieferte nicht übersteigen.")} />
            <Field label={L("Finance Manager approval above (€)", "Freigabe Leitung Finanzen ab (€)")} value={threshold} onChange={setThreshold} disabled={!allowed.ok} hint={L("Gross amounts above this need the Finance Manager.", "Bruttobeträge darüber benötigen die Leitung Finanzen.")} />
            <Field label={L("Low-confidence threshold (%)", "Schwelle Erkennungssicherheit (%)")} value={conf} onChange={setConf} disabled={!allowed.ok} hint={L("Extracted fields below this need human review.", "Felder darunter müssen geprüft werden.")} />
            <label className="flex items-start gap-3 sm:col-span-2">
              <input type="checkbox" checked={gr} onChange={(e) => setGr(e.target.checked)} disabled={!allowed.ok} className="mt-1 size-4 accent-brand-600" />
              <span>
                <span className="block text-sm font-medium">{L("Require goods receipt (three-way match)", "Wareneingang erforderlich (Dreiwegeabgleich)")}</span>
                <span className="block text-xs text-slate-500">{L("PO invoices wait on hold until goods are received; invoiced quantity may not exceed received quantity.", "Rechnungen mit Bestellbezug warten, bis die Ware eingegangen ist; berechnete Menge darf gelieferte nicht übersteigen.")}</span>
              </span>
            </label>
          </div>
          <div className="flex justify-end border-t border-slate-100 px-5 py-3 dark:border-slate-800">
            <Button onClick={save} disabled={!allowed.ok}><Save className="size-4" /> {t("common.save")}</Button>
          </div>
        </Card>

        <Card>
          <CardHeader title={L("Roles & permissions", "Rollen & Berechtigungen")} subtitle={L("Least privilege, with separation of duties enforced on approval", "Minimalrechte, Funktionstrennung bei Freigaben")} />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-xs text-slate-500 dark:border-slate-800">
                  <th className="px-5 py-2.5 text-left font-medium">{L("Permission", "Berechtigung")}</th>
                  {ROLES.map((r) => <th key={r} className="px-2 py-2.5 font-medium">{t(`role.${r}`)}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {MATRIX.map((m) => (
                  <tr key={m.action}>
                    <td className="px-5 py-2.5">{L(m.en, m.de)}</td>
                    {ROLES.map((r) => (
                      <td key={r} className="px-2 py-2.5 text-center">{roleCan(r, m.action) ? <span className="text-emerald-600" aria-label="allowed">●</span> : <span className="text-slate-300 dark:text-slate-700" aria-label="not allowed">○</span>}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500 dark:border-slate-800">
            {mode === "live" ? L("Members", "Mitglieder") : L("Demo users", "Demo-Benutzer")}: {users.map((u) => `${u.name} (${t(`role.${u.role}`)})`).join(" · ")}
          </div>
        </Card>

        {mode === "demo" && <Card className="xl:col-span-2">
          <CardHeader title={L("Demo data", "Demo-Daten")} subtitle={L("Everything is stored only in this browser (localStorage)", "Alles wird nur in diesem Browser gespeichert (localStorage)")} />
          <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-2 text-xs">
              <Pill>{state.invoices.length} {t("nav.invoices")}</Pill>
              <Pill>{state.pos.length} {t("nav.purchaseOrders")}</Pill>
              <Pill>{state.receipts.length} {L("goods receipts", "Wareneingänge")}</Pill>
              <Pill>{state.audit.length} {L("audit events", "Protokolleinträge")}</Pill>
            </div>
            <Button variant="secondary" onClick={() => setConfirmReset(true)}><RotateCcw className="size-4" /> {L("Reset demo data", "Demo-Daten zurücksetzen")}</Button>
          </div>
        </Card>}
      </div>

      <Modal
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title={L("Reset demo data?", "Demo-Daten zurücksetzen?")}
        footer={<><Button variant="secondary" onClick={() => setConfirmReset(false)}>{t("common.cancel")}</Button><Button variant="danger" onClick={() => { resetDemo(); setConfirmReset(false); toast(L("Demo data reset.", "Demo-Daten zurückgesetzt.")); }}>{L("Reset", "Zurücksetzen")}</Button></>}
      >
        <p className="text-sm text-slate-600 dark:text-slate-400">{L("All uploads, decisions and audit events in this browser will be replaced with fresh synthetic data. In a real deployment, audit records can never be deleted like this.", "Alle Uploads, Entscheidungen und Protokolleinträge in diesem Browser werden durch neue synthetische Daten ersetzt. In einem echten System können Protokolleinträge nicht gelöscht werden.")}</p>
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
