"use client";

import { Building2, Mail, MapPin, Phone, Shield, User } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { AppShell, FullPageLoading } from "@/components/app-shell";
import { OnboardingCoach } from "@/components/onboarding-coach";
import { ChangePassword, PhotoAvatar } from "@/components/profile-account";
import { Button, Card, LoadError, LoadingState, PageBanner, StatCard } from "@/components/ui";
import { api, type PayrollDetail } from "@/lib/api";
import { errorMessage, loadErrorMessage } from "@/lib/errors";
import { useAuth, needsOnboarding, useRequireRole } from "@/lib/auth";
import { formatPeso, MANILA_TIME_ZONE, manilaYear } from "@/lib/format";

function InfoRow({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-start gap-3 py-3 border-b border-line last:border-0">
      <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl bg-violet/10 text-violet">
        {icon}
      </span>
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">{label}</p>
        <p className="mt-0.5 text-sm font-medium text-heading">{value || "—"}</p>
      </div>
    </div>
  );
}

const fieldClass =
  "mt-1.5 w-full rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-normal text-heading focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20";

function joinedLabel(value: string | undefined): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString("en-PH", { timeZone: MANILA_TIME_ZONE, month: "long", day: "numeric", year: "numeric" });
}

function joinedMonth(value: string | undefined): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
  }).format(parsed);
  return /^\d{4}-\d{2}$/.test(parts) ? parts : null;
}

export default function ProfilePage() {
  const { ready } = useRequireRole("employee");
  const { user, updateUser } = useAuth();
  const [yearData, setYearData] = useState<PayrollDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const setup = needsOnboarding(user);

  useEffect(() => {
    if (!ready) return;
    api
      .months()
      .then((months) => {
        const year = manilaYear();
        const ym = months.filter((m) => m.startsWith(`${year}-`));
        if (ym.length === 0) {
          setError(null);
          setLoading(false);
          return;
        }
        return Promise.all(ym.map((m) => api.mySalary(m))).then((rows) => {
          setYearData(rows);
          setError(null);
          setLoading(false);
        });
      })
      .catch((e: unknown) => { setError(loadErrorMessage(e, "your profile")); setLoading(false); });
  }, [ready, reloadKey]);

  const records = useMemo(() => {
    const start = joinedMonth(user?.joined_at);
    if (!start) {
      return yearData.filter((row) => row.days_worked > 0 || row.ot_days > 0 || row.total_salary > 0);
    }
    return yearData.filter((row) => row.month >= start);
  }, [yearData, user?.joined_at]);

  const stats = useMemo(() => {
    if (records.length === 0) return null;
    const ytd = records.reduce((s, d) => s + d.total_salary, 0);
    const totalDays = records.reduce((s, d) => s + d.days_worked, 0);
    const totalOt = records.reduce((s, d) => s + d.ot_days, 0);
    return { ytd, totalDays, totalOt, monthCount: records.length };
  }, [records]);

  const joined = joinedLabel(user?.joined_at);

  useEffect(() => {
    if (!user?.must_complete_profile || user.must_change_password) return;
    setName(user.name ?? "");
    setEmail(user.email ?? "");
    setAddress(user.location ?? "");
    setPhone(user.phone ?? "");
    setFormError(null);
    setEditing(true);
  }, [user?.id, user?.must_complete_profile, user?.must_change_password, user?.name, user?.email, user?.location, user?.phone]);

  function startEdit() {
    setName(user?.name ?? "");
    setEmail(user?.email ?? "");
    setAddress(user?.location ?? "");
    setPhone(user?.phone ?? "");
    setFormError(null);
    setEditing(true);
  }

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      if (user?.must_complete_profile && (!address.trim() || !phone.trim())) {
        setFormError("Add your home address and contact number.");
        return;
      }
      updateUser(
        await api.updateProfile({
          name: name.trim(),
          email: email.trim(),
          location: address.trim(),
          phone: phone.trim(),
        }),
      );
      setEditing(false);
    } catch (e) {
      setFormError(errorMessage(e, "Could not save the profile."));
    } finally {
      setSaving(false);
    }
  }

  if (!ready) return <FullPageLoading />;

  return (
    <AppShell>
      <PageBanner art="profile" title="My Profile" subtitle="Manage your personal information and account settings." />

      {error && (
        <Card className="mb-6">
          <LoadError message={error} onRetry={() => setReloadKey((n) => n + 1)} />
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
        {/* Avatar card */}
        <div className="space-y-6">
          <Card className="flex flex-col items-center py-8 text-center">
            <PhotoAvatar name={user?.name ?? ""} photo={user?.photo} />
            <h2 className="mt-4 text-xl font-semibold text-heading">{user?.name}</h2>
            <p className="mt-1 capitalize text-sm text-muted">{user?.role}</p>
            {user?.position && (
              <span className="mt-3 inline-flex items-center rounded-full bg-violet/10 px-3 py-1 text-xs font-semibold text-violet">
                {user.position}
              </span>
            )}
            {joined && <p className="mt-4 text-xs text-muted">Joined {joined}</p>}
            {!editing && (
              <Button
                type="button"
                data-onboard={user?.must_change_password ? undefined : "edit-profile"}
                className={`mt-4 ${user?.must_change_password ? "pointer-events-none opacity-40" : "relative z-[56]"}`}
                disabled={Boolean(user?.must_change_password)}
                onClick={startEdit}
              >
                Edit profile
              </Button>
            )}
          </Card>

          {/* Year stats */}
          {loading ? (
            <Card>
              <LoadingState layout="block" label="Loading summary" />
            </Card>
          ) : stats && (
            <Card>
              <h3 className="mb-4 text-sm font-semibold uppercase tracking-[0.12em] text-muted">
                {manilaYear()} Summary
              </h3>
              <div className="space-y-3">
                <div className="flex justify-between text-sm">
                  <span className="text-muted">Earned YTD</span>
                  <span className="font-semibold text-heading tabular-nums">{formatPeso(stats.ytd)}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-muted">Days worked</span>
                  <span className="font-semibold text-heading tabular-nums">{stats.totalDays}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-muted">OT days</span>
                  <span className="font-semibold text-heading tabular-nums">{stats.totalOt}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-muted">Months on record</span>
                  <span className="font-semibold text-heading tabular-nums">{stats.monthCount}</span>
                </div>
              </div>
            </Card>
          )}
        </div>

        {/* Details */}
        <div className="space-y-6">
          <div
            data-onboard={editing ? "profile-form" : undefined}
            className={editing ? "relative z-[56] scroll-mt-40" : undefined}
          >
          <Card>
            <h3 className="mb-2 text-xl font-semibold text-heading">Account Details</h3>
            {editing ? (
              <form className="mt-4 space-y-3" onSubmit={saveProfile}>
                <label className="block text-sm font-medium text-heading">
                  Full name
                  <input className={fieldClass} value={name} onChange={(event) => setName(event.target.value)} required />
                </label>
                <label className="block text-sm font-medium text-heading">
                  Email
                  <input
                    type="email"
                    className={fieldClass}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                  />
                </label>
                <label className="block text-sm font-medium text-heading">
                  Address
                  <input className={fieldClass} value={address} onChange={(event) => setAddress(event.target.value)} required={Boolean(user?.must_complete_profile)} />
                </label>
                <label className="block text-sm font-medium text-heading">
                  Contact number
                  <input className={fieldClass} value={phone} onChange={(event) => setPhone(event.target.value)} required={Boolean(user?.must_complete_profile)} />
                </label>
                {formError && <p className="text-sm text-red-600">{formError}</p>}
                <div className="flex gap-3 pt-1">
                  <Button type="submit" disabled={saving}>
                    {saving ? "Saving…" : "Save"}
                  </Button>
                  {!user?.must_complete_profile && (
                    <Button type="button" variant="outline" disabled={saving} onClick={() => setEditing(false)}>
                      Cancel
                    </Button>
                  )}
                </div>
              </form>
            ) : (
              <div className="mt-4">
                <InfoRow icon={<User className="size-4" />} label="Full Name" value={user?.name ?? "—"} />
                <InfoRow icon={<Mail className="size-4" />} label="Email" value={user?.email ?? "—"} />
                <InfoRow
                  icon={<Shield className="size-4" />}
                  label="Role"
                  value={user?.role ? user.role.charAt(0).toUpperCase() + user.role.slice(1) : "—"}
                />
                <InfoRow icon={<Building2 className="size-4" />} label="Position" value={user?.position ?? "—"} />
                <InfoRow icon={<MapPin className="size-4" />} label="Address" value={user?.location ?? "—"} />
                <InfoRow icon={<Phone className="size-4" />} label="Contact number" value={user?.phone ?? "—"} />
              </div>
            )}
          </Card>
          </div>

          <ChangePassword />

          {/* Year-to-date stat cards */}
          {!loading && stats && (
            <div className="grid gap-4 sm:grid-cols-2">
              <StatCard
                accent
                label="Total earned this year"
                value={formatPeso(stats.ytd)}
                hint={`${stats.monthCount} month${stats.monthCount === 1 ? "" : "s"} of payroll`}
              />
              <StatCard
                label="Days worked this year"
                value={stats.totalDays}
                hint={`${stats.totalOt} overtime day${stats.totalOt !== 1 ? "s" : ""}`}
              />
            </div>
          )}

          {/* Payroll history table */}
          {!loading && records.length > 0 && (
            <Card>
              <h3 className="mb-4 text-xl font-semibold text-heading">Recent Payroll</h3>
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-xs uppercase tracking-[0.12em] text-muted">
                    <th className="pb-3 font-semibold">Month</th>
                    <th className="pb-3 text-right font-semibold">Days</th>
                    <th className="pb-3 text-right font-semibold">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {[...records]
                    .sort((a, b) => b.month.localeCompare(a.month))
                    .slice(0, 6)
                    .map((r) => {
                      const [y, m] = r.month.split("-").map(Number);
                      const label = new Date(y, m - 1, 1).toLocaleDateString("en-PH", { month: "long", year: "numeric" });
                      return (
                        <tr key={r.month} className="border-b border-line/60 last:border-0">
                          <td className="py-3 font-medium text-heading">{label}</td>
                          <td className="py-3 text-right tabular-nums text-muted">{r.days_worked}d</td>
                          <td className="py-3 text-right font-semibold tabular-nums text-heading">
                            {formatPeso(r.total_salary)}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </Card>
          )}
        </div>
      </div>
      {setup && <OnboardingCoach step={user?.must_change_password ? "password" : "profile"} />}
    </AppShell>
  );
}
