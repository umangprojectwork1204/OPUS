// Permission-aware policy search with citations (browser port of backend/app/knowledge/rag.py).
// BM25 lexical retrieval; access filtering happens BEFORE ranking; refuses when nothing relevant is found.
import type { Role } from "./types";

export interface KnowledgeDoc {
  id: string;
  title: string;
  owner: string;
  version: string;
  allowedRoles: Role[];
  content: string;
}

export interface Citation {
  n: number;
  docId: string;
  document: string;
  section: string;
  excerpt: string;
  score: number;
}

export interface Answer {
  answer: string;
  citations: Citation[];
  method: "extractive" | "refusal";
}

const ALL: Role[] = ["clerk", "approver", "manager", "admin"];

export const KNOWLEDGE: KnowledgeDoc[] = [
  {
    id: "kb-ap",
    title: "AP-Richtlinie Rechnungsprüfung",
    owner: "Finance",
    version: "1.0",
    allowedRoles: ALL,
    content: `# Toleranzen beim Bestellabgleich
Preisabweichungen bis 2 % pro Position gelten als tolerierbar. Höhere Preisabweichungen erfordern eine Gutschrift des Lieferanten oder eine schriftliche Begründung des Einkaufs.

# Dreiwegeabgleich
Rechnungen mit Bestellbezug werden erst freigegeben, wenn ein Wareneingang gebucht ist. Fehlt der Wareneingang, wird die Rechnung auf Wartestellung gesetzt und nach Buchung des Wareneingangs automatisch erneut geprüft. Mengen dürfen die im Wareneingang gebuchte Menge nicht überschreiten.

# Rechnungen ohne Bestellung
Rechnungen ohne Bestellnummer sind nur für Rahmenverträge (z. B. Fracht, Abonnements) zulässig. Die Buchhaltung muss den Rahmenvertrag in der Begründung nennen.

# Dubletten
Rechnungen mit gleicher Rechnungsnummer und gleichem Lieferanten werden als Dublette abgelehnt. Bei gleicher Summe und gleichem Datum ist eine manuelle Prüfung erforderlich.`,
  },
  {
    id: "kb-approval",
    title: "Approval Policy",
    owner: "Finance",
    version: "1.0",
    allowedRoles: ALL,
    content: `# Approval limits
Team leads (Approver role) may approve invoices up to 25,000 EUR gross. Invoices above 25,000 EUR require approval by the Head of Finance (Finance Manager role).

# Separation of duties
A person who uploaded, corrected or submitted an invoice may not approve the same invoice. System administrators configure the platform but do not approve invoices.

# Returning and rejecting
Approvers return invoices to Accounts Payable when data must be corrected. Rejection is used for duplicates, invoices addressed to another company, or services not received.`,
  },
  {
    id: "kb-bank",
    title: "Lieferanten-Bankdatenänderung (vertraulich)",
    owner: "Treasury",
    version: "1.0",
    allowedRoles: ["manager", "admin"],
    content: `# Verfahren bei geänderten Bankdaten
Änderungen der Bankverbindung eines Lieferanten werden nie per E-Mail akzeptiert. Die Änderung wird telefonisch über eine bereits bekannte Rufnummer bestätigt (Rückrufverfahren) und im Vier-Augen-Prinzip freigegeben.`,
  },
];

const STOP = new Set(
  `der die das und oder ein eine einer eines einem einen ist sind wird werden mit von zu zur zum im in am an auf für bei als auch nicht nur wenn dann wie was wer welche welcher kann können muss müssen darf soll sollen über unter the a an and or of to in on for is are be with by as at this that it if then what which who how can must may should do does`.split(" "),
);
export const MIN_SCORE = 1.0;

export function tokens(text: string): string[] {
  const out: string[] = [];
  for (let w of text.toLowerCase().match(/[a-zäöüß0-9]+/g) ?? []) {
    if (STOP.has(w) || w.length < 2) continue;
    w = w.replace(/ä/g, "a").replace(/ö/g, "o").replace(/ü/g, "u").replace(/ß/g, "ss");
    for (const suf of ["ungen", "ung", "en", "er", "es", "e", "s", "n"]) {
      if (w.length > 5 && w.endsWith(suf)) {
        w = w.slice(0, -suf.length);
        break;
      }
    }
    out.push(w);
  }
  return out;
}

export function chunks(doc: KnowledgeDoc): { section: string; text: string }[] {
  const out: { section: string; text: string }[] = [];
  for (const block of doc.content.split(/\n\s*\n/)) {
    let section = "";
    let text = block.trim();
    if (text.startsWith("#")) {
      const nl = text.indexOf("\n");
      section = (nl === -1 ? text : text.slice(0, nl)).replace(/^#+/, "").trim();
      text = nl === -1 ? "" : text.slice(nl + 1).trim();
    }
    if (text) out.push({ section, text });
  }
  return out;
}

export function search(role: Role, query: string, k = 4): Citation[] {
  const pool = KNOWLEDGE.filter((d) => d.allowedRoles.includes(role)).flatMap((d) => chunks(d).map((c) => ({ d, c })));
  if (!pool.length) return [];
  const q = [...new Set(tokens(query))];
  const toks = pool.map(({ d, c }) => tokens(`${d.title} ${c.section} ${c.text}`));
  const avg = toks.reduce((s, t) => s + t.length, 0) / toks.length;
  const df = new Map<string, number>();
  toks.forEach((t) => new Set(t).forEach((w) => df.set(w, (df.get(w) ?? 0) + 1)));
  const n = pool.length;
  return pool
    .map(({ d, c }, i) => {
      const tf = new Map<string, number>();
      toks[i].forEach((w) => tf.set(w, (tf.get(w) ?? 0) + 1));
      let score = 0;
      for (const term of q) {
        const f = tf.get(term);
        if (!f) continue;
        const idf = Math.log(1 + (n - (df.get(term) ?? 0) + 0.5) / ((df.get(term) ?? 0) + 0.5));
        score += (idf * f * 2.2) / (f + 1.2 * (0.25 + (0.75 * toks[i].length) / avg));
      }
      return { d, c, score };
    })
    .filter((h) => h.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((h, i) => ({ n: i + 1, docId: h.d.id, document: h.d.title, section: h.c.section, excerpt: h.c.text, score: Math.round(h.score * 100) / 100 }));
}

export function answer(role: Role, question: string): Answer {
  const hits = search(role, question).filter((h) => h.score >= MIN_SCORE);
  if (!hits.length) return { answer: "", citations: [], method: "refusal" };
  const q = new Set(tokens(question));
  const sentences = hits[0].excerpt.split(/(?<=[.!?])\s+/).filter((s) => tokens(s).some((w) => q.has(w)));
  return { answer: `${(sentences.slice(0, 3).join(" ") || hits[0].excerpt.slice(0, 500))} [1]`, citations: hits.slice(0, 3), method: "extractive" };
}
