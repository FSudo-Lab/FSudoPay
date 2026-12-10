const peso = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 2,
});

export function formatPeso(value: number): string {
  return peso.format(value);
}

export function formatWorkedHours(hours: number): string {
  const totalMinutes = Math.max(0, Math.round(hours * 60));
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0 && m === 0) return "0m";
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

function workedSeconds(
  timeIn: string | null | undefined,
  timeOut: string | null | undefined,
  breaks: { start: string; end: string | null }[] | undefined,
  now: Date,
): number | null {
  if (!timeIn) return null;
  const start = new Date(timeIn).getTime();
  const end = timeOut ? new Date(timeOut).getTime() : now.getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
  let ms = end - start;
  for (const item of breaks ?? []) {
    const breakStart = new Date(item.start).getTime();
    const breakEnd = item.end ? new Date(item.end).getTime() : now.getTime();
    if (Number.isNaN(breakStart) || Number.isNaN(breakEnd) || breakEnd <= breakStart) continue;
    ms -= Math.min(breakEnd, end) - Math.max(breakStart, start);
  }
  return Math.max(0, Math.floor(ms / 1000));
}

export function formatWorked(
  timeIn: string | null | undefined,
  timeOut: string | null | undefined,
  breaks: { start: string; end: string | null }[] | undefined,
  now: Date,
): string {
  const totalSeconds = workedSeconds(timeIn, timeOut, breaks, now);
  if (totalSeconds === null) return "—";
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${hours}:${pad(minutes)}:${pad(seconds)}`;
}

export function formatWorkedLength(
  timeIn: string | null | undefined,
  timeOut: string | null | undefined,
  breaks: { start: string; end: string | null }[] | undefined,
  now: Date,
): string {
  const totalSeconds = workedSeconds(timeIn, timeOut, breaks, now) ?? 0;
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const hourLabel = hours === 1 ? "1 hour" : `${hours} hours`;
  const minuteLabel = minutes === 1 ? "1 minute" : `${minutes} minutes`;
  if (hours === 0) return minuteLabel;
  return `${hourLabel} ${minuteLabel}`;
}

export function formatTimeOfDay(value: string): string {
  const [hourText, minuteText] = value.split(":");
  const hour = Number(hourText);
  const minute = Number(minuteText);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return value;
  return new Date(2000, 0, 1, hour, minute).toLocaleTimeString("en-PH", {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatClock(value: string | null | undefined): string {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" });
}

/** Expected start is 8:00 AM. Time in through 8:05 AM is on time. */
export const WORK_START = { hour: 8, minute: 0 };
export const LATE_GRACE_MINUTES = 5;
/** Earliest allowed time in: 7:50 AM. */
export const TIME_IN_OPENS = { hour: 7, minute: 50 };
/** Auto time-out when there is no approved overtime: 5:00 PM. */
export const REGULAR_AUTO_OUT = { hour: 17, minute: 0 };
/** Last allowed punch, and the latest automatic time-out: 10:00 PM. */
export const TIME_OUT_CLOSES = { hour: 22, minute: 0 };

export function isLateTimeIn(value: string | null | undefined): boolean {
  if (!value) return false;
  const punched = new Date(value);
  if (Number.isNaN(punched.getTime())) return false;
  const limit = new Date(punched);
  limit.setHours(WORK_START.hour, WORK_START.minute + LATE_GRACE_MINUTES, 0, 0);
  return punched.getTime() > limit.getTime();
}

export function timeInOpensAt(now: Date): Date {
  const opens = new Date(now);
  opens.setHours(TIME_IN_OPENS.hour, TIME_IN_OPENS.minute, 0, 0);
  return opens;
}

export function timeOutClosesAt(now: Date): Date {
  const closes = new Date(now);
  closes.setHours(TIME_OUT_CLOSES.hour, TIME_OUT_CLOSES.minute, 0, 0);
  return closes;
}

export function isTimeWindowClosed(now: Date): boolean {
  return now.getTime() >= timeOutClosesAt(now).getTime();
}

export function isTimeInOpen(now: Date): boolean {
  return now.getTime() >= timeInOpensAt(now).getTime() && !isTimeWindowClosed(now);
}

export function formatTimeInOpens(): string {
  return new Date(2000, 0, 1, TIME_IN_OPENS.hour, TIME_IN_OPENS.minute).toLocaleTimeString("en-PH", {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatTimeOutCloses(): string {
  return new Date(2000, 0, 1, TIME_OUT_CLOSES.hour, TIME_OUT_CLOSES.minute).toLocaleTimeString("en-PH", {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatRegularAutoOut(): string {
  return new Date(2000, 0, 1, REGULAR_AUTO_OUT.hour, REGULAR_AUTO_OUT.minute).toLocaleTimeString("en-PH", {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-PH", { month: "long", year: "numeric" });
}

export function formatMonthName(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-PH", { month: "long" });
}

/** Monday = 0 ... Sunday = 6, matching the backend. */
export const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export const WEEKDAY_LETTER = ["M", "T", "W", "T", "F", "S", "S"] as const;

export function formatWorkWeek(workDays: number[]): string {
  const sorted = [...workDays].sort((a, b) => a - b);
  if (sorted.length === 0) return "None";
  const contiguous = sorted.every((d, i) => i === 0 || d === sorted[i - 1] + 1);
  if (contiguous && sorted.length > 2) {
    return `${WEEKDAY_SHORT[sorted[0]]} to ${WEEKDAY_SHORT[sorted[sorted.length - 1]]}`;
  }
  return sorted.map((d) => WEEKDAY_SHORT[d]).join(", ");
}
