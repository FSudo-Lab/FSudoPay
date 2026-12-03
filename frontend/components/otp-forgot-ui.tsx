"use client";

import { X } from "lucide-react";
import { useEffect, useState } from "react";

export function otpTitle(step: number, done: boolean) {
  if (done) return "Password changed";
  if (step === 1) return "Forgot password";
  if (step === 2) return "OTP sent";
  return "Create new password";
}

export function ModalClose({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      className="absolute top-3.5 right-3.5 grid size-8 place-items-center rounded-full text-muted hover:bg-violet/5 hover:text-violet disabled:opacity-40"
      aria-label="Close"
      disabled={disabled}
      onClick={onClick}
    >
      <X className="size-4" />
    </button>
  );
}

export function OtpCountdown({ until }: { until: number }) {
  const [left, setLeft] = useState(() => Math.max(0, until - Date.now()));
  useEffect(() => {
    const timer = window.setInterval(() => setLeft(Math.max(0, until - Date.now())), 250);
    return () => window.clearInterval(timer);
  }, [until]);
  const seconds = Math.ceil(left / 1000);
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (seconds <= 0) {
    return <p className="text-sm text-red-600">This code expired. Resend a new one.</p>;
  }
  return (
    <p className="text-sm text-muted">
      Code expires in {minutes}:{rest.toString().padStart(2, "0")}
    </p>
  );
}
