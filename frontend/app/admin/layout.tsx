"use client";

import type { ReactNode } from "react";
import { AppShell, FullPageLoading } from "@/components/app-shell";
import { useRequireRole } from "@/lib/auth";

export default function AdminLayout({ children }: { children: ReactNode }) {
  const { ready } = useRequireRole("admin");
  if (!ready) return <FullPageLoading />;
  return <AppShell>{children}</AppShell>;
}
