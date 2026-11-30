"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Archive, Check, ChevronRight, FileEdit, Globe, History, Images, Languages, LayoutDashboard, MapPin, PenLine, Plus, Send, TriangleAlert, X } from "lucide-react";
import SmartImage from "@/components/common/SmartImage";
import { api, ConfirmDialog, Empty, Loading, StatusBadge, timeAgo, useToast } from "@/components/admin/ui";
import { IssuesList, ScorePill, invalidateLookups } from "@/components/admin/forms";
import DestinationForm, { destinationFormToBody, destinationToForm, type DestinationFormValues } from "@/components/admin/DestinationForm";
import PhotoManager, { type ManagedPhoto } from "@/components/admin/PhotoManager";
import RevisionList, { type Revision } from "@/components/admin/RevisionList";
import TranslationsManager from "@/components/admin/spot/TranslationsManager";
import { useAdmin } from "@/components/admin/AdminContext";

interface Dest extends Record<string, unknown> {
  id: number;
  name: string;
  slug: string;
  status: string;
  isActive: boolean;
  isFeatured: boolean;
  shortDescription: string | null;
  description: string | null;
  coverImageUrl: string | null;
  updatedAt: string;
  createdById: string | null;
  updatedById: string | null;
  state: { id: number; name: string };
  district: { id: number; name: string } | null;
  categories: Array<{ id: number; name: string }>;
  images: Array<{ id: number; url: string; alt: string | null; caption: string | null; attribution: string | null; sourceType: string; sourceUrl: string | null; isPrimary: boolean }>;
  spots: Array<{ id: number; name: string; status: string; coverImageUrl: string | null; completenessScore: number | null; latitude: number; longitude: number }>;
  _count: { spots: number };
}

type Tab = "overview" | "details" | "photos" | "translations" | "history";

export default function DestinationEditor() {
  const params = useParams();
  const search = useSearchParams();
  const router = useRouter();
  const id = params?.id as string;
  const toast = useToast();
  const { can } = useAdmin();
  const [data, setData] = useState<{ destination: Dest; issues: Array<{ field: string; message: string; blocking: boolean }>; revisions: Revision[] } | null>(null);
  const [uploadsEnabled, setUploadsEnabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTabState] = useState<Tab>((search?.get("tab") as Tab) || "overview");
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [blocked, setBlocked] = useState<Array<{ field: string; message: string; blocking: boolean }> | null>(null);
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((v) => v + 1);

  function setTab(t: Tab) {
    setTabState(t);
    router.replace(`?tab=${t}`, { scroll: false });
  }

  useEffect(() => {
    let ignore = false;
    api<NonNullable<typeof data>>(`/api/admin/destinations/${id}`)
      .then((d) => !ignore && setData(d))
      .catch((e) => !ignore && setError(e.message));
    api<{ uploadsEnabled: boolean }>("/api/admin/storage")
      .then((d) => !ignore && setUploadsEnabled(d.uploadsEnabled))
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [id, version]);

  const initial = useMemo<DestinationFormValues | null>(() => (data ? destinationToForm(data.destination) : null), [data]);

  async function setStatus(status: string, force = false) {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/destinations/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status, force }) });
      const d = await res.json().catch(() => ({}));
      if (res.status === 422) return setBlocked(d.issues || []);
      if (!res.ok) throw new Error(d.error || "Update failed");
      setBlocked(null);
      invalidateLookups();
      toast(status === "APPROVED" ? "Published" : `Status: ${status.toLowerCase().replace("_", " ")}`);
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Update failed", "bad");
    } finally {
      setBusy(false);
    }
  }

  async function save(v: DestinationFormValues) {
    setBusy(true);
    setFields({});
    try {
      const res = await fetch(`/api/admin/destinations/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(destinationFormToBody(v)) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFields(d.fields || {});
        throw new Error(d.error || "Save failed");
      }
      invalidateLookups();
      toast(d.changed?.length ? `Saved ${d.changed.length} change${d.changed.length === 1 ? "" : "s"}` : "No changes");
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Save failed", "bad");
    } finally {
      setBusy(false);
    }
  }

  if (error)
    return (
      <div className="adm-page">
        <div className="adm-alert bad">
          <TriangleAlert size={16} /> {error}
        </div>
      </div>
    );
  if (!data || !initial) return <Loading />;
  const d = data.destination;
  const photos: ManagedPhoto[] = d.images.map((i) => ({ ...i, altText: i.alt }));

  return (
    <div className="adm-page">
      <div className="adm-crumbs">
        <Link href="/gopinathadmin/destinations">Destinations</Link>
        <ChevronRight size={14} />
        <span style={{ color: "var(--text)" }}>{d.name}</span>
      </div>

      <div className="adm-card" style={{ marginBottom: 16 }}>
        <div className="adm-hero">
          <div className="adm-hero-img">
            <SmartImage sources={[d.coverImageUrl, ...d.images.map((i) => i.url)]} alt={d.name} width={800} loading="eager" />
          </div>
          <div style={{ minWidth: 0, display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <StatusBadge status={d.status} />
              {d.status === "APPROVED" && d.isActive && <span className="adm-badge brand">Public</span>}
              {d.isFeatured && <span className="adm-badge violet">Featured</span>}
            </div>
            <h1 className="adm-hero-title">{d.name}</h1>
            <div className="adm-hero-meta">
              <span>
                <MapPin size={14} /> {[d.district?.name, d.state.name].filter(Boolean).join(", ")}
              </span>
              <span>{d._count.spots} spots</span>
              <span>
                Edited {timeAgo(d.updatedAt)}
                {d.updatedById ? ` by ${d.updatedById}` : ""}
              </span>
            </div>
            {(d.shortDescription || d.description) && <p style={{ color: "var(--text-2)", margin: "0 0 12px", maxWidth: 720 }}>{d.shortDescription || d.description?.slice(0, 260)}</p>}
            <div className="adm-toolbar" style={{ marginTop: "auto" }}>
              {can("content.edit") && (d.status === "DRAFT" || d.status === "REJECTED") && (
                <button className="adm-btn" disabled={busy} onClick={() => setStatus("PENDING_REVIEW")}>
                  <Send size={15} /> Send for review
                </button>
              )}
              {can("content.approve") && d.status !== "APPROVED" && (
                <button className="adm-btn adm-btn-primary" disabled={busy} onClick={() => setStatus("APPROVED")}>
                  <Check size={15} /> Approve & publish
                </button>
              )}
              {can("content.approve") && d.status === "PENDING_REVIEW" && (
                <button className="adm-btn adm-btn-bad" disabled={busy} onClick={() => setStatus("REJECTED")}>
                  <X size={15} /> Reject
                </button>
              )}
              {can("content.edit") && d.status === "APPROVED" && (
                <button className="adm-btn" disabled={busy} onClick={() => setStatus("DRAFT")}>
                  <FileEdit size={15} /> Unpublish to draft
                </button>
              )}
              {can("content.archive") && d.status !== "ARCHIVED" && (
                <button className="adm-btn" disabled={busy} onClick={() => setStatus("ARCHIVED")}>
                  <Archive size={15} /> Archive
                </button>
              )}
              {d.status === "APPROVED" && (
                <a className="adm-btn adm-btn-ghost" href={`/?dest=${d.slug}`} target="_blank" rel="noopener">
                  <Globe size={15} /> View on site
                </a>
              )}
            </div>
          </div>
        </div>
        <div className="adm-tabs" style={{ padding: "0 10px" }}>
          {(
            [
              ["overview", "Overview", <LayoutDashboard key="o" size={15} />],
              ["details", "Details", <PenLine key="d" size={15} />],
              ["photos", "Photos", <Images key="p" size={15} />, d.images.length],
              ["translations", "Translations", <Languages key="t" size={15} />],
              ["history", "History", <History key="h" size={15} />, data.revisions.length],
            ] as Array<[Tab, string, React.ReactNode, number?]>
          ).map(([k, l, icon, count]) => (
            <button key={k} className={`adm-tab ${tab === k ? "is-active" : ""}`} onClick={() => setTab(k)}>
              {icon}
              {l}
              {count !== undefined && <span className="adm-tab-count">{count}</span>}
            </button>
          ))}
        </div>
      </div>

      {tab === "overview" && (
        <div className="adm-grid-main">
          <div className="adm-card">
            <div className="adm-card-head">
              <h2 className="adm-h2">Spots in {d.name}</h2>
              {can("content.edit") && (
                <Link href="/gopinathadmin/new-spot" className="adm-btn adm-btn-sm">
                  <Plus size={13} /> Add spot
                </Link>
              )}
            </div>
            {d.spots.length === 0 ? (
              <Empty title="No spots yet" icon={<MapPin size={20} />} />
            ) : (
              <div className="adm-list">
                {d.spots.map((s) => (
                  <Link key={s.id} href={`/gopinathadmin/spots/${s.id}`} className="adm-list-item">
                    <div className="adm-thumb">
                      <SmartImage sources={[s.coverImageUrl]} alt={s.name} width={160} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }} className="adm-row-title">
                      {s.name}
                    </div>
                    <ScorePill score={s.completenessScore} />
                    <StatusBadge status={s.status} />
                  </Link>
                ))}
              </div>
            )}
          </div>
          <div className="adm-card">
            <div className="adm-card-head">
              <h2 className="adm-h2">Ready to publish?</h2>
            </div>
            <div className="adm-card-body">{data.issues.length ? <IssuesList issues={data.issues} /> : <div className="adm-row-sub">Everything required is present.</div>}</div>
          </div>
        </div>
      )}

      {tab === "details" && <DestinationForm key={d.updatedAt} initial={initial} mode="edit" busy={busy} fieldErrors={fields} onSubmit={save} spots={d.spots} />}

      {tab === "photos" && (
        <PhotoManager endpoint={`/api/admin/destinations/${d.id}/photos`} photos={photos} uploadsEnabled={uploadsEnabled} ownerName={d.name} onChanged={reload} supportsVerification={false} />
      )}

      {tab === "translations" && <TranslationsManager entityType="destination" entityId={d.id} canEdit={can("content.edit")} canApprove={can("content.approve")} />}

      {tab === "history" && (
        <div className="adm-card">
          <div className="adm-card-head">
            <h2 className="adm-h2">Change history</h2>
          </div>
          <RevisionList revisions={data.revisions} canRestore={can("content.edit")} onRestored={reload} />
        </div>
      )}

      <ConfirmDialog open={blocked !== null} title="Not ready to publish" confirmLabel="Publish anyway" tone="bad" busy={busy} onCancel={() => setBlocked(null)} onConfirm={() => setStatus("APPROVED", true)}>
        <IssuesList issues={blocked || []} />
      </ConfirmDialog>
    </div>
  );
}
