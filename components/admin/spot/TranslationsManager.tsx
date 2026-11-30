"use client";

import { useEffect, useState } from "react";
import { Bot, Check, Languages, Save, TriangleAlert, Trash2 } from "lucide-react";
import { api, Loading, Spinner, useToast } from "../ui";
import { LANGUAGES } from "@/lib/admin/constants";

interface FieldRow {
  field: string;
  label: string;
  original: string;
  translation: { id: number; value: string; isApproved: boolean; sourceType: string; stale: boolean; updatedBy: string | null } | null;
}

export default function TranslationsManager({ entityType, entityId, canEdit, canApprove }: { entityType: "spot" | "destination"; entityId: number; canEdit: boolean; canApprove: boolean }) {
  const toast = useToast();
  const [lang, setLang] = useState<string>("kn");
  const [rows, setRows] = useState<FieldRow[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const base = `/api/admin/translations?entityType=${entityType}&entityId=${entityId}`;

  useEffect(() => {
    let ignore = false;
    api<{ fields: FieldRow[] }>(`${base}&language=${lang}`)
      .then((d) => {
        if (ignore) return;
        setRows(d.fields);
        setDrafts(Object.fromEntries(d.fields.map((f) => [f.field, f.translation?.value || ""])));
      })
      .catch((e) => toast(e.message, "bad"));
    return () => {
      ignore = true;
    };
  }, [base, lang, version, toast]);

  async function call(method: string, body: Record<string, unknown>, msg: string, key: string) {
    setBusy(key);
    try {
      const d = await api<{ value?: string }>(`/api/admin/translations`, { method, json: { entityType, entityId, language: lang, ...body } });
      toast(msg);
      if (d.value !== undefined && typeof body.field === "string") setDrafts((x) => ({ ...x, [body.field as string]: d.value! }));
      setVersion((v) => v + 1);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="adm-card">
      <div className="adm-card-head">
        <div>
          <h2 className="adm-h2">
            <Languages size={15} style={{ verticalAlign: -2 }} /> Translations
          </h2>
          <div className="adm-row-sub">The English original is never changed. Translations show on the site only once approved, and are flagged when the original changes.</div>
        </div>
        <select className="adm-select" value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Language">
          {LANGUAGES.filter(([c]) => c !== "en").map(([c, n]) => (
            <option key={c} value={c}>
              {n}
            </option>
          ))}
        </select>
      </div>
      {!rows ? (
        <Loading />
      ) : (
        <div className="adm-list">
          {rows.map((r) => (
            <div key={r.field} className="adm-revision">
              <div className="adm-revision-head">
                <div>
                  <strong>{r.label}</strong>
                  <div className="adm-row-sub" style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                    {r.translation ? (
                      <>
                        {r.translation.isApproved ? <span className="adm-badge ok">Approved</span> : <span className="adm-badge warn">Not approved</span>}
                        {r.translation.sourceType === "AI_GENERATED" && <span className="adm-badge adm-type-AI_SUMMARY">AI draft</span>}
                        {r.translation.stale && (
                          <span className="adm-badge bad">
                            <TriangleAlert size={11} /> Original changed since
                          </span>
                        )}
                      </>
                    ) : (
                      "Not translated"
                    )}
                  </div>
                </div>
                {canEdit && r.original && (
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button className="adm-btn adm-btn-sm" disabled={busy !== null} onClick={() => call("POST", { field: r.field, action: "ai" }, "AI draft created — review before approving", `ai${r.field}`)}>
                      {busy === `ai${r.field}` ? <Spinner size={13} /> : <Bot size={13} />} AI draft
                    </button>
                    <button
                      className="adm-btn adm-btn-sm"
                      disabled={busy !== null || !drafts[r.field]?.trim() || drafts[r.field] === (r.translation?.value || "")}
                      onClick={() => call("PUT", { field: r.field, value: drafts[r.field] }, "Translation saved", `s${r.field}`)}
                    >
                      <Save size={13} /> Save
                    </button>
                    {canApprove && r.translation && !r.translation.isApproved && (
                      <button className="adm-btn adm-btn-sm adm-btn-primary" disabled={busy !== null} onClick={() => call("PUT", { field: r.field, value: drafts[r.field], isApproved: true }, "Approved", `a${r.field}`)}>
                        <Check size={13} /> Approve
                      </button>
                    )}
                    {r.translation && (
                      <button className="adm-btn adm-btn-sm adm-btn-bad adm-icon-btn" disabled={busy !== null} onClick={() => call("DELETE", { field: r.field }, "Translation removed", `d${r.field}`)} aria-label="Delete translation">
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                )}
              </div>
              <div className="adm-grid-2">
                <div className="adm-code" style={{ fontFamily: "inherit", fontSize: 13 }}>{r.original || <em className="adm-muted">Original is empty</em>}</div>
                <textarea
                  className="adm-textarea"
                  rows={Math.min(8, Math.max(2, Math.ceil(r.original.length / 70)))}
                  value={drafts[r.field] ?? ""}
                  disabled={!canEdit || !r.original}
                  onChange={(e) => setDrafts((x) => ({ ...x, [r.field]: e.target.value }))}
                  lang={lang}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
