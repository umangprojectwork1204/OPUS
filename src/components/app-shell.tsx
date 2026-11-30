"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  CheckSquare,
  ChevronDown,
  FileText,
  LayoutDashboard,
  Menu,
  PackageSearch,
  ScrollText,
  Search,
  Settings,
  Upload,
  X,
  CornerDownLeft,
} from "lucide-react";
import { Logo } from "./logo";
import { ThemeToggle } from "./theme-toggle";
import { cn, Skeleton, StatusBadge } from "./ui";
import { useStore } from "@/lib/store";
import { LanguageToggle, useT } from "@/lib/i18n";
import { formatMoney } from "@/lib/money";
import { TENANT } from "@/lib/seed";

export function AppShell({ children }: { children: React.ReactNode }) {
  const { hydrated, state, user, mode, loadError } = useStore();
  const { t, L } = useT();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => setMobileOpen(false), [pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const counts = useMemo(() => {
    const inv = state.invoices;
    const myApprovals =
      user.role === "approver" || user.role === "manager"
        ? inv.filter((i) => i.status === "awaiting_approval").length
        : 0;
    return {
      exceptions: inv.filter((i) => ["exception", "returned", "on_hold"].includes(i.status)).length,
      approvals: myApprovals || inv.filter((i) => i.status === "awaiting_approval").length,
    };
  }, [state.invoices, user.role]);

  const nav = [
    { href: "/app/", label: t("nav.dashboard"), icon: LayoutDashboard },
    { href: "/app/invoices/", label: t("nav.invoices"), icon: FileText, badge: counts.exceptions, badgeTone: "amber" },
    { href: "/app/approvals/", label: t("nav.approvals"), icon: CheckSquare, badge: counts.approvals, badgeTone: "blue" },
    { href: "/app/upload/", label: t("nav.upload"), icon: Upload },
    { href: "/app/purchase-orders/", label: t("nav.purchaseOrders"), icon: PackageSearch },
    { href: "/app/knowledge/", label: t("nav.knowledge"), icon: BookOpen },
    { href: "/app/audit/", label: t("nav.audit"), icon: ScrollText },
    { href: "/app/settings/", label: t("nav.settings"), icon: Settings },
  ];
  const isActive = (href: string) => (href === "/app/" ? pathname === "/app" || pathname === "/app/" : pathname.startsWith(href.slice(0, -1)));

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center justify-between px-5">
        <Link href="/" aria-label="OPUS home"><Logo /></Link>
        <button className="rounded-md p-1 text-slate-400 lg:hidden" onClick={() => setMobileOpen(false)} aria-label={t("nav.closeMenu")}><X className="size-5" /></button>
      </div>
      <div className="mx-3 mb-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-900">
        <p className="text-[11px] uppercase tracking-wide text-slate-400">{t("nav.organisation")}</p>
        <p className="truncate text-sm font-medium">{TENANT.name}</p>
      </div>
      <nav className="flex-1 space-y-0.5 px-3" aria-label="App">
        {nav.map((n) => {
          const active = isActive(n.href);
          return (
            <Link
              key={n.href}
              href={n.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                active
                  ? "bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-100",
              )}
            >
              <n.icon className={cn("size-4", active ? "text-brand-600 dark:text-brand-400" : "text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-300")} />
              <span className="flex-1">{n.label}</span>
              {hydrated && !!n.badge && (
                <span className={cn("tabular rounded-full px-1.5 py-0.5 text-[11px] font-semibold", n.badgeTone === "amber" ? "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300" : "bg-brand-100 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300")}>
                  {n.badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
      <div className="m-3 rounded-xl border border-dashed border-slate-300 p-3 text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
        <p className="font-medium text-slate-700 dark:text-slate-300">{mode === "live" ? L("Live system", "Live-System") : t("nav.demoTitle")}</p>
        <p className="mt-1">{mode === "live" ? L("Connected to the OPUS API. All actions are checked and recorded on the server.", "Verbunden mit der OPUS-API. Alle Aktionen werden serverseitig geprüft und protokolliert.") : t("nav.demoText")}</p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-slate-200 bg-white lg:block dark:border-slate-800 dark:bg-slate-950">{sidebar}</aside>
      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="animate-in absolute inset-y-0 left-0 w-72 border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">{sidebar}</aside>
        </div>
      )}

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/80 px-4 backdrop-blur-xl sm:px-6 dark:border-slate-800 dark:bg-slate-950/80">
          <button className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden dark:hover:bg-slate-800" onClick={() => setMobileOpen(true)} aria-label={t("nav.openMenu")}>
            <Menu className="size-5" />
          </button>
          <button
            onClick={() => setPaletteOpen(true)}
            className="flex h-9 w-full max-w-md items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-400 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
          >
            <Search className="size-4" />
            <span className="flex-1 truncate text-left"><span className="sm:hidden">{t("nav.searchShort")}</span><span className="hidden sm:inline">{t("nav.search")}</span></span>
            <kbd className="hidden rounded border border-slate-200 bg-white px-1.5 py-0.5 font-sans text-[10px] font-medium text-slate-500 sm:inline dark:border-slate-700 dark:bg-slate-800">Ctrl K</kbd>
          </button>
          <div className="ml-auto flex items-center gap-1">
            <LanguageToggle className="hidden sm:flex" />
            <ThemeToggle />
            <RoleSwitcher />
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:py-8">
          {loadError && <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/50 dark:bg-rose-500/10 dark:text-rose-200">{loadError}</p>}
          {hydrated ? children : <LoadingSkeleton />}
        </main>
      </div>
      {paletteOpen && <CommandPalette onClose={() => setPaletteOpen(false)} nav={nav} />}
    </div>
  );
}

function RoleSwitcher() {
  const { user, users, setUser, hydrated, mode, logout } = useStore();
  const { t, L } = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  if (!hydrated) return <Skeleton className="h-9 w-40" />;
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800" aria-haspopup="menu" aria-expanded={open}>
        <span className="grid size-8 place-items-center rounded-full bg-gradient-to-br from-brand-400 to-brand-700 text-xs font-semibold text-white">{user.initials}</span>
        <span className="hidden text-left sm:block">
          <span className="block text-sm font-medium leading-tight">{user.name}</span>
          <span className="block text-[11px] leading-tight text-slate-500">{t(`role.${user.role}`)}</span>
        </span>
        <ChevronDown className="size-4 text-slate-400" />
      </button>
      {open && (
        <div className="animate-in absolute right-0 mt-2 w-72 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-800 dark:bg-slate-900" role="menu">
          {mode === "live" ? (
            <div className="px-2.5 py-2">
              <p className="text-sm font-medium">{user.name}</p>
              <p className="text-xs text-slate-500">{t(`role.${user.role}`)} · {user.title}</p>
              <button onClick={() => logout?.()} className="mt-3 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">{L("Sign out", "Abmelden")}</button>
            </div>
          ) : <p className="px-2.5 pb-1.5 pt-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">{t("nav.actAs")}</p>}
          {mode === "demo" && users.map((u) => (
            <button
              key={u.id}
              role="menuitemradio"
              aria-checked={u.id === user.id}
              onClick={() => { setUser(u.id); setOpen(false); }}
              className={cn("flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800", u.id === user.id && "bg-brand-50 dark:bg-brand-500/10")}
            >
              <span className="grid size-8 place-items-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">{u.initials}</span>
              <span className="flex-1">
                <span className="block text-sm font-medium">{u.name}</span>
                <span className="block text-xs text-slate-500">{t(`role.${u.role}`)} · {u.title}</span>
              </span>
            </button>
          ))}
          <div className="mt-1 border-t border-slate-100 px-2.5 pb-1 pt-2 sm:hidden dark:border-slate-800"><LanguageToggle className="w-fit" /></div>
        </div>
      )}
    </div>
  );
}

function CommandPalette({ onClose, nav }: { onClose: () => void; nav: { href: string; label: string; icon: React.ComponentType<{ className?: string }> }[] }) {
  const { state } = useStore();
  const { t } = useT();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);

  const items = useMemo(() => {
    const term = q.trim().toLowerCase();
    const pages = nav
      .filter((n) => !term || n.label.toLowerCase().includes(term))
      .map((n) => ({ key: n.href, href: n.href, title: n.label, sub: t("nav.page"), icon: n.icon, status: undefined }));
    const invoices = state.invoices
      .filter((i) => !term || [i.id, i.number, i.supplierName, i.poNumber].some((x) => x.toLowerCase().includes(term)))
      .slice(0, 8)
      .map((i) => ({ key: i.id, href: `/app/invoice/?id=${i.id}`, title: `${i.id} · ${i.supplierName || t("common.unknownSupplier")}`, sub: `${i.number || "—"} · ${formatMoney(i.grossCents)}`, icon: FileText, status: i.status }));
    return [...pages, ...invoices];
  }, [q, nav, state.invoices, t]);

  useEffect(() => setIdx(0), [q]);
  const go = (href: string) => { router.push(href); onClose(); };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-[12vh]" role="dialog" aria-modal="true" aria-label="Search">
      <div className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm" onClick={onClose} />
      <div className="animate-in relative w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3 border-b border-slate-100 px-4 dark:border-slate-800">
          <Search className="size-4 text-slate-400" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "ArrowDown") { e.preventDefault(); setIdx((i) => Math.min(i + 1, items.length - 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setIdx((i) => Math.max(i - 1, 0)); }
              if (e.key === "Enter" && items[idx]) go(items[idx].href);
            }}
            placeholder={t("nav.paletteHint")}
            className="h-14 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400"
            aria-label="Search"
          />
          <kbd className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-400 dark:border-slate-700">ESC</kbd>
        </div>
        <ul className="max-h-[50vh] overflow-y-auto p-2">
          {items.length === 0 && <li className="px-3 py-8 text-center text-sm text-slate-500">{t("nav.noResults", { q })}</li>}
          {items.map((it, i) => (
            <li key={it.key}>
              <button
                onMouseEnter={() => setIdx(i)}
                onClick={() => go(it.href)}
                className={cn("flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left", i === idx && "bg-slate-100 dark:bg-slate-800")}
              >
                <it.icon className="size-4 text-slate-400" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{it.title}</span>
                  <span className="block truncate text-xs text-slate-500">{it.sub}</span>
                </span>
                {it.status && <StatusBadge status={it.status} />}
                {i === idx && <CornerDownLeft className="size-3.5 text-slate-400" />}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function LoadingSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-8 w-64" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}
      </div>
      <Skeleton className="h-80" />
    </div>
  );
}
