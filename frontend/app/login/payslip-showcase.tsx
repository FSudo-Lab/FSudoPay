"use client";

import { Clock, Wallet } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { formatPeso } from "@/lib/format";
import s from "./login.module.css";

// A made-up example that follows the real payroll rules:
// regular days pay the per day fee, weekend work is OT at fee x multiplier.
const PER_DAY = 1200;
const OT_MULTIPLIER = 1.25;
const REGULAR_DAYS = 17;
const OT_DAYS = 2;
const REGULAR_PAY = REGULAR_DAYS * PER_DAY; // 20,400
const OT_PAY = OT_DAYS * PER_DAY * OT_MULTIPLIER; // 3,000
const TOTAL = REGULAR_PAY + OT_PAY; // 23,400

const CYCLE_MS = 9000;
const WEEK = ["M", "T", "W", "T", "F", "S", "S"];

function delay(seconds: number): CSSProperties {
  return { "--d": `${seconds}s` } as CSSProperties;
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(query.matches);
    const onChange = () => setReduced(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

/**
 * Counts the amount up by writing straight to the element. React never owns this text,
 * so browser extensions (translate, Grammarly, dark mode) cannot break its re-renders.
 */
function useCountUp(
  ref: RefObject<HTMLElement | null>,
  target: number,
  startMs: number,
  durationMs: number,
  runKey: number,
  enabled: boolean,
) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!enabled) {
      el.textContent = formatPeso(target);
      return;
    }
    el.textContent = formatPeso(0);
    const begin = performance.now() + startMs;
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min(Math.max((now - begin) / durationMs, 0), 1);
      el.textContent = formatPeso(Math.round(target * (1 - Math.pow(1 - progress, 3))));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [ref, target, startMs, durationMs, runKey, enabled]);
}

export function PayslipShowcase() {
  const reduced = useReducedMotion();
  const [cycle, setCycle] = useState(0);

  const rootRef = useRef<HTMLDivElement>(null);
  const amountRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (reduced) return;
    const id = window.setInterval(() => {
      // Replay every CSS animation from the start. Nothing is unmounted, so the DOM stays untouched.
      rootRef.current?.getAnimations({ subtree: true }).forEach((animation) => {
        animation.cancel();
        animation.play();
      });
      setCycle((c) => c + 1);
    }, CYCLE_MS);
    return () => window.clearInterval(id);
  }, [reduced]);

  useCountUp(amountRef, TOTAL, 2200, 2200, cycle, !reduced);

  return (
    <div
      ref={rootRef}
      translate="no"
      className="relative"
      role="img"
      aria-label="Example payslip: 17 regular days and 2 overtime days add up to 23,400 pesos, then the payslip is marked paid."
    >
      {/* Floating facts that explain the rules */}
      <div
        aria-hidden="true"
        style={delay(0)}
        className={`${s.float} absolute -right-3 -top-6 z-10 flex items-center gap-2 rounded-2xl border border-white/30 bg-white/90 px-3.5 py-2 text-xs font-semibold text-heading shadow-xl shadow-ink/30`}
      >
        <Wallet className="size-4 text-violet" />
        {formatPeso(PER_DAY)} per day
      </div>
      <div
        aria-hidden="true"
        style={delay(1.6)}
        className={`${s.float} absolute -bottom-6 -left-4 z-10 flex items-center gap-2 rounded-2xl border border-white/30 bg-white/90 px-3.5 py-2 text-xs font-semibold text-heading shadow-xl shadow-ink/30`}
      >
        <Clock className="size-4 text-magenta" />
        Weekend work is OT × {OT_MULTIPLIER}
      </div>

      <div
        aria-hidden="true"
        className={`${s.cycle} relative overflow-hidden rounded-3xl border border-white/25 bg-ink/30 p-7 text-white shadow-2xl shadow-ink/40`}
      >
        <div className={`${s.shimmer} pointer-events-none absolute inset-0`} />
        <div className="absolute right-7 top-7 z-10 h-7 w-24">
          <span className={`${s.ring} absolute inset-0 rounded-full border border-emerald-300/70`} />
          <span
            className={`${s.unpaid} absolute inset-0 inline-flex items-center justify-center gap-1.5 rounded-full bg-amber-400/20 text-xs font-semibold text-amber-200`}
          >
            <span className="size-1.5 rounded-full bg-amber-300" />
            Unpaid
          </span>
          <span
            className={`${s.paid} absolute inset-0 inline-flex items-center justify-center gap-1.5 rounded-full bg-emerald-400/25 text-xs font-semibold text-emerald-100`}
          >
            <svg
              viewBox="0 0 24 24"
              className="size-3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path className={s.check} d="M4 12.5l5 5L20 6.5" />
            </svg>
            Paid
          </span>
        </div>

        <div className="relative grid grid-cols-[1fr_1.15fr] items-center gap-x-8">
          <div>
            {/* Header + status */}
            <div className="relative">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-lilac">November payslip</p>
                <p className="mt-1 text-sm font-semibold">Miguel Santos</p>
                <p className="text-xs text-white/60">Frontend Developer</p>
              </div>
            </div>

            {/* Amount */}
            <div className="relative mt-6">
              <p className="text-xs text-white/60">Salary this month</p>
              <p ref={amountRef} className="mt-1 text-5xl font-semibold tabular-nums tracking-tight" />
            </div>

            {/* Week strip: Mon to Fri regular, Sat and Sun overtime */}
            <div className="relative mt-6">
              <div className="flex gap-2">
                {WEEK.map((letter, i) => (
                  <span
                    key={i}
                    style={delay(0.5 + i * 0.12)}
                    className={`${s.pop} grid size-9 place-items-center rounded-full text-xs font-semibold ${
                      i < 5 ? "bg-white text-navy" : "bg-magenta text-white ring-2 ring-white/40"
                    }`}
                  >
                    {letter}
                  </span>
                ))}
              </div>
              <div className="mt-2 flex gap-4 text-[11px] text-white/60">
                <span className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-white" />
                  Regular
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-magenta" />
                  Overtime
                </span>
              </div>
            </div>
          </div>
          {/* Breakdown */}
          <div className="relative space-y-5 border-l border-white/15 pl-8">
            <div style={delay(1.4)} className={s.rise}>
              <div className="text-xs">
                <span className="block text-white/70">
                  Regular · {REGULAR_DAYS} days × {formatPeso(PER_DAY)}
                </span>
                <span className="mt-1 block text-lg font-semibold tabular-nums">{formatPeso(REGULAR_PAY)}</span>
              </div>
              <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/15">
                <div
                  style={{ ...delay(1.7), width: `${(REGULAR_PAY / TOTAL) * 100}%` }}
                  className={`${s.bar} h-full rounded-full bg-white`}
                />
              </div>
            </div>
            <div style={delay(1.7)} className={s.rise}>
              <div className="text-xs">
                <span className="block text-white/70">
                  Overtime · {OT_DAYS} days × {formatPeso(PER_DAY)} × {OT_MULTIPLIER}
                </span>
                <span className="mt-1 block text-lg font-semibold tabular-nums">{formatPeso(OT_PAY)}</span>
              </div>
              <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/15">
                <div
                  style={{ ...delay(2.0), width: `${(OT_PAY / TOTAL) * 100}%` }}
                  className={`${s.bar} h-full rounded-full bg-linear-to-r from-magenta to-lilac`}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
