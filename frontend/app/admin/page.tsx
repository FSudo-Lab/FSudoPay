"use client";

import { X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { YearMonthSelect } from "@/components/month-select";
import { Button, Card, ErrorNote, LoadingState, PageBanner, StatCard, StatusBadge } from "@/components/ui";
import { api, ApiError, type PayrollDetail, type PayrollSummary } from "@/lib/api";
import { useRequireRole } from "@/lib/auth";
import { formatMonth, formatPeso, formatWorkWeek } from "@/lib/format";

export default function AdminPayroll() {
  const { ready } = useRequireRole("admin");
  const [months, setMonths] = useState<string[]>([]);
  const [month, setMonth] = useState<string>("");
  const [summary, setSummary] = useState<PayrollSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<PayrollDetail | null>(null);

  useEffect(() => {
    if (!ready) return;
    api
      .months()
      .then((m) => {
        setMonths(m);
        if (m[0]) setMonth(m[0]);
        else setLoading(false);
      })
      .catch((e: ApiError) => {
        setError(e.message);
        setLoading(false);
      });
  }, [ready]);

  const load = useCallback(async (m: string, quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      setSummary(await api.payroll(m));
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not load payroll.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (ready && month) load(month);
  }, [ready, month, load]);

  useEffect(() => {
    if (!detailId || !month) return;
    let ignore = false;
    api
      .payrollDetail(detailId, month)
      .then((row) => {
        if (!ignore) setDetail(row);
      })
      .catch((e: ApiError) => {
        if (!ignore) setError(e.message);
      });
    return () => {
      ignore = true;
    };
  }, [detailId, month]);

  async function togglePaid(employeeId: string, paid: boolean) {
    setBusyId(employeeId);
    try {
      await api.setPaid(employeeId, month, paid);
      await load(month, true); // re-read so the totals come from the server
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not update payment status.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <PageBanner art="payroll" title="Payroll" subtitle="Monthly pay, overtime, and who is still unpaid.">
        {months.length > 0 && <YearMonthSelect months={months} value={month} onChange={setMonth} />}
      </PageBanner>

      {error && (
        <div className="mb-6">
          <ErrorNote message={error} />
        </div>
      )}

      {loading ? <LoadingState /> : summary && (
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
                  <th className="px-6 py-4 text-center font-semibold">Action</th>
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
                    <td className="px-6 py-4 text-center">
                      <div className="flex flex-wrap justify-center gap-2">
                        <Button variant="outline" onClick={() => { setDetail(null); setDetailId(r.employee_id); }}>
                          View details
                        </Button>
                        <Button
                          variant={r.paid ? "ghost" : "primary"}
                          disabled={busyId === r.employee_id}
                          onClick={() => togglePaid(r.employee_id, !r.paid)}
                        >
                          {r.paid ? "Mark unpaid" : "Mark as paid"}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}
      {detailId && (
        <PayrollDetailPanel
          detail={detail}
          onClose={() => {
            setDetailId(null);
            setDetail(null);
          }}
        />
      )}
    </>
  );
}

function PayrollDetailPanel({ detail, onClose }: { detail: PayrollDetail | null; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-navy/70 backdrop-blur-sm" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="payroll-detail-title"
        className="h-full w-full max-w-md overflow-y-auto bg-white p-6 shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="payroll-detail-title" className="text-lg font-semibold text-heading">
              {detail?.name ?? "Payroll details"}
            </h2>
            {detail && <p className="text-sm text-muted">{detail.position}</p>}
          </div>
          <button type="button" className="rounded-full p-1 text-muted hover:text-violet" aria-label="Close details" onClick={onClose}>
            <X className="size-5" />
          </button>
        </div>
        {!detail ? (
          <p className="mt-6 text-sm text-muted">Loading…</p>
        ) : (
          <div className="mt-6 space-y-6 text-sm">
            <section>
              <h3 className="font-semibold text-heading">Profile</h3>
              <dl className="mt-3 space-y-2">
                <DetailRow label="Department" value={detail.department || "—"} />
                <DetailRow label="Email" value={detail.email || "No login yet"} />
                <DetailRow label="Per day" value={formatPeso(detail.per_day_fee)} />
                <DetailRow label="Work week" value={formatWorkWeek(detail.work_days)} />
                <DetailRow label="Status" value={detail.paid ? "Paid" : "Unpaid"} />
              </dl>
            </section>
            <section>
              <h3 className="font-semibold text-heading">This month</h3>
              <p className="mt-1 text-muted">{formatMonth(detail.month)}</p>
              <dl className="mt-3 space-y-2">
                <DetailRow label="Regular pay" value={formatPeso(detail.regular_pay)} />
                <DetailRow label="Overtime pay" value={formatPeso(detail.ot_pay)} />
                <DetailRow label="Holiday pay" value={formatPeso(detail.holiday_pay)} />
                <DetailRow label="Total salary" value={formatPeso(detail.total_salary)} />
              </dl>
            </section>
            <DateGroup title="Regular days" dates={detail.regular_dates} />
            <DateGroup title="Overtime days" dates={detail.ot_dates} />
            <DateGroup title="Holiday days" dates={detail.holiday_dates} />
          </div>
        )}
      </aside>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border border-line bg-paper/70 px-3 py-2.5">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right font-medium text-heading">{value}</dd>
    </div>
  );
}

function DateGroup({ title, dates }: { title: string; dates: string[] }) {
  return (
    <section>
      <h3 className="font-semibold text-heading">{title}</h3>
      {dates.length === 0 ? (
        <p className="mt-2 text-muted">None</p>
      ) : (
        <ul className="mt-3 flex flex-wrap gap-2">
          {dates.map((day) => (
            <li key={day} className="rounded-full border border-line bg-white px-3 py-1 text-heading">
              {formatDay(day)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function formatDay(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-PH", { month: "short", day: "numeric" });
}
