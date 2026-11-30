// Minimal typed client for the OPUS backend API (live mode).
// Live mode is enabled at build time with NEXT_PUBLIC_API_URL; without it the app runs the in-browser demo.

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
export const LIVE = API_URL.length > 0;

const SESSION_KEY = "opus-session";

export interface Membership {
  tenant_id: string;
  tenant_slug: string;
  tenant_name: string;
  role: string;
}

export interface Session {
  token: string;
  expiresAt: number;
  user: { id: string; email: string; name: string; locale: string };
  tenant: Membership;
  permissions: string[];
  memberships: Membership[];
}

// The token lives in sessionStorage (cleared when the tab closes), never in a cookie or localStorage.
export function getSession(): Session | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Session;
    return s.expiresAt > Date.now() ? s : null;
  } catch {
    return null;
  }
}

function saveSession(s: Session) {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
  } catch {
    /* private mode: session lasts for this page only */
  }
}

export function clearSession() {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {}
  if (typeof window !== "undefined") window.dispatchEvent(new Event("opus-session-ended"));
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details: Record<string, unknown> = {}) {
    super(message);
  }
}

interface Options {
  method?: string;
  json?: unknown;
  form?: FormData;
  text?: boolean;
  blob?: boolean;
}

export async function api<T = unknown>(path: string, opts: Options = {}): Promise<T> {
  const session = getSession();
  const headers: Record<string, string> = {};
  if (session) headers.Authorization = `Bearer ${session.token}`;
  let body: BodyInit | undefined;
  if (opts.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.json);
  } else if (opts.form) body = opts.form;

  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/v1${path}`, { method: opts.method ?? (body ? "POST" : "GET"), headers, body });
  } catch {
    throw new ApiError(0, "network", "The OPUS API is not reachable. Is the backend running?");
  }
  if (res.status === 401 && session) clearSession();
  if (!res.ok) {
    let code = "http_error";
    let message = `Request failed (HTTP ${res.status}).`;
    let details: Record<string, unknown> = {};
    try {
      const e = (await res.json()).error;
      code = e.code ?? code;
      message = e.message ?? message;
      details = e.details ?? {};
    } catch {}
    throw new ApiError(res.status, code, message, details);
  }
  if (opts.blob) return (await res.blob()) as T;
  if (opts.text) return (await res.text()) as T;
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export async function login(email: string, password: string): Promise<Session> {
  const r = await fetch(`${API_URL}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  }).catch(() => {
    throw new ApiError(0, "network", "The OPUS API is not reachable. Is the backend running?");
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, data?.error?.code ?? "error", data?.error?.message ?? "Sign-in failed.");
  const s: Session = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in - 30) * 1000,
    user: data.user,
    tenant: data.tenant,
    permissions: data.permissions,
    memberships: data.memberships,
  };
  saveSession(s);
  return s;
}

export async function logoutEverywhere() {
  try {
    await api("/auth/logout-all", { method: "POST" });
  } finally {
    clearSession();
  }
}

export async function downloadOriginal(invoiceId: string, fileName: string) {
  const blob = await api<Blob>(`/invoices/${encodeURIComponent(invoiceId)}/document`, { blob: true });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(a.href);
}
