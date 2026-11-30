"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, BadgeCheck, ExternalLink, GripVertical, ImagePlus, Link2, Pencil, RefreshCw, Star, Trash2, Upload, X } from "lucide-react";
import SmartImage from "@/components/common/SmartImage";
import { ConfirmDialog, Empty, Spinner, useToast } from "./ui";
import { Field } from "./forms";
import { SOURCE_LABELS, SOURCE_TYPES } from "@/lib/admin/constants";

export interface ManagedPhoto {
  id: number;
  url: string;
  thumbnailUrl?: string | null;
  title?: string | null;
  caption?: string | null;
  altText?: string | null;
  description?: string | null;
  attribution?: string | null;
  sourceType?: string | null;
  sourceUrl?: string | null;
  isPrimary: boolean;
  isVerified?: boolean;
}

const MAX_MB = 8;

export default function PhotoManager({
  endpoint,
  photos,
  uploadsEnabled,
  ownerName,
  onChanged,
  supportsVerification = true,
  onFetchFromProvider,
  fetching,
}: {
  endpoint: string;
  photos: ManagedPhoto[];
  uploadsEnabled: boolean;
  ownerName: string;
  onChanged: () => void;
  supportsVerification?: boolean;
  onFetchFromProvider?: () => void;
  fetching?: boolean;
}) {
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [queued, setQueued] = useState<Array<{ file: File; preview: string }>>([]);
  const [urls, setUrls] = useState("");
  const [meta, setMeta] = useState({ attribution: "", sourceType: "MANUAL", caption: "" });
  const [uploading, setUploading] = useState(false);
  const [order, setOrder] = useState<number[]>(() => photos.map((p) => p.id));
  const [dragId, setDragId] = useState<number | null>(null);
  const [editing, setEditing] = useState<ManagedPhoto | null>(null);
  const [removing, setRemoving] = useState<ManagedPhoto | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const [prevPhotos, setPrevPhotos] = useState(photos);
  if (prevPhotos !== photos) {
    setPrevPhotos(photos);
    setOrder(photos.map((p) => p.id));
  }
  useEffect(() => () => queued.forEach((q) => URL.revokeObjectURL(q.preview)), [queued]);

  const byId = useMemo(() => new Map(photos.map((p) => [p.id, p])), [photos]);
  const ordered = order.map((id) => byId.get(id)).filter(Boolean) as ManagedPhoto[];
  const orderDirty = order.join(",") !== photos.map((p) => p.id).join(",");

  function addFiles(list: FileList | File[]) {
    const files = Array.from(list);
    const ok: Array<{ file: File; preview: string }> = [];
    for (const f of files) {
      if (!/^image\/(jpeg|png|webp|avif)$/.test(f.type)) {
        toast(`${f.name}: use JPEG, PNG, WebP or AVIF`, "bad");
        continue;
      }
      if (f.size > MAX_MB * 1024 * 1024) {
        toast(`${f.name} is larger than ${MAX_MB} MB`, "bad");
        continue;
      }
      ok.push({ file: f, preview: URL.createObjectURL(f) });
    }
    setQueued((q) => [...q, ...ok].slice(0, 20));
  }

  async function submit() {
    if (!queued.length && !urls.trim()) return;
    setUploading(true);
    try {
      const form = new FormData();
      queued.forEach((q) => form.append("files", q.file));
      form.append("urls", urls);
      if (meta.attribution) form.append("attribution", meta.attribution);
      if (meta.caption) form.append("caption", meta.caption);
      form.append("sourceType", meta.sourceType);
      const res = await fetch(endpoint, { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as { added?: unknown[]; failed?: Array<{ item: string; error: string }>; error?: string };
      const added = data.added?.length || 0;
      if (added) toast(`${added} photo${added === 1 ? "" : "s"} added`);
      if (data.failed?.length) toast(data.failed.map((f) => `${f.item.slice(0, 40)}: ${f.error}`).join(" · "), "bad");
      else if (!res.ok) toast(data.error || "Upload failed", "bad");
      if (added) {
        setQueued([]);
        setUrls("");
        onChanged();
      }
    } catch {
      toast("Upload failed", "bad");
    } finally {
      setUploading(false);
    }
  }

  async function patch(body: Record<string, unknown>, success: string, id?: number) {
    setBusy(id ?? -1);
    try {
      const res = await fetch(endpoint, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Update failed");
      toast(success);
      onChanged();
      return true;
    } catch (e) {
      toast(e instanceof Error ? e.message : "Update failed", "bad");
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function remove(p: ManagedPhoto) {
    setBusy(p.id);
    try {
      const res = await fetch(`${endpoint}?imageId=${p.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Remove failed");
      toast("Photo removed");
      setRemoving(null);
      onChanged();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Remove failed", "bad");
    } finally {
      setBusy(null);
    }
  }

  function move(id: number, dir: -1 | 1) {
    setOrder((o) => {
      const i = o.indexOf(id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= o.length) return o;
      const next = [...o];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }

  return (
    <div className="adm-stack">
      <div className="adm-card">
        <div className="adm-card-head">
          <div>
            <h2 className="adm-h2">Add photos</h2>
            <div className="adm-row-sub">Upload images or paste links. Record where each photo came from so it can be credited.</div>
          </div>
          {onFetchFromProvider && (
            <button className="adm-btn adm-btn-sm" onClick={onFetchFromProvider} disabled={fetching}>
              {fetching ? <Spinner size={13} /> : <RefreshCw size={13} />} Fetch from Google Maps
            </button>
          )}
        </div>
        <div className="adm-card-body adm-stack" style={{ gap: 12 }}>
          <div
            className={`adm-dropzone ${dragOver ? "is-over" : ""} ${uploadsEnabled ? "" : "is-disabled"}`}
            onDragOver={(e) => {
              if (!uploadsEnabled) return;
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              if (uploadsEnabled) addFiles(e.dataTransfer.files);
            }}
            onClick={() => uploadsEnabled && fileInput.current?.click()}
            role="button"
            tabIndex={0}
          >
            <Upload size={20} />
            {uploadsEnabled ? (
              <>
                <strong>Drop images here or click to choose</strong>
                <span className="adm-row-sub">JPEG, PNG, WebP or AVIF · up to {MAX_MB} MB each · 20 at a time</span>
              </>
            ) : (
              <>
                <strong>Uploads are off</strong>
                <span className="adm-row-sub">Add the S3_* storage settings on the server to enable uploads. You can still add photos by link below.</span>
              </>
            )}
            <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,image/avif" multiple hidden onChange={(e) => e.target.files && addFiles(e.target.files)} />
          </div>

          {queued.length > 0 && (
            <div className="adm-photo-grid">
              {queued.map((q, i) => (
                <div key={q.preview} className="adm-photo">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={q.preview} alt={`Preview of ${q.file.name}`} />
                  <span className="adm-badge" style={{ position: "absolute", left: 6, top: 6 }}>Preview</span>
                  <button
                    type="button"
                    className="adm-btn adm-btn-sm adm-icon-btn"
                    style={{ position: "absolute", right: 6, top: 6 }}
                    onClick={() => setQueued((list) => list.filter((_, j) => j !== i))}
                    aria-label="Remove from upload"
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <Field label="Or paste image links" optional hint="One per line. Use links you have permission to use.">
            <textarea className="adm-textarea" rows={2} value={urls} onChange={(e) => setUrls(e.target.value)} placeholder="https://…/photo.jpg" />
          </Field>
          <div className="adm-grid-3">
            <Field label="Source">
              <select className="adm-select" value={meta.sourceType} onChange={(e) => setMeta((m) => ({ ...m, sourceType: e.target.value }))}>
                {SOURCE_TYPES.map((s) => (
                  <option key={s} value={s}>
                    {SOURCE_LABELS[s]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Attribution" optional>
              <input className="adm-input" value={meta.attribution} onChange={(e) => setMeta((m) => ({ ...m, attribution: e.target.value }))} placeholder="Photo by … / © …" />
            </Field>
            <Field label="Caption" optional>
              <input className="adm-input" value={meta.caption} onChange={(e) => setMeta((m) => ({ ...m, caption: e.target.value }))} placeholder="Applied to all" />
            </Field>
          </div>
          <div className="adm-toolbar">
            <button className="adm-btn adm-btn-primary" disabled={uploading || (!queued.length && !urls.trim())} onClick={submit}>
              {uploading ? <Spinner size={14} /> : <ImagePlus size={15} />} Add {queued.length ? `${queued.length} file${queued.length === 1 ? "" : "s"}` : "photos"}
            </button>
          </div>
        </div>
      </div>

      <div className="adm-card">
        <div className="adm-card-head">
          <div>
            <h2 className="adm-h2">Photos ({photos.length})</h2>
            <div className="adm-row-sub">Drag to reorder. The starred photo is the cover used on the map and the page.</div>
          </div>
          {orderDirty && (
            <div className="adm-toolbar">
              <button className="adm-btn adm-btn-sm" onClick={() => setOrder(photos.map((p) => p.id))}>
                Reset
              </button>
              <button className="adm-btn adm-btn-primary adm-btn-sm" disabled={busy !== null} onClick={() => patch({ order }, "Photo order saved")}>
                Save order
              </button>
            </div>
          )}
        </div>
        <div className="adm-card-body">
          {photos.length === 0 ? (
            <Empty title="No photos yet" icon={<ImagePlus size={20} />}>
              Add the first photo of {ownerName} above.
            </Empty>
          ) : (
            <div className="adm-photo-grid adm-photo-grid-lg">
              {ordered.map((p, i) => (
                <div
                  key={p.id}
                  className={`adm-photo adm-photo-managed ${p.isPrimary ? "is-cover" : ""} ${dragId === p.id ? "is-dragging" : ""}`}
                  draggable
                  onDragStart={() => setDragId(p.id)}
                  onDragEnd={() => setDragId(null)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragId === null || dragId === p.id) return;
                    setOrder((o) => {
                      const from = o.indexOf(dragId);
                      const to = o.indexOf(p.id);
                      const next = [...o];
                      next.splice(from, 1);
                      next.splice(to, 0, dragId);
                      return next;
                    });
                  }}
                >
                  <SmartImage sources={[p.thumbnailUrl, p.url]} alt={p.altText || p.caption || ownerName} width={400} />
                  <div className="adm-photo-badges">
                    <span className="adm-badge">{i + 1}</span>
                    {p.isPrimary && (
                      <span className="adm-badge brand">
                        <Star size={11} /> Cover
                      </span>
                    )}
                    {p.isVerified && (
                      <span className="adm-badge ok">
                        <BadgeCheck size={11} /> Verified
                      </span>
                    )}
                    {p.sourceType && <span className="adm-badge">{SOURCE_LABELS[p.sourceType] || p.sourceType}</span>}
                  </div>
                  <span className="adm-photo-grip" aria-hidden="true">
                    <GripVertical size={14} />
                  </span>
                  <div className="adm-photo-actions is-visible">
                    <div style={{ display: "flex", gap: 4 }}>
                      <button className="adm-btn adm-btn-sm adm-icon-btn" onClick={() => move(p.id, -1)} disabled={i === 0} aria-label="Move earlier">
                        <ArrowLeft size={13} />
                      </button>
                      <button className="adm-btn adm-btn-sm adm-icon-btn" onClick={() => move(p.id, 1)} disabled={i === ordered.length - 1} aria-label="Move later">
                        <ArrowRight size={13} />
                      </button>
                    </div>
                    <div style={{ display: "flex", gap: 4 }}>
                      {!p.isPrimary && (
                        <button className="adm-btn adm-btn-sm adm-icon-btn" disabled={busy === p.id} onClick={() => patch({ imageId: p.id, cover: true }, "Cover photo updated", p.id)} title="Make cover">
                          <Star size={13} />
                        </button>
                      )}
                      <button className="adm-btn adm-btn-sm adm-icon-btn" onClick={() => setEditing(p)} title="Edit details">
                        <Pencil size={13} />
                      </button>
                      <a className="adm-btn adm-btn-sm adm-icon-btn" href={p.url} target="_blank" rel="noopener noreferrer" title="Open original">
                        <ExternalLink size={13} />
                      </a>
                      <button className="adm-btn adm-btn-sm adm-icon-btn adm-btn-bad" onClick={() => setRemoving(p)} title="Remove">
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                  {(p.caption || p.attribution) && <div className="adm-photo-caption">{p.caption || p.attribution}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {editing && (
        <PhotoEditor
          photo={editing}
          supportsVerification={supportsVerification}
          busy={busy === editing.id}
          onCancel={() => setEditing(null)}
          onSave={async (body) => {
            if (await patch({ imageId: editing.id, ...body }, "Photo details saved", editing.id)) setEditing(null);
          }}
        />
      )}

      <ConfirmDialog
        open={removing !== null}
        title="Remove this photo?"
        tone="bad"
        confirmLabel="Remove"
        busy={busy !== null}
        onCancel={() => setRemoving(null)}
        onConfirm={() => removing && remove(removing)}
      >
        {removing?.isPrimary ? "This is the cover photo — the next photo will become the cover. " : ""}Uploaded files are deleted from storage when nothing else uses them.
      </ConfirmDialog>
    </div>
  );
}

function PhotoEditor({
  photo,
  supportsVerification,
  busy,
  onCancel,
  onSave,
}: {
  photo: ManagedPhoto;
  supportsVerification: boolean;
  busy: boolean;
  onCancel: () => void;
  onSave: (body: Record<string, unknown>) => void;
}) {
  const [f, setF] = useState({
    title: photo.title || "",
    caption: photo.caption || "",
    altText: photo.altText || "",
    description: photo.description || "",
    attribution: photo.attribution || "",
    sourceType: photo.sourceType || "OTHER",
    sourceUrl: photo.sourceUrl || "",
    isVerified: Boolean(photo.isVerified),
  });
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  return (
    <div className="adm-modal-backdrop" onClick={onCancel}>
      <div className="adm-modal adm-modal-wide" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h3 className="adm-modal-title">Photo details</h3>
        <div className="adm-modal-body">
          <div className="adm-photo-edit">
            <div className="adm-photo" style={{ aspectRatio: "4/3" }}>
              <SmartImage sources={[photo.thumbnailUrl, photo.url]} alt={f.altText || "Photo"} width={500} />
            </div>
            <div className="adm-stack" style={{ gap: 10 }}>
              {supportsVerification && (
                <Field label="Title" optional>
                  <input className="adm-input" value={f.title} onChange={(e) => set("title", e.target.value)} />
                </Field>
              )}
              <Field label="Caption" optional>
                <input className="adm-input" value={f.caption} onChange={(e) => set("caption", e.target.value)} />
              </Field>
              <Field label="Alt text" hint="Describe the image for screen readers">
                <input className="adm-input" value={f.altText} onChange={(e) => set("altText", e.target.value)} />
              </Field>
            </div>
          </div>
          <div className="adm-stack" style={{ gap: 10, marginTop: 12 }}>
            {supportsVerification && (
              <Field label="Description" optional>
                <textarea className="adm-textarea" rows={2} value={f.description} onChange={(e) => set("description", e.target.value)} />
              </Field>
            )}
            <div className="adm-grid-2">
              <Field label="Source">
                <select className="adm-select" value={f.sourceType} onChange={(e) => set("sourceType", e.target.value)}>
                  {SOURCE_TYPES.map((s) => (
                    <option key={s} value={s}>
                      {SOURCE_LABELS[s]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Attribution" optional>
                <input className="adm-input" value={f.attribution} onChange={(e) => set("attribution", e.target.value)} />
              </Field>
            </div>
            <Field label="Original URL" optional>
              <div className="adm-input-icon">
                <Link2 size={14} />
                <input className="adm-input" value={f.sourceUrl} onChange={(e) => set("sourceUrl", e.target.value)} placeholder="https://…" />
              </div>
            </Field>
            {supportsVerification && (
              <label className="adm-check">
                <input type="checkbox" checked={f.isVerified} onChange={(e) => set("isVerified", e.target.checked)} /> Verified — shows this place and may be used
              </label>
            )}
          </div>
        </div>
        <div className="adm-modal-actions">
          <button className="adm-btn" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button
            className="adm-btn adm-btn-primary"
            disabled={busy}
            onClick={() =>
              onSave({
                ...(supportsVerification ? { title: f.title, description: f.description, isVerified: f.isVerified } : {}),
                caption: f.caption,
                altText: f.altText,
                attribution: f.attribution,
                sourceType: f.sourceType,
                sourceUrl: f.sourceUrl,
              })
            }
          >
            {busy && <Spinner size={14} />} Save
          </button>
        </div>
      </div>
    </div>
  );
}
