"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Check, Flag, MapPinPlus, X } from "lucide-react";
import { api, Empty, Loading, Spinner, timeAgo, useToast } from "@/components/admin/ui";
import { Field, useDestinations } from "@/components/admin/forms";
import { DuplicateList } from "@/components/admin/RevisionList";
import { useAdmin } from "@/components/admin/AdminContext";
import { REPORT_TYPES } from "@/lib/admin/constants";

interface Report {
  id: number;
  spotId: number | null;
  destinationId: number | null;
  reportType: string;
  message: string | null;
  status: string;
  adminNote: string | null;
  resolvedBy: string | null;
  createdAt: string;
  spot: { id: number; name: string; slug: string } | null;
  destination: { id: number; name: string; slug: string } | null;
}
interface Submission {
  id: number;
  name: string;
  description: string | null;
  destinationName: string | null;
  latitude: number | null;
  longitude: number | null;
  address: string | null;
  status: string;
  createdSpotId: number | null;
  createdAt: string;
}

const LABEL = Object.fromEntries(REPORT_TYPES);

export default function FeedbackPageWrapper() {
  return (
    <Suspense fallback={<Loading />}>
      <FeedbackPage />
    </Suspense>
  );
}

function FeedbackPage() {
  const toast = useToast();
  const { can } = useAdmin();
  const params = useSearchParams();
  const spotId = params.get("spotId");
  const [status, setStatus] = useState("OPEN");
  const [data, setData] = useState<{ reports: Report[]; submissions: Submission[]; openCounts: { reports: number; submissions: number } } | null>(null);
  const [converting, setConverting] = useState<Submission | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((v) => v + 1);

  useEffect(() => {
    let ignore = false;
    api<NonNullable<typeof data>>(`/api/admin/feedback?status=${status}${spotId ? `&spotId=${spotId}` : ""}`)
      .then((d) => !ignore && setData(d))
      .catch((e) => toast(e.message, "bad"));
    return () => {
      ignore = true;
    };
  }, [status, spotId, version, toast]);

  async function setReport(r: Report, next: string) {
    const note = next === "OPEN" ? "" : window.prompt(next === "RESOLVED" ? "What did you change? (optional)" : "Why dismiss it? (optional)", "") ?? null;
    if (note === null) return;
    setBusy(`r${r.id}`);
    try {
      await api(`/api/admin/feedback/reports/${r.id}`, { method: "PATCH", json: { status: next, adminNote: note } });
      toast(next === "RESOLVED" ? "Marked resolved" : next === "DISMISSED" ? "Dismissed" : "Reopened");
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    } finally {
      setBusy(null);
    }
  }

  async function dismiss(s: Submission) {
    setBusy(`s${s.id}`);
    try {
      await api(`/api/admin/feedback/submissions/${s.id}`, { method: "POST", json: { action: "dismiss" } });
      toast("Suggestion dismissed");
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <h1 className="adm-h1">Visitor feedback</h1>
          <p className="adm-sub">Problems visitors reported and places they suggested. Nothing here changes published content until you act on it.</p>
        </div>
        <div className="adm-toolbar">
          {[
            ["OPEN", "Open"],
            ["RESOLVED", "Resolved"],
            ["DISMISSED", "Dismissed"],
            ["all", "All"],
          ].map(([k, l]) => (
            <button key={k} className={`adm-btn adm-btn-sm ${status === k ? "adm-btn-primary" : ""}`} onClick={() => setStatus(k)}>
              {l}
            </button>
          ))}
        </div>
      </div>
      {spotId && (
        <div className="adm-alert" style={{ marginBottom: 12 }}>
          Showing reports for one spot. <Link href="/gopinathadmin/feedback">Show all</Link>
        </div>
      )}
      {!data ? (
        <Loading />
      ) : (
        <div className="adm-stack">
          <div className="adm-card">
            <div className="adm-card-head">
              <h2 className="adm-h2">
                <Flag size={15} style={{ verticalAlign: -2 }} /> Problem reports ({data.reports.length})
              </h2>
              <span className="adm-row-sub">{data.openCounts.reports} open</span>
            </div>
            {data.reports.length === 0 ? (
              <Empty title="No reports" icon={<Flag size={20} />} />
            ) : (
              <div className="adm-list">
                {data.reports.map((r) => (
                  <div key={r.id} className="adm-review-row">
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 4 }}>
                        <span className="adm-badge warn">{LABEL[r.reportType] || r.reportType}</span>
                        {r.spot ? (
                          <Link href={`/gopinathadmin/spots/${r.spot.id}`} className="adm-row-title">
                            {r.spot.name}
                          </Link>
                        ) : r.destination ? (
                          <Link href={`/gopinathadmin/destinations/${r.destination.id}`} className="adm-row-title">
                            {r.destination.name}
                          </Link>
                        ) : (
                          <span className="adm-muted">Removed place</span>
                        )}
                        <span className="adm-row-sub">{timeAgo(r.createdAt)}</span>
                        {r.status !== "OPEN" && <span className="adm-badge">{r.status.toLowerCase()}</span>}
                      </div>
                      <div style={{ color: "var(--text-2)", whiteSpace: "pre-wrap" }}>{r.message || <em className="adm-muted">No details given</em>}</div>
                      {r.adminNote && <div className="adm-row-sub" style={{ marginTop: 4 }}>Note from {r.resolvedBy}: {r.adminNote}</div>}
                    </div>
                    {can("content.approve") && (
                      <div className="adm-stack" style={{ gap: 6 }}>
                        {r.status === "OPEN" ? (
                          <>
                            <button className="adm-btn adm-btn-sm adm-btn-primary" disabled={busy !== null} onClick={() => setReport(r, "RESOLVED")}>
                              <Check size={13} /> Resolved
                            </button>
                            <button className="adm-btn adm-btn-sm" disabled={busy !== null} onClick={() => setReport(r, "DISMISSED")}>
                              <X size={13} /> Dismiss
                            </button>
                          </>
                        ) : (
                          <button className="adm-btn adm-btn-sm" disabled={busy !== null} onClick={() => setReport(r, "OPEN")}>
                            Reopen
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {!spotId && (
            <div className="adm-card">
              <div className="adm-card-head">
                <h2 className="adm-h2">
                  <MapPinPlus size={15} style={{ verticalAlign: -2 }} /> Suggested places ({data.submissions.length})
                </h2>
                <span className="adm-row-sub">{data.openCounts.submissions} open</span>
              </div>
              {data.submissions.length === 0 ? (
                <Empty title="No suggestions" icon={<MapPinPlus size={20} />} />
              ) : (
                <div className="adm-list">
                  {data.submissions.map((s) => (
                    <div key={s.id} className="adm-review-row">
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 4 }}>
                          <strong>{s.name}</strong>
                          {s.destinationName && <span className="adm-row-sub">near {s.destinationName}</span>}
                          <span className="adm-row-sub">{timeAgo(s.createdAt)}</span>
                          {s.status !== "OPEN" && <span className="adm-badge">{s.status.toLowerCase()}</span>}
                          {s.createdSpotId && <Link href={`/gopinathadmin/spots/${s.createdSpotId}`}>Open draft</Link>}
                        </div>
                        {s.address && <div className="adm-row-sub">{s.address}</div>}
                        {s.latitude != null && s.longitude != null && (
                          <div className="adm-row-sub adm-mono">
                            {s.latitude}, {s.longitude}
                          </div>
                        )}
                        {s.description && <div style={{ color: "var(--text-2)", marginTop: 4, whiteSpace: "pre-wrap" }}>{s.description}</div>}
                      </div>
                      {can("content.edit") && s.status === "OPEN" && (
                        <div className="adm-stack" style={{ gap: 6 }}>
                          <button className="adm-btn adm-btn-sm adm-btn-primary" disabled={busy !== null} onClick={() => setConverting(s)}>
                            Make a draft
                          </button>
                          <button className="adm-btn adm-btn-sm" disabled={busy !== null} onClick={() => dismiss(s)}>
                            {busy === `s${s.id}` ? <Spinner size={13} /> : <X size={13} />} Dismiss
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {converting && <ConvertDialog submission={converting} onClose={() => setConverting(null)} onDone={() => (setConverting(null), reload())} />}
    </div>
  );
}

function ConvertDialog({ submission, onClose, onDone }: { submission: Submission; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const destinations = useDestinations();
  const [f, setF] = useState({ name: submission.name, destinationId: "", latitude: submission.latitude?.toString() || "", longitude: submission.longitude?.toString() || "" });
  const [busy, setBusy] = useState(false);
  const [dups, setDups] = useState<Array<{ id: number; name: string; status: string; destinationName: string; distanceMeters: number | null; reasons: string[]; confidence: number }>>([]);
  const guess = destinations.find((d) => submission.destinationName && d.name.toLowerCase().includes(submission.destinationName.toLowerCase()));

  async function convert(confirmNotDuplicate = false) {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/feedback/submissions/${submission.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "convert", name: f.name, destinationId: Number(f.destinationId || guess?.id), latitude: f.latitude, longitude: f.longitude, confirmNotDuplicate }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.status === 409 && d.duplicates) return setDups(d.duplicates);
      if (!res.ok) throw new Error(d.error || "Failed");
      toast("Draft created — finish it in the spot editor");
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="adm-modal-backdrop" onClick={onClose}>
      <div className="adm-modal adm-modal-wide" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h3 className="adm-modal-title">Turn “{submission.name}” into a draft spot</h3>
        <div className="adm-modal-body adm-stack" style={{ gap: 10 }}>
          {dups.length > 0 && <DuplicateList duplicates={dups} />}
          <Field label="Name">
            <input className="adm-input" value={f.name} onChange={(e) => setF((x) => ({ ...x, name: e.target.value }))} />
          </Field>
          <Field label="Destination">
            <select className="adm-select" value={f.destinationId || guess?.id || ""} onChange={(e) => setF((x) => ({ ...x, destinationId: e.target.value }))}>
              <option value="">Choose…</option>
              {destinations.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="adm-grid-2">
            <Field label="Latitude" hint="You can fix the exact spot on the map afterwards">
              <input className="adm-input adm-mono" value={f.latitude} onChange={(e) => setF((x) => ({ ...x, latitude: e.target.value }))} />
            </Field>
            <Field label="Longitude">
              <input className="adm-input adm-mono" value={f.longitude} onChange={(e) => setF((x) => ({ ...x, longitude: e.target.value }))} />
            </Field>
          </div>
        </div>
        <div className="adm-modal-actions">
          <button className="adm-btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          {dups.length > 0 && (
            <button className="adm-btn" onClick={() => convert(true)} disabled={busy}>
              Different place — create anyway
            </button>
          )}
          <button className="adm-btn adm-btn-primary" onClick={() => convert(false)} disabled={busy || !f.latitude || !f.longitude || !(f.destinationId || guess)}>
            {busy && <Spinner size={14} />} Create draft
          </button>
        </div>
      </div>
    </div>
  );
}
