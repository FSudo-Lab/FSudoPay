"use client";

import { useEffect, useMemo, useState } from "react";
import { AppShell, FullPageLoading } from "@/components/app-shell";
import { MonthSelect } from "@/components/month-select";
import { Card, LoadError, LoadingState, PageBanner, PhoneFacts, PhoneRecord, PhoneRecords, StatCard, StatusBadge } from "@/components/ui";
import { api, type PayrollDetail } from "@/lib/api";
import { loadErrorMessage } from "@/lib/errors";
import { useRequireRole } from "@/lib/auth";
import { formatMonth, formatPeso, formatWorkedHours } from "@/lib/format";

export default function SalaryDetails() {
  const { ready } = useRequireRole("employee");
  const [months, setMonths] = useState<string[]>([]);
  const [month, setMonth] = useState<string>("");
  const [data, setData] = useState<PayrollDetail | null>(null);
  const [yearData, setYearData] = useState<PayrollDetail[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!ready) return;
    api
      .months()
      .then((m) => {
        setMonths(m);
        setMonth(m[0] ?? "");
      })
      .catch((e: unknown) => setError(loadErrorMessage(e, "salary")));
  }, [ready, reloadKey]);

  useEffect(() => {
    if (!ready || !month) return;
    let active = true;
    setError(null);
    api
      .mySalary(month)
      .then((d) => active && setData(d))
      .catch((e: unknown) => active && setError(loadErrorMessage(e, "salary")));
    return () => {
      active = false;
    };
  }, [ready, month, reloadKey]);

  // Load all months in the current year for the annual section.
  useEffect(() => {
    if (!ready || months.length === 0) return;
    const year = new Date().getFullYear();
    const yearMonths = months.filter((m) => m.startsWith(`${year}-`));
    if (yearMonths.length === 0) return;
    Promise.all(yearMonths.map((m) => api.mySalary(m)))
      .then((rows) => setYearData([...rows].reverse())) // oldest → newest
      .catch(() => {}); // annual section is non-critical
  }, [ready, months]);

  const annual = useMemo(() => {
    if (yearData.length === 0) return null;
    const ytd = Math.round(yearData.reduce((s, d) => s + d.total_salary, 0) * 100) / 100;
    const avgMonthly = ytd / yearData.length;
    const projected = Math.round(avgMonthly * 12 * 100) / 100;
    return {
      ytd,
      projected,
      avgMonthly: Math.round(avgMonthly * 100) / 100,
      year: new Date().getFullYear(),
      monthCount: yearData.length,
      rows: yearData,
    };
  }, [yearData]);

  if (!ready) return <FullPageLoading />;

  return (
    <AppShell>
      <PageBanner art="payroll" title="Salary Details" subtitle="Your pay, overtime, and what has already been paid.">
        {months.length > 0 && <MonthSelect months={months} value={month} onChange={setMonth} />}
      </PageBanner>

      {error && !data ? (
        <Card className="mb-6">
          <LoadError message={error} onRetry={() => setReloadKey((n) => n + 1)} />
        </Card>
      ) : null}

      {!data && !error && <LoadingState label="Loading salary" />}

      {data && (
        <div className="space-y-6">
          {/* Monthly summary cards */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              accent
              label="Total salary"
              value={formatPeso(data.total_salary)}
              hint={formatMonth(data.month)}
            />
            <StatCard
              label="Regular pay"
              value={formatPeso(data.regular_pay)}
              hint={`${data.regular_days} day${data.regular_days !== 1 ? "s" : ""}`}
            />
            <StatCard
              label="Overtime pay"
              value={formatPeso(data.ot_pay)}
              hint={
                data.extra_ot_hours
                  ? `${data.ot_days} rest day${data.ot_days !== 1 ? "s" : ""} · ${data.extra_ot_hours} extra hr`
                  : `${data.ot_days} day${data.ot_days !== 1 ? "s" : ""}`
              }
            />
            <StatCard label="Per day fee" value={formatPeso(data.per_day_fee)} hint={`OT: ${formatPeso(data.ot_hourly_rate)}/hr`} />
          </div>

          {/* Detailed breakdown */}
          <Card>
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-xl font-semibold text-heading">
                Breakdown — {formatMonth(data.month)}
              </h2>
              <StatusBadge paid={data.paid} />
            </div>
            <dl className="space-y-4 text-base">
              <BreakdownRow
                label="Regular days"
                detail={`${data.regular_days} day${data.regular_days !== 1 ? "s" : ""} × ${formatPeso(data.per_day_fee)}`}
                value={formatPeso(data.regular_pay)}
              />
              <BreakdownRow
                label="Overtime"
                detail={
                  data.extra_ot_hours
                    ? `${data.ot_days} rest days × ${formatPeso(data.ot_hourly_rate)} × ${data.ot_hours}h + ${data.extra_ot_hours} extra hr × ${formatPeso(data.ot_hourly_rate)}`
                    : `${data.ot_days} rest days × ${formatPeso(data.ot_hourly_rate)} × ${data.ot_hours}h`
                }
                value={formatPeso(data.ot_pay)}
              />
              <BreakdownRow label="Total work time" value={formatWorkedHours(data.worked_hours ?? data.regular_hours ?? 0)} />
              <div className="border-t border-line pt-4">
                <BreakdownRow label="Total salary" value={formatPeso(data.total_salary)} strong />
              </div>
            </dl>
          </Card>

          {/* Salary trend */}
          {yearData.length >= 2 && (
            <Card>
              <div className="mb-5 flex items-baseline justify-between">
                <h2 className="text-xl font-semibold text-heading">Salary trend</h2>
                <span className="text-sm text-muted">{yearData.length} month{yearData.length !== 1 ? "s" : ""} this year</span>
              </div>
              <SalaryLineChart data={[...yearData]} selected={month} />
            </Card>
          )}

          {/* Annual overview */}
          {annual && (
            <Card>
              <h2 className="mb-5 text-xl font-semibold text-heading">
                {annual.year} Annual Overview
              </h2>

              <div className="mb-6 grid gap-4 sm:grid-cols-3">
                <StatCard
                  accent
                  label="Year-to-date earned"
                  value={formatPeso(annual.ytd)}
                  hint={`${annual.monthCount} month${annual.monthCount !== 1 ? "s" : ""} of data`}
                />
                <StatCard
                  label="Projected annual"
                  value={formatPeso(annual.projected)}
                  hint="Based on average monthly"
                />
                <StatCard label="Average monthly" value={formatPeso(annual.avgMonthly)} />
              </div>

              <PhoneRecords>
                {annual.rows.map((r) => (
                  <PhoneRecord key={r.month} title={formatMonth(r.month)} badge={<StatusBadge paid={r.paid} />}>
                    <PhoneFacts
                      items={[
                        { label: "Regular", value: `${r.regular_days}d` },
                        { label: "OT", value: `${r.ot_days}d` },
                        { label: "Total", value: formatPeso(r.total_salary) },
                      ]}
                    />
                  </PhoneRecord>
                ))}
                <li className="flex items-center justify-between px-4 py-4 font-semibold text-heading">
                  <span>Year total</span>
                  <span className="tabular-nums">{formatPeso(annual.ytd)}</span>
                </li>
              </PhoneRecords>
              <div className="-mx-2 hidden overflow-x-auto px-2 md:block">
<table className="w-full min-w-[32rem] text-left [&_td:not(:first-child)]:pl-4 [&_th:not(:first-child)]:pl-4 [&_th]:whitespace-nowrap [&_td]:whitespace-nowrap text-left text-base">
                <thead>
                  <tr className="border-b border-line text-xs uppercase tracking-[0.12em] text-muted">
                    <th className="pb-3 font-semibold">Month</th>
                    <th className="pb-3 text-right font-semibold">Regular</th>
                    <th className="pb-3 text-right font-semibold">OT</th>
                    <th className="pb-3 text-right font-semibold">Total</th>
                    <th className="pb-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {annual.rows.map((r) => (
                    <tr key={r.month} className="border-b border-line/60 last:border-0">
                      <td className="py-3 font-medium text-heading">{formatMonth(r.month)}</td>
                      <td className="py-3 text-right tabular-nums text-muted">{r.regular_days}d</td>
                      <td className="py-3 text-right tabular-nums text-muted">{r.ot_days}d</td>
                      <td className="py-3 text-right font-semibold tabular-nums text-heading">
                        {formatPeso(r.total_salary)}
                      </td>
                      <td className="py-3">
                        <StatusBadge paid={r.paid} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-line">
                    <td colSpan={3} className="pt-4 font-semibold text-heading">
                      Year total
                    </td>
                    <td className="pt-4 text-right font-semibold tabular-nums text-heading">
                      {formatPeso(annual.ytd)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
</div>
            </Card>
          )}
        </div>
      )}
    </AppShell>
  );
}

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
  const gradId = "sd-sg";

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
          <stop offset="0%" stopColor="var(--color-magenta)" stopOpacity="0.12" />
          <stop offset="100%" stopColor="var(--color-magenta)" stopOpacity="0" />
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
      <path d={linePath} fill="none" stroke="var(--color-magenta)" strokeWidth="1.5"
        strokeLinecap="round" strokeLinejoin="round" />

      {/* Vertical guideline */}
      {hovPt && (
        <line x1={hovPt.x} x2={hovPt.x} y1={PT} y2={PT + cH}
          stroke="var(--color-magenta)" strokeWidth="0.75" strokeDasharray="4 2" opacity="0.3" />
      )}

      {/* Data point dots */}
      {pts.map(({ x, y, d }) => {
        const isHov = hover !== null && d.month === pts[hover.idx].d.month;
        const active = d.month === selected;
        return (
          <circle key={d.month + "-dot"} cx={x} cy={y} r={isHov ? 4.5 : active ? 3.5 : 3}
            fill="white" stroke="var(--color-magenta)" strokeWidth="1.5" />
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
          <circle cx="10" cy="14" r="3.5" fill="var(--color-magenta)" />
          <text x="18" y="18" fontSize="9.5" fill="var(--color-muted)">
            {formatMonth(hovPt.d.month)}
          </text>
          <text x="10" y="36" fontSize="12" fontWeight="700" fill="var(--color-magenta)">
            {formatPeso(hovPt.d.total_salary)}
          </text>
        </g>
      )}
    </svg>
  );
}

function BreakdownRow({
  label,
  detail,
  value,
  strong = false,
}: {
  label: string;
  detail?: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 sm:gap-6">
      <dt className="min-w-0 sm:shrink-0">
        <span className={strong ? "font-semibold text-heading" : "font-medium text-heading"}>{label}</span>
        {detail && <span className="block text-sm text-muted sm:ml-2 sm:inline">{detail}</span>}
      </dt>
      <dd
        className={`tabular-nums ${
          strong ? "text-xl font-semibold text-heading" : "font-medium text-heading"
        }`}
      >
        {value}
      </dd>
    </div>
  );
}
