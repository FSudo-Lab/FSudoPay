import type { ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "outline" | "ghost" | "danger";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-navy text-white shadow-lg shadow-navy/20 hover:bg-navy-hover",
  outline: "border border-line bg-white text-heading hover:border-violet/40 hover:text-violet",
  ghost: "text-muted hover:bg-violet/5 hover:text-violet",
  danger: "bg-red-600 text-white shadow-lg shadow-red-600/20 hover:bg-red-700",
};

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50 disabled:cursor-not-allowed disabled:opacity-50 ${VARIANTS[variant]} ${className}`}
    />
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-line bg-white p-6 shadow-sm ${className}`}>{children}</div>;
}

export function StatCard({
  label,
  value,
  hint,
  accent = false,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  accent?: boolean;
}) {
  return (
    <div
      className={`rounded-2xl border p-5 ${
        accent ? "border-transparent bg-linear-to-br from-navy to-violet text-white" : "border-line bg-white"
      }`}
    >
      <p className={`text-xs font-semibold uppercase tracking-[0.14em] ${accent ? "text-lilac" : "text-violet"}`}>{label}</p>
      <p className={`mt-2 text-2xl font-semibold ${accent ? "text-white" : "text-heading"}`}>{value}</p>
      {hint && <p className={`mt-1 text-sm ${accent ? "text-white/70" : "text-muted"}`}>{hint}</p>}
    </div>
  );
}

export function StatusBadge({ paid }: { paid: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
        paid ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
      }`}
    >
      <span className={`size-1.5 rounded-full ${paid ? "bg-emerald-500" : "bg-amber-500"}`} />
      {paid ? "Paid" : "Unpaid"}
    </span>
  );
}

export function PageTitle({
  eyebrow,
  title,
  children,
  center = false,
}: {
  eyebrow?: ReactNode;
  title: string;
  children?: ReactNode;
  center?: boolean;
}) {
  const heading = (
    <div className={center ? "text-center" : undefined}>
      {eyebrow && <p className="text-xs font-semibold uppercase tracking-[0.16em] text-violet">{eyebrow}</p>}
      <h1 className={`text-3xl font-semibold tracking-tight text-heading ${eyebrow ? "mt-1" : ""}`}>{title}</h1>
    </div>
  );

  if (!center) {
    return (
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        {heading}
        {children}
      </div>
    );
  }

  return (
    <div className="relative mb-8">
      {heading}
      {children ? <div className="mt-4 flex justify-center sm:absolute sm:top-0 sm:right-0 sm:mt-0">{children}</div> : null}
    </div>
  );
}

export function ErrorNote({ message }: { message: string }) {
  return (
    <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
      {message}
    </p>
  );
}
