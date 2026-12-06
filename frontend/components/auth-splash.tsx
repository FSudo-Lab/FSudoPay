"use client";

import { Logo } from "./logo";

export function AuthSplash({ label }: { label: string }) {
  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-navy px-6 text-white" role="status" aria-live="polite">
      <div className="flex flex-col items-center gap-6">
        <Logo light />
        <span className="size-11 animate-spin rounded-full border-[3px] border-white/20 border-t-lilac" aria-hidden />
        <p className="text-sm font-medium tracking-wide text-white/85">{label}</p>
      </div>
    </div>
  );
}
