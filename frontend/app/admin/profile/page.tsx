"use client";

import {
  BadgeCheck,
  Briefcase,
  CalendarDays,
  Clock,
  LifeBuoy,
  Lock,
  Mail,
  MapPin,
  Phone,
  Shield,
  UserRound,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Card, ErrorNote, PageBanner } from "@/components/ui";
import { useRequireRole } from "@/lib/auth";
import { photoFromFile, readProfilePhoto, saveProfilePhoto, clearProfilePhotos } from "@/lib/profile-photo";

function detail(value: string) {
  const text = value.trim();
  return text || "—";
}

function Panel({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <Card className="h-full">
      <div className="mb-1 flex items-center gap-2 text-sm font-semibold text-heading">
        <span className="text-violet">{icon}</span>
        {title}
      </div>
      {children}
    </Card>
  );
}

function Field({
  icon,
  label,
  value,
  tone = "default",
}: {
  icon: ReactNode;
  label: string;
  value: string;
  tone?: "default" | "good";
}) {
  return (
    <div className="flex items-start gap-3 py-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-violet/10 text-violet">{icon}</span>
      <div className="min-w-0">
        <p className="text-xs text-muted">{label}</p>
        <p className={`mt-0.5 break-words text-sm font-medium ${tone === "good" ? "text-emerald-600" : "text-heading"}`}>
          {value}
        </p>
      </div>
    </div>
  );
}

export default function ProfilePage() {
  const { user } = useRequireRole("admin");
  const fileRef = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; tone: "good" | "plain" } | null>(null);

  useEffect(() => {
    if (!user) return;
    const stored = readProfilePhoto(user.id);
    setPhoto(stored);
    setSaved(stored);
  }, [user]);

  if (!user) return null;

  const initial = user.name.trim().charAt(0).toUpperCase() || "H";
  const job = detail(user.position ?? "");

  async function onFile(file: File | undefined) {
    if (!file) return;
    try {
      const dataUrl = await photoFromFile(file);
      setPhoto(dataUrl);
      setNotice(null);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read that photo.");
    }
  }

  function removePhoto() {
    setPhoto(null);
    setNotice(null);
  }

  function savePhoto() {
    if (photo) saveProfilePhoto(user.id, photo);
    else clearProfilePhotos();
    setSaved(photo);
    setError(null);
    setNotice({ text: "Photo saved.", tone: "good" });
  }

  return (
    <>
      <PageBanner art="profile" title="My Profile" subtitle="Manage your HR account and personal information." />
      {error && (
        <div className="mb-6">
          <ErrorNote message={error} />
        </div>
      )}
      {notice && (
        <p
          role="status"
          className={`mb-6 rounded-xl border px-4 py-3 text-sm ${
            notice.tone === "good"
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border-line bg-paper text-heading"
          }`}
        >
          {notice.text}
        </p>
      )}

      <Card className="mb-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="relative shrink-0">
            {photo ? (
              <img src={photo} alt="" className="size-16 rounded-full object-cover" />
            ) : (
              <span className="grid size-16 place-items-center rounded-full bg-violet text-xl font-semibold text-white">
                {initial}
              </span>
            )}
            <span className="absolute right-0 bottom-0 size-3.5 rounded-full border-2 border-white bg-emerald-500" aria-hidden />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-lg font-semibold text-heading">{user.name}</h2>
            <p className="text-sm text-muted">{job === "—" ? "HR" : job}</p>
            <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600">
              <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden />
              Active account
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => {
                void onFile(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
            <Button type="button" onClick={() => fileRef.current?.click()}>
              Edit profile
            </Button>
            {photo && (
              <Button type="button" variant="ghost" onClick={removePhoto}>
                Remove
              </Button>
            )}
            <Button type="button" variant="outline" onClick={savePhoto} disabled={photo === saved}>
              Save
            </Button>
          </div>
        </div>
        <p className="mt-3 text-xs text-muted">Press Save to keep this photo for this browser session.</p>
      </Card>

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Panel icon={<UserRound className="size-4" />} title="Personal information">
          <Field icon={<UserRound className="size-4" />} label="Full name" value={user.name} />
          <Field icon={<Mail className="size-4" />} label="Email address" value={user.email} />
          <Field icon={<Phone className="size-4" />} label="Contact number" value="—" />
          <Field icon={<MapPin className="size-4" />} label="Address" value={detail(user.location ?? "")} />
        </Panel>

        <Panel icon={<Briefcase className="size-4" />} title="Employment details">
          <Field icon={<Briefcase className="size-4" />} label="Job position" value={job} />
          <Field icon={<Clock className="size-4" />} label="Employment type" value="—" />
          <Field icon={<CalendarDays className="size-4" />} label="Date hired" value="—" />
        </Panel>

        <div className="flex flex-col gap-4">
          <Panel icon={<Shield className="size-4" />} title="Account information">
            <Field icon={<Shield className="size-4" />} label="Account role" value="HR" />
            <Field icon={<BadgeCheck className="size-4" />} label="Account status" value="Active" tone="good" />
            <Field icon={<Clock className="size-4" />} label="Last login" value="—" />
          </Panel>
          <Card>
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-heading">
              <Lock className="size-4 text-violet" />
              Security
            </div>
            <p className="text-sm text-muted">Keep your account secure by using a strong password and updating it regularly.</p>
            <Button
              type="button"
              variant="outline"
              className="mt-4"
              onClick={() => setNotice({ text: "Password changes are not available yet.", tone: "plain" })}
            >
              Change password
            </Button>
          </Card>
        </div>
      </div>

      <Card className="mt-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-violet/10 text-violet">
              <LifeBuoy className="size-4" />
            </span>
            <div>
              <p className="text-sm font-semibold text-heading">Need help?</p>
              <p className="mt-0.5 text-sm text-muted">
                If you have any questions or need assistance, please contact your system administrator.
              </p>
            </div>
          </div>
          <Button type="button" variant="outline" onClick={() => setNotice({ text: "Contact your system administrator for help.", tone: "plain" })}>
            Contact support
          </Button>
        </div>
      </Card>
    </>
  );
}
