"use client";

import { CalendarDays, ChevronDown, Eye, EyeOff, Search, Trash2, UserRound, Wallet, X } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { AppShell, FullPageLoading } from "@/components/app-shell";
import { Button, Card, ErrorNote, PageTitle } from "@/components/ui";
import { api, ApiError, notifyNotificationsChanged, type Employee, type PayrollDetail, type PayrollRow, type PayrollSummary } from "@/lib/api";
import { useRequireRole } from "@/lib/auth";
import { formatMonth, formatPeso, WEEKDAY_SHORT } from "@/lib/format";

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
  const [payroll, setPayroll] = useState<PayrollSummary | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [position, setPosition] = useState("");
  const [customJob, setCustomJob] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fee, setFee] = useState("");
  const [query, setQuery] = useState("");
  const [jobFilter, setJobFilter] = useState("all");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingRemove, setPendingRemove] = useState<Employee | null>(null);
  const [profileId, setProfileId] = useState<string | null>(null);

  const jobs = useMemo(
    () => [...new Set(employees.map((employee) => employee.position))].sort((a, b) => a.localeCompare(b)),
    [employees],
  );
  useEffect(() => {
    if (!ready) return;
    Promise.all([api.employees(), api.months()])
      .then(async ([rows, months]) => {
        setEmployees(rows);
        if (months[0]) setPayroll(await api.payroll(months[0]));
      })
      .catch((e: ApiError) => setError(e.message));
  }, [ready]);

  const listed = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return [...employees]
      .filter((employee) => jobFilter === "all" || employee.position === jobFilter)
      .filter((employee) => {
        if (!needle) return true;
        return [employee.name, employee.position, employee.department, employee.email].some((value) =>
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
    try {
      const created = await api.addEmployee({
        name: name.trim(),
        position: jobTitle,
        per_day_fee: perDayFee,
        email: email.trim(),
        password,
      });
      setEmployees((current) => [...current, created]);
      setName("");
      setEmail("");
      setPosition("");
      setCustomJob("");
      setPassword("");
      setFee("");
      setError(null);
      setNotice(`${created.name} was added. They can sign in with the email and password you entered.`);
      notifyNotificationsChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not add employee.");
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

  function saveProfile(updated: Employee) {
    setEmployees((current) => current.map((row) => (row.id === updated.id ? updated : row)));
    setNotice(`${updated.name} was updated.`);
    setError(null);
  }

  if (!ready) return <FullPageLoading />;

  return (
    <AppShell>
      <PageTitle title="Employees" />

      <div className="space-y-6">
        {error && <ErrorNote message={error} />}
        {notice && (
          <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            {notice}
          </p>
        )}

        <Card>
          <h2 className="text-lg font-semibold text-heading">Add employee</h2>
          <p className="mt-1 text-sm text-muted">
            The email and password are this employee&apos;s login. They are saved in the local JSON file.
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
            <div className="flex justify-end sm:col-span-2">
              <Button type="submit">Add employee</Button>
            </div>
          </form>
        </Card>

        <Card>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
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
            <p className="mt-6 text-sm text-muted">No employees match this search.</p>
          ) : (
            <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {listed.map((employee) => (
                <article key={employee.id} className="rounded-2xl border border-line bg-paper/40 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar name={employee.name} />
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-heading">{employee.name}</p>
                        <p className="truncate text-sm text-muted">{employee.position}</p>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">Active</span>
                  </div>
                  {employee.department && <p className="mt-3 text-sm text-muted">{employee.department}</p>}
                  <p className="mt-1 text-sm font-medium text-heading">{formatPeso(employee.per_day_fee)} per day</p>
                  <div className="mt-4 flex flex-wrap gap-2">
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
                </article>
              ))}
            </div>
          )}
        </Card>
      </div>

      {profile && (
        <ProfilePanel
          employee={profile}
          jobs={jobs}
          payroll={payroll?.rows.find((row) => row.employee_id === profile.id) ?? null}
          month={payroll?.month ?? ""}
          onClose={() => setProfileId(null)}
          onSaved={saveProfile}
          onError={setError}
        />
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
    </AppShell>
  );
}

function ProfilePanel({
  employee,
  jobs,
  payroll,
  month,
  onClose,
  onSaved,
  onError,
}: {
  employee: Employee;
  jobs: string[];
  payroll: PayrollRow | null;
  month: string;
  onClose: () => void;
  onSaved: (employee: Employee) => void;
  onError: (message: string) => void;
}) {
  const [tab, setTab] = useState<"profile" | "attendance" | "payroll">("profile");
  const [detail, setDetail] = useState<PayrollDetail | null>(null);
  const [editing, setEditing] = useState(false);
  const [position, setPosition] = useState(employee.position);
  const [customJob, setCustomJob] = useState("");
  const [fee, setFee] = useState(String(employee.per_day_fee));
  const [saving, setSaving] = useState(false);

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
    setTab("profile");
    setEditing(false);
    setPosition(jobs.includes(employee.position) ? employee.position : "other");
    setCustomJob(jobs.includes(employee.position) ? "" : employee.position);
    setFee(String(employee.per_day_fee));
  }, [employee, jobs]);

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

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-navy/40" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-title"
        className="flex h-full w-full max-w-md flex-col overflow-y-auto bg-white p-6 shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar name={employee.name} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="profile-title" className="truncate text-lg font-semibold text-heading">
                  {employee.name}
                </h2>
                <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">Active</span>
              </div>
              <p className="text-sm text-muted">{employee.position}</p>
            </div>
          </div>
          <button type="button" className="rounded-full p-1 text-muted hover:text-violet" aria-label="Close profile" onClick={onClose}>
            <X className="size-5" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-3 gap-2 rounded-2xl bg-paper p-1" role="tablist">
          <TabButton current={tab} value="profile" icon={<UserRound className="size-4" />} label="Profile" onClick={setTab} />
          <TabButton current={tab} value="attendance" icon={<CalendarDays className="size-4" />} label="Attendance" onClick={setTab} />
          <TabButton current={tab} value="payroll" icon={<Wallet className="size-4" />} label="Payroll" onClick={setTab} />
        </div>

        {tab === "profile" && (
          <div className="mt-6 space-y-6">
            <section>
              <h3 className="text-sm font-semibold text-heading">Personal information</h3>
              <dl className="mt-3 space-y-3 text-sm">
                <InfoRow label="Full name" value={employee.name} />
                <InfoRow label="Email" value={employee.email || "No login yet"} />
              </dl>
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
                <dl className="mt-3 space-y-3 text-sm">
                  <InfoRow label="Position" value={employee.position} />
                  <InfoRow label="Daily fee" value={`${formatPeso(employee.per_day_fee)} per day`} />
                </dl>
              )}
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
                <Button variant="outline" onClick={() => setEditing(true)}>
                  Edit profile
                </Button>
              )}
            </div>
          </div>
        )}

        {tab === "attendance" &&
          (!month || !payroll ? (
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
            </div>
          ))}

        {tab === "payroll" && (
          <MonthFacts
            month={month}
            empty="No payroll for this month yet."
            rows={
              payroll
                ? [
                    ["Regular pay", formatPeso(payroll.regular_pay)],
                    ["Overtime pay", formatPeso(payroll.ot_pay)],
                    ["Holiday pay", formatPeso(payroll.holiday_pay)],
                    ["Total salary", formatPeso(payroll.total_salary)],
                    ["Status", payroll.paid ? "Paid" : "Unpaid"],
                  ]
                : []
            }
          />
        )}
      </aside>
    </div>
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
    <div className="rounded-xl border border-line bg-white px-3 py-3">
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

function Avatar({ name }: { name: string }) {
  return (
    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-violet/15 text-sm font-semibold text-violet">
      {name.trim().charAt(0).toUpperCase() || "?"}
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
