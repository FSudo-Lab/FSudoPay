"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Logo } from "@/components/logo";
import { PasswordField, PasswordHints } from "@/components/profile-account";
import { Button, SuccessCheck } from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/errors";
import { passwordIssues } from "@/lib/password";

function readRecovery() {
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const query = new URLSearchParams(window.location.search);
  const error = hash.get("error_description") || query.get("error_description") || hash.get("error") || query.get("error");
  return {
    accessToken: hash.get("access_token") || query.get("access_token"),
    type: hash.get("type") || query.get("type"),
    token: query.get("token"),
    error,
  };
}

export default function ResetPasswordPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [invalid, setInvalid] = useState<string | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const recovery = readRecovery();
    if (recovery.error) {
      setInvalid("This reset link expired or is invalid. Request a new one.");
    } else if (recovery.accessToken) {
      setAccessToken(recovery.accessToken);
    } else if (recovery.token) {
      setToken(recovery.token);
    } else {
      setInvalid("This reset link is invalid. Request a new one.");
    }
    setReady(true);
  }, []);

  async function onSubmit(event: FormEvent) {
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
      await api.resetPassword({
        new_password: password,
        ...(accessToken ? { access_token: accessToken } : {}),
        ...(token ? { token } : {}),
      });
      setDone(true);
      window.setTimeout(() => router.replace("/login"), 1600);
    } catch (e) {
      setError(errorMessage(e, "Could not update the password."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen place-items-center bg-paper px-6 py-10">
      <div className="w-full max-w-md rounded-3xl border border-line bg-white p-7 shadow-xl sm:p-10">
        <Logo />
        <h1 className="mt-6 text-2xl font-semibold text-heading">Reset password</h1>
        {!ready ? (
          <p className="mt-3 text-sm text-muted">Checking your reset link…</p>
        ) : invalid ? (
          <>
            <p className="mt-3 text-sm text-red-600">{invalid}</p>
            <Link href="/login" className="mt-6 inline-block text-sm font-medium text-violet underline underline-offset-2">
              Request a new reset link
            </Link>
          </>
        ) : done ? (
          <div className="mt-6 text-center">
            <SuccessCheck />
            <p className="mt-5 text-lg font-semibold text-heading">Password changed</p>
            <p className="mt-2 text-sm text-muted">You can sign in with your new password.</p>
          </div>
        ) : (
          <form className="mt-5 space-y-3" onSubmit={onSubmit}>
            <p className="text-sm text-muted">Choose a new password for this account.</p>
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
                label="Confirm new password"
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
            <Button type="submit" disabled={busy} className="w-full">
              {busy ? "Saving…" : "Save password"}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
