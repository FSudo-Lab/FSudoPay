"use client";

import { CalendarDays, ChevronDown, Eye, EyeOff, Mail, MapPin, Phone, Search, Trash2, UserRound, Wallet, X } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { YearMonthSelect } from "@/components/month-select";
import { Button, Card, ErrorNote, LoadingState, PageBanner } from "@/components/ui";
import { api, ApiError, notifyNotificationsChanged, type Employee, type PayrollDetail, type PayrollRow, type PayrollSummary } from "@/lib/api";
import { useAuth, useRequireRole } from "@/lib/auth";
import { addSessionRequest, findSessionRequest, requestLengthLabel } from "@/lib/session-requests";
import { formatMonth, formatPeso, formatWorkWeek, WEEKDAY_LETTER, WEEKDAY_SHORT } from "@/lib/format";

const fieldClass =
  "mt-1.5 w-full rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-normal text-heading placeholder:text-muted/70 focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20";

function feeDigits(value: string): string {
  const cleaned = value.replace(/[^\d.]/g, "");
  const dot = cleaned.indexOf(".");
  if (dot === -1) return cleaned;
  return `${cleaned.slice(0, dot + 1)}${cleaned.slice(dot + 1).replace(/\./g, "")}`;
}

function isGmailAddress(value: string): boolean {
  return /^[^\s@]+@gmail\.com$/i.test(value.trim());
}

export default function ManageEmployees() {
  const { ready } = useRequireRole("admin");
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [availableMonths, setAvailableMonths] = useState<string[]>([]);
  const [payroll, setPayroll] = useState<PayrollSummary | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [position, setPosition] = useState("");
  const [customJob, setCustomJob] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fee, setFee] = useState("");
  const [addDays, setAddDays] = useState<number[]>([0, 1, 2, 3, 4]);
  const [query, setQuery] = useState("");
  const [jobFilter, setJobFilter] = useState("all");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingRemove, setPendingRemove] = useState<Employee | null>(null);
  const [pendingAdd, setPendingAdd] = useState<{
    name: string;
    email: string;
    position: string;
    perDayFee: number;
    password: string;
    workDays: number[];
  } | null>(null);
  const [adding, setAdding] = useState(false);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!profileId) return;
    const scrollY = window.scrollY;
    const body = document.body;
    const previous = {
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
      overflow: body.style.overflow,
    };
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.left = "0";
    body.style.right = "0";
    body.style.width = "100%";
    body.style.overflow = "hidden";
    return () => {
      body.style.position = previous.position;
      body.style.top = previous.top;
      body.style.left = previous.left;
      body.style.right = previous.right;
      body.style.width = previous.width;
      body.style.overflow = previous.overflow;
      window.scrollTo(0, scrollY);
    };
  }, [profileId]);

  const jobs = useMemo(
    () => [...new Set(employees.map((employee) => employee.position))].sort((a, b) => a.localeCompare(b)),
    [employees],
  );
  useEffect(() => {
    if (!ready) return;
    api
      .employees()
      .then(setEmployees)
      .catch((e: ApiError) => setError(e.message))
      .finally(() => setLoading(false));
    api
      .months()
      .then((months) => {
        setAvailableMonths(months);
        return months[0] ? api.payroll(months[0]) : null;
      })
      .then((summary) => {
        if (summary) setPayroll(summary);
      })
      .catch((e: ApiError) => setError(e.message));
  }, [ready]);

  const listed = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return [...employees]
      .filter((employee) => jobFilter === "all" || employee.position === jobFilter)
      .filter((employee) => {
        if (!needle) return true;
        return [employee.name, employee.position, employee.email].some((value) =>
          value.toLowerCase().includes(needle),
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [employees, query, jobFilter]);

  const profile = employees.find((employee) => employee.id === profileId) ?? null;

  async function addEmployee(event: FormEvent) {
    event.preventDefault();
    setNotice(null);
    const perDayFee = Number(fee);
    const jobTitle = position === "other" ? customJob.trim() : position;
    if (!name.trim() || !jobTitle) {
      setError("Full name and position are required.");
      return;
    }
    if (!isGmailAddress(email) || password.length < 4) {
      setError("Email must end with @gmail.com, and the password needs at least 4 characters.");
      return;
    }
    if (!Number.isFinite(perDayFee) || perDayFee <= 0) {
      setError("Per day fee must be a number greater than 0.");
      return;
    }
    if (addDays.length === 0) {
      setError("Choose at least one work day.");
      return;
    }
    setError(null);
    setPendingAdd({
      name: name.trim(),
      email: email.trim(),
      position: jobTitle,
      perDayFee,
      password,
      workDays: [...addDays],
    });
  }

  async function confirmAdd() {
    if (!pendingAdd) return;
    setAdding(true);
    setNotice(null);
    try {
      const created = await api.addEmployee({
        name: pendingAdd.name,
        position: pendingAdd.position,
        per_day_fee: pendingAdd.perDayFee,
        email: pendingAdd.email,
        password: pendingAdd.password,
        work_days: pendingAdd.workDays,
      });
      setEmployees((current) => [...current, created]);
      setName("");
      setEmail("");
      setPosition("");
      setCustomJob("");
      setPassword("");
      setFee("");
      setAddDays([0, 1, 2, 3, 4]);
      setError(null);
      setNotice(`${created.name} was added. They can sign in with the email and password you entered.`);
      notifyNotificationsChanged();
      setPendingAdd(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not add employee.");
      setPendingAdd(null);
    } finally {
      setAdding(false);
    }
  }

  async function confirmRemove() {
    if (!pendingRemove) return;
    const employee = pendingRemove;
    setBusyId(employee.id);
    setNotice(null);
    try {
      await api.removeEmployee(employee.id);
      setEmployees((current) => current.filter((row) => row.id !== employee.id));
      if (profileId === employee.id) setProfileId(null);
      setError(null);
      setNotice(`${employee.name} was removed.`);
      notifyNotificationsChanged();
      setPendingRemove(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not remove employee.");
    } finally {
      setBusyId(null);
    }
  }

  function closeProfile() {
    setProfileId(null);
    setNotice(null);
  }

  function saveProfile(updated: Employee) {
    setEmployees((current) => current.map((row) => (row.id === updated.id ? updated : row)));
    setNotice(`${updated.name} was updated.`);
    setError(null);
  }

  async function refreshPayroll() {
    if (!payroll?.month) return;
    setPayroll(await api.payroll(payroll.month));
  }

  return (
    <>
      <PageBanner art="people" title="Employees" subtitle="Add people, update their details, and review attendance." />

      <div className="space-y-6">
        {error && <ErrorNote message={error} />}
        {loading ? <LoadingState /> : <>

        <Card>
          <h2 className="text-lg font-semibold text-heading">Add employee</h2>
          <p className="mt-1 text-sm text-muted">
            The email and password are this employee&apos;s login.
          </p>
          <form onSubmit={addEmployee} className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="Full name">
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Enter full name" className={fieldClass} />
            </Field>
            <Field label="Email">
              <input
                type="email"
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@gmail.com"
                className={fieldClass}
              />
            </Field>
            <Field label="Position">
              <ChoiceSelect
                value={position}
                onChange={setPosition}
                placeholder="Select a position"
                options={jobs}
                otherLabel="Others/Specify"
              />
              {position === "other" && (
                <input
                  value={customJob}
                  onChange={(e) => setCustomJob(e.target.value)}
                  placeholder="Type the job title"
                  className={fieldClass}
                />
              )}
            </Field>
            <Field label="Password">
              <span className="relative mt-1.5 block">
                <input
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className={`${fieldClass} mt-0 pr-11`}
                />
                <button
                  type="button"
                  className="absolute top-1/2 right-3 -translate-y-1/2 text-muted hover:text-violet"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((open) => !open)}
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </span>
            </Field>
            <Field label="Per day fee (PHP)">
              <input
                inputMode="decimal"
                value={fee}
                onChange={(e) => setFee(feeDigits(e.target.value))}
                placeholder="0.00"
                className={fieldClass}
              />
            </Field>
            <div>
              <p className="text-sm font-medium text-heading">Work days</p>
              <p className="mt-1 text-sm text-muted">{formatWorkWeek(addDays)}</p>
              <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Work days for the new employee">
                {WEEKDAY_LETTER.map((letter, day) => {
                  const on = addDays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={on}
                      aria-label={WEEKDAY_SHORT[day]}
                      onClick={() =>
                        setAddDays((current) =>
                          current.includes(day) ? current.filter((item) => item !== day) : [...current, day].sort((a, b) => a - b),
                        )
                      }
                      className={`size-9 rounded-full text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50 ${
                        on ? "bg-navy text-white" : "bg-line/60 text-muted hover:text-violet"
                      }`}
                    >
                      {letter}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex justify-end sm:col-span-2">
              <Button type="submit">Add employee</Button>
            </div>
          </form>
        </Card>

        <Card className="overflow-hidden p-0">
          <div className="flex flex-col gap-3 px-6 pt-6 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-lg font-semibold text-heading">Employee list</h2>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <span className="relative block">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search employees..."
                  className="w-full rounded-xl border border-line bg-white py-2.5 pr-4 pl-9 text-sm text-heading placeholder:text-muted/70 focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20 sm:w-56"
                />
              </span>
              <ChoiceSelect
                value={jobFilter}
                onChange={setJobFilter}
                placeholder="All jobs"
                options={jobs}
                allowAll
                flush
              />
            </div>
          </div>

          {listed.length === 0 ? (
            <p className="px-6 py-6 text-sm text-muted">No employees match this search.</p>
          ) : (
            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-176 text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-xs uppercase tracking-[0.12em] text-muted">
                    <th className="px-6 py-4 font-semibold">Employee</th>
                    <th className="px-4 py-4 font-semibold">Position</th>
                    <th className="px-4 py-4 text-right font-semibold">Per day</th>
                    <th className="px-4 py-4 font-semibold">Status</th>
                    <th className="px-6 py-4 text-center font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {listed.map((employee) => (
                    <tr key={employee.id} className="border-b border-line/70 last:border-0">
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <Avatar name={employee.name} createdAt={employee.created_at} />
                          <p className="font-semibold text-heading">{employee.name}</p>
                        </div>
                      </td>
                      <td className="px-4 py-4 text-heading">{employee.position}</td>
                      <td className="px-4 py-4 text-right font-semibold text-heading tabular-nums">
                        {formatPeso(employee.per_day_fee)}
                      </td>
                      <td className="px-4 py-4">
                        <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                          Active
                        </span>
                      </td>
                      <td className="px-6 py-4 text-center">
                        <div className="flex flex-wrap justify-center gap-2">
                          <button
                            type="button"
                            className="inline-flex items-center gap-2 rounded-xl border border-violet/25 bg-violet/5 px-3 py-2 text-sm font-semibold text-violet transition hover:bg-violet/10"
                            onClick={() => setProfileId(employee.id)}
                          >
                            <Eye className="size-4" />
                            View profile
                          </button>
                          <button
                            type="button"
                            className="inline-flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-600 transition hover:bg-red-100 disabled:opacity-50"
                            disabled={busyId === employee.id}
                            onClick={() => setPendingRemove(employee)}
                          >
                            <Trash2 className="size-4" />
                            {busyId === employee.id ? "Removing…" : "Remove"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        </>}
      </div>

      {profile && (
        <div
          className="fixed inset-0 z-50 overflow-y-auto bg-navy/40 px-4 py-8"
          onClick={closeProfile}
        >
          <div className="mx-auto flex min-h-full w-full max-w-2xl items-center">
          <div className="w-full space-y-4" onClick={(event) => event.stopPropagation()}>
            {error && <ErrorNote message={error} />}
            <ProfilePanel
              employee={profile}
              jobs={jobs}
              payroll={payroll?.rows.find((row) => row.employee_id === profile.id) ?? null}
              month={payroll?.month ?? ""}
              months={availableMonths}
              onClose={closeProfile}
              onSaved={saveProfile}
              onWorkWeekSaved={refreshPayroll}
              onError={setError}
            />
          </div>
          </div>
        </div>
      )}

      {notice && (
        <div className="pointer-events-none fixed top-6 right-0 left-0 z-40 flex justify-center px-4 lg:left-64">
          <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 shadow-lg">
            {notice}
          </p>
        </div>
      )}

      {pendingAdd && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/40 px-6" onClick={() => !adding && setPendingAdd(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-title"
            className="w-full max-w-md rounded-2xl border border-line bg-white p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <p id="add-title" className="text-lg font-semibold text-heading">Add this employee?</p>
            <p className="mt-2 text-sm text-muted">Check the details before creating their login.</p>
            <dl className="mt-4 space-y-3 text-sm">
              <div>
                <dt className="text-muted">Full name</dt>
                <dd className="mt-0.5 font-medium text-heading">{pendingAdd.name}</dd>
              </div>
              <div>
                <dt className="text-muted">Email</dt>
                <dd className="mt-0.5 font-medium text-heading">{pendingAdd.email}</dd>
              </div>
              <div>
                <dt className="text-muted">Position</dt>
                <dd className="mt-0.5 font-medium text-heading">{pendingAdd.position}</dd>
              </div>
              <div>
                <dt className="text-muted">Per day</dt>
                <dd className="mt-0.5 font-medium text-heading">{formatPeso(pendingAdd.perDayFee)}</dd>
              </div>
              <div>
                <dt className="text-muted">Work days</dt>
                <dd className="mt-0.5 font-medium text-heading">{formatWorkWeek(pendingAdd.workDays)}</dd>
              </div>
            </dl>
            <div className="mt-6 flex justify-end gap-2">
              <Button variant="outline" disabled={adding} onClick={() => setPendingAdd(null)}>
                Cancel
              </Button>
              <Button disabled={adding} onClick={confirmAdd}>
                {adding ? "Adding…" : "Confirm"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {pendingRemove && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/40 px-6" onClick={() => busyId === null && setPendingRemove(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="remove-title"
            className="w-full max-w-md rounded-2xl border border-line bg-white p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <p id="remove-title" className="text-lg font-semibold text-heading">
              Remove {pendingRemove.name}?
            </p>
            <p className="mt-2 text-sm text-muted">
              {pendingRemove.name} will be taken off the employee list, and their login will stop working.
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <Button variant="outline" disabled={busyId !== null} onClick={() => setPendingRemove(null)}>
                Cancel
              </Button>
              <button
                type="button"
                className="inline-flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-600 transition hover:bg-red-100 disabled:opacity-50"
                disabled={busyId !== null}
                onClick={confirmRemove}
              >
                <Trash2 className="size-4" />
                {busyId ? "Removing…" : "Remove"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function ProfilePanel({
  employee,
  jobs,
  payroll,
  month,
  months,
  onClose,
  onSaved,
  onWorkWeekSaved,
  onError,
}: {
  employee: Employee;
  jobs: string[];
  payroll: PayrollRow | null;
  month: string;
  months: string[];
  onClose: () => void;
  onSaved: (employee: Employee) => void;
  onWorkWeekSaved: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const [tab, setTab] = useState<"profile" | "attendance" | "payroll">("profile");
  const [detail, setDetail] = useState<PayrollDetail | null>(null);
  const [payrollMonth, setPayrollMonth] = useState(month);
  const [payrollView, setPayrollView] = useState<PayrollDetail | null>(null);
  const [editing, setEditing] = useState(false);
  const [position, setPosition] = useState(employee.position);
  const [customJob, setCustomJob] = useState("");
  const [fee, setFee] = useState(String(employee.per_day_fee));
  const [workDays, setWorkDays] = useState<number[]>(employee.work_days);
  const [saving, setSaving] = useState(false);
  const [savingDays, setSavingDays] = useState(false);
  const [requestOpen, setRequestOpen] = useState(false);
  const [requestDate, setRequestDate] = useState("");
  const [requestLength, setRequestLength] = useState<"whole" | "half">("whole");
  const [requestDialog, setRequestDialog] = useState<null | "confirm" | "duplicate" | "sent">(null);
  const { user } = useAuth();

  useEffect(() => {
    if (!month) return;
    let ignore = false;
    setDetail(null);
    api
      .payrollDetail(employee.id, month)
      .then((row) => {
        if (!ignore) setDetail(row);
      })
      .catch(() => {
        if (!ignore) setDetail(null);
      });
    return () => {
      ignore = true;
    };
  }, [employee.id, month]);

  useEffect(() => {
    if (!payrollMonth) return;
    let ignore = false;
    api
      .payrollDetail(employee.id, payrollMonth)
      .then((row) => {
        if (!ignore) setPayrollView(row);
      })
      .catch(() => {
        if (!ignore) setPayrollView(null);
      });
    return () => {
      ignore = true;
    };
  }, [employee.id, payrollMonth]);

  useEffect(() => {
    setTab("profile");
    setEditing(false);
    setPosition(jobs.includes(employee.position) ? employee.position : "other");
    setCustomJob(jobs.includes(employee.position) ? "" : employee.position);
    setFee(String(employee.per_day_fee));
    setWorkDays([...employee.work_days]);
    setPayrollMonth(month);
    setRequestOpen(false);
    setRequestDate("");
    setRequestLength("whole");
    setRequestDialog(null);
    // Reset only when a different employee is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employee.id]);

  async function save() {
    const jobTitle = position === "other" ? customJob.trim() : position;
    const perDayFee = Number(fee);
    if (!jobTitle || !Number.isFinite(perDayFee) || perDayFee <= 0) {
      onError("Position and a per day fee greater than 0 are required.");
      return;
    }
    setSaving(true);
    try {
      const updated = await api.updateEmployee(employee.id, {
        position: jobTitle,
        per_day_fee: perDayFee,
      });
      onSaved(updated);
      setEditing(false);
    } catch (e) {
      onError(e instanceof ApiError ? e.message : "Could not update employee.");
    } finally {
      setSaving(false);
    }
  }

  function toggleWorkDay(day: number) {
    setWorkDays((current) => (current.includes(day) ? current.filter((item) => item !== day) : [...current, day].sort((a, b) => a - b)));
  }

  async function saveWorkWeek() {
    if (workDays.length === 0) {
      onError("Choose at least one work day.");
      return;
    }
    setSavingDays(true);
    try {
      const updated = await api.updateEmployee(employee.id, { work_days: workDays });
      onSaved(updated);
      await onWorkWeekSaved();
      if (month) setDetail(await api.payrollDetail(employee.id, month));
    } catch (e) {
      onError(e instanceof ApiError ? e.message : "Could not update the work week.");
    } finally {
      setSavingDays(false);
    }
  }

  const savedWorkDays = [...employee.work_days].sort((a, b) => a - b).join(",");
  const workWeekChanged = [...workDays].sort((a, b) => a - b).join(",") !== savedWorkDays;

  function askOvertimeRequest() {
    if (!requestDate || requestDate < todayIso()) {
      onError("Choose today or a later day.");
      return;
    }
    setRequestDialog(findSessionRequest(employee.id, requestDate) ? "duplicate" : "confirm");
  }

  function sendOvertimeRequest() {
    const length = requestLength === "whole" ? "a whole day" : "a half day";
    const hrName = user?.name || "HR";
    addSessionRequest({
      title: "Overtime request",
      kind: "payroll",
      employeeId: employee.id,
      workDate: requestDate,
      dayLength: requestLength,
      message: `${hrName} requested ${employee.name} to work on ${formatRequestDay(requestDate)} for ${length}.`,
    });
    setRequestDialog("sent");
  }

  function closeSentRequest() {
    setRequestDialog(null);
    setRequestOpen(false);
    setRequestDate("");
    setRequestLength("whole");
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="profile-title">
    <Card>
        <div className="relative">
          <button type="button" className="absolute top-0 right-0 rounded-full p-1 text-muted hover:text-violet" aria-label="Close profile" onClick={onClose}>
            <X className="size-5" />
          </button>
          <div className="flex flex-col items-center px-8 text-center">
            <Avatar name={employee.name} createdAt={employee.created_at} large />
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <h2 id="profile-title" className="text-lg font-semibold text-heading">
                {employee.name}
              </h2>
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">Active</span>
            </div>
            <p className="text-sm text-muted">{employee.position}</p>
          </div>
        </div>

        <div className="mx-auto mt-6 flex w-fit max-w-full gap-1 rounded-2xl bg-paper p-1 max-[400px]:[&_svg]:hidden" role="tablist">
          <TabButton current={tab} value="profile" icon={<UserRound className="size-4" />} label="Profile" onClick={setTab} />
          <TabButton current={tab} value="attendance" icon={<CalendarDays className="size-4" />} label="Attendance" onClick={setTab} />
          <TabButton current={tab} value="payroll" icon={<Wallet className="size-4" />} label="Payroll" onClick={setTab} />
        </div>

        {tab === "profile" && (
          <div className="mt-6 space-y-6">
            <section>
              <h3 className="text-sm font-semibold text-heading">Personal information</h3>
              <div className="mt-3 space-y-4">
                <DetailText label="Email" icon={<Mail className="size-4" />} value={employee.email || "No login yet"} />
                <DetailText label="Contact number" icon={<Phone className="size-4" />} value={employee.phone || "—"} />
                <DetailText label="Address" icon={<MapPin className="size-4" />} value={employee.location || "—"} />
              </div>
            </section>
            <section>
              <h3 className="text-sm font-semibold text-heading">Employment information</h3>
              {editing ? (
                <div className="mt-3 space-y-3">
                  <Field label="Position">
                    <ChoiceSelect value={position} onChange={setPosition} placeholder="Select a position" options={jobs} otherLabel="Others/Specify" />
                    {position === "other" && (
                      <input value={customJob} onChange={(e) => setCustomJob(e.target.value)} placeholder="Type the job title" className={fieldClass} />
                    )}
                  </Field>
                  <Field label="Per day fee (PHP)">
                    <input inputMode="decimal" value={fee} onChange={(e) => setFee(feeDigits(e.target.value))} className={fieldClass} />
                  </Field>
                </div>
              ) : (
                <div className="mt-3 space-y-4">
                  <DetailText label="Position" value={employee.position} />
                  <DetailText label="Daily fee" value={`${formatPeso(employee.per_day_fee)} per day`} />
                </div>
              )}
              <div className="mt-4">
                <DetailText label="Joined" value={formatJoined(employee.created_at)} />
              </div>
            </section>
            <div className="flex justify-end gap-2">
              {editing ? (
                <>
                  <Button variant="outline" disabled={saving} onClick={() => setEditing(false)}>
                    Cancel
                  </Button>
                  <Button disabled={saving} onClick={save}>
                    {saving ? "Saving…" : "Save profile"}
                  </Button>
                </>
              ) : (
                <Button onClick={() => setEditing(true)}>
                  Edit profile
                </Button>
              )}
            </div>
          </div>
        )}

        {tab === "attendance" && (
          <div className="mt-6">
            <div className="text-center">
              <p className="text-sm font-semibold text-heading">Working days</p>
              <p className="mt-1 text-sm text-muted">{formatWorkWeek(workDays)}</p>
              <div className="mt-3 flex justify-center gap-1.5" role="group" aria-label={`Working days for ${employee.name}`}>
                {WEEKDAY_LETTER.map((letter, day) => {
                  const on = workDays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={on}
                      aria-label={WEEKDAY_SHORT[day]}
                      onClick={() => toggleWorkDay(day)}
                      className={`size-9 rounded-full text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50 ${
                        on ? "bg-navy text-white" : "bg-line/60 text-muted hover:text-violet"
                      }`}
                    >
                      {letter}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-muted">This is the work week used for salary. Other days are paid as overtime.</p>
              {workWeekChanged && (
                <Button className="mt-3" disabled={savingDays} onClick={saveWorkWeek}>
                  {savingDays ? "Saving…" : "Save work week"}
                </Button>
              )}
            </div>
            {!month || !payroll ? (
              <p className="mt-6 text-sm text-muted">No attendance for this month yet.</p>
            ) : (
            <div className="mt-6">
              <p className="text-sm text-muted">{formatMonth(month)}</p>
              <dl className="mt-3 space-y-3 text-sm">
                <InfoRow label="Days worked" value={String(payroll.days_worked)} />
                {detail && (
                  <AttendanceCalendar
                    month={month}
                    worked={[...detail.regular_dates, ...detail.ot_dates, ...detail.holiday_dates]}
                    overtime={detail.ot_dates}
                    workDays={detail.work_days}
                  />
                )}
                <InfoRow label="Overtime days" value={String(payroll.ot_days)} />
                <InfoRow label="Holiday days" value={String(payroll.holiday_days)} />
              </dl>
              <div className="mt-4">
                {requestOpen ? (
                  <div className="space-y-3 rounded-xl border border-line bg-paper/40 p-4">
                    <Field label="Work day">
                      <input
                        type="date"
                        min={todayIso()}
                        value={requestDate}
                        onChange={(event) => setRequestDate(event.target.value)}
                        className={fieldClass}
                      />
                    </Field>
                    <div>
                      <p className="text-sm font-medium text-heading">Length</p>
                      <div className="mt-1.5 flex gap-2">
                        <LengthChoice current={requestLength} value="whole" label="Whole day" onClick={setRequestLength} />
                        <LengthChoice current={requestLength} value="half" label="Half day" onClick={setRequestLength} />
                      </div>
                    </div>
                    <div className="flex justify-end gap-2">
                      <Button variant="outline" onClick={() => setRequestOpen(false)}>
                        Cancel
                      </Button>
                      <Button onClick={askOvertimeRequest}>Send request</Button>
                    </div>
                  </div>
                ) : (
                  <Button variant="outline" onClick={() => setRequestOpen(true)}>
                    Request overtime
                  </Button>
                )}
              </div>
            </div>
            )}
          </div>
        )}

        {tab === "payroll" && (
          <div className="mt-6">
            {months.length > 0 && payrollMonth && (
              <YearMonthSelect months={months} value={payrollMonth} onChange={setPayrollMonth} />
            )}
            <MonthFacts
              month={payrollMonth}
              empty={payrollView?.month === payrollMonth ? "No payroll for this month yet." : "Loading…"}
              rows={
                payrollView?.month === payrollMonth
                  ? [
                      ["Regular pay", formatPeso(payrollView.regular_pay)],
                      ["Overtime pay", formatPeso(payrollView.ot_pay)],
                      ["Holiday pay", formatPeso(payrollView.holiday_pay)],
                      ["Total salary", formatPeso(payrollView.total_salary)],
                      ["Status", payrollView.paid ? "Paid" : "Unpaid"],
                    ]
                  : []
              }
            />
          </div>
        )}
    </Card>
    {requestDialog === "confirm" && requestDate && (
      <RequestDialog
        title="Send this request?"
        message={`Are you sure you want to request ${employee.name} to work on ${formatRequestDay(requestDate)} for a ${requestLength === "whole" ? "whole day" : "half day"}?`}
        confirmLabel="Send request"
        onCancel={() => setRequestDialog(null)}
        onConfirm={sendOvertimeRequest}
      />
    )}
    {requestDialog === "duplicate" && requestDate && (
      <RequestDialog
        title="Request already sent"
        message={duplicateRequestMessage(employee.id, employee.name, requestDate)}
        confirmLabel="OK"
        onConfirm={() => setRequestDialog(null)}
      />
    )}
    {requestDialog === "sent" && requestDate && (
      <RequestDialog
        title="Request sent"
        message={`Successfully sent the request for ${employee.name} on ${formatRequestDay(requestDate)} for a ${requestLength === "whole" ? "whole day" : "half day"}.`}
        confirmLabel="OK"
        onConfirm={closeSentRequest}
      />
    )}
    </div>
  );
}

function RequestDialog({
  title,
  message,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel?: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-navy/40 px-6">
      <div role="dialog" aria-modal="true" aria-labelledby="request-dialog-title" className="w-full max-w-md rounded-2xl border border-line bg-white p-6 shadow-xl">
        <p id="request-dialog-title" className="text-lg font-semibold text-heading">
          {title}
        </p>
        <p className="mt-2 text-sm text-muted">{message}</p>
        <div className="mt-6 flex justify-end gap-2">
          {onCancel && (
            <Button variant="outline" onClick={onCancel}>
              Cancel
            </Button>
          )}
          <Button onClick={onConfirm}>{confirmLabel}</Button>
        </div>
      </div>
    </div>
  );
}

function duplicateRequestMessage(employeeId: string, name: string, workDate: string) {
  const sent = findSessionRequest(employeeId, workDate);
  const length = sent ? requestLengthLabel(sent) : "";
  const when = formatRequestDay(workDate);
  return `You already sent a request for ${name} on ${when}${length ? ` for ${length}` : ""}.`;
}

function todayIso() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function formatRequestDay(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-PH", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function LengthChoice({
  current,
  value,
  label,
  onClick,
}: {
  current: "whole" | "half";
  value: "whole" | "half";
  label: string;
  onClick: (value: "whole" | "half") => void;
}) {
  const active = current === value;
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={() => onClick(value)}
      className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
        active ? "bg-navy text-white" : "bg-white text-muted hover:text-violet"
      }`}
    >
      {label}
    </button>
  );
}

function AttendanceCalendar({
  month,
  worked,
  overtime,
  workDays,
}: {
  month: string;
  worked: string[];
  overtime: string[];
  workDays: number[];
}) {
  const [year, mon] = month.split("-").map(Number);
  const first = new Date(year, mon - 1, 1);
  const daysInMonth = new Date(year, mon, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const present = new Set(worked);
  const extra = new Set(overtime);
  const schedule = new Set(workDays);
  const cells: Array<number | null> = Array.from({ length: lead }, () => null);
  for (let day = 1; day <= daysInMonth; day += 1) cells.push(day);
  while (cells.length % 7 !== 0) cells.push(null);

  return (
    <div className="mx-auto w-full max-w-md rounded-xl border border-line bg-white px-3 py-3">
      <div className="grid grid-cols-7 text-center text-[11px] font-semibold text-muted">
        {WEEKDAY_SHORT.map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-7 gap-y-1">
        {cells.map((day, index) => {
          if (!day) return <span key={`empty-${index}`} />;
          const iso = `${year}-${String(mon).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
          const weekday = (new Date(year, mon - 1, day).getDay() + 6) % 7;
          const came = present.has(iso);
          const ot = extra.has(iso);
          const missed = !came && schedule.has(weekday) && iso <= today;
          const dot = ot ? "bg-violet" : came ? "bg-emerald-500" : missed ? "bg-red-500" : "bg-transparent";
          const meaning = ot ? "Overtime" : came ? "Present" : missed ? "Absent" : "";
          return (
            <span key={iso} className="flex flex-col items-center gap-1 py-1 text-xs text-heading" title={meaning}>
              {day}
              <span className={`size-1.5 rounded-full ${dot}`} />
            </span>
          );
        })}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-emerald-500" /> Present
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-violet" /> Overtime
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-red-500" /> Absent
        </span>
      </div>
    </div>
  );
}

function MonthFacts({ month, empty, rows }: { month: string; empty: string; rows: [string, string][] }) {
  if (!month || rows.length === 0) {
    return <p className="mt-6 text-sm text-muted">{empty}</p>;
  }
  return (
    <div className="mt-6">
      <p className="text-sm text-muted">{formatMonth(month)}</p>
      <dl className="mt-3 space-y-3 text-sm">
        {rows.map(([label, value]) => (
          <InfoRow key={label} label={label} value={value} />
        ))}
      </dl>
    </div>
  );
}

function formatJoined(iso: string) {
  const parsed = new Date(iso);
  if (!iso || Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleDateString("en-PH", { month: "long", day: "numeric", year: "numeric" });
}

function DetailText({ label, value, icon }: { label: string; value: string; icon?: ReactNode }) {
  if (icon) {
    return (
      <div className="flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-violet/10 text-violet" title={label} aria-label={label}>
          {icon}
        </span>
        <p className="text-sm font-medium text-heading">{value}</p>
      </div>
    );
  }
  return (
    <div>
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-sm font-medium text-heading">{value}</p>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border border-line bg-paper/70 px-3 py-2.5">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right font-medium text-heading">{value}</dd>
    </div>
  );
}

function TabButton({
  current,
  value,
  icon,
  label,
  onClick,
}: {
  current: string;
  value: "profile" | "attendance" | "payroll";
  icon: ReactNode;
  label: string;
  onClick: (value: "profile" | "attendance" | "payroll") => void;
}) {
  const active = current === value;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs font-semibold sm:text-sm ${
        active ? "bg-white text-violet shadow-sm" : "text-muted hover:text-violet"
      }`}
      onClick={() => onClick(value)}
    >
      {icon}
      {label}
    </button>
  );
}

function isNewHire(createdAt: string | undefined) {
  if (!createdAt) return false;
  const added = new Date(createdAt);
  if (Number.isNaN(added.getTime())) return false;
  const threeMonthsLater = new Date(added);
  threeMonthsLater.setMonth(threeMonthsLater.getMonth() + 3);
  return new Date() < threeMonthsLater;
}

function Avatar({ name, createdAt, large = false }: { name: string; createdAt?: string; large?: boolean }) {
  return (
    <span className={`relative grid shrink-0 place-items-center ${large ? "size-24" : "size-10"}`}>
      {isNewHire(createdAt) && (
        <span className="absolute -top-2 left-1/2 z-10 -translate-x-1/2 rounded-full bg-violet px-1.5 text-[9px] leading-4 font-bold tracking-wide text-white uppercase">
          New
        </span>
      )}
      <span
        className={`grid place-items-center rounded-full bg-violet/15 font-semibold text-violet ${
          large ? "size-24 text-3xl" : "size-10 text-sm"
        }`}
      >
        {name.trim().charAt(0).toUpperCase() || "?"}
      </span>
    </span>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm font-medium text-heading">
      {label}
      {children}
    </label>
  );
}

function ChoiceSelect({
  value,
  onChange,
  placeholder,
  options,
  otherLabel,
  allowAll = false,
  flush = false,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  options: string[];
  otherLabel?: string;
  allowAll?: boolean;
  flush?: boolean;
}) {
  return (
    <span className={`relative block ${flush ? "" : "mt-1.5"}`}>
      <select
        value={allowAll && value === "all" ? "all" : value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full cursor-pointer appearance-none rounded-xl border border-line bg-white py-2.5 pr-10 pl-4 text-sm font-normal text-heading focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
      >
        {allowAll ? (
          <option value="all">{placeholder}</option>
        ) : (
          <option value="">{placeholder}</option>
        )}
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
        {otherLabel && <option value="other">{otherLabel}</option>}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-violet" aria-hidden />
    </span>
  );
}
