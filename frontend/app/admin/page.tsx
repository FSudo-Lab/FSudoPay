"use client";

import { AlertTriangle, ChevronDown, Search, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { YearMonthSelect } from "@/components/month-select";
import { Button, Card, ErrorNote, LoadError, LoadingState, NeedsReviewBadge, PageBanner, PhoneFacts, PhoneRecord, PhoneRecords, Shimmer, StatCard, StatusBadge, SuccessCheck } from "@/components/ui";
import { api, notifyNotificationsChanged, type BreakSpan, type PayPeriod, type PayrollDay, type PayrollDetail, type PayrollPart, type PayrollPayout, type PayrollRow, type PayrollSummary } from "@/lib/api";
import { errorMessage, loadErrorMessage } from "@/lib/errors";
import { OWN_SALARY_LOCKED, useAuth, useRequireRole } from "@/lib/auth";
import { formatClock, formatDateTime, formatMonth, formatPeso, formatWorkWeek, formatWorkedHours, manilaIsoDate } from "@/lib/format";

function DueStatusBadge({ status }: { status?: "upcoming" | "due" | "overdue" | "" }) {
  if (!status) return <StatusBadge paid={false} />;
  const styles =
    status === "overdue"
      ? "bg-red-50 text-red-700 border-red-200"
      : status === "due"
        ? "bg-amber-50 text-amber-800 border-amber-200"
        : "bg-paper text-muted border-line";
  const label = status === "overdue" ? "Overdue" : status === "due" ? "Due" : "Upcoming";
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${styles}`}>
      {label}
    </span>
  );
}

function defaultPeriodFor(periods: PayPeriod[]): string {
  if (periods.length === 0) return "";
  if (periods.length === 1) return periods[0].key;
  const today = manilaIsoDate();
  const containing = periods.find((p) => p.start_date <= today && today <= p.end_date);
  if (containing) return containing.key;
  const started = [...periods].reverse().find((p) => p.started);
  return (started ?? periods[0]).key;
}

type PayView = "unpaid" | "paid";
type PaidEntry = { row: PayrollRow; payout: PayrollPayout };

/** What is still unpaid for a row. Older API responses without `balance` count the whole month. */
function unpaidPart(row: PayrollRow): PayrollPart {
  if (row.balance) return row.balance;
  return {
    ...row,
    total_salary: row.paid ? 0 : row.total_salary,
    days_worked: row.paid ? 0 : row.days_worked,
    regular_dates: [],
    ot_dates: [],
    holiday_dates: [],
    days: [],
  };
}

function paidOnLabel(payout: PayrollPayout): string {
  return payout.paid_at ? formatDateTime(payout.paid_at) : "Date not recorded";
}

export default function AdminPayroll() {
  const { ready } = useRequireRole("admin");
  const [months, setMonths] = useState<string[]>([]);
  const [month, setMonth] = useState<string>("");
  const [periods, setPeriods] = useState<PayPeriod[]>([]);
  const [period, setPeriod] = useState<string>("");
  const [summary, setSummary] = useState<PayrollSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<PayrollDetail | null>(null);
  const [query, setQuery] = useState("");
  const [jobFilter, setJobFilter] = useState("all");
  const [pendingPay, setPendingPay] = useState<PayrollRow | null>(null);
  const [payDetail, setPayDetail] = useState<PayrollDetail | null>(null);
  // Mark as paid waits until HR reviews every automatic time-out in the days being paid.
  const payNeedsReview = Boolean(payDetail && unpaidPart(payDetail).days.some((row) => row.needs_review));
  const [paidName, setPaidName] = useState<string | null>(null);
  const [paidAmount, setPaidAmount] = useState<number | null>(null);
  const [view, setView] = useState<PayView>("unpaid");
  const [openPayout, setOpenPayout] = useState<PaidEntry | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!ready) return;
    api
      .months()
      .then((m) => {
        const list = m.length > 0 ? m : [manilaIsoDate().slice(0, 7)];
        setMonths(list);
        setMonth(list[0]);
      })
      .catch((e: unknown) => {
        setError(loadErrorMessage(e, "payroll"));
        setLoading(false);
      });
  }, [ready, reloadKey]);

  const load = useCallback(async (m: string, p?: string, quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const next = await api.payroll(m, p || undefined);
      setSummary(next);
      if (next.periods && next.periods.length > 0) {
        setPeriods(next.periods);
      }
      setError(null);
    } catch (e) {
      setError(loadErrorMessage(e, "payroll"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!ready || !month) return;
    let ignore = false;
    api
      .payrollPeriods(month)
      .then((list) => {
        if (ignore) return;
        setPeriods(list);
        const chosen = period && list.some((item) => item.key === period) ? period : defaultPeriodFor(list);
        if (chosen !== period) setPeriod(chosen);
        void load(month, chosen);
      })
      .catch(() => {
        if (!ignore) void load(month);
      });
    return () => {
      ignore = true;
    };
  }, [ready, month]); // eslint-disable-line react-hooks/exhaustive-deps

  function selectMonth(nextMonth: string) {
    setPeriod("");
    setMonth(nextMonth);
  }

  function selectPeriod(nextPeriod: string) {
    setPeriod(nextPeriod);
    if (month) void load(month, nextPeriod);
  }

  function jumpToPeriod(targetMonth: string, targetPeriod: string) {
    setPeriod(targetPeriod);
    if (targetMonth === month) {
      void load(targetMonth, targetPeriod);
    } else {
      setMonth(targetMonth);
    }
  }

  useEffect(() => {
    if (!paidName) return;
    const timer = window.setTimeout(() => setPaidName(null), 2800);
    return () => window.clearTimeout(timer);
  }, [paidName]);

  useEffect(() => {
    if (!pendingPay || !month) {
      setPayDetail(null);
      return;
    }
    let ignore = false;
    api
      .payrollDetail(pendingPay.employee_id, month, period || undefined)
      .then((row) => {
        if (!ignore) setPayDetail(row);
      })
      .catch(() => {
        if (!ignore) setPayDetail(null);
      });
    return () => {
      ignore = true;
    };
  }, [pendingPay, month, period]);

  useEffect(() => {
    if (!detailId || !month) return;
    let ignore = false;
    api
      .payrollDetail(detailId, month, period || undefined)
      .then((row) => {
        if (!ignore) setDetail(row);
      })
      .catch((e: unknown) => {
        if (!ignore) setError(loadErrorMessage(e, "payroll"));
      });
    return () => {
      ignore = true;
    };
  }, [detailId, month, period]);

  const jobs = useMemo(() => {
    if (!summary) return [];
    return [...new Set(summary.rows.map((row) => row.position).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  }, [summary]);

  useEffect(() => {
    if (jobFilter !== "all" && jobs.length > 0 && !jobs.includes(jobFilter)) {
      setJobFilter("all");
    }
  }, [jobs, jobFilter]);

  const matching = useMemo(() => {
    if (!summary) return [];
    const needle = query.trim().toLowerCase();
    return summary.rows.filter((row) => {
      if (jobFilter !== "all" && row.position !== jobFilter) return false;
      if (!needle) return true;
      return row.name.toLowerCase().includes(needle);
    });
  }, [summary, query, jobFilter]);

  // Unpaid: anyone with finished days not paid yet, including people paid earlier this month who worked again.
  const listed = useMemo(() => matching.filter((row) => unpaidPart(row).days_worked > 0), [matching]);

  // Paid: one row per payment, newest first.
  const paidEntries = useMemo<PaidEntry[]>(() => {
    const entries = matching.flatMap((row) => (row.payouts ?? []).map((payout) => ({ row, payout })));
    return entries.sort((a, b) => String(b.payout.paid_at ?? "").localeCompare(String(a.payout.paid_at ?? "")));
  }, [matching]);

  const unpaidCount = useMemo(() => (summary?.rows ?? []).filter((row) => unpaidPart(row).days_worked > 0).length, [summary]);
  const paymentCount = useMemo(() => (summary?.rows ?? []).reduce((count, row) => count + (row.payouts?.length ?? 0), 0), [summary]);

  async function confirmMarkPaid() {
    if (!pendingPay) return;
    const employee = pendingPay;
    setBusyId(employee.employee_id);
    try {
      const saved = await api.setPaid(employee.employee_id, month, true, period || undefined);
      notifyNotificationsChanged();
      await load(month, period || undefined, true);
      setPendingPay(null);
      setPayDetail(null);
      setPaidAmount(saved.total_salary ?? unpaidPart(employee).total_salary);
      setPaidName(employee.name);
    } catch (e) {
      setError(errorMessage(e, "Could not update payment status."));
    } finally {
      setBusyId(null);
    }
  }

  const activePeriodLabel = summary?.period_label || formatMonth(summary?.month || month);
  const periodNotStarted = summary?.period_started === false;
  const periodEarly = summary?.period_started !== false && summary?.period_ended === false;
  const olderUnpaid = summary?.older_unpaid ?? [];

  return (
    <>
      <PageBanner art="payroll" title="Payroll" subtitle="Pay periods, overtime, and who is still unpaid.">
        {months.length > 0 && <YearMonthSelect months={months} value={month} onChange={selectMonth} />}
      </PageBanner>

      {periods.length > 1 && (
        <div className="mb-4 flex flex-wrap items-center gap-2" role="group" aria-label="Pay period">
          {periods.map((item) => {
            const active = (period || summary?.period_key) === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={active}
                onClick={() => selectPeriod(item.key)}
                className={`inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50 ${
                  active
                    ? "border-navy bg-navy text-white shadow-sm shadow-navy/20"
                    : "border-line bg-white text-heading hover:border-violet/40 hover:text-violet"
                }`}
              >
                <span>{item.label}</span>
                <span className={`text-xs font-normal ${active ? "text-white/80" : "text-muted"}`}>
                  Payday {item.payday_label}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {olderUnpaid.length > 0 && (
        <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Older pay periods still have unpaid days</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {olderUnpaid.map((item) => (
                  <button
                    key={item.period_key}
                    type="button"
                    onClick={() => jumpToPeriod(item.month, item.period_key)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-white px-3 py-1 text-xs font-semibold text-heading transition hover:border-violet hover:text-violet"
                  >
                    <span>{item.label}</span>
                    <span className="text-muted">· {item.unpaid_count} unpaid ({formatPeso(item.unpaid_total)})</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {error && summary && (
        <div className="mb-6">
          <ErrorNote message={error} />
        </div>
      )}

      {loading ? <LoadingState layout="stats-table" label="Loading payroll" /> : error && !summary ? (
        <Card>
          <LoadError message={error} onRetry={() => setReloadKey((n) => n + 1)} />
        </Card>
      ) : summary && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard accent label="Total payroll" value={formatPeso(summary.total_payroll)} hint={activePeriodLabel} />
            <StatCard label="Paid" value={formatPeso(summary.total_paid)} />
            <StatCard label="Unpaid" value={formatPeso(summary.total_unpaid)} />
            <StatCard label="Employees paid" value={`${summary.paid_count} / ${summary.employee_count}`} />
          </div>

          <Card className="overflow-hidden p-0">
            <div className="flex flex-col gap-3 px-6 pt-5 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-lg font-semibold text-heading">{view === "unpaid" ? "Employees" : "Payments"}</h2>
                <div role="group" aria-label="Show unpaid or paid" className="inline-flex rounded-full border border-line bg-paper p-1">
                  {(
                    [
                      ["unpaid", "Unpaid", unpaidCount],
                      ["paid", "Paid", paymentCount],
                    ] as const
                  ).map(([key, label, count]) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={view === key}
                      onClick={() => setView(key)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50 ${
                        view === key ? "bg-navy text-white shadow-sm shadow-navy/20" : "text-muted hover:text-violet"
                      }`}
                    >
                      {label}
                      <span className={`rounded-full px-1.5 text-xs tabular-nums ${view === key ? "bg-white/20" : "bg-line/60"}`}>{count}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <span className="relative block">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search names..."
                    aria-label="Search employees by name"
                    className="w-full rounded-xl border border-line bg-white py-2.5 pr-4 pl-9 text-sm text-heading placeholder:text-muted/70 focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20 sm:w-56"
                  />
                </span>
                <span className="relative block">
                  <select
                    value={jobFilter}
                    onChange={(event) => setJobFilter(event.target.value)}
                    aria-label="Filter by position"
                    className="w-full cursor-pointer appearance-none rounded-xl border border-line bg-white py-2.5 pr-10 pl-4 text-sm font-normal text-heading focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20 sm:w-52"
                  >
                    <option value="all">All positions</option>
                    {jobs.map((job) => (
                      <option key={job} value={job}>
                        {job}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-violet" aria-hidden />
                </span>
              </div>
            </div>
            {view === "paid" ? (
              <PaidList entries={paidEntries} searching={Boolean(query.trim()) || jobFilter !== "all"} onOpen={setOpenPayout} />
            ) : listed.length === 0 ? (
              <p className="px-6 py-6 text-sm text-muted">
                {query.trim() || jobFilter !== "all"
                  ? "No employees match this search."
                  : summary.rows.length > 0
                    ? "Everyone is paid for this month. New work after a payment shows here again."
                    : "No employees have timed in for this month."}
              </p>
            ) : (
            <>
            <PhoneRecords>
              {listed.map((r) => (
                <PhoneRecord key={r.employee_id} title={r.name} detail={r.position} badge={<DueStatusBadge status={summary.due_status} />}>
                  <PhoneFacts
                    items={[
                      { label: "Days", value: unpaidPart(r).days_worked },
                      { label: "OT", value: unpaidPart(r).ot_days },
                      { label: "Per day", value: formatPeso(unpaidPart(r).per_day_fee) },
                      { label: "Unpaid", value: formatPeso(unpaidPart(r).total_salary) },
                      ...(r.last_paid_at ? [{ label: "Last paid", value: formatDateTime(r.last_paid_at) }] : []),
                    ]}
                  />
                  <div className="mt-3 flex flex-col gap-2">
                    <Button variant="outline" className="w-full" onClick={() => { setDetail(null); setDetailId(r.employee_id); }}>
                      View details
                    </Button>
                    <Button className="w-full" disabled={busyId === r.employee_id} onClick={() => { setPayDetail(null); setPendingPay(r); }}>
                      Mark as paid
                    </Button>
                  </div>
                </PhoneRecord>
              ))}
            </PhoneRecords>
            <div className="mt-2 hidden overflow-x-auto md:block">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-[0.12em] text-muted">
                  <th className="px-6 py-4 font-semibold">Employee</th>
                  <th className="px-4 py-4 text-right font-semibold">Days</th>
                  <th className="px-4 py-4 text-right font-semibold">OT</th>
                  <th className="px-4 py-4 text-right font-semibold">Per day</th>
                  <th className="px-4 py-4 text-right font-semibold">Unpaid</th>
                  <th className="px-4 py-4 font-semibold">Status</th>
                  <th className="px-6 py-4 text-center font-semibold">Action</th>
                </tr>
              </thead>
              <tbody>
                {listed.map((r) => (
                  <tr key={r.employee_id} className="border-b border-line/70 last:border-0">
                    <td className="px-6 py-4">
                      <p className="font-semibold text-heading">{r.name}</p>
                      <p className="text-xs text-muted">{r.position}</p>
                      {r.last_paid_at ? <p className="mt-0.5 text-xs text-muted">Last paid {formatDateTime(r.last_paid_at)}</p> : null}
                    </td>
                    <td className="px-4 py-4 text-right tabular-nums">{unpaidPart(r).days_worked}</td>
                    <td className="px-4 py-4 text-right tabular-nums">{unpaidPart(r).ot_days}</td>
                    <td className="px-4 py-4 text-right tabular-nums">{formatPeso(unpaidPart(r).per_day_fee)}</td>
                    <td className="px-4 py-4 text-right font-semibold tabular-nums text-heading">{formatPeso(unpaidPart(r).total_salary)}</td>
                    <td className="px-4 py-4">
                      <DueStatusBadge status={summary.due_status} />
                    </td>
                    <td className="px-6 py-4 text-center">
                      <div className="flex flex-wrap justify-center gap-2">
                        <Button variant="outline" onClick={() => { setDetail(null); setDetailId(r.employee_id); }}>
                          View details
                        </Button>
                        <Button
                          disabled={busyId === r.employee_id}
                          onClick={() => {
                            setPayDetail(null);
                            setPendingPay(r);
                          }}
                        >
                          Mark as paid
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            </>
            )}
          </Card>
        </div>
      )}
      {pendingPay && (
        <div
          className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-navy/70 px-4 py-8 backdrop-blur-sm"
          onClick={() => busyId === null && setPendingPay(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="mark-paid-title"
            className="w-full max-w-4xl rounded-3xl border border-line bg-white p-6 shadow-xl sm:p-8"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="mark-paid-title" className="text-center text-lg font-semibold text-heading">
              Mark {pendingPay.name} as paid?
            </h2>
            <p className="mt-1 text-center text-sm text-muted">
              Confirm you have paid {pendingPay.name} for the unpaid days below in {activePeriodLabel}.
            </p>
            {periodNotStarted ? (
              <p className="mx-auto mt-3 max-w-xl rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-center text-sm text-red-700">
                This pay period hasn&apos;t started yet and cannot be paid.
              </p>
            ) : periodEarly ? (
              <p className="mx-auto mt-3 max-w-xl rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-center text-sm text-amber-900">
                This pay period hasn&apos;t ended yet. You can still pay finished days now — any days worked later will stay unpaid in this period.
              </p>
            ) : null}
            {(pendingPay.payouts ?? []).length > 0 ? (
              <p className="mx-auto mt-3 max-w-xl rounded-xl bg-paper px-3 py-2 text-center text-sm text-muted">
                Already paid this month: {formatPeso(pendingPay.paid_total ?? 0)}
                {pendingPay.last_paid_at ? `, last on ${formatDateTime(pendingPay.last_paid_at)}` : ""}. Those days are not paid again.
              </p>
            ) : null}
            <div className="mt-6 max-h-[70vh] space-y-4 overflow-y-auto text-sm [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <div className="grid gap-3 sm:grid-cols-2">
                <section className="rounded-2xl border border-line bg-paper/70 px-4 py-3.5">
                  <h3 className="font-semibold text-heading">To pay now</h3>
                  <dl className="mt-3 space-y-2">
                    <DetailRow label="Period" value={activePeriodLabel} />
                    <DetailRow label="Amount" value={formatPeso(unpaidPart(pendingPay).total_salary)} />
                    <DetailRow
                      label="Total work hours"
                      value={formatWorkedHours(unpaidPart(pendingPay).worked_hours ?? unpaidPart(pendingPay).regular_hours ?? 0)}
                    />
                    <DetailRow label="Days worked" value={String(unpaidPart(pendingPay).days_worked)} />
                    <DetailRow label="Status" value={<StatusBadge paid={false} />} />
                  </dl>
                </section>
                <section className="rounded-2xl border border-line bg-paper/70 px-4 py-3.5">
                  <h3 className="font-semibold text-heading">Pay breakdown</h3>
                  <dl className="mt-3 space-y-2">
                    <DetailRow label="Regular pay" value={formatPeso(unpaidPart(pendingPay).regular_pay)} />
                    <DetailRow label="Overtime pay" value={formatPeso(unpaidPart(pendingPay).ot_pay)} />
                    <DetailRow label="Holiday pay" value={formatPeso(unpaidPart(pendingPay).holiday_pay)} />
                    <DetailRow label="Per day" value={formatPeso(unpaidPart(pendingPay).per_day_fee)} />
                  </dl>
                </section>
              </div>
              <section className="rounded-2xl border border-line bg-paper/70 p-4">
                <h3 className="text-center font-semibold text-heading">Attendance</h3>
                {payNeedsReview ? (
                  <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-center text-sm text-amber-800">
                    Some days were timed out automatically. Review them before marking this paid. Click Needs review to open that day on the Attendance page.
                  </p>
                ) : null}
                {payDetail ? (
                  <DayTable days={unpaidPart(payDetail).days} total={unpaidPart(payDetail).total_salary} reviewFor={pendingPay.employee_id} />
                ) : (
                  <p className="mt-3 text-center text-muted">Loading attendance…</p>
                )}
              </section>
            </div>
            <div className="mt-6 flex justify-center gap-3">
              <Button variant="outline" disabled={busyId !== null} onClick={() => setPendingPay(null)}>
                Cancel
              </Button>
              <Button
                disabled={busyId !== null || payNeedsReview || periodNotStarted}
                title={
                  periodNotStarted
                    ? "This pay period hasn't started yet."
                    : payNeedsReview
                      ? "Review the days marked Needs review first."
                      : undefined
                }
                onClick={() => void confirmMarkPaid()}
              >
                {busyId === pendingPay.employee_id ? "Saving…" : "Mark as paid"}
              </Button>
            </div>
          </div>
        </div>
      )}
      {paidName && (
        <div className="fixed inset-0 z-[60] grid place-items-center bg-navy/70 px-6 backdrop-blur-sm" onClick={() => setPaidName(null)}>
          <div
            role="status"
            aria-live="polite"
            className="w-full max-w-sm rounded-3xl border border-line bg-white px-8 py-10 text-center shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <SuccessCheck />
            <p className="mt-5 text-lg font-semibold text-heading">Marked as paid</p>
            <p className="mt-2 text-sm text-muted">
              {paidName} has been paid{paidAmount != null ? ` ${formatPeso(paidAmount)}` : ""} for {activePeriodLabel}.
            </p>
          </div>
        </div>
      )}
      {openPayout && <PayoutPanel entry={openPayout} onClose={() => setOpenPayout(null)} />}
      {detailId && (
        <PayrollDetailPanel
          detail={detail}
          periodKey={period || undefined}
          periodLabel={activePeriodLabel}
          onClose={() => {
            setDetailId(null);
            setDetail(null);
          }}
          onSalarySaved={async () => {
            await load(month, period || undefined, true);
            setDetail(await api.payrollDetail(detailId, month, period || undefined));
          }}
        />
      )}
    </>
  );
}

function feeDigits(value: string): string {
  const cleaned = value.replace(/[^\d.]/g, "");
  const [whole, ...rest] = cleaned.split(".");
  if (rest.length === 0) return whole;
  return `${whole}.${rest.join("").slice(0, 2)}`;
}

function PayrollDetailPanel({
  detail,
  periodKey,
  periodLabel,
  onClose,
  onSalarySaved,
}: {
  detail: PayrollDetail | null;
  periodKey?: string;
  periodLabel?: string;
  onClose: () => void;
  onSalarySaved: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [total, setTotal] = useState("");
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const { user } = useAuth();
  const ownRecord = Boolean(user?.employee_id) && user?.employee_id === detail?.employee_id;
  const unpaid = detail ? unpaidPart(detail) : null;
  const payouts = detail?.payouts ?? [];
  const nothingUnpaid = !unpaid || unpaid.days_worked === 0;

  useEffect(() => {
    if (!detail) return;
    setTotal(String(unpaidPart(detail).total_salary));
    setEditing(false);
    setEditError(null);
  }, [detail]);

  async function saveSalary() {
    if (!detail) return;
    const amount = Number(total);
    if (!Number.isFinite(amount) || amount <= 0) {
      setEditError("Enter a total salary greater than 0.");
      return;
    }
    setSaving(true);
    setEditError(null);
    try {
      await api.setMonthTotal(detail.employee_id, detail.month, amount, periodKey);
      notifyNotificationsChanged();
      await onSalarySaved();
      setEditing(false);
      setSaved(true);
    } catch (e) {
      setEditError(errorMessage(e, "Could not save the salary."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-navy/70 px-4 py-8 backdrop-blur-sm" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="payroll-detail-title"
        className="w-full max-w-4xl rounded-3xl border border-line bg-white p-6 shadow-xl sm:p-8"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="relative px-10 text-center">
          {detail ? (
            <>
              <h2 id="payroll-detail-title" className="text-lg font-semibold text-heading">
                {detail.name}
              </h2>
              <p className="text-sm text-muted">{detail.position}</p>
              <div className="mt-2 flex justify-center">
                <StatusBadge paid={nothingUnpaid && payouts.length > 0} />
              </div>
            </>
          ) : (
            <>
              <h2 id="payroll-detail-title" className="sr-only">
                Payroll details
              </h2>
              <Shimmer className="mx-auto h-5 w-40" />
              <Shimmer className="mx-auto mt-2 h-3.5 w-32" />
            </>
          )}
          <button
            type="button"
            className="absolute top-0 right-0 grid size-8 place-items-center rounded-full text-muted hover:bg-violet/5 hover:text-violet"
            aria-label="Close details"
            onClick={onClose}
          >
            <X className="size-4" />
          </button>
        </div>
        {!detail ? (
          <PayrollDetailSkeleton />
        ) : (
          <div className="mt-6 max-h-[70vh] space-y-4 overflow-y-auto text-sm [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div className="grid gap-3 sm:grid-cols-2">
              <section className="rounded-2xl border border-line bg-paper/70 px-4 py-3.5">
                <h3 className="font-semibold text-heading">Profile</h3>
                <dl className="mt-3 space-y-2">
                  <DetailRow label="Email" value={detail.email || "No login yet"} />
                  <DetailRow label="Per day" value={formatPeso(detail.per_day_fee)} />
                  <DetailRow label="Work week" value={formatWorkWeek(detail.work_days)} />
                  <DetailRow label="Paid this month" value={formatPeso(detail.paid_total ?? 0)} />
                </dl>
              </section>
              <section className="rounded-2xl border border-line bg-paper/70 px-4 py-3.5">
                <h3 className="font-semibold text-heading">Unpaid</h3>
                <p className="text-sm text-muted">{periodLabel || formatMonth(detail.month)}</p>
                {unpaid?.override_dropped ? (
                  <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    More work was added after the total was edited, so the edited total was dropped and pay returned to the computed amount.
                  </p>
                ) : null}
                <dl className="mt-3 space-y-2">
                  <DetailRow label="Regular pay" value={formatPeso(unpaid!.regular_pay)} />
                  <DetailRow label="Overtime pay" value={formatPeso(unpaid!.ot_pay)} />
                  <DetailRow label="Holiday pay" value={formatPeso(unpaid!.holiday_pay)} />
                  <DetailRow
                    label="Total salary"
                    value={
                      editing ? (
                        <span className="relative inline-flex w-full max-w-36">
                          <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-2 text-xs text-muted">₱</span>
                          <input
                            inputMode="decimal"
                            value={total}
                            onChange={(event) => setTotal(feeDigits(event.target.value))}
                            className="w-full rounded-lg border border-line bg-white py-1 pr-2 pl-5 text-sm tabular-nums text-heading focus:border-violet focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
                            aria-label="Total salary"
                          />
                        </span>
                      ) : (
                        formatPeso(unpaid!.total_salary)
                      )
                    }
                  />
                </dl>
              </section>
            </div>
            <section className="rounded-2xl border border-line bg-paper/70 p-4">
              <h3 className="text-center font-semibold text-heading">{payouts.length > 0 ? "Unpaid days" : "Attendance"}</h3>
              {nothingUnpaid && payouts.length > 0 ? (
                <p className="mt-3 text-center text-muted">Every finished day this month is paid.</p>
              ) : (
                <DayTable days={unpaid!.days} total={unpaid!.total_salary} reviewFor={detail.employee_id} />
              )}
            </section>
            {payouts.length > 0 ? (
              <section className="rounded-2xl border border-line bg-paper/70 p-4">
                <h3 className="text-center font-semibold text-heading">Payments this month</h3>
                <ul className="mt-3 space-y-3">
                  {payouts.map((payout) => (
                    <li key={payout.id} className="rounded-xl border border-line bg-white px-4 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold text-heading">Paid {paidOnLabel(payout)}</p>
                          <p className="text-xs text-muted">
                            {payout.days_worked} {payout.days_worked === 1 ? "day" : "days"}
                          </p>
                        </div>
                        <p className="font-semibold tabular-nums text-heading">{formatPeso(payout.total_salary)}</p>
                      </div>
                      <DayTable days={payout.days} total={payout.total_salary} />
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {editError && <p className="text-sm text-red-600">{editError}</p>}
            <div className="flex justify-end gap-2">
              {nothingUnpaid && payouts.length > 0 ? (
                <p className="text-sm text-muted">Nothing is unpaid this month, so there is no total to change.</p>
              ) : ownRecord ? (
                <p className="text-sm text-muted">{OWN_SALARY_LOCKED}</p>
              ) : editing ? (
                <>
                  <Button variant="outline" disabled={saving} onClick={() => { setEditing(false); setTotal(String(unpaid!.total_salary)); setEditError(null); }}>
                    Cancel
                  </Button>
                  <Button disabled={saving} onClick={() => void saveSalary()}>
                    {saving ? "Saving…" : "Save"}
                  </Button>
                </>
              ) : (
                <Button onClick={() => setEditing(true)}>
                  Edit salary
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
      {saved && (
        <div className="fixed inset-0 z-[60] grid place-items-center bg-navy/70 px-6 backdrop-blur-sm" onClick={() => setSaved(false)}>
          <div
            role="status"
            aria-live="polite"
            className="w-full max-w-sm rounded-3xl border border-line bg-white px-8 py-10 text-center shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <SuccessCheck />
            <p className="mt-5 text-lg font-semibold text-heading">Salary saved</p>
            <p className="mt-2 text-sm text-muted">The monthly total was updated, and a notification was added.</p>
            <Button className="mt-6" onClick={() => setSaved(false)}>
              Done
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function PaidList({
  entries,
  searching,
  onOpen,
}: {
  entries: PaidEntry[];
  searching: boolean;
  onOpen: (entry: PaidEntry) => void;
}) {
  if (entries.length === 0) {
    return (
      <p className="px-6 py-6 text-sm text-muted">
        {searching ? "No payments match this search." : "No one has been paid for this month yet."}
      </p>
    );
  }
  return (
    <>
      <PhoneRecords>
        {entries.map((entry) => (
          <PhoneRecord
            key={entry.payout.id}
            title={entry.row.name}
            detail={entry.row.position}
            badge={<StatusBadge paid />}
          >
            <PhoneFacts
              items={[
                ...(entry.payout.period_label ? [{ label: "Period", value: entry.payout.period_label }] : []),
                { label: "Paid on", value: paidOnLabel(entry.payout) },
                { label: "Days", value: entry.payout.days_worked },
                { label: "Amount", value: formatPeso(entry.payout.total_salary) },
              ]}
            />
            <div className="mt-4">
              <Button variant="outline" className="w-full" onClick={() => onOpen(entry)}>
                View details
              </Button>
            </div>
          </PhoneRecord>
        ))}
      </PhoneRecords>
      <div className="mt-2 hidden overflow-x-auto md:block">
        <table className="w-full min-w-[44rem] text-left text-sm">
          <thead>
            <tr className="border-b border-line text-xs uppercase tracking-[0.12em] text-muted">
              <th className="px-6 py-4 font-semibold">Employee</th>
              <th className="px-4 py-4 font-semibold">Paid on</th>
              <th className="px-4 py-4 text-right font-semibold">Days</th>
              <th className="px-4 py-4 text-right font-semibold">Amount</th>
              <th className="px-4 py-4 font-semibold">Status</th>
              <th className="px-6 py-4 text-center font-semibold">Action</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.payout.id} className="border-b border-line/70 last:border-0">
                <td className="px-6 py-4">
                  <p className="font-semibold text-heading">{entry.row.name}</p>
                  <p className="text-xs text-muted">
                    {entry.row.position}
                    {entry.payout.period_label ? ` · ${entry.payout.period_label}` : ""}
                  </p>
                </td>
                <td className="px-4 py-4 text-heading">{paidOnLabel(entry.payout)}</td>
                <td className="px-4 py-4 text-right tabular-nums">{entry.payout.days_worked}</td>
                <td className="px-4 py-4 text-right font-semibold tabular-nums text-heading">{formatPeso(entry.payout.total_salary)}</td>
                <td className="px-4 py-4">
                  <StatusBadge paid />
                </td>
                <td className="px-6 py-4 text-center">
                  <Button variant="outline" onClick={() => onOpen(entry)}>
                    View details
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function PayoutPanel({ entry, onClose }: { entry: PaidEntry; onClose: () => void }) {
  const { row, payout } = entry;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-navy/70 px-4 py-8 backdrop-blur-sm" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="payout-title"
        className="w-full max-w-4xl rounded-3xl border border-line bg-white p-6 shadow-xl sm:p-8"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="text-center">
          <h2 id="payout-title" className="text-lg font-semibold text-heading">
            {row.name}
          </h2>
          <p className="text-sm text-muted">{row.position}</p>
          <p className="mt-1 text-sm text-muted">Paid {paidOnLabel(payout)}</p>
        </div>
        <div className="mt-6 max-h-[65vh] space-y-4 overflow-y-auto text-sm [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div className="grid gap-3 sm:grid-cols-2">
            <section className="rounded-2xl border border-line bg-paper/70 px-4 py-3.5">
              <h3 className="font-semibold text-heading">Payment</h3>
              <dl className="mt-3 space-y-2">
                <DetailRow label="Amount" value={formatPeso(payout.total_salary)} />
                <DetailRow label="Days worked" value={String(payout.days_worked)} />
                <DetailRow label="Work hours" value={formatWorkedHours(payout.worked_hours ?? payout.regular_hours ?? 0)} />
                <DetailRow label="Status" value={<StatusBadge paid />} />
              </dl>
            </section>
            <section className="rounded-2xl border border-line bg-paper/70 px-4 py-3.5">
              <h3 className="font-semibold text-heading">Pay breakdown</h3>
              <dl className="mt-3 space-y-2">
                <DetailRow label="Regular pay" value={formatPeso(payout.regular_pay)} />
                <DetailRow label="Overtime pay" value={formatPeso(payout.ot_pay)} />
                <DetailRow label="Holiday pay" value={formatPeso(payout.holiday_pay)} />
                <DetailRow label="Per day" value={formatPeso(payout.per_day_fee)} />
              </dl>
            </section>
          </div>
          <section className="rounded-2xl border border-line bg-paper/70 p-4">
            <h3 className="text-center font-semibold text-heading">Paid days</h3>
            <DayTable days={payout.days} total={payout.total_salary} />
          </section>
        </div>
        <div className="mt-6 flex justify-center">
          <Button onClick={onClose}>Close</Button>
        </div>
      </div>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_1fr] items-center gap-x-3 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 font-medium text-heading">{value}</dd>
    </div>
  );
}

function PayrollDetailSkeleton() {
  return (
    <div className="mt-6 space-y-4" aria-busy="true" aria-live="polite" aria-label="Loading payroll details">
      <div className="grid gap-3 sm:grid-cols-2">
        <section className="rounded-2xl border border-line bg-paper/70 px-4 py-3.5">
          <Shimmer className="h-4 w-20" />
          <div className="mt-3 space-y-2.5">
            <Shimmer className="h-4 w-full" />
            <Shimmer className="h-4 w-4/5" />
            <Shimmer className="h-4 w-3/5" />
            <Shimmer className="h-4 w-2/5" />
          </div>
        </section>
        <section className="rounded-2xl border border-line bg-paper/70 px-4 py-3.5">
          <Shimmer className="h-4 w-24" />
          <Shimmer className="mt-2 h-3.5 w-28" />
          <div className="mt-3 space-y-2.5">
            <Shimmer className="h-4 w-full" />
            <Shimmer className="h-4 w-4/5" />
            <Shimmer className="h-4 w-3/5" />
            <Shimmer className="h-4 w-2/3" />
          </div>
        </section>
      </div>
      <section className="rounded-2xl border border-line bg-paper/70 p-4">
        <Shimmer className="mx-auto h-4 w-28" />
        <div className="mt-4 space-y-3">
          <Shimmer className="h-3 w-full" />
          <Shimmer className="h-4 w-full" />
          <Shimmer className="h-4 w-5/6" />
          <Shimmer className="h-4 w-full" />
        </div>
      </section>
      <div className="flex justify-end">
        <Shimmer className="h-10 w-28 rounded-full" />
      </div>
    </div>
  );
}

/** Opens that day on the HR Attendance page with the Review dialog for this employee. */
function ReviewLink({ employeeId, workDate }: { employeeId: string; workDate: string }) {
  return (
    <Link
      href={`/admin/attendance?date=${workDate}&review=${encodeURIComponent(employeeId)}`}
      title="Open this day on the Attendance page to review it"
      className="rounded-full transition hover:brightness-95 hover:ring-2 hover:ring-amber-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
    >
      <NeedsReviewBadge />
    </Link>
  );
}

function DayTable({ days, total, reviewFor }: { days: PayrollDay[]; total: number; reviewFor?: string }) {
  const badge = (row: PayrollDay) =>
    !row.needs_review ? null : reviewFor ? <ReviewLink employeeId={reviewFor} workDate={row.work_date} /> : <NeedsReviewBadge />;
  if (days.length === 0) {
    return <p className="mt-3 text-center text-muted">No timed-in days this month.</p>;
  }
  return (
    <>
    <ul className="mt-3 divide-y divide-line md:hidden">
      {days.map((row) => (
        <li key={row.work_date} className="py-3">
          <p className="font-medium text-heading">{formatDay(row.work_date)}</p>
          <PhoneFacts
            items={[
              { label: "Time in", value: formatClock(row.time_in) },
              { label: "Time out", value: <>{formatClock(row.time_out)}{row.needs_review ? <span className="ml-2">{badge(row)}</span> : null}</> },
              { label: "Breaks", value: formatBreaks(row.breaks) },
              { label: "Earnings", value: row.earnings != null ? formatPeso(row.earnings) : "—" },
            ]}
          />
        </li>
      ))}
      <li className="flex items-center justify-between pt-3 font-semibold text-heading">
        <span>Total</span>
        <span className="tabular-nums">{formatPeso(total)}</span>
      </li>
    </ul>
    <div className="mt-3 hidden overflow-x-auto md:block">
      <table className="w-full min-w-[36rem] text-left text-sm">
        <thead>
          <tr className="border-b border-line text-xs uppercase tracking-[0.12em] text-muted">
            <th className="py-2 pr-3 font-semibold">Date</th>
            <th className="py-2 pr-3 font-semibold">Time in</th>
            <th className="py-2 pr-3 font-semibold">Time out</th>
            <th className="py-2 pr-3 font-semibold">Breaks</th>
            <th className="py-2 text-right font-semibold">Earnings</th>
          </tr>
        </thead>
        <tbody>
          {days.map((row) => (
            <tr key={row.work_date} className="border-b border-line/60 last:border-0">
              <td className="py-2.5 pr-3 font-medium text-heading">{formatDay(row.work_date)}</td>
              <td className="py-2.5 pr-3 tabular-nums text-heading">{formatClock(row.time_in)}</td>
              <td className="py-2.5 pr-3 tabular-nums text-heading">
                <span className="inline-flex items-center gap-2">
                  {formatClock(row.time_out)}
                  {badge(row)}
                </span>
              </td>
              <td className="py-2.5 pr-3 text-heading">{formatBreaks(row.breaks)}</td>
              <td className="py-2.5 text-right font-semibold tabular-nums text-heading">
                {row.earnings != null ? formatPeso(row.earnings) : "—"}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={4} className="pt-3 font-semibold text-heading">
              Total
            </td>
            <td className="pt-3 text-right font-semibold tabular-nums text-heading">{formatPeso(total)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
    </>
  );
}

function formatBreaks(breaks: BreakSpan[]): string {
  if (breaks.length === 0) return "—";
  return breaks
    .map((item) => `${formatClock(item.start)}–${item.end ? formatClock(item.end) : "now"}`)
    .join(", ");
}

function formatDay(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-PH", { month: "short", day: "numeric" });
}
