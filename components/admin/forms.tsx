"use client";

// Form building blocks and shared lookups for admin editors.

import { useEffect, useState, type ReactNode } from "react";
import { Check, CircleAlert, CircleCheck, Info } from "lucide-react";
import { api } from "./ui";

export function Field({
  label,
  hint,
  error,
  children,
  optional,
  span,
}: {
  label: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
  optional?: boolean;
  span?: boolean;
}) {
  return (
    <div className="adm-field" style={span ? { gridColumn: "1 / -1" } : undefined}>
      <label className="adm-label">
        {label}
        {optional && <span className="adm-label-opt"> · optional</span>}
      </label>
      {children}
      {error ? <div className="adm-field-error">{error}</div> : hint ? <div className="adm-field-hint">{hint}</div> : null}
    </div>
  );
}

export function Section({ title, description, children, actions }: { title: string; description?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="adm-card">
      <div className="adm-card-head">
        <div>
          <h2 className="adm-h2">{title}</h2>
          {description && <div className="adm-row-sub">{description}</div>}
        </div>
        {actions}
      </div>
      <div className="adm-card-body adm-stack" style={{ gap: 14 }}>
        {children}
      </div>
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="adm-toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="adm-toggle-track" aria-hidden="true">
        <span className="adm-toggle-thumb" />
      </span>
      <span>
        <span style={{ fontWeight: 600 }}>{label}</span>
        {hint && <span className="adm-row-sub" style={{ display: "block" }}>{hint}</span>}
      </span>
    </label>
  );
}

export function CharCount({ value, max }: { value: string; max: number }) {
  const n = value.length;
  return <span className={`adm-charcount ${n > max ? "over" : ""}`}>{n}/{max}</span>;
}

// ─── Shared lookups (cached for the page session) ─────────────────────────────

export interface CategoryOption {
  id: number;
  name: string;
  slug: string;
  icon: string | null;
  isActive: boolean;
}
export interface DestinationOption {
  id: number;
  name: string;
  status: string;
  latitude: number;
  longitude: number;
  state?: { id: number; name: string } | null;
}
export interface GeoData {
  countries: Array<{ id: number; name: string; code: string }>;
  states: Array<{ id: number; name: string; countryId: number }>;
  districts: Array<{ id: number; name: string; stateId: number }>;
}

const cache = new Map<string, Promise<unknown>>();
function cached<T>(url: string, pick: (d: unknown) => T): Promise<T> {
  if (!cache.has(url)) cache.set(url, api(url).then(pick).catch((e) => (cache.delete(url), Promise.reject(e))));
  return cache.get(url) as Promise<T>;
}
export function invalidateLookups() {
  cache.clear();
}

export function useCategories() {
  const [data, setData] = useState<CategoryOption[]>([]);
  useEffect(() => {
    cached("/api/admin/categories", (d) => (d as { categories: CategoryOption[] }).categories).then(setData).catch(() => {});
  }, []);
  return data;
}

export function useDestinations() {
  const [data, setData] = useState<DestinationOption[]>([]);
  useEffect(() => {
    cached("/api/admin/destinations", (d) => (d as { destinations: DestinationOption[] }).destinations).then(setData).catch(() => {});
  }, []);
  return data;
}

export function useGeo() {
  const [data, setData] = useState<GeoData | null>(null);
  useEffect(() => {
    cached("/api/admin/geo", (d) => d as GeoData).then(setData).catch(() => {});
  }, []);
  return data;
}

export function CategoryPicker({ value, onChange, categories }: { value: number[]; onChange: (ids: number[]) => void; categories: CategoryOption[] }) {
  return (
    <div className="adm-chips">
      {categories
        .filter((c) => c.isActive || value.includes(c.id))
        .map((c) => {
          const on = value.includes(c.id);
          return (
            <button
              key={c.id}
              type="button"
              className={`adm-chip ${on ? "is-active" : ""}`}
              onClick={() => onChange(on ? value.filter((x) => x !== c.id) : [...value, c.id].sort((a, b) => a - b))}
            >
              {on && <Check size={12} />} {c.name}
              {!c.isActive && <span style={{ opacity: 0.6 }}> (hidden)</span>}
            </button>
          );
        })}
    </div>
  );
}

// ─── Completeness & approval checks ───────────────────────────────────────────

export interface CompletenessView {
  score: number;
  checks: Array<{ key: string; label: string; ok: boolean; weight: number; optional?: boolean; hint?: string }>;
}

export function scoreTone(score: number | null | undefined) {
  if (score === null || score === undefined) return "";
  return score >= 80 ? "ok" : score >= 50 ? "warn" : "bad";
}

export function ScorePill({ score }: { score: number | null | undefined }) {
  if (score === null || score === undefined) return <span className="adm-badge">—</span>;
  return <span className={`adm-badge ${scoreTone(score)}`} title="Content completeness">{score}%</span>;
}

export function CompletenessCard({ data }: { data: CompletenessView }) {
  return (
    <div className="adm-card">
      <div className="adm-card-head">
        <h2 className="adm-h2">Completeness</h2>
        <ScorePill score={data.score} />
      </div>
      <div className="adm-card-body adm-stack" style={{ gap: 8 }}>
        <div className="adm-meter" aria-hidden="true">
          <div className={`adm-meter-fill ${scoreTone(data.score)}`} style={{ width: `${data.score}%` }} />
        </div>
        {data.checks.map((c) => (
          <div key={c.key} className="adm-check-row">
            {c.ok ? <CircleCheck size={15} color="var(--ok)" /> : c.optional ? <Info size={15} color="var(--faint)" /> : <CircleAlert size={15} color="var(--warn)" />}
            <span style={{ flex: 1 }}>{c.label}</span>
            {!c.ok && c.hint && <span className="adm-row-sub" style={{ textAlign: "right" }}>{c.hint}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

export function IssuesList({ issues }: { issues: Array<{ field: string; message: string; blocking: boolean }> }) {
  if (!issues.length) return null;
  return (
    <ul className="adm-issues">
      {issues.map((i) => (
        <li key={i.field + i.message} className={i.blocking ? "bad" : "warn"}>
          <CircleAlert size={14} /> {i.message}
          {i.blocking ? <span className="adm-badge bad" style={{ marginLeft: 6 }}>Required</span> : null}
        </li>
      ))}
    </ul>
  );
}

/** Pull field-level errors out of an API error response. */
export async function submitJson<T>(url: string, method: string, body: unknown): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string; fields?: Record<string, string>; data?: Record<string, unknown> }> {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (res.ok) return { ok: true, data: data as T };
  return { ok: false, status: res.status, error: data.error || `Request failed (${res.status})`, fields: data.fields, data };
}
