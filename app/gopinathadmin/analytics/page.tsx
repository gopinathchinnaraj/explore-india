"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChartLine, Copy, Link2, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { RequirePermission } from "@/components/admin/AdminContext";
import { api, compact, ConfirmDialog, Empty, Loading, Spinner, timeAgo, useToast } from "@/components/admin/ui";
import { Field } from "@/components/admin/forms";
import { BarList, DataTable, LineChart } from "@/components/admin/charts";
import { ANALYTICS_EVENT_LABELS, ANALYTICS_EVENTS } from "@/lib/admin/constants";

interface Report {
  days: number;
  totals: { sessions: number; engagedSessions: number };
  byType: Record<string, number>;
  daily: Array<{ label: string; sessions: number; views: number }>;
  campaigns: Array<{ campaign: string; source: string | null; medium: string | null; sessions: number; engaged: number; events: number; trips: number; itineraries: number }>;
  topSpots: Array<{ id: number; name: string; views: number; videos: number; trips: number }>;
  topDestinations: Array<{ id: number; name: string; views: number }>;
  byCategory: Array<{ label: string; value: number }>;
  searches: Array<{ label: string; value: number }>;
  sources: Array<{ label: string; value: number }>;
}
interface Campaign {
  id: number;
  name: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmTerm: string | null;
  utmContent: string | null;
  landingPath: string;
  notes: string | null;
  createdAt: string;
}

function campaignUrl(c: Pick<Campaign, "utmSource" | "utmMedium" | "utmCampaign" | "utmTerm" | "utmContent" | "landingPath">) {
  const base = typeof window === "undefined" ? "" : window.location.origin;
  const u = new URL(c.landingPath || "/", base || "https://example.com");
  u.searchParams.set("utm_source", c.utmSource);
  u.searchParams.set("utm_medium", c.utmMedium);
  u.searchParams.set("utm_campaign", c.utmCampaign);
  if (c.utmTerm) u.searchParams.set("utm_term", c.utmTerm);
  if (c.utmContent) u.searchParams.set("utm_content", c.utmContent);
  return u.toString();
}

export default function AnalyticsPageGuarded() {
  return (
    <RequirePermission permission="analytics.view">
      <AnalyticsPage />
    </RequirePermission>
  );
}

function AnalyticsPage() {
  const toast = useToast();
  const [days, setDays] = useState(30);
  const [report, setReport] = useState<Report | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<Campaign | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let ignore = false;
    api<Report>(`/api/admin/analytics?days=${days}`)
      .then((d) => !ignore && setReport(d))
      .catch((e) => toast(e.message, "bad"));
    return () => {
      ignore = true;
    };
  }, [days, toast]);

  useEffect(() => {
    api<{ campaigns: Campaign[] }>("/api/admin/campaigns")
      .then((d) => setCampaigns(d.campaigns))
      .catch(() => {});
  }, [version]);

  const sessionsSeries = useMemo(() => report?.daily.map((d) => ({ label: d.label, value: d.sessions })) || [], [report]);
  const engagementRate = report && report.totals.sessions ? Math.round((report.totals.engagedSessions / report.totals.sessions) * 100) : 0;
  const statsByCampaign = new Map(report?.campaigns.map((c) => [c.campaign, c]) || []);

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast("Link copied");
    } catch {
      toast("Couldn't copy — select the link and copy it", "bad");
    }
  }

  async function remove(c: Campaign) {
    try {
      await api(`/api/admin/campaigns/${c.id}`, { method: "DELETE" });
      toast("Campaign link removed");
      setDeleting(null);
      setVersion((v) => v + 1);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    }
  }

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <h1 className="adm-h1">UTM & analytics</h1>
          <p className="adm-sub">Anonymous engagement on the public site and which campaigns bring visitors who actually explore.</p>
        </div>
        <div className="adm-toolbar">
          {[7, 30, 90, 365].map((d) => (
            <button key={d} className={`adm-btn adm-btn-sm ${days === d ? "adm-btn-primary" : ""}`} onClick={() => setDays(d)}>
              {d === 365 ? "12 months" : `${d} days`}
            </button>
          ))}
        </div>
      </div>

      <div className="adm-alert" style={{ marginBottom: 16 }}>
        <ShieldCheck size={16} />
        <div>
          Privacy: no cookies, no IP addresses and no personal details are stored. Each browser tab gets a random session id, and visitors with Do Not Track or Global Privacy Control
          enabled are not counted. Old events are deleted automatically (see Settings).
        </div>
      </div>

      {!report ? (
        <Loading />
      ) : (
        <div className="adm-stack">
          <div className="adm-kpis">
            <div className="adm-kpi">
              <div className="adm-kpi-top">Sessions</div>
              <div className="adm-kpi-value">{compact(report.totals.sessions)}</div>
              <div className="adm-kpi-note">last {report.days} days</div>
            </div>
            <div className="adm-kpi">
              <div className="adm-kpi-top">Engaged sessions</div>
              <div className="adm-kpi-value">{compact(report.totals.engagedSessions)}</div>
              <div className="adm-kpi-note">{engagementRate}% did 2+ meaningful things</div>
            </div>
            {(["spot_view", "search", "video_click", "ai_query", "trip_add", "itinerary_create"] as const).map((k) => (
              <div key={k} className="adm-kpi">
                <div className="adm-kpi-top">{ANALYTICS_EVENT_LABELS[k]}</div>
                <div className="adm-kpi-value">{compact(report.byType[k] || 0)}</div>
              </div>
            ))}
          </div>

          <div className="adm-card">
            <div className="adm-card-head">
              <h2 className="adm-h2">Sessions per day</h2>
            </div>
            <div className="adm-card-body">
              {sessionsSeries.length ? (
                <>
                  <LineChart data={sessionsSeries} valueLabel="sessions" ariaLabel={`Sessions per day over the last ${report.days} days`} />
                  <DataTable data={sessionsSeries} labelHeader="Day" valueHeader="Sessions" />
                </>
              ) : (
                <Empty title="No visits recorded yet" icon={<ChartLine size={20} />}>
                  Data appears as visitors use the public site.
                </Empty>
              )}
            </div>
          </div>

          <div className="adm-card">
            <div className="adm-card-head">
              <div>
                <h2 className="adm-h2">Campaigns</h2>
                <div className="adm-row-sub">Engaged = sessions with at least two views, video plays, trip saves, itineraries or AI questions.</div>
              </div>
            </div>
            {report.campaigns.length === 0 ? (
              <Empty title="No campaign traffic in this period" icon={<Link2 size={20} />}>
                Share a link from the campaign builder below — visits that arrive through it are counted here.
              </Empty>
            ) : (
              <div className="adm-table-wrap">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>Campaign</th>
                      <th>Source / medium</th>
                      <th className="num">Sessions</th>
                      <th className="num">Engaged</th>
                      <th className="num">Rate</th>
                      <th className="num adm-hide-sm">Trip saves</th>
                      <th className="num adm-hide-sm">Itineraries</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.campaigns.map((c) => (
                      <tr key={`${c.campaign}|${c.source}|${c.medium}`}>
                        <td className="adm-row-title">{c.campaign}</td>
                        <td className="adm-muted">
                          {c.source || "—"} / {c.medium || "—"}
                        </td>
                        <td className="num">{c.sessions}</td>
                        <td className="num">{c.engaged}</td>
                        <td className="num">{c.sessions ? Math.round((c.engaged / c.sessions) * 100) : 0}%</td>
                        <td className="num adm-hide-sm">{c.trips}</td>
                        <td className="num adm-hide-sm">{c.itineraries}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="adm-grid-2">
            <div className="adm-card">
              <div className="adm-card-head">
                <h2 className="adm-h2">Most viewed spots</h2>
              </div>
              {report.topSpots.length === 0 ? (
                <Empty title="No spot views yet" />
              ) : (
                <div className="adm-table-wrap">
                  <table className="adm-table">
                    <thead>
                      <tr>
                        <th>Spot</th>
                        <th className="num">Views</th>
                        <th className="num">Video plays</th>
                        <th className="num">Trip saves</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.topSpots.map((s) => (
                        <tr key={s.id}>
                          <td>
                            <Link href={`/gopinathadmin/spots/${s.id}`}>{s.name}</Link>
                          </td>
                          <td className="num">{s.views}</td>
                          <td className="num">{s.videos}</td>
                          <td className="num">{s.trips}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <div className="adm-card">
              <div className="adm-card-head">
                <h2 className="adm-h2">Views by destination</h2>
              </div>
              <div className="adm-card-body">
                {report.topDestinations.length ? <BarList data={report.topDestinations.map((d) => ({ label: d.name, value: d.views, href: `/gopinathadmin/destinations/${d.id}` }))} /> : <div className="adm-row-sub">No data yet.</div>}
              </div>
            </div>
            <div className="adm-card">
              <div className="adm-card-head">
                <h2 className="adm-h2">Spot views by category</h2>
              </div>
              <div className="adm-card-body">{report.byCategory.length ? <BarList data={report.byCategory} /> : <div className="adm-row-sub">No data yet.</div>}</div>
            </div>
            <div className="adm-card">
              <div className="adm-card-head">
                <h2 className="adm-h2">Where visitors come from</h2>
              </div>
              <div className="adm-card-body">{report.sources.length ? <BarList data={report.sources} /> : <div className="adm-row-sub">No data yet.</div>}</div>
            </div>
            <div className="adm-card">
              <div className="adm-card-head">
                <h2 className="adm-h2">Top searches</h2>
              </div>
              <div className="adm-card-body">{report.searches.length ? <BarList data={report.searches} /> : <div className="adm-row-sub">No searches yet.</div>}</div>
            </div>
            <div className="adm-card">
              <div className="adm-card-head">
                <h2 className="adm-h2">All tracked events</h2>
              </div>
              <div className="adm-card-body">
                <BarList data={ANALYTICS_EVENTS.map((k) => ({ label: ANALYTICS_EVENT_LABELS[k], value: report.byType[k] || 0 }))} />
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="adm-card" style={{ marginTop: 16 }}>
        <div className="adm-card-head">
          <div>
            <h2 className="adm-h2">Campaign link builder</h2>
            <div className="adm-row-sub">Create tagged links for posts, ads and newsletters.</div>
          </div>
          <button className="adm-btn adm-btn-sm adm-btn-primary" onClick={() => setCreating(true)}>
            <Plus size={13} /> New campaign link
          </button>
        </div>
        {campaigns.length === 0 ? (
          <Empty title="No campaign links yet" icon={<Link2 size={20} />} />
        ) : (
          <div className="adm-list">
            {campaigns.map((c) => {
              const url = campaignUrl(c);
              const st = statsByCampaign.get(c.utmCampaign);
              return (
                <div key={c.id} className="adm-review-row">
                  <div style={{ minWidth: 0 }}>
                    <div className="adm-row-title">{c.name}</div>
                    <div className="adm-row-sub">
                      {c.utmSource} / {c.utmMedium} / {c.utmCampaign} · created {timeAgo(c.createdAt)}
                      {st ? ` · ${st.sessions} sessions, ${st.engaged} engaged` : ""}
                    </div>
                    <div className="adm-code" style={{ marginTop: 6 }}>
                      {url}
                    </div>
                  </div>
                  <div className="adm-stack" style={{ gap: 6 }}>
                    <button className="adm-btn adm-btn-sm" onClick={() => copy(url)}>
                      <Copy size={13} /> Copy
                    </button>
                    <button className="adm-btn adm-btn-sm adm-btn-bad adm-icon-btn" onClick={() => setDeleting(c)} aria-label="Delete">
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {creating && <CampaignEditor onClose={() => setCreating(false)} onSaved={() => (setCreating(false), setVersion((v) => v + 1))} />}
      <ConfirmDialog open={deleting !== null} title="Remove this campaign link?" tone="bad" confirmLabel="Remove" onCancel={() => setDeleting(null)} onConfirm={() => deleting && remove(deleting)}>
        The link keeps working and its visits stay in the reports — it&apos;s only removed from this list.
      </ConfirmDialog>
    </div>
  );
}

function CampaignEditor({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ name: "", utmSource: "", utmMedium: "social", utmCampaign: "", utmTerm: "", utmContent: "", landingPath: "/", notes: "" });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  async function save() {
    setBusy(true);
    try {
      await api("/api/admin/campaigns", { method: "POST", json: f });
      toast("Campaign link created");
      onSaved();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="adm-modal-backdrop" onClick={onClose}>
      <div className="adm-modal adm-modal-wide" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h3 className="adm-modal-title">New campaign link</h3>
        <div className="adm-modal-body adm-stack" style={{ gap: 10 }}>
          <Field label="Name">
            <input className="adm-input" value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Monsoon Coorg reel" autoFocus />
          </Field>
          <div className="adm-grid-3">
            <Field label="Source (utm_source)">
              <input className="adm-input" value={f.utmSource} onChange={(e) => set("utmSource", e.target.value)} placeholder="instagram" />
            </Field>
            <Field label="Medium (utm_medium)">
              <input className="adm-input" value={f.utmMedium} onChange={(e) => set("utmMedium", e.target.value)} placeholder="social" />
            </Field>
            <Field label="Campaign (utm_campaign)">
              <input className="adm-input" value={f.utmCampaign} onChange={(e) => set("utmCampaign", e.target.value)} placeholder="monsoon_2026" />
            </Field>
            <Field label="Term" optional>
              <input className="adm-input" value={f.utmTerm} onChange={(e) => set("utmTerm", e.target.value)} />
            </Field>
            <Field label="Content" optional>
              <input className="adm-input" value={f.utmContent} onChange={(e) => set("utmContent", e.target.value)} placeholder="reel_1" />
            </Field>
            <Field label="Landing page">
              <input className="adm-input" value={f.landingPath} onChange={(e) => set("landingPath", e.target.value)} placeholder="/?dest=coorg" />
            </Field>
          </div>
          <Field label="Notes" optional>
            <input className="adm-input" value={f.notes} onChange={(e) => set("notes", e.target.value)} />
          </Field>
          {f.utmSource && f.utmCampaign && <div className="adm-code">{campaignUrl({ ...f, utmTerm: f.utmTerm || null, utmContent: f.utmContent || null })}</div>}
        </div>
        <div className="adm-modal-actions">
          <button className="adm-btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="adm-btn adm-btn-primary" onClick={save} disabled={busy || !f.name || !f.utmSource || !f.utmMedium || !f.utmCampaign}>
            {busy && <Spinner size={14} />} Create
          </button>
        </div>
      </div>
    </div>
  );
}
