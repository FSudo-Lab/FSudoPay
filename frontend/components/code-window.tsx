"use client";

import { useEffect, useState } from "react";

const SNIPPETS = [
  ["const salary = await compute({", "  days: 22,", "  perDayFee: 1200,", "})"],
  ["function overtime(day) {", "  return day.isWeekend()", "}"],
  ["const payroll = {", '  status: "paid",', '  month: "november",', "}"],
];

const TYPE_MS = 42;

export function CodeWindow() {
  const [snippet, setSnippet] = useState(0);
  const [visible, setVisible] = useState(0);
  const full = SNIPPETS[snippet].join("\n");

  useEffect(() => {
    setVisible(0);
    const typing = window.setInterval(() => {
      setVisible((n) => {
        if (n >= full.length) {
          window.clearInterval(typing);
          return n;
        }
        return n + 1;
      });
    }, TYPE_MS);
    const next = window.setTimeout(() => setSnippet((s) => (s + 1) % SNIPPETS.length), full.length * TYPE_MS + 2200);
    return () => {
      window.clearInterval(typing);
      window.clearTimeout(next);
    };
  }, [full]);

  const lines = full.slice(0, visible).split("\n");

  return (
    <div
      className="relative overflow-hidden rounded-3xl border border-[#30315b] bg-ink shadow-2xl shadow-navy/30"
      aria-hidden="true"
    >
      <div className="flex items-center gap-2 border-b border-white/10 bg-[#191b3d] px-5 py-3.5">
        <span className="size-3 rounded-full bg-[#ff5f57]" />
        <span className="size-3 rounded-full bg-[#febc2e]" />
        <span className="size-3 rounded-full bg-[#28c840]" />
        <span className="ml-3 font-mono text-[11px] text-white/35">fsudopay / payroll.ts</span>
      </div>
      <div className="h-52 p-6 font-mono text-sm leading-7">
        <div className="mb-3 flex items-center gap-2 text-white/30">
          <span>01</span>
          <span className="h-px w-8 bg-magenta/70" />
          <span>payroll made simple</span>
        </div>
        {lines.map((line, i) => (
          <div key={i} className="flex gap-3">
            <span className="w-4 text-right text-white/20">{String(i + 2).padStart(2, "0")}</span>
            <span className={`whitespace-pre ${i === 0 ? "text-[#e68af0]" : "text-[#c8c9ec]"}`}>
              {line}
              {i === lines.length - 1 && <span className="animate-pulse">▊</span>}
            </span>
          </div>
        ))}
      </div>
      <div className="absolute -bottom-16 -right-16 size-48 rounded-full bg-magenta/25 blur-3xl" />
    </div>
  );
}
