"use client";

import { useEffect, useState } from "react";
import { AppShell, FullPageLoading } from "@/components/app-shell";
import { Card, ErrorNote, PageTitle, StatCard } from "@/components/ui";
import { api, ApiError, type Employee, type PayrollSummary } from "@/lib/api";
import { useRequireRole } from "@/lib/auth";
import { formatMonth, formatPeso } from "@/lib/format";

export default function HrDashboard() {
  const { ready } = useRequireRole("admin");
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [summary, setSummary] = useState<PayrollSummary | null>(null);
  const [hourlyRate, setHourlyRate] = useState<number | null>(null);
  const [holidayCount, setHolidayCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    Promise.all([api.employees(), api.settings(), api.months()])
      .then(async ([rows, settings, months]) => {
        setEmployees(rows);
        setHourlyRate(settings.ot_hourly_rate);
        setHolidayCount(settings.holidays.length);
        if (months[0]) setSummary(await api.payroll(months[0]));
      })
      .catch((e: ApiError) => setError(e.message));
  }, [ready]);

  if (!ready) return <FullPageLoading />;

  const jobs = new Map<string, number>();
  for (const employee of employees) {
    jobs.set(employee.position, (jobs.get(employee.position) ?? 0) + 1);
  }
  const jobRows = [...jobs.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const otDays = summary?.rows.reduce((total, row) => total + row.ot_days, 0) ?? 0;
  const holidayDays = summary?.rows.reduce((total, row) => total + row.holiday_days, 0) ?? 0;

  return (
    <AppShell>
      <PageTitle title="Dashboard" />

      {error && (
        <div className="mb-6">
          <ErrorNote message={error} />
        </div>
      )}

      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard accent label="Employees" value={employees.length} hint={`${jobRows.length} jobs`} />
          <StatCard
            label="Payroll this month"
            value={summary ? formatPeso(summary.total_payroll) : "—"}
            hint={summary ? formatMonth(summary.month) : undefined}
          />
          <StatCard label="Unpaid" value={summary ? formatPeso(summary.total_unpaid) : "—"} />
          <StatCard
            label="Paid employees"
            value={summary ? `${summary.paid_count} / ${summary.employee_count}` : "—"}
          />
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <h2 className="text-lg font-semibold text-heading">Employees by job</h2>
            <ul className="mt-4 divide-y divide-line">
              {jobRows.map(([job, count]) => (
                <li key={job} className="flex items-center justify-between py-3 text-sm">
                  <span className="text-heading">{job}</span>
                  <span className="font-semibold text-violet">{count}</span>
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <h2 className="text-lg font-semibold text-heading">This month</h2>
            <dl className="mt-4 space-y-3 text-sm">
              <SummaryRow label="Paid" value={summary ? formatPeso(summary.total_paid) : "—"} />
              <SummaryRow label="Unpaid" value={summary ? formatPeso(summary.total_unpaid) : "—"} />
              <SummaryRow label="Overtime days" value={String(otDays)} />
              <SummaryRow label="Holiday days worked" value={String(holidayDays)} />
            </dl>
            <h2 className="mt-8 text-lg font-semibold text-heading">Rates</h2>
            <dl className="mt-4 space-y-3 text-sm">
              <SummaryRow label="Overtime" value={hourlyRate === null ? "—" : `${formatPeso(hourlyRate)} / hour`} />
              <SummaryRow label="Holiday" value="2 × daily fee" />
              <SummaryRow label="Holiday dates" value={String(holidayCount)} />
            </dl>
          </Card>
        </div>
      </div>
    </AppShell>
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
