"use client";

import { useMemo, useState } from "react";
import { BadgeCheck, Eye, EyeOff, ExternalLink, MessageSquare, PenLine, Plus, RefreshCw, Trash2 } from "lucide-react";
import { ConfirmDialog, Empty, Spinner, Stars, timeAgo, useToast } from "../ui";
import { Field } from "../forms";
import { REVIEW_TYPE_LABELS } from "@/lib/admin/constants";

export interface AdminReview {
  id: number;
  source: string;
  reviewType: string;
  authorName: string | null;
  rating: number | null;
  reviewText: string | null;
  publishedAt: string | null;
  reviewUrl: string | null;
  isVerified: boolean;
  isHidden: boolean;
  hiddenReason: string | null;
  createdById: string | null;
}

export function ReviewTypeBadge({ type }: { type: string }) {
  return <span className={`adm-badge adm-type-${type}`}>{REVIEW_TYPE_LABELS[type] || type}</span>;
}

export default function ReviewsManager({
  spotId,
  reviews,
  canEdit,
  onChanged,
  onFetch,
  fetching,
  canSync,
}: {
  spotId: number;
  reviews: AdminReview[];
  canEdit: boolean;
  onChanged: () => void;
  onFetch: () => void;
  fetching: boolean;
  canSync: boolean;
}) {
  const toast = useToast();
  const [type, setType] = useState("ALL");
  const [rating, setRating] = useState("ALL");
  const [showHidden, setShowHidden] = useState(false);
  const [adding, setAdding] = useState<null | "EDITORIAL" | "EXTERNAL">(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<AdminReview | null>(null);
  const [editing, setEditing] = useState<AdminReview | null>(null);

  const stats = useMemo(() => {
    const real = reviews.filter((r) => !r.isHidden && (r.reviewType === "VISITOR" || r.reviewType === "EXTERNAL"));
    const rated = real.filter((r) => typeof r.rating === "number");
    const dist = [5, 4, 3, 2, 1].map((n) => ({ n, count: rated.filter((r) => Math.round(r.rating!) === n).length }));
    const bySource = Object.entries(
      reviews.reduce<Record<string, number>>((m, r) => ((m[r.source] = (m[r.source] || 0) + 1), m), {})
    );
    return {
      total: reviews.length,
      visible: reviews.filter((r) => !r.isHidden).length,
      hidden: reviews.filter((r) => r.isHidden).length,
      avg: rated.length ? rated.reduce((s, r) => s + r.rating!, 0) / rated.length : null,
      dist,
      bySource,
      maxDist: Math.max(1, ...dist.map((d) => d.count)),
    };
  }, [reviews]);

  const list = reviews.filter(
    (r) =>
      (showHidden || !r.isHidden) &&
      (type === "ALL" || r.reviewType === type) &&
      (rating === "ALL" || (rating === "none" ? r.rating == null : Math.round(r.rating ?? 0) === Number(rating)))
  );

  async function call(method: string, body: Record<string, unknown> | null, success: string, id: number, query = "") {
    setBusy(id);
    try {
      const res = await fetch(`/api/admin/spots/${spotId}/reviews${query}`, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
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

  return (
    <div className="adm-stack">
      <div className="adm-grid-main">
        <div className="adm-card">
          <div className="adm-card-head">
            <div>
              <h2 className="adm-h2">Reviews</h2>
              <div className="adm-row-sub">Editor&apos;s notes and AI summaries are labelled on the site and never counted as visitor reviews.</div>
            </div>
            <div className="adm-toolbar">
              {canEdit && (
                <>
                  <button className="adm-btn adm-btn-sm" onClick={() => setAdding("EDITORIAL")}>
                    <PenLine size={13} /> Editor&apos;s note
                  </button>
                  <button className="adm-btn adm-btn-sm" onClick={() => setAdding("EXTERNAL")}>
                    <Plus size={13} /> External review
                  </button>
                </>
              )}
              {canSync && (
                <button className="adm-btn adm-btn-sm" disabled={fetching} onClick={onFetch}>
                  {fetching ? <Spinner size={13} /> : <RefreshCw size={13} />} Fetch from Google
                </button>
              )}
            </div>
          </div>
          <div className="adm-card-body adm-toolbar" style={{ borderBottom: "1px solid var(--border)", paddingTop: 10, paddingBottom: 10 }}>
            <select className="adm-select" value={type} onChange={(e) => setType(e.target.value)} aria-label="Filter by type">
              <option value="ALL">All types</option>
              {Object.entries(REVIEW_TYPE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select className="adm-select" value={rating} onChange={(e) => setRating(e.target.value)} aria-label="Filter by rating">
              <option value="ALL">Any rating</option>
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {n} star{n > 1 ? "s" : ""}
                </option>
              ))}
              <option value="none">No rating</option>
            </select>
            <label className="adm-check">
              <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} /> Show hidden ({stats.hidden})
            </label>
          </div>
          {list.length === 0 ? (
            <Empty title={reviews.length ? "No reviews match these filters" : "No reviews yet"} icon={<MessageSquare size={20} />}>
              {reviews.length ? null : "Some places legitimately have no reviews — that doesn't make them invalid."}
            </Empty>
          ) : (
            list.map((r) => (
              <div key={r.id} className={`adm-review-row ${r.isHidden ? "is-hidden" : ""}`}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
                    <strong>{r.authorName || "Anonymous"}</strong>
                    <ReviewTypeBadge type={r.reviewType} />
                    <span className="adm-badge">{r.source.replace(/_/g, " ")}</span>
                    {r.isVerified && (
                      <span className="adm-badge ok">
                        <BadgeCheck size={11} /> Verified
                      </span>
                    )}
                    {r.isHidden && <span className="adm-badge bad">Hidden{r.hiddenReason ? ` · ${r.hiddenReason}` : ""}</span>}
                  </div>
                  <div className="adm-row-sub" style={{ marginBottom: 6 }}>
                    <Stars rating={r.rating} /> {r.publishedAt ? `· ${timeAgo(r.publishedAt)}` : ""}
                  </div>
                  <div style={{ color: "var(--text-2)", whiteSpace: "pre-wrap" }}>{r.reviewText || <em className="adm-muted">No text</em>}</div>
                </div>
                {canEdit && (
                  <div className="adm-stack" style={{ gap: 6, alignItems: "flex-end" }}>
                    {r.reviewUrl && (
                      <a className="adm-btn adm-btn-sm adm-btn-ghost" href={r.reviewUrl} target="_blank" rel="noopener noreferrer">
                        <ExternalLink size={13} /> Original
                      </a>
                    )}
                    {!r.isVerified && r.reviewType !== "EDITORIAL" && (
                      <button className="adm-btn adm-btn-sm" disabled={busy === r.id} onClick={() => call("PATCH", { reviewId: r.id, isVerified: true }, "Marked verified", r.id)}>
                        <BadgeCheck size={13} /> Verify
                      </button>
                    )}
                    {r.reviewType === "EDITORIAL" && (
                      <button className="adm-btn adm-btn-sm" onClick={() => setEditing(r)}>
                        <PenLine size={13} /> Edit
                      </button>
                    )}
                    {r.isHidden ? (
                      <button className="adm-btn adm-btn-sm" disabled={busy === r.id} onClick={() => call("PATCH", { reviewId: r.id, isHidden: false }, "Review visible again", r.id)}>
                        <Eye size={13} /> Unhide
                      </button>
                    ) : r.reviewType === "EDITORIAL" || r.reviewType === "AI_SUMMARY" ? (
                      <button className="adm-btn adm-btn-sm adm-btn-bad" onClick={() => setDeleting(r)}>
                        <Trash2 size={13} /> Delete
                      </button>
                    ) : (
                      <button
                        className="adm-btn adm-btn-sm adm-btn-bad"
                        disabled={busy === r.id}
                        onClick={() => {
                          const reason = window.prompt("Why hide this review? (shown to admins only)", "Inappropriate or invalid");
                          if (reason !== null) call("PATCH", { reviewId: r.id, isHidden: true, hiddenReason: reason }, "Review hidden", r.id);
                        }}
                      >
                        <EyeOff size={13} /> Hide
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        <div className="adm-card">
          <div className="adm-card-head">
            <h2 className="adm-h2">Review statistics</h2>
          </div>
          <div className="adm-card-body adm-stack" style={{ gap: 12 }}>
            <dl className="adm-kv">
              <dt>Stored</dt>
              <dd>{stats.total}</dd>
              <dt>Visible</dt>
              <dd>{stats.visible}</dd>
              <dt>Hidden</dt>
              <dd>{stats.hidden}</dd>
              <dt>Average (genuine)</dt>
              <dd>{stats.avg ? stats.avg.toFixed(2) : "—"}</dd>
            </dl>
            <div className="adm-bars">
              {stats.dist.map((d) => (
                <div key={d.n} className="adm-bar-row">
                  <span>{d.n} ★</span>
                  <div className="adm-bar-track">
                    <div className="adm-bar-fill" style={{ width: `${(d.count / stats.maxDist) * 100}%` }} />
                  </div>
                  <span>{d.count}</span>
                </div>
              ))}
            </div>
            <div>
              <div className="adm-label">By source</div>
              {stats.bySource.map(([s, n]) => (
                <div key={s} className="adm-check-row">
                  <span style={{ flex: 1 }}>{s.replace(/_/g, " ")}</span>
                  <strong>{n}</strong>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {adding && <AddReviewModal type={adding} spotId={spotId} onClose={() => setAdding(null)} onSaved={() => (setAdding(null), onChanged())} />}
      {editing && (
        <EditNoteModal
          review={editing}
          busy={busy === editing.id}
          onClose={() => setEditing(null)}
          onSave={async (text) => {
            if (await call("PATCH", { reviewId: editing.id, reviewText: text }, "Note updated", editing.id)) setEditing(null);
          }}
        />
      )}
      <ConfirmDialog
        open={deleting !== null}
        title="Delete this note?"
        tone="bad"
        confirmLabel="Delete"
        busy={busy !== null}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => deleting && (await call("DELETE", null, "Deleted", deleting.id, `?reviewId=${deleting.id}`)) && setDeleting(null)}
      >
        {REVIEW_TYPE_LABELS[deleting?.reviewType || ""]} by {deleting?.authorName} will be permanently removed.
      </ConfirmDialog>
    </div>
  );
}

function AddReviewModal({ type, spotId, onClose, onSaved }: { type: "EDITORIAL" | "EXTERNAL"; spotId: number; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ authorName: type === "EDITORIAL" ? "Explore India editors" : "", source: "", reviewUrl: "", rating: "", reviewText: "", publishedAt: "" });
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));

  async function save() {
    setBusy(true);
    setErrors({});
    const res = await fetch(`/api/admin/spots/${spotId}/reviews`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reviewType: type, ...f, rating: f.rating ? Number(f.rating) : null }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) {
      toast(type === "EDITORIAL" ? "Editor's note added" : "Review recorded — verify it once checked");
      onSaved();
    } else {
      setErrors(data.fields || {});
      toast(data.error || "Could not save", "bad");
    }
  }

  return (
    <div className="adm-modal-backdrop" onClick={onClose}>
      <div className="adm-modal adm-modal-wide" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h3 className="adm-modal-title">{type === "EDITORIAL" ? "Add an editor's note" : "Record an external review"}</h3>
        <div className="adm-modal-body adm-stack" style={{ gap: 10 }}>
          {type === "EDITORIAL" ? (
            <div className="adm-alert">Shown on the site as an editor&apos;s note — clearly separate from visitor reviews, and without a star rating.</div>
          ) : (
            <div className="adm-alert warn">Only record reviews you&apos;re permitted to republish, and link to where it was published.</div>
          )}
          <div className="adm-grid-2">
            <Field label={type === "EDITORIAL" ? "Signed as" : "Reviewer name"} error={errors.authorName} optional={type === "EXTERNAL"}>
              <input className="adm-input" value={f.authorName} onChange={(e) => set("authorName", e.target.value)} />
            </Field>
            {type === "EXTERNAL" && (
              <Field label="Source site" error={errors.source}>
                <input className="adm-input" value={f.source} onChange={(e) => set("source", e.target.value)} placeholder="e.g. TripAdvisor" />
              </Field>
            )}
            {type === "EXTERNAL" && (
              <Field label="Original review URL" error={errors.reviewUrl}>
                <input className="adm-input" value={f.reviewUrl} onChange={(e) => set("reviewUrl", e.target.value)} placeholder="https://" />
              </Field>
            )}
            {type === "EXTERNAL" && (
              <Field label="Rating" optional error={errors.rating}>
                <select className="adm-select" value={f.rating} onChange={(e) => set("rating", e.target.value)}>
                  <option value="">No rating</option>
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      {n} ★
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {type === "EXTERNAL" && (
              <Field label="Review date" optional error={errors.publishedAt}>
                <input className="adm-input" type="date" value={f.publishedAt} onChange={(e) => set("publishedAt", e.target.value)} />
              </Field>
            )}
          </div>
          <Field label={type === "EDITORIAL" ? "Note" : "Review text"} error={errors.reviewText}>
            <textarea className="adm-textarea" rows={5} value={f.reviewText} onChange={(e) => set("reviewText", e.target.value)} />
          </Field>
        </div>
        <div className="adm-modal-actions">
          <button className="adm-btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="adm-btn adm-btn-primary" onClick={save} disabled={busy || !f.reviewText.trim()}>
            {busy && <Spinner size={14} />} Save
          </button>
        </div>
      </div>
    </div>
  );
}

function EditNoteModal({ review, busy, onClose, onSave }: { review: AdminReview; busy: boolean; onClose: () => void; onSave: (t: string) => void }) {
  const [text, setText] = useState(review.reviewText || "");
  return (
    <div className="adm-modal-backdrop" onClick={onClose}>
      <div className="adm-modal adm-modal-wide" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h3 className="adm-modal-title">Edit editor&apos;s note</h3>
        <div className="adm-modal-body">
          <textarea className="adm-textarea" rows={6} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <div className="adm-modal-actions">
          <button className="adm-btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="adm-btn adm-btn-primary" onClick={() => onSave(text)} disabled={busy || !text.trim()}>
            {busy && <Spinner size={14} />} Save
          </button>
        </div>
      </div>
    </div>
  );
}
