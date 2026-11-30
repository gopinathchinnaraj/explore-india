"use client";

import { useEffect, useMemo, useState } from "react";
import { CircleCheck, CircleX, Save } from "lucide-react";
import { RequirePermission } from "@/components/admin/AdminContext";
import { api, Loading, Spinner, useToast } from "@/components/admin/ui";
import { Field, Section, Toggle } from "@/components/admin/forms";

interface Settings {
  siteName: string;
  defaultSeoDescription: string;
  enforceApprovalChecks: boolean;
  defaultSpotStatus: "DRAFT" | "PENDING_REVIEW";
  nearbyRadiusKm: number;
  nearbyMaxPerSpot: number;
  maxUploadMb: number;
  analyticsEnabled: boolean;
  publicReportsEnabled: boolean;
  submissionsEnabled: boolean;
  analyticsRetentionDays: number;
}

const INTEGRATIONS: Array<[string, string, string]> = [
  ["database", "PostgreSQL (DATABASE_URL)", "Required"],
  ["maptiler", "MapTiler (NEXT_PUBLIC_MAPTILER_KEY)", "Map tiles and place search in the location picker"],
  ["storage", "Photo storage (S3_* settings)", "Needed for photo uploads; links work without it"],
  ["serpapi", "SerpApi (SERPAPI_API_KEY)", "Optional — discovery and refresh only"],
  ["openai", "OpenAI (OPENAI_API_KEY)", "Optional — AI assist, translations, assistant"],
  ["adminEmails", "Bootstrap admins (ADMIN_EMAILS)", "Verified emails that are always super admins"],
  ["syncKey", "Scheduled sync key (SYNC_SECRET_KEY)", "Optional — lets a cron job call the sync routes"],
];

export default function SettingsPageGuarded() {
  return (
    <RequirePermission permission="settings.manage">
      <SettingsPage />
    </RequirePermission>
  );
}

function SettingsPage() {
  const toast = useToast();
  const [data, setData] = useState<{ settings: Settings; integrations: Record<string, boolean> } | null>(null);
  const [f, setF] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<NonNullable<typeof data>>("/api/admin/settings")
      .then((d) => {
        setData(d);
        setF(d.settings);
      })
      .catch((e) => toast(e.message, "bad"));
  }, [toast]);

  const dirty = useMemo(() => JSON.stringify(f) !== JSON.stringify(data?.settings), [f, data]);
  if (!data || !f) return <Loading />;
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setF((x) => (x ? { ...x, [k]: v } : x));

  async function save() {
    setBusy(true);
    try {
      const d = await api<{ settings: Settings; changed: string[] }>("/api/admin/settings", { method: "PUT", json: f });
      setData((x) => (x ? { ...x, settings: d.settings } : x));
      setF(d.settings);
      toast(d.changed.length ? `Saved ${d.changed.length} setting${d.changed.length > 1 ? "s" : ""}` : "No changes");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="adm-page" style={{ maxWidth: 900 }}>
      <div className="adm-page-head">
        <div>
          <h1 className="adm-h1">Settings</h1>
          <p className="adm-sub">Platform behaviour. Secrets and API keys live in the server environment and are never shown here.</p>
        </div>
      </div>
      <div className="adm-stack">
        <Section title="Publishing">
          <Toggle checked={f.enforceApprovalChecks} onChange={(v) => set("enforceApprovalChecks", v)} label="Block publishing when required content is missing" hint="Coordinates, description and a cover photo. Reviewers can still override, and the override is logged." />
          <Field label="New spots start as">
            <select className="adm-select" value={f.defaultSpotStatus} onChange={(e) => set("defaultSpotStatus", e.target.value as Settings["defaultSpotStatus"])}>
              <option value="DRAFT">Draft</option>
              <option value="PENDING_REVIEW">Pending review</option>
            </select>
          </Field>
        </Section>
        <Section title="SEO defaults">
          <Field label="Site name">
            <input className="adm-input" value={f.siteName} onChange={(e) => set("siteName", e.target.value)} />
          </Field>
          <Field label="Default meta description">
            <textarea className="adm-textarea" rows={2} value={f.defaultSeoDescription} onChange={(e) => set("defaultSeoDescription", e.target.value)} />
          </Field>
        </Section>
        <Section title="Nearby places & media">
          <div className="adm-grid-3">
            <Field label="Nearby radius (km)">
              <input className="adm-input" type="number" min={1} max={200} value={f.nearbyRadiusKm} onChange={(e) => set("nearbyRadiusKm", Number(e.target.value))} />
            </Field>
            <Field label="Max nearby per spot">
              <input className="adm-input" type="number" min={1} max={50} value={f.nearbyMaxPerSpot} onChange={(e) => set("nearbyMaxPerSpot", Number(e.target.value))} />
            </Field>
            <Field label="Max photo upload (MB)">
              <input className="adm-input" type="number" min={1} max={25} value={f.maxUploadMb} onChange={(e) => set("maxUploadMb", Number(e.target.value))} />
            </Field>
          </div>
        </Section>
        <Section title="Visitors & privacy">
          <Toggle checked={f.analyticsEnabled} onChange={(v) => set("analyticsEnabled", v)} label="Anonymous analytics" hint="No cookies or IP addresses; Do Not Track and Global Privacy Control are respected." />
          <Field label="Keep analytics events for (days)">
            <input className="adm-input" type="number" min={30} max={1000} value={f.analyticsRetentionDays} onChange={(e) => set("analyticsRetentionDays", Number(e.target.value))} style={{ maxWidth: 160 }} />
          </Field>
          <Toggle checked={f.publicReportsEnabled} onChange={(v) => set("publicReportsEnabled", v)} label="Let visitors report problems" hint="Wrong location, hours, broken videos… Reports never change content by themselves." />
          <Toggle checked={f.submissionsEnabled} onChange={(v) => set("submissionsEnabled", v)} label="Let signed-in visitors suggest new places" hint="Suggestions arrive in Visitor feedback for an admin to turn into drafts." />
        </Section>
        <Section title="Integrations" description="Set in the server environment. Only whether each one is configured is shown.">
          {INTEGRATIONS.map(([k, label, hint]) => (
            <div key={k} className="adm-check-row">
              {data.integrations[k] ? <CircleCheck size={16} color="var(--ok)" /> : <CircleX size={16} color="var(--faint)" />}
              <span style={{ flex: 1 }}>
                <strong>{label}</strong>
                <span className="adm-row-sub" style={{ display: "block" }}>
                  {hint}
                </span>
              </span>
              <span className={`adm-badge ${data.integrations[k] ? "ok" : ""}`}>{data.integrations[k] ? "Configured" : "Not set"}</span>
            </div>
          ))}
        </Section>
        <div className="adm-sticky-actions">
          <span style={{ flex: 1 }} />
          {dirty && (
            <button className="adm-btn" onClick={() => setF(data.settings)} disabled={busy}>
              Discard
            </button>
          )}
          <button className="adm-btn adm-btn-primary" onClick={save} disabled={busy || !dirty}>
            {busy ? <Spinner size={14} /> : <Save size={15} />} Save settings
          </button>
        </div>
      </div>
    </div>
  );
}
