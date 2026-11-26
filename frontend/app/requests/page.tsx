"use client";

import { CheckCircle2, Clock, Paperclip, XCircle } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AppShell, FullPageLoading } from "@/components/app-shell";
import { Button, Card, ErrorNote, PageBanner } from "@/components/ui";
import { api, type NotificationItem } from "@/lib/api";
import { useAuth, useRequireRole } from "@/lib/auth";

type RequestType = "overtime" | "leave" | "half-day";
type RequestStatus = "pending" | "approved" | "rejected";

interface EmployeeRequest {
  id: string;
  type: RequestType;
  date: string;
  reason: string;
  status: RequestStatus;
  submittedAt: string;
  attachment?: { name: string; dataUrl: string };
}

const TYPE_LABEL: Record<RequestType, string> = {
  overtime: "Overtime",
  leave: "Leave",
  "half-day": "Half Day",
};

const TYPE_COLOR: Record<RequestType, string> = {
  overtime: "bg-violet/10 text-violet",
  leave: "bg-emerald-50 text-emerald-700",
  "half-day": "bg-amber-50 text-amber-700",
};

const STATUS_ICON: Record<RequestStatus, ReactNode> = {
  pending: <Clock className="size-3.5" />,
  approved: <CheckCircle2 className="size-3.5" />,
  rejected: <XCircle className="size-3.5" />,
};

const STATUS_COLOR: Record<RequestStatus, string> = {
  pending: "bg-amber-50 text-amber-700",
  approved: "bg-emerald-50 text-emerald-700",
  rejected: "bg-red-50 text-red-700",
};

function loadRequests(userId: string): EmployeeRequest[] {
  try {
    const raw = localStorage.getItem(`fsudopay.requests.${userId}`);
    return raw ? (JSON.parse(raw) as EmployeeRequest[]) : [];
  } catch {
    return [];
  }
}

function saveRequests(userId: string, requests: EmployeeRequest[]) {
  try {
    localStorage.setItem(`fsudopay.requests.${userId}`, JSON.stringify(requests));
  } catch {
    /* ignore */
  }
}

export default function RequestsPage() {
  const { ready } = useRequireRole("employee");
  const { user } = useAuth();
  const [tab, setTab] = useState<"mine" | "from-hr">("mine");
  const [requests, setRequests] = useState<EmployeeRequest[]>([]);
  const [hrNotifications, setHrNotifications] = useState<NotificationItem[]>([]);
  const [hrError, setHrError] = useState<string | null>(null);

  // Form state
  const [type, setType] = useState<RequestType>("leave");
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  const [attachment, setAttachment] = useState<{ name: string; dataUrl: string } | null>(null);
  const [formError, setFormError] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!ready || !user) return;
    setRequests(loadRequests(user.id));
  }, [ready, user]);

  useEffect(() => {
    if (!ready) return;
    api
      .notifications()
      .then((rows) => setHrNotifications(rows))
      .catch(() => setHrError("Could not load HR messages."));
  }, [ready]);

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

  function submitRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!date) { setFormError("Please select a date."); return; }
    if (!reason.trim()) { setFormError("Please enter a reason."); return; }
    if (!user) return;

    const newReq: EmployeeRequest = {
      id: crypto.randomUUID(),
      type,
      date,
      reason: reason.trim(),
      status: "pending",
      submittedAt: new Date().toISOString(),
      attachment: attachment ?? undefined,
    };

    const updated = [newReq, ...requests];
    setRequests(updated);
    saveRequests(user.id, updated);
    setDate("");
    setReason("");
    clearAttachment();
    setFormError("");
    setSubmitted(true);
    setTimeout(() => setSubmitted(false), 3000);
  }

  function deleteRequest(id: string) {
    if (!user) return;
    const updated = requests.filter((r) => r.id !== id);
    setRequests(updated);
    saveRequests(user.id, updated);
  }

  if (!ready) return <FullPageLoading />;

  return (
    <AppShell>
      <PageBanner art="requests" title="Requests" subtitle="Leave and overtime requests you have sent." />

      {/* Tabs */}
      <div className="mb-6 flex gap-1 rounded-2xl border border-line bg-white p-1 w-fit">
        {(["mine", "from-hr"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`rounded-xl px-5 py-2 text-sm font-semibold transition ${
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
            {submitted && (
              <div className="mb-4 flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">
                <CheckCircle2 className="size-4 shrink-0" /> Request submitted successfully.
              </div>
            )}
            {formError && (
              <div className="mb-4">
                <ErrorNote message={formError} />
              </div>
            )}
            <form onSubmit={submitRequest} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-heading">
                    Request Type
                  </label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as RequestType)}
                    className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm text-heading focus:outline-none focus:ring-2 focus:ring-violet/40"
                  >
                    <option value="leave">Leave</option>
                    <option value="overtime">Overtime</option>
                    <option value="half-day">Half Day</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-heading">
                    Date
                  </label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    min={new Date().toISOString().slice(0, 10)}
                    className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm text-heading focus:outline-none focus:ring-2 focus:ring-violet/40"
                  />
                </div>
              </div>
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
                <Button type="submit">Submit Request</Button>
              </div>
            </form>
          </Card>

          {/* My request list */}
          <Card>
            <h2 className="mb-5 text-xl font-semibold text-heading">
              My Requests{" "}
              <span className="ml-1 text-base font-normal text-muted">({requests.length})</span>
            </h2>
            {requests.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted">No requests submitted yet.</p>
            ) : (
              <div className="space-y-3">
                {requests.map((req) => (
                  <div
                    key={req.id}
                    className="rounded-xl border border-line px-4 py-3"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${TYPE_COLOR[req.type]}`}>
                          {TYPE_LABEL[req.type]}
                        </span>
                        <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_COLOR[req.status]}`}>
                          {STATUS_ICON[req.status]}
                          {req.status.charAt(0).toUpperCase() + req.status.slice(1)}
                        </span>
                        <span className="text-sm font-medium text-heading">
                          {new Date(req.date).toLocaleDateString("en-PH", { year: "numeric", month: "long", day: "numeric" })}
                        </span>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-xs text-muted">
                          {new Date(req.submittedAt).toLocaleDateString("en-PH", { month: "short", day: "numeric" })}
                        </p>
                        {req.status === "pending" && (
                          <button
                            type="button"
                            onClick={() => deleteRequest(req.id)}
                            className="mt-1 text-xs text-red-500 hover:text-red-700"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </div>
                    {req.reason && (
                      <p className="mt-2 text-sm text-muted">{req.reason}</p>
                    )}
                    {req.attachment && (
                      <a
                        href={req.attachment.dataUrl}
                        download={req.attachment.name}
                        className="mt-2 inline-flex items-center gap-1 rounded-full border border-violet/30 px-2.5 py-0.5 text-xs font-medium text-violet hover:bg-violet/5"
                      >
                        <Paperclip className="size-3" />
                        {req.attachment.name}
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === "from-hr" && (
        <Card>
          <h2 className="mb-5 text-xl font-semibold text-heading">Messages from HR</h2>
          {hrError && (
            <div className="mb-4">
              <ErrorNote message={hrError} />
            </div>
          )}
          {hrNotifications.length === 0 && !hrError ? (
            <p className="py-6 text-center text-sm text-muted">No messages from HR at this time.</p>
          ) : (
            <div className="space-y-3">
              {hrNotifications.map((n) => (
                <div
                  key={n.id}
                  className={`rounded-xl border px-4 py-4 ${n.read ? "border-line bg-white" : "border-violet/30 bg-violet/5"}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-heading">{n.title}</p>
                      <p className="mt-1 text-sm text-muted">{n.message}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-xs text-muted">
                        {new Date(n.created_at).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" })}
                      </p>
                      {!n.read && (
                        <span className="mt-1 inline-block rounded-full bg-violet px-2 py-0.5 text-[10px] font-bold text-white">
                          New
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </AppShell>
  );
}
