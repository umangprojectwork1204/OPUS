"use client";
import { AppShell } from "@/components/app-shell";
import { ToastProvider } from "@/components/toast";
import { LIVE } from "@/lib/api";
import { LiveStoreProvider } from "@/lib/live-store";
import { DemoStoreProvider } from "@/lib/store";

// Build-time switch: NEXT_PUBLIC_API_URL set → live mode against the OPUS API; otherwise the in-browser demo.
const Provider = LIVE ? LiveStoreProvider : DemoStoreProvider;

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Provider>
      <ToastProvider>
        <AppShell>{children}</AppShell>
      </ToastProvider>
    </Provider>
  );
}
