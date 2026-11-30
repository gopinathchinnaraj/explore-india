"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Eye, EyeOff, PenLine, Plus, Tags, Trash2 } from "lucide-react";
import { api, ConfirmDialog, Empty, Loading, Spinner, useToast } from "@/components/admin/ui";
import { Field, invalidateLookups } from "@/components/admin/forms";
import { useAdmin } from "@/components/admin/AdminContext";

interface Cat {
  id: number;
  name: string;
  slug: string;
  icon: string | null;
  color: string | null;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  _count: { spotCategories: number; destinationCategories: number };
}

export default function CategoriesPage() {
  const toast = useToast();
  const { can } = useAdmin();
  const [cats, setCats] = useState<Cat[] | null>(null);
  const [editing, setEditing] = useState<Cat | "new" | null>(null);
  const [deleting, setDeleting] = useState<Cat | null>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const reload = () => (invalidateLookups(), setVersion((v) => v + 1));

  useEffect(() => {
    api<{ categories: Cat[] }>("/api/admin/categories")
      .then((d) => setCats(d.categories))
      .catch((e) => toast(e.message, "bad"));
  }, [version, toast]);

  async function patch(id: number, body: Record<string, unknown>, msg: string) {
    setBusy(true);
    try {
      await api(`/api/admin/categories/${id}`, { method: "PATCH", json: body });
      toast(msg);
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    } finally {
      setBusy(false);
    }
  }

  async function move(i: number, dir: -1 | 1) {
    if (!cats) return;
    const j = i + dir;
    if (j < 0 || j >= cats.length) return;
    const a = cats[i];
    const b = cats[j];
    setBusy(true);
    try {
      // Normalise orders so swaps are always well defined
      await Promise.all(cats.map((c, k) => (c.sortOrder !== k + 1 ? api(`/api/admin/categories/${c.id}`, { method: "PATCH", json: { sortOrder: k + 1 } }) : null)));
      await api(`/api/admin/categories/${a.id}`, { method: "PATCH", json: { sortOrder: j + 1 } });
      await api(`/api/admin/categories/${b.id}`, { method: "PATCH", json: { sortOrder: i + 1 } });
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    } finally {
      setBusy(false);
    }
  }

  async function remove(c: Cat) {
    setBusy(true);
    try {
      await api(`/api/admin/categories/${c.id}`, { method: "DELETE" });
      toast("Category deleted");
      setDeleting(null);
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="adm-page" style={{ maxWidth: 1000 }}>
      <div className="adm-page-head">
        <div>
          <h1 className="adm-h1">Categories</h1>
          <p className="adm-sub">Shared by destinations and spots. Hidden categories disappear from public filters but stay on existing places.</p>
        </div>
        {can("content.edit") && (
          <button className="adm-btn adm-btn-primary" onClick={() => setEditing("new")}>
            <Plus size={15} /> New category
          </button>
        )}
      </div>
      <div className="adm-card">
        {!cats ? (
          <Loading />
        ) : cats.length === 0 ? (
          <Empty title="No categories" icon={<Tags size={20} />} />
        ) : (
          <div className="adm-table-wrap">
            <table className="adm-table">
              <thead>
                <tr>
                  <th className="shrink">Order</th>
                  <th>Category</th>
                  <th className="num">Spots</th>
                  <th className="num adm-hide-sm">Destinations</th>
                  <th>Visibility</th>
                  <th className="shrink" />
                </tr>
              </thead>
              <tbody>
                {cats.map((c, i) => (
                  <tr key={c.id} style={c.isActive ? undefined : { opacity: 0.6 }}>
                    <td>
                      {can("content.edit") && (
                        <div style={{ display: "flex", gap: 2 }}>
                          <button className="adm-btn adm-btn-sm adm-btn-ghost adm-icon-btn" disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label="Move up">
                            <ArrowUp size={13} />
                          </button>
                          <button className="adm-btn adm-btn-sm adm-btn-ghost adm-icon-btn" disabled={busy || i === cats.length - 1} onClick={() => move(i, 1)} aria-label="Move down">
                            <ArrowDown size={13} />
                          </button>
                        </div>
                      )}
                    </td>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <span style={{ width: 12, height: 12, borderRadius: 4, background: c.color || "var(--border-strong)", flex: "none" }} />
                        <div>
                          <div className="adm-row-title">{c.name}</div>
                          <div className="adm-row-sub adm-mono">
                            {c.slug}
                            {c.icon ? ` · ${c.icon}` : ""}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="num">
                      <Link href={`/gopinathadmin/spots?categoryId=${c.id}`}>{c._count.spotCategories}</Link>
                    </td>
                    <td className="num adm-hide-sm">{c._count.destinationCategories}</td>
                    <td>{c.isActive ? <span className="adm-badge ok">Shown</span> : <span className="adm-badge">Hidden</span>}</td>
                    <td>
                      {can("content.edit") && (
                        <div style={{ display: "flex", gap: 4 }}>
                          <button className="adm-btn adm-btn-sm adm-icon-btn" disabled={busy} onClick={() => patch(c.id, { isActive: !c.isActive }, c.isActive ? "Hidden" : "Shown")} title={c.isActive ? "Hide" : "Show"}>
                            {c.isActive ? <EyeOff size={13} /> : <Eye size={13} />}
                          </button>
                          <button className="adm-btn adm-btn-sm adm-icon-btn" onClick={() => setEditing(c)} title="Edit">
                            <PenLine size={13} />
                          </button>
                          {can("content.archive") && (
                            <button className="adm-btn adm-btn-sm adm-icon-btn adm-btn-bad" onClick={() => setDeleting(c)} title="Delete">
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {editing && <CategoryEditor cat={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => (setEditing(null), reload())} />}
      <ConfirmDialog open={deleting !== null} title={`Delete “${deleting?.name}”?`} tone="bad" confirmLabel="Delete" busy={busy} onCancel={() => setDeleting(null)} onConfirm={() => deleting && remove(deleting)}>
        Only unused categories can be deleted. For a category that&apos;s in use, hide it instead.
      </ConfirmDialog>
    </div>
  );
}

function CategoryEditor({ cat, onClose, onSaved }: { cat: Cat | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ name: cat?.name || "", slug: cat?.slug || "", icon: cat?.icon || "", color: cat?.color || "#0f766e", description: cat?.description || "" });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  async function save() {
    setBusy(true);
    try {
      await api(cat ? `/api/admin/categories/${cat.id}` : "/api/admin/categories", { method: cat ? "PATCH" : "POST", json: { ...f, slug: f.slug || undefined } });
      toast(cat ? "Category updated" : "Category created");
      onSaved();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="adm-modal-backdrop" onClick={onClose}>
      <div className="adm-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h3 className="adm-modal-title">{cat ? "Edit category" : "New category"}</h3>
        <div className="adm-modal-body adm-stack" style={{ gap: 10 }}>
          <Field label="Name">
            <input className="adm-input" value={f.name} onChange={(e) => set("name", e.target.value)} autoFocus />
          </Field>
          <div className="adm-grid-2">
            <Field label="Slug" optional>
              <input className="adm-input adm-mono" value={f.slug} onChange={(e) => set("slug", e.target.value.toLowerCase())} />
            </Field>
            <Field label="Icon" optional hint="Lucide icon name or emoji">
              <input className="adm-input" value={f.icon} onChange={(e) => set("icon", e.target.value)} />
            </Field>
          </div>
          <Field label="Colour" optional>
            <div style={{ display: "flex", gap: 8 }}>
              <input type="color" value={f.color} onChange={(e) => set("color", e.target.value)} style={{ width: 44, height: 36, border: 0, background: "none" }} />
              <input className="adm-input adm-mono" value={f.color} onChange={(e) => set("color", e.target.value)} />
            </div>
          </Field>
          <Field label="Description" optional>
            <textarea className="adm-textarea" rows={2} value={f.description} onChange={(e) => set("description", e.target.value)} />
          </Field>
        </div>
        <div className="adm-modal-actions">
          <button className="adm-btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="adm-btn adm-btn-primary" onClick={save} disabled={busy || !f.name.trim()}>
            {busy && <Spinner size={14} />} Save
          </button>
        </div>
      </div>
    </div>
  );
}
