"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AppShell, FullPageLoading } from "@/components/app-shell";
import { Button, Card, ErrorNote, PageTitle } from "@/components/ui";
import { api, ApiError, type Employee } from "@/lib/api";
import { useRequireRole } from "@/lib/auth";
import { formatPeso } from "@/lib/format";

export default function ManageEmployees() {
  const { ready } = useRequireRole("admin");
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [name, setName] = useState("");
  const [position, setPosition] = useState("");
  const [customJob, setCustomJob] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fee, setFee] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingRemove, setPendingRemove] = useState<Employee | null>(null);

  const jobs = useMemo(
    () => [...new Set(employees.map((employee) => employee.position))].sort((a, b) => a.localeCompare(b)),
    [employees],
  );

  useEffect(() => {
    if (!ready) return;
    api
      .employees()
      .then((rows) => setEmployees(rows))
      .catch((e: ApiError) => setError(e.message));
  }, [ready]);

  async function addEmployee(event: FormEvent) {
    event.preventDefault();
    setNotice(null);
    const perDayFee = Number(fee);
    const jobTitle = position === "other" ? customJob.trim() : position;
    if (!name.trim() || !jobTitle) {
      setError(position === "other" ? "Type the job title." : "Full name and job are required.");
      return;
    }
    if (!email.trim() || !email.includes("@") || password.length < 4) {
      setError("Enter an email and a password of at least 4 characters.");
      return;
    }
    if (!Number.isFinite(perDayFee) || perDayFee <= 0) {
      setError("Per day fee must be a number greater than 0.");
      return;
    }
    try {
      const created = await api.addEmployee({
        name: name.trim(),
        position: jobTitle,
        per_day_fee: perDayFee,
        email: email.trim(),
        password,
      });
      setEmployees((current) => [...current, created]);
      setName("");
      setPosition("");
      setCustomJob("");
      setEmail("");
      setPassword("");
      setFee("");
      setError(null);
      setNotice(`${created.name} was added. They can sign in with the email and password you entered.`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not add employee.");
    }
  }

  async function confirmRemove() {
    if (!pendingRemove) return;
    const employee = pendingRemove;
    setBusyId(employee.id);
    setNotice(null);
    try {
      await api.removeEmployee(employee.id);
      setEmployees((current) => current.filter((row) => row.id !== employee.id));
      setError(null);
      setNotice(`${employee.name} was removed.`);
      setPendingRemove(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not remove employee.");
    } finally {
      setBusyId(null);
    }
  }

  if (!ready) return <FullPageLoading />;

  const listed = [...employees].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <AppShell>
      <PageTitle title="Employees" />

      <div className="space-y-6">
        {error && <ErrorNote message={error} />}
        {notice && (
          <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            {notice}
          </p>
        )}

        <Card>
          <h2 className="text-lg font-semibold text-heading">Add employee</h2>
          <p className="mt-1 text-sm text-muted">
            The email and password are this employee&apos;s login. They are saved in the local JSON file.
          </p>
          <form onSubmit={addEmployee} className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-medium text-heading">
              Full name
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-normal focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
              />
            </label>
            <label className="block text-sm font-medium text-heading">
              Job
              <span className="relative mt-1.5 block">
                <select
                  value={position}
                  onChange={(e) => setPosition(e.target.value)}
                  className="w-full cursor-pointer appearance-none rounded-xl border border-line bg-white py-2.5 pr-10 pl-4 text-sm font-normal text-heading focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
                >
                  <option value="">Select a job</option>
                  {jobs.map((job) => (
                    <option key={job} value={job}>
                      {job}
                    </option>
                  ))}
                  <option value="other">Others/Specify</option>
                </select>
                <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-violet" aria-hidden />
              </span>
              {position === "other" && (
                <input
                  value={customJob}
                  onChange={(e) => setCustomJob(e.target.value)}
                  placeholder="Type the job title"
                  className="mt-2 w-full rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-normal focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
                />
              )}
            </label>
            <label className="block text-sm font-medium text-heading">
              Email
              <input
                type="email"
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-normal focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
              />
            </label>
            <label className="block text-sm font-medium text-heading">
              Password
              <input
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-normal focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
              />
            </label>
            <label className="block text-sm font-medium text-heading">
              Per day fee (PHP)
              <input
                inputMode="decimal"
                value={fee}
                onChange={(e) => setFee(e.target.value)}
                className="mt-1.5 w-40 rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-normal focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
              />
            </label>
            <div className="flex items-end">
              <Button type="submit">Add employee</Button>
            </div>
          </form>
        </Card>

        <div className="grid gap-4 md:grid-cols-2">
          {listed.map((employee) => (
            <Card key={employee.id}>
              <p className="font-semibold text-heading">{employee.name}</p>
              <p className="text-sm text-muted">{employee.position}</p>
              <p className="mt-3 text-sm text-heading">{formatPeso(employee.per_day_fee)} per day</p>
              <Button
                variant="danger"
                className="mt-5"
                disabled={busyId === employee.id}
                onClick={() => setPendingRemove(employee)}
              >
                {busyId === employee.id ? "Removing…" : "Remove"}
              </Button>
            </Card>
          ))}
        </div>
      </div>

      {pendingRemove && (
        <div className="fixed inset-0 z-40 grid place-items-center bg-navy/40 px-6" onClick={() => busyId === null && setPendingRemove(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="remove-title"
            className="w-full max-w-md rounded-2xl border border-line bg-white p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <p id="remove-title" className="text-lg font-semibold text-heading">
              Remove {pendingRemove.name}?
            </p>
            <p className="mt-2 text-sm text-muted">
              {pendingRemove.name} will be taken off the employee list, and their login will stop working.
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <Button variant="outline" disabled={busyId !== null} onClick={() => setPendingRemove(null)}>
                Cancel
              </Button>
              <Button variant="danger" disabled={busyId !== null} onClick={confirmRemove}>
                {busyId ? "Removing…" : "Remove"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
