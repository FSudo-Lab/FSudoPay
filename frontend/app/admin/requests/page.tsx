"use client";

import { ChevronDown, Clock, Loader2, Search, Send, X } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Button, Card, ErrorNote, HolidayPayBadge, LoadError, LoadingState, PageBanner, PhoneFacts, PhoneRecord, PhoneRecords } from "@/components/ui";
import { formatOvertimeWindow, overtimeHoursLabel, OvertimeTimeFields } from "@/components/overtime-time-fields";
import { api, notifyNotificationsChanged, type Employee, type EmployeeRequestRecord, type HrOvertimeRecord } from "@/lib/api";
import { errorMessage, loadErrorMessage } from "@/lib/errors";
import { useAuth, useRequireRole } from "@/lib/auth";
import { formatDateTime, formatTimeOfDay, halfDayPeriodLabel, manilaIsoDate } from "@/lib/format";

const TYPES = [
  { value: "leave", label: "Leave" },
  { value: "overtime", label: "Overtime" },
  { value: "half-day", label: "Half Day" },
] as const;

export default function EmployeeRequests() {
  const { ready } = useRequireRole("admin");
  const { user } = useAuth();
  // HR with an employee record can receive overtime from another HR user.
  const ownEmployeeId = user?.employee_id ?? null;
  const [tab, setTab] = useState<"from-employee" | "mine" | "for-me">("from-employee");
  const [requests, setRequests] = useState<EmployeeRequestRecord[]>([]);
  const [sent, setSent] = useState<HrOvertimeRecord[]>([]);
  const [selectedSent, setSelectedSent] = useState<HrOvertimeRecord | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [selected, setSelected] = useState<EmployeeRequestRecord | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [confirmingApprove, setConfirmingApprove] = useState(false);
  const [savingDecision, setSavingDecision] = useState<"approved" | "rejected" | null>(null);
  const [decisionResult, setDecisionResult] = useState<{ status: "approved" | "rejected"; name: string } | null>(null);
  const [message, setMessage] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [nameQuery, setNameQuery] = useState("");
  const [jobFilter, setJobFilter] = useState("all");
  const [sentQuery, setSentQuery] = useState("");
  const [sentJob, setSentJob] = useState("all");
  const [sentStatus, setSentStatus] = useState("all");
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState<string | null>(null);
  const [sentError, setSentError] = useState<string | null>(null);
  const [listTick, setListTick] = useState(0);
  const [loading, setLoading] = useState(true);
  const [otOpen, setOtOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [otDate, setOtDate] = useState("");
  const [otFrom, setOtFrom] = useState("");
  const [otTo, setOtTo] = useState("");
  const [otReason, setOtReason] = useState("");
  const [otReasonError, setOtReasonError] = useState("");
  const [otPickError, setOtPickError] = useState<string | null>(null);
  const [otQuery, setOtQuery] = useState("");
  const [otPosition, setOtPosition] = useState("all");
  const [otDialog, setOtDialog] = useState<null | "confirm" | "duplicate">(null);
  const [otSending, setOtSending] = useState(false);
  const [otSent, setOtSent] = useState(false);
  const [otTargets, setOtTargets] = useState<Employee[]>([]);
  const [otSkipped, setOtSkipped] = useState(0);
  const [holidays, setHolidays] = useState<string[]>([]);
  const otHoliday = otDate !== "" && holidays.includes(otDate);

  useEffect(() => {
    if (!ready) return;
    let active = true;
    api
      .settings()
      .then((settings) => active && setHolidays(settings.holidays))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [ready]);

  useEffect(() => {
    if (!ready) return;
    let active = true;
    setSentError(null);
    Promise.all([
      api.requests(),
      api.employees(),
      api.hrOvertime().catch((e: unknown) => {
        if (active) setSentError(loadErrorMessage(e, "overtime requests"));
        return [] as HrOvertimeRecord[];
      }),
    ])
      .then(([rows, people, overtime]) => {
        if (!active) return;
        setRequests(rows);
        setEmployees(people);
        setSent(overtime);
        setLoadFailed(null);
      })
      .catch((e: unknown) => {
        if (active) setLoadFailed(loadErrorMessage(e, "requests"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [ready, listTick]);

  const jobs = useMemo(
    () => [...new Set(employees.map((employee) => employee.position))].sort((a, b) => a.localeCompare(b)),
    [employees],
  );
  const overtimeChoices = useMemo(() => {
    const needle = otQuery.trim().toLowerCase();
    return [...employees]
      .filter((employee) => employee.id !== ownEmployeeId)
      .filter((employee) => otPosition === "all" || employee.position === otPosition)
      .filter((employee) => !needle || employee.name.toLowerCase().includes(needle))
      .sort((a, b) => a.position.localeCompare(b.position) || a.name.localeCompare(b.name));
  }, [employees, otQuery, otPosition, ownEmployeeId]);

  const positionByEmployee = useMemo(
    () => new Map(employees.map((employee) => [employee.id, employee.position])),
    [employees],
  );
  const visible = useMemo(() => {
    const needle = nameQuery.trim().toLowerCase();
    const rows = requests.filter((row) => {
      if (statusFilter !== "all" && row.status !== statusFilter) return false;
      if (needle && !row.name.toLowerCase().includes(needle)) return false;
      if (jobFilter !== "all" && positionByEmployee.get(row.employee_id) !== jobFilter) return false;
      return true;
    });
    return [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at) || a.name.localeCompare(b.name));
  }, [requests, statusFilter, nameQuery, jobFilter, positionByEmployee]);
  const visibleSent = useMemo(() => {
    const needle = sentQuery.trim().toLowerCase();
    const rows = sent.filter((row) => {
      if (sentStatus !== "all" && row.status !== sentStatus) return false;
      if (needle && !(row.name || "").toLowerCase().includes(needle)) return false;
      if (sentJob !== "all" && positionByEmployee.get(row.employee_id) !== sentJob) return false;
      return true;
    });
    return [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at) || (a.name || "").localeCompare(b.name || ""));
  }, [sent, sentStatus, sentQuery, sentJob, positionByEmployee]);

  function openDetails(row: EmployeeRequestRecord) {
    setSelected(row);
    setRejecting(false);
    setMessage("");
    setError(null);
  }

  function closeDetails() {
    setSelected(null);
    setRejecting(false);
    setConfirmingApprove(false);
    setMessage("");
  }

  async function finishDecision(status: "approved" | "rejected") {
    if (!selected || savingDecision) return;
    const note = message.trim();
    if (status === "rejected" && !note) {
      setRejecting(true);
      setError("Enter why this request is rejected.");
      return;
    }
    setConfirmingApprove(false);
    setSavingDecision(status);
    const started = Date.now();
    try {
      const updated = await api.setRequestStatus(selected.id, status, note);
      const wait = 700 - (Date.now() - started);
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      setRequests((current) => current.map((row) => (row.id === updated.id ? updated : row)));
      setError(null);
      notifyNotificationsChanged();
      setSavingDecision(null);
      setDecisionResult({ status, name: updated.name });
      window.setTimeout(() => {
        setDecisionResult(null);
        closeDetails();
      }, 1600);
    } catch (e) {
      const wait = 700 - (Date.now() - started);
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      setSavingDecision(null);
      setError(errorMessage(e, "Could not update the request."));
    }
  }

  function openOvertime() {
    setOtPickError(null);
    setOtQuery("");
    setOtPosition("all");
    setOtOpen(true);
  }

  function askOvertime(event: FormEvent) {
    event.preventDefault();
    const reason = otReason.trim();
    if (selectedIds.length === 0) {
      setOtPickError("Select at least one employee.");
      return;
    }
    if (!otDate || otDate < todayIso()) {
      setOtPickError("Choose today or a later day.");
      return;
    }
    if (!otFrom || !otTo) {
      setOtPickError("Choose both a From time and a To time.");
      return;
    }
    if (!reason) {
      setOtReasonError("Reason is required.");
      setOtPickError(null);
      return;
    }
    setOtReasonError("");
    setOtPickError(null);
    const chosen = employees.filter((employee) => selectedIds.includes(employee.id));
    const alreadySent = (employeeId: string) => sent.some((row) => row.employee_id === employeeId && row.work_date === otDate);
    const skipped = chosen.filter((employee) => alreadySent(employee.id));
    const fresh = chosen.filter((employee) => !alreadySent(employee.id));
    setOtSkipped(skipped.length);
    setOtTargets(fresh.length > 0 ? fresh : skipped);
    setOtDialog(fresh.length > 0 ? "confirm" : "duplicate");
  }

  async function sendOvertime() {
    if (otSending) return;
    setOtDialog(null);
    setOtSending(true);
    setOtPickError(null);
    const started = Date.now();
    try {
      const result = await api.sendHrOvertime({
        employee_ids: otTargets.map((employee) => employee.id),
        work_date: otDate,
        time_from: otFrom,
        time_to: otTo,
        reason: otReason.trim(),
      });
      const wait = 700 - (Date.now() - started);
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      setSent((current) => {
        const ids = new Set(result.created.map((row) => row.id));
        return [...result.created, ...current.filter((row) => !ids.has(row.id))].sort((a, b) => b.created_at.localeCompare(a.created_at));
      });
      notifyNotificationsChanged();
      setOtSending(false);
      setOtSent(true);
      window.setTimeout(() => {
        setOtSent(false);
        closeOvertimeSent();
      }, 1600);
    } catch (e) {
      const wait = 700 - (Date.now() - started);
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      setOtSending(false);
      setOtPickError(errorMessage(e, "Could not send the request."));
    }
  }

  function closeOvertimeSent() {
    setOtDialog(null);
    setOtOpen(false);
    setOtDate("");
    setOtFrom("");
    setOtTo("");
    setOtReason("");
    setOtReasonError("");
    setOtPickError(null);
    setSelectedIds([]);
    setOtTargets([]);
    setOtSkipped(0);
    setOtQuery("");
    setOtPosition("all");
  }

  const person = employees.find((employee) => employee.id === selected?.employee_id);

  return (
    <>
      <PageBanner art="requests" title="Requests" subtitle="Review requests from employees, and send overtime requests." />
      <div className="mb-6 flex w-full gap-1 rounded-2xl border border-line bg-white p-1 sm:w-fit">
        {([
          ["from-employee", "From employee"],
          ["mine", "My request"],
          ...(ownEmployeeId ? ([["for-me", "Sent to me"]] as const) : []),
        ] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            className={`flex-1 rounded-xl px-3 py-2 text-sm font-semibold transition sm:flex-none sm:px-5 ${
              tab === value ? "bg-navy text-white shadow" : "text-muted hover:text-heading"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="space-y-6">
        {error && !selected && <ErrorNote message={error} />}
        {loading ? <LoadingState layout="table" label="Loading requests" /> : loadFailed ? (
          <Card>
            <LoadError message={loadFailed} onRetry={() => setListTick((n) => n + 1)} />
          </Card>
        ) : <>
        {tab === "for-me" && ownEmployeeId && <OvertimeSentToMe />}
        {tab === "mine" && (
          <div className="space-y-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
              <Button type="button" className="w-full sm:w-auto" onClick={openOvertime}>
                <Clock className="size-4" />
                Request overtime
              </Button>
              <span className="relative block w-full sm:w-52">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
                <input
                  value={sentQuery}
                  onChange={(event) => setSentQuery(event.target.value)}
                  placeholder="Search name"
                  aria-label="Search sent requests by name"
                  className="w-full rounded-full border border-line bg-white py-2 pr-4 pl-9 text-sm text-heading placeholder:text-muted/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
                />
              </span>
              <label className="flex w-full items-center gap-3 text-sm text-muted sm:w-auto">
                Position
                <span className="relative inline-flex min-w-0 flex-1 items-center sm:flex-none">
                  <select
                    value={jobs.includes(sentJob) ? sentJob : "all"}
                    onChange={(event) => setSentJob(event.target.value)}
                    aria-label="Filter sent requests by position"
                    className="w-full cursor-pointer appearance-none rounded-full border border-line bg-white py-2 pr-9 pl-4 text-sm font-medium text-heading focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
                  >
                    <option value="all">All positions</option>
                    {jobs.map((job) => (
                      <option key={job} value={job}>{job}</option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 size-4 text-violet" aria-hidden />
                </span>
              </label>
              <label className="flex w-full items-center gap-3 text-sm text-muted sm:w-auto">
                Status
                <span className="relative inline-flex min-w-0 flex-1 items-center sm:flex-none">
                  <select
                    value={sentStatus}
                    onChange={(event) => setSentStatus(event.target.value)}
                    aria-label="Filter sent requests by status"
                    className="w-full cursor-pointer appearance-none rounded-full border border-line bg-white py-2 pr-9 pl-4 text-sm font-medium text-heading focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
                  >
                    <option value="all">All</option>
                    <option value="pending">Pending</option>
                    <option value="accepted">Accepted</option>
                    <option value="rejected">Rejected</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 size-4 text-violet" aria-hidden />
                </span>
              </label>
            </div>
            <Card className="overflow-hidden p-0">
              <h2 className="px-6 pt-6 text-xl font-semibold text-heading">
                My requests <span className="ml-1 text-base font-normal text-muted">({sent.length})</span>
              </h2>
              {sentError ? (
                <LoadError message={sentError} onRetry={() => setListTick((n) => n + 1)} />
              ) : visibleSent.length === 0 ? (
                <p className="px-6 py-6 text-sm text-muted">
                  {sent.length === 0 ? "No overtime requests sent yet." : "No requests match this search."}
                </p>
              ) : (
                <>
                <PhoneRecords>
                  {visibleSent.map((row) => (
                    <PhoneRecord
                      key={row.id}
                      title={row.name || "Employee"}
                      detail="Overtime"
                      badge={<span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${overtimeStatusClass(row.status)}`}>{overtimeStatusLabel(row.status)}</span>}
                    >
                      <PhoneFacts
                        items={[
                          {
                            label: "Date",
                            value: (
                              <span className="flex flex-wrap items-center gap-1.5">
                                {formatRequestDate(row.work_date)}
                                {row.holiday && <HolidayPayBadge />}
                              </span>
                            ),
                          },
                          { label: "Hours", value: formatOvertimeWindow(row) },
                        ]}
                      />
                      <Button variant="outline" className="mt-3 w-full" onClick={() => setSelectedSent(row)}>View details</Button>
                    </PhoneRecord>
                  ))}
                </PhoneRecords>
                <div className="mt-4 hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[44rem] text-left text-sm">
                    <thead>
                      <tr className="border-y border-line text-xs font-semibold tracking-[0.12em] text-muted uppercase">
                        <th className="px-6 py-4">Employee</th>
                        <th className="px-4 py-4">Type</th>
                        <th className="px-4 py-4">Date</th>
                        <th className="px-4 py-4">Hours</th>
                        <th className="px-4 py-4">Status</th>
                        <th className="px-6 py-4 text-center">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleSent.map((row) => (
                        <tr key={row.id} className="border-b border-line/70 last:border-0">
                          <td className="px-6 py-4 font-semibold text-heading">{row.name || "Employee"}</td>
                          <td className="px-4 py-4 text-heading">Overtime</td>
                          <td className="px-4 py-4 text-heading">
                            <span className="inline-flex flex-wrap items-center gap-1.5">
                              {formatRequestDate(row.work_date)}
                              {row.holiday && <HolidayPayBadge />}
                            </span>
                          </td>
                          <td className="px-4 py-4 text-heading">{formatOvertimeWindow(row)}</td>
                          <td className="px-4 py-4">
                            <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${overtimeStatusClass(row.status)}`}>
                              {overtimeStatusLabel(row.status)}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-center">
                            <Button variant="outline" onClick={() => setSelectedSent(row)}>View details</Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                </>
              )}
            </Card>
          </div>
        )}

        {tab === "from-employee" && <>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <span className="relative block w-full sm:w-52">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <input
              value={nameQuery}
              onChange={(event) => setNameQuery(event.target.value)}
              placeholder="Search name"
              aria-label="Search by name"
              className="w-full rounded-full border border-line bg-white py-2 pr-4 pl-9 text-sm text-heading placeholder:text-muted/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
            />
          </span>
          <label className="flex w-full items-center gap-3 text-sm text-muted sm:w-auto">
            Position
            <span className="relative inline-flex min-w-0 flex-1 items-center sm:flex-none">
              <select
                value={jobs.includes(jobFilter) ? jobFilter : "all"}
                onChange={(event) => setJobFilter(event.target.value)}
                aria-label="Filter by position"
                className="w-full cursor-pointer appearance-none rounded-full border border-line bg-white py-2 pr-9 pl-4 text-sm font-medium text-heading focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
              >
                <option value="all">All positions</option>
                {jobs.map((job) => (
                  <option key={job} value={job}>{job}</option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 size-4 text-violet" aria-hidden />
            </span>
          </label>
          <label className="flex w-full items-center gap-3 text-sm text-muted sm:w-auto">
            Status
            <span className="relative inline-flex min-w-0 flex-1 items-center sm:flex-none">
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                aria-label="Filter by status"
                className="w-full cursor-pointer appearance-none rounded-full border border-line bg-white py-2 pr-9 pl-4 text-sm font-medium text-heading focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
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
            <p className="px-6 py-6 text-sm text-muted">
              {requests.length === 0 ? "No requests yet." : "No requests match this search."}
            </p>
          ) : (
            <>
            <PhoneRecords>
              {visible.map((row) => (
                <PhoneRecord
                  key={row.id}
                  title={row.name}
                  detail={labelFor(row.type)}
                  badge={<StatusPill status={row.status} />}
                  highlight={row.status === "pending"}
                >
                  <PhoneFacts
                    items={[
                      { label: "Dates", value: `${formatRequestDate(row.start_date)} – ${formatRequestDate(row.end_date)}` },
                      { label: "Days", value: requestDays(row.start_date, row.end_date) },
                    ]}
                  />
                  <Button variant="outline" className="mt-3 w-full" onClick={() => openDetails(row)}>
                    View details
                  </Button>
                </PhoneRecord>
              ))}
            </PhoneRecords>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[44rem] text-left text-sm">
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
                    <tr
                      key={row.id}
                      className={`border-b border-line/70 last:border-0 ${
                        row.status === "pending" ? "bg-violet/10" : ""
                      }`}
                    >
                      <td className="px-6 py-4 font-semibold text-heading">{row.name}</td>
                      <td className="px-4 py-4 text-heading">{labelFor(row.type)}</td>
                      <td className="px-4 py-4 text-heading">
                        {formatRequestDate(row.start_date)} – {formatRequestDate(row.end_date)}
                      </td>
                      <td className="py-4 pl-4 pr-14 text-right font-semibold text-heading tabular-nums">{requestDays(row.start_date, row.end_date)}</td>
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
            </>
          )}
        </Card>
        </>}
        </>}
      </div>

      {otOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/70 px-4 backdrop-blur-sm" onClick={() => setOtOpen(false)}>
          <form
            noValidate
            onSubmit={askOvertime}
            role="dialog"
            aria-modal="true"
            aria-labelledby="overtime-request-title"
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-line bg-white p-6 shadow-xl [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="relative">
              <button type="button" className="absolute top-0 right-0 rounded-full p-1 text-muted hover:text-violet" aria-label="Close" onClick={() => setOtOpen(false)}>
                <X className="size-5" />
              </button>
              <h3 id="overtime-request-title" className="px-8 text-center text-xl font-bold text-heading">Request overtime</h3>
              <p className="mt-1 text-sm text-muted">Choose who should receive this request. You can select more than one.</p>
            </div>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
              <span className="relative block flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
                <input
                  value={otQuery}
                  onChange={(event) => setOtQuery(event.target.value)}
                  placeholder="Search names..."
                  className="w-full rounded-xl border border-line bg-white py-2.5 pr-4 pl-9 text-sm text-heading placeholder:text-muted/70 focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
                />
              </span>
              <label className="relative block sm:w-52">
                <select
                  value={otPosition}
                  onChange={(event) => setOtPosition(event.target.value)}
                  className="w-full cursor-pointer appearance-none rounded-xl border border-line bg-white py-2.5 pr-10 pl-4 text-sm text-heading focus:outline-none focus:ring-2 focus:ring-violet/40"
                >
                  <option value="all">All positions</option>
                  {jobs.map((job) => (
                    <option key={job} value={job}>{job}</option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-violet" aria-hidden />
              </label>
            </div>
            <div className="mt-3 overflow-hidden rounded-2xl border border-line">
              <div className="grid grid-cols-[1fr_11rem] items-center border-b border-line px-4 py-3 text-xs font-semibold tracking-[0.12em] text-muted uppercase">
                <label className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    className="size-4 accent-navy"
                    aria-label="Select shown employees"
                    checked={overtimeChoices.length > 0 && overtimeChoices.every((employee) => selectedIds.includes(employee.id))}
                    onChange={() => {
                      setOtPickError(null);
                      const ids = overtimeChoices.map((employee) => employee.id);
                      const every = ids.length > 0 && ids.every((id) => selectedIds.includes(id));
                      setSelectedIds((current) => (every ? current.filter((id) => !ids.includes(id)) : [...new Set([...current, ...ids])]));
                    }}
                  />
                  Employees
                </label>
                <span>Position</span>
              </div>
              <div className="max-h-52 overflow-y-auto">
                {loadFailed ? (
                  <LoadError message={loadFailed} onRetry={() => setListTick((n) => n + 1)} />
                ) : overtimeChoices.length === 0 ? (
                  <p className="px-4 py-6 text-sm text-muted">No employees match this search.</p>
                ) : (
                  overtimeChoices.map((employee) => (
                    <label key={employee.id} className="grid grid-cols-[1fr_11rem] items-center border-b border-line/70 px-4 py-2.5 text-sm last:border-0">
                      <span className="flex min-w-0 items-center gap-3">
                        <input
                          type="checkbox"
                          className="size-4 accent-navy"
                          checked={selectedIds.includes(employee.id)}
                          onChange={() => {
                            setOtPickError(null);
                            setSelectedIds((current) => (current.includes(employee.id) ? current.filter((id) => id !== employee.id) : [...current, employee.id]));
                          }}
                        />
                        <span className="truncate font-semibold text-heading">{employee.name}</span>
                      </span>
                      <span className="truncate text-heading">{employee.position}</span>
                    </label>
                  ))
                )}
              </div>
            </div>
            {otPickError && <p className="mt-3 text-sm text-red-600">{otPickError}</p>}
            <div className="mt-4 space-y-4">
              <label className="block text-sm font-medium text-heading">
                Work day
                <input type="date" min={todayIso()} value={otDate} onChange={(event) => setOtDate(event.target.value)} aria-describedby={otHoliday ? "ot-holiday-note" : undefined} className="mt-1.5 w-full rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-normal text-heading focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20" />
                {otHoliday && (
                  <span id="ot-holiday-note" className="mt-2 flex flex-wrap items-center gap-1.5 text-xs font-normal text-muted">
                    <HolidayPayBadge /> This day is a holiday.
                  </span>
                )}
              </label>
              <OvertimeTimeFields
                idPrefix="hr-ot"
                workDate={otDate}
                people={employees.filter((employee) => selectedIds.includes(employee.id))}
                holidays={holidays}
                timeFrom={otFrom}
                timeTo={otTo}
                onChange={(nextFrom, nextTo) => {
                  setOtFrom(nextFrom);
                  setOtTo(nextTo);
                }}
              />
              <label className="block text-sm font-medium text-heading">
                Reason
                <textarea
                  value={otReason}
                  rows={3}
                  placeholder="Why is this overtime needed?"
                  onChange={(event) => {
                    setOtReason(event.target.value);
                    if (otReasonError) setOtReasonError("");
                  }}
                  className="mt-1.5 w-full rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-normal text-heading focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
                />
                {otReasonError && <p className="mt-1 text-sm text-red-600">{otReasonError}</p>}
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => { setOtOpen(false); setOtReasonError(""); setOtPickError(null); }}>
                Cancel
              </Button>
              <Button type="submit">
                <Send className="size-4" />
                Send request
              </Button>
            </div>
          </form>
        </div>
      )}

      {otDialog && otDate && otTargets.length > 0 && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/70 backdrop-blur-sm px-4">
          <div role="dialog" aria-modal="true" aria-labelledby="confirm-overtime-title" className="w-full max-w-lg rounded-2xl border border-line bg-white p-6 shadow-xl">
            <h3 id="confirm-overtime-title" className="text-center text-lg font-semibold text-heading">
              {otDialog === "duplicate" ? "Request already sent" : "Send this request?"}
            </h3>
            <p className="mt-2 text-center text-sm text-muted">
              {otDialog === "duplicate"
                ? "You already sent a request for this day."
                : "Are you sure you want to send this overtime request?"}
            </p>
            <dl className="mt-5 space-y-3 rounded-xl border border-line bg-paper/70 px-4 py-3 text-sm">
              <SummaryLine label="Employees" value={otTargets.map((employee) => employee.name).join(", ")} />
              <SummaryLine label="Date" value={formatRequestDay(otDate)} />
              {otHoliday && <SummaryLine label="Pay" value="Double pay (holiday)" />}
              <SummaryLine
                label="Hours"
                value={
                  otDialog === "duplicate"
                    ? formatOvertimeWindow(sent.find((row) => row.employee_id === otTargets[0].id && row.work_date === otDate) ?? {})
                    : `${formatOvertimeWindow({ time_from: otFrom, time_to: otTo })}${overtimeHoursLabel(otFrom, otTo) ? ` (${overtimeHoursLabel(otFrom, otTo)})` : ""}`
                }
              />
              <SummaryLine
                label="Reason"
                value={
                  otDialog === "duplicate"
                    ? (sent.find((row) => row.employee_id === otTargets[0].id && row.work_date === otDate)?.reason || "—")
                    : otReason.trim()
                }
              />
            </dl>
            {otDialog === "confirm" && otSkipped > 0 && (
              <p className="mt-3 text-center text-sm text-muted">
                {otSkipped} selected {otSkipped === 1 ? "employee already has" : "employees already have"} a request for this day and will be skipped.
              </p>
            )}
            <div className="mt-6 flex justify-end gap-2">
              {otDialog === "confirm" ? (
                <>
                  <Button variant="outline" onClick={() => setOtDialog(null)}>Cancel</Button>
                  <Button onClick={sendOvertime}><Send className="size-4" /> Send request</Button>
                </>
              ) : (
                <Button onClick={() => setOtDialog(null)}>OK</Button>
              )}
            </div>
          </div>
        </div>
      )}

      {otSending && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/70 backdrop-blur-sm px-6">
          <div role="dialog" aria-modal="true" aria-labelledby="sending-title" aria-busy="true" className="w-full max-w-sm rounded-2xl border border-line bg-white px-8 py-10 text-center shadow-xl">
            <Loader2 className="mx-auto size-10 animate-spin text-violet" aria-hidden />
            <p id="sending-title" className="mt-4 text-lg font-semibold text-heading">Sending request</p>
          </div>
        </div>
      )}

      {otSent && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/70 backdrop-blur-sm px-6">
          <div role="dialog" aria-modal="true" aria-labelledby="sent-title" className="w-full max-w-sm rounded-2xl border border-line bg-white px-8 py-10 text-center shadow-xl">
            <ApprovedCheck />
            <p id="sent-title" className="mt-4 text-lg font-semibold text-heading">Request sent</p>
          </div>
        </div>
      )}

      {selectedSent && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/70 px-4 py-8 backdrop-blur-sm" onClick={() => setSelectedSent(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="sent-request-title"
            className="w-full max-w-lg rounded-2xl border border-line bg-white p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="relative">
              <button type="button" className="absolute top-0 right-0 rounded-full p-1 text-muted hover:text-violet" aria-label="Close details" onClick={() => setSelectedSent(null)}>
                <X className="size-5" />
              </button>
              <h2 id="sent-request-title" className="px-8 text-center text-lg font-semibold text-heading">Overtime request</h2>
            </div>
            <dl className="mt-5 space-y-3 rounded-xl border border-line bg-paper/70 px-4 py-3 text-sm">
              <SummaryLine label="Employee" value={selectedSent.name || "Employee"} />
              <SummaryLine label="Type" value="Overtime" />
              <SummaryLine label="Date" value={formatRequestDay(selectedSent.work_date)} />
              {selectedSent.holiday && <SummaryLine label="Pay" value="Double pay (holiday)" />}
              <SummaryLine
                label="Hours"
                value={
                  selectedSent.time_from && selectedSent.time_to
                    ? `${formatOvertimeWindow(selectedSent)} (${overtimeHoursLabel(selectedSent.time_from, selectedSent.time_to)})`
                    : formatOvertimeWindow(selectedSent)
                }
              />
              <SummaryLine label="Reason" value={selectedSent.reason || "No reason given"} />
              <SummaryLine label="Status" value={overtimeStatusLabel(selectedSent.status)} />
              <SummaryLine label="Filed" value={formatDateTime(selectedSent.created_at)} />
              {selectedSent.decided_at && (
                <SummaryLine
                  label={selectedSent.status === "rejected" ? "Rejected" : "Accepted"}
                  value={formatDateTime(selectedSent.decided_at)}
                />
              )}
              {selectedSent.status === "rejected" && selectedSent.decision_note && (
                <SummaryLine label="Note" value={selectedSent.decision_note} />
              )}
            </dl>
            <div className="mt-6 flex justify-center">
              <Button type="button" className="w-full justify-center sm:w-48" onClick={() => setSelectedSent(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}

      {confirmingApprove && selected && (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-navy/70 backdrop-blur-sm px-4" onClick={() => !savingDecision && setConfirmingApprove(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="approve-title"
            className="w-full max-w-md rounded-2xl border border-line bg-white p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 id="approve-title" className="text-lg font-semibold text-heading">Approve this request?</h3>
            <p className="mt-2 text-sm text-muted">Are you sure you want to approve {selected.name}&apos;s {labelFor(selected.type).toLowerCase()} request?</p>
            <div className="mt-6 flex justify-end gap-2">
              <Button variant="outline" disabled={savingDecision !== null} onClick={() => setConfirmingApprove(false)}>Cancel</Button>
              <Button disabled={savingDecision !== null} onClick={() => finishDecision("approved")}>Approve</Button>
            </div>
          </div>
        </div>
      )}

      {savingDecision && (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-navy/70 backdrop-blur-sm px-6">
          <div role="dialog" aria-modal="true" aria-labelledby="deciding-title" aria-busy="true" className="w-full max-w-sm rounded-2xl border border-line bg-white px-8 py-10 text-center shadow-xl">
            <Loader2 className="mx-auto size-10 animate-spin text-violet" aria-hidden />
            <p id="deciding-title" className="mt-4 text-lg font-semibold text-heading">
              {savingDecision === "approved" ? "Approving request" : "Rejecting request"}
            </p>
          </div>
        </div>
      )}

      {decisionResult && (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-navy/70 backdrop-blur-sm px-4">
          <div role="dialog" aria-modal="true" aria-labelledby="decision-title" className="w-full max-w-sm rounded-2xl border border-line bg-white px-8 py-10 text-center shadow-xl">
            {decisionResult.status === "approved" ? <ApprovedCheck /> : <RejectedMark />}
            <p id="decision-title" className="mt-4 text-lg font-semibold text-heading">
              {decisionResult.status === "approved" ? "Request approved" : "Request rejected"}
            </p>
          </div>
        </div>
      )}

      {selected && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/70 px-4 py-8 backdrop-blur-sm" onClick={closeDetails}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="request-title"
            className="w-full max-w-lg rounded-2xl border border-line bg-white p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="relative">
              <button type="button" className="absolute top-0 right-0 rounded-full p-1 text-muted hover:text-violet" aria-label="Close details" onClick={closeDetails}>
                <X className="size-5" />
              </button>
              <h2 id="request-title" className="px-8 text-center text-lg font-semibold text-heading">
                {selected.name}
              </h2>
              <p className="mt-1 text-center text-sm text-muted">Type: {labelFor(selected.type)}</p>
            </div>

            <dl className="mt-5 space-y-3 rounded-xl border border-line bg-paper/70 px-4 py-3 text-sm">
              <SummaryLine label="Position" value={person?.position || "—"} />
              <SummaryLine label="Filed" value={formatDateTime(selected.created_at)} />
              {selected.decided_at && (
                <SummaryLine
                  label={selected.status === "rejected" ? "Rejected" : "Approved"}
                  value={formatDateTime(selected.decided_at)}
                />
              )}
              <SummaryLine label="When" value={`${formatRequestDate(selected.start_date)} – ${formatRequestDate(selected.end_date)}`} />
              <SummaryLine label="Days" value={String(requestDays(selected.start_date, selected.end_date))} />
              {(selected.schedule ?? []).map((item) => (
                <SummaryLine
                  key={item.work_date}
                  label={item.period ? "Half day" : "Hours"}
                  value={`${formatRequestDate(item.work_date)}: ${halfDayPeriodLabel(item.period) || `${formatTimeOfDay(item.time_from)} to ${formatTimeOfDay(item.time_to)}`}`}
                />
              ))}
              <SummaryLine label="Reason" value={selected.reason || "No reason given"} />
              <SummaryLine label="Status" value={selected.status[0].toUpperCase() + selected.status.slice(1)} />
              {selected.attachment_name && (
                <SummaryLine
                  label="Attachment"
                  value={selected.attachment_name}
                />
              )}
              {selected.status !== "pending" && (
                <SummaryLine label="HR message" value={selected.decision_note || "No message"} />
              )}
            </dl>
            {selected.attachment_data && (
              <a href={selected.attachment_data} download={selected.attachment_name} className="mt-3 inline-flex text-sm font-medium text-violet">
                {selected.attachment_name}
              </a>
            )}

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
                    placeholder={rejecting ? "Why is this request rejected?" : "Optional message"}
                    className="mt-1.5 w-full rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-normal text-heading focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
                  />
                </label>
                <div className="flex justify-end gap-2">
                  {rejecting ? (
                    <>
                      <Button variant="outline" disabled={savingDecision !== null} onClick={() => setRejecting(false)}>
                        Back
                      </Button>
                      <Button disabled={savingDecision !== null} onClick={() => finishDecision("rejected")}>
                        Confirm reject
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button variant="outline" disabled={savingDecision !== null} onClick={() => setRejecting(true)}>
                        Reject
                      </Button>
                      <Button disabled={savingDecision !== null} onClick={() => setConfirmingApprove(true)}>
                        Approve
                      </Button>
                    </>
                  )}
                </div>
              </div>
            )}
            {selected.status !== "pending" && (
              <div className="mt-6 flex justify-center">
                <Button type="button" className="w-full justify-center sm:w-48" onClick={closeDetails}>
                  Close
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function RejectedMark() {
  return (
    <>
      <style>{`
        @keyframes reject-ring {
          from { stroke-dashoffset: 201; }
          to { stroke-dashoffset: 0; }
        }
        @keyframes reject-mark {
          from { stroke-dashoffset: 57; }
          to { stroke-dashoffset: 0; }
        }
        .reject-ring {
          stroke-dasharray: 201;
          stroke-dashoffset: 201;
          animation: reject-ring 0.55s ease forwards;
        }
        .reject-mark {
          stroke-dasharray: 57;
          stroke-dashoffset: 57;
          animation: reject-mark 0.35s ease 0.4s forwards;
        }
      `}</style>
      <svg viewBox="0 0 72 72" className="mx-auto size-20" aria-hidden>
        <circle className="reject-ring" cx="36" cy="36" r="32" fill="none" stroke="#dc2626" strokeWidth="3" />
        <path className="reject-mark" d="M26 26 46 46 M46 26 26 46" fill="none" stroke="#dc2626" strokeWidth="3.5" strokeLinecap="round" />
      </svg>
    </>
  );
}

function ApprovedCheck() {
  return (
    <>
      <style>{`
        @keyframes approve-ring {
          from { stroke-dashoffset: 201; }
          to { stroke-dashoffset: 0; }
        }
        @keyframes approve-check {
          from { stroke-dashoffset: 48; }
          to { stroke-dashoffset: 0; }
        }
        .approve-ring {
          stroke-dasharray: 201;
          stroke-dashoffset: 201;
          animation: approve-ring 0.55s ease forwards;
        }
        .approve-check {
          stroke-dasharray: 48;
          stroke-dashoffset: 48;
          animation: approve-check 0.35s ease 0.4s forwards;
        }
      `}</style>
      <svg viewBox="0 0 72 72" className="mx-auto size-20" aria-hidden>
        <circle className="approve-ring" cx="36" cy="36" r="32" fill="none" stroke="#059669" strokeWidth="3" />
        <path className="approve-check" d="M22 37.5 32 47.5 51 27" fill="none" stroke="#059669" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </>
  );
}

function todayIso() {
  return manilaIsoDate();
}

function formatRequestDay(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return iso;
  return new Date(year, month - 1, day).toLocaleDateString("en-PH", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function overtimeStatusLabel(status: string) {
  if (status === "accepted") return "Accepted";
  if (status === "rejected") return "Rejected";
  return "Pending";
}

function overtimeStatusClass(status: string) {
  if (status === "accepted") return "bg-emerald-50 text-emerald-700";
  if (status === "rejected") return "bg-red-50 text-red-700";
  return "bg-amber-50 text-amber-700";
}

/** Overtime another HR user sent to this HR account. Answered the same way an employee answers it. */
function OvertimeSentToMe() {
  const [rows, setRows] = useState<HrOvertimeRecord[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [open, setOpen] = useState<HrOvertimeRecord | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState<"accepted" | "rejected" | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [result, setResult] = useState<"accepted" | "rejected" | null>(null);

  useEffect(() => {
    let active = true;
    setLoaded(false);
    api
      .myHrOvertime()
      .then((next) => {
        if (!active) return;
        setRows([...next].sort((a, b) => b.created_at.localeCompare(a.created_at)));
        setLoadError(null);
      })
      .catch((e: unknown) => active && setLoadError(loadErrorMessage(e, "overtime requests")))
      .finally(() => active && setLoaded(true));
    return () => {
      active = false;
    };
  }, [tick]);

  function show(row: HrOvertimeRecord) {
    setOpen(row);
    setRejecting(false);
    setConfirming(false);
    setNote("");
    setSaveError(null);
  }

  async function decide(status: "accepted" | "rejected") {
    if (!open || saving) return;
    const reason = note.trim();
    if (status === "rejected" && !reason) {
      setRejecting(true);
      setSaveError("Enter why you are rejecting this request.");
      return;
    }
    setConfirming(false);
    setSaving(status);
    setSaveError(null);
    try {
      const updated = await api.setMyHrOvertime(open.id, status, reason);
      setRows((current) => current.map((row) => (row.id === updated.id ? updated : row)));
      notifyNotificationsChanged();
      setResult(status);
      window.setTimeout(() => {
        setResult(null);
        setOpen(null);
      }, 1600);
    } catch (e) {
      setSaveError(errorMessage(e, "Could not update the request."));
    } finally {
      setSaving(null);
    }
  }

  const badge = (row: HrOvertimeRecord) => (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${overtimeStatusClass(row.status)}`}>{overtimeStatusLabel(row.status)}</span>
  );

  return (
    <>
      <Card className="overflow-hidden p-0">
        <h2 className="px-6 pt-6 text-xl font-semibold text-heading">
          Sent to me <span className="ml-1 text-base font-normal text-muted">({rows.length})</span>
        </h2>
        <p className="px-6 pt-1 text-sm text-muted">Overtime another HR user asked you to work. Accept or reject it here.</p>
        {!loaded ? (
          <div className="px-6 py-6">
            <LoadingState layout="table" label="Loading overtime requests" />
          </div>
        ) : loadError ? (
          <LoadError message={loadError} onRetry={() => setTick((n) => n + 1)} />
        ) : rows.length === 0 ? (
          <p className="px-6 py-6 text-sm text-muted">No overtime requests sent to you.</p>
        ) : (
          <>
            <PhoneRecords>
              {rows.map((row) => (
                <PhoneRecord key={row.id} title="Overtime" detail={formatRequestDate(row.work_date)} badge={badge(row)}>
                  <PhoneFacts items={[{ label: "Hours", value: formatOvertimeWindow(row) }]} />
                  <Button variant="outline" className="mt-3 w-full" onClick={() => show(row)}>View details</Button>
                </PhoneRecord>
              ))}
            </PhoneRecords>
            <div className="mt-4 hidden overflow-x-auto md:block">
              <table className="w-full min-w-[40rem] text-left text-sm">
                <thead>
                  <tr className="border-y border-line text-xs font-semibold tracking-[0.12em] text-muted uppercase">
                    <th className="px-6 py-4">Type</th>
                    <th className="px-4 py-4">Date</th>
                    <th className="px-4 py-4">Hours</th>
                    <th className="px-4 py-4">Status</th>
                    <th className="px-6 py-4 text-center">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id} className="border-b border-line/70 last:border-0">
                      <td className="px-6 py-4 font-semibold text-heading">Overtime</td>
                      <td className="px-4 py-4 text-heading">
                        <span className="inline-flex flex-wrap items-center gap-1.5">
                          {formatRequestDate(row.work_date)}
                          {row.holiday && <HolidayPayBadge />}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-heading">{formatOvertimeWindow(row)}</td>
                      <td className="px-4 py-4">{badge(row)}</td>
                      <td className="px-6 py-4 text-center">
                        <Button variant="outline" onClick={() => show(row)}>
                          {row.status === "pending" ? "Review" : "View details"}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      {open && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/70 px-4 py-8 backdrop-blur-sm" onClick={() => !saving && setOpen(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="for-me-title"
            className="w-full max-w-lg rounded-2xl border border-line bg-white p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="relative">
              <button type="button" className="absolute top-0 right-0 rounded-full p-1 text-muted hover:text-violet" aria-label="Close details" onClick={() => setOpen(null)}>
                <X className="size-5" />
              </button>
              <h2 id="for-me-title" className="px-8 text-center text-lg font-semibold text-heading">Overtime request</h2>
            </div>
            <dl className="mt-5 space-y-3 rounded-xl border border-line bg-paper/70 px-4 py-3 text-sm">
              <SummaryLine label="Type" value="Overtime" />
              <SummaryLine label="Date" value={formatRequestDay(open.work_date)} />
              {open.holiday && <SummaryLine label="Pay" value="Double pay (holiday)" />}
              <SummaryLine
                label="Hours"
                value={open.time_from && open.time_to ? `${formatOvertimeWindow(open)} (${overtimeHoursLabel(open.time_from, open.time_to)})` : formatOvertimeWindow(open)}
              />
              <SummaryLine label="Reason" value={open.reason || "No reason given"} />
              <SummaryLine label="Status" value={overtimeStatusLabel(open.status)} />
              <SummaryLine label="Filed" value={formatDateTime(open.created_at)} />
              {open.decided_at && (
                <SummaryLine label={open.status === "rejected" ? "Rejected" : "Accepted"} value={formatDateTime(open.decided_at)} />
              )}
              {open.status === "rejected" && open.decision_note && <SummaryLine label="Your note" value={open.decision_note} />}
            </dl>
            {open.status === "pending" ? (
              <div className="mt-5 space-y-3">
                {saveError && <ErrorNote message={saveError} />}
                {rejecting && (
                  <label className="block text-sm font-medium text-heading">
                    Reason for rejection
                    <textarea
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      rows={3}
                      placeholder="Why are you rejecting this request?"
                      className="mt-1.5 w-full rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-normal text-heading focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
                    />
                  </label>
                )}
                <div className="flex justify-center gap-3">
                  {rejecting ? (
                    <>
                      <Button variant="outline" disabled={saving !== null} onClick={() => { setRejecting(false); setSaveError(null); }}>Back</Button>
                      <Button disabled={saving !== null} onClick={() => void decide("rejected")}>Confirm reject</Button>
                    </>
                  ) : (
                    <>
                      <Button variant="outline" disabled={saving !== null} onClick={() => setRejecting(true)}>Reject</Button>
                      <Button disabled={saving !== null} onClick={() => setConfirming(true)}>Accept</Button>
                    </>
                  )}
                </div>
              </div>
            ) : (
              <div className="mt-6 flex justify-center">
                <Button type="button" className="w-full justify-center sm:w-48" onClick={() => setOpen(null)}>
                  Close
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      {confirming && open && (
        <div className="fixed inset-0 z-[60] grid place-items-center bg-navy/70 px-4 backdrop-blur-sm" onClick={() => !saving && setConfirming(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="for-me-accept-title"
            className="w-full max-w-md rounded-2xl border border-line bg-white p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 id="for-me-accept-title" className="text-center text-lg font-semibold text-heading">Accept this request?</h3>
            <p className="mt-2 text-center text-sm text-muted">The approved hours are paid as overtime once you work them.</p>
            <div className="mt-6 flex justify-center gap-3">
              <Button variant="outline" disabled={saving !== null} onClick={() => setConfirming(false)}>Cancel</Button>
              <Button disabled={saving !== null} onClick={() => void decide("accepted")}>Accept</Button>
            </div>
          </div>
        </div>
      )}

      {saving && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-navy/70 px-6 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" aria-busy="true" aria-labelledby="for-me-saving-title" className="w-full max-w-sm rounded-2xl border border-line bg-white px-8 py-10 text-center shadow-xl">
            <Loader2 className="mx-auto size-10 animate-spin text-violet" aria-hidden />
            <p id="for-me-saving-title" className="mt-4 text-lg font-semibold text-heading">
              {saving === "accepted" ? "Accepting request" : "Rejecting request"}
            </p>
          </div>
        </div>
      )}

      {result && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-navy/70 px-6 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" aria-labelledby="for-me-result-title" className="w-full max-w-sm rounded-2xl border border-line bg-white px-8 py-10 text-center shadow-xl">
            {result === "accepted" ? <ApprovedCheck /> : <RejectedMark />}
            <p id="for-me-result-title" className="mt-4 text-lg font-semibold text-heading">
              {result === "accepted" ? "Successfully accepted the request" : "Request rejected"}
            </p>
          </div>
        </div>
      )}
    </>
  );
}

function SummaryLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start gap-4">
      <dt className="w-24 shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 font-medium text-heading">{value}</dd>
    </div>
  );
}

function labelFor(type: string) {
  return TYPES.find((item) => item.value === type)?.label ?? type;
}

function formatRequestDate(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
}

function requestDays(start: string, end: string) {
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
