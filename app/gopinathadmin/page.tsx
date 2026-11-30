"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  MapPin,
  Telescope,
  Images,
  MessageSquare,
  Video,
  TriangleAlert,
  Map as MapIcon,
  ArrowUpRight,
  SquarePlus,
  FileText,
  Crosshair,
  GitPullRequestArrow,
  Flag,
} from "lucide-react";
import { BarList, DataTable, LineChart, type Point } from "@/components/admin/charts";
import { useAdmin } from "@/components/admin/AdminContext";
import SmartImage from "@/components/common/SmartImage";
import { api, compact, engineLabel, formatDateTime, JobBadge, Loading, StatusBadge, timeAgo } from "@/components/admin/ui";

interface Job {
  id: number;
  engine: string;
  scopeType: string;
  scopeId: number | null;
  scopeName: string | null;
  status: string;
  itemsCreated: number;
  itemsProcessed: number;
  itemsUpdated: number;
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
  createdAt: string;
}

interface Stats {
  destinations: number;
  spots: {
    total: number;
    approved: number;
    pending: number;
    discovered: number;
    rejected: number;
    archived: number;
    draft: number;
    publicWithoutPhotos: number;
    withoutDescription: number;
    invalidCoordinates: number;
    lowCompleteness: number;
  };
  destinationsByStatus: Record<string, number>;
  growth: Point[];
  byCategory: Point[];
  byState: Point[];
  recentActivity: Array<{ id: number; actorEmail: string | null; action: string; entityType: string | null; entityId: number | null; entityName: string | null; createdAt: string }>;
  pendingProposals: number;
  openReports: number;
  reviews: number;
  videos: number;
  photos: number;
  jobs24h: number;
  failedJobs24h: number;
  lastSuccessfulSync: Record<string, string | null>;
  recentSpots: Array<{ id: number; name: string; status: string; coverImageUrl: string | null; createdAt: string; destination: { name: string } }>;
  recentJobs: Job[];
}

export default function AdminDashboard() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { can } = useAdmin();

  useEffect(() => {
    api<Stats>("/api/admin/stats").then(setStats).catch((e) => setError(e.message));
  }, []);

  if (error) {
    return (
      <div className="adm-page">
        <div className="adm-alert bad">
          <TriangleAlert size={16} /> {error}
        </div>
      </div>
    );
  }
  if (!stats) return <Loading label="Loading dashboard…" />;

  const queue = stats.spots.pending + stats.spots.discovered;
  const statusRows = [
    { key: "APPROVED", value: stats.spots.approved, color: "var(--ok)" },
    { key: "DRAFT", value: stats.spots.draft, color: "var(--info)" },
    { key: "PENDING_REVIEW", value: stats.spots.pending, color: "var(--warn)" },
    { key: "DISCOVERED", value: stats.spots.discovered, color: "var(--violet)" },
    { key: "REJECTED", value: stats.spots.rejected, color: "var(--bad)" },
    { key: "ARCHIVED", value: stats.spots.archived, color: "var(--faint)" },
  ];

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <h1 className="adm-h1">Dashboard</h1>
          <p className="adm-sub">Everything below is read live from PostgreSQL — the same data the public map uses.</p>
        </div>
        <div className="adm-toolbar">
          {can("sync.run") && (
            <Link href="/gopinathadmin/discovery" className="adm-btn">
              <Telescope size={15} /> Discover places
            </Link>
          )}
          {can("content.edit") && (
            <Link href="/gopinathadmin/new-spot" className="adm-btn adm-btn-primary">
              <SquarePlus size={15} /> Add new spot
            </Link>
          )}
        </div>
      </div>

      <div className="adm-kpis">
        <Kpi icon={<MapPin size={15} />} label="Live on site" value={stats.spots.approved} note={`of ${stats.spots.total} spots`} href="/gopinathadmin/spots?status=APPROVED" />
        <Kpi icon={<Telescope size={15} />} label="Awaiting review" value={queue} note={`${stats.spots.pending} pending · ${stats.spots.discovered} discovered`} href="/gopinathadmin/approval" tone={queue > 0 ? "warn" : undefined} />
        <Kpi icon={<FileText size={15} />} label="Drafts" value={stats.spots.draft} note={`${stats.spots.rejected} rejected`} href="/gopinathadmin/spots?status=DRAFT" />
        <Kpi icon={<MapIcon size={15} />} label="Destinations" value={stats.destinations} note={`${stats.destinationsByStatus.DRAFT || 0} drafts · ${stats.destinationsByStatus.PENDING_REVIEW || 0} pending`} href="/gopinathadmin/destinations" />
        <Kpi icon={<MapPin size={15} />} label="Total spots" value={stats.spots.total} note={`${stats.spots.archived} archived`} href="/gopinathadmin/spots" />
        <Kpi icon={<Images size={15} />} label="Photos" value={stats.photos} note={`${stats.spots.publicWithoutPhotos} live spots have none`} href="/gopinathadmin/sync" tone={stats.spots.publicWithoutPhotos > 0 ? "warn" : undefined} />
        <Kpi icon={<MessageSquare size={15} />} label="Reviews" value={stats.reviews} />
        <Kpi icon={<Video size={15} />} label="Videos" value={stats.videos} />
      </div>

      {(stats.failedJobs24h > 0 || stats.spots.publicWithoutPhotos > 0 || stats.spots.withoutDescription > 0 || stats.spots.invalidCoordinates > 0 || stats.pendingProposals > 0 || stats.openReports > 0) && (
        <div className="adm-stack" style={{ marginBottom: 16 }}>
          {stats.pendingProposals > 0 && (
            <div className="adm-alert">
              <GitPullRequestArrow size={16} />
              <div style={{ flex: 1 }}>
                <strong>{stats.pendingProposals} suggested change{stats.pendingProposals > 1 ? "s" : ""}</strong> from SerpApi, AI or visitors are waiting — approved content wasn&apos;t overwritten.
              </div>
              <Link href="/gopinathadmin/approval" className="adm-btn adm-btn-sm">
                Review
              </Link>
            </div>
          )}
          {stats.openReports > 0 && (
            <div className="adm-alert warn">
              <Flag size={16} />
              <div style={{ flex: 1 }}>
                <strong>{stats.openReports} visitor report{stats.openReports > 1 ? "s" : ""}</strong> about wrong or outdated content.
              </div>
              <Link href="/gopinathadmin/feedback" className="adm-btn adm-btn-sm">
                Open
              </Link>
            </div>
          )}
          {(stats.spots.withoutDescription > 0 || stats.spots.invalidCoordinates > 0) && (
            <div className="adm-alert warn">
              <Crosshair size={16} />
              <div style={{ flex: 1 }}>
                <strong>{stats.spots.withoutDescription}</strong> spots have no description and <strong>{stats.spots.invalidCoordinates}</strong> have missing or invalid coordinates.{" "}
                {stats.spots.lowCompleteness} are under 50% complete.
              </div>
              <Link href="/gopinathadmin/spots?missing=description" className="adm-btn adm-btn-sm">
                No description
              </Link>
              <Link href="/gopinathadmin/spots?missing=coordinates" className="adm-btn adm-btn-sm">
                Bad coordinates
              </Link>
            </div>
          )}
          {stats.spots.publicWithoutPhotos > 0 && (
            <div className="adm-alert warn">
              <TriangleAlert size={16} />
              <div style={{ flex: 1 }}>
                <strong>{stats.spots.publicWithoutPhotos} live spots have no photo gallery.</strong> Their detail pages only show the
                cover image. Run a “missing data” sync to fetch photos, reviews and videos.
              </div>
              <Link href="/gopinathadmin/sync" className="adm-btn adm-btn-sm">
                Open sync
              </Link>
            </div>
          )}
          {stats.failedJobs24h > 0 && (
            <div className="adm-alert bad">
              <TriangleAlert size={16} />
              <div style={{ flex: 1 }}>
                <strong>{stats.failedJobs24h}</strong> of {stats.jobs24h} sync jobs failed in the last 24 hours.
              </div>
              <Link href="/gopinathadmin/sync?status=FAILED" className="adm-btn adm-btn-sm">
                View failures
              </Link>
            </div>
          )}
        </div>
      )}

      <div className="adm-grid-2" style={{ marginBottom: 16 }}>
        <div className="adm-card">
          <div className="adm-card-head">
            <div>
              <h2 className="adm-h2">New spots per week</h2>
              <div className="adm-row-sub">Content growth, last 12 weeks · {stats.growth.reduce((a, b) => a + b.value, 0)} added</div>
            </div>
          </div>
          <div className="adm-card-body">
            <LineChart data={stats.growth} valueLabel="spots" ariaLabel="New spots created per week over the last 12 weeks" />
            <DataTable data={stats.growth} labelHeader="Week of" valueHeader="New spots" />
          </div>
        </div>
        <div className="adm-card">
          <div className="adm-card-head">
            <h2 className="adm-h2">Spots by category</h2>
          </div>
          <div className="adm-card-body">
            <BarList data={stats.byCategory} />
          </div>
        </div>
      </div>

      <div className="adm-grid-main">
        <div className="adm-card">
          <div className="adm-card-head">
            <h2 className="adm-h2">Recent sync activity</h2>
            <Link href="/gopinathadmin/sync" className="adm-btn adm-btn-ghost adm-btn-sm">
              All jobs <ArrowUpRight size={14} />
            </Link>
          </div>
          <div className="adm-table-wrap">
            <table className="adm-table">
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Target</th>
                  <th>Status</th>
                  <th className="num">Items</th>
                  <th className="adm-hide-sm">When</th>
                </tr>
              </thead>
              <tbody>
                {stats.recentJobs.map((j) => (
                  <tr key={j.id}>
                    <td>
                      <div className="adm-row-title">{engineLabel(j.engine)}</div>
                      <div className="adm-row-sub">#{j.id} · {j.scopeType}</div>
                    </td>
                    <td style={{ maxWidth: 240 }}>
                      {j.scopeType === "spot" && j.scopeId ? (
                        <Link href={`/gopinathadmin/spots/${j.scopeId}`} className="adm-row-title" style={{ fontWeight: 500 }}>
                          {j.scopeName}
                        </Link>
                      ) : (
                        <span>{j.scopeName || "—"}</span>
                      )}
                      {j.error && (
                        <div className="adm-row-sub" style={{ color: "var(--bad)" }} title={j.error}>
                          {j.error.slice(0, 70)}
                        </div>
                      )}
                    </td>
                    <td>
                      <JobBadge status={j.status} />
                    </td>
                    <td className="num">{j.itemsProcessed}</td>
                    <td className="adm-hide-sm adm-muted">{formatDateTime(j.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="adm-stack">
          <div className="adm-card">
            <div className="adm-card-head">
              <h2 className="adm-h2">Spots by status</h2>
            </div>
            <div className="adm-card-body adm-stack" style={{ gap: 10 }}>
              <div style={{ display: "flex", height: 10, borderRadius: 999, overflow: "hidden", background: "var(--neutral-soft)" }}>
                {statusRows.map((r) =>
                  r.value > 0 ? (
                    <div key={r.key} style={{ width: `${(r.value / Math.max(1, stats.spots.total)) * 100}%`, background: r.color }} />
                  ) : null
                )}
              </div>
              {statusRows.map((r) => (
                <Link key={r.key} href={`/gopinathadmin/spots?status=${r.key}`} style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <StatusBadge status={r.key} />
                  <strong style={{ fontVariantNumeric: "tabular-nums" }}>{r.value}</strong>
                </Link>
              ))}
            </div>
          </div>

          <div className="adm-card">
            <div className="adm-card-head">
              <h2 className="adm-h2">Spots by state</h2>
            </div>
            <div className="adm-card-body">
              <BarList data={stats.byState} />
            </div>
          </div>

          <div className="adm-card">
            <div className="adm-card-head">
              <h2 className="adm-h2">Recent content updates</h2>
              {can("logs.view") && (
                <Link href="/gopinathadmin/activity" className="adm-btn adm-btn-ghost adm-btn-sm">
                  All <ArrowUpRight size={14} />
                </Link>
              )}
            </div>
            <div className="adm-list">
              {stats.recentActivity.length === 0 && <div className="adm-card-body adm-row-sub">No admin activity yet.</div>}
              {stats.recentActivity.map((a) => (
                <div key={a.id} className="adm-list-item" style={{ cursor: "default" }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="adm-row-title" style={{ fontWeight: 500 }}>
                      {a.action.replace(/[._]/g, " ")}
                      {a.entityName ? ` · ${a.entityName}` : ""}
                    </div>
                    <div className="adm-row-sub">
                      {a.actorEmail} · {timeAgo(a.createdAt)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="adm-card">
            <div className="adm-card-head">
              <h2 className="adm-h2">Newest spots</h2>
            </div>
            <div className="adm-list">
              {stats.recentSpots.map((s) => (
                <Link key={s.id} href={`/gopinathadmin/spots/${s.id}`} className="adm-list-item">
                  <div className="adm-thumb">
                    <SmartImage sources={[s.coverImageUrl]} alt={s.name} width={160} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="adm-row-title" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {s.name}
                    </div>
                    <div className="adm-row-sub">
                      {s.destination.name} · {timeAgo(s.createdAt)}
                    </div>
                  </div>
                  <StatusBadge status={s.status} />
                </Link>
              ))}
            </div>
          </div>

          <div className="adm-card">
            <div className="adm-card-head">
              <h2 className="adm-h2">Last successful refresh</h2>
            </div>
            <div className="adm-card-body">
              <dl className="adm-kv">
                {["google_maps", "google_maps_photos", "google_maps_reviews", "youtube"].map((e) => (
                  <div key={e} style={{ display: "contents" }}>
                    <dt>{engineLabel(e)}</dt>
                    <dd>{timeAgo(stats.lastSuccessfulSync[e])}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Kpi({
  icon,
  label,
  value,
  note,
  href,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  note?: string;
  href?: string;
  tone?: "warn";
}) {
  const body = (
    <>
      <div className="adm-kpi-top">
        {label}
        <span className="adm-kpi-icon" style={tone === "warn" ? { background: "var(--warn-soft)", color: "var(--warn)" } : undefined}>
          {icon}
        </span>
      </div>
      <div className="adm-kpi-value">{compact(value)}</div>
      {note && <div className="adm-kpi-note">{note}</div>}
    </>
  );
  return href ? (
    <Link href={href} className="adm-kpi">
      {body}
    </Link>
  ) : (
    <div className="adm-kpi">{body}</div>
  );
}
