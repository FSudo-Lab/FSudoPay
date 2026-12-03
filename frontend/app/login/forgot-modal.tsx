"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ModalClose, OtpCountdown, otpTitle } from "@/components/otp-forgot-ui";
import { OtpSteps, PasswordField, PasswordHints } from "@/components/profile-account";
import { Button, SuccessCheck } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { passwordIssues } from "@/lib/password";

export function ForgotPasswordModal({
  email,
  onClose,
}: {
  email: string;
  onClose: () => void;
}) {
  const [value, setValue] = useState(email);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState(0);
  const [resends, setResends] = useState(0);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  async function sendCode(asResend = false) {
    const next = value.trim().toLowerCase();
    if (!next || !next.includes("@")) {
      setError("Enter a valid email.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api.forgotPassword(next);
      setValue(next);
      setExpiresAt(Date.now() + (result.expires_in ?? 300) * 1000);
      if (asResend) setResends((count) => count + 1);
      setStep(2);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not send the code. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode(event: FormEvent) {
    event.preventDefault();
    const digits = code.replace(/\D/g, "");
    if (digits.length !== 6) {
      setError("Enter the 6-digit code from your email.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.forgotPasswordVerify(value, digits);
      setCode(digits);
      setStep(3);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "That code is incorrect.");
    } finally {
      setBusy(false);
    }
  }

  async function savePassword(event: FormEvent) {
    event.preventDefault();
    const issues = passwordIssues(password);
    if (issues.length > 0) {
      setError(issues[0]);
      return;
    }
    if (password !== confirm) {
      setError("The new passwords do not match.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.forgotPasswordReset(value, code.replace(/\D/g, ""), password);
      setDone(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not change the password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-navy/70 px-6 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="login-forgot-title"
        className="relative w-full max-w-md rounded-3xl border border-line bg-white p-7 pt-10 text-center shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <ModalClose disabled={busy} onClick={onClose} />
        <OtpSteps current={done ? 4 : step} />
        {done ? (
          <>
            <div className="mt-6">
              <SuccessCheck />
            </div>
            <p className="mt-5 text-lg font-semibold text-heading">Password changed</p>
            <p className="mt-2 text-sm text-muted">You can sign in with your new password.</p>
            <Button type="button" className="mt-6" onClick={onClose}>
              Back to sign in
            </Button>
          </>
        ) : (
          <>
            <h3 id="login-forgot-title" className="mt-5 text-lg font-semibold text-heading">
              {otpTitle(step, done)}
            </h3>
            {step === 1 && (
              <form
                className="mt-4 space-y-3 text-left"
                onSubmit={(event) => {
                  event.preventDefault();
                  void sendCode(false);
                }}
              >
                <p className="text-center text-sm text-muted">
                  We will send a one-time code to this email so you can set a new password.
                </p>
                <label className="block text-sm font-medium text-heading">
                  Email
                  <input
                    type="email"
                    value={value}
                    onChange={(event) => setValue(event.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-line bg-white px-4 py-2.5 text-sm text-heading focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
                    autoComplete="email"
                    required
                  />
                </label>
                {error && <p className="text-sm text-red-600">{error}</p>}
                <div className="flex justify-center gap-2 pt-2">
                  <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={busy}>
                    {busy ? "Sending…" : "Send OTP"}
                  </Button>
                </div>
              </form>
            )}
            {step === 2 && (
              <form className="mt-4 space-y-3" onSubmit={verifyCode}>
                <p className="text-sm text-muted">Enter the 6-digit code we sent to {value}.</p>
                <OtpCountdown until={expiresAt} />
                <input
                  value={code}
                  onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="000000"
                  className="w-full rounded-xl border border-line bg-white py-3 text-center text-2xl font-semibold tracking-[0.4em] text-heading focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
                />
                {error && <p className="text-sm text-red-600">{error}</p>}
                <button
                  type="button"
                  className="text-sm font-medium text-violet underline underline-offset-2 disabled:text-muted"
                  disabled={busy || resends >= 2}
                  onClick={() => void sendCode(true)}
                >
                  {resends >= 2 ? "Resend limit reached (2 per hour)" : busy ? "Sending…" : "Resend OTP"}
                </button>
                <div className="flex justify-center gap-2 pt-2">
                  <Button type="button" variant="outline" disabled={busy} onClick={() => { setStep(1); setError(null); }}>
                    Back
                  </Button>
                  <Button type="submit" disabled={busy}>
                    {busy ? "Checking…" : "Verify code"}
                  </Button>
                </div>
              </form>
            )}
            {step === 3 && (
              <form className="mt-4 space-y-3 text-left" onSubmit={savePassword}>
                <p className="text-center text-sm text-muted">Choose a new password for this account.</p>
                <div>
                  <PasswordField
                    label="New password"
                    value={password}
                    onChange={setPassword}
                    autoComplete="new-password"
                    shown={showNew}
                    onToggle={() => setShowNew((on) => !on)}
                  />
                  <PasswordHints value={password} />
                </div>
                <div>
                  <PasswordField
                    label="Confirm password"
                    value={confirm}
                    onChange={setConfirm}
                    autoComplete="new-password"
                    shown={showConfirm}
                    onToggle={() => setShowConfirm((on) => !on)}
                  />
                  {confirm.length > 0 && confirm !== password && (
                    <p className="mt-2 text-xs font-medium text-red-600">The new passwords do not match.</p>
                  )}
                </div>
                {error && <p className="text-sm text-red-600">{error}</p>}
                <div className="flex justify-center gap-2 pt-2">
                  <Button type="button" variant="outline" disabled={busy} onClick={() => { setStep(2); setError(null); }}>
                    Back
                  </Button>
                  <Button type="submit" disabled={busy}>
                    {busy ? "Saving…" : "Save password"}
                  </Button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
