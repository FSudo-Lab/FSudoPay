import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";

export type PageArt =
  | "profile"
  | "payroll"
  | "salary"
  | "people"
  | "leave"
  | "reports"
  | "notifications"
  | "settings"
  | "schedule"
  | "requests"
  | "dashboard";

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

/** A stacked list used on phones. The matching table stays visible from the md breakpoint up. */
export function PhoneRecords({ children }: { children: ReactNode }) {
  return <ul className="divide-y divide-line md:hidden">{children}</ul>;
}

export function PhoneRecord({
  title,
  detail,
  badge,
  highlight = false,
  onClick,
  children,
}: {
  title: ReactNode;
  detail?: ReactNode;
  badge?: ReactNode;
  highlight?: boolean;
  onClick?: () => void;
  children?: ReactNode;
}) {
  return (
    <li className={highlight ? "bg-violet/10" : undefined}>
      <div
        className={`px-4 py-4 ${onClick ? "cursor-pointer" : ""}`}
        onClick={onClick}
        onKeyDown={
          onClick
            ? (event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onClick();
                }
              }
            : undefined
        }
        role={onClick ? "button" : undefined}
        tabIndex={onClick ? 0 : undefined}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="break-words font-semibold text-heading">{title}</p>
            {detail ? <p className="mt-0.5 break-words text-sm text-muted">{detail}</p> : null}
          </div>
          {badge ? <div className="shrink-0">{badge}</div> : null}
        </div>
        {children}
      </div>
    </li>
  );
}

export function PhoneFacts({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2">
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">{item.label}</dt>
          <dd className="mt-0.5 break-words text-sm font-medium text-heading">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Shimmer({ className = "", accent = false }: { className?: string; accent?: boolean }) {
  return <div className={`${accent ? "shimmer-accent" : "shimmer"} rounded-lg ${className}`} aria-hidden />;
}

export function SkeletonRows({ lines = 5, withAvatar = false }: { lines?: number; withAvatar?: boolean }) {
  return (
    <ul className="divide-y divide-line">
      {Array.from({ length: lines }, (_, index) => (
        <li key={index} className="flex items-center justify-between gap-3 py-3">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {withAvatar ? <Shimmer className="size-10 shrink-0 rounded-full" /> : null}
            <div className="min-w-0 flex-1 space-y-2">
              <Shimmer className={`h-3 ${index % 2 === 0 ? "w-2/3" : "w-1/2"}`} />
              <Shimmer className="h-3 w-1/3" />
            </div>
          </div>
          <Shimmer className="h-3 w-16" />
        </li>
      ))}
    </ul>
  );
}

export function LoadingState({
  label = "Loading",
  layout = "page",
}: {
  label?: string;
  layout?: "page" | "table" | "list" | "block" | "stats-table";
}) {
  if (layout === "block") {
    return (
      <div className="space-y-3 py-2" role="status" aria-label={label}>
        <Shimmer className="h-3 w-28" />
        <Shimmer className="h-3 w-full" />
        <Shimmer className="h-3 w-4/5" />
        <Shimmer className="h-3 w-2/3" />
      </div>
    );
  }
  if (layout === "list") {
    return (
      <Card role="status" aria-label={label}>
        <Shimmer className="h-4 w-40" />
        <div className="mt-4">
          <SkeletonRows lines={6} withAvatar />
        </div>
      </Card>
    );
  }
  if (layout === "stats-table") {
    return (
      <div className="space-y-6" role="status" aria-label={label}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl bg-linear-to-br from-navy to-violet p-5">
            <Shimmer accent className="h-3 w-20" />
            <Shimmer accent className="mt-3 h-7 w-28" />
            <Shimmer accent className="mt-2 h-3 w-24" />
          </div>
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="rounded-2xl border border-line bg-white p-5">
              <Shimmer className="h-3 w-24" />
              <Shimmer className="mt-3 h-7 w-20" />
            </div>
          ))}
        </div>
        <Card className="overflow-hidden p-0">
          <div className="flex flex-col gap-3 px-6 pt-5 sm:flex-row sm:items-center sm:justify-between">
            <Shimmer className="h-5 w-28" />
            <div className="flex flex-col gap-3 sm:flex-row">
              <Shimmer className="h-10 w-full rounded-xl sm:w-56" />
              <Shimmer className="h-10 w-full rounded-xl sm:w-52" />
            </div>
          </div>
          <div className="mt-4 px-6 pb-6">
            <SkeletonRows lines={7} />
          </div>
        </Card>
      </div>
    );
  }
  if (layout === "table") {
    return (
      <Card className="overflow-hidden p-0" role="status" aria-label={label}>
        <div className="px-6 pt-6">
          <Shimmer className="mx-auto h-5 w-40" />
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <Shimmer className="h-10 w-full max-w-xs rounded-xl" />
            <div className="flex gap-2">
              <Shimmer className="h-10 w-32 rounded-full" />
              <Shimmer className="h-10 w-32 rounded-full" />
            </div>
          </div>
        </div>
        <div className="mt-6 px-6 pb-4">
          <SkeletonRows lines={7} withAvatar />
        </div>
      </Card>
    );
  }
  return (
    <div className="space-y-6" role="status" aria-label={label}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl bg-linear-to-br from-navy to-violet p-5">
          <Shimmer accent className="h-3 w-20" />
          <Shimmer accent className="mt-3 h-7 w-16" />
          <Shimmer accent className="mt-2 h-3 w-24" />
        </div>
        {Array.from({ length: 3 }, (_, index) => (
          <div key={index} className="rounded-2xl border border-line bg-white p-5">
            <Shimmer className="h-3 w-24" />
            <Shimmer className="mt-3 h-7 w-20" />
            <Shimmer className="mt-2 h-3 w-28" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <Shimmer className="h-5 w-44" />
          <div className="mt-4">
            <SkeletonRows lines={5} />
          </div>
        </Card>
        <Card>
          <Shimmer className="h-5 w-28" />
          <div className="mt-4 space-y-3">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="flex items-center justify-between gap-4">
                <Shimmer className="h-3 w-24" />
                <Shimmer className="h-3 w-16" />
              </div>
            ))}
          </div>
          <Shimmer className="mt-8 h-5 w-16" />
          <div className="mt-4 space-y-3">
            {Array.from({ length: 3 }, (_, index) => (
              <div key={index} className="flex items-center justify-between gap-4">
                <Shimmer className="h-3 w-20" />
                <Shimmer className="h-3 w-20" />
              </div>
            ))}
          </div>
        </Card>
      </div>
      <Card>
        <Shimmer className="h-5 w-56" />
        <div className="mt-4">
          <SkeletonRows lines={4} withAvatar />
        </div>
      </Card>
    </div>
  );
}

export function Card({ children, className = "", ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div {...props} className={`rounded-2xl border border-line bg-white p-6 shadow-sm ${className}`}>{children}</div>;
}

export function StatCard({
  label,
  value,
  hint,
  accent = false,
  icon,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  accent?: boolean;
  icon?: ReactNode;
}) {
  return (
    <div
      className={`relative rounded-2xl border p-5 ${
        accent ? "border-transparent bg-linear-to-br from-navy to-violet text-white" : "border-line bg-white"
      }`}
    >
      {icon ? <span className={`absolute top-4 right-4 ${accent ? "text-white/70" : "text-violet/70"}`}>{icon}</span> : null}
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

export function LateBadge() {
  return (
    <span className="inline-flex items-center rounded-full bg-red-50 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-red-600 ring-1 ring-red-200/80 ring-inset">
      Late
    </span>
  );
}

export function NeedsReviewBadge() {
  return (
    <span
      title="The system timed this day out automatically. HR should set the real time out or mark it reviewed."
      className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-amber-700 ring-1 ring-amber-200/80 ring-inset"
    >
      Needs review
    </span>
  );
}

export function HolidayPayBadge() {
  return (
    <span
      title="This day is a company holiday. Work on it is paid double."
      className="inline-flex items-center rounded-full bg-magenta/10 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide whitespace-nowrap text-violet ring-1 ring-magenta/25 ring-inset"
    >
      Holiday · Double pay
    </span>
  );
}

export function PageBanner({
  title,
  subtitle,
  art,
  children,
}: {
  title: string;
  subtitle: string;
  art: PageArt;
  children?: ReactNode;
}) {
  return (
    <section className="relative mb-8 overflow-hidden rounded-3xl border border-violet/10 bg-linear-to-r from-violet/15 via-lilac/40 to-white">
      <span className="absolute top-4 bottom-4 left-0 w-1 rounded-r-full bg-violet" aria-hidden />
      <svg className="pointer-events-none absolute inset-y-0 right-0 h-full w-2/3 text-violet/15" viewBox="0 0 480 160" preserveAspectRatio="none" aria-hidden>
        <path fill="currentColor" d="M80 160c40-50 80-50 140-20s90 10 150-30 90-20 110 10v40H80z" />
        <path fill="currentColor" opacity="0.7" d="M140 160c50-70 120-60 180-20s80 10 160-40v60H140z" />
      </svg>
      <div className="relative flex items-center justify-between gap-4 px-6 py-6 sm:px-8">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-heading sm:text-3xl">{title}</h1>
          <p className="mt-1 max-w-xl text-sm text-muted">{subtitle}</p>
          {children ? <div className="mt-4 flex flex-wrap items-center gap-3">{children}</div> : null}
        </div>
        <BannerArt art={art} />
      </div>
    </section>
  );
}

function BannerArt({ art }: { art: PageArt }) {
  return (
    <svg className="hidden h-28 w-44 shrink-0 sm:block" viewBox="0 0 176 112" aria-hidden>
      <Sparkle x={18} y={22} />
      <Sparkle x={150} y={86} small />
      {art === "payroll" || art === "salary" ? <MoneyArt /> : null}
      {art === "profile" ? <ProfileArt /> : null}
      {art === "people" ? <PeopleArt /> : null}
      {art === "leave" || art === "schedule" ? <CalendarArt /> : null}
      {art === "reports" || art === "requests" ? <PaperArt /> : null}
      {art === "notifications" ? <BellArt /> : null}
      {art === "settings" ? <GearArt /> : null}
      {art === "dashboard" ? <ChartArt /> : null}
    </svg>
  );
}

function Sparkle({ x, y, small = false }: { x: number; y: number; small?: boolean }) {
  const s = small ? 5 : 8;
  return <path fill="#c13ad1" d={`M${x} ${y - s}l${s / 4} ${s * 0.7}h${s * 0.75}l-${s * 0.6} ${s * 0.45}l${s * 0.22} ${s * 0.75}l-${s * 0.62}-${s * 0.45}l-${s * 0.62} ${s * 0.45}l${s * 0.22}-${s * 0.75}l-${s * 0.6}-${s * 0.45}h${s * 0.75}z`} />;
}

function ProfileArt() {
  return (
    <g>
      <rect x="38" y="18" width="78" height="58" rx="12" fill="#fff" stroke="#8b25cf" strokeWidth="2" transform="rotate(-8 77 47)" />
      <circle cx="62" cy="40" r="9" fill="#f0b7ff" transform="rotate(-8 77 47)" />
      <path d="M48 62c4-8 10-12 14-12s10 4 14 12" fill="none" stroke="#8b25cf" strokeWidth="2" transform="rotate(-8 77 47)" />
      <rect x="84" y="32" width="22" height="4" rx="2" fill="#e4d4ff" transform="rotate(-8 77 47)" />
      <rect x="84" y="42" width="16" height="4" rx="2" fill="#e4d4ff" transform="rotate(-8 77 47)" />
      <circle cx="112" cy="72" r="16" fill="#8b25cf" />
      <circle cx="112" cy="72" r="6" fill="none" stroke="#fff" strokeWidth="2" />
      <path d="M112 60v4M112 80v4M100 72h4M120 72h4M103.5 63.5l2.8 2.8M117.7 77.7l2.8 2.8M103.5 80.5l2.8-2.8M117.7 66.3l2.8-2.8" stroke="#fff" strokeWidth="2" />
    </g>
  );
}

function MoneyArt() {
  return (
    <g>
      <rect x="34" y="28" width="86" height="52" rx="10" fill="#fff" stroke="#8b25cf" strokeWidth="2" transform="rotate(-8 77 54)" />
      <circle cx="77" cy="54" r="12" fill="#f0b7ff" transform="rotate(-8 77 54)" />
      <path d="M77 46v16M73 50h6a4 4 0 0 1 0 8h-6" fill="none" stroke="#8b25cf" strokeWidth="2" transform="rotate(-8 77 54)" />
      <circle cx="118" cy="74" r="16" fill="#c13ad1" />
      <circle cx="118" cy="74" r="10" fill="none" stroke="#fff" strokeWidth="2" />
      <circle cx="128" cy="40" r="10" fill="#8b25cf" />
    </g>
  );
}

function PeopleArt() {
  return (
    <g>
      <circle cx="58" cy="40" r="14" fill="#f0b7ff" />
      <path d="M36 78c6-16 16-22 22-22s16 6 22 22" fill="#8b25cf" />
      <circle cx="104" cy="46" r="12" fill="#e4d4ff" />
      <path d="M86 80c5-14 13-18 18-18s13 4 18 18" fill="#c13ad1" />
    </g>
  );
}

function CalendarArt() {
  return (
    <g transform="rotate(-8 88 56)">
      <rect x="48" y="28" width="72" height="62" rx="12" fill="#fff" stroke="#8b25cf" strokeWidth="2" />
      <path d="M48 46h72" stroke="#8b25cf" strokeWidth="2" />
      <path d="M68 22v12M100 22v12" stroke="#c13ad1" strokeWidth="3" strokeLinecap="round" />
      <circle cx="68" cy="64" r="4" fill="#8b25cf" />
      <circle cx="84" cy="64" r="4" fill="#f0b7ff" />
      <circle cx="100" cy="64" r="4" fill="#c13ad1" />
    </g>
  );
}

function PaperArt() {
  return (
    <g transform="rotate(-8 88 56)">
      <rect x="50" y="20" width="64" height="76" rx="10" fill="#fff" stroke="#8b25cf" strokeWidth="2" />
      <path d="M66 40h32M66 52h32M66 64h20" stroke="#c13ad1" strokeWidth="3" strokeLinecap="round" />
    </g>
  );
}

function BellArt() {
  return (
    <g>
      <path d="M88 24a28 28 0 0 0-28 28v16l-8 10h72l-8-10V52a28 28 0 0 0-28-28z" fill="#fff" stroke="#8b25cf" strokeWidth="2" />
      <circle cx="88" cy="86" r="6" fill="#c13ad1" />
      <circle cx="112" cy="30" r="8" fill="#8b25cf" />
    </g>
  );
}

function GearArt() {
  return (
    <g>
      <circle cx="88" cy="56" r="18" fill="#fff" stroke="#8b25cf" strokeWidth="8" strokeDasharray="8 7" />
      <circle cx="88" cy="56" r="8" fill="#c13ad1" />
    </g>
  );
}

function ChartArt() {
  return (
    <g>
      <rect x="36" y="58" width="22" height="32" rx="6" fill="#c13ad1" />
      <rect x="68" y="36" width="22" height="54" rx="6" fill="#8b25cf" />
      <rect x="100" y="48" width="22" height="42" rx="6" fill="#f0b7ff" />
    </g>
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

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="px-6 py-10 text-center">
      <p className="text-sm text-heading">{message}</p>
      <Button type="button" variant="outline" className="mt-4" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

export function SuccessCheck() {
  return (
    <>
      <style>{`
        @keyframes success-ring {
          from { stroke-dashoffset: 201; }
          to { stroke-dashoffset: 0; }
        }
        @keyframes success-check {
          from { stroke-dashoffset: 48; }
          to { stroke-dashoffset: 0; }
        }
        .success-ring {
          stroke-dasharray: 201;
          stroke-dashoffset: 201;
          animation: success-ring 0.55s ease forwards;
        }
        .success-check-mark {
          stroke-dasharray: 48;
          stroke-dashoffset: 48;
          animation: success-check 0.35s ease 0.4s forwards;
        }
      `}</style>
      <svg viewBox="0 0 72 72" className="mx-auto size-20" aria-hidden>
        <circle className="success-ring" cx="36" cy="36" r="32" fill="none" stroke="#059669" strokeWidth="3" />
        <path
          className="success-check-mark"
          d="M22 37.5 32 47.5 51 27"
          fill="none"
          stroke="#059669"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </>
  );
}
