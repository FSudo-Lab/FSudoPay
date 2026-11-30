import { notifyNotificationsChanged, type NotificationItem } from "./api";

const KEY = "fsudopay-ot-requests";

export interface SessionRequest extends NotificationItem {
  employee_id: string;
  work_date: string;
  day_length?: "whole" | "half";
  reason?: string;
}

export function isSessionRequest(id: string) {
  return id.startsWith("session-");
}

export function readSessionRequests(): SessionRequest[] {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SessionRequest[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function findSessionRequest(employeeId: string, workDate: string) {
  return readSessionRequests().find((row) => row.employee_id === employeeId && row.work_date === workDate) ?? null;
}

export function requestLengthLabel(row: SessionRequest) {
  if (row.day_length === "half" || row.message.includes("half day")) return "a half day";
  if (row.day_length === "whole" || row.message.includes("whole day")) return "a whole day";
  return "";
}

export function requestDetails(row: SessionRequest | null) {
  const half = row?.day_length === "half" || Boolean(row?.message.includes("half day"));
  const fromMessage = row?.message.match(/Reason:\s*(.+)$/)?.[1]?.trim();
  return {
    length: half ? "Half day" : "Whole day",
    reason: (row?.reason || fromMessage || "").trim() || "—",
  };
}

export function unreadSessionRequests() {
  return readSessionRequests().filter((row) => !row.read).length;
}

function write(rows: SessionRequest[]) {
  sessionStorage.setItem(KEY, JSON.stringify(rows));
  notifyNotificationsChanged();
}

export function addSessionRequest(input: {
  title: string;
  message: string;
  kind: string;
  employeeId: string;
  workDate: string;
  dayLength: "whole" | "half";
  reason?: string;
}) {
  const row: SessionRequest = {
    id: `session-${Date.now()}`,
    title: input.title,
    message: input.message,
    kind: input.kind,
    created_at: new Date().toISOString(),
    read: false,
    employee_id: input.employeeId,
    work_date: input.workDate,
    day_length: input.dayLength,
    reason: input.reason?.trim() || "",
  };
  write([row, ...readSessionRequests()]);
}

export function markSessionRequestRead(id: string) {
  write(readSessionRequests().map((row) => (row.id === id ? { ...row, read: true } : row)));
}

export function markAllSessionRequestsRead() {
  const rows = readSessionRequests();
  if (rows.every((row) => row.read)) return;
  write(rows.map((row) => ({ ...row, read: true })));
}

export function clearSessionRequests() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    return;
  }
  notifyNotificationsChanged();
}
