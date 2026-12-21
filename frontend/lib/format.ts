export const MANILA_TIME_ZONE = "Asia/Manila";

/** Calendar date & wall-clock parts in Philippine time (Asia/Manila). */
export function manilaParts(date: Date = new Date()): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: MANILA_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const hour = get("hour");
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: hour === 24 ? 0 : hour,
    minute: get("minute"),
    second: get("second"),
  };
}

/** Today's (or the given instant's) YYYY-MM-DD date in Philippine time (Asia/Manila). */
export function manilaIsoDate(date: Date = new Date()): string {
  const { year, month, day } = manilaParts(date);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Calendar year in Philippine time (Asia/Manila). */
export function manilaYear(date: Date = new Date()): number {
  return manilaParts(date).year;
}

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

export function halfDayPeriodLabel(period: string | null | undefined): string {
  if (period === "morning") return "Morning";
  if (period === "afternoon") return "Afternoon";
  return "";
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
    timeZone: MANILA_TIME_ZONE,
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
  return parsed.toLocaleTimeString("en-PH", {
    timeZone: MANILA_TIME_ZONE,
    hour: "numeric",
    minute: "2-digit",
  });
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
  const { hour, minute, second } = manilaParts(punched);
  const totalSeconds = hour * 3600 + minute * 60 + second;
  const limitSeconds = WORK_START.hour * 3600 + (WORK_START.minute + LATE_GRACE_MINUTES) * 60;
  return totalSeconds > limitSeconds;
}

export function timeInOpensAt(now: Date): Date {
  const h = String(TIME_IN_OPENS.hour).padStart(2, "0");
  const m = String(TIME_IN_OPENS.minute).padStart(2, "0");
  return new Date(`${manilaIsoDate(now)}T${h}:${m}:00+08:00`);
}

export function timeOutClosesAt(now: Date): Date {
  const h = String(TIME_OUT_CLOSES.hour).padStart(2, "0");
  const m = String(TIME_OUT_CLOSES.minute).padStart(2, "0");
  return new Date(`${manilaIsoDate(now)}T${h}:${m}:00+08:00`);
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
