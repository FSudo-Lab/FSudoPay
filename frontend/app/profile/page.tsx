"use client";

import { Building2, CalendarDays, Mail, MapPin, Shield, User } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AppShell, FullPageLoading } from "@/components/app-shell";
import { Card, ErrorNote, PageBanner, StatCard } from "@/components/ui";
import { api, ApiError, type PayrollDetail } from "@/lib/api";
import { useAuth, useRequireRole } from "@/lib/auth";
import { formatPeso } from "@/lib/format";

function InfoRow({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-start gap-3 py-3 border-b border-line last:border-0">
      <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl bg-violet/10 text-violet">
        {icon}
      </span>
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">{label}</p>
        <p className="mt-0.5 text-sm font-medium text-heading">{value || "—"}</p>
      </div>
    </div>
  );
}

export default function ProfilePage() {
  const { ready } = useRequireRole("employee");
  const { user } = useAuth();
  const [yearData, setYearData] = useState<PayrollDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    api
      .months()
      .then((months) => {
        const year = new Date().getFullYear();
        const ym = months.filter((m) => m.startsWith(`${year}-`));
        if (ym.length === 0) { setLoading(false); return; }
        return Promise.all(ym.map((m) => api.mySalary(m))).then((rows) => {
          setYearData(rows);
          setLoading(false);
        });
      })
      .catch((e: ApiError) => { setError(e.message); setLoading(false); });
  }, [ready]);

  const stats = useMemo(() => {
    if (yearData.length === 0) return null;
    const ytd = yearData.reduce((s, d) => s + d.total_salary, 0);
    const totalDays = yearData.reduce((s, d) => s + d.days_worked, 0);
    const totalOt = yearData.reduce((s, d) => s + d.ot_days, 0);
    return { ytd, totalDays, totalOt, monthCount: yearData.length };
  }, [yearData]);

  const initials = user?.name
    ? user.name.trim().split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase()
    : "E";

  const memberSince = useMemo(() => {
    // We don't have a join date in the API, show the earliest payroll month as a proxy
    if (yearData.length === 0) return null;
    const sorted = [...yearData].sort((a, b) => a.month.localeCompare(b.month));
    const [y, m] = sorted[0].month.split("-").map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString("en-PH", { month: "long", year: "numeric" });
  }, [yearData]);

  if (!ready || loading) return <FullPageLoading />;

  return (
    <AppShell>
      <PageBanner art="profile" title="My Profile" subtitle="Manage your personal information and account settings." />

      {error && (
        <div className="mb-6">
          <ErrorNote message={error} />
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
        {/* Avatar card */}
        <div className="space-y-6">
          <Card className="flex flex-col items-center py-8 text-center">
            <div className="grid size-24 place-items-center rounded-full bg-linear-to-br from-navy to-violet text-3xl font-bold text-white shadow-lg">
              {initials}
            </div>
            <h2 className="mt-4 text-xl font-semibold text-heading">{user?.name}</h2>
            <p className="mt-1 capitalize text-sm text-muted">{user?.role}</p>
            {user?.position && (
              <span className="mt-3 inline-flex items-center rounded-full bg-violet/10 px-3 py-1 text-xs font-semibold text-violet">
                {user.position}
              </span>
            )}
            {memberSince && (
              <p className="mt-4 text-xs text-muted">
                Active since {memberSince}
              </p>
            )}
          </Card>

          {/* Year stats */}
          {stats && (
            <Card>
              <h3 className="mb-4 text-sm font-semibold uppercase tracking-[0.12em] text-muted">
                {new Date().getFullYear()} Summary
              </h3>
              <div className="space-y-3">
                <div className="flex justify-between text-sm">
                  <span className="text-muted">Earned YTD</span>
                  <span className="font-semibold text-heading tabular-nums">{formatPeso(stats.ytd)}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-muted">Days worked</span>
                  <span className="font-semibold text-heading tabular-nums">{stats.totalDays}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-muted">OT days</span>
                  <span className="font-semibold text-heading tabular-nums">{stats.totalOt}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-muted">Months on record</span>
                  <span className="font-semibold text-heading tabular-nums">{stats.monthCount}</span>
                </div>
              </div>
            </Card>
          )}
        </div>

        {/* Details */}
        <div className="space-y-6">
          <Card>
            <h3 className="mb-2 text-xl font-semibold text-heading">Account Details</h3>
            <div className="mt-4">
              <InfoRow
                icon={<User className="size-4" />}
                label="Full Name"
                value={user?.name ?? "—"}
              />
              <InfoRow
                icon={<Mail className="size-4" />}
                label="Email"
                value={user?.email ?? "—"}
              />
              <InfoRow
                icon={<Shield className="size-4" />}
                label="Role"
                value={user?.role ? user.role.charAt(0).toUpperCase() + user.role.slice(1) : "—"}
              />
              <InfoRow
                icon={<Building2 className="size-4" />}
                label="Position"
                value={user?.position ?? "—"}
              />
              <InfoRow
                icon={<MapPin className="size-4" />}
                label="Address"
                value={user?.location ?? "—"}
              />
              {user?.employee_id && (
                <InfoRow
                  icon={<CalendarDays className="size-4" />}
                  label="Employee ID"
                  value={user.employee_id}
                />
              )}
            </div>
          </Card>

          {/* Year-to-date stat cards */}
          {stats && (
            <div className="grid gap-4 sm:grid-cols-2">
              <StatCard
                accent
                label="Total earned this year"
                value={formatPeso(stats.ytd)}
                hint={`${stats.monthCount} months of payroll`}
              />
              <StatCard
                label="Days worked this year"
                value={stats.totalDays}
                hint={`${stats.totalOt} overtime day${stats.totalOt !== 1 ? "s" : ""}`}
              />
            </div>
          )}

          {/* Payroll history table */}
          {yearData.length > 0 && (
            <Card>
              <h3 className="mb-4 text-xl font-semibold text-heading">Recent Payroll</h3>
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-xs uppercase tracking-[0.12em] text-muted">
                    <th className="pb-3 font-semibold">Month</th>
                    <th className="pb-3 text-right font-semibold">Days</th>
                    <th className="pb-3 text-right font-semibold">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {[...yearData]
                    .sort((a, b) => b.month.localeCompare(a.month))
                    .slice(0, 6)
                    .map((r) => {
                      const [y, m] = r.month.split("-").map(Number);
                      const label = new Date(y, m - 1, 1).toLocaleDateString("en-PH", { month: "long", year: "numeric" });
                      return (
                        <tr key={r.month} className="border-b border-line/60 last:border-0">
                          <td className="py-3 font-medium text-heading">{label}</td>
                          <td className="py-3 text-right tabular-nums text-muted">{r.days_worked}d</td>
                          <td className="py-3 text-right font-semibold tabular-nums text-heading">
                            {formatPeso(r.total_salary)}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </Card>
          )}
        </div>
      </div>
    </AppShell>
  );
}
