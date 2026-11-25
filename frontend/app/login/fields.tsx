import { Eye, EyeOff, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export function inputClass(hasError: boolean, hasTrailing = false): string {
  return `w-full rounded-xl border bg-paper py-3 pl-11 text-sm text-ink placeholder:text-muted/70 transition focus:bg-white focus:outline-none focus:ring-2 ${
    hasTrailing ? "pr-12" : "pr-4"
  } ${
    hasError
      ? "border-red-300 focus:border-red-400 focus:ring-red-200"
      : "border-line focus:border-violet focus:ring-violet/20"
  }`;
}

export function Field({
  id,
  label,
  icon: Icon,
  error,
  trailing,
  children,
}: {
  id: string;
  label: string;
  icon: LucideIcon;
  error?: string;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-heading">
        {label}
      </label>
      <div className="relative">
        <Icon
          aria-hidden="true"
          className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted"
        />
        {children}
        {trailing}
      </div>
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-xs font-medium text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

/** Eye button that sits inside a password input. */
export function PasswordToggle({ shown, onToggle }: { shown: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={shown ? "Hide password" : "Show password"}
      aria-pressed={shown}
      className="absolute right-2 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full text-muted transition hover:bg-violet/5 hover:text-violet focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
    >
      {shown ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
    </button>
  );
}
