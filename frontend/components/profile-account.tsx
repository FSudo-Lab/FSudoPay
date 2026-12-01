"use client";

import { ArrowRight, Camera, Eye, EyeOff, Loader2, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui";
import { api, ApiError, type User } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { photoFromFile } from "@/lib/profile-photo";

export function PhotoAvatar({ name, photo }: { name: string; photo?: string }) {
  const { updateUser } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const initials = name
    .trim()
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase() || "?";

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const next = await photoFromFile(file);
      updateUser(await api.setPhoto(next));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : e instanceof Error ? e.message : "Could not save that photo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-center">
      <div className="relative">
        {photo ? (
          <img src={photo} alt="" className="size-24 rounded-full object-cover shadow-lg" />
        ) : (
          <div className="grid size-24 place-items-center rounded-full bg-linear-to-br from-navy to-violet text-3xl font-bold text-white shadow-lg">
            {initials}
          </div>
        )}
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
        <button
          type="button"
          className="absolute right-0 bottom-0 grid size-8 place-items-center rounded-full bg-navy text-white shadow-md hover:bg-navy-hover disabled:opacity-60"
          aria-label="Upload photo"
          disabled={busy}
          onClick={() => fileRef.current?.click()}
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Camera className="size-4" />}
        </button>
      </div>
      {error && <p className="mt-2 max-w-56 text-xs text-magenta">{error}</p>}
    </div>
  );
}

const passwordClass =
  "w-full rounded-xl border border-line bg-white py-2.5 pr-11 pl-4 text-sm font-normal text-heading focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20";

function PasswordField({
  label,
  value,
  onChange,
  autoComplete,
  shown,
  onToggle,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  shown: boolean;
  onToggle: () => void;
}) {
  return (
    <label className="block text-sm font-medium text-heading">
      {label}
      <span className="relative mt-1.5 block">
        <input
          type={shown ? "text" : "password"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={passwordClass}
          autoComplete={autoComplete}
          required
        />
        <button
          type="button"
          className="absolute top-1/2 right-3 -translate-y-1/2 text-muted hover:text-violet"
          aria-label={shown ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          onClick={onToggle}
        >
          {shown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </span>
    </label>
  );
}

export function ChangePassword() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const email = user?.email ?? "";

  useEffect(() => {
    if (!forgotOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setForgotOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [forgotOpen]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSaved(false);
    if (newPassword.length < 4) {
      setError("Use at least 4 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("The new passwords do not match.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSaved(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not change the password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="relative overflow-hidden rounded-2xl border border-violet/15 bg-linear-to-r from-violet/15 via-lilac/40 to-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-linear-to-br from-violet to-magenta text-white shadow-lg shadow-violet/30">
          <ShieldCheck className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-semibold text-heading">Change password</h3>
          <p className="mt-1 text-sm text-muted">Keep your account secure by updating your password regularly.</p>
        </div>
        {!open && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-full bg-violet px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-violet/25 transition hover:bg-navy-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50 sm:self-center"
          >
            Change password
            <ArrowRight className="size-4" />
          </button>
        )}
      </div>
      {open && (
        <form className="mt-5 space-y-3 border-t border-violet/15 pt-5" onSubmit={onSubmit}>
          <div>
            <PasswordField
              label="Current password"
              value={currentPassword}
              onChange={setCurrentPassword}
              autoComplete="current-password"
              shown={showCurrent}
              onToggle={() => setShowCurrent((value) => !value)}
            />
            <button
              type="button"
              className="mt-2 text-sm font-medium text-violet underline underline-offset-2 hover:text-navy"
              onClick={() => setForgotOpen(true)}
            >
              Forgot password
            </button>
          </div>
          <PasswordField
            label="New password"
            value={newPassword}
            onChange={setNewPassword}
            autoComplete="new-password"
            shown={showNew}
            onToggle={() => setShowNew((value) => !value)}
          />
          <PasswordField
            label="Confirm new password"
            value={confirmPassword}
            onChange={setConfirmPassword}
            autoComplete="new-password"
            shown={showConfirm}
            onToggle={() => setShowConfirm((value) => !value)}
          />
          {error && <p className="text-sm text-magenta">{error}</p>}
          {saved && <p className="text-sm text-emerald-700">Password changed.</p>}
          <div className="flex gap-3 pt-1">
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                setForgotOpen(false);
                setError(null);
                setSaved(false);
                setCurrentPassword("");
                setNewPassword("");
                setConfirmPassword("");
                setShowCurrent(false);
                setShowNew(false);
                setShowConfirm(false);
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
      {forgotOpen && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-navy/40 px-6"
          onClick={() => setForgotOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="forgot-password-title"
            className="w-full max-w-md rounded-2xl border border-line bg-white p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 id="forgot-password-title" className="text-lg font-semibold text-heading">
              Forgot password
            </h3>
            <p className="mt-2 text-sm text-muted">
              A one-time code will be sent to this email so you can set a new password.
            </p>
            <label className="mt-4 block text-sm font-medium text-heading">
              Email
              <input
                value={email}
                readOnly
                className="mt-1.5 w-full rounded-xl border border-line bg-paper px-4 py-2.5 text-sm text-heading"
              />
            </label>
            <p className="mt-3 text-sm text-muted">Sending is not connected yet, so no code is sent in this demo.</p>
            <div className="mt-6 flex justify-end">
              <Button type="button" variant="outline" onClick={() => setForgotOpen(false)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
