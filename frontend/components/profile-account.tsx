"use client";

import { ArrowRight, Camera, Eye, EyeOff, Loader2, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ModalClose, OtpCountdown, otpTitle } from "@/components/otp-forgot-ui";
import { Button, SuccessCheck } from "@/components/ui";
import { api, ApiError, type User } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { passwordIssues, PASSWORD_RULES } from "@/lib/password";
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
      {error && <p className="mt-2 max-w-56 text-xs text-red-600">{error}</p>}
    </div>
  );
}

const passwordClass =
  "w-full rounded-xl border border-line bg-white py-2.5 pr-11 pl-4 text-sm font-normal text-heading focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20";

export function PasswordHints({ value }: { value: string }) {
  if (!value) return null;
  return (
    <ul className="mt-2 space-y-1" aria-live="polite">
      {PASSWORD_RULES.map((rule) => {
        const ok = rule.test(value);
        return (
          <li key={rule.id} className={`text-xs font-medium ${ok ? "text-emerald-700" : "text-red-600"}`}>
            {ok ? "✓" : "•"} {rule.label}
          </li>
        );
      })}
    </ul>
  );
}

export function PasswordField({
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
  const { user, replaceSession } = useAuth();
  const [open, setOpen] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [otpStep, setOtpStep] = useState<1 | 2 | 3>(1);
  const [otpCode, setOtpCode] = useState("");
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpDone, setOtpDone] = useState(false);
  const [otpExpiresAt, setOtpExpiresAt] = useState(0);
  const [otpResends, setOtpResends] = useState(0);
  const [showOtpNew, setShowOtpNew] = useState(false);
  const [showOtpConfirm, setShowOtpConfirm] = useState(false);
  const [otpNewPassword, setOtpNewPassword] = useState("");
  const [otpConfirmPassword, setOtpConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [busy, setBusy] = useState(false);
  const email = user?.email ?? "";
  const lockAfterPassword = Boolean(user?.must_complete_profile && !user?.must_change_password);

  useEffect(() => {
    if (!forgotOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !otpBusy) closeForgot();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [forgotOpen, otpBusy]);

  function closeForgot() {
    setForgotOpen(false);
    setOtpStep(1);
    setOtpCode("");
    setOtpError(null);
    setOtpBusy(false);
    setOtpDone(false);
    setOtpNewPassword("");
    setOtpConfirmPassword("");
    setShowOtpNew(false);
    setShowOtpConfirm(false);
    setOtpExpiresAt(0);
    setOtpResends(0);
  }

  async function sendOtp(asResend = false) {
    setOtpBusy(true);
    setOtpError(null);
    try {
      const result = await api.sendPasswordOtp();
      setOtpExpiresAt(Date.now() + (result.expires_in ?? 300) * 1000);
      if (asResend) setOtpResends((count) => count + 1);
      setOtpStep(2);
    } catch (e) {
      setOtpError(e instanceof ApiError ? e.message : "Could not send the code.");
    } finally {
      setOtpBusy(false);
    }
  }

  async function verifyOtp() {
    const code = otpCode.replace(/\D/g, "");
    if (code.length !== 6) {
      setOtpError("Enter the 6-digit code from your email.");
      return;
    }
    setOtpBusy(true);
    setOtpError(null);
    try {
      await api.verifyPasswordOtp(code);
      setOtpStep(3);
    } catch (e) {
      setOtpError(e instanceof ApiError ? e.message : "That code is incorrect.");
    } finally {
      setOtpBusy(false);
    }
  }

  async function saveOtpPassword() {
    const issues = passwordIssues(otpNewPassword);
    if (issues.length > 0) {
      setOtpError(issues[0]);
      return;
    }
    if (otpNewPassword !== otpConfirmPassword) {
      setOtpError("The new passwords do not match.");
      return;
    }
    setOtpBusy(true);
    setOtpError(null);
    try {
      const session = await api.resetPasswordWithOtp(otpCode.replace(/\D/g, ""), otpNewPassword);
      replaceSession(session.token, session.user);
      setOtpDone(true);
      window.setTimeout(() => {
        closeForgot();
        setOpen(false);
        setSaved(true);
      }, 1800);
    } catch (e) {
      setOtpError(e instanceof ApiError ? e.message : "Could not change the password.");
    } finally {
      setOtpBusy(false);
    }
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSaved(false);
    const issues = passwordIssues(newPassword);
    if (issues.length > 0) {
      setError(issues[0]);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("The new passwords do not match.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const session = await api.changePassword(currentPassword, newPassword);
      replaceSession(session.token, session.user);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setShowCurrent(false);
      setShowNew(false);
      setShowConfirm(false);
      setError(null);
      setOpen(false);
      setShowSuccess(true);
      window.setTimeout(() => {
        setShowSuccess(false);
        setSaved(true);
      }, 1800);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not change the password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      data-onboard={open ? "change-password-form" : undefined}
      className={`relative overflow-hidden rounded-2xl border border-violet/15 bg-linear-to-r from-violet/15 via-lilac/40 to-white p-5 shadow-sm sm:p-6 ${open ? "z-[56]" : ""}`}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-linear-to-br from-violet to-magenta text-white shadow-lg shadow-violet/30">
          <ShieldCheck className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-semibold text-heading">Change password</h3>
          <p className="mt-1 text-sm text-muted">Keep your account secure by updating your password regularly.</p>
          {saved && !open && <p className="mt-2 text-sm text-emerald-700">Password changed.</p>}
        </div>
        {!open && (
          <button
            type="button"
            data-onboard={lockAfterPassword ? undefined : "change-password"}
            disabled={lockAfterPassword}
            onClick={() => {
              setOpen(true);
              setSaved(false);
              setShowSuccess(false);
            }}
            className={`inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-full bg-violet px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-violet/25 transition hover:bg-navy-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50 sm:self-center ${
              lockAfterPassword
                ? "pointer-events-none cursor-not-allowed opacity-40"
                : user?.must_change_password
                  ? "relative z-[56]"
                  : ""
            }`}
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
          <div>
            <PasswordField
              label="New password"
              value={newPassword}
              onChange={setNewPassword}
              autoComplete="new-password"
              shown={showNew}
              onToggle={() => setShowNew((value) => !value)}
            />
            <PasswordHints value={newPassword} />
          </div>
          <div>
            <PasswordField
              label="Confirm new password"
              value={confirmPassword}
              onChange={setConfirmPassword}
              autoComplete="new-password"
              shown={showConfirm}
              onToggle={() => setShowConfirm((value) => !value)}
            />
            {confirmPassword.length > 0 && confirmPassword !== newPassword && (
              <p className="mt-2 text-xs font-medium text-red-600">The new passwords do not match.</p>
            )}
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          {saved && <p className="text-sm text-emerald-700">Password changed.</p>}
          <div className="flex gap-3 pt-1">
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </Button>
            {!user?.must_change_password && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setOpen(false);
                  closeForgot();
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
            )}
          </div>
        </form>
      )}
      {showSuccess && (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-navy/70 px-6 backdrop-blur-sm">
          <div role="status" aria-live="polite" className="w-full max-w-sm rounded-3xl border border-line bg-white px-8 py-10 text-center shadow-xl">
            <SuccessCheck />
            <p className="mt-5 text-lg font-semibold text-heading">Password changed</p>
            <p className="mt-2 text-sm text-muted">Your password was updated successfully.</p>
          </div>
        </div>
      )}
      {forgotOpen && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-navy/70 px-6 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="forgot-password-title"
            className="relative w-full max-w-md rounded-3xl border border-line bg-white p-7 pt-10 text-center shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <ModalClose disabled={otpBusy} onClick={closeForgot} />
            <OtpSteps current={otpDone ? 4 : otpStep} />
            {otpDone ? (
              <>
                <div className="mt-6">
                  <SuccessCheck />
                </div>
                <p className="mt-5 text-lg font-semibold text-heading">Password changed</p>
                <p className="mt-2 text-sm text-muted">You can sign in with your new password next time.</p>
              </>
            ) : (
              <>
                <h3 id="forgot-password-title" className="mt-5 text-lg font-semibold text-heading">
                  {otpTitle(otpStep, otpDone)}
                </h3>
                {otpStep === 1 && (
                  <>
                    <p className="mt-2 text-sm text-muted">
                      We will send a one-time code to this email so you can set a new password.
                    </p>
                    <label className="mt-4 block text-left text-sm font-medium text-heading">
                      Email
                      <input
                        value={email}
                        readOnly
                        className="mt-1.5 w-full rounded-xl border border-line bg-paper px-4 py-2.5 text-center text-sm text-heading"
                      />
                    </label>
                    {otpError && <p className="mt-3 text-sm text-red-600">{otpError}</p>}
                    <div className="mt-6 flex justify-center gap-2">
                      <Button type="button" variant="outline" disabled={otpBusy} onClick={closeForgot}>
                        Cancel
                      </Button>
                      <Button type="button" disabled={otpBusy || !email} onClick={() => void sendOtp()}>
                        {otpBusy ? "Sending…" : "Send OTP"}
                      </Button>
                    </div>
                  </>
                )}
                {otpStep === 2 && (
                  <>
                    <p className="mt-2 text-sm text-muted">
                      Enter the 6-digit code we sent to {email}.
                    </p>
                    <OtpCountdown until={otpExpiresAt} />
                    <input
                      value={otpCode}
                      onChange={(event) => setOtpCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      placeholder="000000"
                      className="mt-5 w-full rounded-xl border border-line bg-white py-3 text-center text-2xl font-semibold tracking-[0.4em] text-heading focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
                    />
                    {otpError && <p className="mt-3 text-sm text-red-600">{otpError}</p>}
                    <button
                      type="button"
                      className="mt-3 text-sm font-medium text-violet underline underline-offset-2 disabled:text-muted"
                      disabled={otpBusy || otpResends >= 2}
                      onClick={() => void sendOtp(true)}
                    >
                      {otpResends >= 2 ? "Resend limit reached (2 per hour)" : otpBusy ? "Sending…" : "Resend OTP"}
                    </button>
                    <div className="mt-6 flex justify-center gap-2">
                      <Button type="button" variant="outline" disabled={otpBusy} onClick={() => setOtpStep(1)}>
                        Back
                      </Button>
                      <Button type="button" disabled={otpBusy} onClick={() => void verifyOtp()}>
                        {otpBusy ? "Checking…" : "Verify code"}
                      </Button>
                    </div>
                  </>
                )}
                {otpStep === 3 && (
                  <form
                    className="mt-4 space-y-3 text-left"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void saveOtpPassword();
                    }}
                  >
                    <p className="text-center text-sm text-muted">Choose a new password for this account.</p>
                    <div>
                      <PasswordField
                        label="New password"
                        value={otpNewPassword}
                        onChange={setOtpNewPassword}
                        autoComplete="new-password"
                        shown={showOtpNew}
                        onToggle={() => setShowOtpNew((value) => !value)}
                      />
                      <PasswordHints value={otpNewPassword} />
                    </div>
                    <div>
                      <PasswordField
                        label="Confirm password"
                        value={otpConfirmPassword}
                        onChange={setOtpConfirmPassword}
                        autoComplete="new-password"
                        shown={showOtpConfirm}
                        onToggle={() => setShowOtpConfirm((value) => !value)}
                      />
                      {otpConfirmPassword.length > 0 && otpConfirmPassword !== otpNewPassword && (
                        <p className="mt-2 text-xs font-medium text-red-600">The new passwords do not match.</p>
                      )}
                    </div>
                    {otpError && <p className="text-sm text-red-600">{otpError}</p>}
                    <div className="flex justify-center gap-2 pt-2">
                      <Button type="button" variant="outline" disabled={otpBusy} onClick={() => setOtpStep(2)}>
                        Back
                      </Button>
                      <Button type="submit" disabled={otpBusy}>
                        {otpBusy ? "Saving…" : "Save password"}
                      </Button>
                    </div>
                  </form>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

export function OtpSteps({ current }: { current: number }) {
  const labels = ["Send OTP", "Enter OTP", "New password"];
  const filled = Math.min(Math.max(current - 1, 0), 2);
  return (
    <ol className="relative mx-auto grid w-full grid-cols-3" aria-label="Reset steps">
      <div
        className="pointer-events-none absolute top-4 right-[calc(16.666%+1rem)] left-[calc(16.666%+1rem)] h-0.5 bg-line"
        aria-hidden
      >
        <span
          className="absolute inset-y-0 left-0 bg-emerald-600 transition-[width] duration-300"
          style={{ width: `${(filled / 2) * 100}%` }}
        />
      </div>
      {labels.map((label, index) => {
        const step = index + 1;
        const done = current > step;
        const active = current === step;
        return (
          <li key={label} className="flex flex-col items-center gap-1.5">
            <span
              className={`relative z-10 grid size-8 place-items-center rounded-full text-sm font-bold ring-[5px] ring-white ${
                done
                  ? "bg-emerald-600 text-white"
                  : active
                    ? "bg-violet text-white"
                    : "border border-line bg-paper text-muted"
              }`}
            >
              {done ? "✓" : step}
            </span>
            <span className={`text-[11px] font-medium ${active || done ? "text-heading" : "text-muted"}`}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}
