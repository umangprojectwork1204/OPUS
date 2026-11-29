"use client";
import { AppShell } from "@/components/app-shell";
import { ToastProvider } from "@/components/toast";
import { StoreProvider } from "@/lib/store";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <StoreProvider>
      <ToastProvider>
        <AppShell>{children}</AppShell>
      </ToastProvider>
    </StoreProvider>
  );
}
