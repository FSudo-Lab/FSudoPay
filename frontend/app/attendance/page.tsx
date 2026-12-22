"use client";

import { ChevronDown, ChevronRight, Clock, Coffee, Loader2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppShell, FullPageLoading } from "@/components/app-shell";
import { Button, Card, LateBadge, LoadError, LoadingState, PageBanner, PhoneFacts, PhoneRecord, PhoneRecords, Shimmer, SkeletonRows } from "@/components/ui";
import { api, type TimeLog, type TimePunch } from "@/lib/api";
import { errorMessage, loadErrorMessage } from "@/lib/errors";
import { useRequireRole } from "@/lib/auth";
import {
  formatClock,
  formatPeso,
  formatTimeInOpens,
  formatRegularAutoOut,
  formatTimeOutCloses,
  formatWorked,
  formatWorkedLength,
  isLateTimeIn,
  isTimeInOpen,
  isTimeWindowClosed,
  MANILA_TIME_ZONE,
  manilaIsoDate,
  manilaYear,
} from "@/lib/format";

function useClock() {
  const [now, setNow] = useState(() => new Date());
  const ref = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    ref.current = setInterval(() => setNow(new Date()), 1000);
    return () => {
      if (ref.current) clearInterval(ref.current);
    };
  }, []);
  return now;
}

function shortDate(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function dateLabel(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-PH", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function statusLabel(punch: TimePunch | null): string {
  if (punch?.on_leave && !punch.time_in) return "On leave";
  if (!punch?.time_in) return "Not timed in";
  if (punch.time_out) return "Timed out";
  if (punch.on_break) return "On break";
  return "Timed in";
}

function withToday(rows: TimeLog[], punch: TimePunch | null, today: string): TimeLog[] {
  const rest = rows.filter((row) => row.work_date !== today);
  if (!punch?.time_in) return rest;
  return [{ work_date: today, ...punch }, ...rest].sort((a, b) => b.work_date.localeCompare(a.work_date));
}

export default function AttendancePage() {
  const { ready } = useRequireRole("employee");
  const now = useClock();
  const today = manilaIsoDate(now);
  const [year, setYear] = useState(() => manilaYear());
  const [day, setDay] = useState(() => manilaIsoDate());
  const [punch, setPunch] = useState<TimePunch | null>(null);
  const [history, setHistory] = useState<TimeLog[]>([]);
  // The year `history` belongs to. Until it matches `year`, show a loader instead of "No time records".
  const [historyYear, setHistoryYear] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [punchError, setPunchError] = useState<string | null>(null);
  const [punching, setPunching] = useState<null | "in" | "break" | "back" | "out">(null);
  const [confirmOut, setConfirmOut] = useState(false);
  const [loading, setLoading] = useState(true);
  const [historyTick, setHistoryTick] = useState(0);

  useEffect(() => {
    if (!ready) return;
    let active = true;
    function load() {
      api
        .myTime()
        .then((row) => {
          if (active) setPunch(row);
        })
        .catch((e: unknown) => {
          if (active) setPunchError(errorMessage(e, "Could not load your time."));
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }
    load();
    const timer = window.setInterval(load, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [ready]);

  useEffect(() => {
    if (!ready) return;
    let active = true;
    api
      .timeHistory(year)
      .then((rows) => {
        if (!active) return;
        setHistory(rows);
        setHistoryYear(year);
        setError(null);
      })
      .catch((e: unknown) => {
        if (!active) return;
        setError(loadErrorMessage(e, "attendance"));
        setHistoryYear(year);
      });
    return () => {
      active = false;
    };
  }, [ready, year, historyTick]);

  const historyLoading = historyYear !== year;
  const records = useMemo(() => withToday(history, punch, today), [history, punch, today]);
  const selected = records.find((row) => row.work_date === day) ?? null;
  const years = Array.from({ length: 5 }, (_, index) => manilaYear() - index);
  const tooEarly = !isTimeInOpen(now);
  const windowClosed = isTimeWindowClosed(now);

  async function clock(action: "in" | "break" | "back" | "out") {
    if (action === "in" && punch?.on_leave) {
      setPunchError("You are on leave today, so you cannot time in.");
      return;
    }
    if (action === "in" && tooEarly) {
      setPunchError(`Time in opens at ${formatTimeInOpens()}.`);
      return;
    }
    if (windowClosed) {
      setPunchError(`Time out is automatic at ${formatTimeOutCloses()}.`);
      setConfirmOut(false);
      return;
    }
    setPunching(action);
    setPunchError(null);
    try {
      const saved =
        action === "in"
          ? await api.timeIn()
          : action === "break"
            ? await api.timeBreak()
            : action === "back"
              ? await api.timeBack()
              : await api.timeOut();
      setPunch(saved);
      if (action === "out") setConfirmOut(false);
      if (year === manilaYear()) {
        setHistory(await api.timeHistory(year));
      }
    } catch (e) {
      setPunchError(errorMessage(e, "Could not save the time."));
    } finally {
      setPunching(null);
    }
  }

  function onYear(next: string) {
    const nextYear = Number(next);
    setYear(nextYear);
    const [, month, date] = day.split("-");
    const candidate = `${nextYear}-${month}-${date}`;
    const parsed = new Date(`${candidate}T00:00:00`);
    const sameDay = parsed.getFullYear() === nextYear && parsed.getMonth() + 1 === Number(month);
    setDay(sameDay ? candidate : `${nextYear}-01-01`);
  }

  function onDay(next: string) {
    if (!next) return;
    setDay(next);
    const nextYear = Number(next.slice(0, 4));
    if (nextYear !== year) setYear(nextYear);
  }

  if (!ready) return <FullPageLoading />;

  return (
    <AppShell>
      <PageBanner art="schedule" title="Attendance" subtitle="Time in, take a break, and look back at your days." />
      {loading ? (
        <LoadingState layout="table" label="Loading attendance" />
      ) : (
      <>
      <div className="mb-6 flex flex-wrap items-baseline gap-3">
        <span className="text-lg font-medium text-muted">
          {now.toLocaleDateString("en-PH", {
            timeZone: MANILA_TIME_ZONE,
            weekday: "long",
            year: "numeric",
            month: "long",
            day: "numeric",
          })}
        </span>
        <span className="text-2xl font-bold tabular-nums text-heading">
          {now.toLocaleTimeString("en-PH", {
            timeZone: MANILA_TIME_ZONE,
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          })}
        </span>
      </div>

      <Card className="mb-6">
        <div className="flex flex-wrap items-center justify-between gap-6">
          <div className="flex min-w-0 items-start gap-4">
            <svg viewBox="0 0 72 72" className="size-20 shrink-0 text-violet" aria-hidden>
              <g fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round">
                <path d="M23 19L20 14" />
                <path d="M16 26L11 23" />
                <path d="M15 34L9 34" />
              </g>
              <circle cx="36" cy="38" r="18" fill="currentColor" />
              <circle cx="36" cy="38" r="12.5" fill="white" />
              <path d="M36 38V29" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
              <path d="M36 38l7 4.5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
              <circle cx="36" cy="38" r="2" fill="currentColor" />
              <circle cx="50" cy="50" r="10" fill="currentColor" />
              <path d="M46 50h8M50 46.5l3.5 3.5L50 53.5" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                  <Clock className="size-3.5" />
                  Today
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                    punch?.on_leave && !punch.time_in
                      ? "bg-violet/10 text-violet"
                      : punch?.time_in && !punch.time_out && !punch.on_break
                        ? "bg-emerald-50 text-emerald-700"
                        : punch?.on_break
                          ? "bg-violet/10 text-violet"
                          : "bg-paper text-muted"
                  }`}
                >
                  <span className="size-1.5 rounded-full bg-current" />
                  {statusLabel(punch)}
                </span>
              </div>
              <p className="mt-2 text-2xl font-semibold text-heading">
                {statusLabel(punch)}
                {punch?.time_in ? (
                  <span className="ml-2 tabular-nums">{formatWorked(punch.time_in, punch.time_out, punch.breaks, now)}</span>
                ) : null}
              </p>
              <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
                <Clock className="size-3.5 shrink-0" />
                Time in {formatClock(punch?.time_in)}
                {isLateTimeIn(punch?.time_in) ? <LateBadge /> : null}
                <span>· Time out {formatClock(punch?.time_out)}</span>
              </p>
              {punch?.time_out && punch.earnings != null ? (
                <p className="mt-2 text-sm font-semibold text-heading">Earnings {formatPeso(punch.earnings)}</p>
              ) : null}
              {punch?.breaks?.map((item, index) => (
                <p key={`${item.start}-${index}`} className="mt-1 flex items-center gap-2 text-sm text-muted">
                  <Clock className="size-3.5 shrink-0" />
                  Break {formatClock(item.start)} · {item.end ? `Back at ${formatClock(item.end)}` : "now"}
                </p>
              ))}
              {punch?.on_leave && !punch.time_in ? (
                <p className="mt-2 text-sm text-muted">You are on leave today, so you cannot time in.</p>
              ) : null}
              {!punch?.time_in && tooEarly && !windowClosed && !punch?.on_leave ? (
                <p className="mt-2 text-sm text-muted">Time in opens at {formatTimeInOpens()}.</p>
              ) : null}
              {punch?.time_in && !punch.time_out ? (
                <p className="mt-2 text-sm text-muted">
                  Time out is automatic at {formatRegularAutoOut()} unless your overtime request for today is approved.
                </p>
              ) : null}
              {windowClosed ? (
                <p className="mt-2 text-sm text-muted">
                  The time window closes at {formatTimeOutCloses()}. Approved overtime stays open until the requested end time, and no later than that.
                </p>
              ) : null}
              {punchError && <p className="mt-2 text-sm text-red-600">{punchError}</p>}
            </div>
          </div>
          <div className="ml-auto flex w-full flex-col gap-3 sm:w-64">
            <Button
              className="w-full justify-between px-5 py-3 text-base"
              onClick={() => (punch?.time_in ? setConfirmOut(true) : clock("in"))}
              disabled={
                punching !== null ||
                !punch ||
                Boolean(punch.time_out) ||
                windowClosed ||
                (!punch.time_in && (tooEarly || Boolean(punch.on_leave)))
              }
            >
              {punching === "in" ? <Loader2 className="size-5 animate-spin" /> : <Clock className="size-5" />}
              <span className="flex-1 text-center">{punch?.time_in ? "Time out" : "Time in"}</span>
              {punching === "in" ? <span className="size-5" /> : <ChevronRight className="size-5" />}
            </Button>
            <Button
              variant="outline"
              className={`w-full justify-between px-5 py-3 text-base${punching === "break" || punching === "back" ? " !opacity-100" : ""}`}
              onClick={() => clock(punch?.on_break ? "back" : "break")}
              disabled={punching !== null || !punch?.time_in || Boolean(punch.time_out) || windowClosed}
            >
              {punching === "break" || punching === "back" ? (
                <Loader2 className="size-5 animate-spin" />
              ) : (
                <Coffee className="size-5" />
              )}
              <span className="flex-1 text-center">{punch?.on_break ? "Back to work" : "Break"}</span>
              {punching === "break" || punching === "back" ? <span className="size-5" /> : <ChevronRight className="size-5" />}
            </Button>
          </div>
        </div>
      </Card>

      {confirmOut && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-navy/70 backdrop-blur-sm px-6"
          onClick={() => punching === null && setConfirmOut(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="timeout-title"
            className="w-full max-w-md rounded-2xl border border-line bg-white p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <p id="timeout-title" className="text-lg font-semibold text-heading">
              Time out now?
            </p>
            <p className="mt-2 text-sm text-muted">
              You worked {formatWorkedLength(punch?.time_in, punch?.time_out, punch?.breaks, now)} today. This ends your day, and you can&apos;t time in again today.
            </p>
            {punchError && <p className="mt-2 text-sm text-red-600">{punchError}</p>}
            <div className="mt-6 flex justify-end gap-2">
              <Button variant="outline" disabled={punching !== null} onClick={() => setConfirmOut(false)}>
                Cancel
              </Button>
              <Button disabled={punching !== null} onClick={() => clock("out")}>
                {punching === "out" ? <Loader2 className="size-4 animate-spin" /> : null}
                {punching === "out" ? "Saving…" : "Time out"}
              </Button>
            </div>
          </div>
        </div>
      )}

      <Card>
        <div>
          <h2 className="text-xl font-semibold text-heading">History</h2>
          {historyLoading && !selected ? (
            <Shimmer className="mt-2 h-3.5 w-64 max-w-full" />
          ) : (
            <p className="mt-1 text-sm text-muted">{selected ? dateLabel(day) : `No time record for ${dateLabel(day)}.`}</p>
          )}
          <div className="mt-4 grid grid-cols-2 gap-2 sm:max-w-md sm:gap-3">
            <label className="min-w-0 text-sm text-muted">
              Year
              <span className="relative mt-1.5 block">
                <select
                  value={year}
                  onChange={(event) => onYear(event.target.value)}
                  aria-label="Year"
                  className="w-full cursor-pointer appearance-none rounded-full border border-line bg-white py-2 pr-8 pl-3 text-sm font-medium text-heading focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
                >
                  {years.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-violet" aria-hidden />
              </span>
            </label>
            <label className="min-w-0 text-sm text-muted">
              Date
              <input
                type="date"
                value={day}
                onChange={(event) => onDay(event.target.value)}
                aria-label="Date"
                className="mt-1.5 box-border w-full min-w-0 max-w-full rounded-full border border-line bg-white px-2 py-2 text-xs font-medium text-heading focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50 sm:text-sm"
              />
            </label>
          </div>
        </div>

        {selected && (
          <div className="mt-4 rounded-xl bg-violet/5 px-4 py-3 text-sm text-muted">
            <p className="flex flex-wrap items-center gap-2">
              Time in {formatClock(selected.time_in)}
              {isLateTimeIn(selected.time_in) ? <LateBadge /> : null}
              <span>· Time out {formatClock(selected.time_out)} · Worked {formatWorked(selected.time_in, selected.time_out, selected.breaks, now)}</span>
              {selected.time_out && selected.earnings != null ? <span>· Earnings {formatPeso(selected.earnings)}</span> : null}
            </p>
            {selected.breaks.length > 0 && (
              <p className="mt-1">
                {selected.breaks
                  .map((item) => `Break ${formatClock(item.start)} – ${item.end ? formatClock(item.end) : "now"}`)
                  .join(" · ")}
              </p>
            )}
          </div>
        )}

        {historyLoading ? (
          <div className="mt-6" aria-busy="true" aria-live="polite" aria-label="Loading time records">
            <SkeletonRows lines={6} />
          </div>
        ) : error ? (
          <LoadError message={error} onRetry={() => { setHistoryYear(null); setHistoryTick((n) => n + 1); }} />
        ) : records.length === 0 ? (
          <p className="mt-6 text-sm text-muted">No time records for {year}.</p>
        ) : (
          <>
          <PhoneRecords>
            {records.map((row) => (
              <PhoneRecord
                key={row.work_date}
                title={shortDate(row.work_date)}
                highlight={row.work_date === day}
                onClick={() => setDay(row.work_date)}
              >
                <PhoneFacts
                  items={[
                    { label: "Time in", value: <>{formatClock(row.time_in)}{isLateTimeIn(row.time_in) ? <LateBadge /> : null}</> },
                    { label: "Time out", value: formatClock(row.time_out) },
                    { label: "Breaks", value: row.breaks.length },
                    { label: "Worked", value: formatWorked(row.time_in, row.time_out, row.breaks, now) },
                    { label: "Earnings", value: row.time_out && row.earnings != null ? formatPeso(row.earnings) : "—" },
                  ]}
                />
              </PhoneRecord>
            ))}
          </PhoneRecords>
          <div className="mt-4 hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-[0.12em] text-muted">
                  <th className="pb-3 font-semibold">Date</th>
                  <th className="pb-3 font-semibold">Time in</th>
                  <th className="pb-3 font-semibold">Time out</th>
                  <th className="pb-3 font-semibold">Breaks</th>
                  <th className="pb-3 text-right font-semibold">Worked</th>
                  <th className="pb-3 text-right font-semibold">Earnings</th>
                </tr>
              </thead>
              <tbody>
                {records.map((row) => (
                  <tr
                    key={row.work_date}
                    className={`cursor-pointer border-b border-line/60 last:border-0 ${row.work_date === day ? "bg-violet/5" : ""}`}
                    onClick={() => setDay(row.work_date)}
                  >
                    <td className="py-3 font-medium text-heading">{shortDate(row.work_date)}</td>
                    <td className="py-3">
                      <span className="inline-flex items-center gap-2 tabular-nums text-muted">
                        {/* Fixed width so every Late badge lines up, whatever the time. */}
                        <span className="inline-block min-w-[5.25rem] whitespace-nowrap">{formatClock(row.time_in)}</span>
                        {isLateTimeIn(row.time_in) ? <LateBadge /> : null}
                      </span>
                    </td>
                    <td className="py-3 tabular-nums text-muted">{formatClock(row.time_out)}</td>
                    <td className="py-3 text-muted">{row.breaks.length}</td>
                    <td className="py-3 text-right font-semibold tabular-nums text-heading">
                      {formatWorked(row.time_in, row.time_out, row.breaks, now)}
                    </td>
                    <td className="py-3 text-right font-semibold tabular-nums text-heading">
                      {row.time_out && row.earnings != null ? formatPeso(row.earnings) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </Card>
      </>
      )}
    </AppShell>
  );
}
