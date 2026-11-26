"use client";

import { useEffect, useMemo, useState } from "react";
import { AppShell, FullPageLoading } from "@/components/app-shell";
import { MonthSelect } from "@/components/month-select";
import { Card, ErrorNote, PageBanner, StatCard } from "@/components/ui";
import { api, ApiError, type PayrollDetail } from "@/lib/api";
import { useRequireRole } from "@/lib/auth";
import { formatMonth, formatWorkWeek, WEEKDAY_SHORT } from "@/lib/format";

// Philippine public holidays — month is 1-based, year-agnostic
const PH_HOLIDAYS: { month: number; day: number; name: string; type: "regular" | "special" }[] = [
  { month: 1,  day: 1,  name: "New Year's Day",                      type: "regular" },
  { month: 4,  day: 9,  name: "Araw ng Kagitingan",                  type: "regular" },
  { month: 5,  day: 1,  name: "Labor Day",                           type: "regular" },
  { month: 6,  day: 12, name: "Independence Day",                    type: "regular" },
  { month: 8,  day: 21, name: "Ninoy Aquino Day",                    type: "special" },
  { month: 8,  day: 25, name: "National Heroes Day",                 type: "regular" },
  { month: 11, day: 1,  name: "All Saints' Day",                     type: "special" },
  { month: 11, day: 2,  name: "All Souls' Day",                      type: "special" },
  { month: 11, day: 30, name: "Bonifacio Day",                       type: "regular" },
  { month: 12, day: 8,  name: "Feast of the Immaculate Conception",  type: "special" },
  { month: 12, day: 24, name: "Christmas Eve",                       type: "special" },
  { month: 12, day: 25, name: "Christmas Day",                       type: "regular" },
  { month: 12, day: 30, name: "Rizal Day",                           type: "regular" },
  { month: 12, day: 31, name: "New Year's Eve",                      type: "special" },
];

function getHoliday(month: number, day: number) {
  return PH_HOLIDAYS.find((h) => h.month === month && h.day === day) ?? null;
}

export default function MySchedule() {
  const { ready } = useRequireRole("employee");
  const [months, setMonths] = useState<string[]>([]);
  const [month, setMonth] = useState<string>("");
  const [data, setData] = useState<PayrollDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    api
      .months()
      .then((m) => { setMonths(m); setMonth(m[0] ?? ""); })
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
    return () => { active = false; };
  }, [ready, month]);

  // Upcoming holidays: next 90 days from today
  const upcomingHolidays = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const result: { date: Date; name: string; type: string; daysUntil: number }[] = [];
    for (let offset = 0; offset <= 90; offset++) {
      const dt = new Date(today);
      dt.setDate(today.getDate() + offset);
      const h = getHoliday(dt.getMonth() + 1, dt.getDate());
      if (h) result.push({ date: dt, name: h.name, type: h.type, daysUntil: offset });
    }
    return result.slice(0, 6);
  }, []);

  if (!ready) return <FullPageLoading />;

  return (
    <AppShell>
      <PageBanner art="schedule" title="My Schedule" subtitle="The days you worked and your regular work week.">
        {months.length > 0 && <MonthSelect months={months} value={month} onChange={setMonth} />}
      </PageBanner>

      {error && <div className="mb-6"><ErrorNote message={error} /></div>}

      {data && (
        <div className="space-y-6">
          {/* Stat cards */}
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard accent label="Days worked" value={data.days_worked} hint={formatMonth(data.month)} />
            <StatCard label="Regular days" value={data.regular_days} hint="Within work week" />
            <StatCard label="Overtime days" value={data.ot_days} hint={`${data.ot_multiplier}× rate`} />
          </div>

          {/* Two-column layout */}
          <div className="grid gap-6 lg:grid-cols-[1.55fr_1fr]">
            {/* Left column */}
            <div className="space-y-6">
              {/* Attendance calendar */}
              <Card>
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-xl font-semibold text-heading">Attendance</h2>
                  <CalendarLegend />
                </div>
                <MonthCalendar data={data} />
              </Card>

              {/* Upcoming holidays */}
              {upcomingHolidays.length > 0 && (
                <Card>
                  <h2 className="mb-4 text-xl font-semibold text-heading">Upcoming Holidays</h2>
                  <div className="space-y-3">
                    {upcomingHolidays.map(({ date, name, type, daysUntil }) => (
                      <div key={date.toISOString()} className="flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3">
                          <div
                            className={`flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl text-center ${
                              type === "regular" ? "bg-navy text-white" : "bg-violet/10 text-violet"
                            }`}
                          >
                            <span className="text-[9px] font-bold uppercase leading-tight tracking-wide">
                              {date.toLocaleDateString("en-PH", { month: "short" })}
                            </span>
                            <span className="text-base font-bold leading-tight">{date.getDate()}</span>
                          </div>
                          <div>
                            <p className="text-base font-medium text-heading">{name}</p>
                            <p className="text-sm capitalize text-muted">{type} holiday</p>
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold tabular-nums ${
                            daysUntil === 0
                              ? "bg-magenta/10 text-magenta"
                              : daysUntil <= 7
                              ? "bg-violet/10 text-violet"
                              : "bg-line/60 text-muted"
                          }`}
                        >
                          {daysUntil === 0 ? "Today" : `${daysUntil}d away`}
                        </span>
                      </div>
                    ))}
                  </div>
                </Card>
              )}
            </div>

            {/* Right column */}
            <div className="space-y-6">
              {/* Work week */}
              <Card>
                <h2 className="mb-3 text-xl font-semibold text-heading">Work week</h2>
                <p className="text-base text-muted">
                  Your regular days are{" "}
                  <span className="font-semibold text-heading">{formatWorkWeek(data.work_days)}</span>.
                  Work on any other day counts as overtime.
                </p>
                <div className="mt-5 flex gap-1.5">
                  {WEEKDAY_SHORT.map((d, i) => (
                    <div key={d} className="flex flex-1 flex-col items-center gap-1.5">
                      <span
                        className={`grid size-9 w-full place-items-center rounded-full text-xs font-semibold ${
                          data.work_days.includes(i) ? "bg-navy text-white" : "bg-line/60 text-muted"
                        }`}
                      >
                        {d[0]}
                      </span>
                      <span className="text-xs text-muted">{d.slice(0, 2)}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex gap-5 text-sm text-muted">
                  <span className="flex items-center gap-1.5">
                    <span className="size-2.5 rounded-full bg-navy inline-block" />
                    Regular
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="size-2.5 rounded-full bg-line/60 inline-block border border-line" />
                    Off day
                  </span>
                </div>
              </Card>

              {/* Days logged — compact 2-col grid */}
              <Card>
                <div className="mb-4 flex items-baseline justify-between">
                  <h2 className="text-xl font-semibold text-heading">Days logged</h2>
                  {data.days_worked > 0 && (
                    <span className="text-sm text-muted">{data.days_worked} day{data.days_worked !== 1 ? "s" : ""}</span>
                  )}
                </div>
                {data.days_worked === 0 ? (
                  <p className="text-base text-muted">No days worked recorded.</p>
                ) : (
                  <div className="grid grid-cols-2 gap-1.5">
                    {[...data.regular_dates, ...data.ot_dates].sort().map((iso) => {
                      const isOT = data.ot_dates.includes(iso);
                      const dt = new Date(iso + "T00:00:00");
                      return (
                        <div
                          key={iso}
                          className="flex items-center gap-2 rounded-xl px-2.5 py-2"
                          style={{
                            background: isOT ? "rgba(193,58,209,0.07)" : "rgba(39,39,92,0.05)",
                          }}
                        >
                          <span
                            className={`size-2 shrink-0 rounded-full ${isOT ? "bg-magenta" : "bg-navy"}`}
                          />
                          <span className="min-w-0 flex-1 truncate text-sm font-medium text-heading">
                            {dt.toLocaleDateString("en-PH", {
                              weekday: "short",
                              month: "short",
                              day: "numeric",
                            })}
                          </span>
                          <span
                            className={`shrink-0 text-xs font-bold ${isOT ? "text-magenta" : "text-violet"}`}
                          >
                            {isOT ? "OT" : "Reg"}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

// ── Calendar ──────────────────────────────────────────────────────────────────

function CalendarLegend() {
  const items = [
    { cls: "bg-navy",        label: "Regular" },
    { cls: "bg-magenta",     label: "OT" },
    { cls: "bg-line/50 border border-line", label: "Absent" },
    { cls: "bg-amber-300",   label: "Holiday" },
  ] as const;
  return (
    <div className="flex flex-wrap gap-3 text-xs text-muted">
      {items.map(({ cls, label }) => (
        <span key={label} className="flex items-center gap-1.5">
          <span className={`size-2.5 rounded-full ${cls}`} />
          {label}
        </span>
      ))}
    </div>
  );
}

type FilledCell = {
  day: number;
  iso: string;
  kind: "regular" | "ot" | "off" | "future";
  holiday: { name: string; type: string } | null;
  date: Date;
};

function MonthCalendar({ data }: { data: PayrollDetail }) {
  const cells = useMemo(() => {
    const [y, m] = data.month.split("-").map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    const firstWeekday = (new Date(y, m - 1, 1).getDay() + 6) % 7; // Monday = 0
    const regular = new Set(data.regular_dates);
    const ot = new Set(data.ot_dates);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const result: (FilledCell | null)[] = [];
    for (let i = 0; i < firstWeekday; i++) result.push(null); // empty cells

    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const date = new Date(y, m - 1, d);
      const holiday = getHoliday(m, d);
      let kind: FilledCell["kind"] = "off";
      if (regular.has(iso)) kind = "regular";
      else if (ot.has(iso)) kind = "ot";
      else if (date > today) kind = "future";
      result.push({ day: d, iso, kind, holiday, date });
    }

    return result;
  }, [data]);

  return (
    <div>
      {/* Weekday header */}
      <div className="mb-2 grid grid-cols-7 gap-1 text-center text-sm font-semibold text-muted">
        {WEEKDAY_SHORT.map((d) => (
          <span key={d}>{d.slice(0, 2)}</span>
        ))}
      </div>
      {/* Day grid */}
      <div className="grid grid-cols-7 gap-1">
        {cells.map((cell, i) =>
          cell === null ? (
            <span key={i} />
          ) : (
            <CalendarCell key={cell.iso} cell={cell} />
          ),
        )}
      </div>
    </div>
  );
}

function CalendarCell({ cell }: { cell: FilledCell }) {
  const { day, kind, holiday, date } = cell;

  const circleClass =
    kind === "regular"
      ? "bg-navy text-white shadow-sm"
      : kind === "ot"
      ? "bg-magenta text-white shadow-sm"
      : kind === "future"
      ? "text-muted/35"
      : "bg-line/50 text-muted";

  const statusLabel =
    kind === "regular"
      ? "Regular day"
      : kind === "ot"
      ? "Overtime day"
      : kind === "future"
      ? "Upcoming"
      : "No attendance";

  const longDate = date.toLocaleDateString("en-PH", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

  return (
    <div className="group relative flex items-center justify-center py-0.5">
      {/* Circle cell */}
      <div
        className={`relative flex aspect-square w-full max-w-[2.6rem] items-center justify-center rounded-full text-sm font-semibold transition-all duration-150 group-hover:scale-110 group-hover:shadow-md ${circleClass}`}
      >
        {day}
        {/* Holiday amber dot */}
        {holiday && (
          <span className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 size-1.5 rounded-full bg-amber-400 ring-1 ring-white" />
        )}
      </div>

      {/* Hover tooltip */}
      <div
        className="pointer-events-none absolute bottom-full max-sm:hidden left-1/2 z-30 mb-2 w-max max-w-[200px] -translate-x-1/2 rounded-xl border border-line bg-white px-3 py-2.5 shadow-xl opacity-0 transition-opacity duration-150 group-hover:opacity-100"
      >
        <p className="whitespace-nowrap text-xs font-semibold text-heading">{longDate}</p>
        <p
          className={`mt-0.5 text-xs font-medium ${
            kind === "regular"
              ? "text-navy"
              : kind === "ot"
              ? "text-magenta"
              : "text-muted"
          }`}
        >
          {statusLabel}
        </p>
        {holiday && (
          <p className="mt-1.5 flex items-center gap-1 text-xs font-medium text-amber-600">
            <span className="size-2 rounded-full bg-amber-400 inline-block shrink-0" />
            {holiday.name}
            <span className="ml-1 capitalize text-amber-500">({holiday.type})</span>
          </p>
        )}
      </div>
    </div>
  );
}
