"use client";

import { jsPDF } from "jspdf";
import { ChevronDown, Download } from "lucide-react";
import { useEffect, useState } from "react";
import { YearMonthSelect } from "@/components/month-select";
import { Button, Card, ErrorNote, LoadingState, PageBanner } from "@/components/ui";
import { api, ApiError, type PayrollRow, type PayrollSummary } from "@/lib/api";
import { useRequireRole } from "@/lib/auth";
import { formatMonth, formatMonthName, formatPeso } from "@/lib/format";

export default function ReportsPage() {
  const { ready } = useRequireRole("admin");
  const [months, setMonths] = useState<string[]>([]);
  const [month, setMonth] = useState("");
  const [summary, setSummary] = useState<PayrollSummary | null>(null);
  const [payStatus, setPayStatus] = useState<"unpaid" | "paid">("unpaid");
  const [trend, setTrend] = useState<PayrollSummary[]>([]);
  const [chart, setChart] = useState<"trend" | "jobs">("trend");
  const [jobMonth, setJobMonth] = useState("");
  const [jobSummary, setJobSummary] = useState<PayrollSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!ready) return;
    api
      .months()
      .then((rows) => {
        setMonths(rows);
        setMonth(rows[0] ?? "");
        setJobMonth(rows[0] ?? "");
        if (rows.length === 0) setLoading(false);
      })
      .catch((e: ApiError) => {
        setError(e.message);
        setLoading(false);
      });
  }, [ready]);

  useEffect(() => {
    if (!ready || !month) return;
    api
      .payroll(month)
      .then((row) => {
        setSummary(row);
        setError(null);
      })
      .catch((e: ApiError) => setError(e.message))
      .finally(() => setLoading(false));
  }, [ready, month]);

  useEffect(() => {
    if (!ready || !jobMonth) return;
    api
      .payroll(jobMonth)
      .then(setJobSummary)
      .catch((e: ApiError) => setError(e.message));
  }, [ready, jobMonth]);

  useEffect(() => {
    if (!ready || months.length === 0) return;
    Promise.all([...months].reverse().map((item) => api.payroll(item)))
      .then(setTrend)
      .catch((e: ApiError) => setError(e.message));
  }, [ready, months]);

  const period = summary ? formatMonth(summary.month) : "";
  const reports = summary ? buildReports(summary, period) : [];
  const exportSummaries = chart === "jobs" ? (jobSummary ? [jobSummary] : []) : trend;

  return (
    <>
      <PageBanner art="reports" title="Reports" subtitle="Payroll totals, unpaid employees, and overtime." />
      {error && (
        <div className="mb-6">
          <ErrorNote message={error} />
        </div>
      )}
      {loading ? <LoadingState /> : <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-full border border-line bg-white p-1" role="tablist" aria-label="Chart">
          <ChartTab current={chart} value="trend" label="Payroll trend" onClick={setChart} />
          <ChartTab current={chart} value="jobs" label="By job" onClick={setChart} />
        </div>
        <Button
          type="button"
          onClick={() => {
            if (exportSummaries.length === 0) return;
            void exportPayrollPdf(exportSummaries).catch(() => setError("Could not download the payroll PDF."));
          }}
          disabled={exportSummaries.length === 0}
        >
          <Download className="size-4" /> Export
        </Button>
      </div>
      <Card className="mb-4">
        {chart === "trend" ? (
          <>
            <div className="mb-5 flex items-baseline justify-between">
              <h2 className="text-xl font-semibold text-heading">Payroll trend</h2>
              <span className="text-sm text-muted">
                {trend.length} month{trend.length === 1 ? "" : "s"}
              </span>
            </div>
            {trend.length > 0 ? <PayrollTrendChart data={trend} /> : <p className="text-sm text-muted">No payroll trend yet.</p>}
          </>
        ) : (
          <>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-semibold text-heading">Payroll by job</h2>
              {months.length > 0 && <YearMonthSelect months={months} value={jobMonth} onChange={setJobMonth} />}
            </div>
            {jobSummary && jobSummary.rows.length > 0 ? (
              <JobBarChart summary={jobSummary} />
            ) : (
              <p className="text-sm text-muted">No jobs for this month.</p>
            )}
          </>
        )}
      </Card>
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
      </>}
    </>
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

function ChartTab({
  current,
  value,
  label,
  onClick,
}: {
  current: "trend" | "jobs";
  value: "trend" | "jobs";
  label: string;
  onClick: (value: "trend" | "jobs") => void;
}) {
  const active = current === value;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      className={`rounded-full px-4 py-1.5 text-sm font-semibold ${active ? "bg-violet text-white" : "text-muted hover:text-violet"}`}
      onClick={() => onClick(value)}
    >
      {label}
    </button>
  );
}

function JobBarChart({ summary }: { summary: PayrollSummary }) {
  const [hover, setHover] = useState<number | null>(null);
  const jobs = jobsFrom(summary);
  const width = 640;
  const height = 240;
  const pad = { left: 52, right: 12, top: 16, bottom: 48 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const yTop = 120_000;
  const ticks = [0, 30_000, 60_000, 90_000, 120_000];
  const slot = innerW / jobs.length;
  const barW = Math.min(42, slot * 0.55);
  const active = hover === null ? null : jobs[hover];
  const activeTop = active ? pad.top + (1 - (active.regular + active.ot + active.holiday) / yTop) * innerH : 0;
  const activeX = hover === null ? 0 : pad.left + slot * hover + slot / 2;

  return (
    <div>
      <div className="relative">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full">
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
        {jobs.map((job, index) => {
          const x = pad.left + slot * index + (slot - barW) / 2;
          const parts = [
            { value: job.regular, color: "var(--color-navy)" },
            { value: job.ot, color: "var(--color-violet)" },
            { value: job.holiday, color: "var(--color-magenta)" },
          ];
          let cursor = pad.top + innerH;
          const label = job.job.split(" ");
          return (
            <g key={job.job} onMouseEnter={() => setHover(index)} onMouseLeave={() => setHover(null)}>
              <rect x={pad.left + slot * index} y={pad.top} width={slot} height={innerH + 36} fill="transparent" />
              {parts.map((part) => {
                const h = (part.value / yTop) * innerH;
                cursor -= h;
                return <rect key={part.color} x={x} y={cursor} width={barW} height={Math.max(h, 0)} fill={part.color} />;
              })}
              <text x={x + barW / 2} y={height - 28} textAnchor="middle" fontSize="10" fill="var(--color-muted)">
                {label[0]}
              </text>
              {label.length > 1 && (
                <text x={x + barW / 2} y={height - 16} textAnchor="middle" fontSize="10" fill="var(--color-muted)">
                  {label.slice(1).join(" ")}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {active && (
        <div
          className="pointer-events-none absolute z-10 w-44 rounded-xl border border-line bg-white px-3 py-2.5 text-xs shadow-lg"
          style={{
            left: `clamp(0px, calc(${(activeX / width) * 100}% - 5.5rem), calc(100% - 11rem))`,
            top: `${(activeTop / height) * 100}%`,
            transform: "translateY(calc(-100% - 8px))",
          }}
        >
          <p className="font-semibold text-heading">{active.job}</p>
          <p className="mt-0.5 text-muted">
            {active.count} employee{active.count === 1 ? "" : "s"}
          </p>
          <p className="mt-2 flex justify-between gap-3">
            <span className="text-muted">Regular</span>
            <span className="font-semibold text-heading">{formatPeso(active.regular)}</span>
          </p>
          <p className="mt-1 flex justify-between gap-3">
            <span className="text-muted">Overtime</span>
            <span className="font-semibold text-violet">{formatPeso(active.ot)}</span>
          </p>
          <p className="mt-1 flex justify-between gap-3">
            <span className="text-muted">Holiday</span>
            <span className="font-semibold text-heading">{formatPeso(active.holiday)}</span>
          </p>
        </div>
      )}
      </div>
      <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-sm bg-navy" /> Regular</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-sm bg-violet" /> Overtime</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-sm bg-magenta" /> Holiday</span>
      </div>
    </div>
  );
}

function jobsFrom(summary: PayrollSummary) {
  const map = new Map<string, { job: string; count: number; regular: number; ot: number; holiday: number }>();
  for (const row of summary.rows) {
    const job = row.position || "Unassigned";
    const current = map.get(job) ?? { job, count: 0, regular: 0, ot: 0, holiday: 0 };
    current.count += 1;
    current.regular += row.regular_pay;
    current.ot += row.ot_pay;
    current.holiday += row.holiday_pay;
    map.set(job, current);
  }
  return [...map.values()].sort((a, b) => a.job.localeCompare(b.job));
}

function pdfMoney(value: number) {
  return `PHP ${value.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

async function logoDataUrl() {
  const response = await fetch("/logo.png");
  if (!response.ok) throw new Error("Could not load the logo.");
  const blob = await response.blob();
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not load the logo."));
    reader.readAsDataURL(blob);
  });
}

function exportFileName(summaries: PayrollSummary[]) {
  const first = summaries[0];
  const last = summaries[summaries.length - 1];
  if (summaries.length === 1) return `FSudoPay payroll ${formatMonth(first.month)}.pdf`;
  const sameYear = first.month.slice(0, 4) === last.month.slice(0, 4);
  const start = sameYear ? formatMonthName(first.month) : formatMonth(first.month);
  const end = sameYear ? formatMonthName(last.month) : formatMonth(last.month);
  return `FSudoPay ${start} - ${end}.pdf`;
}

async function exportPayrollPdf(summaries: PayrollSummary[]) {
  const logo = await logoDataUrl();
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const first = summaries[0];
  const last = summaries[summaries.length - 1];
  const range =
    summaries.length === 1
      ? formatMonth(first.month)
      : `${formatMonthName(first.month)} - ${formatMonthName(last.month)}`;
  let page = 1;

  function paintHeader(continued: boolean) {
    const size = 16;
    doc.addImage(logo, "PNG", (pageWidth - size) / 2, 12, size, size);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    const brandLeft = "FSudo";
    const brandRight = "Pay";
    const brandX = (pageWidth - (doc.getTextWidth(brandLeft) + doc.getTextWidth(brandRight))) / 2;
    doc.setTextColor("#242653");
    doc.text(brandLeft, brandX, 36);
    doc.setTextColor("#8b25cf");
    doc.text(brandRight, brandX + doc.getTextWidth(brandLeft), 36);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(12);
    doc.setTextColor("#242653");
    doc.text(continued ? `${range} payroll  ·  continued` : `${range} payroll`, pageWidth / 2, 44, { align: "center" });
    doc.setDrawColor("#e5e1ec");
    doc.line(margin, 48, pageWidth - margin, 48);
  }

  function paintFooter() {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor("#55566e");
    doc.text(`Page ${page}`, pageWidth / 2, pageHeight - 8, { align: "center" });
  }

  function nextPage() {
    paintFooter();
    doc.addPage();
    page += 1;
    paintHeader(true);
    return 56;
  }

  paintHeader(false);
  let y = 56;
  for (const summary of summaries) {
    if (y > pageHeight - 78) y = nextPage();
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor("#242653");
    doc.text(formatMonth(summary.month), margin, y);
    y += 4;
    const totals: [string, string][] = [
      ["Total payroll", pdfMoney(summary.total_payroll)],
      ["Paid", pdfMoney(summary.total_paid)],
      ["Unpaid", pdfMoney(summary.total_unpaid)],
      ["Employees paid", `${summary.paid_count} / ${summary.employee_count}`],
    ];
    const boxW = (pageWidth - margin * 2 - 9) / 4;
    totals.forEach(([label, value], index) => {
      const x = margin + index * (boxW + 3);
      doc.setFillColor("#fbfafc");
      doc.setDrawColor("#e5e1ec");
      doc.roundedRect(x, y, boxW, 16, 2, 2, "FD");
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor("#55566e");
      doc.text(label, x + 3, y + 6);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor("#242653");
      doc.text(value, x + 3, y + 12);
    });
    y += 22;
    const rows = [...summary.rows].sort((a, b) => a.name.localeCompare(b.name));
    for (const row of rows) {
      if (y > pageHeight - 52) y = nextPage();
      y = drawEmployee(doc, row, y, margin, pageWidth);
    }
    y += 6;
  }
  paintFooter();
  doc.save(exportFileName(summaries));
}

function drawEmployee(doc: jsPDF, row: PayrollRow, y: number, margin: number, pageWidth: number) {
  const width = pageWidth - margin * 2;
  doc.setFillColor("#ffffff");
  doc.setDrawColor("#e5e1ec");
  doc.roundedRect(margin, y, width, 36, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor("#242653");
  doc.text(row.name, margin + 4, y + 7);
  doc.setFontSize(9);
  doc.setTextColor(row.paid ? "#047857" : "#8b25cf");
  doc.text(row.paid ? "Paid" : "Unpaid", pageWidth - margin - 4, y + 7, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setTextColor("#55566e");
  doc.text(row.position || "No job", margin + 4, y + 13);
  doc.text(`Per day  ${pdfMoney(row.per_day_fee)}`, pageWidth - margin - 4, y + 13, { align: "right" });
  const days: [string, string][] = [
    ["Days worked", String(row.days_worked)],
    ["Regular days", String(row.regular_days)],
    ["Overtime days", String(row.ot_days)],
    ["Holiday days", String(row.holiday_days)],
  ];
  const pays: [string, string][] = [
    ["Regular pay", pdfMoney(row.regular_pay)],
    ["Overtime pay", pdfMoney(row.ot_pay)],
    ["Holiday pay", pdfMoney(row.holiday_pay)],
    ["Total salary", pdfMoney(row.total_salary)],
  ];
  const col = (width - 8) / 4;
  days.forEach(([label, value], index) => {
    const x = margin + 4 + col * index;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor("#55566e");
    doc.text(label, x, y + 20);
    doc.setFont("helvetica", "bold");
    doc.setTextColor("#242653");
    doc.text(value, x, y + 24.5);
  });
  pays.forEach(([label, value], index) => {
    const x = margin + 4 + col * index;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor("#55566e");
    doc.text(label, x, y + 29);
    doc.setFont("helvetica", "bold");
    doc.setTextColor("#242653");
    doc.text(value, x, y + 33.5);
  });
  return y + 40;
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
