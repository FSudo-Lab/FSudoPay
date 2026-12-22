"use client";

import { ChevronDown, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, Card, ErrorNote, LoadError, LoadingState, PageBanner } from "@/components/ui";
import { api, type AuditRecord } from "@/lib/api";
import { useRequireRole } from "@/lib/auth";
import { loadErrorMessage } from "@/lib/errors";
import { formatDateTime, formatPeso, formatTimeOfDay, formatWorkWeek, MANILA_TIME_ZONE } from "@/lib/format";

const PAGE_SIZE = 10;

const ACTIONS = [
  { value: "", label: "All actions" },
  { value: "employee.added", label: "Added an employee" },
  { value: "employee.updated", label: "Edited an employee" },
  { value: "employee.deleted", label: "Set an employee as inactive" },
  { value: "employee.restored", label: "Set an employee as active" },
  { value: "employee.role_changed", label: "Changed an account role" },
  { value: "payroll.paid", label: "Marked payroll as paid" },
  { value: "payroll.unpaid", label: "Marked payroll as unpaid" },
  { value: "payroll.total_changed", label: "Changed a payroll total" },
  { value: "attendance.time_out_corrected", label: "Corrected a time out" },
  { value: "attendance.time_out_reviewed", label: "Marked a time out reviewed" },
  { value: "salary.self_change_blocked", label: "Blocked own salary change" },
  { value: "settings.updated", label: "Changed company settings" },
  { value: "request.filed", label: "Filed a request" },
  { value: "request.cancelled", label: "Cancelled a request" },
  { value: "request.approved", label: "Approved a request" },
  { value: "request.rejected", label: "Rejected a request" },
  { value: "overtime.sent", label: "Sent overtime" },
  { value: "overtime.accepted", label: "Accepted overtime" },
  { value: "overtime.rejected", label: "Rejected overtime" },
];

const FIELD_LABELS: Record<string, string> = {
  name: "Name",
  position: "Position",
  department: "Department",
  email: "Email",
  per_day_fee: "Per day fee",
  work_days: "Work days",
  role: "Account role",
  status: "Status",
  inactive_reason: "Reason",
  inactive_notes: "Notes",
  month: "Month",
  paid: "Payroll",
  total_salary: "Total salary",
  ot_hourly_rate: "Overtime rate",
  holidays: "Holidays",
  company_name: "Company name",
  payday_frequency: "Payday schedule",
  payday_effective_from: "Payday start date",
  period: "Pay period",
  type: "Type",
  start_date: "Start date",
  end_date: "End date",
  reason: "Reason",
  decision_note: "Decision note",
  schedule: "Schedule",
  work_date: "Work date",
  hours: "Hours",
  time_from: "From",
  time_to: "To",
  day_length: "Length",
};

export default function AuditPage() {
  const { ready } = useRequireRole("admin");
  const [rows, setRows] = useState<AuditRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [listTick, setListTick] = useState(0);
  const [person, setPerson] = useState("");
  const [actorRole, setActorRole] = useState("");
  const [action, setAction] = useState("");
  const [day, setDay] = useState("");
  const [selected, setSelected] = useState<AuditRecord | null>(null);
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [person, actorRole, action, day]);

  useEffect(() => {
    if (!ready) return;
    let cancel = false;
    api
      .audit({ person: person.trim(), actor_role: actorRole, action, date: day })
      .then((items) => {
        if (cancel) return;
        setRows(items);
        setError(null);
      })
      .catch((e: unknown) => {
        if (!cancel) setError(loadErrorMessage(e, "the audit log"));
      })
      .finally(() => {
        if (!cancel) setLoaded(true);
      });
    return () => {
      cancel = true;
    };
  }, [ready, person, actorRole, action, day, listTick]);

  const filtering = Boolean(person.trim() || actorRole || action || day);
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const startIndex = (currentPage - 1) * PAGE_SIZE;
  const pageRows = rows.slice(startIndex, startIndex + PAGE_SIZE);
  const showingFrom = rows.length === 0 ? 0 : startIndex + 1;
  const showingTo = Math.min(startIndex + PAGE_SIZE, rows.length);
  const pageNumbers = visiblePages(currentPage, totalPages);

  return (
    <>
      <PageBanner art="reports" title="Audit log" subtitle="Who changed employees, pay, requests, and settings." />
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center">
        <div
          className="flex w-fit gap-1 rounded-full border border-line bg-white p-1 md:order-2"
          role="group"
          aria-label="Show activity from"
        >
          {(
            [
              ["", "All"],
              ["admin", "HR"],
              ["employee", "Employees"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={label}
              type="button"
              aria-pressed={actorRole === value}
              onClick={() => setActorRole(value)}
              className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ${
                actorRole === value ? "bg-navy text-white shadow-sm" : "text-muted hover:text-heading"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="relative block w-full md:order-1 md:w-52">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            value={person}
            onChange={(event) => setPerson(event.target.value)}
            placeholder="Search name"
            aria-label="Search by name"
            className="w-full rounded-full border border-line bg-white py-2 pr-4 pl-10 text-sm text-heading placeholder:text-muted/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
          />
        </span>
        <div className="grid grid-cols-2 gap-3 md:order-3 md:flex md:items-center md:gap-3">
          <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-heading md:flex-row md:items-center md:gap-3 md:text-sm md:font-normal md:text-muted">
            Action
            <span className="relative inline-flex w-full items-center md:w-auto">
              <select
                value={action}
                onChange={(event) => setAction(event.target.value)}
                aria-label="Filter by action"
                style={{ appearance: "none", WebkitAppearance: "none", MozAppearance: "none", backgroundImage: "none" }}
                className="w-full cursor-pointer appearance-none rounded-full border border-line bg-white py-2 pr-9 pl-3.5 text-sm font-medium text-heading focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50 md:max-w-56 md:pl-4"
              >
                {ACTIONS.map((item) => (
                  <option key={item.value || "all"} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 size-4 text-violet" aria-hidden />
            </span>
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-heading md:flex-row md:items-center md:gap-3 md:text-sm md:font-normal md:text-muted">
            Date
            <input
              type="date"
              value={day}
              onChange={(event) => setDay(event.target.value)}
              aria-label="Filter by date"
              className="w-full min-w-0 rounded-full border border-line bg-white px-3.5 py-2 text-sm text-heading focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50 md:w-auto md:px-4"
            />
          </label>
        </div>
      </div>
      {error && rows.length > 0 && (
        <div className="mb-6">
          <ErrorNote message={error} />
        </div>
      )}
      {!loaded ? (
        <LoadingState layout="table" label="Loading audit log" />
      ) : error && rows.length === 0 ? (
        <Card>
          <LoadError message={error} onRetry={() => setListTick((n) => n + 1)} />
        </Card>
      ) : (
        <Card className="overflow-hidden p-0!">
          <h2 className="px-4 pt-5 text-left text-lg font-bold text-heading sm:px-6 sm:pt-6 sm:text-xl">
            Activity <span className="ml-1 text-sm font-normal text-muted sm:text-base">({rows.length})</span>
          </h2>
          {rows.length === 0 ? (
            <p className="px-6 py-10 text-center text-sm text-muted">{filtering ? "No activity matches these filters." : "No activity yet."}</p>
          ) : (
            <>
              {/* Compact 3-column mobile layout — fits viewport without horizontal scrolling */}
              <div className="mt-3 px-3 pb-2 md:hidden">
                <div className="grid grid-cols-[minmax(0,1.05fr)_minmax(0,1.05fr)_minmax(0,1.15fr)] gap-2 rounded-xl bg-violet/10 px-3 py-2.5 text-[11px] font-semibold tracking-[0.06em] text-navy uppercase">
                  <span>When</span>
                  <span>Done by</span>
                  <span>What</span>
                </div>
                <div className="divide-y divide-line/70">
                  {pageRows.map((row) => {
                    const [datePart, timePart] = splitAuditDateTime(row.created_at);
                    return (
                      <button
                        key={row.id}
                        type="button"
                        onClick={() => setSelected(row)}
                        className="grid w-full grid-cols-[minmax(0,1.05fr)_minmax(0,1.05fr)_minmax(0,1.15fr)] gap-2 px-3 py-3 text-left transition-colors hover:bg-paper/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
                      >
                        <span className="min-w-0 text-xs leading-snug text-heading">
                          <span className="block whitespace-nowrap">{datePart}</span>
                          {timePart ? <span className="block text-muted">{timePart}</span> : null}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-xs leading-snug font-semibold break-words text-heading">
                            {row.actor_name}
                          </span>
                          <span
                            className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              row.actor_role === "admin" ? "bg-violet/10 text-violet" : "bg-paper text-muted"
                            }`}
                          >
                            {row.actor_role === "admin" ? "HR" : "Employee"}
                          </span>
                        </span>
                        <span className="min-w-0 text-xs leading-snug break-words text-heading">{row.summary}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Full desktop table */}
              <div className="mt-4 hidden overflow-x-auto md:block">
                <table className="w-full min-w-[44rem] text-left text-sm">
                  <thead>
                    <tr className="border-y border-line bg-violet/10 text-xs font-semibold tracking-[0.12em] text-navy uppercase">
                      <th className="px-6 py-4">When</th>
                      <th className="px-4 py-4">Done by</th>
                      <th className="px-4 py-4">What happened</th>
                      <th className="px-4 py-4">Employee</th>
                      <th className="px-6 py-4 text-center">Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((row) => (
                      <tr key={row.id} className="border-b border-line/70 last:border-0">
                        <td className="px-6 py-4 whitespace-nowrap text-heading">{formatDateTime(row.created_at)}</td>
                        <td className="px-4 py-4">
                          <span className="font-semibold text-heading">{row.actor_name}</span>
                          <span className={`ml-2 inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${row.actor_role === "admin" ? "bg-violet/10 text-violet" : "bg-paper text-muted"}`}>
                            {row.actor_role === "admin" ? "HR" : "Employee"}
                          </span>
                        </td>
                        <td className="px-4 py-4 text-heading">{row.summary}</td>
                        <td className="px-4 py-4 text-heading">{row.subject_name || "—"}</td>
                        <td className="px-6 py-4 text-center">
                          <Button variant="outline" onClick={() => setSelected(row)}>
                            View
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Pagination footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line/70 px-4 py-3.5 sm:px-6">
                <p className="text-xs text-muted">
                  Showing {showingFrom}–{showingTo} of {rows.length}
                </p>
                <nav aria-label="Audit log pages" className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Previous page"
                    disabled={currentPage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="grid size-8 place-items-center rounded-lg border border-line bg-white text-heading transition-colors hover:border-violet/40 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronLeft className="size-4" aria-hidden />
                  </button>
                  {pageNumbers.map((item, index) =>
                    item === "ellipsis" ? (
                      <span key={`ellipsis-${index}`} className="px-1 text-xs text-muted" aria-hidden>
                        …
                      </span>
                    ) : (
                      <button
                        key={item}
                        type="button"
                        aria-current={item === currentPage ? "page" : undefined}
                        onClick={() => setPage(item)}
                        className={`grid size-8 place-items-center rounded-lg text-xs font-semibold transition-colors ${
                          item === currentPage
                            ? "bg-navy text-white shadow-sm"
                            : "border border-line bg-white text-heading hover:border-violet/40"
                        }`}
                      >
                        {item}
                      </button>
                    ),
                  )}
                  <button
                    type="button"
                    aria-label="Next page"
                    disabled={currentPage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="grid size-8 place-items-center rounded-lg border border-line bg-white text-heading transition-colors hover:border-violet/40 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronRight className="size-4" aria-hidden />
                  </button>
                </nav>
              </div>
            </>
          )}
        </Card>
      )}
      {selected && <AuditDetail row={selected} onClose={() => setSelected(null)} />}
    </>
  );
}

function splitAuditDateTime(value: string | null | undefined): [string, string] {
  if (!value) return ["—", ""];
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return ["—", ""];
  const datePart = parsed.toLocaleDateString("en-PH", {
    timeZone: MANILA_TIME_ZONE,
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const timePart = parsed.toLocaleTimeString("en-PH", {
    timeZone: MANILA_TIME_ZONE,
    hour: "numeric",
    minute: "2-digit",
  });
  return [`${datePart},`, timePart];
}

function visiblePages(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 5) return Array.from({ length: total }, (_, i) => i + 1);
  if (current <= 3) return [1, 2, 3, 4, "ellipsis", total];
  if (current >= total - 2) return [1, "ellipsis", total - 3, total - 2, total - 1, total];
  return [1, "ellipsis", current - 1, current, current + 1, "ellipsis", total];
}

function AuditDetail({ row, onClose }: { row: AuditRecord; onClose: () => void }) {
  const label = ACTIONS.find((item) => item.value === row.action)?.label ?? row.action;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-navy/70 px-4 py-8 backdrop-blur-sm" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="audit-detail-title"
        className="w-full max-w-2xl rounded-3xl bg-white p-6 shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <p className="text-center text-sm font-medium text-violet">{label}</p>
        <h2 id="audit-detail-title" className="mt-1 text-center text-xl font-semibold text-heading">
          {row.summary}
        </h2>
        <p className="mt-2 text-center text-sm text-muted">
          {row.actor_name} · {row.actor_role === "admin" ? "HR" : "Employee"} · {formatDateTime(row.created_at)}
        </p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <ValueCard title="Before" value={row.before} />
          <ValueCard title="After" value={row.after} />
        </div>
        <div className="mt-6 flex justify-center">
          <Button onClick={onClose}>Close</Button>
        </div>
      </div>
    </div>
  );
}

function ValueCard({ title, value }: { title: string; value: Record<string, unknown> | null }) {
  const entries = value ? Object.entries(value) : [];
  return (
    <div className="rounded-2xl border border-line bg-paper/60 p-4">
      <h3 className="text-sm font-semibold text-heading">{title}</h3>
      {entries.length === 0 ? (
        <p className="mt-2 text-sm text-muted">None</p>
      ) : (
        <dl className="mt-3 space-y-2">
          {entries.map(([key, item]) => (
            <div key={key} className="flex items-start justify-between gap-3 text-sm">
              <dt className="text-muted">{FIELD_LABELS[key] ?? key}</dt>
              <dd className="text-right font-medium text-heading">{formatAuditValue(key, item)}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

function formatAuditValue(key: string, value: unknown): string {
  if (value == null || value === "") return "—";
  if (key === "role") {
    if (value === "admin") return "HR";
    if (value === "employee") return "Employee";
  }
  if (key === "paid") return value ? "Paid" : "Unpaid";
  if (key === "status") return String(value).replaceAll("-", " ");
  if ((key === "per_day_fee" || key === "total_salary" || key === "ot_hourly_rate") && typeof value === "number") {
    return formatPeso(value);
  }
  if (key === "work_days" && Array.isArray(value)) return formatWorkWeek(value.filter((day) => typeof day === "number"));
  if (key === "holidays" && Array.isArray(value)) return value.length ? value.map(String).join(", ") : "None";
  if ((key === "time_from" || key === "time_to") && typeof value === "string") {
    return formatTimeOfDay(value);
  }
  if (key === "day_length" && typeof value === "string") {
    if (value === "half") return "Half day";
    if (value === "whole") return "Whole day";
  }
  if (key === "schedule" && Array.isArray(value)) {
    return value
      .map((item) => {
        if (!item || typeof item !== "object") return String(item);
        const slot = item as { work_date?: string; time_from?: string; time_to?: string; period?: string };
        const period = slot.period === "morning" ? "Morning" : slot.period === "afternoon" ? "Afternoon" : "";
        const range = period || (slot.time_from && slot.time_to ? `${formatTimeOfDay(slot.time_from)} to ${formatTimeOfDay(slot.time_to)}` : "");
        return slot.work_date && range ? `${slot.work_date}: ${range}` : range || String(slot.work_date || "");
      })
      .filter(Boolean)
      .join(", ") || "—";
  }
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}
