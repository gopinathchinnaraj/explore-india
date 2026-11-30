"use client";

import { useState } from "react";
import { BookOpen, ExternalLink, PenLine, Plus, Trash2 } from "lucide-react";
import { api, ConfirmDialog, Empty, Spinner, timeAgo, useToast } from "../ui";
import { Field } from "../forms";
import { FACT_LABELS, FACT_TYPES, SOURCE_LABELS } from "@/lib/admin/constants";

export interface AdminFact {
  id: number;
  factType: string;
  title: string | null;
  content: string;
  source: string | null;
  sourceUrl: string | null;
  updatedAt: string;
}

export default function FactsManager({ spotId, facts, canEdit, onChanged }: { spotId: number; facts: AdminFact[]; canEdit: boolean; onChanged: () => void }) {
  const toast = useToast();
  const [editing, setEditing] = useState<AdminFact | "new" | null>(null);
  const [deleting, setDeleting] = useState<AdminFact | null>(null);
  const [busy, setBusy] = useState(false);

  async function remove(f: AdminFact) {
    setBusy(true);
    try {
      await api(`/api/admin/spots/${spotId}/facts?factId=${f.id}`, { method: "DELETE" });
      toast("Removed");
      setDeleting(null);
      onChanged();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="adm-card">
      <div className="adm-card-head">
        <div>
          <h2 className="adm-h2">Important facts & travel information</h2>
          <div className="adm-row-sub">History, tips, safety notes and practical details — each with where it came from.</div>
        </div>
        {canEdit && (
          <button className="adm-btn adm-btn-sm adm-btn-primary" onClick={() => setEditing("new")}>
            <Plus size={13} /> Add
          </button>
        )}
      </div>
      {facts.length === 0 ? (
        <Empty title="No facts recorded" icon={<BookOpen size={20} />} />
      ) : (
        <div className="adm-list">
          {facts.map((f) => (
            <div key={f.id} className="adm-review-row">
              <div style={{ minWidth: 0 }}>
                <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginBottom: 4 }}>
                  <span className={`adm-badge ${f.factType.startsWith("ai_") ? "adm-type-AI_SUMMARY" : ""}`}>{FACT_LABELS[f.factType] || f.factType}</span>
                  {f.title && <strong>{f.title}</strong>}
                </div>
                <div style={{ whiteSpace: "pre-wrap", color: "var(--text-2)" }}>{f.content}</div>
                <div className="adm-row-sub" style={{ marginTop: 4 }}>
                  Source: {SOURCE_LABELS[f.source || ""] || f.source || "—"} · updated {timeAgo(f.updatedAt)}
                  {f.sourceUrl && (
                    <>
                      {" · "}
                      <a href={f.sourceUrl} target="_blank" rel="noopener noreferrer">
                        link <ExternalLink size={11} />
                      </a>
                    </>
                  )}
                </div>
              </div>
              {canEdit && (
                <div style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
                  <button className="adm-btn adm-btn-sm adm-icon-btn" onClick={() => setEditing(f)} aria-label="Edit">
                    <PenLine size={13} />
                  </button>
                  <button className="adm-btn adm-btn-sm adm-icon-btn adm-btn-bad" onClick={() => setDeleting(f)} aria-label="Delete">
                    <Trash2 size={13} />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {editing && <FactEditor spotId={spotId} fact={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => (setEditing(null), onChanged())} />}
      <ConfirmDialog open={deleting !== null} title="Delete this fact?" tone="bad" confirmLabel="Delete" busy={busy} onCancel={() => setDeleting(null)} onConfirm={() => deleting && remove(deleting)}>
        {deleting?.title || FACT_LABELS[deleting?.factType || ""]} will be permanently removed.
      </ConfirmDialog>
    </div>
  );
}

function FactEditor({ spotId, fact, onClose, onSaved }: { spotId: number; fact: AdminFact | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({
    factType: fact?.factType || "important_fact",
    title: fact?.title || "",
    content: fact?.content || "",
    source: fact?.source || "MANUAL",
    sourceUrl: fact?.sourceUrl || "",
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));

  async function save() {
    setBusy(true);
    try {
      await api(`/api/admin/spots/${spotId}/facts`, { method: fact ? "PATCH" : "POST", json: fact ? { factId: fact.id, ...f } : f });
      toast("Saved");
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
        <h3 className="adm-modal-title">{fact ? "Edit" : "Add"} fact</h3>
        <div className="adm-modal-body adm-stack" style={{ gap: 10 }}>
          <div className="adm-grid-2">
            <Field label="Type">
              <select className="adm-select" value={f.factType} onChange={(e) => set("factType", e.target.value)} disabled={Boolean(fact)}>
                {FACT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {FACT_LABELS[t]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Title" optional>
              <input className="adm-input" value={f.title} onChange={(e) => set("title", e.target.value)} />
            </Field>
          </div>
          <Field label="Content">
            <textarea className="adm-textarea" rows={5} value={f.content} onChange={(e) => set("content", e.target.value)} />
          </Field>
          <div className="adm-grid-2">
            <Field label="Source">
              <select className="adm-select" value={f.source} onChange={(e) => set("source", e.target.value)}>
                {["MANUAL", "OTHER", "USER_SUBMITTED"].map((s) => (
                  <option key={s} value={s}>
                    {SOURCE_LABELS[s]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Source URL" optional>
              <input className="adm-input" value={f.sourceUrl} onChange={(e) => set("sourceUrl", e.target.value)} placeholder="https://" />
            </Field>
          </div>
        </div>
        <div className="adm-modal-actions">
          <button className="adm-btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="adm-btn adm-btn-primary" onClick={save} disabled={busy || !f.content.trim()}>
            {busy && <Spinner size={14} />} Save
          </button>
        </div>
      </div>
    </div>
  );
}
