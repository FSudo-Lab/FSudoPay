"use client";

import { CircleDollarSign, LayoutDashboard, LogOut, Users, Wallet } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useAuth } from "@/lib/auth";
import { Logo } from "./logo";
import { Button } from "./ui";

const ADMIN_LINKS = [
  { href: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/admin", label: "Payroll", icon: Wallet },
  { href: "/admin/salary", label: "Salary", icon: CircleDollarSign },
  { href: "/admin/employees", label: "Employees", icon: Users },
];

const EMPLOYEE_LINKS = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/salary-details", label: "Salary Details" },
  { href: "/my-schedule", label: "My Schedule" },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { user, signOut } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const isAdmin = user?.role === "admin";

  function signOutAndLeave() {
    signOut();
    router.replace("/login");
  }

  const account = (
    <div className="flex items-center gap-4">
      <div className="hidden text-right sm:block">
        <p className="text-sm font-semibold text-heading">{user?.name}</p>
        <p className="text-xs capitalize text-muted">{user?.role}</p>
      </div>
      <Button variant="outline" onClick={signOutAndLeave}>
        <LogOut className="size-4" /> Sign out
      </Button>
    </div>
  );

  if (isAdmin) {
    return (
      <div className="min-h-screen lg:flex">
        <aside className="sticky top-0 z-20 bg-navy text-white lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col">
          <div className="flex items-center justify-between gap-4 px-5 py-5">
            <Link href="/admin/dashboard" aria-label="FSudoPay HR">
              <Logo light />
            </Link>
          </div>
          <p className="px-5 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/45">Menu</p>
          <nav className="mt-3 flex gap-2 overflow-x-auto px-3 pb-4 lg:flex-col lg:pb-0" aria-label="HR">
            {ADMIN_LINKS.map((link) => {
              const active = pathname === link.href;
              const Icon = link.icon;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-medium whitespace-nowrap transition ${
                    active ? "bg-white text-navy shadow-lg shadow-black/10" : "text-white/75 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <span
                    className={`grid size-8 place-items-center rounded-xl ${active ? "bg-violet text-white" : "bg-white/10 text-white"}`}
                  >
                    <Icon className="size-4" />
                  </span>
                  {link.label}
                </Link>
              );
            })}
          </nav>
          <div className="mt-auto border-t border-white/10 p-4">
            <div className="flex items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-violet text-sm font-semibold text-white">
                {user?.name?.trim().charAt(0).toUpperCase() || "H"}
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-white">{user?.name}</p>
                <p className="text-xs text-white/60">HR</p>
              </div>
            </div>
            <Button variant="outline" className="mt-3 w-full" onClick={signOutAndLeave}>
              <LogOut className="size-4" /> Sign out
            </Button>
          </div>
        </aside>
        <div className="min-w-0 flex-1">
          <main className="w-full max-w-6xl px-6 py-10">{children}</main>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-line bg-paper/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-8">
            <Link href="/" aria-label="FSudoPay home">
              <Logo />
            </Link>
            <nav className="flex items-center gap-1" aria-label="Main">
              {EMPLOYEE_LINKS.map((l) => {
                const active = pathname === l.href;
                return (
                  <Link
                    key={l.href}
                    href={l.href}
                    aria-current={active ? "page" : undefined}
                    className={`rounded-full px-4 py-2 text-sm font-medium transition ${
                      active ? "bg-violet/10 text-violet" : "text-muted hover:text-violet"
                    }`}
                  >
                    {l.label}
                  </Link>
                );
              })}
            </nav>
          </div>
          {account}
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-10">{children}</main>
    </div>
  );
}

export function FullPageLoading() {
  return (
    <div className="grid min-h-screen place-items-center text-sm text-muted" role="status">
      Loading…
    </div>
  );
}
