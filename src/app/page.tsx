import Link from "next/link";
import {
  ArrowRight,
  BadgeCheck,
  Bot,
  Calculator,
  CheckCircle2,
  FileCode2,
  FileSearch,
  GitCompareArrows,
  Lock,
  ScrollText,
  ShieldCheck,
  UserCheck,
  Users,
} from "lucide-react";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";

const NAV = [
  { href: "#product", label: "Product" },
  { href: "#how", label: "How it works" },
  { href: "#germany", label: "Germany" },
  { href: "#principles", label: "AI principles" },
  { href: "#roadmap", label: "Roadmap" },
];

const FEATURES = [
  { icon: FileCode2, title: "Structured first", text: "XRechnung (UBL and CII) is read deterministically, with no guessing. AI extraction is used only where no structured data exists." },
  { icon: FileSearch, title: "Evidence on every field", text: "Each value shows where it came from and how confident the system is. Corrections keep the original value, the reviewer and the reason." },
  { icon: Calculator, title: "Deterministic validation", text: "Versioned rules check required fields, arithmetic, VAT consistency, dates and duplicates. Money is handled in integer cents." },
  { icon: GitCompareArrows, title: "Explainable PO matching", text: "Line-by-line comparison against purchase orders with configurable price and quantity tolerances, explained in plain language." },
  { icon: UserCheck, title: "Human approvals", text: "Approval limits, a second approver above a threshold, and separation of duties. Whoever edits an invoice cannot approve it." },
  { icon: ScrollText, title: "Tamper-evident audit trail", text: "Every upload, correction, decision and export is recorded in a hash-chained event log you can verify." },
];

const STEPS = [
  { t: "Receive", d: "Upload XRechnung XML or PDF. File type, size and content signature are checked first." },
  { t: "Understand", d: "Structured data is parsed; unstructured documents are routed for extraction and review." },
  { t: "Validate", d: "11 versioned, deterministic rules run on every invoice." },
  { t: "Match", d: "Two-way matching against the purchase order, with tolerances and explanations." },
  { t: "Decide", d: "Exceptions go to AP; clean invoices go to the right approver." },
  { t: "Export", d: "Approved invoices leave through a controlled CSV export for ERP import." },
];

export default function Home() {
  return (
    <div className="relative overflow-x-hidden">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-slate-200/60 bg-white/70 backdrop-blur-xl dark:border-slate-800/60 dark:bg-slate-950/70">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" aria-label="OPUS home"><Logo /></Link>
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            {NAV.map((n) => (
              <a key={n.href} href={n.href} className="rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white">
                {n.label}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link href="/app/" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 text-sm font-medium text-white shadow-sm shadow-brand-600/20 hover:bg-brand-700">
              Live demo <ArrowRight className="size-4" />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative">
        <div className="bg-grid absolute inset-0 [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_70%)]" aria-hidden />
        <div className="absolute left-1/2 top-0 -z-10 h-[480px] w-[900px] -translate-x-1/2 rounded-full bg-brand-400/20 blur-3xl dark:bg-brand-600/20" aria-hidden />
        <div className="relative mx-auto grid max-w-6xl gap-12 px-4 pb-20 pt-16 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:pt-24">
          <div className="animate-in">
            <span className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-white/80 px-3 py-1 text-xs font-medium text-brand-700 dark:border-brand-900 dark:bg-slate-900/80 dark:text-brand-300">
              <span className="size-1.5 rounded-full bg-brand-500" /> Built for German incoming-invoice workflows
            </span>
            <h1 className="mt-5 text-4xl font-semibold tracking-tight text-balance sm:text-5xl lg:text-[3.4rem] lg:leading-[1.05]">
              Invoice processing that is <span className="bg-gradient-to-r from-brand-500 to-brand-800 bg-clip-text text-transparent dark:from-brand-300 dark:to-brand-500">automated</span> and <span className="underline decoration-brand-300 decoration-4 underline-offset-[6px] dark:decoration-brand-700">accountable</span>.
            </h1>
            <p className="mt-5 max-w-xl text-lg text-slate-600 text-pretty dark:text-slate-300">
              OPUS captures invoice data, checks it with transparent rules, matches it to purchase orders and routes exceptions to the right people. Every step is recorded, and people make the decisions.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/app/" className="inline-flex h-11 items-center gap-2 rounded-xl bg-brand-600 px-5 font-medium text-white shadow-lg shadow-brand-600/25 hover:bg-brand-700">
                Open the live demo <ArrowRight className="size-4" />
              </Link>
              <a href="#how" className="inline-flex h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                See how it works
              </a>
            </div>
            <p className="mt-4 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Lock className="size-3.5" /> No sign-up · synthetic data only · runs entirely in your browser
            </p>
          </div>

          {/* Product preview */}
          <div className="animate-in relative [animation-delay:120ms]" aria-hidden>
            <div className="rounded-2xl border border-slate-200 bg-white/90 p-1.5 shadow-2xl shadow-slate-900/10 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
              <div className="flex items-center gap-1.5 px-3 py-2">
                <span className="size-2.5 rounded-full bg-slate-200 dark:bg-slate-700" />
                <span className="size-2.5 rounded-full bg-slate-200 dark:bg-slate-700" />
                <span className="size-2.5 rounded-full bg-slate-200 dark:bg-slate-700" />
                <span className="ml-3 text-[11px] text-slate-400">opus · INV-1016</span>
              </div>
              <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-xs text-slate-500">Brenner Elektrotechnik GmbH</p>
                    <p className="font-semibold">Invoice BE-24-12190</p>
                  </div>
                  <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700 ring-1 ring-brand-600/20 dark:bg-brand-500/10 dark:text-brand-300">Awaiting approval</span>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
                  {[
                    ["Net", "1.594,00 €"],
                    ["VAT 19%", "302,86 €"],
                    ["Gross", "1.896,86 €"],
                    ["PO", "PO-2026-1111"],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
                      <p className="text-slate-500">{k}</p>
                      <p className="tabular mt-0.5 font-medium">{v}</p>
                      <p className="mt-1 text-[10px] text-emerald-600 dark:text-emerald-400">● exact · XML</p>
                    </div>
                  ))}
                </div>
                <div className="mt-3 space-y-1.5 rounded-lg border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
                  {["Net + VAT = gross", "VAT consistent with rates", "No duplicate found", "All lines match PO exactly"].map((x) => (
                    <p key={x} className="flex items-center gap-2"><CheckCircle2 className="size-3.5 text-emerald-500" /> {x}</p>
                  ))}
                </div>
                <div className="mt-3 flex gap-2">
                  <span className="flex-1 rounded-lg bg-emerald-600 py-2 text-center text-xs font-medium text-white">Approve</span>
                  <span className="flex-1 rounded-lg border border-slate-200 bg-white py-2 text-center text-xs font-medium dark:border-slate-700 dark:bg-slate-900">Return to AP</span>
                </div>
              </div>
            </div>
            <div className="absolute -bottom-5 -left-4 hidden rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs shadow-xl sm:block dark:border-slate-800 dark:bg-slate-900">
              <p className="flex items-center gap-1.5 font-medium"><ShieldCheck className="size-3.5 text-brand-600" /> Audit chain verified</p>
              <p className="mt-0.5 text-slate-500">every action recorded</p>
            </div>
          </div>
        </div>
      </section>

      {/* Facts strip */}
      <section className="border-y border-slate-200/70 bg-white/60 dark:border-slate-800/70 dark:bg-slate-900/40">
        <dl className="mx-auto grid max-w-6xl grid-cols-2 gap-6 px-4 py-8 sm:px-6 md:grid-cols-4">
          {[
            ["11", "deterministic validation rules"],
            ["UBL + CII", "XRechnung syntaxes parsed"],
            ["100%", "of actions in the audit trail"],
            ["0", "autonomous payments or postings"],
          ].map(([v, l]) => (
            <div key={l}>
              <dt className="sr-only">{l}</dt>
              <dd className="text-2xl font-semibold tracking-tight">{v}</dd>
              <dd className="text-sm text-slate-500 dark:text-slate-400">{l}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Features */}
      <section id="product" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-20 sm:px-6">
        <SectionTitle kicker="Product" title="One workflow, done properly" text="OPUS starts with the incoming-invoice process and does it end to end before expanding to more workflows." />
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="group rounded-2xl border border-slate-200 bg-white p-6 transition hover:-translate-y-0.5 hover:shadow-lg hover:shadow-slate-900/5 dark:border-slate-800 dark:bg-slate-900">
              <div className="grid size-10 place-items-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100 dark:bg-brand-500/10 dark:text-brand-300 dark:ring-brand-500/20">
                <f.icon className="size-5" />
              </div>
              <h3 className="mt-4 font-semibold">{f.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="scroll-mt-20 border-y border-slate-200/70 bg-white dark:border-slate-800/70 dark:bg-slate-900/40">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <SectionTitle kicker="How it works" title="From inbox to export in six steps" text="Each step has clear rules, a clear owner and a clear record." />
          <ol className="mt-12 grid gap-4 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.t} className="relative rounded-2xl border border-slate-200 p-6 dark:border-slate-800">
                <span className="tabular text-sm font-semibold text-brand-600 dark:text-brand-400">0{i + 1}</span>
                <h3 className="mt-2 font-semibold">{s.t}</h3>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{s.d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Germany */}
      <section id="germany" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-20 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
          <div>
            <SectionTitle align="left" kicker="Made for Germany" title="Ready for the E-Rechnung era" text="Domestic B2B invoices in Germany are moving to structured e-invoices. OPUS treats the structured data as the primary source and keeps a traceable record of how each invoice was processed." />
            <p className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-500/10 dark:text-amber-200">
              OPUS is designed to <em>support</em> traceability, controlled processing and configurable retention. It is not certified, and it makes no claim of GoBD, GDPR or tax compliance. Requirements must be confirmed with qualified advisers.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              { icon: FileCode2, t: "XRechnung", d: "UBL and CII syntaxes parsed in the demo. Full KoSIT validation is planned for the backend." },
              { icon: BadgeCheck, t: "ZUGFeRD / Factur-X", d: "Hybrid PDF with embedded XML. Planned next." },
              { icon: ScrollText, t: "Traceability", d: "Original data, corrections and decisions are kept separately and remain auditable." },
              { icon: Users, t: "German & English", d: "German number, date and currency formats. A full German UI is planned." },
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

      {/* Principles */}
      <section id="principles" className="scroll-mt-20 bg-slate-900 text-white dark:bg-slate-900/60">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <p className="text-sm font-semibold text-brand-300">AI principles</p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">AI assists. Rules decide. People approve.</h2>
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {[
              { icon: Bot, t: "AI assists", d: "Reads unstructured documents, explains discrepancies and suggests next steps. It never approves or pays." },
              { icon: Calculator, t: "Rules decide", d: "Arithmetic, tax checks, tolerances and permissions are deterministic, versioned and testable." },
              { icon: UserCheck, t: "People approve", d: "Every consequential action is taken by an authorised person and recorded with evidence." },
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

      {/* Roadmap */}
      <section id="roadmap" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-20 sm:px-6">
        <SectionTitle kicker="Roadmap" title="Honest about what exists today" text="The demo runs on synthetic data in your browser. Here is what is built and what comes next." />
        <div className="mt-12 grid gap-4 md:grid-cols-3">
          {[
            { tag: "Live in demo", tone: "bg-emerald-500", items: ["XRechnung UBL/CII parsing", "11 validation rules", "Two-way PO matching", "Approvals with separation of duties", "Hash-chained audit log", "CSV export"] },
            { tag: "Next", tone: "bg-brand-500", items: ["Backend API and database", "Real sign-in and organisations", "AI extraction for PDF invoices", "ZUGFeRD support", "KoSIT schema validation"] },
            { tag: "Later", tone: "bg-slate-400", items: ["Three-way match with goods receipts", "Email intake", "ERP adapters (sandbox first)", "Policy knowledge base", "Pilot with a partner company"] },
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

      {/* CTA */}
      <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-600 to-brand-900 px-6 py-14 text-center text-white sm:px-12">
          <div className="bg-grid absolute inset-0 opacity-20" aria-hidden />
          <h2 className="relative text-3xl font-semibold tracking-tight">Try the full workflow in two minutes</h2>
          <p className="relative mx-auto mt-3 max-w-xl text-brand-100">Switch between clerk, approver and finance manager. Upload a sample XRechnung, fix an exception and approve it.</p>
          <Link href="/app/" className="relative mt-8 inline-flex h-11 items-center gap-2 rounded-xl bg-white px-6 font-medium text-brand-700 hover:bg-brand-50">
            Open the live demo <ArrowRight className="size-4" />
          </Link>
        </div>
      </section>

      <footer className="border-t border-slate-200 dark:border-slate-800">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-10 text-sm text-slate-500 sm:px-6 md:flex-row md:items-center md:justify-between dark:text-slate-400">
          <Logo className="text-slate-900 dark:text-white" />
          <p className="max-w-2xl text-xs leading-relaxed">
            OPUS is an independent project and portfolio demonstrator. It is not affiliated with, endorsed or certified by SAP or any ERP vendor. All companies, people and invoices in the demo are fictional. Not legal, tax or accounting advice.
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
