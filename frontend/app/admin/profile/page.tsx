"use client";

import { Building2, Mail, MapPin, Phone, Shield, User } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { OnboardingCoach } from "@/components/onboarding-coach";
import { ChangePassword, PhotoAvatar } from "@/components/profile-account";
import { Button, Card, LoadingState, PageBanner } from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/errors";
import { needsOnboarding, useAuth, useRequireRole } from "@/lib/auth";

function InfoRow({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-start gap-3 border-b border-line py-3 last:border-0">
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
  return parsed.toLocaleDateString("en-PH", { month: "long", day: "numeric", year: "numeric" });
}

function jobTitle(position: string): string {
  const value = position.trim();
  if (!value) return "";
  if (value.toLowerCase() === "hr") return "Human Resources";
  return value;
}

export default function ProfilePage() {
  const { ready } = useRequireRole("admin");
  const { user, updateUser } = useAuth();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const setup = needsOnboarding(user);

  useEffect(() => {
    if (!user?.must_complete_profile || user.must_change_password) return;
    setName(user.name ?? "");
    setAddress(user.location ?? "");
    setPhone(user.phone ?? "");
    setFormError(null);
    setEditing(true);
  }, [user?.id, user?.must_complete_profile, user?.must_change_password, user?.name, user?.location, user?.phone]);

  if (!ready || !user) return <LoadingState layout="list" label="Loading profile" />;

  const position = jobTitle(user.position ?? "");
  const joined = joinedLabel(user.joined_at);

  function startEdit() {
    setName(user?.name ?? "");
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
          email: user?.email ?? "",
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

  return (
    <>
      <PageBanner art="profile" title="My Profile" subtitle="Manage your personal information and account settings." />

      <div className="grid items-start gap-6 lg:grid-cols-[280px_1fr]">
        <Card className="flex h-fit flex-col items-center py-8 text-center">
          <PhotoAvatar name={user.name} photo={user.photo} />
          <h2 className="mt-4 text-xl font-semibold text-heading">{user.name}</h2>
          <p className="mt-1 text-sm text-muted">Human Resources</p>
          {position && (
            <span className="mt-3 inline-flex items-center rounded-full bg-violet/10 px-3 py-1 text-xs font-semibold text-violet">
              {position}
            </span>
          )}
          {joined && <p className="mt-4 text-xs text-muted">Joined {joined}</p>}
          {!editing && (
            <Button
              type="button"
              data-onboard={user.must_change_password ? undefined : "edit-profile"}
              className={`mt-4 ${user.must_change_password ? "pointer-events-none opacity-40" : "relative z-[56]"}`}
              disabled={Boolean(user.must_change_password)}
              onClick={startEdit}
            >
              Edit profile
            </Button>
          )}
        </Card>

        <div className="space-y-6">
          <div data-onboard={editing ? "profile-form" : undefined} className={editing ? "relative z-[56] scroll-mt-40" : undefined}>
          <Card>
            <h3 className="mb-2 text-xl font-semibold text-heading">Account Details</h3>
            {editing ? (
              <form className="mt-4 space-y-3" onSubmit={saveProfile}>
                <label className="block text-sm font-medium text-heading">
                  Full name
                  <input className={fieldClass} value={name} onChange={(event) => setName(event.target.value)} required />
                </label>
                <label className="block text-sm font-medium text-heading">
                  Address
                  <input className={fieldClass} value={address} onChange={(event) => setAddress(event.target.value)} required={Boolean(user.must_complete_profile)} />
                </label>
                <label className="block text-sm font-medium text-heading">
                  Contact number
                  <input className={fieldClass} value={phone} onChange={(event) => setPhone(event.target.value)} required={Boolean(user.must_complete_profile)} />
                </label>
                {formError && <p className="text-sm text-red-600">{formError}</p>}
                <div className="flex gap-3 pt-1">
                  <Button type="submit" disabled={saving}>
                    {saving ? "Saving…" : "Save"}
                  </Button>
                  {!user.must_complete_profile && (
                    <Button type="button" variant="outline" disabled={saving} onClick={() => setEditing(false)}>
                      Cancel
                    </Button>
                  )}
                </div>
              </form>
            ) : (
              <div className="mt-4">
                <InfoRow icon={<User className="size-4" />} label="Full Name" value={user.name} />
                <InfoRow icon={<Mail className="size-4" />} label="Email" value={user.email} />
                <InfoRow icon={<Shield className="size-4" />} label="Role" value="Human Resources" />
                <InfoRow icon={<Building2 className="size-4" />} label="Position" value={position || "—"} />
                <InfoRow icon={<MapPin className="size-4" />} label="Address" value={user.location?.trim() || "—"} />
                <InfoRow icon={<Phone className="size-4" />} label="Contact number" value={user.phone?.trim() || "—"} />
              </div>
            )}
          </Card>
          </div>
          <ChangePassword />
        </div>
      </div>
      {setup && <OnboardingCoach step={user.must_change_password ? "password" : "profile"} />}
    </>
  );
}
