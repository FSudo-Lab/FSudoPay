"use client";

import { Briefcase, CalendarDays, ChevronDown, Clock, Eye, EyeOff, LogIn, LogOut, Mail, MapPin, Pencil, Phone, Search, Shield, Trash2, UserCheck, UserPlus, UserRound, Wallet, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { YearMonthSelect } from "@/components/month-select";
import { Button, Card, ErrorNote, LoadError, LoadingState, PageBanner, PhoneRecord, PhoneRecords, SuccessCheck } from "@/components/ui";
import { api, ApiError, notifyNotificationsChanged, type Employee, type JobRole, type PayrollDetail, type PayrollSummary } from "@/lib/api";
import { errorMessage, loadErrorMessage } from "@/lib/errors";
import { OWN_SALARY_LOCKED, useAuth, useRequireRole } from "@/lib/auth";
import { formatClock, formatMonth, formatPeso, formatWorkWeek, WEEKDAY_LETTER, WEEKDAY_SHORT } from "@/lib/format";

const controlClass =
  "w-full rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-normal text-heading placeholder:text-muted/70 focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20";
const fieldClass = `mt-1.5 ${controlClass}`;

const INACTIVE_REASONS = ["Resigned", "Terminated", "End of Contract", "Retired", "Deceased", "Other"];
const PEEK_DELAY_MS = 400;

const STATUS_BADGE = {
  active: { wrap: "bg-emerald-50 text-emerald-700", dot: "bg-emerald-500", label: "Active" },
  inactive: { wrap: "bg-amber-50 text-amber-700", dot: "bg-amber-500", label: "Inactive" },
  on_leave: { wrap: "bg-violet/10 text-violet", dot: "bg-violet", label: "On leave" },
} as const;

function employmentStatus(employee: Employee, removed: boolean): keyof typeof STATUS_BADGE {
  if (removed) return "inactive";
  if (employee.status === "on_leave") return "on_leave";
  return "active";
}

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
  const { user, signOut } = useAuth();
  const router = useRouter();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [jobRoles, setJobRoles] = useState<JobRole[]>([]);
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
  const [listError, setListError] = useState<string | null>(null);
  const [listTick, setListTick] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingRemove, setPendingRemove] = useState<Employee | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [inactiveReason, setInactiveReason] = useState("");
  const [inactiveNotes, setInactiveNotes] = useState("");
  const [pendingAdd, setPendingAdd] = useState<{
    name: string;
    email: string;
    position: string;
    perDayFee: number;
    password: string;
    workDays: number[];
  } | null>(null);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<{ name: string; inviteSent: boolean } | null>(null);
  const [addFail, setAddFail] = useState<{ title: string; detail: string; session?: boolean } | null>(null);
  const [removed, setRemoved] = useState<string | null>(null);
  const [restored, setRestored] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] = useState<Employee | null>(null);
  const [listFilter, setListFilter] = useState<"active" | "inactive" | "on_leave">("active");
  const [showAdd, setShowAdd] = useState(false);
  const [showRoles, setShowRoles] = useState(false);
  const [roleTitle, setRoleTitle] = useState("");
  const [roleFee, setRoleFee] = useState("");
  const [editingRole, setEditingRole] = useState<JobRole | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editFee, setEditFee] = useState("");
  const [editDays, setEditDays] = useState<number[]>([0, 1, 2, 3, 4]);
  const [editNameQuery, setEditNameQuery] = useState("");
  const [pendingSaveRole, setPendingSaveRole] = useState<{
    role: JobRole;
    title: string;
    perDayFee: number;
    workDays: number[];
  } | null>(null);
  const [roleError, setRoleError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [roleBusy, setRoleBusy] = useState(false);
  const [roleDone, setRoleDone] = useState<{ title: string; action: "added" | "updated" | "removed" } | null>(null);
  const [pendingRemoveRole, setPendingRemoveRole] = useState<JobRole | null>(null);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [peek, setPeek] = useState<{ id: string; left: number; top: number } | null>(null);
  const showPeekTimer = useRef<number | null>(null);
  const hidePeekTimer = useRef<number | null>(null);
  const mouseRef = useRef({ x: 0, y: 0 });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!added) return;
    const timer = window.setTimeout(() => setAdded(null), 2800);
    return () => window.clearTimeout(timer);
  }, [added]);

  useEffect(() => {
    if (!addFail || addFail.session) return;
    const timer = window.setTimeout(() => setAddFail(null), 3500);
    return () => window.clearTimeout(timer);
  }, [addFail]);

  useEffect(() => {
    if (!removed) return;
    const timer = window.setTimeout(() => setRemoved(null), 2800);
    return () => window.clearTimeout(timer);
  }, [removed]);

  useEffect(() => {
    if (!restored) return;
    const timer = window.setTimeout(() => setRestored(null), 2800);
    return () => window.clearTimeout(timer);
  }, [restored]);

  useEffect(() => {
    if (!roleDone) return;
    const timer = window.setTimeout(() => setRoleDone(null), 2800);
    return () => window.clearTimeout(timer);
  }, [roleDone]);

  const overlayOpen = Boolean(
    profileId ||
      showAdd ||
      showRoles ||
      editingRole ||
      pendingSaveRole ||
      pendingRemoveRole ||
      roleDone ||
      addFail ||
      added ||
      pendingAdd ||
      removed ||
      pendingRemove,
  );

  useEffect(() => {
    if (!overlayOpen) return;
    clearPeekTimers();
    setPeek(null);
  }, [overlayOpen]);

  useEffect(() => {
    return () => clearPeekTimers();
  }, []);

  function clearPeekTimers() {
    if (showPeekTimer.current) {
      window.clearTimeout(showPeekTimer.current);
      showPeekTimer.current = null;
    }
    if (hidePeekTimer.current) {
      window.clearTimeout(hidePeekTimer.current);
      hidePeekTimer.current = null;
    }
  }

  function placePeek(id: string) {
    const width = 288;
    const height = 280;
    const pad = 12;
    const gap = 14;
    const { x, y } = mouseRef.current;
    let left = x - width / 2;
    let top = y - height - gap;
    left = Math.min(Math.max(pad, left), window.innerWidth - width - pad);
    if (top < pad) top = y + gap;
    top = Math.min(Math.max(pad, top), window.innerHeight - height - pad);
    setPeek({ id, left, top });
  }

  function trackMouse(event: MouseEvent<HTMLTableRowElement>) {
    mouseRef.current = { x: event.clientX, y: event.clientY };
  }

  function schedulePeek(employee: Employee, event: MouseEvent<HTMLTableRowElement>) {
    if (overlayOpen) return;
    trackMouse(event);
    if (hidePeekTimer.current) {
      window.clearTimeout(hidePeekTimer.current);
      hidePeekTimer.current = null;
    }
    if (peek?.id === employee.id) {
      placePeek(employee.id);
      return;
    }
    if (showPeekTimer.current) window.clearTimeout(showPeekTimer.current);
    showPeekTimer.current = window.setTimeout(() => {
      placePeek(employee.id);
      showPeekTimer.current = null;
    }, PEEK_DELAY_MS);
  }

  function scheduleHidePeek() {
    if (showPeekTimer.current) {
      window.clearTimeout(showPeekTimer.current);
      showPeekTimer.current = null;
    }
    if (hidePeekTimer.current) window.clearTimeout(hidePeekTimer.current);
    hidePeekTimer.current = window.setTimeout(() => {
      setPeek(null);
      hidePeekTimer.current = null;
    }, 180);
  }

  function keepPeek() {
    if (hidePeekTimer.current) {
      window.clearTimeout(hidePeekTimer.current);
      hidePeekTimer.current = null;
    }
  }

  useEffect(() => {
    if (!overlayOpen) return;
    const scrollY = window.scrollY;
    const html = document.documentElement;
    const body = document.body;
    const previous = {
      htmlOverflow: html.style.overflow,
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
      overflow: body.style.overflow,
    };
    html.style.overflow = "hidden";
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.left = "0";
    body.style.right = "0";
    body.style.width = "100%";
    body.style.overflow = "hidden";
    return () => {
      html.style.overflow = previous.htmlOverflow;
      body.style.position = previous.position;
      body.style.top = previous.top;
      body.style.left = previous.left;
      body.style.right = previous.right;
      body.style.width = previous.width;
      body.style.overflow = previous.overflow;
      window.scrollTo(0, scrollY);
    };
  }, [overlayOpen]);

  const jobs = useMemo(() => {
    const titles = jobRoles.map((role) => role.title);
    if (titles.length > 0) return titles;
    return [...new Set(employees.map((employee) => employee.position))].sort((a, b) => a.localeCompare(b));
  }, [jobRoles, employees]);
  useEffect(() => {
    if (!ready) return;
    let active = true;
    setLoading(true);
    Promise.all([api.employees(listFilter), api.jobRoles().catch(() => [] as JobRole[])])
      .then(([people, roles]) => {
        if (!active) return;
        setEmployees(people);
        setJobRoles(roles);
        setListError(null);
      })
      .catch((e: unknown) => {
        if (active) setListError(loadErrorMessage(e, "employees"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [ready, listFilter, listTick]);

  useEffect(() => {
    if (!ready) return;
    api
      .months()
      .then((months) => {
        setAvailableMonths(months);
        return months[0] ? api.payroll(months[0]) : null;
      })
      .then((summary) => {
        if (summary) setPayroll(summary);
      })
      .catch((e: unknown) => setError(loadErrorMessage(e, "payroll")));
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
  const peekEmployee = peek ? employees.find((employee) => employee.id === peek.id) ?? null : null;

  async function addEmployee(event: FormEvent) {
    event.preventDefault();
    const perDayFee = Number(fee);
    const jobTitle = position.trim();
    const problems: Record<string, string> = {};
    if (!name.trim()) problems.name = "Full name is required.";
    if (!email.trim()) problems.email = "Email is required.";
    else if (!isGmailAddress(email)) problems.email = "Email must end with @gmail.com.";
    if (!jobTitle) problems.position = jobs.length === 0 ? "Add a job in Manage roles first." : "Position is required.";
    if (!password) problems.password = "Password is required.";
    else if (password.length < 4) problems.password = "Password needs at least 4 characters.";
    if (!fee.trim()) problems.fee = "Per day fee is required.";
    else if (!Number.isFinite(perDayFee) || perDayFee <= 0) problems.fee = "Per day fee must be greater than 0.";
    if (addDays.length === 0) problems.workDays = "Choose at least one work day.";
    if (Object.keys(problems).length > 0) {
      setFieldErrors(problems);
      setFormError("Fill in every required field.");
      return;
    }
    setFieldErrors({});
    setFormError(null);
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
      setShowAdd(false);
      setFieldErrors({});
      setFormError(null);
      setError(null);
      setAdded({ name: created.name, inviteSent: Boolean(created.invite_sent) });
      void api.jobRoles().then(setJobRoles).catch(() => undefined);
      notifyNotificationsChanged();
      setPendingAdd(null);
    } catch (e) {
      const session = e instanceof ApiError && e.status === 401;
      const taken = e instanceof ApiError && (e.status === 409 || /already used/i.test(e.message));
      setAddFail({
        title: session ? "Your session expired" : taken ? "This email is already existing" : "Could not add employee",
        detail: session
          ? "Sign in again, then add the employee."
          : taken
            ? pendingAdd.email
            : errorMessage(e, "Could not add employee."),
        session,
      });
      setPendingAdd(null);
    } finally {
      setAdding(false);
    }
  }

  async function confirmRemove() {
    if (!pendingRemove) return;
    const employee = pendingRemove;
    if (!inactiveReason) {
      setRemoveError("Choose a reason.");
      return;
    }
    if (inactiveReason === "Other" && !inactiveNotes.trim()) {
      setRemoveError("Add notes for Other.");
      return;
    }
    setBusyId(employee.id);
    setRemoveError(null);
    try {
      await api.setEmployeeInactive(employee.id, inactiveReason, inactiveNotes.trim());
      setEmployees((current) => current.filter((row) => row.id !== employee.id));
      if (profileId === employee.id) setProfileId(null);
      setError(null);
      setRemoved(employee.name);
      notifyNotificationsChanged();
      setPendingRemove(null);
      setInactiveReason("");
      setInactiveNotes("");
    } catch (e) {
      const unpaid = e instanceof ApiError && e.status === 409;
      const session = e instanceof ApiError && e.status === 401;
      if (unpaid) {
        setRemoveError(errorMessage(e, "Pay this employee on the Payroll page first."));
      } else {
        setAddFail({
          title: session ? "Your session expired" : "Could not set employee inactive",
          detail: session ? "Sign in again, then try again." : errorMessage(e, "Could not set employee inactive."),
          session,
        });
        setPendingRemove(null);
      }
    } finally {
      setBusyId(null);
    }
  }

  async function confirmRestore() {
    if (!pendingRestore) return;
    const employee = pendingRestore;
    setBusyId(employee.id);
    try {
      await api.setEmployeeActive(employee.id);
      setEmployees((current) => current.filter((row) => row.id !== employee.id));
      if (profileId === employee.id) setProfileId(null);
      setError(null);
      setRestored(employee.name);
      notifyNotificationsChanged();
      setPendingRestore(null);
    } catch (e) {
      const session = e instanceof ApiError && e.status === 401;
      setAddFail({
        title: session ? "Your session expired" : "Could not set employee as active",
          detail: session ? "Sign in again, then try again." : errorMessage(e, "Could not set employee as active."),
        session,
      });
      setPendingRestore(null);
    } finally {
      setBusyId(null);
    }
  }

  function closeProfile() {
    setProfileId(null);
  }

  async function addRole(event: FormEvent) {
    event.preventDefault();
    const title = roleTitle.trim();
    const perDayFee = Number(roleFee);
    if (!title) {
      setRoleError("Enter a job title.");
      return;
    }
    if (!roleFee.trim() || !Number.isFinite(perDayFee) || perDayFee <= 0) {
      setRoleError("Enter a per day fee greater than 0.");
      return;
    }
    setRoleBusy(true);
    setRoleError(null);
    try {
      const created = await api.addJobRole(title, perDayFee, [0, 1, 2, 3, 4]);
      setJobRoles((current) => [...current, created].sort((a, b) => a.title.localeCompare(b.title)));
      setRoleTitle("");
      setRoleFee("");
      setRoleDone({ title: created.title, action: "added" });
    } catch (e) {
      setRoleError(errorMessage(e, "Could not add that job."));
    } finally {
      setRoleBusy(false);
    }
  }

  function sameDays(left: number[], right: number[]) {
    return [...left].sort((a, b) => a - b).join(",") === [...right].sort((a, b) => a - b).join(",");
  }

  function askSaveRole(role: JobRole) {
    const title = editTitle.trim();
    const perDayFee = Number(editFee);
    if (!title) {
      setEditError("Enter a job title.");
      return;
    }
    if (!editFee.trim() || !Number.isFinite(perDayFee) || perDayFee <= 0) {
      setEditError("Enter a per day fee greater than 0.");
      return;
    }
    if (editDays.length === 0) {
      setEditError("Choose at least one work day.");
      return;
    }
    if (title === role.title && perDayFee === role.per_day_fee && sameDays(editDays, role.work_days ?? [0, 1, 2, 3, 4])) {
      setEditError("Nothing to save.");
      return;
    }
    setEditError(null);
    setPendingSaveRole({ role, title, perDayFee, workDays: [...editDays].sort((a, b) => a - b) });
  }

  async function confirmSaveRole() {
    if (!pendingSaveRole) return;
    const { role, title, perDayFee, workDays } = pendingSaveRole;
    setRoleBusy(true);
    setEditError(null);
    try {
      const updated = await api.updateJobRole(role.id, {
        title,
        per_day_fee: perDayFee,
        work_days: workDays,
      });
      setJobRoles((current) => current.map((row) => (row.id === updated.id ? updated : row)));
      if (title !== role.title) {
        setEmployees((current) =>
          current.map((person) => (person.position === role.title ? { ...person, position: title } : person)),
        );
      }
      setPendingSaveRole(null);
      setEditingRole(null);
      setRoleDone({ title: updated.title, action: "updated" });
    } catch (e) {
      setPendingSaveRole(null);
      setEditError(errorMessage(e, "Could not update that job."));
    } finally {
      setRoleBusy(false);
    }
  }

  async function removeRole(role: JobRole) {
    if (role.employee_count > 0) {
      setEditError("Reassign employees before removing this job.");
      return;
    }
    setRoleBusy(true);
    setEditError(null);
    try {
      await api.removeJobRole(role.id);
      setJobRoles((current) => current.filter((row) => row.id !== role.id));
      setEditingRole(null);
      setPendingRemoveRole(null);
      setRoleDone({ title: role.title, action: "removed" });
    } catch (e) {
      setEditError(errorMessage(e, "Could not remove that job."));
    } finally {
      setRoleBusy(false);
    }
  }

  function saveProfile(updated: Employee) {
    setEmployees((current) => current.map((row) => (row.id === updated.id ? updated : row)));
    setError(null);
    void api.jobRoles().then(setJobRoles).catch(() => undefined);
  }

  async function refreshPayroll() {
    if (!payroll?.month) return;
    setPayroll(await api.payroll(payroll.month));
  }

  return (
    <>
      <PageBanner art="people" title="Employees" subtitle="Add people, update their details, and review attendance." />

      <div className="space-y-6">
        {error && !profile && <ErrorNote message={error} />}
        {loading ? <LoadingState layout="table" label="Loading employees" /> : <>

        <Card className="overflow-hidden p-0">
          <div className="px-6 pt-6">
            <h2 className="text-center text-lg font-semibold text-heading">
              {listFilter === "inactive" ? "Inactive employees" : listFilter === "on_leave" ? "On leave" : "Employee list"}
            </h2>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex w-full flex-nowrap items-center justify-center gap-2 sm:order-2 sm:w-auto sm:justify-end">
              {listFilter === "active" && (
                <Button type="button" className="min-w-0 flex-1 gap-1! px-2! py-2! text-xs! whitespace-nowrap sm:flex-none sm:gap-2! sm:px-5! sm:py-2.5! sm:text-sm!" onClick={() => setShowAdd(true)}>
                  <UserPlus className="size-3.5 shrink-0 sm:size-4" />
                  Add employee
                </Button>
              )}
              <Button type="button" className={listFilter === "active" ? "min-w-0 flex-1 gap-1! px-2! py-2! text-xs! whitespace-nowrap sm:flex-none sm:gap-2! sm:px-5! sm:py-2.5! sm:text-sm!" : ""} onClick={() => { setShowRoles(true); setRoleError(null); }}>
                <Briefcase className={listFilter === "active" ? "size-3.5 shrink-0 sm:size-4" : "size-4"} />
                Manage roles
              </Button>
            </div>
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
              <span className="relative block">
                <select
                  aria-label="Employee status"
                  value={listFilter}
                  onChange={(event) => {
                    setProfileId(null);
                    setListFilter(event.target.value as "active" | "inactive" | "on_leave");
                  }}
                  className="w-full cursor-pointer appearance-none rounded-xl border border-line bg-white py-2.5 pr-10 pl-4 text-sm font-normal text-heading focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20 sm:w-48"
                >
                  <option value="active">Active</option>
                  <option value="on_leave">On leave</option>
                  <option value="inactive">Inactive employees</option>
                </select>
                <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-violet" aria-hidden />
              </span>
            </div>
            </div>
          </div>

          {listError ? (
            <LoadError message={listError} onRetry={() => setListTick((n) => n + 1)} />
          ) : listed.length === 0 ? (
            <p className="px-6 py-6 text-sm text-muted">
              {listFilter === "inactive"
                ? "No inactive employees."
                : listFilter === "on_leave"
                  ? "No employees on leave."
                  : "No employees match this search."}
            </p>
          ) : (
            <>
            <PhoneRecords>
              {listed.map((employee) => (
                <PhoneRecord
                  key={employee.id}
                  title={
                    <>
                      {employee.name}
                      {employee.id === user?.employee_id && (
                        <span className="ml-2 inline-flex align-middle rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">You</span>
                      )}
                    </>
                  }
                  detail={employee.position}
                  badge={<span className="text-sm font-semibold tabular-nums text-heading">{formatPeso(employee.per_day_fee)}</span>}
                  onClick={() => {
                    clearPeekTimers();
                    setPeek(null);
                    setProfileId(employee.id);
                  }}
                />
              ))}
            </PhoneRecords>
            <div className="mt-5 hidden overflow-x-auto md:block">
              <table className="w-full min-w-[36rem] text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-xs uppercase tracking-[0.12em] text-muted">
                    <th className="px-6 py-4 font-semibold">Employee</th>
                    <th className="px-4 py-4 font-semibold">Position</th>
                    <th className="px-6 py-4 text-right font-semibold">Per day</th>
                  </tr>
                </thead>
                <tbody>
                  {listed.map((employee) => (
                    <tr
                      key={employee.id}
                      className="cursor-pointer border-b border-line/70 last:border-0 hover:bg-violet/5"
                      tabIndex={0}
                      onClick={() => {
                        clearPeekTimers();
                        setPeek(null);
                        setProfileId(employee.id);
                      }}
                      onMouseEnter={(event) => schedulePeek(employee, event)}
                      onMouseMove={trackMouse}
                      onMouseLeave={scheduleHidePeek}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          clearPeekTimers();
                          setPeek(null);
                          setProfileId(employee.id);
                        }
                      }}
                    >
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <Avatar name={employee.name} createdAt={employee.created_at} photo={employee.photo} />
                          <p className="font-semibold text-heading">
                            {employee.name}
                            {employee.id === user?.employee_id && (
                              <span className="ml-2 inline-flex align-middle rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">You</span>
                            )}
                          </p>
                        </div>
                      </td>
                      <td className="px-4 py-4 text-heading">{employee.position}</td>
                      <td className="px-6 py-4 text-right font-semibold text-heading tabular-nums">
                        {formatPeso(employee.per_day_fee)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
        </div>
            </>
          )}
        </Card>
        </>}
      </div>

      {peekEmployee && peek && (
        <div
          className="pointer-events-none fixed z-40"
          style={{ left: peek.left, top: peek.top }}
        >
          <div
            className="pointer-events-auto w-72 overflow-hidden rounded-2xl border border-line bg-white shadow-xl"
            onMouseEnter={keepPeek}
            onMouseLeave={scheduleHidePeek}
            onClick={(event) => {
              event.stopPropagation();
              clearPeekTimers();
              setPeek(null);
              setProfileId(peekEmployee.id);
            }}
          >
            <EmployeePeek employee={peekEmployee} />
          </div>
        </div>
      )}

      {profile && (
        <div
          data-profile-scroll
          className="fixed inset-0 z-50 overflow-y-auto bg-navy/70 px-4 py-8 backdrop-blur-sm"
          onClick={closeProfile}
        >
          <div className="mx-auto flex min-h-full w-full max-w-3xl items-center">
          <div className="w-full" onClick={(event) => event.stopPropagation()}>
            <ProfilePanel
              employee={profile}
              jobs={jobs}
              jobRoles={jobRoles}
              soleHumanResources={
                isHumanResourcesJob(profile.position) &&
                employees.filter((person) => isHumanResourcesJob(person.position) && !person.deleted_at).length <= 1
              }
              month={payroll?.month ?? ""}
              months={availableMonths}
              error={error}
              removed={Boolean(profile.deleted_at)}
              ownAccount={Boolean(user?.employee_id) && user?.employee_id === profile.id}
              onClose={closeProfile}
              onSaved={saveProfile}
              onWorkWeekSaved={refreshPayroll}
              onError={setError}
              onRemove={() => {
                setRemoveError(null);
                setInactiveReason("");
                setInactiveNotes("");
                setPendingRemove(profile);
              }}
              onRestore={() => setPendingRestore(profile)}
            />
          </div>
          </div>
        </div>
      )}

      {showAdd && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-navy/70 px-4 py-8 backdrop-blur-sm" onClick={() => { setShowAdd(false); setFormError(null); setFieldErrors({}); }}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-employee-title"
            className="w-full max-w-2xl rounded-3xl border border-line bg-white p-6 shadow-xl sm:p-8"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="relative">
              <button
                type="button"
                className="absolute top-0 right-0 grid size-8 place-items-center rounded-full text-muted hover:bg-violet/5 hover:text-violet"
                aria-label="Close"
                onClick={() => { setShowAdd(false); setFormError(null); setFieldErrors({}); }}
              >
                <X className="size-4" />
              </button>
              <h3 id="add-employee-title" className="pr-10 text-center text-lg font-semibold text-heading">Add employee</h3>
              <p className="mt-1 text-center text-sm text-muted">The email and password are this employee&apos;s login.</p>
            </div>
            <form noValidate onSubmit={addEmployee} className="mt-5">
              {formError && <div className="mb-3"><ErrorNote message={formError} /></div>}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Full name" error={fieldErrors.name}>
                  <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Enter full name" required className={fieldClass} />
                </Field>
                <Field label="Email" error={fieldErrors.email}>
                  <input
                    type="email"
                    autoComplete="off"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@gmail.com"
                    required
                    className={fieldClass}
                  />
                </Field>
                <Field label="Position" error={fieldErrors.position}>
                  <ChoiceSelect
                    value={position}
                    onChange={(value) => {
                      setPosition(value);
                      const role = jobRoles.find((item) => item.title === value);
                      if (role) {
                        setFee(String(role.per_day_fee));
                        setAddDays(role.work_days?.length ? [...role.work_days] : [0, 1, 2, 3, 4]);
                      }
                    }}
                    placeholder={jobs.length === 0 ? "Add a job first" : "Select a position"}
                    options={jobs}
                  />
                </Field>
                <Field label="Password" error={fieldErrors.password}>
                  <span className="relative mt-1.5 block">
                    <input
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter password"
                      required
                      minLength={4}
                      className={`${controlClass} pr-11`}
                    />
                    <button
                      type="button"
                      className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted hover:text-violet"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      onClick={() => setShowPassword((open) => !open)}
                    >
                      {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </span>
                </Field>
                <Field label="Per day fee (PHP)" error={fieldErrors.fee}>
                  <input
                    inputMode="decimal"
                    value={fee}
                    onChange={(e) => setFee(feeDigits(e.target.value))}
                    placeholder="0.00"
                    required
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
                  {fieldErrors.workDays && <p className="mt-1 text-xs font-normal text-red-600">{fieldErrors.workDays}</p>}
                </div>
                <div className="flex justify-end gap-2 sm:col-span-2">
                  <Button type="button" variant="outline" onClick={() => { setShowAdd(false); setFormError(null); setFieldErrors({}); }}>
                    Cancel
                  </Button>
                  <Button type="submit">Add employee</Button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {showRoles && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-navy/70 px-4 py-8 backdrop-blur-sm" onClick={() => setShowRoles(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="manage-roles-title"
            className="w-full max-w-lg rounded-3xl border border-line bg-white p-6 shadow-xl sm:p-8"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="relative">
              <button
                type="button"
                className="absolute top-0 right-0 grid size-8 place-items-center rounded-full text-muted hover:bg-violet/5 hover:text-violet"
                aria-label="Close"
                onClick={() => setShowRoles(false)}
              >
                <X className="size-4" />
              </button>
              <h3 id="manage-roles-title" className="pr-10 text-center text-lg font-semibold text-heading">Manage roles</h3>
              <p className="mt-1 text-center text-sm text-muted">Add job titles, or remove ones that no employee is using.</p>
            </div>
            <form className="mt-5 space-y-3" onSubmit={addRole}>
              <div className="grid gap-3 sm:grid-cols-[1fr_8rem_auto] sm:items-end">
                <label className="block text-sm font-medium text-heading">
                  Job title
                  <input
                    value={roleTitle}
                    onChange={(event) => setRoleTitle(event.target.value)}
                    placeholder="New job title"
                    className={`${controlClass} mt-1.5`}
                  />
                </label>
                <label className="block text-sm font-medium text-heading">
                  Per day fee
                  <input
                    inputMode="decimal"
                    value={roleFee}
                    onChange={(event) => setRoleFee(feeDigits(event.target.value))}
                    placeholder="0.00"
                    className={`${controlClass} mt-1.5`}
                  />
                </label>
                <Button type="submit" disabled={roleBusy} className="shrink-0">
                  {roleBusy ? "Saving…" : "Add job"}
                </Button>
              </div>
              {roleError && <p className="text-sm text-red-600">{roleError}</p>}
            </form>
            <div className="mt-6">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">Available jobs</p>
              <ul className="mt-2 divide-y divide-line rounded-2xl border border-line">
                {jobRoles.length === 0 ? (
                  <li className="px-4 py-4 text-center text-sm text-muted">No jobs yet. Add one above.</li>
                ) : (
                  jobRoles.map((role) => {
                    const used = role.employee_count > 0;
                    return (
                      <li key={role.id} className="flex items-center justify-between gap-3 px-4 py-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-heading">{role.title}</p>
                          <p className="text-xs text-muted">
                            {formatPeso(role.per_day_fee)} per day · {formatWorkWeek(role.work_days ?? [0, 1, 2, 3, 4])}
                            {used
                              ? ` · ${role.employee_count} employee${role.employee_count === 1 ? "" : "s"}`
                              : " · Not assigned yet"}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingRole(role);
                            setEditTitle(role.title);
                            setEditFee(String(role.per_day_fee));
                            setEditDays(role.work_days?.length ? [...role.work_days] : [0, 1, 2, 3, 4]);
                            setEditNameQuery("");
                            setEditError(null);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-heading transition hover:border-violet/40 hover:text-violet"
                        >
                          <Pencil className="size-3.5" />
                          Edit
                        </button>
                      </li>
                    );
                  })
                )}
              </ul>
            </div>
          </div>
        </div>
      )}

      {editingRole && (
        <div className="fixed inset-0 z-[60] grid place-items-center overflow-y-auto bg-navy/70 px-4 py-8 backdrop-blur-sm" onClick={() => !roleBusy && setEditingRole(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-role-title"
            className="w-full max-w-lg rounded-3xl border border-line bg-white p-6 shadow-xl sm:p-8"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="relative">
              <button
                type="button"
                className="absolute top-0 right-0 grid size-8 place-items-center rounded-full text-muted hover:bg-violet/5 hover:text-violet"
                aria-label="Close"
                disabled={roleBusy}
                onClick={() => setEditingRole(null)}
              >
                <X className="size-4" />
              </button>
              <h3 id="edit-role-title" className="pr-10 text-center text-lg font-semibold text-heading">Edit job</h3>
              <p className="mt-1 text-center text-sm text-muted">
                {isHumanResourcesJob(editingRole.title)
                  ? "Only the per day fee can change. The Human Resources title stays so the company keeps an admin."
                  : "Job title, daily fee, and default work days."}
              </p>
            </div>
            <label className="mt-5 block text-sm font-medium text-heading">
              Job title
              <input
                value={editTitle}
                onChange={(event) => setEditTitle(event.target.value)}
                readOnly={isHumanResourcesJob(editingRole.title)}
                className={`${controlClass} mt-1.5 ${isHumanResourcesJob(editingRole.title) ? "bg-paper text-muted" : ""}`}
              />
            </label>
            <label className="mt-4 block text-sm font-medium text-heading">
              Per day fee
              <input
                inputMode="decimal"
                value={editFee}
                onChange={(event) => setEditFee(feeDigits(event.target.value))}
                className={`${controlClass} mt-1.5`}
              />
            </label>
            <div className="mt-4">
              <p className="text-sm font-medium text-heading">Default work days</p>
              <p className="mt-1 text-sm text-muted">{formatWorkWeek(editDays)}</p>
              <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Default work days for this job">
                {WEEKDAY_LETTER.map((letter, day) => {
                  const on = editDays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={on}
                      aria-label={WEEKDAY_SHORT[day]}
                      disabled={isHumanResourcesJob(editingRole.title)}
                      onClick={() =>
                        setEditDays((current) =>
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
              <p className="mt-2 text-xs text-muted">New employees in this job start with these days. You can still change them when adding someone.</p>
            </div>
            {editError && <p className="mt-3 text-sm text-red-600">{editError}</p>}
            <div className="mt-5">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">Employees in this job</p>
              {employees.filter((person) => person.position === editingRole.title).length === 0 ? (
                <p className="mt-2 text-sm text-muted">No one is assigned to this job yet.</p>
              ) : (
                <>
                  <span className="relative mt-2 block">
                    <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
                    <input
                      value={editNameQuery}
                      onChange={(event) => setEditNameQuery(event.target.value)}
                      placeholder="Search names..."
                      className="w-full rounded-xl border border-line bg-white py-2.5 pr-4 pl-9 text-sm text-heading placeholder:text-muted/70 focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
                    />
                  </span>
                  <ul className="mt-2 max-h-56 overflow-y-auto divide-y divide-line rounded-2xl border border-line">
                    {employees
                      .filter((person) => person.position === editingRole.title)
                      .filter((person) => person.name.toLowerCase().includes(editNameQuery.trim().toLowerCase()))
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .map((person) => (
                        <li key={person.id} className="flex items-center gap-3 px-3 py-2">
                          <Avatar name={person.name} createdAt={person.created_at} photo={person.photo} />
                          <p className="text-sm font-medium text-heading">{person.name}</p>
                        </li>
                      ))}
                    {employees
                      .filter((person) => person.position === editingRole.title)
                      .filter((person) => person.name.toLowerCase().includes(editNameQuery.trim().toLowerCase())).length === 0 && (
                      <li className="px-3 py-4 text-center text-sm text-muted">No names match this search.</li>
                    )}
                  </ul>
                </>
              )}
            </div>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={roleBusy || editingRole.employee_count > 0 || isHumanResourcesJob(editingRole.title)}
                onClick={() => setPendingRemoveRole(editingRole)}
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-4 py-2 text-sm font-semibold text-muted transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-line disabled:hover:bg-white disabled:hover:text-muted"
              >
                <Trash2 className="size-4" />
                Remove job
              </button>
              <Button type="button" disabled={roleBusy} onClick={() => askSaveRole(editingRole)}>
                Save
              </Button>
            </div>
          </div>
        </div>
      )}

      {pendingSaveRole && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-navy/70 px-6 backdrop-blur-sm" onClick={() => !roleBusy && setPendingSaveRole(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="save-job-title"
            className="w-full max-w-md rounded-3xl border border-line bg-white p-6 text-center shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <p id="save-job-title" className="text-lg font-semibold text-heading">Save these job changes?</p>
            <p className="mt-2 text-sm text-muted">
              {pendingSaveRole.role.employee_count === 0
                ? "No employees have this job yet."
                : `${pendingSaveRole.role.employee_count} employee${pendingSaveRole.role.employee_count === 1 ? "" : "s"} currently ${pendingSaveRole.role.employee_count === 1 ? "has" : "have"} this job.`}
            </p>
            <dl className="mt-5 overflow-hidden rounded-2xl border border-line bg-paper text-left text-sm">
              {[
                [
                  "Job title",
                  pendingSaveRole.title === pendingSaveRole.role.title
                    ? pendingSaveRole.title
                    : `${pendingSaveRole.role.title} → ${pendingSaveRole.title}`,
                ],
                [
                  "Per day fee",
                  pendingSaveRole.perDayFee === pendingSaveRole.role.per_day_fee
                    ? formatPeso(pendingSaveRole.perDayFee)
                    : `${formatPeso(pendingSaveRole.role.per_day_fee)} → ${formatPeso(pendingSaveRole.perDayFee)}`,
                ],
                [
                  "Work days",
                  sameDays(pendingSaveRole.workDays, pendingSaveRole.role.work_days ?? [0, 1, 2, 3, 4])
                    ? formatWorkWeek(pendingSaveRole.workDays)
                    : `${formatWorkWeek(pendingSaveRole.role.work_days ?? [0, 1, 2, 3, 4])} → ${formatWorkWeek(pendingSaveRole.workDays)}`,
                ],
              ].map(([label, value]) => (
                <div key={label} className="grid grid-cols-[6.75rem_1fr] items-start gap-x-3 px-4 py-2.5">
                  <dt className="text-muted">{label}</dt>
                  <dd className="min-w-0 text-left font-medium text-heading">{value}</dd>
                </div>
              ))}
            </dl>
            {pendingSaveRole.title !== pendingSaveRole.role.title && pendingSaveRole.role.employee_count > 0 && (
              <p className="mt-3 text-sm text-muted">
                Their position name will update to {pendingSaveRole.title}.
              </p>
            )}
            <p className="mt-3 text-xs text-muted">
              Work days apply to new employees. Current work weeks stay as they are.
            </p>
            <div className="mt-6 flex justify-center gap-2">
              <Button type="button" variant="outline" disabled={roleBusy} onClick={() => setPendingSaveRole(null)}>
                Cancel
              </Button>
              <Button type="button" disabled={roleBusy} onClick={() => void confirmSaveRole()}>
                {roleBusy ? "Saving…" : "Confirm"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {pendingRemoveRole && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-navy/70 px-6 backdrop-blur-sm" onClick={() => !roleBusy && setPendingRemoveRole(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="remove-job-title"
            className="w-full max-w-md rounded-3xl border border-line bg-white p-6 text-center shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <p id="remove-job-title" className="text-lg font-semibold text-heading">Remove this job?</p>
            <p className="mt-2 text-sm text-muted">
              Are you sure you want to remove {pendingRemoveRole.title}? This cannot be undone.
            </p>
            <div className="mt-6 flex justify-center gap-2">
              <Button type="button" variant="outline" disabled={roleBusy} onClick={() => setPendingRemoveRole(null)}>
                Cancel
              </Button>
              <Button type="button" variant="danger" disabled={roleBusy} onClick={() => void removeRole(pendingRemoveRole)}>
                {roleBusy ? "Removing…" : "Remove job"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {roleDone && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-navy/70 px-6 backdrop-blur-sm" onClick={() => setRoleDone(null)}>
          <div
            role="status"
            aria-modal="true"
            aria-live="polite"
            className="w-full max-w-sm rounded-3xl border border-line bg-white px-8 py-10 text-center shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <SuccessCheck />
            <p className="mt-5 text-lg font-semibold text-heading">
              {roleDone.action === "added"
                ? "Job added"
                : roleDone.action === "updated"
                  ? "Job updated"
                  : "Job removed"}
            </p>
            <p className="mt-2 text-sm text-muted">
              {roleDone.action === "added"
                ? `${roleDone.title} is now in Available jobs.`
                : roleDone.action === "updated"
                  ? `${roleDone.title} was saved.`
                  : `${roleDone.title} was removed from Available jobs.`}
            </p>
          </div>
        </div>
      )}

      {addFail && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/70 px-6 backdrop-blur-sm" onClick={() => setAddFail(null)}>
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="add-fail-title"
            className="w-full max-w-sm rounded-3xl border border-line bg-white px-8 py-10 text-center shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <AddedFail />
            <p id="add-fail-title" className="mt-5 text-lg font-semibold text-heading">
              {addFail.title}
            </p>
            <p className={`mt-2 text-sm ${addFail.session ? "text-muted" : "break-all font-medium text-heading"}`}>
              {addFail.detail}
            </p>
            {addFail.session ? (
              <Button
                className="mt-6"
                onClick={() => {
                  setAddFail(null);
                  signOut();
                }}
              >
                Sign in
              </Button>
            ) : null}
          </div>
        </div>
      )}

      {added && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/70 px-6 backdrop-blur-sm" onClick={() => setAdded(null)}>
          <div
            role="status"
            aria-modal="true"
            aria-live="polite"
            className="w-full max-w-sm rounded-3xl border border-line bg-white px-8 py-10 text-center shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <AddedCheck />
            <p className="mt-5 text-lg font-semibold text-heading">Successfully added the employee</p>
            <p className="mt-2 text-sm text-muted">
              {added.inviteSent
                ? `We emailed ${added.name} their login details. Ask them to change the password after they sign in.`
                : `${added.name} was added, but the welcome email could not be sent.`}
            </p>
          </div>
        </div>
      )}

      {pendingAdd && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-navy/70 px-6 backdrop-blur-sm"
          onClick={() => !adding && setPendingAdd(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-title"
            className="w-full max-w-md rounded-3xl border border-line bg-white p-7 text-center shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <p id="add-title" className="text-lg font-semibold text-heading">
              Add this employee?
            </p>
            <p className="mt-2 text-sm text-muted">
              We will email these details to them, including the password. Ask them to change it as soon as they log in.
            </p>
            <dl className="mt-5 overflow-hidden rounded-2xl border border-line bg-paper text-left text-sm">
              {[
                ["Full name", pendingAdd.name],
                ["Email", pendingAdd.email],
                ["Position", pendingAdd.position],
                ["Per day", formatPeso(pendingAdd.perDayFee)],
                ["Work days", formatWorkWeek(pendingAdd.workDays)],
              ].map(([label, value]) => (
                <div key={label} className="flex items-start justify-between gap-4 px-4 py-2.5">
                  <dt className="shrink-0 text-muted">{label}</dt>
                  <dd className="text-right font-medium text-heading">{value}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-6 flex justify-center gap-2">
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

      {restored && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/70 px-6 backdrop-blur-sm" onClick={() => setRestored(null)}>
          <div
            role="status"
            aria-modal="true"
            aria-live="polite"
            className="w-full max-w-sm rounded-3xl border border-line bg-white px-8 py-10 text-center shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <AddedCheck />
            <p className="mt-5 text-lg font-semibold text-heading">Set as active</p>
            <p className="mt-2 text-sm text-muted">
              {restored} can sign in again.
            </p>
          </div>
        </div>
      )}

      {pendingRestore && (
        <div
          className="fixed inset-0 z-[80] grid place-items-center bg-navy/70 px-6 backdrop-blur-sm"
          onClick={() => busyId === null && setPendingRestore(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="restore-title"
            className="w-full max-w-md rounded-3xl border border-line bg-white p-7 text-left shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="restore-title" className="text-center text-lg font-semibold text-heading">
              Set as active
            </h2>
            <p className="mt-2 text-center text-sm text-muted">
              Set {pendingRestore.name} as active? They can sign in again.
            </p>
            <div className="mt-6 flex justify-center gap-2">
              <Button variant="outline" disabled={busyId !== null} onClick={() => setPendingRestore(null)}>
                Cancel
              </Button>
              <Button disabled={busyId !== null} onClick={confirmRestore}>
                {busyId ? "Saving…" : "Set as active"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {removed && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/70 px-6 backdrop-blur-sm" onClick={() => setRemoved(null)}>
          <div
            role="status"
            aria-modal="true"
            aria-live="polite"
            className="w-full max-w-sm rounded-3xl border border-line bg-white px-8 py-10 text-center shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <AddedCheck />
            <p className="mt-5 text-lg font-semibold text-heading">Set as inactive</p>
            <p className="mt-2 text-sm text-muted">
              {removed} can no longer sign in. Their records were kept.
            </p>
          </div>
        </div>
      )}

      {pendingRemove && (
        <div
          className="fixed inset-0 z-[80] grid place-items-center bg-navy/70 px-6 backdrop-blur-sm"
          onClick={() => busyId === null && setPendingRemove(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="remove-title"
            className="w-full max-w-md rounded-3xl border border-line bg-white p-7 text-left shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <p id="remove-title" className="text-center text-lg font-semibold text-heading">
              Set {pendingRemove.name} as inactive?
            </p>
            <p className="mt-2 text-center text-sm text-muted">
              Their salary must be marked paid on the Payroll page first. They will not be able to sign in.
              Attendance and payroll records stay.
            </p>
            <label className="mt-5 block text-sm font-medium text-heading">
              Reason
              <span className="mt-1.5 block">
                <ChoiceSelect
                  value={inactiveReason}
                  onChange={setInactiveReason}
                  placeholder="Select a reason"
                  options={INACTIVE_REASONS}
                  flush
                />
              </span>
            </label>
            {inactiveReason === "Other" && (
              <label className="mt-3 block text-sm font-medium text-heading">
                Notes
                <textarea
                  value={inactiveNotes}
                  onChange={(event) => setInactiveNotes(event.target.value)}
                  rows={3}
                  className={fieldClass}
                  placeholder="Why is this employee inactive?"
                />
              </label>
            )}
            {removeError && <p className="mt-3 text-center text-sm font-medium text-red-600">{removeError}</p>}
            <div className="mt-6 flex justify-center gap-2">
              <Button variant="outline" disabled={busyId !== null} onClick={() => setPendingRemove(null)}>
                Cancel
              </Button>
              {removeError && /payroll/i.test(removeError) ? (
                <Button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => {
                    setPendingRemove(null);
                    setProfileId(null);
                    router.push("/admin");
                  }}
                >
                  Go to Payroll
                </Button>
              ) : (
                <button
                  type="button"
                  className="inline-flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-600 transition hover:bg-red-100 disabled:opacity-50"
                  disabled={busyId !== null}
                  onClick={() => void confirmRemove()}
                >
                  {busyId ? "Saving…" : "Set as inactive"}
                </button>
              )}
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
  jobRoles,
  month,
  months,
  error,
  removed = false,
  soleHumanResources = false,
  ownAccount = false,
  onClose,
  onSaved,
  onWorkWeekSaved,
  onError,
  onRemove,
  onRestore,
}: {
  employee: Employee;
  jobs: string[];
  jobRoles: JobRole[];
  month: string;
  months: string[];
  error: string | null;
  removed?: boolean;
  soleHumanResources?: boolean;
  ownAccount?: boolean;
  onClose: () => void;
  onSaved: (employee: Employee) => void;
  onWorkWeekSaved: () => Promise<void>;
  onError: (message: string) => void;
  onRemove: () => void;
  onRestore: () => void;
}) {
  const [tab, setTab] = useState<"profile" | "attendance" | "payroll">("profile");
  const [attendanceByMonth, setAttendanceByMonth] = useState<Record<string, PayrollDetail>>({});
  const [attendanceMonth, setAttendanceMonth] = useState(month);
  const [payrollMonth, setPayrollMonth] = useState(month);
  const [payrollView, setPayrollView] = useState<PayrollDetail | null>(null);
  const [editing, setEditing] = useState(false);
  const [position, setPosition] = useState(employee.position);
  const [customJob, setCustomJob] = useState("");
  const [fee, setFee] = useState(String(employee.per_day_fee));
  const [workDays, setWorkDays] = useState<number[]>(employee.work_days);
  const [saving, setSaving] = useState(false);
  const [savingDays, setSavingDays] = useState(false);
  const [saved, setSaved] = useState<null | "job" | "week">(null);

  useEffect(() => {
    if (!attendanceMonth) return;
    let ignore = false;
    api
      .payrollDetail(employee.id, attendanceMonth)
      .then((row) => {
        if (!ignore) setAttendanceByMonth((current) => ({ ...current, [attendanceMonth]: row }));
      })
      .catch(() => {
        if (!ignore) {
          setAttendanceByMonth((current) => {
            const next = { ...current };
            delete next[attendanceMonth];
            return next;
          });
        }
      });
    return () => {
      ignore = true;
    };
  }, [employee.id, attendanceMonth]);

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
    if (!saved) return;
    const scroller = document.querySelector("[data-profile-scroll]");
    const previousBody = document.body.style.overflow;
    const previousScroller = scroller instanceof HTMLElement ? scroller.style.overflow : "";
    document.body.style.overflow = "hidden";
    if (scroller instanceof HTMLElement) scroller.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousBody;
      if (scroller instanceof HTMLElement) scroller.style.overflow = previousScroller;
    };
  }, [saved]);

  useEffect(() => {
    setTab("profile");
    setEditing(false);
    setPosition(jobs.includes(employee.position) ? employee.position : "other");
    setCustomJob(jobs.includes(employee.position) ? "" : employee.position);
    setFee(String(employee.per_day_fee));
    setWorkDays([...employee.work_days]);
    setAttendanceByMonth({});
    setAttendanceMonth(month);
    setPayrollMonth(month);
    setSaved(null);
    // Reset only when a different employee is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employee.id]);

  async function save() {
    const jobTitle = soleHumanResources ? employee.position : position === "other" ? customJob.trim() : position;
    const perDayFee = Number(fee);
    if (!jobTitle) {
      onError("Position is required.");
      return;
    }
    if (!Number.isFinite(perDayFee) || perDayFee <= 0) {
      onError("Per day fee must be greater than 0.");
      return;
    }
    setSaving(true);
    try {
      const updated = await api.updateEmployee(employee.id, {
        position: jobTitle,
        per_day_fee: perDayFee,
      });
      onSaved(updated);
      notifyNotificationsChanged();
      setEditing(false);
      setSaved("job");
    } catch (e) {
      onError(errorMessage(e, "Could not update employee."));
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
      setSaved("week");
      if (attendanceMonth) {
        const row = await api.payrollDetail(employee.id, attendanceMonth);
        setAttendanceByMonth((current) => ({ ...current, [attendanceMonth]: row }));
      }
    } catch (e) {
      onError(errorMessage(e, "Could not update the work week."));
    } finally {
      setSavingDays(false);
    }
  }

  const savedWorkDays = [...employee.work_days].sort((a, b) => a - b).join(",");
  const workWeekChanged = [...workDays].sort((a, b) => a - b).join(",") !== savedWorkDays;
  const nextJobTitle = (soleHumanResources ? employee.position : position === "other" ? customJob : position).trim();
  const nextFee = Number(fee);
  const jobDirty =
    nextJobTitle !== employee.position.trim() ||
    !Number.isFinite(nextFee) ||
    nextFee !== Number(employee.per_day_fee);

  const attendance = attendanceMonth ? attendanceByMonth[attendanceMonth] : undefined;
  const email = employee.email?.trim() || "No login yet";
  const phone = employee.phone?.trim() || "—";
  const address = employee.location?.trim() || "—";
  const status = employmentStatus(employee, removed);
  const badge = STATUS_BADGE[status];

  return (
    <>
    <div role="dialog" aria-modal="true" aria-labelledby="profile-title" className="overflow-hidden rounded-3xl border border-line bg-white shadow-xl">
      <div className="relative border-b border-violet/10 bg-linear-to-r from-violet/15 via-lilac/40 to-white px-5 py-3">
        <button type="button" className="absolute top-3.5 right-3.5 rounded-full p-1 text-muted hover:text-violet" aria-label="Close profile" onClick={onClose}>
          <X className="size-5" />
        </button>
        <div className="flex items-center gap-3 pr-8">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-white text-violet shadow-sm ring-1 ring-violet/15" aria-hidden>
            <UserRound className="size-5" strokeWidth={2.25} />
          </span>
          <div>
            <h2 id="profile-title" className="text-lg font-semibold text-heading">Employee profile</h2>
            <p className="text-sm text-muted">View and manage employee details.</p>
          </div>
        </div>
      </div>
      {error && (
        <div className="px-6 pt-4">
          <ErrorNote message={error} />
        </div>
      )}
      <div className="grid lg:grid-cols-[240px_1fr]">
        <aside className="p-4 lg:border-r lg:border-line">
          <div className="overflow-hidden rounded-3xl border border-violet/15 bg-white shadow-sm">
            <div className="bg-linear-to-b from-violet/25 via-lilac/40 to-white px-3 pt-6 pb-5 text-center">
              <div className="mx-auto w-fit">
                <Avatar name={employee.name} createdAt={employee.created_at} photo={employee.photo} large />
              </div>
              <p className="mt-3 text-base font-bold text-heading">{employee.name}</p>
              <p className="mt-0.5 text-sm text-muted">{shown(employee.position)}</p>
              <p
                className={`mt-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${badge.wrap}`}
              >
                <span className={`size-1.5 rounded-full ${badge.dot}`} aria-hidden />
                {badge.label}
              </p>
            </div>
            <div className="space-y-2.5 border-t border-violet/10 px-4 py-4 text-left">
              <DetailText label="Email" icon={<Mail className="size-4" />} value={email} />
              <DetailText label="Contact number" icon={<Phone className="size-4" />} value={phone} />
              <DetailText label="Address" icon={<MapPin className="size-4" />} value={address} />
            </div>
            <div className="border-t border-violet/10 px-4 py-4">
              {removed ? (
                <button
                  type="button"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-100"
                  onClick={onRestore}
                >
                  <UserCheck className="size-4" />
                  Set as active
                </button>
              ) : ownAccount ? (
                <p className="text-center text-sm text-muted">You cannot set your own account as inactive.</p>
              ) : (
                <button
                  type="button"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-600 transition hover:bg-red-100"
                  onClick={onRemove}
                >
                  <Trash2 className="size-4" />
                  Set as inactive
                </button>
              )}
            </div>
          </div>
        </aside>
        <div className="px-4 py-4">
          <div className="inline-flex max-w-full rounded-full border border-line bg-white p-1" role="tablist">
            <TabButton current={tab} value="profile" icon={<UserRound className="size-4" />} label="Profile" onClick={setTab} />
            <TabButton current={tab} value="attendance" icon={<CalendarDays className="size-4" />} label="Attendance" onClick={setTab} />
            <TabButton current={tab} value="payroll" icon={<Wallet className="size-4" />} label="Payroll" onClick={setTab} />
          </div>

        {tab === "profile" && (
          <div className="mt-3 space-y-3">
            <InfoCard icon={<UserRound className="size-4" />} title="Personal information">
              <FactRow label="Full name" value={employee.name} />
              <FactRow label="Email address" value={email} />
              <FactRow label="Contact number" value={phone} />
              <FactRow label="Address" value={address} />
            </InfoCard>
            <InfoCard
              icon={<Briefcase className="size-4" />}
              title="Employment information"
              action={
                editing || removed || ownAccount ? null : (
                  <Button type="button" className="px-4 py-2" onClick={() => setEditing(true)}>
                    <Pencil className="size-4" />
                    Edit
                  </Button>
                )
              }
            >
              {editing ? (
                <div className="py-1.5">
                  <div className="grid grid-cols-[9.5rem_1fr] items-center gap-4 py-1.5 text-sm">
                    <p className="text-muted">Position</p>
                    <div>
                      {soleHumanResources ? (
                        <p className="font-medium text-heading">
                          Human Resources
                          <span className="mt-1 block text-xs font-normal text-muted">This is the only admin job, so the title stays.</span>
                        </p>
                      ) : (
                        <>
                          <ChoiceSelect
                            flush
                            value={position}
                            onChange={(value) => {
                              setPosition(value);
                              const role = jobRoles.find((item) => item.title === value);
                              if (role) setFee(String(role.per_day_fee));
                            }}
                            placeholder="Select a position"
                            options={jobs}
                            otherLabel="Others/Specify"
                          />
                          {position === "other" && (
                            <input value={customJob} onChange={(e) => setCustomJob(e.target.value)} placeholder="Type the job title" className={`${controlClass} mt-2`} />
                          )}
                        </>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-[9.5rem_1fr] items-center gap-4 py-1.5 text-sm">
                    <p className="text-muted">Daily fee</p>
                    <input inputMode="decimal" value={fee} onChange={(e) => setFee(feeDigits(e.target.value))} aria-label="Daily fee" className={controlClass} />
                  </div>
                  <FactRow label="Joined" value={formatJoined(employee.created_at)} />
                  <div className="flex justify-end gap-2 pt-1">
                    <Button variant="outline" disabled={saving} onClick={() => setEditing(false)}>
                      Cancel
                    </Button>
                    <Button disabled={saving || !jobDirty} onClick={save}>
                      {saving ? "Saving…" : "Save"}
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <FactRow label="Position" value={shown(employee.position)} />
                  <FactRow label="Daily fee" value={`${formatPeso(employee.per_day_fee)} per day`} />
                  <FactRow label="Joined" value={formatJoined(employee.created_at)} />
                  {ownAccount && (
                    <p className="mt-2 text-xs text-muted">{OWN_SALARY_LOCKED}</p>
                  )}
                </>
              )}
            </InfoCard>
            <InfoCard icon={<Shield className="size-4" />} title="Account information">
              <FactRow label="Account role" value={accountRoleLabel(employee)} />
              <FactRow
                label="Account status"
                value={badge.label}
                tone={status === "active" ? "good" : undefined}
              />
              {removed && employee.inactive_reason ? (
                <FactRow label="Inactive reason" value={employee.inactive_reason} />
              ) : null}
              {removed && employee.inactive_notes ? (
                <FactRow label="Notes" value={employee.inactive_notes} />
              ) : null}
            </InfoCard>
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
                      disabled={ownAccount}
                      onClick={() => toggleWorkDay(day)}
              className={`size-9 rounded-full text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50 disabled:cursor-not-allowed ${
                on ? "bg-navy text-white" : `bg-line/60 text-muted ${ownAccount ? "" : "hover:text-violet"}`
              }`}
            >
              {letter}
            </button>
          );
        })}
      </div>
              <p className="mt-2 text-xs text-muted">This is the work week used for salary. Other days are paid as overtime.</p>
              {ownAccount && <p className="mt-1 text-xs text-muted">{OWN_SALARY_LOCKED}</p>}
              {workWeekChanged && !ownAccount && (
                <Button className="mt-3" disabled={savingDays} onClick={saveWorkWeek}>
                  {savingDays ? "Saving…" : "Save work week"}
                </Button>
              )}
            </div>
            {!attendanceMonth || months.length === 0 ? (
              <p className="mt-6 text-sm text-muted">No attendance for this month yet.</p>
            ) : (
            <div className="mt-6">
              <YearMonthSelect months={months} value={attendanceMonth} onChange={setAttendanceMonth} />
              <div className="mt-4">
                <AttendanceCalendar
                  month={attendanceMonth}
                  worked={attendance ? [...attendance.regular_dates, ...attendance.ot_dates, ...attendance.holiday_dates] : []}
                  overtime={attendance?.ot_dates ?? []}
                  workDays={attendance?.work_days ?? []}
                />
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                <CountCard icon={<CalendarDays className="size-4" />} label="Days worked" value={attendance ? String(attendance.days_worked) : "—"} />
                <CountCard icon={<Clock className="size-4" />} label="Overtime days" value={attendance ? String(attendance.ot_days) : "—"} />
                <CountCard icon={<CalendarDays className="size-4" />} label="Holiday days" value={attendance ? String(attendance.holiday_days) : "—"} />
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <CountCard icon={<LogIn className="size-4" />} label="Time in today" value={formatClock(employee.time_in)} />
                <CountCard icon={<LogOut className="size-4" />} label="Time out today" value={formatClock(employee.time_out)} />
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
        </div>
      </div>
      <div className="flex justify-end border-t border-line px-5 py-3">
        <Button type="button" onClick={onClose}>Close</Button>
      </div>
    </div>
      {saved && createPortal(
        <div className="fixed inset-0 z-[80] grid place-items-center overflow-hidden bg-navy/70 px-6 backdrop-blur-sm" onClick={() => setSaved(null)}>
          <div
            role="status"
            aria-live="polite"
            className="w-full max-w-sm rounded-3xl border border-line bg-white px-8 py-10 text-center shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <SuccessCheck />
            <p className="mt-5 text-lg font-semibold text-heading">
              {saved === "week" ? "Work week saved" : "Employee saved"}
            </p>
            <p className="mt-2 text-sm text-muted">
              {saved === "week"
                ? "The work week used for salary was updated."
                : employee.email?.trim()
                  ? "Position and daily fee were updated. We emailed the employee the changes."
                  : "Position and daily fee were updated."}
            </p>
            <Button className="mt-6" onClick={() => setSaved(null)}>
              Done
            </Button>
          </div>
        </div>,
        document.body,
      )}
    </>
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

function EmployeePeek({ employee }: { employee: Employee }) {
  const status = employmentStatus(employee, Boolean(employee.deleted_at));
  const badge = STATUS_BADGE[status];
  const email = employee.email?.trim() || "No login yet";
  return (
    <>
      <div className="h-14 bg-linear-to-r from-violet/25 via-lilac/40 to-white" />
      <div className="px-4 pb-4">
        <div className="-mt-8 flex justify-center">
          <span className="inline-block rounded-full bg-white p-1 shadow-sm ring-1 ring-violet/15">
            <Avatar name={employee.name} createdAt={employee.created_at} photo={employee.photo} medium />
          </span>
        </div>
        <p className="mt-2 text-center text-base font-bold text-heading">{employee.name}</p>
        <p className="text-center text-xs text-muted">{employee.id}</p>
        <p className="mt-0.5 text-center text-sm text-muted">{employee.position}</p>
        <p className={`mx-auto mt-2 flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${badge.wrap}`}>
          <span className={`size-1.5 rounded-full ${badge.dot}`} aria-hidden />
          {badge.label}
        </p>
        <p className="mt-3 truncate text-center text-sm font-medium text-heading">{email}</p>
      </div>
    </>
  );
}

function formatJoined(iso: string) {
  const parsed = new Date(iso);
  if (!iso || Number.isNaN(parsed.getTime())) return "Not provided";
  return parsed.toLocaleDateString("en-PH", { month: "long", day: "numeric", year: "numeric" });
}

function CountCard({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-white">
      <div className="flex items-center gap-2 bg-violet/10 px-3 py-2.5 text-xs font-semibold text-heading">
        <span className="text-violet">{icon}</span>
        {label}
      </div>
      <p className="px-3 py-3 text-lg font-bold text-heading">{value}</p>
    </section>
  );
}

function InfoCard({
  icon,
  title,
  action,
  children,
}: {
  icon: ReactNode;
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-line">
      <div className="flex items-center justify-between gap-3 bg-violet/10 px-4 py-2.5">
        <div className="flex items-center gap-2 text-sm font-semibold text-heading">
          <span className="text-violet">{icon}</span>
          {title}
        </div>
        {action}
      </div>
      <dl className="px-4 py-1">{children}</dl>
    </section>
  );
}

function isHumanResourcesJob(position: string) {
  return position.trim().toLowerCase() === "human resources";
}

function accountRoleLabel(employee: Employee): string {
  if (employee.role === "admin" || employee.position.trim().toLowerCase() === "human resources") return "Admin";
  return "Employee";
}

function shown(value: string | undefined | null) {
  const text = (value ?? "").trim();
  return text || "Not provided";
}

function FactRow({ label, value, tone = "default" }: { label: string; value: string; tone?: "default" | "good" }) {
  const missing = value === "Not provided" || value === "—" || value === "No login yet" || value === "No account linked";
  const color = tone === "good" ? "text-emerald-600" : missing ? "text-muted" : "text-heading";
  return (
    <div className="grid grid-cols-[9.5rem_1fr] items-baseline gap-4 py-1.5 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className={`inline-flex min-w-0 items-center gap-1.5 font-bold break-words ${color}`}>
        {tone === "good" && <span className="size-1.5 shrink-0 rounded-full bg-emerald-500" aria-hidden />}
        {value}
      </dd>
    </div>
  );
}

function DetailText({ label, value, icon }: { label: string; value: string; icon?: ReactNode }) {
  if (icon) {
    return (
      <div className="flex items-center gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-violet/10 text-violet" title={label} aria-label={label}>
          {icon}
        </span>
        <p className={`min-w-0 break-words text-sm font-semibold ${value === "—" || value === "No login yet" || value === "Not provided" ? "text-muted" : "text-heading"}`}>{value}</p>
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
      className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold ${
        active ? "bg-navy text-white shadow-sm" : "text-muted hover:text-navy"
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

function Avatar({
  name,
  createdAt,
  photo,
  large = false,
  medium = false,
}: {
  name: string;
  createdAt?: string;
  photo?: string;
  large?: boolean;
  medium?: boolean;
}) {
  const size = large ? "size-24 text-3xl" : medium ? "size-16 text-xl" : "size-10 text-sm";
  return (
    <span className={`relative grid shrink-0 place-items-center ${large ? "size-24" : medium ? "size-16" : "size-10"}`}>
      {isNewHire(createdAt) && (
        <span className="absolute -top-2 left-1/2 z-10 -translate-x-1/2 rounded-full bg-violet px-1.5 text-[9px] leading-4 font-bold tracking-wide text-white uppercase">
          New
        </span>
      )}
      {photo ? (
        <img src={photo} alt="" className={`rounded-full object-cover ${size}`} />
      ) : (
        <span className={`grid place-items-center rounded-full bg-violet/15 font-semibold text-violet ${size}`}>
          {name.trim().charAt(0).toUpperCase() || "?"}
        </span>
      )}
    </span>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <label className="block text-sm font-medium text-heading">
      {label}
      {children}
      {error && <span className="mt-1 block text-xs font-normal text-red-600">{error}</span>}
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

function AddedFail() {
  return (
    <>
      <style>{`
        @keyframes employee-fail-ring {
          from { stroke-dashoffset: 201; }
          to { stroke-dashoffset: 0; }
        }
        @keyframes employee-fail-mark {
          from { stroke-dashoffset: 57; }
          to { stroke-dashoffset: 0; }
        }
        .employee-fail-ring {
          stroke-dasharray: 201;
          stroke-dashoffset: 201;
          animation: employee-fail-ring 0.55s ease forwards;
        }
        .employee-fail-mark {
          stroke-dasharray: 57;
          stroke-dashoffset: 57;
          animation: employee-fail-mark 0.35s ease 0.4s forwards;
        }
      `}</style>
      <svg viewBox="0 0 72 72" className="mx-auto size-20" aria-hidden>
        <circle className="employee-fail-ring" cx="36" cy="36" r="32" fill="none" stroke="#dc2626" strokeWidth="3" />
        <path
          className="employee-fail-mark"
          d="M26 26 46 46 M46 26 26 46"
          fill="none"
          stroke="#dc2626"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
      </svg>
    </>
  );
}

function AddedCheck() {
  return (
    <>
      <style>{`
        @keyframes employee-add-ring {
          from { stroke-dashoffset: 201; }
          to { stroke-dashoffset: 0; }
        }
        @keyframes employee-add-check {
          from { stroke-dashoffset: 48; }
          to { stroke-dashoffset: 0; }
        }
        .employee-add-ring {
          stroke-dasharray: 201;
          stroke-dashoffset: 201;
          animation: employee-add-ring 0.55s ease forwards;
        }
        .employee-add-check {
          stroke-dasharray: 48;
          stroke-dashoffset: 48;
          animation: employee-add-check 0.35s ease 0.4s forwards;
        }
      `}</style>
      <svg viewBox="0 0 72 72" className="mx-auto size-20" aria-hidden>
        <circle className="employee-add-ring" cx="36" cy="36" r="32" fill="none" stroke="#059669" strokeWidth="3" />
        <path
          className="employee-add-check"
          d="M22 37.5 32 47.5 51 27"
          fill="none"
          stroke="#059669"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </>
  );
}
