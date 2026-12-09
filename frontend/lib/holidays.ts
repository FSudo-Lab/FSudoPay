/** Philippine public holidays. Fixed dates plus computed / tabulated movable days. */

export type HolidayKind = "regular" | "special";

export interface Holiday {
  id: string;
  name: string;
  kind: HolidayKind;
  iso: string;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function isoOn(year: number, month: number, day: number): string {
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Anonymous Gregorian algorithm — Easter Sunday. */
function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

function addDays(base: Date, days: number): string {
  const next = new Date(base);
  next.setDate(base.getDate() + days);
  return isoOn(next.getFullYear(), next.getMonth() + 1, next.getDate());
}

function lastMondayOf(year: number, month: number): string {
  const last = new Date(year, month, 0);
  const offset = (last.getDay() + 6) % 7;
  last.setDate(last.getDate() - offset);
  return isoOn(year, last.getMonth() + 1, last.getDate());
}

/** Lunar dates used in PH proclamations (first day). */
const CHINESE_NEW_YEAR: Record<number, string> = {
  2025: "01-29",
  2026: "02-17",
  2027: "02-06",
  2028: "01-26",
  2029: "02-13",
  2030: "02-03",
};

const EID_FITR: Record<number, string> = {
  2025: "03-31",
  2026: "03-20",
  2027: "03-10",
  2028: "02-27",
  2029: "02-15",
  2030: "02-05",
};

const EID_ADHA: Record<number, string> = {
  2025: "06-06",
  2026: "05-27",
  2027: "05-16",
  2028: "05-05",
  2029: "04-24",
  2030: "04-14",
};

function fromTable(year: number, table: Record<number, string>): string | null {
  const md = table[year];
  return md ? `${year}-${md}` : null;
}

export function holidaysForYear(year: number): Holiday[] {
  const easter = easterSunday(year);
  const rows: Holiday[] = [
    { id: "new-year", name: "New Year's Day", kind: "regular", iso: isoOn(year, 1, 1) },
    { id: "edsa", name: "EDSA People Power Revolution", kind: "special", iso: isoOn(year, 2, 25) },
    { id: "maundy", name: "Maundy Thursday", kind: "regular", iso: addDays(easter, -3) },
    { id: "good-friday", name: "Good Friday", kind: "regular", iso: addDays(easter, -2) },
    { id: "black-saturday", name: "Black Saturday", kind: "special", iso: addDays(easter, -1) },
    { id: "kagitingan", name: "Araw ng Kagitingan", kind: "regular", iso: isoOn(year, 4, 9) },
    { id: "labor", name: "Labor Day", kind: "regular", iso: isoOn(year, 5, 1) },
    { id: "independence", name: "Independence Day", kind: "regular", iso: isoOn(year, 6, 12) },
    { id: "ninoy", name: "Ninoy Aquino Day", kind: "special", iso: isoOn(year, 8, 21) },
    { id: "heroes", name: "National Heroes Day", kind: "regular", iso: lastMondayOf(year, 8) },
    { id: "all-saints", name: "All Saints' Day", kind: "special", iso: isoOn(year, 11, 1) },
    { id: "all-souls", name: "All Souls' Day", kind: "special", iso: isoOn(year, 11, 2) },
    { id: "bonifacio", name: "Bonifacio Day", kind: "regular", iso: isoOn(year, 11, 30) },
    { id: "immaculate", name: "Feast of the Immaculate Conception", kind: "special", iso: isoOn(year, 12, 8) },
    { id: "christmas-eve", name: "Christmas Eve", kind: "special", iso: isoOn(year, 12, 24) },
    { id: "christmas", name: "Christmas Day", kind: "regular", iso: isoOn(year, 12, 25) },
    { id: "rizal", name: "Rizal Day", kind: "regular", iso: isoOn(year, 12, 30) },
    { id: "new-year-eve", name: "New Year's Eve", kind: "special", iso: isoOn(year, 12, 31) },
  ];
  const chinese = fromTable(year, CHINESE_NEW_YEAR);
  if (chinese) rows.push({ id: "chinese-new-year", name: "Chinese New Year", kind: "special", iso: chinese });
  const fitr = fromTable(year, EID_FITR);
  if (fitr) rows.push({ id: "eid-fitr", name: "Eid'l Fitr", kind: "regular", iso: fitr });
  const adha = fromTable(year, EID_ADHA);
  if (adha) rows.push({ id: "eid-adha", name: "Eid'l Adha", kind: "regular", iso: adha });
  return rows.sort((a, b) => a.iso.localeCompare(b.iso));
}

export function holidayOn(iso: string): Holiday | null {
  const year = Number(iso.slice(0, 4));
  if (!Number.isInteger(year)) return null;
  return holidaysForYear(year).find((item) => item.iso === iso) ?? null;
}

export function formatHolidayDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-PH", {
    weekday: "short",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}
