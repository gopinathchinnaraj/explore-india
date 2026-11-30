"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import {
  ChevronRight,
  MapPin,
  Star,
  ExternalLink,
  Check,
  X,
  Archive,
  RefreshCw,
  Images,
  MessageSquare,
  Video,
  Navigation,
  History,
  LayoutDashboard,
  TriangleAlert,
  Globe,
  PenLine,
  BookOpen,
  Languages,
  Send,
  FileEdit,
  Flag,
  Sparkles,
} from "lucide-react";
import SmartImage from "@/components/common/SmartImage";
import { api, compact, ConfirmDialog, Empty, engineLabel, formatDateTime, JobBadge, Loading, Spinner, StatusBadge, syncTone, timeAgo, useToast } from "@/components/admin/ui";
import { CompletenessCard, IssuesList, ScorePill, useCategories, type CompletenessView } from "@/components/admin/forms";
import SpotForm, { formToBody, spotToForm, type SpotFormValues } from "@/components/admin/SpotForm";
import PhotoManager, { type ManagedPhoto } from "@/components/admin/PhotoManager";
import RevisionList, { type Revision } from "@/components/admin/RevisionList";
import ReviewsManager, { type AdminReview } from "@/components/admin/spot/ReviewsManager";
import VideosManager, { type AdminVideo } from "@/components/admin/spot/VideosManager";
import NearbyManager, { type AdminNearby } from "@/components/admin/spot/NearbyManager";
import FactsManager, { type AdminFact } from "@/components/admin/spot/FactsManager";
import ProposalsCard, { type Proposal } from "@/components/admin/spot/ProposalsCard";
import AiAssist from "@/components/admin/spot/AiAssist";
import TranslationsManager from "@/components/admin/spot/TranslationsManager";
import { useAdmin } from "@/components/admin/AdminContext";
import { SOURCE_LABELS } from "@/lib/admin/constants";

interface SpotDetail extends Record<string, unknown> {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  shortDescription: string | null;
  destinationId: number;
  destination: { id: number; name: string; slug: string; state: { name: string } | null; country: { name: string } | null; district: { name: string } | null };
  categories: Array<{ id: number; name: string; slug: string; icon: string | null }>;
  rating: number | null;
  reviewCount: number | null;
  latitude: number;
  longitude: number;
  address: string | null;
  coverImageUrl: string | null;
  discoveryScore: number | null;
  discoverySource: string;
  status: string;
  isActive: boolean;
  isFeatured: boolean;
  fieldSources: Record<string, { source: string; at: string; by: string | null }> | null;
  lastSyncedAt: string | null;
  lastDetailsSyncAt: string | null;
  lastReviewsSyncAt: string | null;
  lastVideosSyncAt: string | null;
  lastPhotosSyncAt: string | null;
  lastNearbySyncAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdById: string | null;
  updatedById: string | null;
  images: Array<{ id: number; imageUrl: string; thumbnailUrl: string | null; caption: string | null; altText: string | null; title: string | null; description: string | null; attribution: string | null; sourceType: string; sourceUrl: string | null; isPrimary: boolean; isVerified: boolean }>;
  reviews: AdminReview[];
  videos: AdminVideo[];
  nearbyFrom: AdminNearby[];
  facts: AdminFact[];
  externalPlaces: Array<{ provider: string; externalPlaceId: string | null; externalDataId: string | null; lastSyncedAt: string | null }>;
  _count: { images: number; reviews: number; videos: number; nearbyFrom: number };
}

interface Job {
  id: number;
  engine: string;
  status: string;
  itemsProcessed: number;
  itemsCreated: number;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
  triggeredBy: string | null;
}

interface Payload {
  spot: SpotDetail;
  jobs: Job[];
  completeness: CompletenessView;
  issues: Array<{ field: string; message: string; blocking: boolean }>;
  proposals: Proposal[];
  revisionCount: number;
  openReports: number;
  uploadsEnabled: boolean;
}

type Resource = "details" | "photos" | "reviews" | "videos" | "nearby";
type Tab = "overview" | "details" | "photos" | "reviews" | "videos" | "nearby" | "facts" | "translations" | "revisions" | "sync";

const RESOURCES: Array<{ key: Resource; label: string; field: keyof SpotDetail; paid: boolean; hint: string }> = [
  { key: "details", label: "Details", field: "lastDetailsSyncAt", paid: true, hint: "Rating, review count, address" },
  { key: "photos", label: "Photos", field: "lastPhotosSyncAt", paid: true, hint: "Google Maps photos · repairs main photo" },
  { key: "reviews", label: "Reviews", field: "lastReviewsSyncAt", paid: true, hint: "Latest Google reviews" },
  { key: "videos", label: "Videos", field: "lastVideosSyncAt", paid: true, hint: "YouTube guides & vlogs (~3 searches)" },
  { key: "nearby", label: "Nearby", field: "lastNearbySyncAt", paid: false, hint: "Recalculated from coordinates — free" },
];

export default function AdminSpotDetail() {
  const params = useParams();
  const search = useSearchParams();
  const router = useRouter();
  const spotId = params?.id as string;
  const toast = useToast();
  const { can } = useAdmin();
  const categories = useCategories();

  const [data, setData] = useState<Payload | null>(null);
  const [revisions, setRevisions] = useState<Revision[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTabState] = useState<Tab>(((search?.get("tab") as Tab) || "overview"));
  const [refreshing, setRefreshing] = useState<Resource | "all" | null>(null);
  const [confirm, setConfirm] = useState<Resource | "all" | null>(null);
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [blockedIssues, setBlockedIssues] = useState<Payload["issues"] | null>(null);
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((v) => v + 1);
  const setup = search?.get("setup") === "1";

  function setTab(t: Tab) {
    setTabState(t);
    const q = new URLSearchParams(search?.toString());
    q.set("tab", t);
    q.delete("setup");
    router.replace(`?${q.toString()}`, { scroll: false });
  }

  useEffect(() => {
    let ignore = false;
    api<Payload>(`/api/admin/spots/${spotId}`)
      .then((d) => !ignore && setData(d))
      .catch((e) => !ignore && setError(e instanceof Error ? e.message : "Failed to load spot"));
    return () => {
      ignore = true;
    };
  }, [spotId, version]);

  useEffect(() => {
    if (tab !== "revisions") return;
    let ignore = false;
    api<{ revisions: Revision[] }>(`/api/admin/revisions?entityType=spot&entityId=${spotId}`)
      .then((d) => !ignore && setRevisions(d.revisions))
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [tab, spotId, version]);

  const categoryNames = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);
  const initialForm = useMemo<SpotFormValues | null>(() => (data ? spotToForm(data.spot as Parameters<typeof spotToForm>[0]) : null), [data]);

  async function refresh(resource: Resource | "all") {
    setConfirm(null);
    setRefreshing(resource);
    try {
      const r = await api<{ results: Record<string, { success: boolean; error?: string; message?: string }> }>(`/api/admin/spots/${spotId}/refresh`, { method: "POST", json: { resource } });
      const entries = Object.entries(r.results);
      const failed = entries.filter(([, x]) => !x.success);
      if (failed.length === 0) toast(entries.map(([k, x]) => `${k}: ${x.message || "done"}`).join(" · "));
      else toast(failed.map(([k, x]) => `${k}: ${x.error}`).join(" · "), "bad");
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Refresh failed", "bad");
    } finally {
      setRefreshing(null);
    }
  }

  async function setStatus(status: string, force = false) {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/spots/${spotId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status, force }) });
      const d = await res.json().catch(() => ({}));
      if (res.status === 422) {
        setBlockedIssues(d.issues || []);
        return;
      }
      if (!res.ok) throw new Error(d.error || "Update failed");
      setBlockedIssues(null);
      toast(status === "APPROVED" ? "Approved — now live on the map" : status === "PENDING_REVIEW" ? "Sent for review" : `Status: ${status.toLowerCase().replace("_", " ")}`);
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Update failed", "bad");
    } finally {
      setBusy(false);
    }
  }

  async function saveDetails(values: SpotFormValues) {
    setBusy(true);
    setFieldErrors({});
    try {
      const res = await fetch(`/api/admin/spots/${spotId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(formToBody(values)) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFieldErrors(d.fields || {});
        throw new Error(d.error || "Save failed");
      }
      toast(d.changed?.length ? `Saved ${d.changed.length} change${d.changed.length === 1 ? "" : "s"}` : "No changes");
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Save failed", "bad");
    } finally {
      setBusy(false);
    }
  }

  if (error) {
    return (
      <div className="adm-page">
        <div className="adm-alert bad">
          <TriangleAlert size={16} /> {error}
        </div>
        <Link href="/gopinathadmin/spots" className="adm-btn" style={{ marginTop: 14 }}>
          Back to spots
        </Link>
      </div>
    );
  }
  if (!data || !initialForm) return <Loading label="Loading spot…" />;
  const { spot, jobs, completeness, issues, proposals } = data;

  const ext = spot.externalPlaces.find((e) => e.provider === "google_maps");
  const mapsUrl = ext?.externalPlaceId
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(spot.name)}&query_place_id=${ext.externalPlaceId}`
    : `https://www.google.com/maps/search/?api=1&query=${spot.latitude},${spot.longitude}`;
  const coverSources = [spot.coverImageUrl, ...spot.images.map((i) => i.imageUrl)];
  const confirmInfo = confirm === "all" ? null : RESOURCES.find((r) => r.key === confirm);
  const blocking = issues.filter((i) => i.blocking);
  const photos: ManagedPhoto[] = spot.images.map((i) => ({ ...i, url: i.imageUrl }));

  const tabs: Array<{ key: Tab; label: string; icon: React.ReactNode; count?: number }> = [
    { key: "overview", label: "Overview", icon: <LayoutDashboard size={15} /> },
    { key: "details", label: "Details", icon: <PenLine size={15} /> },
    { key: "photos", label: "Photos", icon: <Images size={15} />, count: spot._count.images },
    { key: "videos", label: "Videos", icon: <Video size={15} />, count: spot._count.videos },
    { key: "reviews", label: "Reviews", icon: <MessageSquare size={15} />, count: spot._count.reviews },
    { key: "nearby", label: "Nearby", icon: <Navigation size={15} />, count: spot._count.nearbyFrom },
    { key: "facts", label: "Facts & travel", icon: <BookOpen size={15} />, count: spot.facts.length },
    { key: "translations", label: "Translations", icon: <Languages size={15} /> },
    { key: "revisions", label: "History", icon: <History size={15} />, count: data.revisionCount },
    { key: "sync", label: "Sync log", icon: <RefreshCw size={15} />, count: jobs.length },
  ];

  return (
    <div className="adm-page">
      <div className="adm-crumbs">
        <Link href="/gopinathadmin/spots">Spots</Link>
        <ChevronRight size={14} />
        <Link href={`/gopinathadmin/destinations/${spot.destination.id}`}>{spot.destination.name}</Link>
        <ChevronRight size={14} />
        <span style={{ color: "var(--text)" }}>{spot.name}</span>
      </div>

      {setup && (
        <div className="adm-alert" style={{ marginBottom: 12 }}>
          <Sparkles size={16} />
          <div style={{ flex: 1 }}>
            <strong>Draft saved.</strong> Finish the record: add photos, videos, reviews, nearby places and facts using the tabs below, then send it for review. Drafts stay private.
          </div>
        </div>
      )}

      <div className="adm-card" style={{ marginBottom: 16 }}>
        <div className="adm-hero">
          <div className="adm-hero-img">
            <SmartImage sources={coverSources} alt={spot.name} width={800} loading="eager" />
            <span className="adm-badge">Main photo</span>
          </div>
          <div style={{ minWidth: 0, display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <StatusBadge status={spot.status} />
              {spot.status === "APPROVED" && spot.isActive && <span className="adm-badge brand">Visible on public map</span>}
              {spot.isFeatured && <span className="adm-badge violet">Featured</span>}
              <ScorePill score={completeness.score} />
              {data.openReports > 0 && (
                <Link href={`/gopinathadmin/feedback?spotId=${spot.id}`} className="adm-badge bad">
                  <Flag size={11} /> {data.openReports} open report{data.openReports > 1 ? "s" : ""}
                </Link>
              )}
            </div>
            <h1 className="adm-hero-title">{spot.name}</h1>
            <div className="adm-hero-meta">
              <span>
                <MapPin size={14} /> {spot.destination.name}
                {spot.destination.state ? `, ${spot.destination.state.name}` : ""}
              </span>
              {spot.rating && (
                <span>
                  <Star size={14} fill="#f59e0b" color="#f59e0b" /> {spot.rating.toFixed(1)} · {compact(spot.reviewCount)} reviews
                </span>
              )}
              <span>
                Added {timeAgo(spot.createdAt)} via {SOURCE_LABELS[spot.discoverySource] || spot.discoverySource}
              </span>
            </div>
            {spot.categories.length > 0 && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
                {spot.categories.map((c) => (
                  <span key={c.id} className="adm-tag">
                    {c.name}
                  </span>
                ))}
              </div>
            )}
            {(spot.shortDescription || spot.description) && (
              <p style={{ color: "var(--text-2)", margin: "0 0 12px", maxWidth: 720, display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                {spot.shortDescription || spot.description}
              </p>
            )}
            <div className="adm-toolbar" style={{ marginTop: "auto" }}>
              {can("content.edit") && (spot.status === "DRAFT" || spot.status === "DISCOVERED" || spot.status === "REJECTED") && (
                <button className="adm-btn" disabled={busy} onClick={() => setStatus("PENDING_REVIEW")}>
                  <Send size={15} /> Send for review
                </button>
              )}
              {can("content.approve") && spot.status !== "APPROVED" && (
                <button className="adm-btn adm-btn-primary" disabled={busy} onClick={() => setStatus("APPROVED")}>
                  <Check size={15} /> Approve & publish
                </button>
              )}
              {can("content.approve") && spot.status !== "REJECTED" && spot.status !== "ARCHIVED" && (
                <button className="adm-btn adm-btn-bad" disabled={busy} onClick={() => setStatus("REJECTED")}>
                  <X size={15} /> Reject
                </button>
              )}
              {can("content.edit") && spot.status === "APPROVED" && (
                <button className="adm-btn" disabled={busy} onClick={() => setStatus("DRAFT")} title="Take it off the public site and keep editing">
                  <FileEdit size={15} /> Unpublish to draft
                </button>
              )}
              {can("content.archive") && spot.status !== "ARCHIVED" && (
                <button className="adm-btn" disabled={busy} onClick={() => setStatus("ARCHIVED")}>
                  <Archive size={15} /> Archive
                </button>
              )}
              <a className="adm-btn adm-btn-ghost" href={mapsUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink size={15} /> Google Maps
              </a>
              {spot.status === "APPROVED" && (
                <a className="adm-btn adm-btn-ghost" href={`/?spot=${spot.slug}`} target="_blank" rel="noopener">
                  <Globe size={15} /> View on site
                </a>
              )}
            </div>
          </div>
        </div>
        <div className="adm-tabs" style={{ padding: "0 10px" }}>
          {tabs.map((t) => (
            <button key={t.key} className={`adm-tab ${tab === t.key ? "is-active" : ""}`} onClick={() => setTab(t.key)}>
              {t.icon}
              {t.label}
              {t.count !== undefined && <span className="adm-tab-count">{t.count}</span>}
            </button>
          ))}
        </div>
      </div>

      {tab === "overview" && (
        <div className="adm-grid-main">
          <div className="adm-stack">
            {spot.status !== "APPROVED" && (
              <div className="adm-card">
                <div className="adm-card-head">
                  <h2 className="adm-h2">Ready to publish?</h2>
                  {blocking.length === 0 ? <span className="adm-badge ok">All required content present</span> : <span className="adm-badge bad">{blocking.length} required item{blocking.length > 1 ? "s" : ""} missing</span>}
                </div>
                <div className="adm-card-body">
                  {issues.length ? <IssuesList issues={issues} /> : <div className="adm-row-sub">Everything checks out.</div>}
                </div>
              </div>
            )}
            <ProposalsCard proposals={proposals} canApprove={can("content.approve")} onChanged={reload} categoryNames={categoryNames} />
            <div className="adm-card">
              <div className="adm-card-head">
                <h2 className="adm-h2">Data sync</h2>
                {can("sync.run") && (
                  <button className="adm-btn adm-btn-sm" disabled={refreshing !== null} onClick={() => setConfirm("all")}>
                    {refreshing === "all" ? <Spinner size={13} /> : <RefreshCw size={13} />} Refresh all
                  </button>
                )}
              </div>
              {RESOURCES.map((r) => {
                const last = spot[r.field] as string | null;
                return (
                  <div key={r.key} className="adm-sync-row">
                    <div style={{ fontWeight: 600 }}>{r.label}</div>
                    <div style={{ minWidth: 0 }}>
                      <span className={`adm-badge ${syncTone(last)}`}>{last ? timeAgo(last) : "Never synced"}</span>
                      <div className="adm-row-sub">{r.hint}</div>
                    </div>
                    {can("sync.run") && (
                      <button className="adm-btn adm-btn-sm" disabled={refreshing !== null} onClick={() => (r.paid ? setConfirm(r.key) : refresh(r.key))}>
                        {refreshing === r.key ? <Spinner size={13} /> : <RefreshCw size={13} />} Refresh
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="adm-card">
              <div className="adm-card-head">
                <h2 className="adm-h2">Sources</h2>
              </div>
              <div className="adm-card-body">
                <dl className="adm-kv">
                  <dt>Discovered via</dt>
                  <dd>{SOURCE_LABELS[spot.discoverySource] || spot.discoverySource}</dd>
                  <dt>Coordinates</dt>
                  <dd className="adm-mono">
                    {spot.latitude.toFixed(5)}, {spot.longitude.toFixed(5)}
                  </dd>
                  <dt>Google place ID</dt>
                  <dd className="adm-mono">{ext?.externalPlaceId || "—"}</dd>
                  <dt>Created by</dt>
                  <dd>{spot.createdById || "—"}</dd>
                  <dt>Last edited by</dt>
                  <dd>
                    {spot.updatedById || "—"} · {timeAgo(spot.updatedAt)}
                  </dd>
                  <dt>Public URL</dt>
                  <dd className="adm-mono">/?spot={spot.slug}</dd>
                </dl>
                {spot.fieldSources && Object.keys(spot.fieldSources).length > 0 && (
                  <>
                    <div className="adm-label" style={{ marginTop: 14 }}>
                      Where each field came from
                    </div>
                    <div className="adm-table-wrap">
                      <table className="adm-table">
                        <tbody>
                          {Object.entries(spot.fieldSources).map(([field, s]) => (
                            <tr key={field}>
                              <td className="adm-mono">{field}</td>
                              <td>{SOURCE_LABELS[s.source] || s.source}</td>
                              <td className="adm-muted">{s.by || "—"}</td>
                              <td className="adm-muted">{timeAgo(s.at)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
          <div className="adm-stack">
            <CompletenessCard data={completeness} />
            <AiAssist spotId={spot.id} canEdit={can("content.edit")} onChanged={reload} />
          </div>
        </div>
      )}

      {tab === "details" && (
        <SpotForm key={spot.updatedAt} initial={initialForm} mode="edit" busy={busy} fieldErrors={fieldErrors} onSubmit={saveDetails} />
      )}

      {tab === "photos" && (
        <PhotoManager
          endpoint={`/api/admin/spots/${spot.id}/photos`}
          photos={photos}
          uploadsEnabled={data.uploadsEnabled}
          ownerName={spot.name}
          onChanged={reload}
          onFetchFromProvider={can("sync.run") ? () => setConfirm("photos") : undefined}
          fetching={refreshing === "photos"}
        />
      )}

      {tab === "reviews" && (
        <ReviewsManager
          spotId={spot.id}
          reviews={spot.reviews}
          canEdit={can("content.edit")}
          canSync={can("sync.run")}
          onChanged={reload}
          onFetch={() => setConfirm("reviews")}
          fetching={refreshing === "reviews"}
        />
      )}

      {tab === "videos" && (
        <VideosManager spotId={spot.id} videos={spot.videos} canEdit={can("content.edit")} canSync={can("sync.run")} fetching={refreshing === "videos"} onFetch={() => setConfirm("videos")} onChanged={reload} />
      )}

      {tab === "nearby" && <NearbyManager spot={spot} nearby={spot.nearbyFrom} canEdit={can("content.edit")} onChanged={reload} />}

      {tab === "facts" && <FactsManager spotId={spot.id} facts={spot.facts} canEdit={can("content.edit")} onChanged={reload} />}

      {tab === "translations" && <TranslationsManager entityType="spot" entityId={spot.id} canEdit={can("content.edit")} canApprove={can("content.approve")} />}

      {tab === "revisions" && (
        <div className="adm-card">
          <div className="adm-card-head">
            <div>
              <h2 className="adm-h2">Change history</h2>
              <div className="adm-row-sub">Every edit, with who made it and the values before and after.</div>
            </div>
          </div>
          {revisions ? <RevisionList revisions={revisions} canRestore={can("content.edit")} onRestored={reload} /> : <Loading />}
        </div>
      )}

      {tab === "sync" && (
        <div className="adm-card">
          <div className="adm-card-head">
            <h2 className="adm-h2">Sync log</h2>
          </div>
          {jobs.length === 0 ? (
            <Empty title="No provider calls recorded for this spot" icon={<History size={20} />} />
          ) : (
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>Resource</th>
                    <th>Status</th>
                    <th className="num">Fetched</th>
                    <th className="num">New</th>
                    <th>When</th>
                    <th>Error</th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.map((j) => (
                    <tr key={j.id}>
                      <td>{engineLabel(j.engine)}</td>
                      <td>
                        <JobBadge status={j.status} />
                      </td>
                      <td className="num">{j.itemsProcessed}</td>
                      <td className="num">{j.itemsCreated}</td>
                      <td className="adm-muted">{formatDateTime(j.createdAt)}</td>
                      <td style={{ color: "var(--bad)", maxWidth: 320 }}>{j.error || ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirm !== null}
        title={confirm === "all" ? "Refresh everything for this spot?" : `Refresh ${confirmInfo?.label.toLowerCase()}?`}
        confirmLabel="Refresh"
        onCancel={() => setConfirm(null)}
        onConfirm={() => confirm && refresh(confirm)}
      >
        {confirm === "all"
          ? "This calls SerpApi for details, photos, reviews and videos (about 6 credits) and recalculates nearby spots. Manually entered content is kept — differing values are shown as suggestions."
          : `${confirmInfo?.hint}. This uses SerpApi credits.`}
      </ConfirmDialog>

      <ConfirmDialog
        open={blockedIssues !== null}
        title="Not ready to publish"
        confirmLabel="Publish anyway"
        tone="bad"
        busy={busy}
        onCancel={() => setBlockedIssues(null)}
        onConfirm={() => setStatus("APPROVED", true)}
      >
        <IssuesList issues={blockedIssues || []} />
        <p className="adm-row-sub" style={{ marginTop: 10 }}>
          Fix these first if you can. Publishing anyway is recorded in the activity log.
        </p>
      </ConfirmDialog>
    </div>
  );
}
