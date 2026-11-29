"use client";
// Lightweight i18n: German + English, persisted per browser. Number/date/currency formats stay German (de-DE).
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { de } from "./i18n-de";
import { en } from "./i18n-en";

export type Locale = "de" | "en";
export type MessageKey = keyof typeof en;
const DICTS: Record<Locale, Record<MessageKey, string>> = { en, de };
const KEY = "opus-locale";

interface I18n {
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
  /** Inline bilingual text for one-off strings: L("English", "Deutsch") */
  L: (enText: string, deText: string) => string;
}

const Ctx = createContext<I18n | null>(null);

export function interpolate(s: string, vars?: Record<string, string | number>) {
  return vars ? s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`)) : s;
}

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("en");

  useEffect(() => {
    try {
      const stored = localStorage.getItem(KEY) as Locale | null;
      const initial = stored === "de" || stored === "en" ? stored : navigator.language.toLowerCase().startsWith("de") ? "de" : "en";
      setLocaleState(initial);
    } catch {
      /* default en */
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    try {
      localStorage.setItem(KEY, l);
    } catch {}
  }, []);

  const value = useMemo<I18n>(
    () => ({
      locale,
      setLocale,
      t: (key, vars) => interpolate(DICTS[locale][key] ?? en[key] ?? key, vars),
      L: (e, d) => (locale === "de" ? d : e),
    }),
    [locale, setLocale],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useT(): I18n {
  const c = useContext(Ctx);
  if (!c) throw new Error("useT must be used inside LocaleProvider");
  return c;
}

export function LanguageToggle({ className = "" }: { className?: string }) {
  const { locale, setLocale } = useT();
  return (
    <div className={`flex items-center rounded-lg border border-slate-200 p-0.5 text-xs font-semibold dark:border-slate-700 ${className}`} role="group" aria-label="Language">
      {(["de", "en"] as Locale[]).map((l) => (
        <button
          key={l}
          onClick={() => setLocale(l)}
          aria-pressed={locale === l}
          className={`rounded-md px-2 py-1 uppercase transition ${locale === l ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900" : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
