"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CircleAlert, CircleCheck, Download, FileSpreadsheet, Upload } from "lucide-react";
import { api, Empty, formatDateTime, Spinner, useToast } from "@/components/admin/ui";
import { useAdmin } from "@/components/admin/AdminContext";

type Kind = "spot" | "destination";
interface PreviewRow {
  row: number;
  name: string;
  errors: string[];
  duplicates: Array<{ id: number; name: string; confidence: number; reasons: string[] }>;
  valid: boolean;
}
interface Batch {
  id: number;
  entityType: string;
  fileName: string | null;
  totalRows: number;
  importedRows: number;
  skippedRows: number;
  errorRows: number;
  createdBy: string | null;
  createdAt: string;
}

export default function ImportPage() {
  const toast = useToast();
  const { can } = useAdmin();
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<Kind>("spot");
  const [csv, setCsv] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ rows: PreviewRow[]; missingColumns: string[]; unknownColumns: string[] } | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState<"preview" | "commit" | null>(null);
  const [result, setResult] = useState<{ created: Array<{ row: number; id: number; name: string }>; errors: Array<{ row: number; name: string; error: string }> } | null>(null);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    api<{ batches: Batch[] }>("/api/admin/import")
      .then((d) => setBatches(d.batches))
      .catch(() => {});
  }, [version]);

  async function choose(file: File) {
    if (!/\.csv$/i.test(file.name)) {
      toast("Save the spreadsheet as CSV first (File → Download / Save as → CSV)", "bad");
      return;
    }
    const text = await file.text();
    setCsv(text);
    setFileName(file.name);
    setResult(null);
    setBusy("preview");
    try {
      const p = await api<NonNullable<typeof preview>>("/api/admin/import", { method: "POST", json: { type: kind, csv: text, fileName: file.name, mode: "preview" } });
      setPreview(p);
      // Pre-select valid rows without a likely duplicate
      setSelected(new Set(p.rows.filter((r) => r.valid && r.duplicates.length === 0).map((r) => r.row)));
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not read the file", "bad");
      setPreview(null);
    } finally {
      setBusy(null);
    }
  }

  async function commit() {
    if (!csv || !selected.size) return;
    setBusy("commit");
    try {
      const r = await api<NonNullable<typeof result>>("/api/admin/import", { method: "POST", json: { type: kind, csv, fileName, mode: "commit", rows: [...selected] } });
      setResult(r);
      setPreview(null);
      setCsv(null);
      toast(`${r.created.length} ${kind}${r.created.length === 1 ? "" : "s"} imported as drafts${r.errors.length ? ` · ${r.errors.length} failed` : ""}`, r.errors.length ? "bad" : "ok");
      setVersion((v) => v + 1);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Import failed", "bad");
    } finally {
      setBusy(null);
    }
  }

  const valid = preview?.rows.filter((r) => r.valid) || [];

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <h1 className="adm-h1">Import & export</h1>
          <p className="adm-sub">Add many destinations or spots from a CSV file (save Excel or Google Sheets as CSV). Imported records are drafts — nothing is published automatically.</p>
        </div>
      </div>

      <div className="adm-grid-2" style={{ marginBottom: 16 }}>
        <div className="adm-card">
          <div className="adm-card-head">
            <h2 className="adm-h2">Export</h2>
          </div>
          <div className="adm-card-body adm-stack" style={{ gap: 8 }}>
            <div className="adm-row-sub">Every record with its status, completeness and media counts — for reporting or backup.</div>
            <div className="adm-toolbar">
              <a className="adm-btn" href="/api/admin/export?type=spots">
                <Download size={15} /> All spots (CSV)
              </a>
              <a className="adm-btn" href="/api/admin/export?type=destinations">
                <Download size={15} /> All destinations (CSV)
              </a>
            </div>
          </div>
        </div>
        <div className="adm-card">
          <div className="adm-card-head">
            <h2 className="adm-h2">Templates</h2>
          </div>
          <div className="adm-card-body adm-stack" style={{ gap: 8 }}>
            <div className="adm-row-sub">Start from a template. Destinations, states and categories can be given by name or slug; separate several categories with “;”.</div>
            <div className="adm-toolbar">
              <a className="adm-btn" href="/api/admin/import/template?type=spot">
                <FileSpreadsheet size={15} /> Spot template
              </a>
              <a className="adm-btn" href="/api/admin/import/template?type=destination">
                <FileSpreadsheet size={15} /> Destination template
              </a>
            </div>
          </div>
        </div>
      </div>

      {can("content.edit") && (
        <div className="adm-card" style={{ marginBottom: 16 }}>
          <div className="adm-card-head">
            <h2 className="adm-h2">Import</h2>
            <div className="adm-toolbar">
              <select className="adm-select" value={kind} onChange={(e) => (setKind(e.target.value as Kind), setPreview(null), setCsv(null))}>
                <option value="spot">Spots</option>
                <option value="destination">Destinations</option>
              </select>
              <button className="adm-btn adm-btn-primary" onClick={() => input.current?.click()} disabled={busy !== null}>
                {busy === "preview" ? <Spinner size={14} /> : <Upload size={15} />} Choose CSV…
              </button>
              <input ref={input} type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && choose(e.target.files[0])} onClick={(e) => ((e.target as HTMLInputElement).value = "")} />
            </div>
          </div>
          {preview && (
            <div className="adm-card-body adm-stack" style={{ gap: 10 }}>
              <div className="adm-row-sub">
                <strong>{fileName}</strong> · {preview.rows.length} rows · {valid.length} valid · {preview.rows.length - valid.length} with errors ·{" "}
                {preview.rows.filter((r) => r.duplicates.length).length} possible duplicates
              </div>
              {preview.missingColumns.length > 0 && <div className="adm-alert bad">Missing required columns: {preview.missingColumns.join(", ")}</div>}
              {preview.unknownColumns.length > 0 && <div className="adm-alert warn">Ignored columns: {preview.unknownColumns.join(", ")}</div>}
              <div className="adm-table-wrap" style={{ maxHeight: 460, overflowY: "auto" }}>
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th className="shrink">
                        <input
                          type="checkbox"
                          aria-label="Select all valid"
                          checked={valid.length > 0 && valid.every((r) => selected.has(r.row))}
                          onChange={(e) => setSelected(e.target.checked ? new Set(valid.map((r) => r.row)) : new Set())}
                        />
                      </th>
                      <th className="num">Row</th>
                      <th>Name</th>
                      <th>Check</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.map((r) => (
                      <tr key={r.row}>
                        <td>
                          <input
                            type="checkbox"
                            disabled={!r.valid}
                            checked={selected.has(r.row)}
                            onChange={() => setSelected((s) => (s.has(r.row) ? (s.delete(r.row), new Set(s)) : new Set(s.add(r.row))))}
                            aria-label={`Import row ${r.row}`}
                          />
                        </td>
                        <td className="num adm-muted">{r.row}</td>
                        <td className="adm-row-title">{r.name}</td>
                        <td>
                          {r.errors.map((e) => (
                            <div key={e} className="adm-check-row" style={{ color: "var(--bad)" }}>
                              <CircleAlert size={13} /> {e}
                            </div>
                          ))}
                          {r.duplicates.map((d) => (
                            <div key={d.id} className="adm-check-row" style={{ color: "var(--warn)" }}>
                              <CircleAlert size={13} /> Possible duplicate of{" "}
                              <Link href={`/gopinathadmin/spots/${d.id}`} target="_blank">
                                {d.name}
                              </Link>{" "}
                              ({d.reasons.join(", ")})
                            </div>
                          ))}
                          {r.valid && !r.duplicates.length && (
                            <span className="adm-check-row" style={{ color: "var(--ok)" }}>
                              <CircleCheck size={13} /> Ready
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="adm-toolbar">
                <span className="adm-row-sub" style={{ marginRight: "auto" }}>
                  Rows flagged as possible duplicates are not selected — tick them if they really are different places.
                </span>
                <button className="adm-btn" onClick={() => (setPreview(null), setCsv(null))}>
                  Cancel
                </button>
                <button className="adm-btn adm-btn-primary" disabled={!selected.size || busy !== null} onClick={commit}>
                  {busy === "commit" && <Spinner size={14} />} Import {selected.size} as drafts
                </button>
              </div>
            </div>
          )}
          {result && (
            <div className="adm-card-body adm-stack" style={{ gap: 8 }}>
              <div className="adm-alert">
                <CircleCheck size={16} /> {result.created.length} imported as drafts.{" "}
                <Link href={`/gopinathadmin/${kind === "spot" ? "spots" : "destinations"}?status=DRAFT`}>Review them</Link>
              </div>
              {result.errors.map((e) => (
                <div key={e.row} className="adm-check-row" style={{ color: "var(--bad)" }}>
                  <CircleAlert size={13} /> Row {e.row} ({e.name}): {e.error}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="adm-card">
        <div className="adm-card-head">
          <h2 className="adm-h2">Import history</h2>
        </div>
        {batches.length === 0 ? (
          <Empty title="No imports yet" icon={<FileSpreadsheet size={20} />} />
        ) : (
          <div className="adm-table-wrap">
            <table className="adm-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>File</th>
                  <th>Type</th>
                  <th className="num">Rows</th>
                  <th className="num">Imported</th>
                  <th className="num">Skipped</th>
                  <th className="num">Errors</th>
                  <th>By</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.id}>
                    <td className="adm-muted">{formatDateTime(b.createdAt)}</td>
                    <td>{b.fileName || "—"}</td>
                    <td>{b.entityType}</td>
                    <td className="num">{b.totalRows}</td>
                    <td className="num">{b.importedRows}</td>
                    <td className="num">{b.skippedRows}</td>
                    <td className="num">{b.errorRows ? <span className="adm-badge bad">{b.errorRows}</span> : 0}</td>
                    <td className="adm-muted">{b.createdBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
