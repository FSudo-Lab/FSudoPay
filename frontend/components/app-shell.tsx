"use client";

import { BarChart2, CalendarDays, CircleDollarSign, ClipboardList, LayoutDashboard, LogOut, Menu, User, Users, Wallet, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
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
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/salary-details", label: "Salary Details", icon: CircleDollarSign },
  { href: "/my-schedule", label: "My Schedule", icon: CalendarDays },
  { href: "/requests", label: "Requests", icon: ClipboardList },
  { href: "/reports", label: "Reports", icon: BarChart2 },
  { href: "/profile", label: "Profile", icon: User },
];

function EmployeeMenu({
  pathname,
  name,
  role,
  onNavigate,
  onSignOut,
}: {
  pathname: string;
  name?: string;
  role?: string;
  onNavigate: () => void;
  onSignOut: () => void;
}) {
  return (
    <div className="flex flex-1 flex-col">
      <p className="px-5 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/45">Menu</p>
      <nav className="mt-3 flex flex-col gap-2 px-3" aria-label="Employee">
        {EMPLOYEE_LINKS.map((link) => {
          const active = pathname === link.href;
          const Icon = link.icon;
          return (
            <Link
              key={link.href}
              href={link.href}
              aria-current={active ? "page" : undefined}
              onClick={onNavigate}
              className={`inline-flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-medium transition ${
                active ? "bg-white text-navy shadow-lg shadow-black/10" : "text-white/75 hover:bg-white/10 hover:text-white"
              }`}
            >
              <span className={`grid size-8 place-items-center rounded-xl ${active ? "bg-violet text-white" : "bg-white/10 text-white"}`}>
                <Icon className="size-4" />
              </span>
              <span className="flex-1">{link.label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="mt-4 border-t border-white/10 p-4 lg:mt-auto">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-violet text-sm font-semibold text-white">
            {name?.trim().charAt(0).toUpperCase() || "E"}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white">{name}</p>
            <p className="text-xs capitalize text-white/60">{role}</p>
          </div>
        </div>
        <Button variant="outline" className="mt-3 w-full" onClick={onSignOut}>
          <LogOut className="size-4" /> Sign out
        </Button>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user, signOut } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const isAdmin = user?.role === "admin";
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  function signOutAndLeave() {
    signOut();
    router.replace("/login");
  }

  function askSignOut() {
    setMenuOpen(false);
    setConfirmSignOut(true);
  }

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
                  <span className={`grid size-8 place-items-center rounded-xl ${active ? "bg-violet text-white" : "bg-white/10 text-white"}`}>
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

  // Employee: sidebar layout
  return (
    <div className="min-h-screen lg:flex">
      {/* Mobile header */}
      <div className="sticky top-0 z-40 bg-navy text-white lg:hidden">
        <div className="grid grid-cols-[2.5rem_1fr_2.5rem] items-center px-4 py-3">
          <button
            type="button"
            className="grid size-10 place-items-center rounded-xl hover:bg-white/10"
            aria-expanded={menuOpen}
            aria-controls="emp-menu"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
          <Link href="/dashboard" aria-label="FSudoPay" className="justify-self-center" onClick={() => setMenuOpen(false)}>
            <Logo light />
          </Link>
        </div>
        {menuOpen && (
          <div id="emp-menu" className="max-h-[calc(100dvh-4.5rem)] overflow-y-auto border-t border-white/10 pb-2">
            <EmployeeMenu
              pathname={pathname}
              name={user?.name}
              role={user?.role}
              onNavigate={() => setMenuOpen(false)}
              onSignOut={askSignOut}
            />
          </div>
        )}
      </div>
      {menuOpen && (
        <button
          type="button"
          className="fixed inset-0 z-30 bg-navy/40 lg:hidden"
          aria-label="Close menu"
          onClick={() => setMenuOpen(false)}
        />
      )}
      {/* Desktop sidebar */}
      <aside className="sticky top-0 z-20 hidden h-screen w-64 shrink-0 flex-col bg-navy text-white lg:flex">
        <div className="px-5 py-5">
          <Link href="/dashboard" aria-label="FSudoPay">
            <Logo light />
          </Link>
        </div>
        <EmployeeMenu
          pathname={pathname}
          name={user?.name}
          role={user?.role}
          onNavigate={() => undefined}
          onSignOut={askSignOut}
        />
      </aside>
      {/* Content */}
      <div className="min-w-0 flex-1">
        <main className="w-full px-4 py-6 sm:px-6 sm:py-10">{children}</main>
      </div>
      {/* Sign-out confirm modal */}
      {confirmSignOut && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/40 px-6" onClick={() => setConfirmSignOut(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="emp-sign-out-title"
            className="w-full max-w-md rounded-2xl border border-line bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <p id="emp-sign-out-title" className="text-lg font-semibold text-heading">Sign out?</p>
            <p className="mt-2 text-sm text-muted">Are you sure you want to sign out?</p>
            <div className="mt-6 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setConfirmSignOut(false)}>Cancel</Button>
              <Button onClick={signOutAndLeave}><LogOut className="size-4" /> Sign out</Button>
            </div>
          </div>
        </div>
      )}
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
