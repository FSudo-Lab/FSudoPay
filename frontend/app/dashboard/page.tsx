"use client";

import { useEffect, useMemo, useState } from "react";
import { AppShell, FullPageLoading } from "@/components/app-shell";
import { MonthSelect } from "@/components/month-select";
import { Card, ErrorNote, PageTitle, StatCard, StatusBadge } from "@/components/ui";
import { api, ApiError, type PayrollDetail } from "@/lib/api";
import { useRequireRole } from "@/lib/auth";
import { formatMonth, formatPeso, formatWorkWeek, WEEKDAY_SHORT } from "@/lib/format";

export default function EmployeeDashboard() {
  const { user, ready } = useRequireRole("employee");
  const [months, setMonths] = useState<string[]>([]);
  const [month, setMonth] = useState<string>("");
  const [data, setData] = useState<PayrollDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  useEffect(() => {
    if (!ready || !month) return;
    let active = true;
    setError(null);
    api
      .mySalary(month)
      .then((d) => active && setData(d))
      .catch((e: ApiError) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [ready, month]);

  if (!ready) return <FullPageLoading />;

  return (
    <AppShell>
      <PageTitle eyebrow="Employee dashboard" title={`Hi, ${user?.name.split(" ")[0]}`}>
        {months.length > 0 && <MonthSelect months={months} value={month} onChange={setMonth} />}
      </PageTitle>

      {error && <ErrorNote message={error} />}

      {data && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard accent label="Salary this month" value={formatPeso(data.total_salary)} hint={formatMonth(data.month)} />
            <StatCard label="Days worked" value={data.days_worked} hint={`${data.regular_days} regular`} />
            <StatCard label="Overtime days" value={data.ot_days} hint={`${formatPeso(data.ot_hourly_rate)} / hour`} />
            <StatCard label="Per day fee" value={formatPeso(data.per_day_fee)} />
          </div>

          <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
            <Card>
              <div className="mb-5 flex items-center justify-between">
                <h2 className="text-lg font-semibold text-heading">Attendance</h2>
                <Legend />
              </div>
              <MonthCalendar data={data} />
            </Card>

            <div className="space-y-6">
              <Card>
                <div className="mb-5 flex items-center justify-between">
                  <h2 className="text-lg font-semibold text-heading">Breakdown</h2>
                  <StatusBadge paid={data.paid} />
                </div>
                <dl className="space-y-3 text-sm">
                  <Row label={`Regular (${data.regular_days} × ${formatPeso(data.per_day_fee)})`} value={formatPeso(data.regular_pay)} />
                  <Row
                    label={`Overtime (${data.ot_days} × ${formatPeso(data.ot_hourly_rate)} × ${data.ot_hours} hours)`}
                    value={formatPeso(data.ot_pay)}
                  />
                  {data.holiday_days > 0 && (
                    <Row
                      label={`Holiday (${data.holiday_days} × ${formatPeso(data.per_day_fee)} × ${data.holiday_day_rate})`}
                      value={formatPeso(data.holiday_pay)}
                    />
                  )}
                  <div className="border-t border-line pt-3">
                    <Row strong label="Total" value={formatPeso(data.total_salary)} />
                  </div>
                </dl>
              </Card>

              <Card>
                <h2 className="mb-3 text-lg font-semibold text-heading">Work week</h2>
                <p className="text-sm text-muted">
                  Regular days: <span className="font-semibold text-heading">{formatWorkWeek(data.work_days)}</span>. Work
                  on any other day counts as overtime.
                </p>
                <div className="mt-4 flex gap-1.5">
                  {WEEKDAY_SHORT.map((d, i) => (
                    <span
                      key={d}
                      className={`grid size-9 place-items-center rounded-full text-xs font-semibold ${
                        data.work_days.includes(i) ? "bg-navy text-white" : "bg-line/60 text-muted"
                      }`}
                    >
                      {d[0]}
                    </span>
                  ))}
                </div>
              </Card>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className={strong ? "font-semibold text-heading" : "text-muted"}>{label}</dt>
      <dd className={strong ? "text-lg font-semibold text-heading" : "font-medium text-heading"}>{value}</dd>
    </div>
  );
}

function Legend() {
  const items = [
    ["bg-navy", "Regular"],
    ["bg-magenta", "OT"],
    ["bg-line", "Absent / off"],
  ];
  return (
    <div className="flex gap-3 text-xs text-muted">
      {items.map(([c, l]) => (
        <span key={l} className="flex items-center gap-1.5">
          <span className={`size-2.5 rounded-full ${c}`} />
          {l}
        </span>
      ))}
    </div>
  );
}

function MonthCalendar({ data }: { data: PayrollDetail }) {
  const cells = useMemo(() => {
    const [y, m] = data.month.split("-").map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    const firstWeekday = (new Date(y, m - 1, 1).getDay() + 6) % 7; // Monday = 0
    const regular = new Set(data.regular_dates);
    const ot = new Set(data.ot_dates);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const list: { day: number | null; kind: "regular" | "ot" | "off" | "future" | null }[] = [];
    for (let i = 0; i < firstWeekday; i++) list.push({ day: null, kind: null });
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const date = new Date(y, m - 1, d);
      let kind: "regular" | "ot" | "off" | "future" = "off";
      if (regular.has(iso)) kind = "regular";
      else if (ot.has(iso)) kind = "ot";
      else if (date > today) kind = "future";
      list.push({ day: d, kind });
    }
    return list;
  }, [data]);

  const styles = {
    regular: "bg-navy text-white",
    ot: "bg-magenta text-white",
    off: "bg-line/60 text-muted",
    future: "text-muted/50",
  } as const;

  return (
    <div>
      <div className="mb-2 grid grid-cols-7 gap-1.5 text-center text-xs font-semibold text-muted">
        {WEEKDAY_SHORT.map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1.5">
        {cells.map((c, i) =>
          c.day === null ? (
            <span key={i} />
          ) : (
            <span key={i} className={`grid aspect-square place-items-center rounded-xl text-sm font-medium ${styles[c.kind!]}`}>
              {c.day}
            </span>
          ),
        )}
      </div>
    </div>
  );
}
