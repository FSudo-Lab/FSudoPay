"use client";

import { useEffect, useState } from "react";
import { Card, ErrorNote, LoadError, LoadingState, PageBanner, Shimmer, StatCard } from "@/components/ui";
import { api, type Employee, type PayrollSummary } from "@/lib/api";
import { loadErrorMessage } from "@/lib/errors";
import { useRequireRole } from "@/lib/auth";
import { formatMonth, formatPeso } from "@/lib/format";

export default function HrDashboard() {
  const { ready, user } = useRequireRole("admin");
  const now = useNow();
  const greeting = greetingFor(now);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [summary, setSummary] = useState<PayrollSummary | null>(null);
  const [hourlyRate, setHourlyRate] = useState<number | null>(null);
  const [holidayCount, setHolidayCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [peopleError, setPeopleError] = useState<string | null>(null);
  const [listTick, setListTick] = useState(0);
  const [peopleReady, setPeopleReady] = useState(false);
  const [summaryReady, setSummaryReady] = useState(false);
  const [settingsReady, setSettingsReady] = useState(false);

  useEffect(() => {
    if (!ready) return;
    let active = true;
    api
      .employees()
      .then((rows) => {
        if (!active) return;
        setEmployees(rows);
        setPeopleError(null);
      })
      .catch((e: unknown) => {
        if (active) setPeopleError(loadErrorMessage(e, "employees"));
      })
      .finally(() => {
        if (active) setPeopleReady(true);
      });
    api
      .settings()
      .then((settings) => {
        if (!active) return;
        setHourlyRate(settings.ot_hourly_rate);
        setHolidayCount(settings.holidays.length);
      })
      .catch((e: unknown) => {
        if (active) setError(loadErrorMessage(e, "settings"));
      })
      .finally(() => {
        if (active) setSettingsReady(true);
      });
    api
      .months()
      .then((months) => (months[0] ? api.payroll(months[0]) : null))
      .then((next) => {
        if (active) setSummary(next);
      })
      .catch((e: unknown) => {
        if (active) setError(loadErrorMessage(e, "payroll"));
      })
      .finally(() => {
        if (active) setSummaryReady(true);
      });
    return () => {
      active = false;
    };
  }, [ready, listTick]);

  const jobs = new Map<string, number>();
  for (const employee of employees) {
    jobs.set(employee.position, (jobs.get(employee.position) ?? 0) + 1);
  }
  const jobRows = [...jobs.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const recent = [...employees]
    .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""))
    .slice(0, 5);
  const otDays = summary?.rows.reduce((total, row) => total + row.ot_days, 0) ?? 0;
  const holidayDays = summary?.rows.reduce((total, row) => total + row.holiday_days, 0) ?? 0;

  return (
    <>
      <PageBanner
        art="dashboard"
        title="Dashboard"
        subtitle={`${greeting}${user?.name ? `, ${user.name}` : ""}. ${formatToday(now)}`}
      >
        <p className="text-2xl font-semibold tracking-tight text-heading tabular-nums">{formatManilaClock(now)}</p>
      </PageBanner>

      {error && (
        <div className="mb-6">
          <ErrorNote message={error} />
        </div>
      )}

      {!peopleReady && !summaryReady && !settingsReady ? (
        <LoadingState label="Loading dashboard" />
      ) : (
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {peopleReady ? (
            <StatCard accent label="Employees" value={employees.length} hint={`${jobRows.length} jobs`} />
          ) : (
            <StatGhost accent />
          )}
          {summaryReady ? (
            <StatCard
              label="Payroll this month"
              value={summary ? formatPeso(summary.total_payroll) : "—"}
              hint={summary ? formatMonth(summary.month) : undefined}
            />
          ) : (
            <StatGhost />
          )}
          {summaryReady ? (
            <StatCard label="Unpaid" value={summary ? formatPeso(summary.total_unpaid) : "—"} />
          ) : (
            <StatGhost />
          )}
          {summaryReady ? (
            <StatCard
              label="Paid employees"
              value={summary ? `${summary.paid_count} / ${summary.employee_count}` : "—"}
            />
          ) : (
            <StatGhost />
          )}
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <h2 className="text-lg font-semibold text-heading">Employees by job</h2>
            {peopleReady ? (
              <ul className="mt-4 divide-y divide-line">
                {jobRows.map(([job, count]) => (
                  <li key={job} className="flex items-center justify-between py-3 text-sm">
                    <span className="text-heading">{job}</span>
                    <span className="font-semibold text-violet">{count}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="mt-4 space-y-3" role="status" aria-label="Loading jobs">
                {Array.from({ length: 5 }, (_, index) => (
                  <div key={index} className="flex items-center justify-between py-2">
                    <Shimmer className="h-3 w-36" />
                    <Shimmer className="h-3 w-8" />
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <h2 className="text-lg font-semibold text-heading">This month</h2>
            {summaryReady ? (
              <dl className="mt-4 space-y-3 text-sm">
                <SummaryRow label="Paid" value={summary ? formatPeso(summary.total_paid) : "—"} />
                <SummaryRow label="Unpaid" value={summary ? formatPeso(summary.total_unpaid) : "—"} />
                <SummaryRow label="Overtime days" value={String(otDays)} />
                <SummaryRow label="Holiday days worked" value={String(holidayDays)} />
              </dl>
            ) : (
              <div className="mt-4 space-y-3" role="status" aria-label="Loading this month">
                {Array.from({ length: 4 }, (_, index) => (
                  <div key={index} className="flex items-center justify-between">
                    <Shimmer className="h-3 w-28" />
                    <Shimmer className="h-3 w-16" />
                  </div>
                ))}
              </div>
            )}
            <h2 className="mt-8 text-lg font-semibold text-heading">Rates</h2>
            {settingsReady ? (
              <dl className="mt-4 space-y-3 text-sm">
                <SummaryRow label="Overtime" value={hourlyRate === null ? "—" : `${formatPeso(hourlyRate)} / hour`} />
                <SummaryRow label="Holiday" value="2 × daily fee" />
                <SummaryRow label="Holiday dates" value={String(holidayCount)} />
              </dl>
            ) : (
              <div className="mt-4 space-y-3" role="status" aria-label="Loading rates">
                {Array.from({ length: 3 }, (_, index) => (
                  <div key={index} className="flex items-center justify-between">
                    <Shimmer className="h-3 w-24" />
                    <Shimmer className="h-3 w-20" />
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        <Card>
          <h2 className="text-lg font-semibold text-heading">Recently added employees</h2>
          {!peopleReady ? (
            <div className="mt-4 space-y-3" role="status" aria-label="Loading recent employees">
              {Array.from({ length: 4 }, (_, index) => (
                <div key={index} className="flex items-center justify-between gap-3 py-2">
                  <div className="flex flex-1 items-center gap-3">
                    <Shimmer className="size-10 rounded-full" />
                    <div className="flex-1 space-y-2">
                      <Shimmer className="h-3 w-40" />
                      <Shimmer className="h-3 w-24" />
                    </div>
                  </div>
                  <Shimmer className="h-3 w-20" />
                </div>
              ))}
            </div>
          ) : peopleError ? (
            <LoadError message={peopleError} onRetry={() => setListTick((n) => n + 1)} />
          ) : recent.length === 0 ? (
            <p className="mt-4 text-sm text-muted">No employees yet.</p>
          ) : (
            <ul className="mt-4 divide-y divide-line">
              {recent.map((employee) => (
                <li key={employee.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-semibold text-heading">{employee.name}</p>
                    <p className="text-muted">
                      {employee.position}
                      {employee.department ? ` · ${employee.department}` : ""}
                    </p>
                    {employee.email ? <p className="text-muted">{employee.email}</p> : null}
                  </div>
                  <div className="text-right">
                    <p className="font-semibold text-heading">{formatPeso(employee.per_day_fee)} / day</p>
                    <p className="text-muted">Added {formatAdded(employee.created_at)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      )}
    </>
  );
}

const MANILA = "Asia/Manila";

function greetingFor(date: Date) {
  const hour = manilaHour(date);
  if (hour < 12) return "Good morning";
  if (hour < 19) return "Good afternoon";
  return "Good evening";
}

function useNow() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  return now;
}

function manilaHour(date: Date) {
  const hour = new Intl.DateTimeFormat("en-PH", {
    timeZone: MANILA,
    hour: "2-digit",
    hourCycle: "h23",
  }).format(date);
  const value = Number(hour);
  return value === 24 ? 0 : value;
}

function formatManilaClock(date: Date) {
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: MANILA,
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }).format(date);
}

function formatToday(date: Date) {
  const parts = new Intl.DateTimeFormat("en-PH", {
    timeZone: MANILA,
    weekday: "long",
    month: "long",
    day: "numeric",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  return `It's ${get("month")} ${get("day")}, ${get("weekday")}`;
}

function formatAdded(value: string | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-PH", { timeZone: MANILA, month: "long", day: "numeric", year: "numeric" });
}

function StatGhost({ accent = false }: { accent?: boolean }) {
  return (
    <div
      className={`rounded-2xl p-5 ${accent ? "bg-linear-to-br from-navy to-violet" : "border border-line bg-white"}`}
      role="status"
      aria-label="Loading"
    >
      <Shimmer accent={accent} className="h-3 w-20" />
      <Shimmer accent={accent} className="mt-3 h-7 w-16" />
      <Shimmer accent={accent} className="mt-2 h-3 w-24" />
    </div>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt className="text-muted">{label}</dt>
      <dd className="font-semibold text-heading">{value}</dd>
    </div>
  );
}
