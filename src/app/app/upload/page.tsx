"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { CheckCircle2, Download, FileUp, Loader2, ShieldCheck, XCircle } from "lucide-react";
import { Button, Card, CardHeader, PageHeader, cn } from "@/components/ui";
import { useStore, type UploadResult } from "@/lib/store";
import { useT } from "@/lib/i18n";

const SAMPLES = [
  { file: "xrechnung-ubl-clean.xml", title: ["XRechnung UBL · already billed PO", "XRechnung UBL · bereits berechnete Bestellung"], text: ["Same goods as INV-1001 on PO-2026-1101: the three-way match detects the quantity was already invoiced.", "Gleiche Ware wie INV-1001 zu PO-2026-1101: Der Dreiwegeabgleich erkennt, dass die Menge bereits berechnet wurde."] },
  { file: "xrechnung-cii-price-variance.xml", title: ["XRechnung CII · price variance", "XRechnung CII · Preisabweichung"], text: ["Unit price 6% above PO-2026-1103, so it lands in the review queue.", "Einzelpreis 6 % über PO-2026-1103 – landet in der Prüfliste."] },
  { file: "xrechnung-ubl-arithmetic-error.xml", title: ["XRechnung UBL · arithmetic error", "XRechnung UBL · Rechenfehler"], text: ["Stated gross does not equal net + VAT.", "Bruttobetrag ≠ Netto + USt."] },
] as const;

export default function UploadPage() {
  const { upload, check } = useStore();
  const { t, L } = useT();
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<UploadResult[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const allowed = check("upload");

  const handle = async (files: FileList | File[] | null) => {
    if (!files || !allowed.ok) return;
    setBusy(true);
    const res = await upload(Array.from(files).slice(0, 20));
    setResults((r) => [...res, ...r]);
    setBusy(false);
  };

  const loadSample = async (name: string) => {
    const res = await fetch(`/samples/${name}`);
    const blob = await res.blob();
    await handle([new File([blob], name, { type: "application/xml" })]);
  };

  return (
    <div className="animate-in">
      <PageHeader title={t("action.upload")} description={L("XRechnung XML (UBL or CII) is parsed deterministically. PDFs are stored for manual capture in this browser demo.", "XRechnung-XML (UBL oder CII) wird deterministisch gelesen. PDFs werden in dieser Browser-Demo zur manuellen Erfassung gespeichert.")} />

      {!allowed.ok && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-500/10 dark:text-amber-200">
          {allowed.reason} {L("Switch to Lena Fischer (AP Clerk) at the top right to upload.", "Wechseln Sie oben rechts zu Lena Fischer (Kreditorenbuchhaltung), um hochzuladen.")}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <div
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); handle(e.dataTransfer.files); }}
            className={cn(
              "flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-16 text-center transition",
              drag ? "border-brand-500 bg-brand-50 dark:bg-brand-500/10" : "border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900",
              !allowed.ok && "pointer-events-none opacity-50",
            )}
          >
            <div className="grid size-14 place-items-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
              {busy ? <Loader2 className="size-6 animate-spin" /> : <FileUp className="size-6" />}
            </div>
            <p className="mt-4 font-medium">{L("Drop invoice files here", "Rechnungsdateien hier ablegen")}</p>
            <p className="mt-1 text-sm text-slate-500">{L("or", "oder")}</p>
            <Button className="mt-3" onClick={() => input.current?.click()} disabled={!allowed.ok || busy}>{L("Choose files", "Dateien auswählen")}</Button>
            <input ref={input} type="file" multiple accept=".xml,.pdf,application/xml,text/xml,application/pdf" className="hidden" onChange={(e) => { handle(e.target.files); e.target.value = ""; }} />
            <p className="mt-4 text-xs text-slate-500">{L(".xml or .pdf · max. 10 MB per file · up to 20 files at once", ".xml oder .pdf · max. 10 MB je Datei · bis zu 20 Dateien")}</p>
          </div>

          {results.length > 0 && (
            <Card>
              <CardHeader title={L("Processing results", "Verarbeitungsergebnisse")} />
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {results.map((r, i) => (
                  <li key={i} className="flex items-center gap-3 px-5 py-3">
                    {r.ok ? <CheckCircle2 className="size-4 shrink-0 text-emerald-600" /> : <XCircle className="size-4 shrink-0 text-rose-600" />}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{r.fileName}</p>
                      <p className="text-xs text-slate-500">{r.message}</p>
                    </div>
                    {r.invoiceId && <Link href={`/app/invoice/?id=${r.invoiceId}`} className="text-sm font-medium text-brand-600 hover:underline dark:text-brand-400">{L("Open", "Öffnen")} {r.invoiceId}</Link>}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title={L("Try a sample", "Beispiel ausprobieren")} subtitle={L("Simplified XRechnung-style test files", "Vereinfachte Testdateien im XRechnung-Format")} />
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {SAMPLES.map((s) => (
                <li key={s.file} className="px-5 py-3.5">
                  <p className="text-sm font-medium">{L(s.title[0], s.title[1])}</p>
                  <p className="mt-0.5 text-xs text-slate-500">{L(s.text[0], s.text[1])}</p>
                  <div className="mt-2 flex gap-2">
                    <Button size="sm" onClick={() => loadSample(s.file)} disabled={!allowed.ok || busy}>{L("Process", "Verarbeiten")}</Button>
                    <a href={`/samples/${s.file}`} download className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"><Download className="size-3.5" /> {L("Download", "Herunterladen")}</a>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
          <Card className="p-5">
            <p className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck className="size-4 text-brand-600" /> {L("What happens to a file", "Was mit einer Datei passiert")}</p>
            <ol className="mt-3 list-decimal space-y-1.5 pl-4 text-sm text-slate-600 dark:text-slate-400">
              <li>{L("Extension, size and content signature are checked.", "Endung, Größe und Dateisignatur werden geprüft.")}</li>
              <li>{L("XML with a DOCTYPE is refused (XXE protection).", "XML mit DOCTYPE wird abgewiesen (XXE-Schutz).")}</li>
              <li>{L("Structured data is parsed, with no AI and no guessing.", "Strukturierte Daten werden gelesen – ohne KI, ohne Raten.")}</li>
              <li>{L("12 validation rules and three-way matching run.", "12 Prüfregeln und der Dreiwegeabgleich laufen.")}</li>
              <li>{L("The invoice goes to approval, review or on hold.", "Die Rechnung geht zur Freigabe, Prüfung oder in Wartestellung.")}</li>
              <li>{L("Every step is written to the audit log.", "Jeder Schritt wird im Prüfprotokoll festgehalten.")}</li>
            </ol>
            <p className="mt-3 text-xs text-slate-500">{L("Demo: files stay in your browser and are never sent to a server.", "Demo: Dateien bleiben in Ihrem Browser und werden nie an einen Server gesendet.")}</p>
          </Card>
        </div>
      </div>
    </div>
  );
}
