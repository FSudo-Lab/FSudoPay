"use client";

import { ArrowUpRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { CodeWindow } from "@/components/code-window";
import { Logo } from "@/components/logo";
import { Button, ErrorNote } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { homeFor, useAuth } from "@/lib/auth";

// Demo accounts. These match backend/data/fsudopay.json and are public on purpose.
const DEMOS = {
  admin: { label: "Admin demo", email: "admin@fsudopay.demo", password: "demo1234" },
  employee: { label: "Employee demo", email: "employee@fsudopay.demo", password: "demo1234" },
} as const;

export default function LoginPage() {
  const { user, loading, signIn } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState<string>(DEMOS.admin.email);
  const [password, setPassword] = useState<string>(DEMOS.admin.password);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!loading && user) router.replace(homeFor(user.role));
  }, [user, loading, router]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const u = await signIn(email, password);
      router.replace(homeFor(u.role));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
      setSubmitting(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      {/* Brand panel */}
      <section className="relative isolate hidden overflow-hidden bg-ink lg:block">
        <div className="blob blob-one -z-10" />
        <div className="blob blob-two -z-10" />
        <div className="relative z-10 flex h-full flex-col justify-between p-12 text-white">
          <Logo light />
          <div className="max-w-md">
            <p className="mb-5 inline-flex rounded-full border border-white/50 bg-white/15 px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] backdrop-blur-lg">
              Payroll by FSudoLab
            </p>
            <h2 className="wordmark text-5xl leading-[0.98]">
              Pay clearly.
              <br />
              Know exactly.
            </h2>
            <p className="mt-5 text-lg leading-8 text-white/85">
              Salary per month for every employee, and one place for admins to track who has been paid.
            </p>
            <div className="mt-10">
              <CodeWindow />
            </div>
          </div>
          <p className="text-xs text-white/60">Innovation conquers limits.</p>
        </div>
      </section>

      {/* Form panel */}
      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <Logo className="lg:hidden" />
          <p className="mt-8 text-xs font-semibold uppercase tracking-[0.16em] text-violet lg:mt-0">Welcome back</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-heading">Sign in to FSudoPay</h1>
          <p className="mt-2 text-sm text-muted">The demo account is already filled in. Just press Sign in.</p>

          <form onSubmit={onSubmit} className="mt-8 space-y-5" noValidate>
            <div>
              <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-heading">
                Email
              </label>
              <input
                id="email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-line bg-white px-4 py-3 text-sm focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
              />
            </div>
            <div>
              <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-heading">
                Password
              </label>
              <input
                id="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-line bg-white px-4 py-3 text-sm focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
              />
            </div>

            {error && <ErrorNote message={error} />}

            <Button type="submit" disabled={submitting} className="w-full py-3.5">
              {submitting ? "Signing in…" : "Sign in"} {!submitting && <ArrowUpRight className="size-4" />}
            </Button>
          </form>

          <div className="mt-8 border-t border-line pt-6">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Try another demo account</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {Object.values(DEMOS).map((d) => (
                <Button
                  key={d.email}
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setEmail(d.email);
                    setPassword(d.password);
                    setError(null);
                  }}
                >
                  {d.label}
                </Button>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
