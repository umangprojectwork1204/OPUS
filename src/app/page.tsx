"use client";
import Link from "next/link";
import {
  ArrowRight,
  BadgeCheck,
  Bot,
  Calculator,
  CheckCircle2,
  Database,
  FileCode2,
  FileSearch,
  GitCompareArrows,
  Lock,
  ScrollText,
  ShieldCheck,
  Truck,
  UserCheck,
  Users,
} from "lucide-react";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { LanguageToggle, useT } from "@/lib/i18n";

export default function Home() {
  const { L } = useT();

  const NAV = [
    { href: "#product", label: L("Product", "Produkt") },
    { href: "#how", label: L("How it works", "So funktioniert’s") },
    { href: "#germany", label: L("Germany", "Deutschland") },
    { href: "#principles", label: L("AI principles", "KI-Grundsätze") },
    { href: "#roadmap", label: "Roadmap" },
  ];

  const FEATURES = [
    { icon: FileCode2, t: L("Structured first", "Strukturiert zuerst"), d: L("XRechnung (UBL and CII) is read deterministically. AI is only used where no structured data exists.", "XRechnung (UBL und CII) wird deterministisch gelesen. KI kommt nur zum Einsatz, wo keine strukturierten Daten vorliegen.") },
    { icon: FileSearch, t: L("Evidence on every field", "Nachweis für jedes Feld"), d: L("Each value shows its source and confidence. Corrections keep the original value, the reviewer and the reason.", "Jeder Wert zeigt Quelle und Erkennungssicherheit. Korrekturen behalten Originalwert, Bearbeiter und Begründung.") },
    { icon: Calculator, t: L("Deterministic validation", "Deterministische Prüfung"), d: L("12 versioned rules check required fields, arithmetic, VAT, dates and duplicates. Money is handled in integer cents.", "12 versionierte Regeln prüfen Pflichtangaben, Rechenwerte, Umsatzsteuer, Daten und Dubletten. Beträge in ganzen Cent.") },
    { icon: GitCompareArrows, t: L("Three-way matching", "Dreiwegeabgleich"), d: L("Invoice, purchase order and goods receipt are compared line by line, with tolerances and a plain-language explanation.", "Rechnung, Bestellung und Wareneingang werden positionsgenau verglichen – mit Toleranzen und verständlicher Erklärung.") },
    { icon: UserCheck, t: L("Human approvals", "Freigabe durch Menschen"), d: L("Approval limits, Finance Manager above a threshold, and separation of duties: whoever edits cannot approve.", "Freigabelimits, Leitung Finanzen ab einem Schwellenwert und Funktionstrennung: Wer bearbeitet, gibt nicht frei.") },
    { icon: ScrollText, t: L("Tamper-evident audit trail", "Manipulationssicheres Protokoll"), d: L("Every upload, correction, decision and export lands in a hash-chained, append-only event log.", "Jeder Upload, jede Korrektur, Entscheidung und jeder Export landet in einem verketteten, nur anfügbaren Protokoll.") },
  ];

  const STEPS = [
    [L("Receive", "Empfangen"), L("Upload XRechnung XML or PDF. Type, size and content signature are checked first.", "XRechnung-XML oder PDF hochladen. Typ, Größe und Dateisignatur werden zuerst geprüft.")],
    [L("Understand", "Verstehen"), L("Structured data is parsed; PDFs are extracted by rules and optionally a local AI model.", "Strukturierte Daten werden gelesen; PDFs per Regeln und optional lokalem KI-Modell ausgelesen.")],
    [L("Validate", "Prüfen"), L("12 versioned, deterministic rules run on every invoice.", "12 versionierte, deterministische Regeln für jede Rechnung.")],
    [L("Match", "Abgleichen"), L("Against PO and goods receipt. Missing receipt? The invoice waits and is re-checked automatically.", "Gegen Bestellung und Wareneingang. Fehlt der Wareneingang, wartet die Rechnung und wird automatisch neu geprüft.")],
    [L("Decide", "Entscheiden"), L("Exceptions go to AP with an assistant explanation; clean invoices go to the right approver.", "Abweichungen gehen mit Erklärung an die Buchhaltung; saubere Rechnungen an die richtige Freigabe.")],
    [L("Export", "Exportieren"), L("Approved invoices leave through a controlled CSV export for ERP import.", "Freigegebene Rechnungen verlassen OPUS über einen kontrollierten CSV-Export für den ERP-Import.")],
  ];

  return (
    <div className="relative overflow-x-hidden">
      <header className="sticky top-0 z-40 border-b border-slate-200/60 bg-white/70 backdrop-blur-xl dark:border-slate-800/60 dark:bg-slate-950/70">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link href="/" aria-label="OPUS"><Logo /></Link>
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            {NAV.map((n) => (
              <a key={n.href} href={n.href} className="rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white">{n.label}</a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <LanguageToggle />
            <ThemeToggle className="hidden sm:grid" />
            <Link href="/app/" className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand-600 px-3.5 text-sm font-medium text-white shadow-sm shadow-brand-600/20 hover:bg-brand-700">
              Demo <ArrowRight className="size-4" />
            </Link>
          </div>
        </div>
      </header>

      <section className="relative">
        <div className="bg-grid absolute inset-0 [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_70%)]" aria-hidden />
        <div className="absolute left-1/2 top-0 -z-10 h-[480px] w-[900px] -translate-x-1/2 rounded-full bg-brand-400/20 blur-3xl dark:bg-brand-600/20" aria-hidden />
        <div className="relative mx-auto grid max-w-6xl gap-12 px-4 pb-20 pt-16 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:pt-24">
          <div className="animate-in">
            <span className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-white/80 px-3 py-1 text-xs font-medium text-brand-700 dark:border-brand-900 dark:bg-slate-900/80 dark:text-brand-300">
              <span className="size-1.5 rounded-full bg-brand-500" /> {L("Built for German incoming-invoice workflows", "Für die Eingangsrechnungsprüfung in Deutschland")}
            </span>
            <h1 className="mt-5 text-4xl font-semibold tracking-tight text-balance sm:text-5xl lg:text-[3.4rem] lg:leading-[1.05]">
              {L("Invoice processing that is ", "Rechnungsprüfung, die ")}
              <span className="bg-gradient-to-r from-brand-500 to-brand-800 bg-clip-text text-transparent dark:from-brand-300 dark:to-brand-500">{L("automated", "automatisiert")}</span>
              {L(" and ", " und ")}
              <span className="underline decoration-brand-300 decoration-4 underline-offset-[6px] dark:decoration-brand-700">{L("accountable", "nachvollziehbar")}</span>
              {L(".", " ist.")}
            </h1>
            <p className="mt-5 max-w-xl text-lg text-slate-600 text-pretty dark:text-slate-300">
              {L("OPUS captures invoice data, checks it with transparent rules, matches it against purchase orders and goods receipts, and routes exceptions to the right people. Every step is recorded, and people make the decisions.",
                 "OPUS erfasst Rechnungsdaten, prüft sie mit transparenten Regeln, gleicht sie mit Bestellung und Wareneingang ab und leitet Abweichungen an die richtigen Personen. Jeder Schritt wird protokolliert – entscheiden tun Menschen.")}
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/app/" className="inline-flex h-11 items-center gap-2 rounded-xl bg-brand-600 px-5 font-medium text-white shadow-lg shadow-brand-600/25 hover:bg-brand-700">
                {L("Open the live demo", "Live-Demo öffnen")} <ArrowRight className="size-4" />
              </Link>
              <a href="#how" className="inline-flex h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                {L("See how it works", "So funktioniert’s")}
              </a>
            </div>
            <p className="mt-4 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Lock className="size-3.5" /> {L("No sign-up · synthetic data only · runs entirely in your browser", "Ohne Anmeldung · nur synthetische Daten · läuft vollständig im Browser")}
            </p>
          </div>

          <div className="animate-in relative [animation-delay:120ms]" aria-hidden>
            <div className="rounded-2xl border border-slate-200 bg-white/90 p-1.5 shadow-2xl shadow-slate-900/10 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
              <div className="flex items-center gap-1.5 px-3 py-2">
                <span className="size-2.5 rounded-full bg-slate-200 dark:bg-slate-700" /><span className="size-2.5 rounded-full bg-slate-200 dark:bg-slate-700" /><span className="size-2.5 rounded-full bg-slate-200 dark:bg-slate-700" />
                <span className="ml-3 text-[11px] text-slate-400">opus · INV-1016</span>
              </div>
              <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-xs text-slate-500">Brenner Elektrotechnik GmbH</p>
                    <p className="font-semibold">{L("Invoice", "Rechnung")} BE-24-12190</p>
                  </div>
                  <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700 ring-1 ring-brand-600/20 dark:bg-brand-500/10 dark:text-brand-300">{L("Awaiting approval", "Wartet auf Freigabe")}</span>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
                  {[[L("Net", "Netto"), "1.594,00 €"], [L("VAT 19%", "USt. 19 %"), "302,86 €"], [L("Gross", "Brutto"), "1.896,86 €"], [L("Goods receipt", "Wareneingang"), "WE-2026-0011"]].map(([k, v]) => (
                    <div key={k} className="rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
                      <p className="text-slate-500">{k}</p>
                      <p className="tabular mt-0.5 font-medium">{v}</p>
                      <p className="mt-1 text-[10px] text-emerald-700 dark:text-emerald-400">● {L("exact · XML", "exakt · XML")}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-3 space-y-1.5 rounded-lg border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
                  {[L("Net + VAT = gross", "Netto + USt. = Brutto"), L("No duplicate found", "Keine Dublette gefunden"), L("Quantities covered by goods receipt", "Mengen durch Wareneingang gedeckt"), L("Prices match PO-2026-1111", "Preise entsprechen PO-2026-1111")].map((x) => (
                    <p key={x} className="flex items-center gap-2"><CheckCircle2 className="size-3.5 text-emerald-500" /> {x}</p>
                  ))}
                </div>
                <div className="mt-3 flex gap-2">
                  <span className="flex-1 rounded-lg bg-emerald-700 py-2 text-center text-xs font-medium text-white">{L("Approve", "Freigeben")}</span>
                  <span className="flex-1 rounded-lg border border-slate-200 bg-white py-2 text-center text-xs font-medium dark:border-slate-700 dark:bg-slate-900">{L("Return to AP", "Zurück an Buchhaltung")}</span>
                </div>
              </div>
            </div>
            <div className="absolute -bottom-5 -left-4 hidden rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs shadow-xl sm:block dark:border-slate-800 dark:bg-slate-900">
              <p className="flex items-center gap-1.5 font-medium"><ShieldCheck className="size-3.5 text-brand-600" /> {L("Audit chain verified", "Prüfkette verifiziert")}</p>
              <p className="mt-0.5 text-slate-500">{L("every action recorded", "jede Aktion protokolliert")}</p>
            </div>
          </div>
        </div>
      </section>

      <section className="border-y border-slate-200/70 bg-white/60 dark:border-slate-800/70 dark:bg-slate-900/40">
        <dl className="mx-auto grid max-w-6xl grid-cols-2 gap-6 px-4 py-8 sm:px-6 md:grid-cols-4">
          {[["12", L("deterministic validation rules", "deterministische Prüfregeln")], ["3-way", L("invoice · PO · goods receipt", "Rechnung · Bestellung · Wareneingang")], ["100 %", L("of actions in the audit trail", "aller Aktionen protokolliert")], ["0", L("autonomous payments or postings", "autonome Zahlungen oder Buchungen")]].map(([v, l]) => (
            <div key={l}>
              <dt className="sr-only">{l}</dt>
              <dd className="text-2xl font-semibold tracking-tight">{v}</dd>
              <dd className="text-sm text-slate-500 dark:text-slate-400">{l}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section id="product" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-20 sm:px-6">
        <SectionTitle kicker={L("Product", "Produkt")} title={L("One workflow, done properly", "Ein Prozess – richtig gemacht")} text={L("OPUS starts with incoming invoices and does them end to end before expanding to more workflows.", "OPUS beginnt mit der Eingangsrechnung und bildet sie vollständig ab, bevor weitere Prozesse folgen.")} />
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.t} className="rounded-2xl border border-slate-200 bg-white p-6 transition hover:-translate-y-0.5 hover:shadow-lg hover:shadow-slate-900/5 dark:border-slate-800 dark:bg-slate-900">
              <div className="grid size-10 place-items-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100 dark:bg-brand-500/10 dark:text-brand-300 dark:ring-brand-500/20"><f.icon className="size-5" /></div>
              <h3 className="mt-4 font-semibold">{f.t}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{f.d}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="how" className="scroll-mt-20 border-y border-slate-200/70 bg-white dark:border-slate-800/70 dark:bg-slate-900/40">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <SectionTitle kicker={L("How it works", "So funktioniert’s")} title={L("From inbox to export in six steps", "Vom Eingang bis zum Export in sechs Schritten")} text={L("Each step has clear rules, a clear owner and a clear record.", "Jeder Schritt hat klare Regeln, klare Verantwortung und einen klaren Nachweis.")} />
          <ol className="mt-12 grid gap-4 md:grid-cols-3">
            {STEPS.map(([title, d], i) => (
              <li key={title} className="rounded-2xl border border-slate-200 p-6 dark:border-slate-800">
                <span className="tabular text-sm font-semibold text-brand-600 dark:text-brand-400">0{i + 1}</span>
                <h3 className="mt-2 font-semibold">{title}</h3>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="germany" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-20 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
          <div>
            <SectionTitle align="left" kicker={L("Made for Germany", "Für Deutschland gemacht")} title={L("Ready for the E-Rechnung era", "Bereit für die E-Rechnung")} text={L("Domestic B2B invoices in Germany are moving to structured e-invoices. OPUS treats the structured data as the primary source and keeps a traceable record of how each invoice was processed.", "Inländische B2B-Rechnungen in Deutschland werden zu strukturierten E-Rechnungen. OPUS nutzt die strukturierten Daten als Primärquelle und dokumentiert nachvollziehbar, wie jede Rechnung verarbeitet wurde.")} />
            <p className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-500/10 dark:text-amber-200">
              {L("OPUS is designed to support traceability, controlled processing and configurable retention. It is not certified and makes no claim of GoBD, GDPR or tax compliance. Requirements must be confirmed with qualified advisers.",
                 "OPUS ist darauf ausgelegt, Nachvollziehbarkeit, kontrollierte Verarbeitung und konfigurierbare Aufbewahrung zu unterstützen. OPUS ist nicht zertifiziert und erhebt keinen Anspruch auf GoBD-, DSGVO- oder steuerliche Konformität. Anforderungen sind mit qualifizierten Beratern zu klären.")}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              { icon: FileCode2, t: "XRechnung", d: L("UBL and CII parsed; selected EN 16931 rules checked; optional connector to the official KoSIT validator.", "UBL und CII werden gelesen; ausgewählte EN-16931-Regeln geprüft; optionale Anbindung an den offiziellen KoSIT-Validator.") },
              { icon: BadgeCheck, t: "ZUGFeRD / Factur-X", d: L("Hybrid PDFs: the embedded XML is read in the backend.", "Hybrid-PDFs: Das eingebettete XML wird im Backend gelesen.") },
              { icon: Truck, t: L("Goods receipt", "Wareneingang"), d: L("Three-way match: nothing is approved beyond what physically arrived.", "Dreiwegeabgleich: Freigegeben wird nur, was tatsächlich geliefert wurde.") },
              { icon: Users, t: L("German & English", "Deutsch & Englisch"), d: L("Switch language anytime. German number, date and currency formats.", "Sprache jederzeit umschaltbar. Deutsche Zahlen-, Datums- und Währungsformate.") },
            ].map((x) => (
              <div key={x.t} className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <x.icon className="size-5 text-brand-600 dark:text-brand-400" />
                <p className="mt-3 font-medium">{x.t}</p>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{x.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="principles" className="scroll-mt-20 bg-slate-900 text-white dark:bg-slate-900/60">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <p className="text-sm font-semibold text-brand-300">{L("AI principles", "KI-Grundsätze")}</p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">{L("AI assists. Rules decide. People approve.", "KI unterstützt. Regeln entscheiden. Menschen geben frei.")}</h2>
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {[
              { icon: Bot, t: L("AI assists", "KI unterstützt"), d: L("Reads unstructured PDFs locally, explains exceptions and answers policy questions with citations. It never approves or pays.", "Liest unstrukturierte PDFs lokal, erklärt Abweichungen und beantwortet Richtlinienfragen mit Quellen. Sie gibt nie frei und zahlt nie.") },
              { icon: Calculator, t: L("Rules decide", "Regeln entscheiden"), d: L("Arithmetic, tax checks, tolerances and permissions are deterministic, versioned and tested.", "Rechenwerte, Steuerprüfungen, Toleranzen und Berechtigungen sind deterministisch, versioniert und getestet.") },
              { icon: UserCheck, t: L("People approve", "Menschen geben frei"), d: L("Every consequential action is taken by an authorised person and recorded with evidence.", "Jede folgenreiche Aktion trifft eine berechtigte Person – mit Nachweis im Protokoll.") },
            ].map((p) => (
              <div key={p.t} className="rounded-2xl border border-white/10 bg-white/5 p-6">
                <p.icon className="size-5 text-brand-300" />
                <p className="mt-3 font-semibold">{p.t}</p>
                <p className="mt-1 text-sm text-slate-300">{p.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="roadmap" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-20 sm:px-6">
        <SectionTitle kicker="Roadmap" title={L("Honest about what exists today", "Ehrlich darüber, was es heute gibt")} text={L("The public demo runs in your browser on synthetic data. The full backend runs with Docker; the same interface connects to it with a sign-in.", "Die öffentliche Demo läuft im Browser mit synthetischen Daten. Das vollständige Backend läuft mit Docker; dieselbe Oberfläche verbindet sich nach Anmeldung damit.")} />
        <div className="mt-12 grid gap-4 md:grid-cols-3">
          {[
            { tag: L("Live in browser demo", "In der Browser-Demo"), icon: CheckCircle2, tone: "bg-emerald-500", items: [L("XRechnung UBL/CII parsing", "XRechnung UBL/CII lesen"), L("Validation rules & three-way matching", "Prüfregeln & Dreiwegeabgleich"), L("Approvals with separation of duties", "Freigaben mit Funktionstrennung"), L("Exception assistant & policy Q&A", "Prüfassistent & Richtlinien-Q&A"), L("German / English, accessible UI", "Deutsch / Englisch, barrierearme Oberfläche")] },
            { tag: L("Built in the backend", "Im Backend umgesetzt"), icon: Database, tone: "bg-brand-500", items: [L("Sign-in, organisations, row-level security", "Anmeldung, Organisationen, Row-Level Security"), L("ZUGFeRD + EN 16931/XRechnung checks", "ZUGFeRD + EN-16931/XRechnung-Prüfungen"), L("E-mail & API intake, PDF extraction with local AI", "E-Mail- & API-Eingang, PDF-Auslesung mit lokaler KI"), L("ERP sandbox adapter, signed webhooks, export jobs", "ERP-Sandbox-Adapter, signierte Webhooks, Exportjobs"), L("CI, E2E & accessibility tests, backups", "CI, E2E- & Barrierefreiheitstests, Backups")] },
            { tag: L("Next", "Als Nächstes"), icon: ArrowRight, tone: "bg-slate-400", items: [L("Pilot with a partner company", "Pilot mit einem Partnerunternehmen"), L("Multi-factor authentication", "Mehr-Faktor-Anmeldung"), L("Malware scanning of uploads", "Virenprüfung von Uploads"), L("Retention & deletion jobs", "Aufbewahrungs- und Löschjobs"), L("Real ERP connector (after authorization)", "Echter ERP-Connector (nach Freigabe)")] },
          ].map((c) => (
            <div key={c.tag} className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
              <p className="flex items-center gap-2 text-sm font-semibold"><span className={`size-2 rounded-full ${c.tone}`} />{c.tag}</p>
              <ul className="mt-4 space-y-2 text-sm text-slate-600 dark:text-slate-400">
                {c.items.map((i) => <li key={i} className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-slate-300 dark:text-slate-600" />{i}</li>)}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-600 to-brand-900 px-6 py-14 text-center text-white sm:px-12">
          <div className="bg-grid absolute inset-0 opacity-20" aria-hidden />
          <h2 className="relative text-3xl font-semibold tracking-tight">{L("Try the full workflow in two minutes", "Den ganzen Ablauf in zwei Minuten testen")}</h2>
          <p className="relative mx-auto mt-3 max-w-xl text-brand-100">{L("Switch between clerk, approver and finance manager. Post a goods receipt, fix an exception and approve it.", "Wechseln Sie zwischen Buchhaltung, Freigabe und Leitung Finanzen. Buchen Sie einen Wareneingang, klären Sie eine Abweichung und geben Sie frei.")}</p>
          <Link href="/app/" className="relative mt-8 inline-flex h-11 items-center gap-2 rounded-xl bg-white px-6 font-medium text-brand-700 hover:bg-brand-50">
            {L("Open the live demo", "Live-Demo öffnen")} <ArrowRight className="size-4" />
          </Link>
        </div>
      </section>

      <footer className="border-t border-slate-200 dark:border-slate-800">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-10 text-sm text-slate-500 sm:px-6 md:flex-row md:items-center md:justify-between dark:text-slate-400">
          <Logo className="text-slate-900 dark:text-white" />
          <p className="max-w-2xl text-xs leading-relaxed">
            {L("OPUS is an independent project and portfolio demonstrator. It is not affiliated with, endorsed or certified by SAP or any ERP vendor. All companies, people and invoices in the demo are fictional. Not legal, tax or accounting advice.",
               "OPUS ist ein unabhängiges Projekt und Portfolio-Demonstrator, nicht verbunden mit, unterstützt oder zertifiziert von SAP oder anderen ERP-Anbietern. Alle Unternehmen, Personen und Rechnungen der Demo sind fiktiv. Keine Rechts-, Steuer- oder Buchhaltungsberatung.")}
          </p>
        </div>
      </footer>
    </div>
  );
}

function SectionTitle({ kicker, title, text, align = "center" }: { kicker: string; title: string; text: string; align?: "center" | "left" }) {
  return (
    <div className={align === "center" ? "mx-auto max-w-2xl text-center" : "max-w-xl"}>
      <p className="text-sm font-semibold text-brand-600 dark:text-brand-400">{kicker}</p>
      <h2 className="mt-2 text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{title}</h2>
      <p className="mt-3 text-slate-600 text-pretty dark:text-slate-400">{text}</p>
    </div>
  );
}
