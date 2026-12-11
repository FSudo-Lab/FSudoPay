"use client";

import { Bell, CircleDollarSign, Settings, UserRound } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button, Card, ErrorNote, LoadError, LoadingState, PageBanner } from "@/components/ui";
import { api, notifyNotificationsChanged, type NotificationItem } from "@/lib/api";
import { errorMessage, loadErrorMessage } from "@/lib/errors";
import { useRequireRole } from "@/lib/auth";
import { MANILA_TIME_ZONE } from "@/lib/format";
import {
  isSessionRequest,
  markAllSessionRequestsRead,
  markSessionRequestRead,
  readSessionRequests,
} from "@/lib/session-requests";

const ICONS: Record<string, ReactNode> = {
  employee: <UserRound className="size-4" />,
  payroll: <CircleDollarSign className="size-4" />,
  settings: <Settings className="size-4" />,
};

export default function NotificationsPage() {
  const { ready } = useRequireRole("admin");
  const [rows, setRows] = useState<NotificationItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [listTick, setListTick] = useState(0);

  useEffect(() => {
    if (!ready) return;
    function load() {
      api
        .notifications()
        .then((items) => {
          setRows(mergeRequests(items));
          setError(null);
        })
        .catch((e: unknown) => setError(loadErrorMessage(e, "notifications")))
        .finally(() => setLoading(false));
    }
    load();
    window.addEventListener("fsudopay-notifications", load);
    return () => window.removeEventListener("fsudopay-notifications", load);
  }, [ready, listTick]);

  async function markOne(id: string) {
    const current = rows.find((row) => row.id === id);
    if (!current || current.read) return;
    if (isSessionRequest(id)) {
      markSessionRequestRead(id);
      setRows((items) => items.map((row) => (row.id === id ? { ...row, read: true } : row)));
      return;
    }
    try {
      const updated = await api.markNotificationRead(id);
      setRows((items) => items.map((row) => (row.id === id ? updated : row)));
      notifyNotificationsChanged();
    } catch (e) {
      setError(errorMessage(e, "Could not update the notification."));
    }
  }

  async function markAll() {
    setBusy(true);
    try {
      markAllSessionRequestsRead();
      await api.markAllNotificationsRead();
      setRows((items) => items.map((row) => ({ ...row, read: true })));
      notifyNotificationsChanged();
    } catch (e) {
      setError(errorMessage(e, "Could not update notifications."));
    } finally {
      setBusy(false);
    }
  }

  const unread = rows.filter((row) => !row.read).length;

  return (
    <>
      <PageBanner art="notifications" title="Notifications" subtitle="Updates about employees, leave, and payroll." />
      {error && rows.length > 0 && (
        <div className="mb-6">
          <ErrorNote message={error} />
        </div>
      )}
      {loading ? (
        <LoadingState layout="list" label="Loading notifications" />
      ) : error && rows.length === 0 ? (
        <Card>
          <LoadError message={error} onRetry={() => setListTick((n) => n + 1)} />
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <p className="text-sm text-muted">No notifications yet.</p>
        </Card>
      ) : (
        <>
        <div className="mb-3 flex justify-end">
          <Button variant="outline" disabled={busy || unread === 0} onClick={markAll}>
            Mark all as read
          </Button>
        </div>
        <ul className="space-y-3">
          {rows.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                onClick={() => markOne(row.id)}
                className={`flex w-full items-start gap-3 rounded-2xl border px-4 py-4 text-left transition ${
                  row.read ? "border-line bg-white" : "border-violet/30 bg-violet/5"
                }`}
              >
                <span className={`mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl ${row.read ? "bg-paper text-muted" : "bg-violet text-white"}`}>
                  {ICONS[row.kind] ?? <Bell className="size-4" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-heading">{row.title}</span>
                    {!row.read && <span className="size-2 rounded-full bg-violet" aria-label="Unread" />}
                  </span>
                  <span className="mt-1 block text-sm text-muted">{row.message}</span>
                  <span className="mt-2 block text-xs text-muted">{formatWhen(row.created_at)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        </>
      )}
    </>
  );
}

function mergeRequests(rows: NotificationItem[]) {
  const sessionIds = new Set(readSessionRequests().map((row) => row.id));
  return [...readSessionRequests(), ...rows.filter((row) => !sessionIds.has(row.id))].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  );
}

function formatWhen(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-PH", { timeZone: MANILA_TIME_ZONE, month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}
