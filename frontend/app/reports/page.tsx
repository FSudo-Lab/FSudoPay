"use client";

import { Download } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { AppShell, FullPageLoading } from "@/components/app-shell";
import { MonthSelect } from "@/components/month-select";
import { Button, Card, LoadError, LoadingState, PageBanner, PhoneFacts, StatCard, StatusBadge } from "@/components/ui";
import { api, type PayrollDetail } from "@/lib/api";
import { loadErrorMessage } from "@/lib/errors";
import { useRequireRole } from "@/lib/auth";
import { formatMonth, formatMonthName, formatPeso, manilaYear } from "@/lib/format";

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

function pdfMoney(value: number) {
  const amount = value.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `₱${amount}`;
}

async function fontBase64(path: string) {
  const response = await fetch(path);
  if (!response.ok) throw new Error("Could not load the report font.");
  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

async function loadPdfFont(doc: import("jspdf").jsPDF) {
  const regular = await fontBase64("/fonts/NotoSans-Regular.ttf");
  const bold = await fontBase64("/fonts/NotoSans-Bold.ttf");
  doc.addFileToVFS("NotoSans-Regular.ttf", regular);
  doc.addFont("NotoSans-Regular.ttf", "NotoSans", "normal");
  doc.addFileToVFS("NotoSans-Bold.ttf", bold);
  doc.addFont("NotoSans-Bold.ttf", "NotoSans", "bold");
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

function formatWorkDate(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-PH", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function dayCount(count: number) {
  return `${count} day${count === 1 ? "" : "s"}`;
}

function DateLines({ dates }: { dates: string[] }) {
  const sorted = [...dates].sort();
  if (sorted.length === 0) return <p className="mt-1 text-xs text-muted">None this month.</p>;
  return (
    <ul className="mt-1 space-y-0.5 text-xs text-muted">
      {sorted.map((day) => (
        <li key={day}>{formatWorkDate(day)}</li>
      ))}
    </ul>
  );
}

function salaryRangeLabel(fromMonth: string, toMonth: string) {
  if (!fromMonth || !toMonth) return "All time";
  const from = fromMonth <= toMonth ? fromMonth : toMonth;
  const to = fromMonth <= toMonth ? toMonth : fromMonth;
  if (from === to) return formatMonth(from);
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  const start = sameYear ? formatMonthName(from) : formatMonth(from);
  const end = sameYear ? formatMonthName(to) : formatMonth(to);
  return `${start} - ${end}`;
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function ReportsPage() {
  const { ready, user } = useRequireRole("employee");
  const [months, setMonths] = useState<string[]>([]); // all months, newest-first
  const [allData, setAllData] = useState<PayrollDetail[]>([]); // all loaded, oldest-first
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fromMonth, setFromMonth] = useState<string>("");
  const [toMonth, setToMonth] = useState<string>("");
  const [breakdownMonth, setBreakdownMonth] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    api
      .mySalaries()
      .then((rows) => {
        if (cancelled) return;
        const listed = rows.map((row) => row.month);
        setMonths(listed);
        setAllData([...rows].reverse()); // oldest-first
        if (listed.length > 0) {
          const year = manilaYear();
          const ym = listed.filter((month) => month.startsWith(`${year}-`));
          const rangeMonths = ym.length > 0 ? ym : listed;
          setFromMonth(rangeMonths[rangeMonths.length - 1]); // oldest in range
          setToMonth(rangeMonths[0]);                        // newest in range
        }
        setLoading(false);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(loadErrorMessage(e, "reports"));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ready, reloadKey]);

  // month options for selects — oldest-first for natural from→to ordering
  const monthOptions = useMemo(() => [...months].reverse(), [months]);

  // Apply from/to filter (always oldest ≤ newest regardless of user pick order)
  const yearData = useMemo(() => {
    if (!fromMonth || !toMonth) return allData;
    const from = fromMonth <= toMonth ? fromMonth : toMonth;
    const to   = fromMonth <= toMonth ? toMonth   : fromMonth;
    return allData.filter((d) => d.month >= from && d.month <= to);
  }, [allData, fromMonth, toMonth]);

  const breakdownMonths = useMemo(() => [...yearData].reverse().map((row) => row.month), [yearData]);
  const breakdown = yearData.find((row) => row.month === breakdownMonth) ?? yearData[yearData.length - 1] ?? null;

  useEffect(() => {
    if (yearData.length === 0) return;
    setBreakdownMonth((current) =>
      yearData.some((row) => row.month === current) ? current : yearData[yearData.length - 1].month,
    );
  }, [yearData]);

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

  async function handleDownload() {
    try {
      const { default: jsPDF } = await import("jspdf");
      const { default: autoTable } = await import("jspdf-autotable");
      const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
      await loadPdfFont(doc);
      const logo = await logoDataUrl();
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const margin = 14;
      const range = salaryRangeLabel(fromMonth, toMonth);
      const painted = new Set<number>();
      const person = yearData[0]?.name || user?.name || "";
      const position = yearData[0]?.position || user?.position || "";

      function paintPage() {
        const number = doc.getCurrentPageInfo().pageNumber;
        if (painted.has(number)) return;
        painted.add(number);
        const size = 12;
        doc.addImage(logo, "PNG", (pageWidth - size) / 2, 8, size, size);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(14);
        const brandLeft = "FSudo";
        const brandRight = "Pay";
        const brandX = (pageWidth - (doc.getTextWidth(brandLeft) + doc.getTextWidth(brandRight))) / 2;
        doc.setTextColor("#242653");
        doc.text(brandLeft, brandX, 26);
        doc.setTextColor("#8b25cf");
        doc.text(brandRight, brandX + doc.getTextWidth(brandLeft), 26);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(11);
        doc.setTextColor("#242653");
        doc.text(`${range} salary`, pageWidth / 2, 32, { align: "center" });
        doc.setDrawColor("#e5e1ec");
        doc.line(margin, 36, pageWidth - margin, 36);
        doc.setFontSize(9);
        doc.setTextColor("#55566e");
        doc.text(`Page ${number}`, pageWidth / 2, pageHeight - 6, { align: "center" });
      }

      function tableEnd() {
        const placed = doc as import("jspdf").jsPDF & { lastAutoTable?: { finalY: number } };
        return placed.lastAutoTable?.finalY ?? 42;
      }

      paintPage();
      let y = 44;
      if (person) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(12);
        doc.setTextColor("#242653");
        doc.text(person, margin, y);
        y += 5;
        if (position) {
          doc.setFont("helvetica", "normal");
          doc.setFontSize(9);
          doc.setTextColor("#55566e");
          doc.text(position, margin, y);
          y += 4;
        }
      }

      const tableMargin = { top: 42, left: margin, right: margin, bottom: 14 };
      const tableStyles = {
        font: "NotoSans",
        fontSize: 9,
        textColor: [36, 38, 83] as [number, number, number],
        cellPadding: 2.2,
        lineColor: [229, 225, 236] as [number, number, number],
        lineWidth: 0.1,
      };

      if (annual) {
        autoTable(doc, {
          startY: y + 2,
          margin: tableMargin,
          theme: "plain",
          head: [["Year-to-date", "Monthly average", "Projected annual"]],
          body: [[pdfMoney(annual.ytd), pdfMoney(annual.avg), pdfMoney(annual.projected)]],
          styles: { ...tableStyles, halign: "center" },
          headStyles: { fillColor: [36, 38, 83], textColor: 255, fontStyle: "bold", font: "NotoSans" },
          didDrawPage: paintPage,
        });
        y = tableEnd() + 10;
      }

      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.setTextColor("#242653");
      doc.text("Monthly breakdown", margin, y);
      y += 4;

      const regularDays = yearData.reduce((sum, row) => sum + row.regular_days, 0);
      const otDays = yearData.reduce((sum, row) => sum + row.ot_days, 0);
      const holidayDays = yearData.reduce((sum, row) => sum + row.holiday_days, 0);
      const worked = yearData.reduce((sum, row) => sum + row.days_worked, 0);
      autoTable(doc, {
        startY: y,
        margin: tableMargin,
        theme: "plain",
        showFoot: "lastPage",
        head: [["Month", "Regular", "Overtime", "Holiday", "Days", "Total", "Status"]],
        body: yearData.map((row) => [
          formatMonth(row.month),
          `${row.regular_days}d`,
          `${row.ot_days}d`,
          `${row.holiday_days}d`,
          String(row.days_worked),
          pdfMoney(row.total_salary),
          row.paid ? "Paid" : "Unpaid",
        ]),
        foot: annual
          ? [["Total", `${regularDays}d`, `${otDays}d`, `${holidayDays}d`, String(worked), pdfMoney(annual.ytd), ""]]
          : undefined,
        styles: { ...tableStyles, valign: "middle", halign: "center" },
        headStyles: { fillColor: [36, 38, 83], textColor: 255, fontStyle: "bold", font: "NotoSans", fontSize: 8, halign: "center" },
        footStyles: { fillColor: [251, 250, 252], textColor: [36, 38, 83], fontStyle: "bold", font: "NotoSans", halign: "center" },
        alternateRowStyles: { fillColor: [251, 250, 252] },
        columnStyles: {
          0: { cellWidth: 36, halign: "center" },
          1: { cellWidth: 22, halign: "center" },
          2: { cellWidth: 26, halign: "center" },
          3: { cellWidth: 24, halign: "center" },
          4: { cellWidth: 18, halign: "center" },
          5: { cellWidth: 34, halign: "center" },
          6: { cellWidth: 22, halign: "center" },
        },
        didParseCell(data) {
          data.cell.styles.halign = "center";
          if (data.section === "body" && data.column.index === 6) {
            const paid = yearData[data.row.index]?.paid;
            data.cell.styles.textColor = paid ? [4, 120, 87] : [180, 83, 9];
            data.cell.styles.fontStyle = "bold";
          }
        },
        didDrawPage: paintPage,
      });

      doc.save(`FSudoPay salary ${range}.pdf`);
    } catch {
      setError("Could not download the salary PDF.");
    }
  }

  if (!ready) return <FullPageLoading />;
  if (loading) {
    return (
      <AppShell>
        <PageBanner art="reports" title="Reports" subtitle="A summary of your salary that you can download." />
        <LoadingState label="Loading reports" />
      </AppShell>
    );
  }

  return (
    <AppShell>
        <PageBanner art="reports" title="Reports" subtitle="A summary of your salary that you can download.">
          <Button onClick={handleDownload}>
            <Download className="size-4" /> Download PDF
          </Button>
        </PageBanner>

        {error && (
          <Card className="mb-6">
            <LoadError message={error} onRetry={() => setReloadKey((n) => n + 1)} />
          </Card>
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

        {breakdown && (
          <Card>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-semibold text-heading">Monthly Breakdown</h2>
              <MonthSelect
                months={breakdownMonths}
                value={breakdown.month}
                onChange={setBreakdownMonth}
              />
            </div>

            <div className="md:hidden">
              <PhoneFacts
                items={[
                  { label: "Regular", value: dayCount(breakdown.regular_days) },
                  { label: "Overtime", value: dayCount(breakdown.ot_days) },
                  { label: "Holiday", value: dayCount(breakdown.holiday_days) },
                  { label: "Days worked", value: breakdown.days_worked },
                  { label: "Total", value: formatPeso(breakdown.total_salary) },
                  { label: "Status", value: <StatusBadge paid={breakdown.paid} /> },
                ]}
              />
            </div>
            <div className="-mx-2 hidden overflow-x-auto px-2 md:block">
              <table className="w-full min-w-[40rem] text-center text-sm">
                <thead>
                  <tr className="border-b border-line text-xs uppercase tracking-[0.12em] text-muted">
                    <th className="px-3 pb-3 font-semibold">Regular</th>
                    <th className="px-3 pb-3 font-semibold">Overtime</th>
                    <th className="px-3 pb-3 font-semibold">Holiday</th>
                    <th className="px-3 pb-3 font-semibold">Days worked</th>
                    <th className="px-3 pb-3 font-semibold">Total</th>
                    <th className="px-3 pb-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="px-3 py-4 align-top font-medium tabular-nums text-heading">{dayCount(breakdown.regular_days)}</td>
                    <td className="px-3 py-4 align-top">
                      <p className="font-medium tabular-nums text-heading">{dayCount(breakdown.ot_days)}</p>
                      <DateLines dates={breakdown.ot_dates ?? []} />
                    </td>
                    <td className="px-3 py-4 align-top">
                      <p className="font-medium tabular-nums text-heading">{dayCount(breakdown.holiday_days)}</p>
                      <DateLines dates={breakdown.holiday_dates ?? []} />
                    </td>
                    <td className="px-3 py-4 align-top tabular-nums text-heading">{breakdown.days_worked}</td>
                    <td className="px-3 py-4 align-top font-semibold tabular-nums text-heading">{formatPeso(breakdown.total_salary)}</td>
                    <td className="px-3 py-4 align-top">
                      <StatusBadge paid={breakdown.paid} />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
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
