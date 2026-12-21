"use client";

import { ChevronDown, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, Card, ErrorNote, LoadError, LoadingState, PageBanner } from "@/components/ui";
import { api, type AuditRecord } from "@/lib/api";
import { useRequireRole } from "@/lib/auth";
import { loadErrorMessage } from "@/lib/errors";
import { formatDateTime, formatPeso, formatTimeOfDay, formatWorkWeek } from "@/lib/format";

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

  return (
    <>
      <PageBanner art="reports" title="Audit log" subtitle="Who changed employees, pay, requests, and settings." />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <span className="relative block">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            value={person}
            onChange={(event) => setPerson(event.target.value)}
            placeholder="Search name"
            aria-label="Search by name"
            className="w-full rounded-full border border-line bg-white py-2 pr-4 pl-9 text-sm text-heading placeholder:text-muted/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50 sm:w-52"
          />
        </span>
        <div className="flex gap-1 rounded-full border border-line bg-white p-1" role="group" aria-label="Show activity from">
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
        <label className="flex items-center gap-3 text-sm text-muted">
          Action
          <span className="relative inline-flex items-center">
            <select
              value={action}
              onChange={(event) => setAction(event.target.value)}
              aria-label="Filter by action"
              className="max-w-56 cursor-pointer appearance-none rounded-full border border-line bg-white py-2 pr-9 pl-4 text-sm font-medium text-heading focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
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
        <label className="flex items-center gap-3 text-sm text-muted">
          Date
          <input
            type="date"
            value={day}
            onChange={(event) => setDay(event.target.value)}
            aria-label="Filter by date"
            className="rounded-full border border-line bg-white px-4 py-2 text-sm text-heading focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
          />
        </label>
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
        <Card className="overflow-hidden p-0">
          <h2 className="px-6 pt-6 text-center text-xl font-semibold text-heading">
            Activity <span className="ml-1 text-base font-normal text-muted">({rows.length})</span>
          </h2>
          {rows.length === 0 ? (
            <p className="px-6 py-10 text-center text-sm text-muted">{filtering ? "No activity matches these filters." : "No activity yet."}</p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[44rem] text-left text-sm">
                <thead>
                  <tr className="border-y border-line text-xs font-semibold tracking-[0.12em] text-muted uppercase">
                    <th className="px-6 py-4">When</th>
                    <th className="px-4 py-4">Done by</th>
                    <th className="px-4 py-4">What happened</th>
                    <th className="px-4 py-4">Employee</th>
                    <th className="px-6 py-4 text-center">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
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
          )}
        </Card>
      )}
      {selected && <AuditDetail row={selected} onClose={() => setSelected(null)} />}
    </>
  );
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
        const slot = item as { work_date?: string; time_from?: string; time_to?: string };
        const range = slot.time_from && slot.time_to ? `${formatTimeOfDay(slot.time_from)} to ${formatTimeOfDay(slot.time_to)}` : "";
        return slot.work_date && range ? `${slot.work_date}: ${range}` : range || String(slot.work_date || "");
      })
      .filter(Boolean)
      .join(", ") || "—";
  }
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}
