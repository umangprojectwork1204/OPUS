"use client";
import Link from "next/link";
import { useState } from "react";
import { Loader2, Lock } from "lucide-react";
import { Logo } from "./logo";
import { ThemeToggle } from "./theme-toggle";
import { inputCls } from "./ui";
import { ApiError, login, type Session } from "@/lib/api";
import { LanguageToggle, useT } from "@/lib/i18n";

export function LoginScreen({ onSignedIn }: { onSignedIn: (s: Session) => void }) {
  const { L } = useT();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      onSignedIn(await login(email.trim(), password));
    } catch (er) {
      setError(er instanceof ApiError ? er.message : L("Sign-in failed.", "Anmeldung fehlgeschlagen."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center px-4 py-12">
      <div className="bg-grid absolute inset-0 [mask-image:radial-gradient(ellipse_at_center,black_20%,transparent_70%)]" aria-hidden />
      <div className="absolute right-4 top-4 flex items-center gap-2"><LanguageToggle /><ThemeToggle /></div>
      <div className="animate-in relative w-full max-w-sm">
        <Link href="/" className="mb-8 flex justify-center"><Logo /></Link>
        <form onSubmit={submit} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xl shadow-slate-900/5 dark:border-slate-800 dark:bg-slate-900">
          <h1 className="text-lg font-semibold">{L("Sign in to OPUS", "Bei OPUS anmelden")}</h1>
          <p className="mt-1 text-sm text-slate-500">{L("Connected to the OPUS API.", "Verbunden mit der OPUS-API.")}</p>
          <label className="mt-5 block">
            <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">{L("E-mail", "E-Mail")}</span>
            <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
          </label>
          <label className="mt-3 block">
            <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">{L("Password", "Passwort")}</span>
            <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} />
          </label>
          {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{error}</p>}
          <button type="submit" disabled={busy} className="mt-5 flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-brand-600 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60">
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Lock className="size-4" />} {L("Sign in", "Anmelden")}
          </button>
          <p className="mt-4 text-xs text-slate-500">{L("Your session ends when you close this tab.", "Die Sitzung endet, wenn Sie diesen Tab schließen.")}</p>
        </form>
        {process.env.NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS === "true" && (
          <div className="mt-4 rounded-xl border border-dashed border-slate-300 p-4 text-xs text-slate-500 dark:border-slate-700">
            <p className="font-medium text-slate-700 dark:text-slate-300">{L("Demo accounts (synthetic data)", "Demo-Konten (synthetische Daten)")}</p>
            <p className="mt-1">lena.fischer@ · jonas.weber@ · miriam.koch@ · tobias.braun@ · anna.schulz@musterwerk.example</p>
            <p>{L("Password", "Passwort")}: OpusDemo2026!</p>
          </div>
        )}
      </div>
    </div>
  );
}
