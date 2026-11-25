"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";
import { AppShell, FullPageLoading } from "@/components/app-shell";
import { YearMonthSelect } from "@/components/month-select";
import { Card, ErrorNote, PageTitle } from "@/components/ui";
import { api, ApiError, type PayrollSummary } from "@/lib/api";
import { useRequireRole } from "@/lib/auth";
import { formatMonth, formatPeso } from "@/lib/format";

export default function ReportsPage() {
  const { ready } = useRequireRole("admin");
  const [months, setMonths] = useState<string[]>([]);
  const [month, setMonth] = useState("");
  const [summary, setSummary] = useState<PayrollSummary | null>(null);
  const [payStatus, setPayStatus] = useState<"unpaid" | "paid">("unpaid");
  const [trend, setTrend] = useState<PayrollSummary[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    api
      .months()
      .then((rows) => {
        setMonths(rows);
        setMonth(rows[0] ?? "");
      })
      .catch((e: ApiError) => setError(e.message));
  }, [ready]);

  useEffect(() => {
    if (!ready || !month) return;
    api
      .payroll(month)
      .then((row) => {
        setSummary(row);
        setError(null);
      })
      .catch((e: ApiError) => setError(e.message));
  }, [ready, month]);

  useEffect(() => {
    if (!ready || months.length === 0) return;
    Promise.all([...months].reverse().map((item) => api.payroll(item)))
      .then(setTrend)
      .catch((e: ApiError) => setError(e.message));
  }, [ready, months]);

  if (!ready) return <FullPageLoading />;

  const period = summary ? formatMonth(summary.month) : "";
  const reports = summary ? buildReports(summary, period) : [];

  return (
    <AppShell>
      <PageTitle title="Reports" />
      {error && (
        <div className="mb-6">
          <ErrorNote message={error} />
        </div>
      )}
      {trend.length > 0 && (
        <Card className="mb-4">
          <div className="mb-5 flex items-baseline justify-between">
            <h2 className="text-xl font-semibold text-heading">Payroll trend</h2>
            <span className="text-sm text-muted">
              {trend.length} month{trend.length === 1 ? "" : "s"}
            </span>
          </div>
          <PayrollTrendChart data={trend} />
        </Card>
      )}
      {months.length > 0 && (
        <div className="mb-4 flex justify-end">
          <YearMonthSelect months={months} value={month} onChange={setMonth} />
        </div>
      )}
      {reports.length === 0 ? (
        <Card>
          <p className="text-sm text-muted">No reports for this month.</p>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {reports[0] && (
            <Card key={reports[0].title}>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-violet">{reports[0].period}</p>
              <h2 className="mt-1 text-lg font-semibold text-heading">{reports[0].title}</h2>
              <p className="mt-1 text-sm text-muted">{reports[0].summary}</p>
              <dl className="mt-4 space-y-2 text-sm">
                {reports[0].lines.map((line) => (
                  <div key={line.label} className="flex items-center justify-between gap-4 rounded-xl border border-line bg-paper/70 px-3 py-2.5">
                    <dt className="text-muted">{line.label}</dt>
                    <dd className="text-right font-medium text-heading">{line.value}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          )}
          {summary && <PaymentReport summary={summary} period={period} status={payStatus} onStatus={setPayStatus} />}
          {reports.slice(1).map((report) => (
            <Card key={report.title}>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-violet">{report.period}</p>
              <h2 className="mt-1 text-lg font-semibold text-heading">{report.title}</h2>
              <p className="mt-1 text-sm text-muted">{report.summary}</p>
              <dl className="mt-4 space-y-2 text-sm">
                {report.lines.map((line) => (
                  <div key={line.label} className="flex items-center justify-between gap-4 rounded-xl border border-line bg-paper/70 px-3 py-2.5">
                    <dt className="text-muted">{line.label}</dt>
                    <dd className="text-right font-medium text-heading">{line.value}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          ))}
        </div>
      )}
    </AppShell>
  );
}

const PAYROLL_AXIS_TOP = 500_000;
const PAYROLL_AXIS_STEP = 100_000;

function PayrollTrendChart({ data }: { data: PayrollSummary[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 640;
  const height = 200;
  const pad = { left: 52, right: 16, top: 14, bottom: 26 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const yTop = PAYROLL_AXIS_TOP;
  const ticks = Array.from({ length: yTop / PAYROLL_AXIS_STEP + 1 }, (_, index) => index * PAYROLL_AXIS_STEP);
  const points = data.map((row, index) => {
    const x = pad.left + (data.length === 1 ? innerW / 2 : (index / (data.length - 1)) * innerW);
    const y = pad.top + (1 - row.total_payroll / yTop) * innerH;
    return { x, y, row };
  });
  const line = points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
  const area = `${line} L ${points[points.length - 1].x} ${pad.top + innerH} L ${points[0].x} ${pad.top + innerH} Z`;
  const active = hover === null ? null : points[hover];

  function hoverAt(clientX: number, box: DOMRect) {
    const svgX = ((clientX - box.left) / box.width) * width;
    let best = 0;
    let bestDistance = Infinity;
    points.forEach((point, index) => {
      const distance = Math.abs(point.x - svgX);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    });
    setHover(best);
  }

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full"
        onMouseMove={(event) => hoverAt(event.clientX, event.currentTarget.getBoundingClientRect())}
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id="payroll-trend-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-violet)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--color-violet)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((value) => {
          const y = pad.top + (1 - value / yTop) * innerH;
          return (
            <g key={value}>
              <line x1={pad.left} x2={width - pad.right} y1={y} y2={y} stroke="var(--color-line)" strokeDasharray="4 4" />
              <text x={pad.left - 8} y={y + 4} textAnchor="end" fontSize="11" fill="var(--color-muted)">
                {value === 0 ? "₱0" : `₱${value / 1000}k`}
              </text>
            </g>
          );
        })}
        <path d={area} fill="url(#payroll-trend-fill)" />
        <path d={line} fill="none" stroke="var(--color-violet)" strokeWidth="1.25" strokeLinejoin="round" strokeLinecap="round" />
        {active && (
          <line
            x1={active.x}
            x2={active.x}
            y1={pad.top}
            y2={pad.top + innerH}
            stroke="var(--color-violet)"
            strokeWidth="1"
            strokeDasharray="4 3"
            opacity="0.35"
          />
        )}
        {points.map((point, index) => {
          const chosen = hover === index;
          return (
            <g key={point.row.month}>
              <circle
                cx={point.x}
                cy={point.y}
                r={chosen ? 3.5 : 2.5}
                fill={chosen ? "var(--color-violet)" : "white"}
                stroke="var(--color-violet)"
                strokeWidth="1.25"
              />
              <text
                x={point.x}
                y={height - 8}
                textAnchor="middle"
                fontSize="12"
                fontWeight={chosen ? 700 : 400}
                fill={chosen ? "var(--color-heading)" : "var(--color-muted)"}
              >
                {formatMonth(point.row.month).split(" ")[0].slice(0, 3)}
              </text>
            </g>
          );
        })}
      </svg>
      {active && (
        <div
          className="pointer-events-none absolute z-10 w-52 rounded-xl border border-line bg-white px-3 py-2.5 shadow-lg"
          style={{
            left: `clamp(0px, calc(${(active.x / width) * 100}% - 6.5rem), calc(100% - 13rem))`,
            top: `${(active.y / height) * 100}%`,
            transform: "translateY(calc(-100% - 12px))",
          }}
        >
          <p className="text-xs font-semibold text-heading">{formatMonth(active.row.month)}</p>
          <p className="mt-1 text-xs text-muted">
            {active.row.employee_count} employee{active.row.employee_count === 1 ? "" : "s"}
          </p>
          <p className="mt-2 flex items-center justify-between gap-3 text-xs">
            <span className="text-muted">Paid</span>
            <span className="font-semibold text-heading">{formatPeso(active.row.total_paid)}</span>
          </p>
          <p className="mt-1 flex items-center justify-between gap-3 text-xs">
            <span className="text-muted">Unpaid</span>
            <span className="font-semibold text-violet">{formatPeso(active.row.total_unpaid)}</span>
          </p>
        </div>
      )}
    </div>
  );
}

function PaymentReport({
  summary,
  period,
  status,
  onStatus,
}: {
  summary: PayrollSummary;
  period: string;
  status: "unpaid" | "paid";
  onStatus: (status: "unpaid" | "paid") => void;
}) {
  const rows = summary.rows
    .filter((row) => (status === "paid" ? row.paid : !row.paid))
    .sort((a, b) => a.name.localeCompare(b.name));
  const title = status === "paid" ? "Paid employees" : "Unpaid employees";
  const summaryText =
    rows.length === 0
      ? status === "paid"
        ? "Nobody has been marked paid for this month."
        : "Everyone has been paid for this month."
      : status === "paid"
        ? "Employees who have been marked paid."
        : "Employees who have not been marked paid.";

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-violet">{period}</p>
        <span className="relative">
          <select
            value={status}
            onChange={(event) => onStatus(event.target.value as "unpaid" | "paid")}
            aria-label="Show paid or unpaid employees"
            className="cursor-pointer appearance-none rounded-full border border-line bg-white py-1.5 pr-8 pl-3 text-sm font-medium text-heading focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
          >
            <option value="unpaid">Unpaid</option>
            <option value="paid">Paid</option>
          </select>
          <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-violet" aria-hidden />
        </span>
      </div>
      <h2 className="mt-1 text-lg font-semibold text-heading">{title}</h2>
      <p className="mt-1 text-sm text-muted">{summaryText}</p>
      <dl className="mt-4 space-y-2 text-sm">
        {rows.length === 0 ? (
          <div className="flex items-center justify-between gap-4 rounded-xl border border-line bg-paper/70 px-3 py-2.5">
            <dt className="text-muted">{status === "paid" ? "Paid" : "Unpaid"}</dt>
            <dd className="font-medium text-heading">None</dd>
          </div>
        ) : (
          rows.map((row) => (
            <div key={row.employee_id} className="flex items-center justify-between gap-4 rounded-xl border border-line bg-paper/70 px-3 py-2.5">
              <dt className="text-muted">{row.name}</dt>
              <dd className="text-right font-medium text-heading">{formatPeso(row.total_salary)}</dd>
            </div>
          ))
        )}
      </dl>
    </Card>
  );
}

function buildReports(summary: PayrollSummary, period: string) {
  const overtime = summary.rows.filter((row) => row.ot_days > 0).sort((a, b) => a.name.localeCompare(b.name));
  const jobs = new Map<string, number>();
  for (const row of summary.rows) {
    jobs.set(row.position, (jobs.get(row.position) ?? 0) + 1);
  }

  return [
    {
      title: `${period} payroll`,
      period,
      summary: "Total payroll for the month, split into paid and unpaid.",
      lines: [
        { label: "Total payroll", value: formatPeso(summary.total_payroll) },
        { label: "Paid", value: formatPeso(summary.total_paid) },
        { label: "Unpaid", value: formatPeso(summary.total_unpaid) },
        { label: "Employees paid", value: `${summary.paid_count} / ${summary.employee_count}` },
      ],
    },
    {
      title: "Overtime days",
      period,
      summary: "Days worked outside an employee's schedule.",
      lines:
        overtime.length === 0
          ? [{ label: "Everyone", value: "0 overtime days" }]
          : [
              ...overtime.map((row) => ({
                label: row.name,
                value: `${row.ot_days} overtime day${row.ot_days === 1 ? "" : "s"}`,
              })),
              { label: "Everyone else", value: "0 overtime days" },
            ],
    },
    {
      title: "Employees by job",
      period,
      summary: "How many people in each job are on this payroll.",
      lines: [...jobs.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([job, count]) => ({ label: job, value: String(count) })),
    },
  ];
}
