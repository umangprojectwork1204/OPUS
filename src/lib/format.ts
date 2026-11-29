export function formatDate(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? iso + "T00:00:00" : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function relativeTime(iso: string, now = Date.now(), lang: "en" | "de" = "en"): string {
  const diff = (now - new Date(iso).getTime()) / 1000;
  const de = lang === "de";
  if (diff < 60) return de ? "gerade eben" : "just now";
  if (diff < 3600) return de ? `vor ${Math.floor(diff / 60)} Min.` : `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return de ? `vor ${Math.floor(diff / 3600)} Std.` : `${Math.floor(diff / 3600)} h ago`;
  const days = Math.floor(diff / 86400);
  if (days === 1) return de ? "gestern" : "yesterday";
  return de ? `vor ${days} Tagen` : `${days} days ago`;
}

export function isoDay(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function uid(prefix = ""): string {
  const rnd =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(16).slice(2, 10);
  return prefix + rnd;
}
