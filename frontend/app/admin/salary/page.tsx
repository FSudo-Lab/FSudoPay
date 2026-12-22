"use client";

import { Banknote, CalendarClock, CalendarDays, ChevronDown, ChevronRight, Search, X } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Button, Card, ErrorNote, LoadError, LoadingState, PageBanner, PhoneFacts, PhoneRecord, PhoneRecords, SuccessCheck } from "@/components/ui";
import { api, type Employee } from "@/lib/api";
import { errorMessage, loadErrorMessage } from "@/lib/errors";
import { useRequireRole } from "@/lib/auth";
import { formatPeso, manilaIsoDate, manilaYear } from "@/lib/format";
import { formatHolidayDate, holidaysForYear, holidayOn, type Holiday } from "@/lib/holidays";

const PAYDAY_30_NOTE =
  "Philippine law generally requires pay at least twice a month, no more than 16 days apart. Check with your accountant before using this.";

function paydayPreview(frequency: "15" | "30"): { startDate: string; firstPeriod: string; firstPayday: string } {
  const [y, m] = manilaIsoDate().split("-").map(Number);
  const nextYear = m === 12 ? y + 1 : y;
  const nextMonth = m === 12 ? 1 : m + 1;
  const lastDay = new Date(nextYear, nextMonth, 0).getDate();
  const fmt = (year: number, month: number, day: number) =>
    new Date(year, month - 1, day).toLocaleDateString("en-PH", { month: "long", day: "numeric", year: "numeric" });
  const monthName = new Date(nextYear, nextMonth - 1, 1).toLocaleDateString("en-PH", { month: "long" });
  if (frequency === "15") {
    return {
      startDate: fmt(nextYear, nextMonth, 1),
      firstPeriod: `${monthName} 1–15, ${nextYear}`,
      firstPayday: fmt(nextYear, nextMonth, 16),
    };
  }
  const afterYear = nextMonth === 12 ? nextYear + 1 : nextYear;
  const afterMonth = nextMonth === 12 ? 1 : nextMonth + 1;
  return {
    startDate: fmt(nextYear, nextMonth, 1),
    firstPeriod: `${monthName} 1–${lastDay}, ${nextYear}`,
    firstPayday: fmt(afterYear, afterMonth, 1),
  };
}

function formatIsoLong(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString("en-PH", { month: "long", day: "numeric", year: "numeric" });
}

export default function AdminSalary() {
  const { ready } = useRequireRole("admin");
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [hourlyRate, setHourlyRate] = useState("200");
  const [holidays, setHolidays] = useState<string[]>([]);
  const [savedPayday, setSavedPayday] = useState<"15" | "30" | null>(null);
  const [paydayEffectiveFrom, setPaydayEffectiveFrom] = useState<string | null>(null);
  const [paydayChoice, setPaydayChoice] = useState<"15" | "30">("15");
  const [pickedDate, setPickedDate] = useState("");
  const [holidayYear, setHolidayYear] = useState(() => manilaYear());
  const [error, setError] = useState<string | null>(null);
  const [peopleError, setPeopleError] = useState<string | null>(null);
  const [listTick, setListTick] = useState(0);
  const [job, setJob] = useState("all");
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<null | "overtime" | "holidays" | "payday">(null);
  const [saving, setSaving] = useState(false);
  const [holidayQuery, setHolidayQuery] = useState("");
  const [saved, setSaved] = useState<null | "overtime" | "holidays" | "payday">(null);

  const jobs = useMemo(
    () => [...new Set(employees.map((employee) => employee.position))].sort((a, b) => a.localeCompare(b)),
    [employees],
  );

  const visibleEmployees = useMemo(() => {
    const list = job === "all" ? employees : employees.filter((employee) => employee.position === job);
    return [...list].sort((a, b) => a.name.localeCompare(b.name));
  }, [employees, job]);

  const yearHolidays = useMemo(() => holidaysForYear(holidayYear), [holidayYear]);
  const yearIsos = useMemo(() => new Set(yearHolidays.map((item) => item.iso)), [yearHolidays]);
  const extraHolidays = useMemo(
    () => holidays.filter((day) => !holidayOn(day)).sort(),
    [holidays],
  );
  const holidayYears = useMemo(() => {
    const now = manilaYear();
    return [now - 1, now, now + 1, now + 2];
  }, []);
  const selectedThisYear = yearHolidays.filter((item) => holidays.includes(item.iso)).length;
  const listedHolidays = useMemo(() => {
    const needle = holidayQuery.trim().toLowerCase();
    if (!needle) return yearHolidays;
    return yearHolidays.filter((item) => {
      const dateLabel = formatHolidayDate(item.iso).toLowerCase();
      return item.name.toLowerCase().includes(needle) || dateLabel.includes(needle) || item.kind.includes(needle);
    });
  }, [yearHolidays, holidayQuery]);

  useEffect(() => {
    if (!ready) return;
    let active = true;
    api
      .settings()
      .then((s) => {
        if (!active) return;
        setHourlyRate(String(s.ot_hourly_rate));
        setHolidays(Array.isArray(s.holidays) ? s.holidays : []);
        const freq = s.payday_frequency === "15" || s.payday_frequency === "30" ? s.payday_frequency : null;
        setSavedPayday(freq);
        setPaydayEffectiveFrom(s.payday_effective_from ?? null);
        setPaydayChoice(freq ?? "15");
      })
      .catch((e: unknown) => active && setError(loadErrorMessage(e, "salary settings")));
    api
      .employees()
      .then((emps) => {
        if (!active) return;
        setEmployees(emps);
        setPeopleError(null);
      })
      .catch((e: unknown) => active && setPeopleError(loadErrorMessage(e, "employees")))
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [ready, listTick]);

  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => setSaved(null), 2800);
    return () => window.clearTimeout(timer);
  }, [saved]);

  useEffect(() => {
    if (!open && !saved) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(null);
        setSaved(null);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, saved]);

  async function saveSettings(kind: "overtime" | "holidays" | "payday") {
    const hourly = Number(hourlyRate);
    if (kind === "overtime" && (!Number.isFinite(hourly) || hourly <= 0 || hourly > 10000)) {
      setError("Enter a rate per hour greater than ₱0.");
      return;
    }
    setSaving(true);
    try {
      const updated = await api.updateSettings(
        kind === "payday"
          ? { payday_frequency: paydayChoice }
          : { ot_hourly_rate: hourly, holidays },
      );
      if (kind === "payday") {
        const freq = updated.payday_frequency === "15" || updated.payday_frequency === "30" ? updated.payday_frequency : paydayChoice;
        setSavedPayday(freq);
        setPaydayEffectiveFrom(updated.payday_effective_from ?? null);
      }
      setError(null);
      setOpen(null);
      setSaved(kind);
    } catch (e) {
      setError(errorMessage(e, "Could not save."));
    } finally {
      setSaving(false);
    }
  }

  const hourly = Number(hourlyRate);
  const hourlyLabel = Number.isFinite(hourly) && hourly > 0 ? `${formatPeso(hourly)} per hour` : "Set the overtime rate";
  const paydayHint = savedPayday
    ? `Every ${savedPayday} days${paydayEffectiveFrom ? ` · starts ${formatIsoLong(paydayEffectiveFrom)}` : ""}`
    : "Not set · monthly payroll";
  const preview = useMemo(() => paydayPreview(paydayChoice), [paydayChoice]);

  return (
    <>
      <PageBanner art="salary" title="Salary" subtitle="Daily fees, work weeks, and the overtime rate." />

      <div className="space-y-6">
        {error && <ErrorNote message={error} />}

        <div className="grid gap-4 sm:grid-cols-3">
          <SettingsLaunch
            icon={<Banknote className="size-5" />}
            title="Overtime rate"
            hint={hourlyLabel}
            onClick={() => setOpen("overtime")}
          />
          <SettingsLaunch
            icon={<CalendarDays className="size-5" />}
            title="Holidays"
            hint={`${holidays.length} date${holidays.length === 1 ? "" : "s"} · ${selectedThisYear} in ${holidayYear}`}
            onClick={() => {
              setHolidayQuery("");
              setOpen("holidays");
            }}
          />
          <SettingsLaunch
            icon={<CalendarClock className="size-5" />}
            title="Payday"
            hint={paydayHint}
            onClick={() => {
              setPaydayChoice(savedPayday ?? "15");
              setError(null);
              setOpen("payday");
            }}
          />
        </div>

        <div className="flex justify-start">
          <label className="flex w-full items-center gap-3 text-sm text-muted sm:w-auto">
            Sort by job:
            <span className="relative inline-flex min-w-0 flex-1 items-center sm:flex-none">
              <select
                value={job}
                onChange={(e) => setJob(e.target.value)}
                className="w-full cursor-pointer appearance-none rounded-full border border-line bg-white py-2 pr-9 pl-4 text-sm font-medium text-heading focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
              >
                <option value="all">All jobs</option>
                {jobs.map((position) => (
                  <option key={position} value={position}>
                    {position}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 size-4 text-violet" aria-hidden />
            </span>
          </label>
        </div>

        {loading ? (
          <LoadingState layout="table" label="Loading employees" />
        ) : (
          <Card className="overflow-hidden p-0">
            {peopleError ? (
              <LoadError message={peopleError} onRetry={() => setListTick((n) => n + 1)} />
            ) : visibleEmployees.length === 0 ? (
              <p className="px-6 py-6 text-sm text-muted">No employees match this job.</p>
            ) : (
              <>
              <PhoneRecords>
                {visibleEmployees.map((employee) => (
                  <PhoneRecord key={employee.id} title={employee.name} detail={employee.position}>
                    <PhoneFacts
                      items={[
                        { label: "Per day", value: formatPeso(employee.per_day_fee) },
                        { label: "Work week", value: workWeekLabel(employee.work_days) },
                      ]}
                    />
                  </PhoneRecord>
                ))}
              </PhoneRecords>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[40rem] text-left text-sm">
                  <thead>
                    <tr className="border-b border-line text-xs uppercase tracking-[0.12em] text-muted">
                      <th className="px-6 py-4 font-semibold">Employee</th>
                      <th className="px-4 py-4 font-semibold">Position</th>
                      <th className="px-4 py-4 pr-16 text-right font-semibold">Per day</th>
                      <th className="py-4 pr-6 pl-16 font-semibold">Work week</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleEmployees.map((employee) => (
                      <tr key={employee.id} className="border-b border-line/70 last:border-0">
                        <td className="px-6 py-4 font-semibold text-heading">{employee.name}</td>
                        <td className="px-4 py-4 text-heading">{employee.position}</td>
                        <td className="px-4 py-4 pr-16 text-right font-semibold text-heading tabular-nums">
                          {formatPeso(employee.per_day_fee)}
                        </td>
                        <td className="py-4 pr-6 pl-16 text-heading">{workWeekLabel(employee.work_days)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </>
            )}
          </Card>
        )}
      </div>

      {open === "overtime" && (
        <Modal title="Overtime rate" onClose={() => !saving && setOpen(null)}>
          <p className="-mt-3 text-center text-sm text-muted">Pay for work outside an employee&apos;s schedule.</p>

          <div className="mt-6">
            <label htmlFor="ot-hour" className="text-sm font-medium text-heading">
              Rate per hour
            </label>
            <div className="relative mt-1.5">
              <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4 text-base font-medium text-muted">₱</span>
              <input
                id="ot-hour"
                inputMode="decimal"
                value={hourlyRate}
                aria-describedby="ot-hour-help"
                onChange={(e) => setHourlyRate(feeDigits(e.target.value))}
                onKeyDown={(e) => {
                  if (e.key === "-" || e.key === "e" || e.key === "E" || e.key === "+") e.preventDefault();
                }}
                className="w-full rounded-xl border border-line bg-white py-3 pr-20 pl-9 text-lg font-semibold text-heading tabular-nums focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/30"
              />
              <span className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-4 text-sm text-muted">per hour</span>
            </div>
            <p id="ot-hour-help" className="mt-2 text-sm text-muted">
              {Number.isFinite(hourly) && hourly > 0
                ? `A day outside the schedule pays 8 hours at this rate: ${formatPeso(hourly * 8)}.`
                : "A day outside the schedule pays 8 hours at this rate."}
            </p>
          </div>

          <div className="mt-5 flex items-start gap-3 rounded-2xl border border-line bg-paper px-4 py-3.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-violet/10 text-violet" aria-hidden="true">
              <CalendarDays className="size-4" />
            </span>
            <div className="min-w-0">
              <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm font-medium text-heading">
                Holiday pay <span className="font-semibold">2 × daily fee</span>
              </p>
              <p className="mt-0.5 text-xs text-muted">A holiday is always double pay. This rate is fixed.</p>
            </div>
          </div>

          {error && (
            <div className="mt-4">
              <ErrorNote message={error} />
            </div>
          )}

          <div className="mt-7 grid grid-cols-2 gap-3">
            <Button type="button" variant="outline" className="w-full justify-center" disabled={saving} onClick={() => setOpen(null)}>
              Cancel
            </Button>
            <Button type="button" className="w-full justify-center" disabled={saving} onClick={() => void saveSettings("overtime")}>
              {saving ? "Saving…" : "Save rate"}
            </Button>
          </div>
        </Modal>
      )}

      {open === "holidays" && (
        <Modal title="Holidays" wide onClose={() => !saving && setOpen(null)}>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <p className="text-sm text-muted">
              Regular and special non-working days. Checked dates get double pay after you save.
            </p>
            <label className="flex items-center gap-2 text-sm text-muted">
              Year
              <span className="relative inline-flex items-center">
                <select
                  value={holidayYear}
                  onChange={(event) => setHolidayYear(Number(event.target.value))}
                  className="cursor-pointer appearance-none rounded-full border border-line bg-white py-2 pr-9 pl-4 text-sm font-medium text-heading focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
                >
                  {holidayYears.map((year) => (
                    <option key={year} value={year}>
                      {year}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 size-4 text-violet" aria-hidden />
              </span>
            </label>
          </div>
          <div className="relative mt-4">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <input
              type="search"
              value={holidayQuery}
              onChange={(event) => setHolidayQuery(event.target.value)}
              placeholder="Search holiday"
              aria-label="Search holiday"
              className="w-full rounded-xl border border-line bg-white py-2.5 pr-4 pl-10 text-sm text-heading placeholder:text-muted focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
            />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setHolidays((current) => mergeDays(current, yearHolidays.map((item) => item.iso)))}>
              Select all {holidayYear}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setHolidays((current) => current.filter((day) => !yearIsos.has(day)))}>
              Clear {holidayYear}
            </Button>
          </div>
          <ul className="mt-4 max-h-[40vh] divide-y divide-line overflow-y-auto rounded-2xl border border-line">
            {listedHolidays.length === 0 ? (
              <li className="px-4 py-6 text-center text-sm text-muted">No holidays match this search.</li>
            ) : (
              listedHolidays.map((item) => {
                const on = holidays.includes(item.iso);
                return (
                  <li key={item.id}>
                    <label className="flex cursor-pointer items-start gap-3 px-4 py-3">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() =>
                          setHolidays((current) =>
                            on ? current.filter((day) => day !== item.iso) : [...current, item.iso].sort(),
                          )
                        }
                        className="mt-1 size-4 rounded border-line text-violet focus:ring-violet/40"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium text-heading">{item.name}</span>
                          <HolidayKindBadge kind={item.kind} />
                        </span>
                        <span className="mt-0.5 block text-sm text-muted">{formatHolidayDate(item.iso)}</span>
                      </span>
                    </label>
                  </li>
                );
              })
            )}
          </ul>
          <label htmlFor="holiday-picker" className="mt-4 block text-sm font-medium text-heading">
            Extra date
          </label>
          <p className="mt-1 text-sm text-muted">Company or local holidays that are not on the national list.</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-3">
            <input
              id="holiday-picker"
              type="date"
              value={pickedDate}
              onChange={(e) => setPickedDate(e.target.value)}
              className="rounded-xl border border-line bg-white px-4 py-2.5 text-sm text-heading focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
            />
            <Button
              type="button"
              variant="outline"
              disabled={!pickedDate}
              onClick={() => {
                setHolidays((current) => (current.includes(pickedDate) ? current : [...current, pickedDate].sort()));
                setPickedDate("");
              }}
            >
              Add date
            </Button>
          </div>
          {extraHolidays.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2">
              {extraHolidays.map((day) => (
                <li key={day} className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-3 py-1.5 text-sm text-heading">
                  {formatHolidayDate(day)}
                  <button
                    type="button"
                    className="text-muted hover:text-violet"
                    aria-label={`Remove ${formatHolidayDate(day)}`}
                    onClick={() => setHolidays((current) => current.filter((item) => item !== day))}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-6 flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={() => setOpen(null)}>
              Cancel
            </Button>
            <Button type="button" disabled={saving} onClick={() => void saveSettings("holidays")}>
              {saving ? "Saving…" : "Save holidays"}
            </Button>
          </div>
        </Modal>
      )}

      {open === "payday" && (
        <Modal title="Payday" wide onClose={() => !saving && setOpen(null)}>
          <p className="-mt-3 text-center text-sm text-muted">
            Choose how often the company pays. Applies to all employees.
          </p>

          <fieldset className="mt-5 space-y-3">
            <legend className="sr-only">Payday frequency</legend>
            {(
              [
                {
                  value: "15" as const,
                  title: "Every 15 days",
                  desc: "Periods are 1st–15th (paid 16th) and 16th–month end (paid 1st).",
                },
                {
                  value: "30" as const,
                  title: "Every 30 days",
                  desc: "Period is the whole calendar month (paid 1st of the next month).",
                },
              ]
            ).map((opt) => {
              const checked = paydayChoice === opt.value;
              return (
                <label
                  key={opt.value}
                  className={`flex cursor-pointer items-start gap-3 rounded-2xl border px-4 py-3.5 transition ${
                    checked ? "border-violet bg-violet/5" : "border-line bg-white hover:border-violet/40"
                  }`}
                >
                  <input
                    type="radio"
                    name="payday-frequency"
                    value={opt.value}
                    checked={checked}
                    onChange={() => setPaydayChoice(opt.value)}
                    className="mt-1 size-4 accent-violet"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-heading">{opt.title}</span>
                    <span className="mt-0.5 block text-xs text-muted">{opt.desc}</span>
                  </span>
                </label>
              );
            })}
          </fieldset>

          {paydayChoice === "30" && (
            <p className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900">
              {PAYDAY_30_NOTE}
            </p>
          )}

          <div className="mt-5 rounded-2xl border border-line bg-paper px-4 py-3.5 text-sm">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">Schedule preview</p>
            <dl className="mt-2.5 space-y-1.5">
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-muted">Starts on</dt>
                <dd className="font-semibold text-heading">{preview.startDate}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-muted">First period</dt>
                <dd className="font-semibold text-heading">{preview.firstPeriod}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-muted">First payday</dt>
                <dd className="font-semibold text-heading">{preview.firstPayday}</dd>
              </div>
            </dl>
            <p className="mt-2.5 text-xs text-muted">
              Earlier months, payments, and edited totals do not change.
            </p>
          </div>

          {error && (
            <div className="mt-4">
              <ErrorNote message={error} />
            </div>
          )}

          <div className="mt-6 grid grid-cols-2 gap-3">
            <Button type="button" variant="outline" className="w-full justify-center" disabled={saving} onClick={() => setOpen(null)}>
              Cancel
            </Button>
            <Button type="button" className="w-full justify-center" disabled={saving} onClick={() => void saveSettings("payday")}>
              {saving ? "Saving…" : "Save payday"}
            </Button>
          </div>
        </Modal>
      )}

      {saved && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-navy/70 px-6 backdrop-blur-sm" onClick={() => setSaved(null)}>
          <div
            role="status"
            aria-modal="true"
            aria-live="polite"
            className="w-full max-w-sm rounded-3xl border border-line bg-white px-8 py-10 text-center shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <SuccessCheck />
            <p className="mt-5 text-lg font-semibold text-heading">
              {saved === "holidays" ? "Holidays saved" : saved === "payday" ? "Payday saved" : "Overtime rate saved"}
            </p>
            <p className="mt-2 text-sm text-muted">
              {saved === "holidays"
                ? "Holiday dates for payroll were updated."
                : saved === "payday"
                  ? `Payday schedule (${paydayChoice === "15" ? "every 15 days" : "every 30 days"}) starts ${paydayEffectiveFrom ? formatIsoLong(paydayEffectiveFrom) : "next month"}.`
                  : "The overtime hourly rate was updated."}
            </p>
          </div>
        </div>
      )}
    </>
  );
}

function SettingsLaunch({
  icon,
  title,
  hint,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  hint: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-4 rounded-3xl border border-line bg-white p-5 text-left shadow-sm transition hover:border-violet/40 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
    >
      <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-violet/10 text-violet">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold text-heading">{title}</span>
        <span className="mt-0.5 block text-sm text-muted">{hint}</span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-violet" aria-hidden />
    </button>
  );
}

function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-navy/70 px-4 py-8 backdrop-blur-sm" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="salary-modal-title"
        className={`w-full rounded-3xl border border-line bg-white p-6 shadow-xl sm:p-8 ${wide ? "max-w-lg" : "max-w-md"}`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="relative">
          <button
            type="button"
            className="absolute top-0 right-0 grid size-8 place-items-center rounded-full text-muted hover:bg-violet/5 hover:text-violet"
            aria-label="Close"
            onClick={onClose}
          >
            <X className="size-4" />
          </button>
          <h3 id="salary-modal-title" className="px-10 text-center text-lg font-semibold text-heading">
            {title}
          </h3>
        </div>
        <div className="mt-5">{children}</div>
      </div>
    </div>
  );
}

function feeDigits(value: string): string {
  const cleaned = value.replace(/[^\d.]/g, "");
  const dot = cleaned.indexOf(".");
  if (dot === -1) return cleaned;
  return `${cleaned.slice(0, dot + 1)}${cleaned.slice(dot + 1).replace(/\./g, "")}`;
}

function mergeDays(current: string[], added: string[]): string[] {
  return [...new Set([...current, ...added])].sort();
}

function HolidayKindBadge({ kind }: { kind: Holiday["kind"] }) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
        kind === "regular" ? "bg-navy/10 text-navy" : "bg-violet/10 text-violet"
      }`}
    >
      {kind === "regular" ? "Regular" : "Special"}
    </span>
  );
}

const WEEKDAY_FULL = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

function workWeekLabel(workDays: number[]) {
  const sorted = [...workDays].sort((a, b) => a - b);
  if (sorted.length === 0) return "None";
  const contiguous = sorted.every((day, index) => index === 0 || day === sorted[index - 1] + 1);
  if (contiguous && sorted.length > 2) {
    return `${WEEKDAY_FULL[sorted[0]]} to ${WEEKDAY_FULL[sorted[sorted.length - 1]]}`;
  }
  return sorted.map((day) => WEEKDAY_FULL[day]).join(", ");
}
