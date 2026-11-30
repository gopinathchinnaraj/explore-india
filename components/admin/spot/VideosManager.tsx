"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, PenLine, Play, Plus, RefreshCw, Sparkles, Star, Trash2, Video, X } from "lucide-react";
import SmartImage from "@/components/common/SmartImage";
import { api, compact, ConfirmDialog, Empty, Spinner, useToast } from "../ui";
import { Field } from "../forms";
import { SOURCE_LABELS, VIDEO_TYPES } from "@/lib/admin/constants";

export interface AdminVideo {
  id: number;
  videoId: string;
  title: string;
  description: string | null;
  channelName: string | null;
  thumbnailUrl: string | null;
  videoUrl: string;
  contentType: string;
  relevanceScore: number | null;
  viewCount: number | null;
  isFeatured: boolean;
  sourceType: string;
  isEdited: boolean;
}

/** Extract the 11-char id from common YouTube links (client-side preview only). */
function previewId(text: string): string | null {
  const t = text.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(t)) return t;
  const m = t.match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

export default function VideosManager({
  spotId,
  videos,
  canEdit,
  canSync,
  fetching,
  onFetch,
  onChanged,
}: {
  spotId: number;
  videos: AdminVideo[];
  canEdit: boolean;
  canSync: boolean;
  fetching: boolean;
  onFetch: () => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [links, setLinks] = useState("");
  const [type, setType] = useState("");
  const [adding, setAdding] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [removing, setRemoving] = useState<AdminVideo | null>(null);
  const [editing, setEditing] = useState<AdminVideo | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [order, setOrder] = useState(() => videos.map((v) => v.id));
  const [prevVideos, setPrevVideos] = useState(videos);
  if (prevVideos !== videos) {
    setPrevVideos(videos);
    setOrder(videos.map((v) => v.id));
  }
  const byId = new Map(videos.map((v) => [v.id, v]));
  const ordered = order.map((id) => byId.get(id)!).filter(Boolean);
  const orderDirty = order.join() !== videos.map((v) => v.id).join();
  const preview = previewId(links.split(/\s+/)[0] || "");

  async function add() {
    if (!links.trim()) return;
    setAdding(true);
    try {
      const res = await fetch(`/api/admin/spots/${spotId}/videos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ links: [links], contentType: type || undefined }),
      });
      const data = (await res.json()) as { added?: unknown[]; failed?: Array<{ link: string; error: string }>; error?: string };
      const added = data.added?.length || 0;
      if (added) toast(`${added} video${added === 1 ? "" : "s"} added`);
      if (data.failed?.length) {
        toast(data.failed.map((f) => f.error).join(" · "), "bad");
        setLinks(data.failed.map((f) => f.link).join("\n"));
      } else if (!res.ok) toast(data.error || "Could not add videos", "bad");
      else setLinks("");
      if (added) onChanged();
    } catch {
      toast("Could not add videos", "bad");
    } finally {
      setAdding(false);
    }
  }

  async function update(body: Record<string, unknown>, message: string, rowId = -1) {
    setBusyId(rowId);
    try {
      await api(`/api/admin/spots/${spotId}/videos`, { method: "PATCH", json: body });
      toast(message);
      onChanged();
      return true;
    } catch (e) {
      toast(e instanceof Error ? e.message : "Update failed", "bad");
      return false;
    } finally {
      setBusyId(null);
    }
  }

  async function remove(rowId: number) {
    setBusyId(rowId);
    try {
      await api(`/api/admin/spots/${spotId}/videos?videoRowId=${rowId}`, { method: "DELETE" });
      toast("Video removed");
      setRemoving(null);
      onChanged();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Remove failed", "bad");
    } finally {
      setBusyId(null);
    }
  }

  function move(id: number, dir: -1 | 1) {
    setOrder((o) => {
      const i = o.indexOf(id);
      const j = i + dir;
      if (j < 0 || j >= o.length) return o;
      const n = [...o];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });
  }

  return (
    <div className="adm-stack">
      {canEdit && (
        <div className="adm-card">
          <div className="adm-card-head">
            <div>
              <h2 className="adm-h2">Add YouTube videos</h2>
              <div className="adm-row-sub">Paste one or more links (watch, youtu.be or Shorts). The video id, title and channel are read automatically — free, no SerpApi credits.</div>
            </div>
          </div>
          <div className="adm-card-body adm-stack" style={{ gap: 10 }}>
            <div className="adm-photo-edit" style={{ gridTemplateColumns: preview ? "minmax(0,1fr) 220px" : "minmax(0,1fr)" }}>
              <textarea
                className="adm-textarea"
                rows={3}
                placeholder={"https://www.youtube.com/watch?v=…\nhttps://youtu.be/…"}
                value={links}
                onChange={(e) => setLinks(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && add()}
              />
              {preview && (
                <div className="adm-video-thumb" style={{ borderRadius: 8, overflow: "hidden", position: "relative" }}>
                  <SmartImage sources={[`https://i.ytimg.com/vi/${preview}/hqdefault.jpg`]} alt="Video preview" fallback={<Play size={22} />} />
                  <span className="adm-badge" style={{ position: "absolute", left: 6, bottom: 6 }}>
                    ID {preview}
                  </span>
                </div>
              )}
            </div>
            <div className="adm-toolbar">
              <select className="adm-select" value={type} onChange={(e) => setType(e.target.value)}>
                <option value="">Category: detect automatically</option>
                {VIDEO_TYPES.map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
              <button className="adm-btn adm-btn-primary" disabled={adding || !links.trim()} onClick={add}>
                {adding ? <Spinner size={14} /> : <Plus size={15} />} Add videos
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="adm-card">
        <div className="adm-card-head">
          <div>
            <h2 className="adm-h2">Videos on this spot ({videos.length})</h2>
            <div className="adm-row-sub">Featured videos are shown first, then in the order below.</div>
          </div>
          <div className="adm-toolbar">
            {orderDirty && (
              <button className="adm-btn adm-btn-primary adm-btn-sm" onClick={() => update({ order }, "Video order saved")}>
                Save order
              </button>
            )}
            {canSync && (
              <button className="adm-btn adm-btn-sm" disabled={fetching} onClick={onFetch}>
                {fetching ? <Spinner size={13} /> : <RefreshCw size={13} />} Find more automatically
              </button>
            )}
          </div>
        </div>
        <div className="adm-card-body">
          {videos.length === 0 ? (
            <Empty title="No videos yet" icon={<Video size={20} />}>
              Not every place has videos — that&apos;s fine. Paste a YouTube link above if you find a good one.
            </Empty>
          ) : (
            <div className="adm-video-grid">
              {ordered.map((v, i) => (
                <div key={v.id} className="adm-video" style={v.isFeatured ? { borderColor: "var(--brand)" } : undefined}>
                  <div className="adm-video-thumb" style={{ position: "relative" }}>
                    {playing === v.videoId ? (
                      <iframe
                        src={`https://www.youtube-nocookie.com/embed/${v.videoId}?autoplay=1`}
                        title={v.title}
                        allow="autoplay; encrypted-media; picture-in-picture"
                        allowFullScreen
                        style={{ width: "100%", height: "100%", border: 0, display: "block" }}
                      />
                    ) : (
                      <button type="button" onClick={() => setPlaying(v.videoId)} style={{ all: "unset", display: "block", width: "100%", height: "100%", cursor: "pointer" }} aria-label={`Preview ${v.title}`}>
                        <SmartImage sources={[v.thumbnailUrl, `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`]} alt={v.title} fallback={<Play size={22} />} />
                      </button>
                    )}
                    {playing === v.videoId && (
                      <button className="adm-btn adm-btn-sm adm-icon-btn" style={{ position: "absolute", right: 6, top: 6 }} onClick={() => setPlaying(null)} aria-label="Close preview">
                        <X size={13} />
                      </button>
                    )}
                    <div className="adm-photo-badges">
                      {v.isFeatured && (
                        <span className="adm-badge brand">
                          <Star size={11} /> Featured
                        </span>
                      )}
                      <span className="adm-badge">{SOURCE_LABELS[v.sourceType] || v.sourceType}</span>
                    </div>
                  </div>
                  <div className="adm-video-body adm-stack" style={{ gap: 8 }}>
                    <div>
                      <div className="adm-video-title">
                        {v.title}
                        {v.isEdited && <span className="adm-badge" style={{ marginLeft: 6 }}>Edited</span>}
                      </div>
                      <div className="adm-row-sub" style={{ marginTop: 3 }}>
                        {v.channelName} {v.viewCount ? `· ${compact(v.viewCount)} views` : ""}
                      </div>
                    </div>
                    {canEdit && (
                      <>
                        <select
                          className="adm-select"
                          style={{ height: 30, fontSize: 12.5 }}
                          value={v.contentType}
                          disabled={busyId === v.id}
                          onChange={(e) => update({ videoRowId: v.id, contentType: e.target.value }, "Category updated", v.id)}
                          aria-label="Video category"
                        >
                          {VIDEO_TYPES.map(([k, label]) => (
                            <option key={k} value={k}>
                              {label}
                            </option>
                          ))}
                        </select>
                        <div style={{ display: "flex", gap: 6 }}>
                          <button className="adm-btn adm-btn-sm adm-icon-btn" onClick={() => move(v.id, -1)} disabled={i === 0} aria-label="Move up">
                            <ArrowUp size={13} />
                          </button>
                          <button className="adm-btn adm-btn-sm adm-icon-btn" onClick={() => move(v.id, 1)} disabled={i === ordered.length - 1} aria-label="Move down">
                            <ArrowDown size={13} />
                          </button>
                          <button
                            className={`adm-btn adm-btn-sm ${v.isFeatured ? "adm-btn-primary" : ""}`}
                            style={{ flex: 1 }}
                            disabled={busyId === v.id}
                            onClick={() => update({ videoRowId: v.id, isFeatured: !v.isFeatured }, v.isFeatured ? "No longer featured" : "Featured", v.id)}
                          >
                            <Sparkles size={13} /> {v.isFeatured ? "Featured" : "Feature"}
                          </button>
                          <button className="adm-btn adm-btn-sm adm-icon-btn" onClick={() => setEditing(v)} title="Edit title and description">
                            <PenLine size={13} />
                          </button>
                          <button className="adm-btn adm-btn-sm adm-btn-bad adm-icon-btn" disabled={busyId === v.id} onClick={() => setRemoving(v)} title="Remove from this spot">
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {editing && (
        <VideoEditor
          video={editing}
          busy={busyId === editing.id}
          onClose={() => setEditing(null)}
          onSave={async (title, description) => {
            if (await update({ videoRowId: editing.id, title, description }, "Video details saved", editing.id)) setEditing(null);
          }}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        title="Remove this video?"
        confirmLabel="Remove"
        tone="bad"
        busy={busyId !== null}
        onCancel={() => setRemoving(null)}
        onConfirm={() => removing && remove(removing.id)}
      >
        “{removing?.title}” will no longer show on this spot. You can add it again with its link.
      </ConfirmDialog>
    </div>
  );
}

function VideoEditor({ video, busy, onClose, onSave }: { video: AdminVideo; busy: boolean; onClose: () => void; onSave: (t: string, d: string) => void }) {
  const [title, setTitle] = useState(video.title);
  const [description, setDescription] = useState(video.description || "");
  return (
    <div className="adm-modal-backdrop" onClick={onClose}>
      <div className="adm-modal adm-modal-wide" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h3 className="adm-modal-title">Video details</h3>
        <div className="adm-modal-body adm-stack" style={{ gap: 10 }}>
          <div className="adm-row-sub">Edited wording is kept when videos are refreshed from YouTube.</div>
          <Field label="Title">
            <input className="adm-input" value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="Description" optional>
            <textarea className="adm-textarea" rows={4} value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
        </div>
        <div className="adm-modal-actions">
          <button className="adm-btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="adm-btn adm-btn-primary" onClick={() => onSave(title, description)} disabled={busy || !title.trim()}>
            {busy && <Spinner size={14} />} Save
          </button>
        </div>
      </div>
    </div>
  );
}
