"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button, Card, ErrorNote, LoadError, LoadingState, PageBanner } from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage, loadErrorMessage } from "@/lib/errors";
import { useRequireRole } from "@/lib/auth";

export default function SettingsPage() {
  const { ready, user } = useRequireRole("admin");
  const [companyName, setCompanyName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!ready) return;
    setLoading(true);
    api
      .settings()
      .then((settings) => {
        setCompanyName(settings.company_name);
        setLoadError(null);
      })
      .catch((e: unknown) => setLoadError(loadErrorMessage(e, "settings")))
      .finally(() => setLoading(false));
  }, [ready, reloadKey]);

  async function save(event: FormEvent) {
    event.preventDefault();
    const name = companyName.trim();
    if (!name) {
      setError("Company name is required.");
      setNotice(null);
      return;
    }
    setSaving(true);
    try {
      const saved = await api.updateSettings({ company_name: name });
      setCompanyName(saved.company_name);
      setError(null);
      setNotice("Settings saved.");
    } catch (e) {
      setNotice(null);
      setError(errorMessage(e, "Could not save settings."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageBanner art="settings" title="Settings" subtitle="Company name, overtime pay, and holidays." />
      {loading ? <LoadingState layout="list" label="Loading settings" /> : loadError ? (
        <Card>
          <LoadError message={loadError} onRetry={() => setReloadKey((n) => n + 1)} />
        </Card>
      ) : <div className="space-y-6">
        {error && <ErrorNote message={error} />}
        {notice && (
          <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            {notice}
          </p>
        )}
        <Card>
          <h2 className="text-lg font-semibold text-heading">Company</h2>
          <form onSubmit={save} className="mt-4 max-w-md">
            <label className="block text-sm font-medium text-heading" htmlFor="company-name">
              Company name
              <input
                id="company-name"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-normal focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/20"
              />
            </label>
            <Button className="mt-4" type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save settings"}
            </Button>
          </form>
        </Card>
        <Card>
          <h2 className="text-lg font-semibold text-heading">HR account</h2>
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex items-center justify-between gap-4 rounded-xl border border-line bg-paper/70 px-3 py-2.5">
              <dt className="text-muted">Name</dt>
              <dd className="font-medium text-heading">{user?.name}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 rounded-xl border border-line bg-paper/70 px-3 py-2.5">
              <dt className="text-muted">Email</dt>
              <dd className="font-medium text-heading">{user?.email}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 rounded-xl border border-line bg-paper/70 px-3 py-2.5">
              <dt className="text-muted">Role</dt>
              <dd className="font-medium text-heading">HR</dd>
            </div>
          </dl>
        </Card>
      </div>}
    </>
  );
}
