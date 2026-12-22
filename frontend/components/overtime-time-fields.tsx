"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatTimeOfDay } from "@/lib/format";

export interface OvertimePersonSchedule {
  work_days?: number[];
  shift_end?: string;
}

export interface TimeOption {
  value: string;
  label: string;
}

export interface OvertimeWindowSpec {
  restDay: boolean;
  fromMin: number;
  maxHours: number;
}

const DEFAULT_SHIFT_END_MIN = 17 * 60; // 5:00 PM
const EARLIEST_MIN = 8 * 60; // 8:00 AM
const LATEST_START_MIN = 21 * 60; // 9:00 PM
const LATEST_END_MIN = 22 * 60; // 10:00 PM
const STEP_MIN = 30;
const MIN_DURATION_MIN = 60;
const REST_DAY_MAX_MIN = 8 * 60;

export function parseTimeMinutes(value: string | null | undefined): number | null {
  const parts = String(value ?? "").trim().split(":");
  if (parts.length < 2) return null;
  const hour = Number(parts[0]);
  const minute = Number(parts[1]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour * 60 + minute;
}

export function formatMinutesHHMM(totalMinutes: number): string {
  const hour = Math.floor(totalMinutes / 60);
  const minute = totalMinutes % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function formatMinutes12h(totalMinutes: number): string {
  return formatTimeOfDay(formatMinutesHHMM(totalMinutes));
}

export function weekdayOfIso(iso: string): number | null {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return null;
  // Monday = 0 ... Sunday = 6 (matches backend)
  return (new Date(year, month - 1, day).getDay() + 6) % 7;
}

export function formatHoursCount(hours: number): string {
  const rounded = Math.round(hours * 100) / 100;
  const text = Number.isInteger(rounded) ? String(rounded) : String(rounded);
  return `${text} ${rounded === 1 ? "hour" : "hours"}`;
}

export function overtimeHoursLabel(timeFrom: string, timeTo: string): string {
  const start = parseTimeMinutes(timeFrom);
  const end = parseTimeMinutes(timeTo);
  if (start === null || end === null || end <= start) return "";
  return formatHoursCount((end - start) / 60);
}

export function formatOvertimeWindow(item: {
  time_from?: string | null;
  time_to?: string | null;
  day_length?: string | null;
}): string {
  const from = String(item.time_from ?? "").trim();
  const to = String(item.time_to ?? "").trim();
  if (from && to) {
    return `${formatTimeOfDay(from)} to ${formatTimeOfDay(to)}`;
  }
  return item.day_length === "half" ? "Half day" : "Whole day";
}

export function overtimeWindowSpec(
  workDate: string,
  people: OvertimePersonSchedule[],
  holidays: string[] = [],
): OvertimeWindowSpec {
  const isHoliday = Boolean(workDate && holidays.includes(workDate));
  if (isHoliday) {
    return { restDay: true, fromMin: EARLIEST_MIN, maxHours: REST_DAY_MAX_MIN / 60 };
  }
  const weekday = workDate ? weekdayOfIso(workDate) : null;
  const workdayEnds: number[] = [];
  let hasScheduledPerson = false;

  for (const person of people) {
    const workDays = person.work_days ?? [];
    if (workDays.length > 0) hasScheduledPerson = true;
    const isRest = weekday !== null && workDays.length > 0 && !workDays.includes(weekday);
    if (!isRest) {
      const shiftMin = parseTimeMinutes(person.shift_end) ?? DEFAULT_SHIFT_END_MIN;
      workdayEnds.push(shiftMin);
    }
  }

  if (weekday !== null && hasScheduledPerson && workdayEnds.length === 0) {
    return { restDay: true, fromMin: EARLIEST_MIN, maxHours: REST_DAY_MAX_MIN / 60 };
  }

  const rawStart = workdayEnds.length > 0 ? Math.max(...workdayEnds) : DEFAULT_SHIFT_END_MIN;
  const fromMin = Math.min(LATEST_START_MIN, Math.max(EARLIEST_MIN, rawStart));
  const maxHours = Math.max(0, (LATEST_END_MIN - fromMin) / 60);
  return { restDay: false, fromMin, maxHours };
}

export function overtimeFromOptions(spec: OvertimeWindowSpec): TimeOption[] {
  const options: TimeOption[] = [];
  for (let m = spec.fromMin; m <= LATEST_START_MIN; m += STEP_MIN) {
    options.push({ value: formatMinutesHHMM(m), label: formatMinutes12h(m) });
  }
  return options;
}

export function overtimeToOptions(spec: OvertimeWindowSpec, timeFrom: string): TimeOption[] {
  const start = parseTimeMinutes(timeFrom);
  if (start === null) return [];
  const firstEnd = start + MIN_DURATION_MIN;
  const lastEnd = spec.restDay ? Math.min(start + REST_DAY_MAX_MIN, LATEST_END_MIN) : LATEST_END_MIN;
  const options: TimeOption[] = [];
  for (let m = firstEnd; m <= lastEnd; m += STEP_MIN) {
    options.push({ value: formatMinutesHHMM(m), label: formatMinutes12h(m) });
  }
  return options;
}

function TimeSelect({
  id,
  value,
  options,
  disabled,
  onChange,
}: {
  id: string;
  value: string;
  options: TimeOption[];
  disabled?: boolean;
  onChange: (next: string) => void;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [box, setBox] = useState({ top: 0, bottom: 0, left: 0, width: 0, maxHeight: 192, above: false });
  const selected = options.find((opt) => opt.value === value)?.label || "Select time";

  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (!rect) return;
      const gap = 4;
      const margin = 16;
      const preferred = 192;
      const spaceBelow = window.innerHeight - rect.bottom - gap - margin;
      const spaceAbove = rect.top - gap - margin;
      const above = spaceBelow < 160 && spaceAbove > spaceBelow;
      const maxHeight = Math.min(preferred, Math.max(96, above ? spaceAbove : spaceBelow));
      setBox({
        top: rect.bottom + gap,
        bottom: window.innerHeight - rect.top + gap,
        left: rect.left,
        width: rect.width,
        maxHeight,
        above,
      });
    }
    function onPointer(event: MouseEvent) {
      const target = event.target as Node;
      if (buttonRef.current?.contains(target) || listRef.current?.contains(target)) return;
      setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <span className="relative mt-1.5 block">
      <button
        ref={buttonRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="w-full cursor-pointer rounded-xl border border-line bg-white py-2.5 pr-9 pl-3.5 text-left text-sm font-normal text-heading focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {selected}
      </button>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-violet" aria-hidden />
      {open && createPortal(
        <ul
          ref={listRef}
          role="listbox"
          aria-labelledby={id}
          className="fixed z-[80] overflow-y-auto rounded-xl border border-line bg-white py-1 shadow-lg"
          style={{
            top: box.above ? undefined : box.top,
            bottom: box.above ? box.bottom : undefined,
            left: box.left,
            width: box.width,
            maxHeight: box.maxHeight,
          }}
        >
          <li>
            <button
              type="button"
              role="option"
              aria-selected={value === ""}
              className={`block w-full px-3.5 py-2 text-left text-sm ${value === "" ? "bg-violet text-white" : "text-heading hover:bg-paper"}`}
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
            >
              Select time
            </button>
          </li>
          {options.map((opt) => (
            <li key={opt.value}>
              <button
                type="button"
                role="option"
                aria-selected={value === opt.value}
                className={`block w-full px-3.5 py-2 text-left text-sm ${value === opt.value ? "bg-violet text-white" : "text-heading hover:bg-paper"}`}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                {opt.label}
              </button>
            </li>
          ))}
        </ul>,
        document.body,
      )}
    </span>
  );
}

export function OvertimeTimeFields({
  workDate,
  people,
  holidays = [],
  timeFrom,
  timeTo,
  onChange,
  disabled = false,
  idPrefix = "ot",
}: {
  workDate: string;
  people: OvertimePersonSchedule[];
  holidays?: string[];
  timeFrom: string;
  timeTo: string;
  onChange: (nextFrom: string, nextTo: string) => void;
  disabled?: boolean;
  idPrefix?: string;
}) {
  const spec = useMemo(
    () => overtimeWindowSpec(workDate, people, holidays),
    [workDate, people, holidays],
  );
  const fromOptions = useMemo(() => overtimeFromOptions(spec), [spec]);
  const toOptions = useMemo(() => overtimeToOptions(spec, timeFrom), [spec, timeFrom]);

  // Clear selections that no longer fit when employee(s) or date change
  useEffect(() => {
    const validFrom = !timeFrom || fromOptions.some((opt) => opt.value === timeFrom);
    if (!validFrom) {
      onChange("", "");
      return;
    }
    if (timeTo && !toOptions.some((opt) => opt.value === timeTo)) {
      onChange(timeFrom, "");
    }
  }, [fromOptions, toOptions, timeFrom, timeTo, onChange]);

  const totalLabel = overtimeHoursLabel(timeFrom, timeTo);
  const maxLabel = `Up to ${formatHoursCount(spec.maxHours)} available`;

  function handleFromChange(nextFrom: string) {
    const nextToOptions = overtimeToOptions(spec, nextFrom);
    const keepTo = timeTo && nextToOptions.some((opt) => opt.value === timeTo) ? timeTo : "";
    onChange(nextFrom, keepTo);
  }

  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        <label htmlFor={`${idPrefix}-from`} className="block text-sm font-medium text-heading">
          From
          <TimeSelect
            id={`${idPrefix}-from`}
            value={timeFrom}
            options={fromOptions}
            disabled={disabled}
            onChange={handleFromChange}
          />
        </label>
        <label htmlFor={`${idPrefix}-to`} className="block text-sm font-medium text-heading">
          To
          <TimeSelect
            id={`${idPrefix}-to`}
            value={timeTo}
            options={toOptions}
            disabled={disabled || !timeFrom}
            onChange={(nextTo) => onChange(timeFrom, nextTo)}
          />
        </label>
      </div>
      <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
        {totalLabel ? (
          <>
            <span className="font-semibold text-heading">{totalLabel}</span>
            <span aria-hidden>·</span>
            <span>{maxLabel}</span>
          </>
        ) : (
          <span>{maxLabel}</span>
        )}
      </p>
    </div>
  );
}
