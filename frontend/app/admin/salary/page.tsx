"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button, Card, ErrorNote, LoadingState, PageBanner } from "@/components/ui";
import { api, ApiError, type Employee } from "@/lib/api";
import { useRequireRole } from "@/lib/auth";
import { formatPeso } from "@/lib/format";

export default function AdminSalary() {
  const { ready } = useRequireRole("admin");
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [hourlyRate, setHourlyRate] = useState("200");
  const [holidays, setHolidays] = useState<string[]>([]);
  const [pickedDate, setPickedDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [job, setJob] = useState("all");
  const [loading, setLoading] = useState(true);

  const jobs = useMemo(
    () => [...new Set(employees.map((employee) => employee.position))].sort((a, b) => a.localeCompare(b)),
    [employees],
  );

  const visibleEmployees = useMemo(() => {
    const list = job === "all" ? employees : employees.filter((employee) => employee.position === job);
    return [...list].sort((a, b) => a.name.localeCompare(b.name));
  }, [employees, job]);

  useEffect(() => {
    if (!ready) return;
    Promise.all([api.employees(), api.settings()])
      .then(([emps, s]) => {
        setEmployees(emps);
        setHourlyRate(String(s.ot_hourly_rate));
        setHolidays(s.holidays);
      })
      .catch((e: ApiError) => setError(e.message))
      .finally(() => setLoading(false));
  }, [ready]);

  async function saveSettings() {
    setNotice(null);
    const hourly = Number(hourlyRate);
    if (!Number.isFinite(hourly) || hourly <= 0 || hourly > 10000) {
      setError("Per hour must be a peso amount greater than 0.");
      return;
    }
    try {
      await api.updateSettings({ ot_hourly_rate: hourly, holidays });
      setError(null);
      setNotice("Overtime rates saved.");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save overtime rates.");
    }
  }

  return (
    <>
      <PageBanner art="salary" title="Salary" subtitle="Daily fees, work weeks, and the overtime rate." />

      {loading ? <LoadingState /> : <div className="space-y-6">
        {error && <ErrorNote message={error} />}
        {notice && (
          <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            {notice}
          </p>
        )}

        <Card>
          <h2 className="text-lg font-semibold text-heading">Overtime rate</h2>
          <div className="mt-4 space-y-5">
            <div>
              <label htmlFor="ot-hour" className="text-sm font-medium text-heading">
                Per hour
              </label>
              <div className="mt-1.5 flex items-center gap-3">
                <input
                  id="ot-hour"
                  inputMode="decimal"
                  value={hourlyRate}
                  onChange={(e) => setHourlyRate(e.target.value)}
                  className="w-28 rounded-xl border border-line bg-white px-4 py-2.5 text-sm focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
                />
                <span className="text-sm text-muted">PHP</span>
              </div>
              <p className="mt-1.5 text-sm text-muted">
                A day outside the schedule, such as Saturday for a Monday to Friday employee, is this rate × 8 hours.
              </p>
            </div>
            <div>
              <p className="text-sm font-medium text-heading">Per day</p>
              <p className="mt-1.5 text-sm text-heading">2 × daily fee</p>
              <p className="mt-1.5 text-sm text-muted">
                A holiday is always double pay. This cannot be changed.
              </p>
            </div>
            <div>
              <label htmlFor="holiday-picker" className="text-sm font-medium text-heading">
                Holiday dates
              </label>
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
              {holidays.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-2">
                  {holidays.map((day) => (
                    <li key={day} className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-3 py-1.5 text-sm text-heading">
                      {formatHoliday(day)}
                      <button
                        type="button"
                        className="text-muted hover:text-violet"
                        aria-label={`Remove ${formatHoliday(day)}`}
                        onClick={() => setHolidays((current) => current.filter((item) => item !== day))}
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <Button variant="outline" onClick={saveSettings}>
              Save rates
            </Button>
          </div>
        </Card>

        <div className="flex justify-start">
          <label className="flex items-center gap-3 text-sm text-muted">
            Sort by job:
            <span className="relative inline-flex items-center">
              <select
                value={job}
                onChange={(e) => setJob(e.target.value)}
                className="cursor-pointer appearance-none rounded-full border border-line bg-white py-2 pr-9 pl-4 text-sm font-medium text-heading focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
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

        <Card className="overflow-hidden p-0">
          {visibleEmployees.length === 0 ? (
            <p className="px-6 py-6 text-sm text-muted">No employees match this job.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-176 text-left text-sm">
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
          )}
        </Card>
      </div>}
    </>
  );
}

function formatHoliday(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-PH", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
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
