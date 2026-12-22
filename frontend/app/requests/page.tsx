"use client";

import { ChevronDown, Loader2, Paperclip, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AppShell, FullPageLoading } from "@/components/app-shell";
import { Button, Card, ErrorNote, HolidayPayBadge, LoadError, PageBanner, PhoneFacts, PhoneRecord, PhoneRecords } from "@/components/ui";
import { formatOvertimeWindow, overtimeHoursLabel, OvertimeTimeFields } from "@/components/overtime-time-fields";
import { api, notifyNotificationsChanged, type EmployeeRequestRecord, type HrOvertimeRecord, type RequestHours } from "@/lib/api";
import { errorMessage, loadErrorMessage } from "@/lib/errors";
import { useRequireRole } from "@/lib/auth";
import { formatDateTime, formatTimeOfDay, halfDayPeriodLabel, manilaIsoDate } from "@/lib/format";

type RequestType = "overtime" | "leave" | "half-day";
type RequestStatus = "pending" | "approved" | "rejected";

interface EmployeeRequest {
  id: string;
  type: RequestType;
  date: string;
  dateTo?: string;
  reason: string;
  status: RequestStatus;
  submittedAt: string;
  decidedAt: string;
  decisionNote: string;
  schedule: RequestHours[];
  attachment?: { name: string; dataUrl: string };
}

function fromRecord(row: EmployeeRequestRecord): EmployeeRequest {
  return {
    id: row.id,
    type: row.type as RequestType,
    date: row.start_date,
    dateTo: row.end_date,
    reason: row.reason,
    status: row.status as RequestStatus,
    submittedAt: row.created_at,
    decidedAt: row.decided_at || "",
    decisionNote: row.decision_note,
    schedule: row.schedule ?? [],
    attachment: row.attachment_name
      ? { name: row.attachment_name, dataUrl: row.attachment_data }
      : undefined,
  };
}

const TYPE_LABEL: Record<RequestType, string> = {
  overtime: "Overtime",
  leave: "Leave",
  "half-day": "Half Day",
};

const STATUS_COLOR: Record<RequestStatus, string> = {
  pending: "bg-amber-50 text-amber-700",
  approved: "bg-emerald-50 text-emerald-700",
  rejected: "bg-red-50 text-red-700",
};

function todayIso(): string {
  return manilaIsoDate();
}

function formatRequestDay(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return value;
  return new Date(year, month - 1, day).toLocaleDateString("en-PH", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function existingConflict(
  from: string,
  to: string,
  requests: EmployeeRequest[],
  hrRequests: HrOvertimeRecord[],
): { day: string; mine: EmployeeRequest | null; hr: HrOvertimeRecord | null } | null {
  const wanted = new Set(daysInRange(from, to));
  for (const row of requests) {
    if (row.status !== "pending" && row.status !== "approved") continue;
    for (const day of daysInRange(row.date, row.dateTo || row.date)) {
      if (wanted.has(day)) return { day, mine: row, hr: null };
    }
  }
  for (const row of hrRequests) {
    if (row.status !== "pending" && row.status !== "accepted") continue;
    if (wanted.has(row.work_date)) return { day: row.work_date, mine: null, hr: row };
  }
  return null;
}

function daysInRange(from: string, to: string): string[] {
  if (!from || !to || to < from) return [];
  const [startYear, startMonth, startDay] = from.split("-").map(Number);
  const [endYear, endMonth, endDay] = to.split("-").map(Number);
  const cursor = new Date(startYear, startMonth - 1, startDay);
  const end = new Date(endYear, endMonth - 1, endDay);
  const days: string[] = [];
  while (cursor <= end && days.length < 32) {
    const month = String(cursor.getMonth() + 1).padStart(2, "0");
    const day = String(cursor.getDate()).padStart(2, "0");
    days.push(`${cursor.getFullYear()}-${month}-${day}`);
    cursor.setDate(cursor.getDate() + 1);
  }
  return days;
}

function formatRequestSpan(request: EmployeeRequest): string {
  const end = request.dateTo || request.date;
  if (end === request.date) return formatRequestDay(request.date);
  return `${formatRequestDay(request.date)} – ${formatRequestDay(end)}`;
}

export default function RequestsPage() {
  const { ready } = useRequireRole("employee");
  const [tab, setTab] = useState<"mine" | "from-hr">("mine");
  const [requests, setRequests] = useState<EmployeeRequest[]>([]);
  const [requestsReady, setRequestsReady] = useState(false);
  const [requestsError, setRequestsError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedMine, setSelectedMine] = useState<EmployeeRequest | null>(null);
  const [hrRequests, setHrRequests] = useState<HrOvertimeRecord[]>([]);
  const [hrReady, setHrReady] = useState(false);
  const [hrError, setHrError] = useState<string | null>(null);
  const [selectedHr, setSelectedHr] = useState<HrOvertimeRecord | null>(null);
  const [hrRejecting, setHrRejecting] = useState(false);
  const [confirmingAccept, setConfirmingAccept] = useState(false);
  const [savingHr, setSavingHr] = useState<"accepted" | "rejected" | null>(null);
  const [hrResult, setHrResult] = useState<"accepted" | "rejected" | null>(null);
  const [hrNote, setHrNote] = useState("");
  const [hrDecisionError, setHrDecisionError] = useState<string | null>(null);

  // Form state
  const [type, setType] = useState<RequestType>("leave");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [dayTimes, setDayTimes] = useState<Record<string, { from: string; to: string }>>({});
  const [halfDays, setHalfDays] = useState<Record<string, "morning" | "afternoon" | "">>({});
  const [workDays, setWorkDays] = useState<number[]>([0, 1, 2, 3, 4]);
  const [shiftEnd, setShiftEnd] = useState<string>("17:00");
  const [holidays, setHolidays] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [attachment, setAttachment] = useState<{ name: string; dataUrl: string } | null>(null);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState<{
    type: RequestType;
    start_date: string;
    end_date: string;
    reason: string;
    attachment_name: string;
    attachment_data: string;
    schedule: RequestHours[];
  } | null>(null);
  const [conflict, setConflict] = useState<{
    day: string;
    mine: EmployeeRequest | null;
    hr: HrOvertimeRecord | null;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!ready) return;
    setRequestsReady(false);
    api
      .myRequests()
      .then((rows) => {
        setRequests(rows.map(fromRecord));
        setRequestsError(null);
        setRequestsReady(true);
      })
      .catch((error: unknown) => {
        setRequestsError(loadErrorMessage(error, "your requests"));
        setRequestsReady(true);
      });
  }, [ready, reloadKey]);

  useEffect(() => {
    if (!ready) return;
    api
      .mySalaries()
      .then((rows) => {
        const days = rows[0]?.work_days;
        if (Array.isArray(days) && days.length > 0) setWorkDays(days);
        if (rows[0]?.shift_end) setShiftEnd(rows[0].shift_end);
      })
      .catch(() => undefined);
    api
      .settings()
      .then((settings) => setHolidays(settings.holidays))
      .catch(() => undefined);
  }, [ready]);

  useEffect(() => {
    if (!ready) return;
    setHrReady(false);
    api
      .myHrOvertime()
      .then((rows) => {
        setHrRequests(rows);
        setHrError(null);
        setHrReady(true);
      })
      .catch((error: unknown) => {
        setHrError(loadErrorMessage(error, "HR requests"));
        setHrReady(true);
      });
  }, [ready, reloadKey]);

  function openHrDetails(row: HrOvertimeRecord) {
    setSelectedHr(row);
    setHrRejecting(false);
    setConfirmingAccept(false);
    setHrNote("");
    setHrDecisionError(null);
  }

  function closeHrDetails() {
    setSelectedHr(null);
    setHrRejecting(false);
    setConfirmingAccept(false);
    setHrNote("");
    setHrDecisionError(null);
  }

  async function finishHrDecision(status: "accepted" | "rejected") {
    if (!selectedHr || savingHr) return;
    const note = hrNote.trim();
    if (status === "rejected" && !note) {
      setHrRejecting(true);
      setHrDecisionError("Enter why you are rejecting this request.");
      return;
    }
    setConfirmingAccept(false);
    setSavingHr(status);
    setHrDecisionError(null);
    const started = Date.now();
    try {
      const updated = await api.setMyHrOvertime(selectedHr.id, status, note);
      const wait = 700 - (Date.now() - started);
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      setHrRequests((current) => current.map((row) => (row.id === updated.id ? updated : row)));
      notifyNotificationsChanged();
      setSavingHr(null);
      setHrResult(status);
      window.setTimeout(() => {
        setHrResult(null);
        closeHrDetails();
      }, 1600);
    } catch (error) {
      const wait = 700 - (Date.now() - started);
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      setSavingHr(null);
      setHrDecisionError(errorMessage(error, "Could not update the request."));
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setFormError("Attachment must be under 5 MB.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setAttachment({ name: file.name, dataUrl: String(reader.result) });
    reader.readAsDataURL(file);
  }

  function clearAttachment() {
    setAttachment(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function submitRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!dateFrom) { setFormError("Please select a start date."); return; }
    if (!dateTo) { setFormError("Please select an end date."); return; }
    if (dateTo < dateFrom) { setFormError("The end date has to be on or after the start date."); return; }
    if (!reason.trim()) { setFormError("Please enter a reason."); return; }
    const overtimeDays = type === "overtime" ? daysInRange(dateFrom, dateTo) : [];
    const halfDayDates = type === "half-day" ? daysInRange(dateFrom, dateTo) : [];
    if (overtimeDays.length > 31) { setFormError("Overtime can cover at most 31 days."); return; }
    if (halfDayDates.length > 31) { setFormError("Half day can cover at most 31 days."); return; }
    const schedule: RequestHours[] = type === "half-day"
      ? halfDayDates.map((day) => ({
          work_date: day,
          time_from: "",
          time_to: "",
          period: halfDays[day] || "",
        }))
      : overtimeDays.map((day) => ({
          work_date: day,
          time_from: dayTimes[day]?.from || "",
          time_to: dayTimes[day]?.to || "",
        }));
    if (type === "half-day" && schedule.some((item) => item.period !== "morning" && item.period !== "afternoon")) {
      setFormError("Choose morning or afternoon for each half day.");
      return;
    }
    if (type === "overtime" && schedule.some((item) => !item.time_from || !item.time_to)) {
      setFormError("Choose both a From time and a To time for each overtime day.");
      return;
    }
    if (type === "overtime" && schedule.some((item) => item.time_to <= item.time_from)) {
      setFormError("The end time has to be after the start time.");
      return;
    }
    if (!requestsReady || !hrReady) {
      setFormError("Your requests are still loading.");
      return;
    }
    const clash = existingConflict(dateFrom, dateTo, requests, hrRequests);
    setFormError("");
    if (clash) {
      setPending(null);
      setConflict(clash);
      return;
    }
    setConflict(null);
    setPending({
      type,
      start_date: dateFrom,
      end_date: dateTo,
      reason: reason.trim(),
      attachment_name: attachment?.name ?? "",
      attachment_data: attachment?.dataUrl ?? "",
      schedule,
    });
  }

  function closeConfirm() {
    setPending(null);
    setConflict(null);
  }

  async function confirmSubmit() {
    if (!pending || saving || conflict) return;
    const body = pending;
    setPending(null);
    setConflict(null);
    setSaving(true);
    const started = Date.now();
    try {
      const created = await api.addMyRequest(body);
      const wait = 700 - (Date.now() - started);
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      setRequests((current) => [fromRecord(created), ...current]);
      notifyNotificationsChanged();
      setDateFrom("");
      setDateTo("");
      setDayTimes({});
      setHalfDays({});
      setReason("");
      clearAttachment();
      setSaving(false);
      setSent(true);
      window.setTimeout(() => setSent(false), 1600);
    } catch (error) {
      const wait = 700 - (Date.now() - started);
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      setFormError(errorMessage(error, "Could not save the request."));
      setSaving(false);
    }
  }

  async function deleteRequest(id: string) {
    setFormError("");
    try {
      await api.cancelMyRequest(id);
      setRequests((current) => current.filter((row) => row.id !== id));
      setSelectedMine(null);
    } catch (error) {
      setFormError(errorMessage(error, "Could not cancel the request."));
    }
  }

  if (!ready) return <FullPageLoading />;

  return (
    <AppShell>
      <PageBanner art="requests" title="Requests" subtitle="Leave and overtime requests you have sent." />

      {/* Tabs */}
      <div className="mb-6 flex w-full gap-1 rounded-2xl border border-line bg-white p-1 sm:w-fit">
        {(["mine", "from-hr"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`flex-1 rounded-xl px-3 py-2 text-sm font-semibold transition sm:flex-none sm:px-5 ${
              tab === t ? "bg-navy text-white shadow" : "text-muted hover:text-heading"
            }`}
          >
            {t === "mine" ? "My Requests" : "From HR"}
          </button>
        ))}
      </div>

      {tab === "mine" && (
        <div className="space-y-6">
          {/* Submit form */}
          <Card>
            <h2 className="mb-5 text-xl font-semibold text-heading">New Request</h2>
            {formError && (
              <div className="mb-4">
                <ErrorNote message={formError} />
              </div>
            )}
            <form onSubmit={submitRequest} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-heading">
                    Request Type
                  </label>
                  <span className="relative block">
                    <select
                      value={type}
                      onChange={(e) => setType(e.target.value as RequestType)}
                      className="w-full cursor-pointer appearance-none rounded-xl border border-line bg-white py-2.5 pr-12 pl-3 text-sm text-heading focus:outline-none focus:ring-2 focus:ring-violet/40"
                    >
                      <option value="leave">Leave</option>
                      <option value="overtime">Overtime</option>
                      <option value="half-day">Half Day</option>
                    </select>
                    <ChevronDown className="pointer-events-none absolute top-1/2 right-4 size-4 -translate-y-1/2 text-violet" aria-hidden />
                  </span>
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-heading">
                    From
                  </label>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => {
                      const next = e.target.value;
                      setDateFrom(next);
                      if (dateTo && next && dateTo < next) setDateTo(next);
                    }}
                    min={todayIso()}
                    className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm text-heading focus:outline-none focus:ring-2 focus:ring-violet/40"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-heading">
                    To
                  </label>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    min={dateFrom || todayIso()}
                    className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm text-heading focus:outline-none focus:ring-2 focus:ring-violet/40"
                  />
                </div>
              </div>
              {type === "half-day" && daysInRange(dateFrom, dateTo).length > 0 && (
                <div className="space-y-3">
                  <p className="text-sm font-medium text-heading">Half day</p>
                  {daysInRange(dateFrom, dateTo).slice(0, 31).map((day) => (
                    <div key={day} className="rounded-xl border border-line px-3 py-3">
                      <p className="mb-2 text-sm font-medium text-heading">{formatRequestDay(day)}</p>
                      <label className="block text-sm font-medium text-heading">
                        Morning or afternoon
                        <span className="relative mt-1.5 block">
                          <select
                            value={halfDays[day] || ""}
                            onChange={(event) =>
                              setHalfDays((current) => ({
                                ...current,
                                [day]: event.target.value as "morning" | "afternoon" | "",
                              }))
                            }
                            className="w-full cursor-pointer appearance-none rounded-xl border border-line bg-white py-2.5 pr-12 pl-3 text-sm font-normal text-heading focus:outline-none focus:ring-2 focus:ring-violet/40"
                          >
                            <option value="">Select</option>
                            <option value="morning">Morning</option>
                            <option value="afternoon">Afternoon</option>
                          </select>
                          <ChevronDown className="pointer-events-none absolute top-1/2 right-4 size-4 -translate-y-1/2 text-violet" aria-hidden />
                        </span>
                      </label>
                    </div>
                  ))}
                </div>
              )}
              {type === "overtime" && daysInRange(dateFrom, dateTo).length > 0 && (
                <div className="space-y-3">
                  <p className="text-sm font-medium text-heading">Overtime hours</p>
                  {daysInRange(dateFrom, dateTo).slice(0, 31).map((day) => (
                    <div key={day} className="rounded-xl border border-line px-3 py-3">
                      <p className="mb-2 text-sm font-medium text-heading">{formatRequestDay(day)}</p>
                      <OvertimeTimeFields
                        idPrefix={`emp-ot-${day}`}
                        workDate={day}
                        people={[{ work_days: workDays, shift_end: shiftEnd }]}
                        holidays={holidays}
                        timeFrom={dayTimes[day]?.from ?? ""}
                        timeTo={dayTimes[day]?.to ?? ""}
                        onChange={(nextFrom, nextTo) =>
                          setDayTimes((current) => ({
                            ...current,
                            [day]: { from: nextFrom, to: nextTo },
                          }))
                        }
                      />
                    </div>
                  ))}
                </div>
              )}
              <div>
                <label className="mb-1.5 block text-sm font-medium text-heading">
                  Reason
                </label>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={3}
                  placeholder="Briefly describe the reason for your request…"
                  className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm text-heading placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-violet/40 resize-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-heading">
                  Attachment <span className="font-normal text-muted">(optional)</span>
                </label>
                {attachment ? (
                  <div className="flex items-center gap-2 rounded-xl border border-line bg-white px-3 py-2.5">
                    <Paperclip className="size-4 shrink-0 text-violet" />
                    <span className="flex-1 truncate text-sm text-heading">{attachment.name}</span>
                    <button type="button" onClick={clearAttachment} className="text-xs text-red-500 hover:text-red-700">
                      Remove
                    </button>
                  </div>
                ) : (
                  <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-line bg-white px-3 py-2.5 text-sm text-muted transition hover:border-violet/40 hover:text-violet">
                    <Paperclip className="size-4 shrink-0" />
                    <span>Attach a file — PDF or image, max 5 MB</span>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*,.pdf"
                      className="sr-only"
                      onChange={handleFileChange}
                    />
                  </label>
                )}
              </div>
              <div className="flex justify-end">
                <Button type="submit" disabled={saving || !requestsReady || !hrReady}>{saving ? "Saving…" : "Submit Request"}</Button>
              </div>
            </form>
          </Card>

          <Card className="overflow-hidden p-0">
            <h2 className="px-6 pt-6 text-xl font-semibold text-heading">
              My Requests <span className="ml-1 text-base font-normal text-muted">({requests.length})</span>
            </h2>
            {requestsError ? (
              <LoadError message={requestsError} onRetry={() => setReloadKey((n) => n + 1)} />
            ) : requests.length === 0 ? (
              <p className="px-6 py-6 text-sm text-muted">No requests submitted yet.</p>
            ) : (
              <>
              <PhoneRecords>
                {requests.map((req) => (
                  <PhoneRecord
                    key={req.id}
                    title={TYPE_LABEL[req.type]}
                    badge={<span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_COLOR[req.status]}`}>{req.status.charAt(0).toUpperCase() + req.status.slice(1)}</span>}
                    highlight={req.status === "pending"}
                  >
                    <PhoneFacts items={[{ label: "Date", value: formatRequestSpan(req) }]} />
                    <Button variant="outline" className="mt-3 w-full" onClick={() => setSelectedMine(req)}>View details</Button>
                  </PhoneRecord>
                ))}
              </PhoneRecords>
              <div className="mt-4 hidden overflow-x-auto md:block">
                <table className="w-full min-w-[44rem] text-left text-sm">
                  <thead>
                    <tr className="border-y border-line text-xs font-semibold tracking-[0.12em] text-muted uppercase">
                      <th className="px-6 py-4">Type</th>
                      <th className="px-4 py-4">Date</th>
                      <th className="px-4 py-4">Status</th>
                      <th className="px-6 py-4 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {requests.map((req) => (
                      <tr
                        key={req.id}
                        className={`border-b border-line/70 last:border-0 ${
                          req.status === "pending" ? "bg-violet/10" : ""
                        }`}
                      >
                        <td className="px-6 py-4 font-semibold text-heading">{TYPE_LABEL[req.type]}</td>
                        <td className="px-4 py-4 text-heading">{formatRequestSpan(req)}</td>
                        <td className="px-4 py-4">
                          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_COLOR[req.status]}`}>
                            {req.status.charAt(0).toUpperCase() + req.status.slice(1)}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-center">
                          <Button variant="outline" onClick={() => setSelectedMine(req)}>View details</Button>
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

      {tab === "from-hr" && (
        <Card className="overflow-hidden p-0">
          <h2 className="px-6 pt-6 text-xl font-semibold text-heading">Requests from HR</h2>
          {hrError && (
            <LoadError message={hrError} onRetry={() => setReloadKey((n) => n + 1)} />
          )}
          {hrRequests.length === 0 && !hrError ? (
            <p className="px-6 py-6 text-sm text-muted">No overtime requests from HR yet.</p>
          ) : hrRequests.length > 0 ? (
            <>
            <PhoneRecords>
              {hrRequests.map((row) => (
                <PhoneRecord
                  key={row.id}
                  title="Overtime"
                  badge={<span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${overtimeStatusClass(row.status)}`}>{overtimeStatusLabel(row.status)}</span>}
                  highlight={row.status === "pending"}
                >
                  <PhoneFacts
                    items={[
                      {
                        label: "Date",
                        value: (
                          <span className="flex flex-wrap items-center gap-1.5">
                            {formatRequestDay(row.work_date)}
                            {row.holiday && <HolidayPayBadge />}
                          </span>
                        ),
                      },
                      { label: "Hours", value: formatOvertimeWindow(row) },
                    ]}
                  />
                  <Button variant="outline" className="mt-3 w-full" onClick={() => openHrDetails(row)}>View details</Button>
                </PhoneRecord>
              ))}
            </PhoneRecords>
            <div className="mt-4 hidden overflow-x-auto md:block">
              <table className="w-full min-w-[44rem] text-left text-sm">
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
                  {hrRequests.map((row) => (
                    <tr
                      key={row.id}
                      className={`border-b border-line/70 last:border-0 ${
                        row.status === "pending" ? "bg-violet/10" : ""
                      }`}
                    >
                      <td className="px-6 py-4 font-semibold text-heading">Overtime</td>
                      <td className="px-4 py-4 text-heading">
                        <span className="inline-flex flex-wrap items-center gap-1.5">
                          {formatRequestDay(row.work_date)}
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
                        <Button variant="outline" onClick={() => openHrDetails(row)}>View details</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          ) : null}
        </Card>
      )}
      {(pending || conflict) && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/70 backdrop-blur-sm px-4" onClick={closeConfirm}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-submit-title"
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-line bg-white p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 id="confirm-submit-title" className="text-center text-lg font-semibold text-heading">
              {conflict ? "You already have a request" : "Submit this request?"}
            </h3>
            <p className="mt-2 text-center text-sm text-muted">
              {conflict
                ? `You already have a request on ${formatRequestDay(conflict.day)}.`
                : "Are you sure you want to submit this request?"}
            </p>
            <dl className="mt-5 space-y-3 rounded-xl border border-line bg-paper/70 px-4 py-3 text-sm">
              {conflict?.mine ? (
                <>
                  <SummaryLine label="Type" value={TYPE_LABEL[conflict.mine.type]} />
                  <SummaryLine label="Dates" value={formatRequestSpan(conflict.mine)} />
                  <SummaryLine
                    label="Status"
                    value={conflict.mine.status.charAt(0).toUpperCase() + conflict.mine.status.slice(1)}
                  />
                  {conflict.mine.schedule
                    .filter((item) => item.period || (item.time_from && item.time_to))
                    .map((item) => (
                    <SummaryLine
                      key={item.work_date}
                      label={formatRequestDay(item.work_date)}
                      value={halfDayPeriodLabel(item.period) || `${formatTimeOfDay(item.time_from)} to ${formatTimeOfDay(item.time_to)}`}
                    />
                  ))}
                  <SummaryLine label="Reason" value={conflict.mine.reason || "No reason given"} />
                  {conflict.mine.attachment && <SummaryLine label="Attachment" value={conflict.mine.attachment.name} />}
                </>
              ) : conflict?.hr ? (
                <>
                  <SummaryLine label="Type" value="Overtime" />
                  <SummaryLine label="From" value="HR" />
                  <SummaryLine label="Dates" value={formatRequestDay(conflict.hr.work_date)} />
                  <SummaryLine label="Status" value={overtimeStatusLabel(conflict.hr.status)} />
                  <SummaryLine label="Hours" value={formatOvertimeWindow(conflict.hr)} />
                  <SummaryLine label="Reason" value={conflict.hr.reason || "No reason given"} />
                </>
              ) : pending ? (
                <>
                  <SummaryLine label="Type" value={TYPE_LABEL[pending.type]} />
                  <SummaryLine
                    label="Dates"
                    value={
                      pending.start_date === pending.end_date
                        ? formatRequestDay(pending.start_date)
                        : `${formatRequestDay(pending.start_date)} – ${formatRequestDay(pending.end_date)}`
                    }
                  />
                  {pending.schedule.map((item) => (
                    <SummaryLine
                      key={item.work_date}
                      label={formatRequestDay(item.work_date)}
                      value={halfDayPeriodLabel(item.period) || `${formatTimeOfDay(item.time_from)} to ${formatTimeOfDay(item.time_to)}`}
                    />
                  ))}
                  <SummaryLine label="Reason" value={pending.reason} />
                  {pending.attachment_name && <SummaryLine label="Attachment" value={pending.attachment_name} />}
                </>
              ) : null}
            </dl>
            <div className="mt-6 flex justify-end gap-2">
              {conflict ? (
                <Button onClick={closeConfirm}>OK</Button>
              ) : (
                <>
                  <Button variant="outline" onClick={closeConfirm}>Cancel</Button>
                  <Button onClick={confirmSubmit}>Submit</Button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
      {saving && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/70 backdrop-blur-sm px-6">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="submitting-title"
            aria-busy="true"
            className="w-full max-w-sm rounded-2xl border border-line bg-white px-8 py-10 text-center shadow-xl"
          >
            <Loader2 className="mx-auto size-10 animate-spin text-violet" aria-hidden />
            <p id="submitting-title" className="mt-4 text-lg font-semibold text-heading">Submitting request</p>
          </div>
        </div>
      )}
      {selectedMine && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/70 px-4 py-8 backdrop-blur-sm" onClick={() => setSelectedMine(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="my-request-title"
            className="w-full max-w-lg rounded-2xl border border-line bg-white p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="relative">
              <button type="button" className="absolute top-0 right-0 rounded-full p-1 text-muted hover:text-violet" aria-label="Close details" onClick={() => setSelectedMine(null)}>
                <X className="size-5" />
              </button>
              <h2 id="my-request-title" className="px-8 text-center text-lg font-semibold text-heading">Request details</h2>
            </div>
            <dl className="mt-5 space-y-3 rounded-xl border border-line bg-paper/70 px-4 py-3 text-sm">
              <SummaryLine label="Type" value={TYPE_LABEL[selectedMine.type]} />
              <SummaryLine label="Date" value={formatRequestSpan(selectedMine)} />
              <SummaryLine label="Status" value={selectedMine.status.charAt(0).toUpperCase() + selectedMine.status.slice(1)} />
              <SummaryLine label="Filed" value={formatDateTime(selectedMine.submittedAt)} />
              {selectedMine.decidedAt && (
                <SummaryLine
                  label={selectedMine.status === "rejected" ? "Rejected" : "Approved"}
                  value={formatDateTime(selectedMine.decidedAt)}
                />
              )}
              <SummaryLine label="Reason" value={selectedMine.reason || "No reason given"} />
              {selectedMine.schedule.map((item) => (
                <SummaryLine
                  key={item.work_date}
                  label={formatRequestDay(item.work_date)}
                  value={halfDayPeriodLabel(item.period) || `${formatTimeOfDay(item.time_from)} to ${formatTimeOfDay(item.time_to)}`}
                />
              ))}
              {selectedMine.decisionNote && <SummaryLine label="HR" value={selectedMine.decisionNote} />}
            </dl>
            {selectedMine.attachment && (
              <a
                href={selectedMine.attachment.dataUrl}
                download={selectedMine.attachment.name}
                className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-violet"
              >
                <Paperclip className="size-3.5" />
                {selectedMine.attachment.name}
              </a>
            )}
            {selectedMine.status === "pending" ? (
              <div className="mt-6 flex justify-end">
                <Button variant="outline" onClick={() => deleteRequest(selectedMine.id)}>Cancel request</Button>
              </div>
            ) : (
              <div className="mt-6 flex justify-center">
                <Button type="button" className="w-full justify-center sm:w-48" onClick={() => setSelectedMine(null)}>
                  Close
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      {selectedHr && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/70 px-4 py-8 backdrop-blur-sm" onClick={closeHrDetails}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="hr-request-title"
            className="w-full max-w-lg rounded-2xl border border-line bg-white p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="relative">
              <button type="button" className="absolute top-0 right-0 rounded-full p-1 text-muted hover:text-violet" aria-label="Close details" onClick={closeHrDetails}>
                <X className="size-5" />
              </button>
              <h2 id="hr-request-title" className="px-8 text-center text-lg font-semibold text-heading">Overtime request</h2>
            </div>
            <dl className="mt-5 space-y-3 rounded-xl border border-line bg-paper/70 px-4 py-3 text-sm">
              <SummaryLine label="Type" value="Overtime" />
              <SummaryLine label="Date" value={formatRequestDay(selectedHr.work_date)} />
              {selectedHr.holiday && <SummaryLine label="Pay" value="Double pay (holiday)" />}
              <SummaryLine
                label="Hours"
                value={
                  selectedHr.time_from && selectedHr.time_to
                    ? `${formatOvertimeWindow(selectedHr)} (${overtimeHoursLabel(selectedHr.time_from, selectedHr.time_to)})`
                    : formatOvertimeWindow(selectedHr)
                }
              />
              <SummaryLine label="Reason" value={selectedHr.reason || "No reason given"} />
              <SummaryLine label="Status" value={overtimeStatusLabel(selectedHr.status)} />
              <SummaryLine label="Filed" value={formatDateTime(selectedHr.created_at)} />
              {selectedHr.decided_at && (
                <SummaryLine
                  label={selectedHr.status === "rejected" ? "Rejected" : "Accepted"}
                  value={formatDateTime(selectedHr.decided_at)}
                />
              )}
              {selectedHr.status === "rejected" && selectedHr.decision_note && (
                <SummaryLine
                  label={selectedHr.decision_note.startsWith("Expired:") ? "Note" : "Your note"}
                  value={selectedHr.decision_note}
                />
              )}
            </dl>
            {selectedHr.status === "pending" && (
              <div className="mt-5 space-y-3">
                {hrDecisionError && <ErrorNote message={hrDecisionError} />}
                {hrRejecting && (
                  <label className="block text-sm font-medium text-heading">
                    Reason for rejection
                    <textarea
                      value={hrNote}
                      onChange={(event) => setHrNote(event.target.value)}
                      rows={3}
                      placeholder="Why are you rejecting this request?"
                      className="mt-1.5 w-full rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-normal text-heading focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
                    />
                  </label>
                )}
                <div className="flex justify-end gap-2">
                  {hrRejecting ? (
                    <>
                      <Button variant="outline" disabled={savingHr !== null} onClick={() => { setHrRejecting(false); setHrDecisionError(null); }}>Back</Button>
                      <Button disabled={savingHr !== null} onClick={() => finishHrDecision("rejected")}>Confirm reject</Button>
                    </>
                  ) : (
                    <>
                      <Button variant="outline" disabled={savingHr !== null} onClick={() => setHrRejecting(true)}>Reject</Button>
                      <Button disabled={savingHr !== null} onClick={() => setConfirmingAccept(true)}>Accept</Button>
                    </>
                  )}
                </div>
              </div>
            )}
            {selectedHr.status !== "pending" && (
              <div className="mt-6 flex justify-center">
                <Button type="button" className="w-full justify-center sm:w-48" onClick={closeHrDetails}>
                  Close
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      {confirmingAccept && selectedHr && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/70 backdrop-blur-sm px-4" onClick={() => !savingHr && setConfirmingAccept(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="accept-title"
            className="w-full max-w-md rounded-2xl border border-line bg-white p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 id="accept-title" className="text-center text-lg font-semibold text-heading">Accept this request?</h3>
            <p className="mt-2 text-center text-sm text-muted">Are you sure you want to accept this overtime request?</p>
            <div className="mt-6 flex justify-center gap-2">
              <Button variant="outline" disabled={savingHr !== null} onClick={() => setConfirmingAccept(false)}>Cancel</Button>
              <Button disabled={savingHr !== null} onClick={() => finishHrDecision("accepted")}>Accept</Button>
            </div>
          </div>
        </div>
      )}

      {savingHr && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/70 backdrop-blur-sm px-6">
          <div role="dialog" aria-modal="true" aria-labelledby="hr-saving-title" aria-busy="true" className="w-full max-w-sm rounded-2xl border border-line bg-white px-8 py-10 text-center shadow-xl">
            <Loader2 className="mx-auto size-10 animate-spin text-violet" aria-hidden />
            <p id="hr-saving-title" className="mt-4 text-lg font-semibold text-heading">
              {savingHr === "accepted" ? "Accepting request" : "Rejecting request"}
            </p>
          </div>
        </div>
      )}

      {hrResult && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/70 backdrop-blur-sm px-6">
          <div role="dialog" aria-modal="true" aria-labelledby="hr-result-title" className="w-full max-w-sm rounded-2xl border border-line bg-white px-8 py-10 text-center shadow-xl">
            {hrResult === "accepted" ? <SentCheck /> : <RejectedMark />}
            <p id="hr-result-title" className="mt-4 text-lg font-semibold text-heading">
              {hrResult === "accepted" ? "Successfully accepted the request" : "Request rejected"}
            </p>
          </div>
        </div>
      )}

      {sent && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy/70 backdrop-blur-sm px-6">
          <div role="dialog" aria-modal="true" aria-labelledby="sent-title" className="w-full max-w-sm rounded-2xl border border-line bg-white px-8 py-10 text-center shadow-xl">
            <SentCheck />
            <p id="sent-title" className="mt-4 text-lg font-semibold text-heading">Successfully sent</p>
          </div>
        </div>
      )}
    </AppShell>
  );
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

function SentCheck() {
  return (
    <>
      <style>{`
        @keyframes sent-ring {
          from { stroke-dashoffset: 201; }
          to { stroke-dashoffset: 0; }
        }
        @keyframes sent-check {
          from { stroke-dashoffset: 48; }
          to { stroke-dashoffset: 0; }
        }
        .sent-ring {
          stroke-dasharray: 201;
          stroke-dashoffset: 201;
          animation: sent-ring 0.55s ease forwards;
        }
        .sent-check {
          stroke-dasharray: 48;
          stroke-dashoffset: 48;
          animation: sent-check 0.35s ease 0.4s forwards;
        }
      `}</style>
      <svg viewBox="0 0 72 72" className="mx-auto size-20" aria-hidden>
        <circle className="sent-ring" cx="36" cy="36" r="32" fill="none" stroke="#059669" strokeWidth="3" />
        <path className="sent-check" d="M22 37.5 32 47.5 51 27" fill="none" stroke="#059669" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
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
