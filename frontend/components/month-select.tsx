"use client";

import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { formatMonth, formatMonthName } from "@/lib/format";

function FieldSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <label className="flex items-center gap-3 text-sm text-muted">
      {label}
      <span className="relative inline-flex items-center">
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="cursor-pointer appearance-none rounded-full border border-line bg-white py-2 pr-9 pl-4 text-sm font-medium text-heading focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
        >
          {children}
        </select>
        <ChevronDown className="pointer-events-none absolute right-3 size-4 text-violet" aria-hidden />
      </span>
    </label>
  );
}

export function MonthSelect({
  months,
  value,
  onChange,
}: {
  months: string[];
  value: string;
  onChange: (month: string) => void;
}) {
  return (
    <FieldSelect label="Month" value={value} onChange={onChange}>
      {months.map((m) => (
        <option key={m} value={m}>
          {formatMonth(m)}
        </option>
      ))}
    </FieldSelect>
  );
}

/** Year and month, limited to periods that already have payroll data. */
export function YearMonthSelect({
  months,
  value,
  onChange,
}: {
  months: string[];
  value: string;
  onChange: (month: string) => void;
}) {
  const years = [...new Set(months.map((month) => month.slice(0, 4)))];
  const year = value.slice(0, 4);
  const monthsInYear = months.filter((month) => month.startsWith(`${year}-`));

  function changeYear(nextYear: string) {
    const nextMonth = months.find((month) => month.startsWith(`${nextYear}-`));
    if (nextMonth) onChange(nextMonth);
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      <FieldSelect label="Year" value={year} onChange={changeYear}>
        {years.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </FieldSelect>
      <FieldSelect label="Month" value={value} onChange={onChange}>
        {monthsInYear.map((month) => (
          <option key={month} value={month}>
            {formatMonthName(month)}
          </option>
        ))}
      </FieldSelect>
    </div>
  );
}
