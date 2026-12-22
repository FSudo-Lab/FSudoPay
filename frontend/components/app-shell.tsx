"use client";

import { BarChart2, Bell, CalendarDays, CircleDollarSign, ClipboardList, Clock, FileText, LayoutDashboard, LogOut, Menu, ScrollText, User, Users, Wallet, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, warmupWorkspace } from "@/lib/api";
import { needsOnboarding, useAuth } from "@/lib/auth";
import { unreadSessionRequests } from "@/lib/session-requests";
import { AuthSplash } from "./auth-splash";
import { Logo } from "./logo";
import { Button, LoadingState, PageBanner, type PageArt } from "./ui";

const ADMIN_LINKS = [
  { href: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/admin", label: "Payroll", icon: Wallet },
  { href: "/admin/salary", label: "Salary", icon: CircleDollarSign },
  { href: "/admin/employees", label: "Employees", icon: Users },
  { href: "/admin/attendance", label: "Attendance", icon: Clock },
  { href: "/admin/requests", label: "Requests", icon: ClipboardList },
  { href: "/admin/reports", label: "Reports", icon: FileText },
  { href: "/admin/notifications", label: "Notifications", icon: Bell },
  { href: "/admin/audit", label: "Audit log", icon: ScrollText },
  { href: "/admin/profile", label: "Profile", icon: User },
];

const EMPLOYEE_LINKS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/attendance", label: "Attendance", icon: Clock },
  { href: "/salary-details", label: "Salary Details", icon: CircleDollarSign },
  { href: "/my-schedule", label: "My Schedule", icon: CalendarDays },
  { href: "/requests", label: "Requests", icon: ClipboardList },
  { href: "/reports", label: "Reports", icon: BarChart2 },
  { href: "/profile", label: "Profile", icon: User },
];

function skeletonLayout(href: string): "page" | "table" | "list" | "stats-table" {
  if (href === "/admin") return "stats-table";
  if (href.includes("/employees") || href.includes("/admin/requests") || href.includes("/attendance") || href.includes("/salary")) return "table";
  if (href.includes("notifications") || href === "/requests") return "list";
  if (href === "/admin/audit") return "table";
  return "page";
}

const PAGE_BANNERS: Record<string, { art: PageArt; title: string; subtitle: string }> = {
  "/admin/dashboard": { art: "dashboard", title: "Dashboard", subtitle: "Your payroll overview." },
  "/admin": { art: "payroll", title: "Payroll", subtitle: "Monthly pay, overtime, and who is still unpaid." },
  "/admin/salary": { art: "salary", title: "Salary", subtitle: "Daily fees, work weeks, and the overtime rate." },
  "/admin/employees": { art: "people", title: "Employees", subtitle: "Add people, update their details, and review attendance." },
  "/admin/attendance": { art: "schedule", title: "Attendance", subtitle: "See when employees time in and time out, and record your own day." },
  "/admin/requests": { art: "requests", title: "Requests", subtitle: "Review requests from employees, and send overtime requests." },
  "/admin/reports": { art: "reports", title: "Reports", subtitle: "Payroll totals, unpaid employees, and overtime." },
  "/admin/notifications": { art: "notifications", title: "Notifications", subtitle: "Updates about employees, leave, and payroll." },
  "/admin/audit": { art: "reports", title: "Audit log", subtitle: "Who changed employees, pay, requests, and settings." },
  "/admin/profile": { art: "profile", title: "My Profile", subtitle: "Manage your personal information and account settings." },
  "/dashboard": { art: "dashboard", title: "Dashboard", subtitle: "Your salary, attendance, and requests for this month." },
  "/attendance": { art: "schedule", title: "Attendance", subtitle: "Time in, take a break, and look back at your days." },
  "/salary-details": { art: "payroll", title: "Salary Details", subtitle: "Your pay, overtime, and what has already been paid." },
  "/my-schedule": { art: "schedule", title: "My Schedule", subtitle: "The days you worked and your regular work week." },
  "/requests": { art: "requests", title: "Requests", subtitle: "Leave and overtime requests you have sent." },
  "/reports": { art: "reports", title: "Reports", subtitle: "A summary of your salary that you can download." },
  "/profile": { art: "profile", title: "My Profile", subtitle: "Manage your personal information and account settings." },
};

function PendingPage({ href }: { href: string }) {
  const banner = PAGE_BANNERS[href];
  return (
    <>
      {banner ? <PageBanner art={banner.art} title={banner.title} subtitle={banner.subtitle} /> : null}
      <LoadingState label="Loading page" layout={skeletonLayout(href)} />
    </>
  );
}

function countLabel(count: number) {
  return count > 99 ? "99+" : String(count);
}

function NavBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="absolute -top-1.5 -right-1.5 grid min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[10px] leading-5 font-bold text-white">
      {countLabel(count)}
    </span>
  );
}

function AdminMenu({
  pathname,
  name,
  photo,
  unread,
  pendingRequests,
  onIntent,
  onNavigate,
  onSignOut,
}: {
  pathname: string;
  name?: string;
  photo: string | null;
  unread: number;
  pendingRequests: number;
  onIntent: (href: string) => void;
  onNavigate: (href: string) => void;
  onSignOut: () => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <p className="px-5 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/45">Menu</p>
      <nav className="mt-2 flex flex-col gap-1 px-3 lg:min-h-0 lg:flex-1 lg:justify-between lg:gap-0" aria-label="HR">
        {ADMIN_LINKS.map((link) => {
          const active = pathname === link.href;
          const Icon = link.icon;
          return (
            <Link
              key={link.href}
              href={link.href}
              prefetch
              aria-current={active ? "page" : undefined}
              onPointerDown={(event) => {
                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                onIntent(link.href);
              }}
              onClick={(event) => {
                onNavigate(link.href);
                if (event.detail !== 0) event.preventDefault();
              }}
              className={`inline-flex items-center gap-3 rounded-2xl px-3 py-2 text-sm font-medium transition ${
                active ? "bg-white text-navy shadow-lg shadow-black/10" : "text-white/75 hover:bg-white/10 hover:text-white"
              }`}
            >
              <span
                className={`relative grid size-8 place-items-center rounded-xl ${active ? "bg-violet text-white" : "bg-white/10 text-white"}`}
              >
                <Icon className="size-4" />
                {link.href === "/admin/notifications" && <NavBadge count={unread} />}
                {link.href === "/admin/requests" && <NavBadge count={pendingRequests} />}
              </span>
              <span className="flex-1">{link.label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto shrink-0 border-t border-white/10 px-3 py-3 lg:mt-2 lg:py-2">
        <div className="flex items-center gap-2">
          {photo ? (
            <img src={photo} alt="" className="size-8 shrink-0 rounded-full object-cover" />
          ) : (
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-violet text-xs font-semibold text-white">
              {name?.trim().charAt(0).toUpperCase() || "H"}
            </span>
          )}
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-xs font-semibold text-white">{name}</p>
            <p className="text-[11px] text-white/60">HR</p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            aria-label="Sign out"
            title="Sign out"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-violet text-white hover:bg-violet/80"
          >
            <LogOut className="size-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

function EmployeeMenu({
  pathname,
  name,
  role,
  photo,
  pendingFromHr,
  onIntent,
  onNavigate,
  onSignOut,
  lockSetup,
}: {
  pathname: string;
  name?: string;
  role?: string;
  photo?: string;
  pendingFromHr: number;
  onIntent: (href: string) => void;
  onNavigate: (href: string) => void;
  onSignOut: () => void;
  lockSetup?: boolean;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <p className="px-5 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/45">Menu</p>
      <nav className="mt-3 flex flex-col gap-2 px-3" aria-label="Employee">
        {EMPLOYEE_LINKS.map((link) => {
          const active = pathname === link.href;
          const Icon = link.icon;
          return (
            <Link
              key={link.href}
              href={lockSetup && link.href !== "/profile" ? "/profile" : link.href}
              prefetch
              aria-current={active ? "page" : undefined}
              onPointerDown={(event) => {
                if (lockSetup || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                onIntent(link.href);
              }}
              onClick={(event) => {
                if (lockSetup && link.href !== "/profile") event.preventDefault();
                onNavigate(link.href);
                if (!lockSetup && event.detail !== 0) event.preventDefault();
              }}
              className={`inline-flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-medium transition ${
                active ? "bg-white text-navy shadow-lg shadow-black/10" : "text-white/75 hover:bg-white/10 hover:text-white"
              } ${lockSetup && link.href !== "/profile" ? "pointer-events-none opacity-40" : ""}`}
            >
              <span className={`relative grid size-8 place-items-center rounded-xl ${active ? "bg-violet text-white" : "bg-white/10 text-white"}`}>
                <Icon className="size-4" />
                {link.href === "/requests" && <NavBadge count={pendingFromHr} />}
              </span>
              <span className="flex-1">{link.label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto shrink-0 border-t border-white/10 px-3 py-3">
        <div className="flex items-center gap-2">
          {photo ? (
            <img src={photo} alt="" className="size-8 shrink-0 rounded-full object-cover" />
          ) : (
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-violet text-xs font-semibold text-white">
              {name?.trim().charAt(0).toUpperCase() || "E"}
            </span>
          )}
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-xs font-semibold text-white">{name}</p>
            <p className="text-[11px] capitalize text-white/60">{role}</p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            aria-label="Sign out"
            title="Sign out"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-violet text-white hover:bg-violet/80"
          >
            <LogOut className="size-3.5" />
          </button>
        </div>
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
  const [pendingPath, setPendingPath] = useState<string | null>(null);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [unread, setUnread] = useState(0);
  const [pendingRequests, setPendingRequests] = useState(0);
  const [pendingFromHr, setPendingFromHr] = useState(0);
  const warmed = useRef(false);
  const photo = user?.photo || null;
  const lockSetup = needsOnboarding(user);

  useEffect(() => {
    if (!user || warmed.current) return;
    warmed.current = true;
    warmupWorkspace(user.role === "admin" ? "admin" : "employee");
  }, [user]);

  useEffect(() => {
    let ignore = false;
    function load() {
      if (isAdmin) {
        api
          .notifications()
          .then((rows) => {
            if (!ignore) setUnread(rows.filter((row) => !row.read).length + unreadSessionRequests());
          })
          .catch(() => {
            if (!ignore) setUnread(unreadSessionRequests());
          });
        // Pending employee requests, plus overtime another HR user sent to this HR account.
        Promise.all([
          api.requests().catch(() => []),
          user?.employee_id ? api.myHrOvertime().catch(() => []) : Promise.resolve([]),
        ]).then(([rows, forMe]) => {
          if (ignore) return;
          setPendingRequests(
            rows.filter((row) => row.status === "pending").length + forMe.filter((row) => row.status === "pending").length,
          );
        });
        return;
      }
      api
        .myHrOvertime()
        .then((rows) => {
          if (!ignore) setPendingFromHr(rows.filter((row) => row.status === "pending").length);
        })
        .catch(() => {
          if (!ignore) setPendingFromHr(0);
        });
    }
    load();
    window.addEventListener("fsudopay-notifications", load);
    return () => {
      ignore = true;
      window.removeEventListener("fsudopay-notifications", load);
    };
  }, [isAdmin, pathname, user?.employee_id]);

  useEffect(() => {
    setMenuOpen(false);
    setPendingPath(null);
  }, [pathname]);

  useEffect(() => {
    const links = isAdmin ? ADMIN_LINKS : EMPLOYEE_LINKS;
    for (const link of links) router.prefetch(link.href);
  }, [isAdmin, router]);

  useEffect(() => {
    if (!menuOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  function signOutAndLeave() {
    setConfirmSignOut(false);
    signOut();
  }

  function askSignOut() {
    setMenuOpen(false);
    setConfirmSignOut(true);
  }

  function beginNavigate(href: string) {
    setPendingPath(href);
    if (href !== pathname) router.push(href);
  }

  if (isAdmin) {
    return (
      <div className="min-h-screen lg:flex">
        <div className="sticky top-0 z-[60] bg-navy text-white lg:hidden">
          <div className="grid grid-cols-[2.5rem_1fr_2.5rem] items-center px-4 py-3">
            <button
              type="button"
              className="grid size-10 place-items-center rounded-xl hover:bg-white/10"
              aria-expanded={menuOpen}
              aria-controls="hr-menu"
              aria-label="Open menu"
              onClick={() => setMenuOpen(true)}
            >
              <Menu className="size-5" />
            </button>
            <Link href="/admin/dashboard" aria-label="FSudoPay HR" className="justify-self-center" onClick={() => setMenuOpen(false)}>
              <Logo light />
            </Link>
          </div>
          <button
          type="button"
          tabIndex={-1}
          aria-hidden
          className={`fixed inset-0 z-0 bg-ink/50 transition-opacity duration-300 motion-reduce:transition-none lg:hidden ${
            menuOpen ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
          onClick={() => setMenuOpen(false)}
        />
        <div
          id="hr-menu"
          role="dialog"
          aria-modal={menuOpen}
          aria-label="Navigation menu"
          aria-hidden={!menuOpen}
          className={`fixed inset-y-0 left-0 z-10 flex w-72 max-w-[85vw] flex-col overflow-y-auto bg-navy text-white shadow-2xl shadow-ink/40 transition-transform duration-300 ease-out motion-reduce:transition-none lg:hidden ${
            menuOpen ? "translate-x-0" : "invisible -translate-x-full"
          }`}
        >
          <div className="flex items-center justify-between px-4 py-3">
            <Link href="/admin/dashboard" aria-label="FSudoPay HR" onClick={() => setMenuOpen(false)}>
              <Logo light />
            </Link>
            <button
              type="button"
              className="grid size-10 place-items-center rounded-xl hover:bg-white/10"
              aria-label="Close menu"
              onClick={() => setMenuOpen(false)}
            >
              <X className="size-5" />
            </button>
          </div>
          <AdminMenu
            pathname={pendingPath ?? pathname}
            name={user?.name}
            photo={photo}
            unread={unread}
            pendingRequests={pendingRequests}
            onIntent={beginNavigate}
            onNavigate={(href) => {
              setPendingPath(href);
              setMenuOpen(false);
            }}
            onSignOut={askSignOut}
          />
        </div>
        </div>
        <aside className="fixed inset-y-0 left-0 z-20 hidden h-screen w-64 flex-col overflow-hidden bg-navy text-white lg:flex">
          <div className="px-5 pt-4 pb-2">
            <Link href="/admin/dashboard" aria-label="FSudoPay HR">
              <Logo light />
            </Link>
          </div>
          <AdminMenu
            pathname={pendingPath ?? pathname}
            name={user?.name}
            photo={photo}
            unread={unread}
            pendingRequests={pendingRequests}
            onIntent={beginNavigate}
            onNavigate={setPendingPath}
            onSignOut={askSignOut}
          />
        </aside>
        <div className="min-w-0 flex-1 lg:pl-64">
          <main className="w-full px-4 py-6 sm:px-6 sm:py-10">
            {pendingPath && pendingPath !== pathname ? <PendingPage href={pendingPath} /> : children}
          </main>
        </div>
        {confirmSignOut && (
          <div className="fixed inset-0 z-[80] grid place-items-center bg-navy/70 backdrop-blur-sm px-6" onClick={() => setConfirmSignOut(false)}>
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="sign-out-title"
              className="w-full max-w-md rounded-2xl border border-line bg-white p-6 text-center shadow-xl"
              onClick={(event) => event.stopPropagation()}
            >
              <p id="sign-out-title" className="text-lg font-semibold text-heading">Sign out?</p>
              <p className="mt-2 text-sm text-muted">Are you sure you want to sign out?</p>
              <div className="mt-6 flex justify-center gap-2">
                <Button variant="outline" onClick={() => setConfirmSignOut(false)}>Cancel</Button>
                <Button onClick={signOutAndLeave}><LogOut className="size-4" /> Sign out</Button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Employee: sidebar layout
  return (
    <div className="min-h-screen lg:flex">
      {/* Mobile header */}
      <div className="sticky top-0 z-[60] bg-navy text-white lg:hidden">
        <div className="grid grid-cols-[2.5rem_1fr_2.5rem] items-center px-4 py-3">
          <button
            type="button"
            className="grid size-10 place-items-center rounded-xl hover:bg-white/10"
            aria-expanded={menuOpen}
            aria-controls="emp-menu"
            aria-label="Open menu"
            onClick={() => setMenuOpen(true)}
          >
            <Menu className="size-5" />
          </button>
          <Link href={lockSetup ? "/profile" : "/dashboard"} aria-label="FSudoPay" className="justify-self-center" onClick={() => setMenuOpen(false)}>
            <Logo light />
          </Link>
        </div>
        <button
        type="button"
        tabIndex={-1}
        aria-hidden
        className={`fixed inset-0 z-0 bg-ink/50 transition-opacity duration-300 motion-reduce:transition-none lg:hidden ${
          menuOpen ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
        onClick={() => setMenuOpen(false)}
      />
        <div
          id="emp-menu"
          role="dialog"
          aria-modal={menuOpen}
          aria-label="Navigation menu"
          aria-hidden={!menuOpen}
          className={`fixed inset-y-0 left-0 z-10 flex w-72 max-w-[85vw] flex-col overflow-y-auto bg-navy text-white shadow-2xl shadow-ink/40 transition-transform duration-300 ease-out motion-reduce:transition-none lg:hidden ${
            menuOpen ? "translate-x-0" : "invisible -translate-x-full"
          }`}
        >
          <div className="flex items-center justify-between px-4 py-3">
            <Link href={lockSetup ? "/profile" : "/dashboard"} aria-label="FSudoPay" onClick={() => setMenuOpen(false)}>
              <Logo light />
            </Link>
            <button
              type="button"
              className="grid size-10 place-items-center rounded-xl hover:bg-white/10"
              aria-label="Close menu"
              onClick={() => setMenuOpen(false)}
            >
              <X className="size-5" />
            </button>
          </div>
          <EmployeeMenu
            pathname={pendingPath ?? pathname}
            name={user?.name}
            role={user?.role}
            photo={photo ?? undefined}
            pendingFromHr={pendingFromHr}
            onIntent={beginNavigate}
            onNavigate={(href) => {
              setPendingPath(href);
              setMenuOpen(false);
            }}
            onSignOut={askSignOut}
            lockSetup={lockSetup}
          />
        </div>
      </div>
      {/* Desktop sidebar */}
      <aside className="sticky top-0 z-20 hidden h-screen w-64 shrink-0 flex-col bg-navy text-white lg:flex">
        <div className="px-5 py-5">
          <Link href={lockSetup ? "/profile" : "/dashboard"} aria-label="FSudoPay">
            <Logo light />
          </Link>
        </div>
        <EmployeeMenu
          pathname={pendingPath ?? pathname}
          name={user?.name}
          role={user?.role}
          photo={photo ?? undefined}
          pendingFromHr={pendingFromHr}
          onIntent={beginNavigate}
          onNavigate={setPendingPath}
          onSignOut={askSignOut}
          lockSetup={lockSetup}
        />
      </aside>
      {/* Content */}
      <div className="min-w-0 flex-1">
        <main className="w-full px-4 py-6 sm:px-6 sm:py-10">
            {pendingPath && pendingPath !== pathname ? <PendingPage href={pendingPath} /> : children}
        </main>
      </div>
      {/* Sign-out confirm modal */}
      {confirmSignOut && (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-navy/70 backdrop-blur-sm px-6" onClick={() => setConfirmSignOut(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="emp-sign-out-title"
            className="w-full max-w-md rounded-2xl border border-line bg-white p-6 text-center shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <p id="emp-sign-out-title" className="text-lg font-semibold text-heading">Sign out?</p>
            <p className="mt-2 text-sm text-muted">Are you sure you want to sign out?</p>
            <div className="mt-6 flex justify-center gap-2">
              <Button variant="outline" onClick={() => setConfirmSignOut(false)}>Cancel</Button>
              <Button onClick={signOutAndLeave}><LogOut className="size-4" /> Sign out</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function FullPageLoading({ label = "Loading" }: { label?: string }) {
  return (
    <div className="relative min-h-screen bg-navy">
      <AuthSplash label={label} />
    </div>
  );
}
