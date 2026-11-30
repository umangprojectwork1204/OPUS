"use client";
import { useMemo, useState } from "react";
import { BookOpen, Lock, Search, ShieldCheck } from "lucide-react";
import { Button, Card, CardHeader, PageHeader, Pill, cn, inputCls } from "@/components/ui";
import { useStore } from "@/lib/store";
import { useT } from "@/lib/i18n";
import { KNOWLEDGE, chunks, type Answer } from "@/lib/knowledge";

export default function KnowledgePage() {
  const { user, ask: askStore, knowledgeDocs } = useStore();
  const { t, L } = useT();
  const [q, setQ] = useState("");
  const [result, setResult] = useState<(Answer & { question: string }) | null>(null);
  const [openDoc, setOpenDoc] = useState<string | null>(null);
  const visible = useMemo(() => knowledgeDocs.filter((d) => d.allowedRoles.includes(user.role)), [knowledgeDocs, user.role]);
  const hidden = knowledgeDocs === KNOWLEDGE ? KNOWLEDGE.length - visible.length : 0;

  const examples = [
    L("Which price tolerance applies?", "Welche Toleranz gilt für Preisabweichungen?"),
    L("Who approves invoices above 25,000 EUR?", "Wer gibt Rechnungen über 25.000 EUR frei?"),
    L("What happens if the goods receipt is missing?", "Was passiert, wenn der Wareneingang fehlt?"),
    L("How are supplier bank detail changes confirmed?", "Wie werden Änderungen der Bankverbindung bestätigt?"),
  ];
  const ask = async (question: string) => {
    if (question.trim().length < 3) return;
    setQ(question);
    setResult({ ...(await askStore(question)), question });
  };

  return (
    <div className="animate-in">
      <PageHeader title={t("nav.knowledge")} description={L("Ask questions about approved AP policies. Answers quote their sources and respect your role's access rights.", "Fragen zu freigegebenen Richtlinien stellen. Antworten zitieren ihre Quellen und beachten die Zugriffsrechte Ihrer Rolle.")} />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card className="p-5">
            <form onSubmit={(e) => { e.preventDefault(); ask(q); }} className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={500} placeholder={L("Ask a policy question…", "Frage zu einer Richtlinie stellen…")} className={cn(inputCls, "h-11 pl-9")} aria-label={L("Question", "Frage")} />
              </div>
              <Button type="submit" className="h-11">{L("Ask", "Fragen")}</Button>
            </form>
            <div className="mt-3 flex flex-wrap gap-2">
              {examples.map((e) => (
                <button key={e} onClick={() => ask(e)} className="rounded-full border border-slate-200 px-3 py-1 text-xs text-slate-600 hover:border-brand-300 hover:text-brand-700 dark:border-slate-700 dark:text-slate-400 dark:hover:text-brand-300">{e}</button>
              ))}
            </div>
          </Card>

          {result && (
            <Card className="animate-in">
              <CardHeader title={result.question} subtitle={result.method === "refusal" ? L("No grounded answer", "Keine belegte Antwort") : L("Answer quoted from approved sources", "Antwort aus freigegebenen Quellen zitiert")} />
              <div className="space-y-4 p-5">
                {result.method === "refusal" ? (
                  <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
                    {L("The approved knowledge base available to your role does not answer this question. OPUS does not guess — please ask the policy owner.", "Die für Ihre Rolle freigegebene Wissensbasis beantwortet diese Frage nicht. OPUS rät nicht – bitte wenden Sie sich an die verantwortliche Stelle.")}
                  </p>
                ) : (
                  <p className="text-[15px] leading-relaxed">{result.answer}</p>
                )}
                {result.citations.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{L("Sources", "Quellen")}</p>
                    {result.citations.map((c) => (
                      <div key={`${c.docId}-${c.n}`} className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-800">
                        <p className="flex flex-wrap items-center gap-2 font-medium"><span className="grid size-5 place-items-center rounded bg-brand-600 text-[11px] text-white">{c.n}</span>{c.document} <span className="text-slate-400">—</span> <span className="text-slate-600 dark:text-slate-400">{c.section}</span><span className="ml-auto text-xs font-normal text-slate-400">score {c.score}</span></p>
                        <p className="mt-1.5 text-slate-600 dark:text-slate-400">{c.excerpt}</p>
                      </div>
                    ))}
                  </div>
                )}
                <p className="flex items-start gap-1.5 text-xs text-slate-500"><ShieldCheck className="mt-0.5 size-3.5 shrink-0" /> {L("Extractive answers in this demo (lexical BM25 search, no AI generation). The backend can generate answers with a local model and accepts them only with valid citations.", "In dieser Demo extraktive Antworten (lexikalische BM25-Suche, keine KI-Generierung). Das Backend kann mit einem lokalen Modell formulieren und akzeptiert Antworten nur mit gültigen Quellen.")}</p>
              </div>
            </Card>
          )}
        </div>

        <Card className="self-start">
          <CardHeader title={L("Approved documents", "Freigegebene Dokumente")} subtitle={L(`Visible to ${t(`role.${user.role}`)}`, `Sichtbar für ${t(`role.${user.role}`)}`)} />
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {visible.map((d) => (
              <li key={d.id} className="px-5 py-3">
                <button onClick={() => setOpenDoc(openDoc === d.id ? null : d.id)} className="flex w-full items-start gap-3 text-left" aria-expanded={openDoc === d.id}>
                  <BookOpen className="mt-0.5 size-4 shrink-0 text-brand-600" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{d.title}</span>
                    <span className="block text-xs text-slate-500">{d.owner} · v{d.version} · {chunks(d).length} {L("sections", "Abschnitte")}</span>
                  </span>
                  {d.allowedRoles.length < 4 && <Pill tone="amber"><Lock className="size-3" /> {L("restricted", "vertraulich")}</Pill>}
                </button>
                {openDoc === d.id && (
                  <div className="animate-in mt-3 space-y-2 border-l-2 border-slate-200 pl-3 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-400">
                    {chunks(d).map((c, i) => <p key={i}><strong className="text-slate-800 dark:text-slate-200">{c.section}.</strong> {c.text}</p>)}
                  </div>
                )}
              </li>
            ))}
          </ul>
          {hidden > 0 && (
            <p className="flex items-center gap-1.5 border-t border-slate-100 px-5 py-3 text-xs text-slate-500 dark:border-slate-800">
              <Lock className="size-3.5" /> {L(`${hidden} restricted document(s) are not searchable for your role.`, `${hidden} vertrauliche(s) Dokument(e) sind für Ihre Rolle nicht durchsuchbar.`)}
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}
