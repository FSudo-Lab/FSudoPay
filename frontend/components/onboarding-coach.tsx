"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";

type Hole = { top: number; left: number; width: number; height: number; name: string };

function sameHole(a: Hole | null, b: Hole | null) {
  if (!a || !b) return a === b;
  return a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height && a.name === b.name;
}

function readHole(step: "password" | "profile"): Hole | null {
  const names =
    step === "password"
      ? ["change-password-form", "change-password"]
      : ["profile-form", "edit-profile"];
  for (const name of names) {
    const node = document.querySelector(`[data-onboard="${name}"]`);
    if (!(node instanceof HTMLElement)) continue;
    const box = node.getBoundingClientRect();
    const pad = 8;
    const top = Math.max(0, box.top - pad);
    const left = Math.max(0, box.left - pad);
    const right = Math.min(window.innerWidth, box.right + pad);
    const bottom = Math.min(window.innerHeight, box.bottom + pad);
    const width = right - left;
    const height = bottom - top;
    if (width < 4 || height < 4) continue;
    return {
      name,
      top: Math.round(top),
      left: Math.round(left),
      width: Math.round(width),
      height: Math.round(height),
    };
  }
  return null;
}

const CARD_WIDTH = 280;
const CARD_HEIGHT = 132;
const CARD_GAP = 12;

function placeCard(hole: Hole) {
  const margin = 12;
  const left = Math.min(
    window.innerWidth - CARD_WIDTH - margin,
    Math.max(margin, hole.left),
  );
  return { top: hole.top - CARD_HEIGHT - CARD_GAP, left };
}

export function OnboardingCoach({ step }: { step: "password" | "profile" }) {
  const { signOut } = useAuth();
  const router = useRouter();
  const [hole, setHole] = useState<Hole | null>(null);

  useEffect(() => {
    const target = document.querySelector(
      step === "password"
        ? '[data-onboard="change-password"], [data-onboard="change-password-form"]'
        : '[data-onboard="edit-profile"], [data-onboard="profile-form"]',
    );
    if (target instanceof HTMLElement) {
      target.scrollIntoView({ block: "center", behavior: "smooth" });
    }
    function measure() {
      const next = readHole(step);
      setHole((prev) => (sameHole(prev, next) ? prev : next));
    }
    measure();
    const timer = window.setInterval(measure, 400);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [step]);

  const waitingForClick = hole?.name === "change-password" || hole?.name === "edit-profile";
  const title = step === "password" ? "Change your password first" : "Fill in your details";
  const body = waitingForClick
    ? step === "password"
      ? "Tap the highlighted Change password button."
      : "Tap the highlighted Edit profile button."
    : step === "password"
      ? "Type your current password, then a new one, and tap Save."
      : "Add your home address and contact number, then tap Save.";

  const pos = hole ? placeCard(hole) : null;

  return (
    <div className="pointer-events-none fixed inset-0 z-[55]" role="dialog" aria-modal="true" aria-labelledby="onboard-title">
      {hole ? (
        <>
          <div className="pointer-events-auto absolute inset-x-0 top-0 bg-navy/75" style={{ height: hole.top }} />
          <div className="pointer-events-auto absolute inset-x-0 bottom-0 bg-navy/75" style={{ top: hole.top + hole.height }} />
          <div className="pointer-events-auto absolute bg-navy/75" style={{ top: hole.top, height: hole.height, left: 0, width: hole.left }} />
          <div className="pointer-events-auto absolute bg-navy/75" style={{ top: hole.top, height: hole.height, left: hole.left + hole.width, right: 0 }} />
          <div
            className="pointer-events-none absolute rounded-2xl ring-4 ring-violet ring-offset-2 ring-offset-white"
            style={{ top: hole.top, left: hole.left, width: hole.width, height: hole.height }}
          />
        </>
      ) : (
        <div className="pointer-events-auto absolute inset-0 bg-navy/75" />
      )}
      {pos && (
      <div
        className="pointer-events-auto absolute rounded-2xl border border-white/20 bg-white p-4 shadow-xl"
        style={{ top: pos.top, left: pos.left, width: `min(${CARD_WIDTH}px, calc(100vw - 2rem))` }}
      >
        <p id="onboard-title" className="text-sm font-semibold text-heading">
          {title}
        </p>
        <p className="mt-1 text-sm text-muted">{body}</p>
        <button
          type="button"
          className="mt-3 text-sm font-medium text-violet underline underline-offset-2"
          onClick={() => {
            signOut();
            router.replace("/login");
          }}
        >
          Sign out instead
        </button>
      </div>
      )}
    </div>
  );
}
