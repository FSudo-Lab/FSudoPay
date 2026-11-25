"use client";

import { useEffect, useState } from "react";
import { AppShell, FullPageLoading } from "@/components/app-shell";
import { Button, Card, ErrorNote, PageTitle } from "@/components/ui";
import { api, ApiError, type Employee } from "@/lib/api";
import { useRequireRole } from "@/lib/auth";
import { WEEKDAY_LETTER, WEEKDAY_SHORT } from "@/lib/format";

export default function AdminEmployees() {
  const { ready } = useRequireRole("admin");
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [otMultiplier, setOtMultiplier] = useState<string>("1.25");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    Promise.all([api.employees(), api.settings()])
      .then(([emps, s]) => {
        setEmployees(emps);
        setOtMultiplier(String(s.ot_multiplier));
      })
      .catch((e: ApiError) => setError(e.message));
  }, [ready]);

  async function saveSettings() {
    setNotice(null);
    const value = Number(otMultiplier);
    if (!Number.isFinite(value) || value < 1 || value > 5) {
      setError("OT multiplier must be between 1 and 5.");
      return;
    }
    try {
      await api.updateSettings(value);
      setError(null);
      setNotice("OT rate saved.");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save OT rate.");
    }
  }

  if (!ready) return <FullPageLoading />;

  return (
    <AppShell>
      <PageTitle eyebrow="Admin dashboard" title="Employees" />

      <div className="space-y-6">
        {error && <ErrorNote message={error} />}
        {notice && (
          <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            {notice}
          </p>
        )}

        <Card>
          <h2 className="text-lg font-semibold text-heading">Overtime rate</h2>
          <p className="mt-1 text-sm text-muted">
            Days worked outside an employee&apos;s work week are paid at per day fee × this multiplier.
          </p>
          <div className="mt-4 flex items-center gap-3">
            <input
              aria-label="OT multiplier"
              inputMode="decimal"
              value={otMultiplier}
              onChange={(e) => setOtMultiplier(e.target.value)}
              className="w-24 rounded-xl border border-line bg-white px-4 py-2.5 text-sm focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
            />
            <span className="text-sm text-muted">×</span>
            <Button variant="outline" onClick={saveSettings}>
              Save OT rate
            </Button>
          </div>
        </Card>

        <div className="grid gap-4 md:grid-cols-2">
          {employees.map((emp) => (
            <EmployeeCard key={emp.id} employee={emp} onError={setError} onNotice={setNotice} />
          ))}
        </div>
      </div>
    </AppShell>
  );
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
      <div className="mt-2 flex gap-1.5" role="group" aria-label={`Work days for ${employee.name}`}>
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
