"use client";

import { useEffect, useRef, useState } from "react";
import { AppShell, FullPageLoading } from "@/components/app-shell";
import { Button, Card, ErrorNote, PageTitle } from "@/components/ui";
import { useRequireRole } from "@/lib/auth";
import { photoFromFile, readProfilePhoto, saveProfilePhoto, clearProfilePhotos } from "@/lib/profile-photo";

function detail(value: string) {
  const text = value.trim();
  return text || "—";
}

export default function ProfilePage() {
  const { ready, user } = useRequireRole("admin");
  const fileRef = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    const stored = readProfilePhoto(user.id);
    setPhoto(stored);
    setSaved(stored);
  }, [user]);

  if (!ready || !user) return <FullPageLoading />;

  const initial = user.name.trim().charAt(0).toUpperCase() || "H";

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
    setNotice("Photo saved.");
  }

  return (
    <AppShell>
      <PageTitle center title="Profile" />
      {error && (
        <div className="mb-6 max-w-2xl">
          <ErrorNote message={error} />
        </div>
      )}
      {notice && (
        <p role="status" className="mb-6 max-w-2xl rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {notice}
        </p>
      )}
      <Card className="max-w-2xl">
        <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center">
          {photo ? (
            <img src={photo} alt="" className="size-16 shrink-0 rounded-full object-cover" />
          ) : (
            <span className="grid size-16 shrink-0 place-items-center rounded-full bg-violet text-lg font-semibold text-white">
              {initial}
            </span>
          )}
          <div className="min-w-0 sm:flex-1">
            <h2 className="break-words text-lg font-semibold text-heading">{user.name}</h2>
            <p className="text-sm text-muted">HR</p>
            <p className="mt-1 text-xs text-muted">Press Save to keep this photo for this browser session.</p>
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
            <Button type="button" variant="outline" onClick={() => fileRef.current?.click()}>
              Upload photo
            </Button>
            {photo && (
              <Button type="button" variant="ghost" onClick={removePhoto}>
                Remove
              </Button>
            )}
          </div>
        </div>
        <dl className="mt-6 space-y-2 text-sm">
          <div className="flex items-center justify-between gap-4 rounded-xl border border-line bg-paper/70 px-3 py-2.5">
            <dt className="text-muted">Email</dt>
            <dd className="text-right font-medium text-heading">{user.email}</dd>
          </div>
          <div className="flex items-center justify-between gap-4 rounded-xl border border-line bg-paper/70 px-3 py-2.5">
            <dt className="text-muted">Job</dt>
            <dd className="text-right font-medium text-heading">{detail(user.position ?? "")}</dd>
          </div>
          <div className="flex items-center justify-between gap-4 rounded-xl border border-line bg-paper/70 px-3 py-2.5">
            <dt className="text-muted">Location</dt>
            <dd className="text-right font-medium text-heading">{detail(user.location ?? "")}</dd>
          </div>
          <div className="flex items-center justify-between gap-4 rounded-xl border border-line bg-paper/70 px-3 py-2.5">
            <dt className="text-muted">Role</dt>
            <dd className="text-right font-medium text-heading">HR</dd>
          </div>
        </dl>
        <Button type="button" className="mt-6" onClick={savePhoto} disabled={photo === saved}>
          Save
        </Button>
      </Card>
    </AppShell>
  );
}
