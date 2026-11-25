"use client";

import { LogOut } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useAuth } from "@/lib/auth";
import { Logo } from "./logo";
import { Button } from "./ui";

const ADMIN_LINKS = [
  { href: "/admin", label: "Payroll" },
  { href: "/admin/employees", label: "Employees" },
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

  const links = user?.role === "admin" ? ADMIN_LINKS : EMPLOYEE_LINKS;

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-line bg-paper/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-8">
            <Link href="/" aria-label="FSudoPay home">
              <Logo />
            </Link>
            <nav className="flex items-center gap-1" aria-label="Main">
              {links.map((l) => {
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
          <div className="flex items-center gap-4">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-semibold text-heading">{user?.name}</p>
              <p className="text-xs capitalize text-muted">{user?.role}</p>
            </div>
            <Button
              variant="outline"
              onClick={() => {
                signOut();
                router.replace("/login");
              }}
            >
              <LogOut className="size-4" /> Sign out
            </Button>
          </div>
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
