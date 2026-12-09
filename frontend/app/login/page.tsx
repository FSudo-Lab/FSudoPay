"use client";

import { ArrowUpRight, Loader2, Lock, Mail, ShieldCheck, UserRound, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { FullPageLoading } from "@/components/app-shell";
import { Logo } from "@/components/logo";
import { Button, ErrorNote } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { consumeSessionNotice, goHome, sessionNoticeMessage, useAuth } from "@/lib/auth";
import { Field, inputClass, PasswordToggle } from "./fields";
import styles from "./login.module.css";
import { ForgotPasswordModal } from "./forgot-modal";
import { PayslipShowcase } from "./payslip-showcase";

// Demo accounts. These match backend/data/fsudopay.json and are public on purpose.
const DEMOS: Record<
  "admin" | "employee",
  { label: string; hint: string; email: string; password: string; icon: LucideIcon }
> = {
  admin: {
    label: "Admin demo",
    hint: "Manage payroll and employees.",
    email: "admin@fsudopay.demo",
    password: "demo1234",
    icon: ShieldCheck,
  },
  employee: {
    label: "Employee demo",
    hint: "See your monthly salary and attendance.",
    email: "employee@fsudopay.demo",
    password: "demo1234",
    icon: UserRound,
  },
};

type FieldErrors = { email?: string; password?: string };

const EMAIL_PATTERN = /^\S+@\S+\.\S+$/;

function validate(email: string, password: string): FieldErrors {
  const errors: FieldErrors = {};
  if (!email.trim()) errors.email = "Enter your email.";
  else if (!EMAIL_PATTERN.test(email.trim())) errors.email = "Enter a valid email address.";
  if (!password) errors.password = "Enter your password.";
  return errors;
}

export default function LoginPage() {
  const { user, loading, signIn } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState<string>(DEMOS.admin.email);
  const [password, setPassword] = useState<string>(DEMOS.admin.password);
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [shaking, setShaking] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const kind = consumeSessionNotice();
    setSessionNotice(kind ? sessionNoticeMessage(kind) : null);
  }, []);

  useEffect(() => {
    router.prefetch("/dashboard");
    router.prefetch("/admin/dashboard");
  }, [router]);

  useEffect(() => {
    if (!loading && user) goHome(user.role, user, router.replace);
  }, [user, loading, router]);

  const activeDemo = (Object.keys(DEMOS) as (keyof typeof DEMOS)[]).find(
    (key) => DEMOS[key].email === email.trim().toLowerCase() && DEMOS[key].password === password,
  );

  function chooseDemo(key: keyof typeof DEMOS) {
    setEmail(DEMOS[key].email);
    setPassword(DEMOS[key].password);
    setFieldErrors({});
    setError(null);
  }

  function trackCapsLock(e: KeyboardEvent<HTMLInputElement>) {
    setCapsLock(e.getModifierState("CapsLock"));
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const problems = validate(email, password);
    setFieldErrors(problems);
    if (problems.email) return emailRef.current?.focus();
    if (problems.password) return;

    setSubmitting(true);
    try {
      await signIn(email, password);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
      setSubmitting(false);
      setShaking(true);
    }
  }

  if (loading) return <FullPageLoading label="Checking session" />;
  if (user && !submitting) return <FullPageLoading label="Opening dashboard" />;

  return (
    <div className="grid min-h-screen lg:h-dvh lg:grid-cols-2 lg:overflow-hidden">
      <section className={`relative isolate hidden min-h-0 overflow-hidden bg-ink lg:block ${styles.calm}`}>
        <div className="blob blob-one -z-10" />
        <div className="blob blob-two -z-10" />
        <div className="relative z-10 flex h-full flex-col justify-between px-12 py-8 text-white">
          <Logo light />
          <div className={`max-w-2xl ${styles.fit}`}>
            <p className="mb-5 inline-flex rounded-full border border-white/50 bg-white/15 px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] backdrop-blur-lg">
              Payroll by FSudoLab
            </p>
            <h2 className="wordmark text-6xl leading-[0.98]">
              Pay clearly.
              <br />
              Know exactly.
            </h2>
            <p className="mt-5 max-w-lg text-lg leading-8 text-white/85">
              Salary per month for every employee, and one place for admins to track who has been paid.
            </p>
            <div className="mt-10">
              <PayslipShowcase />
            </div>
          </div>
          <p className="text-xs text-white/60">Innovation conquers limits.</p>
        </div>
      </section>

      <section className="flex min-h-0 flex-col">
        {/* Brand band for small screens, where the panel on the left is hidden */}
        <header className="bg-linear-to-br from-ink via-navy to-violet px-6 py-5 lg:hidden">
          <Logo light />
        </header>

        <div className="relative flex flex-1 items-center justify-center overflow-hidden px-6 py-10 sm:py-12 lg:py-4">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-28 -top-28 size-80 rounded-full bg-magenta/10 blur-3xl"
          />
          <div className={`relative w-full max-w-lg ${styles.fit}`}>
            <div className={styles.enter}>
              <div
                onAnimationEnd={(e) => e.animationName.includes("shake") && setShaking(false)}
                className={`relative overflow-hidden rounded-3xl border border-line bg-white p-7 shadow-xl shadow-navy/5 sm:p-12 ${
                  shaking ? styles.shake : ""
                }`}
              >
                <div
                  aria-hidden="true"
                  className="absolute inset-x-0 top-0 h-1 bg-linear-to-r from-violet via-magenta to-lilac"
                />
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-violet">Welcome back</p>
                <h1 className="mt-1 text-3xl font-semibold tracking-tight text-heading">Sign in to FSudoPay</h1>
                <p className="mt-2 text-balance text-sm text-muted">
                  The demo account is already filled in. Just press Sign in.
                </p>
                {sessionNotice && (
                  <p role="status" className="mt-4 rounded-xl border border-violet/20 bg-violet/5 px-4 py-3 text-sm text-heading">
                    {sessionNotice}
                  </p>
                )}

                <form onSubmit={onSubmit} className="mt-8 space-y-5" noValidate>
                  <Field id="email" label="Email" icon={Mail} error={fieldErrors.email}>
                    <input
                      ref={emailRef}
                      id="email"
                      type="email"
                      inputMode="email"
                      autoComplete="username"
                      placeholder="you@company.com"
                      value={email}
                      aria-invalid={!!fieldErrors.email}
                      aria-describedby={fieldErrors.email ? "email-error" : undefined}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (fieldErrors.email) setFieldErrors((f) => ({ ...f, email: undefined }));
                      }}
                      className={inputClass(!!fieldErrors.email)}
                    />
                  </Field>

                  <Field
                    id="password"
                    label="Password"
                    icon={Lock}
                    error={fieldErrors.password}
                    trailing={<PasswordToggle shown={showPassword} onToggle={() => setShowPassword((s) => !s)} />}
                  >
                    <input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      placeholder="Your password"
                      value={password}
                      aria-invalid={!!fieldErrors.password}
                      aria-describedby={fieldErrors.password ? "password-error" : undefined}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (fieldErrors.password) setFieldErrors((f) => ({ ...f, password: undefined }));
                      }}
                      onKeyDown={trackCapsLock}
                      onKeyUp={trackCapsLock}
                      onBlur={() => setCapsLock(false)}
                      className={inputClass(!!fieldErrors.password, true)}
                    />
                  </Field>

                  {capsLock && (
                    <p role="status" className="-mt-2 text-xs font-medium text-amber-700">
                      Caps Lock is on.
                    </p>
                  )}

                  <button
                    type="button"
                    className="text-sm font-medium text-violet underline underline-offset-2 hover:text-navy"
                    onClick={() => setForgotOpen(true)}
                  >
                    Forgot password
                  </button>

                  {error && <ErrorNote message={error} />}

                  <Button type="submit" disabled={submitting} className="w-full py-3.5">
                    {submitting ? (
                      <>
                        <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Signing in…
                      </>
                    ) : (
                      <>
                        Sign in <ArrowUpRight className="size-4" aria-hidden="true" />
                      </>
                    )}
                  </Button>
                </form>

                <div className="mt-8 flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                  <span className="h-px flex-1 bg-line" />
                  Try another demo account
                  <span className="h-px flex-1 bg-line" />
                </div>

                <div role="group" aria-label="Demo accounts" className="mt-4 flex flex-wrap justify-center gap-2">
                  {(Object.keys(DEMOS) as (keyof typeof DEMOS)[]).map((key) => {
                    const demo = DEMOS[key];
                    const Icon = demo.icon;
                    const active = activeDemo === key;
                    return (
                      <Button
                        key={key}
                        type="button"
                        variant="outline"
                        aria-pressed={active}
                        onClick={() => chooseDemo(key)}
                        className={active ? "border-violet bg-violet/5 text-violet" : ""}
                      >
                        <Icon className="size-4" aria-hidden="true" />
                        {demo.label}
                      </Button>
                    );
                  })}
                </div>
                <p className="mt-3 min-h-5 text-center text-xs text-muted">
                  {activeDemo ? DEMOS[activeDemo].hint : ""}
                </p>
              </div>
            </div>

            <p className="mt-6 text-center text-xs text-muted">
              Demo environment. These accounts are for testing only.
            </p>
          </div>
        </div>
      </section>
      {forgotOpen && <ForgotPasswordModal email={email} onClose={() => setForgotOpen(false)} />}
    </div>
  );
}
