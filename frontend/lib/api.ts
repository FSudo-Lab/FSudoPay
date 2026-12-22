import { manilaIsoDate, manilaYear } from "@/lib/format";

/** Browser calls same-origin /backend/* (Next.js rewrite). Secrets stay on the FastAPI server. */
const API_URL =
  typeof window === "undefined"
    ? (process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/$/, "")
    : "/backend";

export type Role = "admin" | "employee";

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  employee_id: string | null;
  position?: string;
  location?: string;
  phone?: string;
  photo?: string;
  joined_at?: string;
  must_change_password?: boolean;
  must_complete_profile?: boolean;
}

export interface PaydayScheduleEntry {
  frequency: "15" | "30";
  effective_from: string;
}

export interface Settings {
  ot_hourly_rate: number;
  holiday_day_rate: number;
  holidays: string[];
  company_name: string;
  payday_frequency?: "15" | "30" | null;
  payday_effective_from?: string | null;
  payday_history?: PaydayScheduleEntry[];
}

export interface RequestHours {
  work_date: string;
  time_from: string;
  time_to: string;
  period?: string;
}

export interface EmployeeRequestRecord {
  id: string;
  employee_id: string;
  name: string;
  type: string;
  start_date: string;
  end_date: string;
  reason: string;
  status: string;
  decision_note: string;
  attachment_name: string;
  attachment_data: string;
  schedule: RequestHours[];
  created_at: string;
  decided_at: string;
}

export interface HrOvertimeRecord {
  id: string;
  employee_id: string;
  name: string;
  work_date: string;
  day_length: "whole" | "half" | string;
  time_from?: string;
  time_to?: string;
  reason: string;
  status: string;
  decision_note: string;
  created_at: string;
  decided_at: string;
  /** True when work_date is a company holiday, which pays double. */
  holiday: boolean;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  kind: string;
  created_at: string;
  read: boolean;
}

export interface AuditRecord {
  id: string;
  created_at: string;
  actor_id: string;
  actor_name: string;
  actor_role: "admin" | "employee" | string;
  action: string;
  summary: string;
  target_type: string;
  target_id: string;
  target_label: string;
  subject_employee_id: string;
  subject_name: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

export function notifyNotificationsChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("fsudopay-notifications"));
}

export interface JobRole {
  id: string;
  title: string;
  per_day_fee: number;
  work_days: number[];
  employee_count: number;
}

export interface Employee {
  id: string;
  name: string;
  position: string;
  department: string;
  email: string;
  location?: string;
  phone?: string;
  per_day_fee: number;
  work_days: number[];
  shift_end?: string;
  created_at: string;
  deleted_at?: string;
  inactive_reason?: string;
  inactive_notes?: string;
  status?: "active" | "inactive" | "on_leave";
  role?: "admin" | "employee";
  clock_status?: "in" | "out";
  time_in?: string | null;
  time_out?: string | null;
  breaks?: BreakSpan[];
  photo?: string;
  invite_sent?: boolean | null;
}

export interface BreakSpan {
  start: string;
  end: string | null;
}

export interface TimePunch {
  clock_status: "in" | "out";
  time_in: string | null;
  time_out: string | null;
  on_break: boolean;
  on_leave?: boolean;
  breaks: BreakSpan[];
  earnings?: number | null;
  /** True when the system timed this day out automatically and HR has not corrected it. */
  needs_review?: boolean;
}

export interface TimeLog extends TimePunch {
  work_date: string;
}

export interface AttendanceRow extends TimeLog {
  employee_id: string;
  name: string;
  position: string;
}

export interface PayrollRow {
  employee_id: string;
  name: string;
  position: string;
  month: string;
  per_day_fee: number;
  ot_hourly_rate: number;
  ot_hours: number;
  holiday_day_rate: number;
  regular_days: number;
  regular_hours: number;
  worked_hours: number;
  ot_days: number;
  holiday_days: number;
  days_worked: number;
  regular_pay: number;
  ot_pay: number;
  extra_ot_hours: number;
  extra_ot_pay: number;
  holiday_pay: number;
  /** The whole month: payments already made plus the unpaid balance. */
  total_salary: number;
  /** True when every finished day this month is paid. */
  paid: boolean;
  paid_total?: number;
  unpaid_total?: number;
  last_paid_at?: string | null;
  /** Finished days not paid yet. This is what Mark as paid pays. */
  balance?: PayrollPart | null;
  /** Payments already made this month, oldest first. */
  payouts?: PayrollPayout[];
}

/** Pay for some of a month's days: the unpaid balance, or one payment. */
export interface PayrollPart {
  per_day_fee: number;
  ot_hourly_rate: number;
  regular_days: number;
  regular_hours: number;
  worked_hours: number;
  ot_days: number;
  holiday_days: number;
  days_worked: number;
  regular_pay: number;
  ot_pay: number;
  extra_ot_hours: number;
  extra_ot_pay: number;
  holiday_pay: number;
  total_salary: number;
  regular_dates: string[];
  ot_dates: string[];
  holiday_dates: string[];
  days: PayrollDay[];
  override_dropped?: boolean;
}

export interface PayrollPayout extends PayrollPart {
  id: string;
  /** Null for a month marked paid before payment dates were saved. */
  paid_at: string | null;
  period_key?: string;
  period_label?: string;
  period_start?: string | null;
  period_end?: string | null;
}

export interface PayPeriod {
  key: string;
  month: string;
  start_date: string;
  end_date: string;
  payday: string;
  payday_label: string;
  label: string;
  frequency?: "15" | "30" | null;
  due_status: "upcoming" | "due" | "overdue";
  started: boolean;
  ended: boolean;
}

export interface OlderUnpaidPeriod {
  period_key: string;
  month: string;
  label: string;
  start_date: string;
  end_date: string;
  payday: string;
  due_status: "upcoming" | "due" | "overdue";
  unpaid_count: number;
  unpaid_total: number;
}

export interface NextPayday {
  configured: boolean;
  frequency?: "15" | "30" | null;
  effective_from?: string | null;
  period_key: string;
  period_label: string;
  start_date: string;
  end_date: string;
  payday: string;
  payday_label: string;
  due_status: "upcoming" | "due" | "overdue";
  unpaid_total: number;
  unpaid_days: number;
}

export interface PayrollDay {
  work_date: string;
  kind: string;
  time_in: string | null;
  time_out: string | null;
  breaks: BreakSpan[];
  earnings: number | null;
  needs_review?: boolean;
}

export interface PayrollDetail extends PayrollRow {
  regular_dates: string[];
  ot_dates: string[];
  holiday_dates: string[];
  work_days: number[];
  shift_end?: string;
  days?: PayrollDay[];
  department?: string;
  email?: string;
}

export interface PayrollSummary {
  month: string;
  total_payroll: number;
  total_paid: number;
  total_unpaid: number;
  employee_count: number;
  paid_count: number;
  rows: PayrollRow[];
  period_key?: string;
  period_label?: string;
  period_start?: string | null;
  period_end?: string | null;
  payday?: string | null;
  due_status?: "upcoming" | "due" | "overdue" | "";
  period_started?: boolean;
  period_ended?: boolean;
  periods?: PayPeriod[];
  older_unpaid?: OlderUnpaidPeriod[];
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const TOKEN_KEY = "fsudopay.token";
const USER_KEY = "fsudopay.user";

export const tokenStore = {
  get(): string | null {
    try {
      return window.localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set(token: string) {
    try {
      window.localStorage.setItem(TOKEN_KEY, token);
    } catch {
      /* storage unavailable: session lasts until reload */
    }
  },
  clear() {
    try {
      window.localStorage.removeItem(TOKEN_KEY);
      window.localStorage.removeItem(USER_KEY);
    } catch {
      /* ignore */
    }
  },
};

export const userStore = {
  get(): User | null {
    try {
      const raw = window.localStorage.getItem(USER_KEY);
      if (!raw) return null;
      const user = JSON.parse(raw) as User;
      if (!user?.id || (user.role !== "admin" && user.role !== "employee")) return null;
      return user;
    } catch {
      return null;
    }
  },
  set(user: User) {
    try {
      const { photo: _photo, ...rest } = user;
      window.localStorage.setItem(USER_KEY, JSON.stringify(rest));
    } catch {
      /* ignore */
    }
  },
  clear() {
    try {
      window.localStorage.removeItem(USER_KEY);
    } catch {
      /* ignore */
    }
  },
};

const GET_TTL_MS = 90_000;
const getCache = new Map<string, { at: number; value: unknown }>();
const getInflight = new Map<string, Promise<unknown>>();

function clearGetCache() {
  getCache.clear();
}

async function send<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = tokenStore.get();
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
    });
  } catch {
    throw new ApiError(0, "network");
  }
  if (!res.ok) {
    let message = "";
    try {
      const data = await res.json();
      if (typeof data.detail === "string") message = data.detail;
      else if (Array.isArray(data.detail)) message = "Please check the values you entered.";
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(res.status, message);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = String(init.method || "GET").toUpperCase();
  if (method === "GET" && !init.signal) {
    init = { ...init, signal: AbortSignal.timeout(20000) };
  }
  if (method !== "GET") {
    const value = await send<T>(path, init);
    clearGetCache();
    return value;
  }
  const hit = getCache.get(path);
  if (hit && Date.now() - hit.at < GET_TTL_MS) return hit.value as T;
  const pending = getInflight.get(path);
  if (pending) return pending as Promise<T>;
  const load = send<T>(path, init)
    .then((value) => {
      getCache.set(path, { at: Date.now(), value });
      return value;
    })
    .finally(() => {
      getInflight.delete(path);
    });
  getInflight.set(path, load);
  return load;
}

export const api = {
  login: (email: string, password: string) =>
    request<{ token: string; user: User }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(45000),
    }),
  forgotPassword: (email: string) =>
    request<{ message: string; expires_in: number }>("/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),
  forgotPasswordVerify: (email: string, code: string) =>
    request<{ ok: boolean }>("/auth/forgot-password/verify", {
      method: "POST",
      body: JSON.stringify({ email, code }),
    }),
  forgotPasswordReset: (email: string, code: string, newPassword: string) =>
    request<null>("/auth/forgot-password/reset", {
      method: "POST",
      body: JSON.stringify({ email, code, new_password: newPassword }),
    }),
  resetPassword: (body: { new_password: string; access_token?: string; token?: string }) =>
    request<null>("/auth/reset-password", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  me: (fresh = false) => {
    if (fresh) getCache.delete("/auth/me");
    return request<User>("/auth/me");
  },
  updateProfile: (body: { name: string; email: string; location: string; phone?: string }) =>
    request<User>("/auth/profile", { method: "PATCH", body: JSON.stringify(body) }),
  setPhoto: (photo: string) =>
    request<User>("/auth/photo", { method: "PATCH", body: JSON.stringify({ photo }) }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ token: string; user: User }>("/auth/password", {
      method: "POST",
      body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
    }),
  sendPasswordOtp: () =>
    request<{ sent: boolean; email: string; expires_in: number }>("/auth/password/otp", { method: "POST" }),
  verifyPasswordOtp: (code: string) =>
    request<{ ok: boolean }>("/auth/password/otp/verify", {
      method: "POST",
      body: JSON.stringify({ code }),
    }),
  resetPasswordWithOtp: (code: string, newPassword: string) =>
    request<{ token: string; user: User }>("/auth/password/otp/reset", {
      method: "POST",
      body: JSON.stringify({ code, new_password: newPassword }),
    }),
  months: () => request<string[]>("/months"),
  mySalary: (month?: string) => request<PayrollDetail>(`/me/salary${month ? `?month=${month}` : ""}`),
  mySalaries: () => request<PayrollDetail[]>("/me/salaries", { signal: AbortSignal.timeout(25000) }),
  myNextPayday: () => request<NextPayday>("/me/next-payday"),
  myTime: () => request<TimePunch>("/me/time"),
  timeHistory: (year: number) => request<TimeLog[]>(`/me/time/history?year=${year}`),
  teamAttendance: (day: string) => request<AttendanceRow[]>(`/attendance?date=${day}`),
  markTimeOutReviewed: (employeeId: string, day: string) =>
    request<AttendanceRow>(`/attendance/${employeeId}/${day}/reviewed`, { method: "POST" }),
  correctTimeOut: (employeeId: string, day: string, timeOut: string) =>
    request<AttendanceRow>(`/attendance/${employeeId}/${day}/time-out`, {
      method: "PATCH",
      body: JSON.stringify({ time_out: timeOut }),
    }),
  timeIn: () => request<TimePunch>("/me/time-in", { method: "POST" }),
  timeBreak: () => request<TimePunch>("/me/break", { method: "POST" }),
  timeBack: () => request<TimePunch>("/me/back", { method: "POST" }),
  timeOut: () => request<TimePunch>("/me/time-out", { method: "POST" }),
  payrollPeriods: (month?: string) => request<PayPeriod[]>(`/payroll/periods${month ? `?month=${month}` : ""}`),
  payroll: (month?: string, period?: string) => {
    const params = new URLSearchParams();
    if (month) params.set("month", month);
    if (period) params.set("period", period);
    const qs = params.toString();
    return request<PayrollSummary>(`/payroll${qs ? `?${qs}` : ""}`);
  },
  payrollDetail: (employeeId: string, month: string, period?: string) => {
    const params = new URLSearchParams({ month });
    if (period) params.set("period", period);
    return request<PayrollDetail>(`/payroll/${employeeId}?${params.toString()}`);
  },
  setPaid: (employeeId: string, month: string, paid: boolean, period?: string) =>
    request<{ paid: boolean; payout_id?: string; paid_at?: string | null; total_salary?: number; period?: string }>(
      `/payroll/${employeeId}/${month}/paid`,
      {
        method: "PATCH",
        body: JSON.stringify({ paid, ...(period ? { period } : {}) }),
      },
    ),
  setMonthTotal: (employeeId: string, month: string, totalSalary: number, period?: string) =>
    request<{ employee_id: string; month: string; total_salary: number; period?: string }>(
      `/payroll/${employeeId}/${month}/total`,
      {
        method: "PATCH",
        body: JSON.stringify({ total_salary: totalSalary, ...(period ? { period } : {}) }),
      },
    ),
  employees: (status: "active" | "inactive" | "on_leave" | boolean = "active") => {
    const kind = status === true ? "inactive" : status === false ? "active" : status;
    const query = kind === "active" ? "" : `?status=${kind}`;
    return request<Employee[]>(`/employees${query}`);
  },
  jobRoles: () => request<JobRole[]>("/job-roles"),
  addJobRole: (title: string, perDayFee: number, workDays?: number[]) =>
    request<JobRole>("/job-roles", {
      method: "POST",
      body: JSON.stringify({ title, per_day_fee: perDayFee, work_days: workDays ?? [0, 1, 2, 3, 4] }),
    }),
  updateJobRole: (id: string, body: { title?: string; per_day_fee?: number; work_days?: number[] }) =>
    request<JobRole>(`/job-roles/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  removeJobRole: (id: string) => request<null>(`/job-roles/${id}`, { method: "DELETE" }),
  myRequests: () => request<EmployeeRequestRecord[]>("/me/requests"),
  addMyRequest: (body: {
    type: string;
    start_date: string;
    end_date: string;
    reason: string;
    attachment_name?: string;
    attachment_data?: string;
    schedule?: RequestHours[];
  }) => request<EmployeeRequestRecord>("/me/requests", { method: "POST", body: JSON.stringify(body) }),
  cancelMyRequest: (id: string) => request<null>(`/me/requests/${id}`, { method: "DELETE" }),
  hrOvertime: () => request<HrOvertimeRecord[]>("/overtime-requests"),
  myHrOvertime: () => request<HrOvertimeRecord[]>("/me/overtime-requests"),
  setMyHrOvertime: (id: string, status: "accepted" | "rejected", decisionNote = "") =>
    request<HrOvertimeRecord>(`/me/overtime-requests/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ status, decision_note: decisionNote }),
    }),
  sendHrOvertime: (body: { employee_ids: string[]; work_date: string; time_from: string; time_to: string; reason: string }) =>
    request<{ created: HrOvertimeRecord[]; skipped: string[] }>("/overtime-requests", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  requests: () => request<EmployeeRequestRecord[]>("/requests"),
  setRequestStatus: (id: string, status: "approved" | "rejected", decisionNote = "") =>
    request<EmployeeRequestRecord>(`/requests/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ status, decision_note: decisionNote }),
    }),
  addEmployee: (body: {
    name: string;
    position: string;
    per_day_fee: number;
    email: string;
    password: string;
    work_days: number[];
  }) => request<Employee>("/employees", { method: "POST", body: JSON.stringify(body) }),
  setEmployeeInactive: (id: string, reason: string, notes = "") =>
    request<null>(`/employees/${id}/inactive`, {
      method: "POST",
      body: JSON.stringify({ reason, notes }),
    }),
  setEmployeeActive: (id: string) =>
    request<null>(`/employees/${id}/active`, { method: "POST" }),
  updateEmployee: (id: string, body: { per_day_fee?: number; work_days?: number[]; position?: string; department?: string }) =>
    request<Employee>(`/employees/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  settings: () => request<Settings>("/settings"),
  updateSettings: (body: { ot_hourly_rate?: number; holidays?: string[]; company_name?: string; payday_frequency?: "15" | "30" }) =>
    request<Settings>("/settings", {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  notifications: () => request<NotificationItem[]>("/notifications"),
  audit: (query: { person?: string; actor_role?: string; action?: string; date?: string } = {}) => {
    const params = new URLSearchParams();
    if (query.person) params.set("person", query.person);
    if (query.actor_role) params.set("actor_role", query.actor_role);
    if (query.action) params.set("action", query.action);
    if (query.date) params.set("date", query.date);
    const suffix = params.toString();
    return request<AuditRecord[]>(`/audit${suffix ? `?${suffix}` : ""}`);
  },
  markNotificationRead: (id: string) =>
    request<NotificationItem>(`/notifications/${id}/read`, { method: "PATCH" }),
  markAllNotificationsRead: () => request<{ updated: number }>("/notifications/read-all", { method: "POST" }),
};

function runWarmup(jobs: Array<() => Promise<unknown>>) {
  let index = 0;
  const next = () => {
    const job = jobs[index];
    index += 1;
    if (!job) return;
    job()
      .catch(() => undefined)
      .finally(() => window.setTimeout(next, 60));
  };
  window.setTimeout(next, 250);
}

export function warmupWorkspace(role: Role) {
  if (role === "admin") {
    runWarmup([
      () => api.employees(),
      () => api.settings(),
      () => api.jobRoles().catch(() => []),
      () =>
        api.months().then((months) => {
          if (months[0]) return api.payroll(months[0]);
        }),
      () => api.notifications(),
      () => api.requests(),
      () => api.hrOvertime(),
      () => api.myTime(),
      () => api.teamAttendance(manilaIsoDate()),
    ]);
    return;
  }
  runWarmup([
    () => api.months().then((months) => (months[0] ? api.mySalary(months[0]) : undefined)),
    () => api.myTime(),
    () => api.timeHistory(manilaYear()),
    () => api.myRequests(),
    () => api.myHrOvertime(),
    () => api.mySalaries(),
  ]);
}
