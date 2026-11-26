"use client";

import { Download } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { AppShell, FullPageLoading } from "@/components/app-shell";
import { Button, Card, ErrorNote, PageBanner, StatCard, StatusBadge } from "@/components/ui";
import { api, ApiError, type PayrollDetail } from "@/lib/api";
import { useRequireRole } from "@/lib/auth";
import { formatMonth, formatPeso } from "@/lib/format";

const PAGE_SIZE = 5;

// ── Smooth SVG path ───────────────────────────────────────────────────────────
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

// ── Line chart ────────────────────────────────────────────────────────────────
function SalaryLineChart({ data }: { data: PayrollDetail[] }) {
  const [hover, setHover] = useState<{ idx: number; cx: number; cy: number } | null>(null);
  if (data.length < 2) return null;

  const W = 600, H = 148, PL = 48, PR = 16, PT = 18, PB = 30;
  const cW = W - PL - PR, cH = H - PT - PB;
  const vals = data.map((d) => d.total_salary);
  const rawMax = Math.max(...vals);
  const rawMin = Math.min(...vals);
  const yTop = Math.ceil((rawMax * 1.1) / 1000) * 1000;
  const yBot = Math.max(0, Math.floor((rawMin * 0.9) / 1000) * 1000);
  const yRange = yTop - yBot || 1;

  const pts = data.map((d, i) => ({
    x: PL + (i / (data.length - 1)) * cW,
    y: PT + (1 - (d.total_salary - yBot) / yRange) * cH,
    d,
  }));

  const linePath = smoothPath(pts.map(({ x, y }) => ({ x, y })));
  const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(2)} ${(PT + cH).toFixed(2)} L ${pts[0].x.toFixed(2)} ${(PT + cH).toFixed(2)} Z`;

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
        <linearGradient id="rep-sg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--color-violet)" stopOpacity="0.12" />
          <stop offset="100%" stopColor="var(--color-violet)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0, 1 / 3, 2 / 3, 1].map((t, gi) => {
        const y = PT + t * cH;
        const val = Math.round((yTop - t * yRange) / 1000) * 1000;
        return (
          <g key={gi}>
            <line x1={PL} x2={W - PR} y1={y} y2={y} stroke="var(--color-line)" strokeWidth="0.75" strokeDasharray="4 3" />
            <text x={PL - 5} y={y + 4} fontSize="9" textAnchor="end" fill="var(--color-muted)">
              ₱{(val / 1000).toFixed(0)}k
            </text>
          </g>
        );
      })}
      <path d={areaPath} fill="url(#rep-sg)" />
      <path d={linePath} fill="none" stroke="var(--color-violet)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      {hovPt && (
        <line x1={hovPt.x} x2={hovPt.x} y1={PT} y2={PT + cH} stroke="var(--color-violet)" strokeWidth="0.75" strokeDasharray="4 2" opacity="0.3" />
      )}
      {/* Data point dots */}
      {pts.map(({ x, y, d }) => {
        const isHov = hover !== null && d.month === pts[hover.idx].d.month;
        return (
          <circle key={d.month + "-dot"} cx={x} cy={y} r={isHov ? 4.5 : 3}
            fill="white" stroke="var(--color-violet)" strokeWidth="1.5" />
        );
      })}
      {pts.map(({ x, d }) => (
        <text key={d.month} x={x} y={H - 6} fontSize="10" textAnchor="middle" fill="var(--color-muted)">
          {formatMonth(d.month).split(" ")[0].slice(0, 3)}
        </text>
      ))}
      {/* Compact tooltip */}
      {hovPt && (
        <g
          transform={`translate(${ttX.toFixed(1)}, ${ttY.toFixed(1)})`}
          style={{ filter: "drop-shadow(0 2px 8px rgba(0,0,0,0.10))", transition: "transform 0.07s ease-out" }}
        >
          <rect x="0" y="0" width="138" height="44" rx="7" fill="white" stroke="var(--color-line)" strokeWidth="1" />
          <circle cx="10" cy="14" r="3.5" fill="var(--color-violet)" />
          <text x="18" y="18" fontSize="9.5" fill="var(--color-muted)">{formatMonth(hovPt.d.month)}</text>
          <text x="10" y="36" fontSize="12" fontWeight="700" fill="var(--color-violet)">{formatPeso(hovPt.d.total_salary)}</text>
        </g>
      )}
    </svg>
  );
}

// ── Bar chart ─────────────────────────────────────────────────────────────────
function SalaryBarChart({ data }: { data: PayrollDetail[] }) {
  if (data.length === 0) return null;
  const W = 600, H = 160, PL = 52, PR = 16, PT = 16, PB = 36;
  const cW = W - PL - PR, cH = H - PT - PB;
  const vals = data.map((d) => d.total_salary);
  const maxVal = Math.ceil((Math.max(...vals) * 1.1) / 1000) * 1000 || 1;
  const barW = Math.min(32, (cW / data.length) * 0.6);
  const gap = cW / data.length;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ overflow: "visible" }}>
      {[0, 0.5, 1].map((t, gi) => {
        const y = PT + t * cH;
        const val = Math.round((maxVal - t * maxVal) / 1000) * 1000;
        return (
          <g key={gi}>
            <line x1={PL} x2={W - PR} y1={y} y2={y} stroke="var(--color-line)" strokeWidth="0.75" strokeDasharray="4 3" />
            <text x={PL - 5} y={y + 4} fontSize="10" textAnchor="end" fill="var(--color-muted)">
              ₱{(val / 1000).toFixed(0)}k
            </text>
          </g>
        );
      })}
      {data.map((d, i) => {
        const x = PL + gap * i + gap / 2 - barW / 2;
        const barH = (d.total_salary / maxVal) * cH;
        const y = PT + cH - barH;
        return (
          <g key={d.month}>
            <rect x={x} y={y} width={barW} height={barH} rx="4" fill="var(--color-violet)" opacity="0.75" />
            <text x={x + barW / 2} y={H - 6} fontSize="11" textAnchor="middle" fill="var(--color-muted)">
              {formatMonth(d.month).split(" ")[0].slice(0, 3)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function ReportsPage() {
  const { ready } = useRequireRole("employee");
  const [months, setMonths] = useState<string[]>([]); // all months, newest-first
  const [allData, setAllData] = useState<PayrollDetail[]>([]); // all loaded, oldest-first
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [fromMonth, setFromMonth] = useState<string>("");
  const [toMonth, setToMonth] = useState<string>("");

  useEffect(() => {
    if (!ready) return;
    api
      .months()
      .then((m) => {
        setMonths(m);
        if (m.length === 0) { setLoading(false); return; }
        // Default range: current year (or all months if none match current year)
        const year = new Date().getFullYear();
        const ym = m.filter((x) => x.startsWith(`${year}-`));
        const rangeMonths = ym.length > 0 ? ym : m;
        setFromMonth(rangeMonths[rangeMonths.length - 1]); // oldest in range
        setToMonth(rangeMonths[0]);                        // newest in range
        // Load ALL months' data upfront
        return Promise.all(m.map((x) => api.mySalary(x))).then((rows) => {
          setAllData([...rows].reverse()); // oldest-first
          setLoading(false);
        });
      })
      .catch((e: ApiError) => { setError(e.message); setLoading(false); });
  }, [ready]);

  // month options for selects — oldest-first for natural from→to ordering
  const monthOptions = useMemo(() => [...months].reverse(), [months]);

  // Apply from/to filter (always oldest ≤ newest regardless of user pick order)
  const yearData = useMemo(() => {
    if (!fromMonth || !toMonth) return allData;
    const from = fromMonth <= toMonth ? fromMonth : toMonth;
    const to   = fromMonth <= toMonth ? toMonth   : fromMonth;
    return allData.filter((d) => d.month >= from && d.month <= to);
  }, [allData, fromMonth, toMonth]);

  // Reset to page 1 whenever the filter changes
  useEffect(() => { setPage(1); }, [fromMonth, toMonth]);

  const annual = useMemo(() => {
    if (yearData.length === 0) return null;
    const ytd = yearData.reduce((s, d) => s + d.total_salary, 0);
    const avg = ytd / yearData.length;
    return {
      ytd,
      avg: Math.round(avg * 100) / 100,
      projected: Math.round(avg * 12 * 100) / 100,
      from: fromMonth,
      to: toMonth,
    };
  }, [yearData, fromMonth, toMonth]);

  // Quick-filter helpers
  function setThisYear() {
    const year = new Date().getFullYear();
    const ym = months.filter((x) => x.startsWith(`${year}-`));
    if (ym.length === 0) return;
    setFromMonth(ym[ym.length - 1]);
    setToMonth(ym[0]);
  }
  function setLast6() {
    const sorted = [...months].reverse(); // oldest-first
    const slice = sorted.slice(Math.max(0, sorted.length - 6));
    if (slice.length === 0) return;
    setFromMonth(slice[0]);
    setToMonth(slice[slice.length - 1]);
  }
  function setAllTime() {
    if (months.length === 0) return;
    setFromMonth(months[months.length - 1]); // oldest
    setToMonth(months[0]);                   // newest
  }

  // Pagination
  const totalPages = Math.max(1, Math.ceil(yearData.length / PAGE_SIZE));
  const paged = yearData.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  async function handleDownload() {
    const { default: jsPDF } = await import("jspdf");
    const { default: autoTable } = await import("jspdf-autotable");
    const doc = new jsPDF();
    // jsPDF's built-in Helvetica lacks the ₱ glyph — use PHP prefix instead
    const p = (val: number) => formatPeso(val).replace("₱", "PHP ");

    const rangeLabel = fromMonth && toMonth
      ? fromMonth === toMonth
        ? formatMonth(fromMonth)
        : `${formatMonth(fromMonth <= toMonth ? fromMonth : toMonth)} – ${formatMonth(fromMonth <= toMonth ? toMonth : fromMonth)}`
      : "All Time";
    const fileSlug = fromMonth && toMonth
      ? `${fromMonth <= toMonth ? fromMonth : toMonth}_${fromMonth <= toMonth ? toMonth : fromMonth}`
      : "all";

    doc.setFontSize(18);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(26, 26, 46);
    doc.text("Salary Report", 14, 20);
    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(107, 114, 128);
    doc.text(
      `${rangeLabel} — Generated ${new Date().toLocaleDateString("en-PH", { dateStyle: "long" })}`,
      14,
      28,
    );

    // Stat boxes with borders
    if (annual) {
      const stats = [
        ["YEAR-TO-DATE", p(annual.ytd)],
        ["MONTHLY AVERAGE", p(annual.avg)],
        ["PROJECTED ANNUAL", p(annual.projected)],
      ];
      const boxW = 58, boxH = 20, boxY = 33, gap = 4;
      stats.forEach(([label, value], i) => {
        const x = 14 + i * (boxW + gap);
        doc.setDrawColor(229, 231, 235);
        doc.setFillColor(255, 255, 255);
        doc.roundedRect(x, boxY, boxW, boxH, 2, 2, "S");
        doc.setFontSize(7.5);
        doc.setFont("helvetica", "normal");
        doc.setTextColor(107, 114, 128);
        doc.text(label, x + 4, boxY + 6);
        doc.setFontSize(11);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(26, 26, 46);
        doc.text(value, x + 4, boxY + 15);
      });
    }

    doc.setTextColor(0, 0, 0);
    autoTable(doc, {
      startY: 60,
      head: [["Month", "Regular", "OT", "Days", "Total Salary", "Status"]],
      body: yearData.map((r) => [
        formatMonth(r.month),
        `${r.regular_days}d`,
        `${r.ot_days}d`,
        r.days_worked,
        p(r.total_salary),
        r.paid ? "Paid" : "Unpaid",
      ]),
      foot: annual
        ? [["Total", "", "", "", p(annual.ytd), ""]]
        : undefined,
      headStyles: { fillColor: [26, 32, 74], textColor: 255, fontSize: 9 },
      footStyles: { fillColor: [240, 242, 255], textColor: [26, 32, 74], fontStyle: "bold" },
      columnStyles: {
        1: { halign: "right" },
        2: { halign: "right" },
        3: { halign: "right" },
        4: { halign: "right" },
      },
      didParseCell(data) {
        if (data.section === "body" && data.column.index === 5) {
          const paid = yearData[data.row.index]?.paid;
          data.cell.styles.textColor = paid ? [5, 150, 105] : [217, 119, 6];
        }
        if (data.section === "foot" && data.column.index === 4) {
          data.cell.styles.halign = "right";
        }
      },
    });

    doc.save(`salary-report-${fileSlug}.pdf`);
  }

  if (!ready || loading) return <FullPageLoading />;

  return (
    <AppShell>
        <PageBanner art="reports" title="Reports" subtitle="A summary of your salary that you can download.">
          <Button onClick={handleDownload}>
            <Download className="size-4" /> Download PDF
          </Button>
        </PageBanner>

        {error && (
          <div className="mb-6">
            <ErrorNote message={error} />
          </div>
        )}

        {/* Date range filter */}
        {monthOptions.length > 0 && (
          <Card className="mb-6">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-semibold text-heading">Date Range</span>
              <div className="flex items-center gap-2">
                <label className="text-xs text-muted">From</label>
                <select
                  value={fromMonth}
                  onChange={(e) => setFromMonth(e.target.value)}
                  className="rounded-xl border border-line bg-white px-3 py-1.5 text-sm text-heading focus:border-violet focus:outline-none"
                >
                  {monthOptions.map((m) => (
                    <option key={m} value={m}>{formatMonth(m)}</option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-xs text-muted">To</label>
                <select
                  value={toMonth}
                  onChange={(e) => setToMonth(e.target.value)}
                  className="rounded-xl border border-line bg-white px-3 py-1.5 text-sm text-heading focus:border-violet focus:outline-none"
                >
                  {monthOptions.map((m) => (
                    <option key={m} value={m}>{formatMonth(m)}</option>
                  ))}
                </select>
              </div>
              <div className="flex gap-2 sm:ml-auto">
                {["This Year", "Last 6 Months", "All Time"].map((label, i) => {
                  const fn = [setThisYear, setLast6, setAllTime][i];
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={fn}
                      className="rounded-xl border border-line px-3 py-1.5 text-xs font-medium text-muted transition hover:border-violet/40 hover:text-violet"
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </Card>
        )}

        {annual && (
          <div className="grid gap-4 sm:grid-cols-3 mb-6">
            <StatCard accent label="Total earned" value={formatPeso(annual.ytd)} hint={`${yearData.length} month${yearData.length !== 1 ? "s" : ""}`} />
            <StatCard label="Monthly average" value={formatPeso(annual.avg)} />
            <StatCard label="Projected annual" value={formatPeso(annual.projected)} hint="Based on monthly average" />
          </div>
        )}

        {yearData.length >= 2 && (
          <>
            <Card className="mb-6">
              <h2 className="mb-5 text-xl font-semibold text-heading">Salary Trend</h2>
              <SalaryLineChart data={yearData} />
            </Card>

            <Card className="mb-6">
              <h2 className="mb-5 text-xl font-semibold text-heading">Monthly Comparison</h2>
              <SalaryBarChart data={yearData} />
            </Card>
          </>
        )}

        {yearData.length > 0 && (
          <Card>
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-xl font-semibold text-heading">
                Monthly Breakdown
              </h2>
              <span className="text-sm text-muted">
                {yearData.length} month{yearData.length !== 1 ? "s" : ""}
              </span>
            </div>

            <div className="-mx-2 overflow-x-auto px-2">
<table className="w-full min-w-[32rem] text-left [&_td:not(:first-child)]:pl-4 [&_th:not(:first-child)]:pl-4 [&_th]:whitespace-nowrap [&_td]:whitespace-nowrap text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-[0.12em] text-muted">
                  <th className="pb-3 font-semibold">Month</th>
                  <th className="pb-3 text-right font-semibold">Regular</th>
                  <th className="pb-3 text-right font-semibold">OT</th>
                  <th className="pb-3 text-right font-semibold">Days</th>
                  <th className="pb-3 text-right font-semibold">Total</th>
                  <th className="pb-3 font-semibold pl-4">Status</th>
                </tr>
              </thead>
              <tbody>
                {paged.map((r) => (
                  <tr key={r.month} className="border-b border-line/60 last:border-0">
                    <td className="py-3 font-medium text-heading">{formatMonth(r.month)}</td>
                    <td className="py-3 text-right tabular-nums text-muted">{r.regular_days}d</td>
                    <td className="py-3 text-right tabular-nums text-muted">{r.ot_days}d</td>
                    <td className="py-3 text-right tabular-nums text-muted">{r.days_worked}</td>
                    <td className="py-3 text-right font-semibold tabular-nums text-heading">
                      {formatPeso(r.total_salary)}
                    </td>
                    <td className="py-3 pl-4">
                      <StatusBadge paid={r.paid} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
</div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="mt-5 flex items-center justify-between border-t border-line pt-4">
                <p className="text-sm text-muted">
                  Page {page} of {totalPages}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={page === 1}
                    onClick={() => setPage((p) => p - 1)}
                    className="rounded-xl border border-line px-3 py-1.5 text-sm font-medium text-heading transition hover:border-violet/40 hover:text-violet disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    ← Prev
                  </button>
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPage(p)}
                      className={`rounded-xl border px-3 py-1.5 text-sm font-medium transition ${
                        p === page
                          ? "border-violet bg-violet/10 text-violet"
                          : "border-line text-heading hover:border-violet/40 hover:text-violet"
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={page === totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="rounded-xl border border-line px-3 py-1.5 text-sm font-medium text-heading transition hover:border-violet/40 hover:text-violet disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Next →
                  </button>
                </div>
              </div>
            )}
          </Card>
        )}

        {yearData.length === 0 && !error && (
          <Card>
            <p className="py-10 text-center text-sm text-muted">No salary data available for this year.</p>
          </Card>
        )}
      </AppShell>
  );
}
