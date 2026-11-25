"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { AppShell, FullPageLoading } from "@/components/app-shell";
import { Button, Card, ErrorNote, PageTitle } from "@/components/ui";
import { api, ApiError, type Employee } from "@/lib/api";
import { useRequireRole } from "@/lib/auth";
import { WEEKDAY_LETTER, WEEKDAY_SHORT } from "@/lib/format";

export default function AdminSalary() {
  const { ready } = useRequireRole("admin");
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [hourlyRate, setHourlyRate] = useState("200");
  const [holidays, setHolidays] = useState<string[]>([]);
  const [pickedDate, setPickedDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [job, setJob] = useState("all");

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
      .catch((e: ApiError) => setError(e.message));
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

  if (!ready) return <FullPageLoading />;

  return (
    <AppShell>
      <PageTitle title="Salary" />

      <div className="space-y-6">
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

        <div className="grid gap-4 md:grid-cols-2">
          {visibleEmployees.map((emp) => (
            <EmployeeCard key={emp.id} employee={emp} onError={setError} onNotice={setNotice} />
          ))}
        </div>
      </div>
    </AppShell>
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

function EmployeeCard({
  employee,
  onError,
  onNotice,
}: {
  employee: Employee;
  onError: (m: string | null) => void;
  onNotice: (m: string | null) => void;
}) {
  const [fee, setFee] = useState(String(employee.per_day_fee));
  const [days, setDays] = useState<number[]>(employee.work_days);
  const [saving, setSaving] = useState(false);

  const toggle = (i: number) => setDays((d) => (d.includes(i) ? d.filter((x) => x !== i) : [...d, i].sort()));

  async function save() {
    const value = Number(fee);
    if (!Number.isFinite(value) || value <= 0) {
      onError("Per day fee must be a number greater than 0.");
      return;
    }
    if (days.length === 0) {
      onError("Choose at least one work day.");
      return;
    }
    setSaving(true);
    onNotice(null);
    try {
      await api.updateEmployee(employee.id, { per_day_fee: value, work_days: days });
      onError(null);
      onNotice(`Saved ${employee.name}.`);
    } catch (e) {
      onError(e instanceof ApiError ? e.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <p className="font-semibold text-heading">{employee.name}</p>
      <p className="text-sm text-muted">{employee.position}</p>

      <label className="mt-5 block text-sm font-medium text-heading" htmlFor={`fee-${employee.id}`}>
        Per day fee (PHP)
      </label>
      <input
        id={`fee-${employee.id}`}
        inputMode="decimal"
        value={fee}
        onChange={(e) => setFee(e.target.value)}
        className="mt-1.5 w-40 rounded-xl border border-line bg-white px-4 py-2.5 text-sm focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
      />

      <p className="mt-5 text-sm font-medium text-heading">Work week</p>
      <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={`Work days for ${employee.name}`}>
        {WEEKDAY_LETTER.map((letter, i) => {
          const on = days.includes(i);
          return (
            <button
              key={i}
              type="button"
              aria-pressed={on}
              aria-label={WEEKDAY_SHORT[i]}
              onClick={() => toggle(i)}
              className={`size-9 rounded-full text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50 ${
                on ? "bg-navy text-white" : "bg-line/60 text-muted hover:text-violet"
              }`}
            >
              {letter}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-muted">Work on days that are not highlighted is paid as overtime.</p>

      <Button className="mt-5" onClick={save} disabled={saving}>
        {saving ? "Saving…" : "Save changes"}
      </Button>
    </Card>
  );
}
