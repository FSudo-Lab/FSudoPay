"use client";

import Link from "next/link";
import { CalendarDays, ChevronRight, Clock, Coffee, CreditCard, Loader2, Wallet } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AppShell, FullPageLoading } from "@/components/app-shell";
import { MonthSelect } from "@/components/month-select";
import { Button, Card, ErrorNote, PageBanner, StatCard, StatusBadge } from "@/components/ui";
import { api, ApiError, type PayrollDetail, type TimePunch } from "@/lib/api";
import { useRequireRole } from "@/lib/auth";
import { formatClock, formatMonth, formatPeso, formatWorked, formatWorkedLength } from "@/lib/format";

function useClock() {
  const [now, setNow] = useState(() => new Date());
  const ref = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    ref.current = setInterval(() => setNow(new Date()), 1000);
    return () => { if (ref.current) clearInterval(ref.current); };
  }, []);
  return now;
}

export default function EmployeeDashboard() {
  const { user, ready } = useRequireRole("employee");
  const now = useClock();
  const [months, setMonths] = useState<string[]>([]);
  const [month, setMonth] = useState<string>("");
  const [data, setData] = useState<PayrollDetail | null>(null);
  const [allData, setAllData] = useState<PayrollDetail[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [punch, setPunch] = useState<TimePunch | null>(null);
  const [punchError, setPunchError] = useState<string | null>(null);
  const [punching, setPunching] = useState<null | "in" | "break" | "back" | "out">(null);
  const [confirmOut, setConfirmOut] = useState(false);

  useEffect(() => {
    if (!ready) return;
    api.myTime().then(setPunch).catch((e: ApiError) => setPunchError(e.message));
  }, [ready]);

  async function clock(action: "in" | "break" | "back" | "out") {
    setPunching(action);
    setPunchError(null);
    try {
      const saved =
        action === "in"
          ? await api.timeIn()
          : action === "break"
            ? await api.timeBreak()
            : action === "back"
              ? await api.timeBack()
              : await api.timeOut();
      setPunch(saved);
      if (action === "out") setConfirmOut(false);
    } catch (e) {
      setPunchError(e instanceof ApiError ? e.message : "Could not save the time");
    } finally {
      setPunching(null);
    }
  }

  useEffect(() => {
    if (!ready) return;
    api
      .months()
      .then((m) => {
        setMonths(m);
        setMonth(m[0] ?? "");
      })
      .catch((e: ApiError) => setError(e.message));
  }, [ready]);

  useEffect(() => {
    if (!ready || !month) return;
    let active = true;
    setError(null);
    api
      .mySalary(month)
      .then((d) => active && setData(d))
      .catch((e: ApiError) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [ready, month]);

  // Load all months chronologically for the bar chart.
  useEffect(() => {
    if (!ready || months.length === 0) return;
    const chronological = [...months].reverse();
    Promise.all(chronological.map((m) => api.mySalary(m)))
      .then(setAllData)
      .catch(() => {});
  }, [ready, months]);

  if (!ready) return <FullPageLoading />;

  return (
    <AppShell>
      <PageBanner art="dashboard" title={`Hi, ${user?.name.split(" ")[0]}`} subtitle="Your salary, attendance, and requests for this month.">
        {months.length > 0 && <MonthSelect months={months} value={month} onChange={setMonth} />}
      </PageBanner>

      {/* Live date & time */}
      <div className="mb-6 flex flex-wrap items-baseline gap-3">
        <span className="text-lg font-medium text-muted">
          {now.toLocaleDateString("en-PH", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}
        </span>
        <span className="text-2xl font-bold tabular-nums text-heading">
          {now.toLocaleTimeString("en-PH", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
        </span>
      </div>

      <Card className="mb-6">
        <div className="flex flex-wrap items-center justify-between gap-6">
          <div className="flex min-w-0 items-start gap-4">
            <svg viewBox="0 0 72 72" className="size-20 shrink-0 text-violet" aria-hidden>
              <g fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round">
                <path d="M23 19L20 14" />
                <path d="M16 26L11 23" />
                <path d="M15 34L9 34" />
              </g>
              <circle cx="36" cy="38" r="18" fill="currentColor" />
              <circle cx="36" cy="38" r="12.5" fill="white" />
              <path d="M36 38V29" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
              <path d="M36 38l7 4.5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
              <circle cx="36" cy="38" r="2" fill="currentColor" />
              <circle cx="50" cy="50" r="10" fill="currentColor" />
              <path d="M46 50h8M50 46.5l3.5 3.5L50 53.5" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                  <Clock className="size-3.5" />
                  Today
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                    punch?.time_in && !punch.time_out && !punch.on_break
                      ? "bg-emerald-50 text-emerald-700"
                      : punch?.on_break
                        ? "bg-violet/10 text-violet"
                        : "bg-paper text-muted"
                  }`}
                >
                  <span className="size-1.5 rounded-full bg-current" />
                  {punch?.time_out ? "Timed out" : punch?.on_break ? "On break" : punch?.time_in ? "Timed in" : "Not timed in"}
                </span>
              </div>
              <p className="mt-2 text-2xl font-semibold text-heading">
                {punch?.time_out ? "Timed out" : punch?.on_break ? "On break" : punch?.time_in ? "Timed in" : "Not timed in"}
                {punch?.time_in ? (
                  <span className="ml-2 tabular-nums">{formatWorked(punch.time_in, punch.time_out, punch.breaks, now)}</span>
                ) : null}
              </p>
              <p className="mt-2 flex items-center gap-2 text-sm text-muted">
                <Clock className="size-3.5 shrink-0" />
                Time in {formatClock(punch?.time_in)} · Time out {formatClock(punch?.time_out)}
              </p>
              {punch?.breaks?.map((item, index) => (
                <p key={`${item.start}-${index}`} className="mt-1 flex items-center gap-2 text-sm text-muted">
                  <Clock className="size-3.5 shrink-0" />
                  Break {formatClock(item.start)} · {item.end ? `Back at ${formatClock(item.end)}` : "now"}
                </p>
              ))}
              {punchError && <p className="mt-2 text-sm text-magenta">{punchError}</p>}
            </div>
          </div>
          <div className="ml-auto flex w-full flex-col gap-3 sm:w-64">
            <Button
              className="w-full justify-between px-5 py-3 text-base"
              onClick={() => (punch?.time_in ? setConfirmOut(true) : clock("in"))}
              disabled={punching !== null || !punch || Boolean(punch.time_out)}
            >
              {punching === "in" ? <Loader2 className="size-5 animate-spin" /> : <Clock className="size-5" />}
              <span className="flex-1 text-center">{punch?.time_in ? "Time out" : "Time in"}</span>
              {punching === "in" ? <span className="size-5" /> : <ChevronRight className="size-5" />}
            </Button>
            <Button
              variant="outline"
              className={`w-full justify-between px-5 py-3 text-base${punching === "break" || punching === "back" ? " !opacity-100" : ""}`}
              onClick={() => clock(punch?.on_break ? "back" : "break")}
              disabled={punching !== null || !punch?.time_in || Boolean(punch.time_out)}
            >
              {punching === "break" || punching === "back" ? (
                <Loader2 className="size-5 animate-spin" />
              ) : (
                <Coffee className="size-5" />
              )}
              <span className="flex-1 text-center">{punch?.on_break ? "Back to work" : "Break"}</span>
              {punching === "break" || punching === "back" ? <span className="size-5" /> : <ChevronRight className="size-5" />}
            </Button>
          </div>
        </div>
      </Card>

      {confirmOut && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-navy/40 px-6"
          onClick={() => punching === null && setConfirmOut(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="timeout-title"
            className="w-full max-w-md rounded-2xl border border-line bg-white p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <p id="timeout-title" className="text-lg font-semibold text-heading">Time out now?</p>
            <p className="mt-2 text-sm text-muted">
              You worked {formatWorkedLength(punch?.time_in, punch?.time_out, punch?.breaks, now)} today. This ends your day, and you can't time in again today.
            </p>
            {punchError && <p className="mt-2 text-sm text-magenta">{punchError}</p>}
            <div className="mt-6 flex justify-end gap-2">
              <Button variant="outline" disabled={punching !== null} onClick={() => setConfirmOut(false)}>
                Cancel
              </Button>
              <Button disabled={punching !== null} onClick={() => clock("out")}>
                {punching === "out" ? <Loader2 className="size-4 animate-spin" /> : null}
                {punching === "out" ? "Saving…" : "Time out"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="mb-6">
          <ErrorNote message={error} />
        </div>
      )}

      {data && (
        <div className="space-y-6">
          {/* Stat cards */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              accent
              icon={<Wallet className="size-5" />}
              label="Salary this month"
              value={formatPeso(data.total_salary)}
              hint={formatMonth(data.month)}
            />
            <StatCard
              icon={<CalendarDays className="size-5" />}
              label="Days worked"
              value={data.days_worked}
              hint={`${data.regular_days} regular + ${data.ot_days} OT`}
            />
            <StatCard
              icon={<Clock className="size-5" />}
              label="Overtime days"
              value={data.ot_days}
              hint={`${data.ot_multiplier}× rate`}
            />
            <StatCard
              icon={<CreditCard className="size-5" />}
              label="Pay status"
              value={<StatusBadge paid={data.paid} />}
              hint={`Per day: ${formatPeso(data.per_day_fee)}`}
            />
          </div>

          {/* Salary trend — full width */}
          {allData.length > 0 && (
            <Card>
              <div className="mb-5 flex items-baseline justify-between">
                <h2 className="text-xl font-semibold text-heading">Salary trend</h2>
                <span className="text-sm text-muted">{allData.length} month{allData.length !== 1 ? "s" : ""}</span>
              </div>
              <SalaryLineChart data={allData} selected={month} />
            </Card>
          )}

          {/* Days breakdown + Quick actions */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="flex flex-col items-center py-8">
              <h2 className="mb-6 self-start text-xl font-semibold text-heading">Days breakdown</h2>
              <DaysDonut regular={data.regular_days} ot={data.ot_days} />
            </Card>

            <Card>
              <h2 className="mb-4 text-xl font-semibold text-heading">Quick actions</h2>
              <div className="space-y-2.5">
                <NavLink href="/salary-details" label="View salary breakdown" />
                <NavLink href="/my-schedule" label="My schedule" />
              </div>

              <div className="mt-6 rounded-xl bg-violet/5 px-4 py-4">
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-violet">
                  This month
                </p>
                <dl className="mt-3 space-y-2 text-base">
                  <div className="flex justify-between">
                    <dt className="text-muted">Regular pay</dt>
                    <dd className="font-medium text-heading tabular-nums">{formatPeso(data.regular_pay)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted">Overtime pay</dt>
                    <dd className="font-medium text-heading tabular-nums">{formatPeso(data.ot_pay)}</dd>
                  </div>
                  <div className="flex justify-between border-t border-violet/10 pt-2">
                    <dt className="font-semibold text-heading">Total</dt>
                    <dd className="font-semibold text-heading tabular-nums">{formatPeso(data.total_salary)}</dd>
                  </div>
                </dl>
              </div>
            </Card>
          </div>
        </div>
      )}
    </AppShell>
  );
}

function NavLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="flex items-center justify-between rounded-xl border border-line px-4 py-3 text-sm font-medium text-heading transition hover:border-violet/40 hover:text-violet"
    >
      <span>{label}</span>
      <span className="text-muted">→</span>
    </Link>
  );
}

// ── Charts ────────────────────────────────────────────────────────────────────

function smoothPath(pts: { x: number; y: number }[]): string {
  if (pts.length < 2) return "";
  if (pts.length === 2)
    return `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)} L ${pts[1].x.toFixed(2)} ${pts[1].y.toFixed(2)}`;
  const a = 1 / 6;
  let d = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? pts[i + 1];
    d += ` C ${(p1.x + (p2.x - p0.x) * a).toFixed(2)} ${(p1.y + (p2.y - p0.y) * a).toFixed(2)}, ${(p2.x - (p3.x - p1.x) * a).toFixed(2)} ${(p2.y - (p3.y - p1.y) * a).toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

function SalaryLineChart({ data, selected }: { data: PayrollDetail[]; selected: string }) {
  const [hover, setHover] = useState<{ idx: number; cx: number; cy: number } | null>(null);
  if (data.length < 2) return null;

  const W = 600, H = 148, PL = 48, PR = 16, PT = 18, PB = 30;
  const cW = W - PL - PR, cH = H - PT - PB;

  const vals = data.map((d) => d.total_salary);
  const rawMax = Math.max(...vals);
  const rawMin = Math.min(...vals);
  const yTop = Math.ceil((rawMax * 1.1) / 1000) * 1000;
  const yBot = Math.max(0, Math.floor((rawMin * 0.9) / 1000) * 1000);
  const yRange = yTop - yBot;

  const pts = data.map((d, i) => ({
    x: PL + (i / (data.length - 1)) * cW,
    y: PT + (1 - (d.total_salary - yBot) / yRange) * cH,
    d,
  }));

  const linePath = smoothPath(pts.map(({ x, y }) => ({ x, y })));
  const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(2)} ${(PT + cH).toFixed(2)} L ${pts[0].x.toFixed(2)} ${(PT + cH).toFixed(2)} Z`;
  const gradId = "dash-sg";

  const hovPt = hover !== null ? pts[hover.idx] : null;
  const ttRight = hover ? hover.cx > W * 0.6 : false;
  const ttX = hover ? (ttRight ? hover.cx - 148 : hover.cx + 10) : 0;
  const ttY = hover ? Math.max(PT, hover.cy - 56) : 0;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full cursor-crosshair"
      style={{ overflow: "visible" }}
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const svgX = (e.clientX - rect.left) * (W / rect.width);
        const svgY = (e.clientY - rect.top) * (H / rect.height);
        let best = 0, bd = Infinity;
        pts.forEach(({ x }, i) => { const dist = Math.abs(x - svgX); if (dist < bd) { bd = dist; best = i; } });
        setHover(bd < cW / (data.length * 0.75) ? { idx: best, cx: svgX, cy: svgY } : null);
      }}
      onMouseLeave={() => setHover(null)}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--color-violet)" stopOpacity="0.12" />
          <stop offset="100%" stopColor="var(--color-violet)" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Gridlines */}
      {[0, 1/3, 2/3, 1].map((t, gi) => {
        const y = PT + t * cH;
        const val = Math.round((yTop - t * yRange) / 1000) * 1000;
        return (
          <g key={gi}>
            <line x1={PL} x2={W - PR} y1={y} y2={y}
              stroke="var(--color-line)" strokeWidth="0.75" strokeDasharray="4 3" />
            <text x={PL - 5} y={y + 4} fontSize="9" textAnchor="end" fill="var(--color-muted)">
              ₱{(val / 1000).toFixed(0)}k
            </text>
          </g>
        );
      })}

      <path d={areaPath} fill={`url(#${gradId})`} />
      <path d={linePath} fill="none" stroke="var(--color-violet)" strokeWidth="1.5"
        strokeLinecap="round" strokeLinejoin="round" />

      {/* Vertical guideline */}
      {hovPt && (
        <line x1={hovPt.x} x2={hovPt.x} y1={PT} y2={PT + cH}
          stroke="var(--color-violet)" strokeWidth="0.75" strokeDasharray="4 2" opacity="0.3" />
      )}

      {/* Data point dots */}
      {pts.map(({ x, y, d }) => {
        const isHov = hover !== null && d.month === pts[hover.idx].d.month;
        return (
          <circle key={d.month + "-dot"} cx={x} cy={y} r={isHov ? 4.5 : 3}
            fill="white" stroke="var(--color-violet)" strokeWidth="1.5" />
        );
      })}

      {/* X-axis labels */}
      {pts.map(({ x, d }) => {
        const active = d.month === selected;
        return (
          <text key={d.month} x={x} y={H - 6} fontSize="10" textAnchor="middle"
            fill={active ? "var(--color-heading)" : "var(--color-muted)"}
            fontWeight={active ? "700" : "400"}>
            {formatMonth(d.month).split(" ")[0].slice(0, 3)}
          </text>
        );
      })}

      {/* Compact tooltip */}
      {hovPt && (
        <g
          transform={`translate(${ttX.toFixed(1)}, ${ttY.toFixed(1)})`}
          style={{ filter: "drop-shadow(0 2px 8px rgba(0,0,0,0.10))", transition: "transform 0.07s ease-out" }}
        >
          <rect x="0" y="0" width="138" height="44" rx="7"
            fill="white" stroke="var(--color-line)" strokeWidth="1" />
          <circle cx="10" cy="14" r="3.5" fill="var(--color-violet)" />
          <text x="18" y="18" fontSize="9.5" fill="var(--color-muted)">
            {formatMonth(hovPt.d.month)}
          </text>
          <text x="10" y="36" fontSize="12" fontWeight="700" fill="var(--color-violet)">
            {formatPeso(hovPt.d.total_salary)}
          </text>
        </g>
      )}
    </svg>
  );
}

function DaysDonut({ regular, ot }: { regular: number; ot: number }) {
  const total = regular + ot;
  const R = 46;
  const C = 2 * Math.PI * R;
  const regularLen = total > 0 ? (regular / total) * C : 0;
  const otLen = C - regularLen;

  return (
    <div className="flex flex-col items-center gap-5">
      <div className="relative">
        <svg
          viewBox="0 0 120 120"
          className="w-32 h-32"
          style={{ transform: "rotate(-90deg)" }}
          aria-label={`${regular} regular days, ${ot} overtime days`}
        >
          {/* Track */}
          <circle
            cx="60" cy="60" r={R}
            fill="none"
            stroke="var(--color-line)"
            strokeWidth="15"
          />
          {/* OT arc */}
          {ot > 0 && (
            <circle
              cx="60" cy="60" r={R}
              fill="none"
              stroke="var(--color-magenta)"
              strokeWidth="15"
              strokeDasharray={`${otLen} ${C}`}
              strokeDashoffset={-regularLen}
            />
          )}
          {/* Regular arc */}
          {regular > 0 && (
            <circle
              cx="60" cy="60" r={R}
              fill="none"
              stroke="var(--color-navy)"
              strokeWidth="15"
              strokeDasharray={`${regularLen} ${C}`}
            />
          )}
        </svg>
        {/* Center label */}
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-semibold text-heading">{total}</span>
          <span className="text-xs text-muted">days</span>
        </div>
      </div>

      {/* Legend */}
      <div className="flex gap-6 text-sm">
        <span className="flex items-center gap-2">
          <span className="size-3 rounded-full bg-navy inline-block shrink-0" />
          <span className="text-muted">{regular} regular</span>
        </span>
        <span className="flex items-center gap-2">
          <span className="size-3 rounded-full bg-magenta inline-block shrink-0" />
          <span className="text-muted">{ot} overtime</span>
        </span>
      </div>
    </div>
  );
}
