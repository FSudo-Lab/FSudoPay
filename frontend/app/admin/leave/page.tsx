"use client";

import { ChevronDown, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button, Card, ErrorNote, LoadingState, PageBanner } from "@/components/ui";
import { api, ApiError, notifyNotificationsChanged, type Employee, type LeaveRecord } from "@/lib/api";
import { useRequireRole } from "@/lib/auth";

const TYPES = [
  { value: "vacation", label: "Vacation" },
  { value: "sick", label: "Sick" },
  { value: "emergency", label: "Emergency" },
] as const;

export default function LeaveManagement() {
  const { ready } = useRequireRole("admin");
  const [leaves, setLeaves] = useState<LeaveRecord[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [selected, setSelected] = useState<LeaveRecord | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [message, setMessage] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!ready) return;
    Promise.all([api.leaves(), api.employees()])
      .then(([rows, people]) => {
        setLeaves(rows);
        setEmployees(people);
      })
      .catch((e: ApiError) => setError(e.message))
      .finally(() => setLoading(false));
  }, [ready]);

  const visible = useMemo(() => {
    const rows = statusFilter === "all" ? leaves : leaves.filter((row) => row.status === statusFilter);
    return [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at) || a.name.localeCompare(b.name));
  }, [leaves, statusFilter]);

  function openDetails(row: LeaveRecord) {
    setSelected(row);
    setRejecting(false);
    setMessage("");
    setError(null);
  }

  function closeDetails() {
    setSelected(null);
    setRejecting(false);
    setMessage("");
  }

  async function decide(status: "approved" | "rejected") {
    if (!selected) return;
    const note = message.trim();
    if (status === "rejected" && !note) {
      setRejecting(true);
      setError("Enter why this leave is rejected.");
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const updated = await api.setLeaveStatus(selected.id, status, note);
      setLeaves((current) => current.map((row) => (row.id === updated.id ? updated : row)));
      setError(null);
      setNotice(`${updated.name}'s leave was ${status}.`);
      notifyNotificationsChanged();
      closeDetails();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not update the leave.");
    } finally {
      setBusy(false);
    }
  }

  const person = employees.find((employee) => employee.id === selected?.employee_id);

  return (
    <>
      <PageBanner art="leave" title="Leave management" subtitle="Review each request, then approve or reject it." />
      <div className="space-y-6">
        {error && !selected && <ErrorNote message={error} />}
        {loading ? <LoadingState layout="table" label="Loading leave" /> : <>
        {notice && (
          <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            {notice}
          </p>
        )}

        <div className="flex justify-start">
          <label className="flex items-center gap-3 text-sm text-muted">
            Status:
            <span className="relative inline-flex items-center">
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                className="cursor-pointer appearance-none rounded-full border border-line bg-white py-2 pr-9 pl-4 text-sm font-medium text-heading focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
              >
                <option value="all">All</option>
                <option value="pending">Pending</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 size-4 text-violet" aria-hidden />
            </span>
          </label>
        </div>

        <Card className="overflow-hidden p-0">
          {visible.length === 0 ? (
            <p className="px-6 py-6 text-sm text-muted">No leave records yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-176 text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-xs font-semibold tracking-[0.12em] text-muted uppercase">
                    <th className="px-6 py-4">Employee</th>
                    <th className="px-4 py-4">Type</th>
                    <th className="px-4 py-4">Dates</th>
                    <th className="py-4 pl-4 pr-14 text-right">Days</th>
                    <th className="py-4 pl-14 pr-4">Status</th>
                    <th className="px-6 py-4 text-center">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((row) => (
                    <tr key={row.id} className="border-b border-line/70 last:border-0">
                      <td className="px-6 py-4 font-semibold text-heading">{row.name}</td>
                      <td className="px-4 py-4 text-heading">{labelFor(row.type)}</td>
                      <td className="px-4 py-4 text-heading">
                        {formatLeaveDate(row.start_date)} – {formatLeaveDate(row.end_date)}
                      </td>
                      <td className="py-4 pl-4 pr-14 text-right font-semibold text-heading tabular-nums">{leaveDays(row.start_date, row.end_date)}</td>
                      <td className="py-4 pl-14 pr-4">
                        <StatusPill status={row.status} />
                      </td>
                      <td className="px-6 py-4 text-center">
                        <Button variant="outline" onClick={() => openDetails(row)}>
                          View details
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        </>}
      </div>

      {selected && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/70 px-4 py-8 backdrop-blur-sm" onClick={closeDetails}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="leave-title"
            className="w-full max-w-lg rounded-2xl border border-line bg-white p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="leave-title" className="text-lg font-semibold text-heading">
                  {selected.name}
                </h2>
                <p className="text-sm text-muted">{labelFor(selected.type)} leave</p>
              </div>
              <button type="button" className="rounded-full p-1 text-muted hover:text-violet" aria-label="Close details" onClick={closeDetails}>
                <X className="size-5" />
              </button>
            </div>

            <dl className="mt-5 space-y-3 text-sm">
              <Detail label="Position" value={person?.position || "—"} />
              <Detail label="Filed" value={formatFiled(selected.created_at)} />
              <Detail label="When" value={`${formatLeaveDate(selected.start_date)} – ${formatLeaveDate(selected.end_date)}`} />
              <Detail label="Days" value={String(leaveDays(selected.start_date, selected.end_date))} />
              <Detail label="Reason" value={selected.note || "No reason given"} />
              <Detail label="Status" value={selected.status[0].toUpperCase() + selected.status.slice(1)} />
              {selected.status !== "pending" && (
                <Detail label="HR message" value={selected.decision_note || "No message"} />
              )}
            </dl>

            {selected.status === "pending" && (
              <div className="mt-5 space-y-3">
                {error && <ErrorNote message={error} />}
                <label className="block text-sm font-medium text-heading">
                  {rejecting ? "Reason for rejection" : "HR message"}
                  {!rejecting && <span className="font-normal text-muted"> (optional)</span>}
                  <textarea
                    value={message}
                    onChange={(event) => setMessage(event.target.value)}
                    rows={3}
                    placeholder={rejecting ? "Why is this leave rejected?" : "Optional message"}
                    className="mt-1.5 w-full rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-normal text-heading focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
                  />
                </label>
                <div className="flex justify-end gap-2">
                  {rejecting ? (
                    <>
                      <Button variant="outline" disabled={busy} onClick={() => setRejecting(false)}>
                        Back
                      </Button>
                      <Button disabled={busy} onClick={() => decide("rejected")}>
                        {busy ? "Saving…" : "Confirm reject"}
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button variant="outline" disabled={busy} onClick={() => setRejecting(true)}>
                        Reject
                      </Button>
                      <Button disabled={busy} onClick={() => decide("approved")}>
                        {busy ? "Saving…" : "Approve"}
                      </Button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border border-line bg-paper/70 px-3 py-2.5">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right font-medium text-heading">{value}</dd>
    </div>
  );
}

function labelFor(type: string) {
  return TYPES.find((item) => item.value === type)?.label ?? type;
}

function formatFiled(iso: string) {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatLeaveDate(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
}

function leaveDays(start: string, end: string) {
  const [startYear, startMonth, startDay] = start.split("-").map(Number);
  const [endYear, endMonth, endDay] = end.split("-").map(Number);
  const from = new Date(startYear, startMonth - 1, startDay);
  const to = new Date(endYear, endMonth - 1, endDay);
  return Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1;
}

function StatusPill({ status }: { status: string }) {
  const styles =
    status === "approved"
      ? "bg-emerald-50 text-emerald-700"
      : status === "rejected"
        ? "bg-red-50 text-red-600"
        : "bg-amber-50 text-amber-700";
  return <span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${styles}`}>{status}</span>;
}
