"use client";

import { ChevronDown, ChevronRight, Clock, Coffee, Loader2, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button, Card, ErrorNote, LateBadge, LoadError, LoadingState, NeedsReviewBadge, PageBanner, PhoneFacts, PhoneRecord, PhoneRecords } from "@/components/ui";
import { api, type AttendanceRow, type TimePunch } from "@/lib/api";
import { errorMessage, loadErrorMessage } from "@/lib/errors";
import { useRequireRole } from "@/lib/auth";
import {
  formatClock,
  formatTimeInOpens,
  formatRegularAutoOut,
  formatTimeOutCloses,
  formatWorked,
  formatWorkedLength,
  isLateTimeIn,
  isTimeInOpen,
  isTimeWindowClosed,
} from "@/lib/format";

function isoDate(value: Date): string {
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${value.getFullYear()}-${month}-${day}`;
}

/** HH:MM in Philippine time, for the time input. */
function manilaHourMinute(value: string | null | undefined): string {
  if (!value) return "17:00";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Manila",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date(value));
  const hour = parts.find((part) => part.type === "hour")?.value ?? "17";
  const minute = parts.find((part) => part.type === "minute")?.value ?? "00";
  return `${hour === "24" ? "00" : hour}:${minute}`;
}

function statusLabel(punch: { time_in?: string | null; time_out?: string | null; on_break?: boolean } | null): string {
  if (!punch?.time_in) return "Not timed in";
  if (punch.time_out) return "Timed out";
  if (punch.on_break) return "On break";
  return "Timed in";
}

export default function HrAttendancePage() {
  const { ready, user } = useRequireRole("admin");
  const [now, setNow] = useState(() => new Date());
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [day, setDay] = useState(() => isoDate(new Date()));
  const [punch, setPunch] = useState<TimePunch | null>(null);
  const [rows, setRows] = useState<AttendanceRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [punchError, setPunchError] = useState<string | null>(null);
  const [punching, setPunching] = useState<null | "in" | "break" | "back" | "out">(null);
  const [confirmOut, setConfirmOut] = useState(false);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [job, setJob] = useState("all");
  const [listTick, setListTick] = useState(0);
  const [fixing, setFixing] = useState<AttendanceRow | null>(null);
  const [fixValue, setFixValue] = useState("17:00");
  const [fixError, setFixError] = useState<string | null>(null);
  const [fixSaving, setFixSaving] = useState(false);

  function openFix(row: AttendanceRow) {
    setFixing(row);
    setFixValue(manilaHourMinute(row.time_out));
    setFixError(null);
  }

  async function saveFix() {
    if (!fixing) return;
    setFixSaving(true);
    setFixError(null);
    try {
      const saved = await api.correctTimeOut(fixing.employee_id, fixing.work_date, fixValue);
      setRows((current) => current.map((row) => (row.employee_id === saved.employee_id ? saved : row)));
      setFixing(null);
      setListTick((n) => n + 1);
    } catch (e: unknown) {
      setFixError(errorMessage(e, "Could not save the time out."));
    } finally {
      setFixSaving(false);
    }
  }

  function canFix(row: AttendanceRow): boolean {
    return Boolean(row.time_in && row.time_out) && row.employee_id !== user?.employee_id;
  }

  function timeOutCell(row: AttendanceRow) {
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <span className="tabular-nums">{formatClock(row.time_out)}</span>
        {row.needs_review ? <NeedsReviewBadge /> : null}
        {canFix(row) ? (
          <button
            type="button"
            onClick={() => openFix(row)}
            className="text-xs font-semibold text-violet underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
            aria-label={`Correct ${row.name}'s time out`}
          >
            {row.needs_review ? "Set time out" : "Edit"}
          </button>
        ) : null}
      </span>
    );
  }

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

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
    function load() {
      api
        .teamAttendance(day)
        .then((next) => {
          if (!active) return;
          setRows(next);
          setError(null);
        })
        .catch((e: unknown) => active && setError(loadErrorMessage(e, "attendance")));
    }
    load();
    const timer = day === isoDate(new Date()) ? window.setInterval(load, 5000) : null;
    return () => {
      active = false;
      if (timer !== null) window.clearInterval(timer);
    };
  }, [ready, day, listTick]);

  const years = Array.from({ length: 5 }, (_, index) => new Date().getFullYear() - index);
  const jobs = useMemo(
    () => [...new Set(rows.map((row) => row.position).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [rows],
  );
  const listed = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows
      .filter((row) => job === "all" || row.position === job)
      .filter((row) => !needle || row.name.toLowerCase().includes(needle))
      .sort((a, b) => a.position.localeCompare(b.position) || a.name.localeCompare(b.name));
  }, [rows, query, job]);

  const tooEarly = !isTimeInOpen(now);
  const windowClosed = isTimeWindowClosed(now);

  async function clock(action: "in" | "break" | "back" | "out") {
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
      if (day === isoDate(new Date())) {
        try {
          setRows(await api.teamAttendance(day));
        } catch {
          // The list refreshes again on its own.
        }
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

  if (!ready) return <LoadingState layout="table" label="Loading attendance" />;

  return (
    <>
      <PageBanner art="schedule" title="Attendance" subtitle="See when employees time in and time out, and record your own day." />
      {loading ? (
        <LoadingState layout="table" label="Loading attendance" />
      ) : (
      <>
      <Card className="mb-6">
        <div className="flex flex-wrap items-center justify-between gap-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                <Clock className="size-3.5" />
                Your day
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                  punch?.time_in && !punch.time_out && !punch.on_break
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
            <p className="mt-2 text-sm text-muted">
              Time in {formatClock(punch?.time_in)} · Time out {formatClock(punch?.time_out)}
            </p>
            {!punch?.time_in && tooEarly && !windowClosed ? (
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
          <div className="ml-auto flex w-full flex-col gap-3 sm:w-64">
            <Button
              className="w-full justify-between px-5 py-3 text-base"
              onClick={() => (punch?.time_in ? setConfirmOut(true) : clock("in"))}
              disabled={
                punching !== null ||
                !punch ||
                Boolean(punch.time_out) ||
                windowClosed ||
                (!punch.time_in && tooEarly)
              }
            >
              {punching === "in" ? <Loader2 className="size-5 animate-spin" /> : <Clock className="size-5" />}
              <span className="flex-1 text-center">{punch?.time_in ? "Time out" : "Time in"}</span>
              {punching === "in" ? <span className="size-5" /> : <ChevronRight className="size-5" />}
            </Button>
            <Button
              variant="outline"
              className="w-full justify-between px-5 py-3 text-base"
              onClick={() => clock(punch?.on_break ? "back" : "break")}
              disabled={punching !== null || !punch?.time_in || Boolean(punch.time_out) || windowClosed}
            >
              {punching === "break" || punching === "back" ? <Loader2 className="size-5 animate-spin" /> : <Coffee className="size-5" />}
              <span className="flex-1 text-center">{punch?.on_break ? "Back to work" : "Break"}</span>
              {punching === "break" || punching === "back" ? <span className="size-5" /> : <ChevronRight className="size-5" />}
            </Button>
          </div>
        </div>
      </Card>

      {confirmOut && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/70 backdrop-blur-sm px-6" onClick={() => punching === null && setConfirmOut(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="hr-timeout-title"
            className="w-full max-w-md rounded-2xl border border-line bg-white p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <p id="hr-timeout-title" className="text-lg font-semibold text-heading">Time out now?</p>
            <p className="mt-2 text-sm text-muted">
              You worked {formatWorkedLength(punch?.time_in, punch?.time_out, punch?.breaks, now)} today. This ends your day, and you can&apos;t time in again today.
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <Button variant="outline" disabled={punching !== null} onClick={() => setConfirmOut(false)}>Cancel</Button>
              <Button disabled={punching !== null} onClick={() => clock("out")}>
                {punching === "out" ? "Saving…" : "Time out"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {fixing && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/70 backdrop-blur-sm px-6" onClick={() => !fixSaving && setFixing(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="fix-timeout-title"
            className="w-full max-w-md rounded-2xl border border-line bg-white p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <p id="fix-timeout-title" className="text-lg font-semibold text-heading">Correct time out</p>
            <p className="mt-2 text-sm text-muted">
              {fixing.name} timed in at {formatClock(fixing.time_in)}.
              {fixing.needs_review ? " The system timed this day out automatically." : ""} Set the time they actually
              stopped working. Overtime after {formatRegularAutoOut()} is paid only if it was approved.
            </p>
            <label className="mt-4 block text-sm text-muted">
              Time out
              <input
                type="time"
                value={fixValue}
                onChange={(event) => setFixValue(event.target.value)}
                className="mt-1.5 block w-full rounded-full border border-line bg-white px-3 py-2 text-sm font-medium text-heading focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
              />
            </label>
            {fixError && <p className="mt-2 text-sm text-red-600">{fixError}</p>}
            <div className="mt-6 flex justify-end gap-2">
              <Button variant="outline" disabled={fixSaving} onClick={() => setFixing(null)}>Cancel</Button>
              <Button disabled={fixSaving || !/^\d{2}:\d{2}$/.test(fixValue)} onClick={() => void saveFix()}>
                {fixSaving ? "Saving…" : "Save time out"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {error && rows.length > 0 && (
        <div className="mb-6">
          <ErrorNote message={error} />
        </div>
      )}

      <Card>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="shrink-0 text-xl font-semibold text-heading">Employee time log</h2>
          <span className="relative block w-full sm:max-w-56">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name"
              aria-label="Search by name"
              className="w-full rounded-full border border-line bg-white py-2 pr-4 pl-9 text-sm text-heading placeholder:text-muted/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
            />
          </span>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2 sm:flex sm:gap-3">
          <label className="min-w-0 text-sm text-muted sm:w-56">
            Job
            <span className="relative mt-1.5 block">
              <select
                value={jobs.includes(job) ? job : "all"}
                onChange={(event) => setJob(event.target.value)}
                aria-label="Sort by job"
                className="w-full cursor-pointer appearance-none rounded-full border border-line bg-white py-2 pr-8 pl-3 text-sm font-medium text-heading focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
              >
                <option value="all">All jobs</option>
                {jobs.map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-violet" aria-hidden />
            </span>
          </label>
          <label className="min-w-0 text-sm text-muted sm:w-36">
            Year
            <span className="relative mt-1.5 block">
              <select
                value={year}
                onChange={(event) => onYear(event.target.value)}
                aria-label="Year"
                className="w-full cursor-pointer appearance-none rounded-full border border-line bg-white py-2 pr-8 pl-3 text-sm font-medium text-heading focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
              >
                {years.map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-violet" aria-hidden />
            </span>
          </label>
          <label className="min-w-0 text-sm text-muted sm:w-52">
            Date
            <input
              type="date"
              value={day}
              onChange={(event) => onDay(event.target.value)}
              aria-label="Date"
              className="mt-1.5 box-border w-full min-w-0 max-w-full rounded-full border border-line bg-white px-2 py-2 text-xs font-medium text-heading focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50 sm:px-3 sm:text-sm"
            />
          </label>
        </div>
        <div className="mt-4 border-t border-line" />

        {error && rows.length === 0 ? (
          <LoadError message={error} onRetry={() => setListTick((n) => n + 1)} />
        ) : rows.length === 0 ? (
          <p className="mt-6 text-sm text-muted">No employees to show.</p>
        ) : listed.length === 0 ? (
          <p className="mt-6 text-sm text-muted">No employees match this search.</p>
        ) : (
          <>
          <PhoneRecords>
            {listed.map((row) => (
              <PhoneRecord
                key={row.employee_id}
                title={
                  <>
                    {row.name}
                    {row.employee_id === user?.employee_id && (
                      <span className="ml-2 inline-flex align-middle rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">You</span>
                    )}
                  </>
                }
                detail={row.position}
                badge={
                  row.time_in && !row.time_out ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                      In
                      <span className="tabular-nums">{formatClock(row.time_in)}</span>
                    </span>
                  ) : (
                    <span className="rounded-full bg-paper px-2.5 py-1 text-xs font-semibold text-muted">
                      {row.time_out ? "Out" : "Not timed in"}
                    </span>
                  )
                }
              >
                <PhoneFacts
                  items={[
                    { label: "Time in", value: <>{formatClock(row.time_in)}{isLateTimeIn(row.time_in) ? <LateBadge /> : null}</> },
                    { label: "Time out", value: timeOutCell(row) },
                    { label: "Worked", value: row.time_in ? formatWorked(row.time_in, row.time_out, row.breaks, now) : "—" },
                    {
                      label: "Breaks",
                      value: row.breaks.length === 0
                        ? "—"
                        : row.breaks.map((item, index) => `${formatClock(item.start)} to ${item.end ? formatClock(item.end) : "now"}`).join(", "),
                    },
                  ]}
                />
              </PhoneRecord>
            ))}
          </PhoneRecords>
          <div className="mt-4 hidden overflow-x-auto md:block">
            <table className="w-full min-w-[68rem] table-fixed text-left text-sm">
              <colgroup>
                <col className="w-[18%]" />
                <col className="w-[14%]" />
                <col className="w-[12%]" />
                <col className="w-[12%]" />
                <col className="w-[30%]" />
                <col className="w-[14%]" />
              </colgroup>
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-[0.12em] text-muted">
                  <th className="pr-4 pb-3 font-semibold">Employee</th>
                  <th className="px-4 pb-3 font-semibold">Status</th>
                  <th className="px-4 pb-3 font-semibold">Time in</th>
                  <th className="px-4 pb-3 font-semibold">Time out</th>
                  <th className="px-4 pb-3 font-semibold">Breaks</th>
                  <th className="pl-4 pb-3 font-semibold">Worked</th>
                </tr>
              </thead>
              <tbody>
                {listed.map((row) => (
                  <tr key={row.employee_id} className="border-b border-line/60 last:border-0">
                    <td className="py-3 pr-4">
                      <div className="flex min-w-0 items-center gap-2">
                        <p className="truncate font-medium text-heading">{row.name}</p>
                        {row.employee_id === user?.employee_id && (
                          <span className="shrink-0 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">You</span>
                        )}
                      </div>
                      <p className="truncate text-xs text-muted">{row.position}</p>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {row.time_in && !row.time_out ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                          In
                          <span className="tabular-nums">{formatClock(row.time_in)}</span>
                        </span>
                      ) : (
                        <span className="rounded-full bg-paper px-2.5 py-1 text-xs font-semibold text-muted">
                          {row.time_out ? "Out" : "Not timed in"}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="inline-flex items-center gap-2 font-medium text-heading">
                        <span className="tabular-nums">{formatClock(row.time_in)}</span>
                        {isLateTimeIn(row.time_in) ? <LateBadge /> : null}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-medium text-heading">{timeOutCell(row)}</td>
                    <td className="px-4 py-3 text-heading">
                      {row.breaks.length === 0 ? (
                        <span className="text-muted">—</span>
                      ) : (
                        <ul className="space-y-1">
                          {row.breaks.map((item, index) => (
                            <li key={`${item.start}-${index}`} className="whitespace-nowrap font-medium tabular-nums">
                              {formatClock(item.start)}
                              <span className="px-2 font-normal text-muted">to</span>
                              {item.end ? formatClock(item.end) : "now"}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td className="py-3 pl-4 font-semibold whitespace-nowrap tabular-nums text-heading">
                      {row.time_in ? formatWorked(row.time_in, row.time_out, row.breaks, now) : "—"}
                      {row.on_break ? <span className="ml-1.5 font-semibold text-violet">Break</span> : null}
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
    </>
  );
}
