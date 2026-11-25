"use client";

import { useCallback, useEffect, useState } from "react";
import { AppShell, FullPageLoading } from "@/components/app-shell";
import { MonthSelect } from "@/components/month-select";
import { Button, Card, ErrorNote, PageTitle, StatCard, StatusBadge } from "@/components/ui";
import { api, ApiError, type PayrollSummary } from "@/lib/api";
import { useRequireRole } from "@/lib/auth";
import { formatMonth, formatPeso } from "@/lib/format";

export default function AdminPayroll() {
  const { ready } = useRequireRole("admin");
  const [months, setMonths] = useState<string[]>([]);
  const [month, setMonth] = useState<string>("");
  const [summary, setSummary] = useState<PayrollSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    api
      .months()
      .then((m) => {
        setMonths(m);
        setMonth(m[0] ?? "");
      })
      .catch((e: ApiError) => setError(e.message));
  }, [ready]);

  const load = useCallback(async (m: string) => {
    try {
      setSummary(await api.payroll(m));
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not load payroll.");
    }
  }, []);

  useEffect(() => {
    if (ready && month) load(month);
  }, [ready, month, load]);

  async function togglePaid(employeeId: string, paid: boolean) {
    setBusyId(employeeId);
    try {
      await api.setPaid(employeeId, month, paid);
      await load(month); // re-read so the totals come from the server
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not update payment status.");
    } finally {
      setBusyId(null);
    }
  }

  if (!ready) return <FullPageLoading />;

  return (
    <AppShell>
      <PageTitle eyebrow="Admin dashboard" title="Payroll">
        {months.length > 0 && <MonthSelect months={months} value={month} onChange={setMonth} />}
      </PageTitle>

      {error && (
        <div className="mb-6">
          <ErrorNote message={error} />
        </div>
      )}

      {summary && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard accent label="Total payroll" value={formatPeso(summary.total_payroll)} hint={formatMonth(summary.month)} />
            <StatCard label="Paid" value={formatPeso(summary.total_paid)} />
            <StatCard label="Unpaid" value={formatPeso(summary.total_unpaid)} />
            <StatCard label="Employees paid" value={`${summary.paid_count} / ${summary.employee_count}`} />
          </div>

          <Card className="overflow-x-auto p-0">
            <table className="w-full min-w-176 text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-[0.12em] text-muted">
                  <th className="px-6 py-4 font-semibold">Employee</th>
                  <th className="px-4 py-4 text-right font-semibold">Days</th>
                  <th className="px-4 py-4 text-right font-semibold">OT</th>
                  <th className="px-4 py-4 text-right font-semibold">Per day</th>
                  <th className="px-4 py-4 text-right font-semibold">Salary</th>
                  <th className="px-4 py-4 font-semibold">Status</th>
                  <th className="px-6 py-4 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody>
                {summary.rows.map((r) => (
                  <tr key={r.employee_id} className="border-b border-line/70 last:border-0">
                    <td className="px-6 py-4">
                      <p className="font-semibold text-heading">{r.name}</p>
                      <p className="text-xs text-muted">{r.position}</p>
                    </td>
                    <td className="px-4 py-4 text-right tabular-nums">{r.days_worked}</td>
                    <td className="px-4 py-4 text-right tabular-nums">{r.ot_days}</td>
                    <td className="px-4 py-4 text-right tabular-nums">{formatPeso(r.per_day_fee)}</td>
                    <td className="px-4 py-4 text-right font-semibold tabular-nums text-heading">{formatPeso(r.total_salary)}</td>
                    <td className="px-4 py-4">
                      <StatusBadge paid={r.paid} />
                    </td>
                    <td className="px-6 py-4 text-right">
                      <Button
                        variant={r.paid ? "ghost" : "primary"}
                        disabled={busyId === r.employee_id}
                        onClick={() => togglePaid(r.employee_id, !r.paid)}
                      >
                        {r.paid ? "Mark unpaid" : "Mark as paid"}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}
    </AppShell>
  );
}
