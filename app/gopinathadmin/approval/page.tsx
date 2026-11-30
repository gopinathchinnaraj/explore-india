"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, ClipboardCheck, X } from "lucide-react";
import SmartImage from "@/components/common/SmartImage";
import { api, ConfirmDialog, Empty, Loading, StatusBadge, timeAgo, useToast } from "@/components/admin/ui";
import { IssuesList, ScorePill, useCategories } from "@/components/admin/forms";
import ProposalsCard, { type Proposal } from "@/components/admin/spot/ProposalsCard";
import { useAdmin } from "@/components/admin/AdminContext";
import { SOURCE_LABELS } from "@/lib/admin/constants";

type Issue = { field: string; message: string; blocking: boolean };
interface QueueSpot {
  id: number;
  name: string;
  status: string;
  updatedAt: string;
  updatedById: string | null;
  coverImageUrl: string | null;
  discoverySource: string;
  destination: { name: string };
  completeness: number;
  issues: Issue[];
}
interface QueueDest {
  id: number;
  name: string;
  status: string;
  updatedAt: string;
  updatedById: string | null;
  coverImageUrl: string | null;
  state: { name: string };
  issues: Issue[];
}

const VIEWS = [
  ["PENDING_REVIEW", "Pending review"],
  ["DRAFT", "Drafts"],
  ["PENDING_REVIEW,DRAFT", "Both"],
] as const;

export default function ApprovalPage() {
  const toast = useToast();
  const { can } = useAdmin();
  const categories = useCategories();
  const categoryNames = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);
  const [view, setView] = useState<string>("PENDING_REVIEW");
  const [data, setData] = useState<{ spots: QueueSpot[]; destinations: QueueDest[]; proposals: Array<Proposal & { entityName: string | null }> } | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState<number[] | null>(null);
  const [note, setNote] = useState("");
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((v) => v + 1);

  useEffect(() => {
    let ignore = false;
    api<NonNullable<typeof data>>(`/api/admin/approval?status=${view}`)
      .then((d) => !ignore && (setData(d), setSelected(new Set())))
      .catch((e) => toast(e.message, "bad"));
    return () => {
      ignore = true;
    };
  }, [view, version, toast]);

  async function decide(ids: number[], status: "APPROVED" | "REJECTED", extra: Record<string, unknown> = {}) {
    setBusy(true);
    try {
      const r = await api<{ updated: number[]; blocked: Array<{ name: string; issues: Issue[] }> }>("/api/admin/spots", { method: "PATCH", json: { spotIds: ids, status, ...extra } });
      if (r.updated.length) toast(`${r.updated.length} spot${r.updated.length > 1 ? "s" : ""} ${status === "APPROVED" ? "published" : "rejected"}`);
      if (r.blocked.length) toast(`${r.blocked.length} couldn't be published — they're missing required content`, "bad");
      setRejecting(null);
      setNote("");
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    } finally {
      setBusy(false);
    }
  }

  async function decideDestination(id: number, status: "APPROVED" | "REJECTED") {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/destinations/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Failed");
      toast(status === "APPROVED" ? "Destination published" : "Destination rejected");
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    } finally {
      setBusy(false);
    }
  }

  const ready = data?.spots.filter((s) => !s.issues.some((i) => i.blocking)) || [];

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <h1 className="adm-h1">Content approval</h1>
          <p className="adm-sub">Review content before it goes public. Only approved, active content is returned by the public API.</p>
        </div>
        <div className="adm-toolbar">
          {VIEWS.map(([k, l]) => (
            <button key={k} className={`adm-btn adm-btn-sm ${view === k ? "adm-btn-primary" : ""}`} onClick={() => setView(k)}>
              {l}
            </button>
          ))}
        </div>
      </div>

      {!data ? (
        <Loading />
      ) : (
        <div className="adm-stack">
          {data.proposals.length > 0 && (
            <ProposalsCard
              title="Suggested changes to published content"
              proposals={data.proposals.map((p) => ({ ...p, note: [p.entityName, p.note].filter(Boolean).join(" · ") }))}
              canApprove={can("content.approve")}
              onChanged={reload}
              categoryNames={categoryNames}
            />
          )}

          <div className="adm-card">
            <div className="adm-card-head">
              <div>
                <h2 className="adm-h2">Spots ({data.spots.length})</h2>
                <div className="adm-row-sub">{ready.length} ready to publish · {data.spots.length - ready.length} missing required content</div>
              </div>
              {can("content.approve") && ready.length > 0 && (
                <button className="adm-btn adm-btn-sm adm-btn-primary" disabled={busy} onClick={() => decide(ready.map((s) => s.id), "APPROVED")}>
                  <Check size={13} /> Publish all {ready.length} ready
                </button>
              )}
            </div>
            {data.spots.length === 0 ? (
              <Empty title="Nothing waiting" icon={<ClipboardCheck size={20} />}>
                {view === "PENDING_REVIEW" ? "Spots sent for review appear here." : "No drafts."}
              </Empty>
            ) : (
              <div className="adm-list">
                {data.spots.map((s) => {
                  const blocking = s.issues.some((i) => i.blocking);
                  return (
                    <div key={s.id} className="adm-review-row">
                      <div style={{ display: "flex", gap: 12, minWidth: 0 }}>
                        {can("content.approve") && (
                          <label className="adm-check" style={{ alignSelf: "flex-start", marginTop: 4 }}>
                            <input
                              type="checkbox"
                              checked={selected.has(s.id)}
                              onChange={() => setSelected((x) => (x.has(s.id) ? (x.delete(s.id), new Set(x)) : new Set(x.add(s.id))))}
                              aria-label={`Select ${s.name}`}
                            />
                          </label>
                        )}
                        <div className="adm-thumb adm-thumb-lg">
                          <SmartImage sources={[s.coverImageUrl]} alt={s.name} width={200} />
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                            <Link href={`/gopinathadmin/spots/${s.id}`} className="adm-row-title">
                              {s.name}
                            </Link>
                            <StatusBadge status={s.status} />
                            <ScorePill score={s.completeness} />
                          </div>
                          <div className="adm-row-sub" style={{ marginBottom: 6 }}>
                            {s.destination.name} · {SOURCE_LABELS[s.discoverySource] || s.discoverySource} · edited {timeAgo(s.updatedAt)}
                            {s.updatedById ? ` by ${s.updatedById}` : ""}
                          </div>
                          <IssuesList issues={s.issues} />
                        </div>
                      </div>
                      {can("content.approve") && (
                        <div className="adm-stack" style={{ gap: 6 }}>
                          <button className="adm-btn adm-btn-sm adm-btn-primary" disabled={busy || blocking} title={blocking ? "Fix the required items first" : "Publish"} onClick={() => decide([s.id], "APPROVED")}>
                            <Check size={13} /> Approve
                          </button>
                          <button className="adm-btn adm-btn-sm adm-btn-bad" disabled={busy} onClick={() => setRejecting([s.id])}>
                            <X size={13} /> Reject
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {data.destinations.length > 0 && (
            <div className="adm-card">
              <div className="adm-card-head">
                <h2 className="adm-h2">Destinations ({data.destinations.length})</h2>
              </div>
              <div className="adm-list">
                {data.destinations.map((d) => (
                  <div key={d.id} className="adm-review-row">
                    <div style={{ display: "flex", gap: 12, minWidth: 0 }}>
                      <div className="adm-thumb adm-thumb-lg">
                        <SmartImage sources={[d.coverImageUrl]} alt={d.name} width={200} />
                      </div>
                      <div>
                        <Link href={`/gopinathadmin/destinations/${d.id}`} className="adm-row-title">
                          {d.name}
                        </Link>{" "}
                        <StatusBadge status={d.status} />
                        <div className="adm-row-sub" style={{ marginBottom: 6 }}>
                          {d.state.name} · edited {timeAgo(d.updatedAt)}
                        </div>
                        <IssuesList issues={d.issues} />
                      </div>
                    </div>
                    {can("content.approve") && (
                      <div className="adm-stack" style={{ gap: 6 }}>
                        <button className="adm-btn adm-btn-sm adm-btn-primary" disabled={busy || d.issues.some((i) => i.blocking)} onClick={() => decideDestination(d.id, "APPROVED")}>
                          <Check size={13} /> Approve
                        </button>
                        <button className="adm-btn adm-btn-sm adm-btn-bad" disabled={busy} onClick={() => decideDestination(d.id, "REJECTED")}>
                          <X size={13} /> Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {selected.size > 0 && (
        <div className="adm-bulkbar">
          <strong style={{ marginRight: "auto" }}>{selected.size} selected</strong>
          <button className="adm-btn adm-btn-sm" disabled={busy} onClick={() => decide([...selected], "APPROVED")}>
            <Check size={14} /> Approve
          </button>
          <button className="adm-btn adm-btn-sm" disabled={busy} onClick={() => setRejecting([...selected])}>
            <X size={14} /> Reject
          </button>
          <button className="adm-btn adm-btn-sm" onClick={() => setSelected(new Set())}>
            Clear
          </button>
        </div>
      )}

      <ConfirmDialog open={rejecting !== null} title={`Reject ${rejecting?.length || 0} spot${(rejecting?.length || 0) > 1 ? "s" : ""}?`} tone="bad" confirmLabel="Reject" busy={busy} onCancel={() => setRejecting(null)} onConfirm={() => rejecting && decide(rejecting, "REJECTED", { note })}>
        <textarea className="adm-textarea" rows={3} placeholder="Reason (saved in the history so the editor knows what to fix)" value={note} onChange={(e) => setNote(e.target.value)} />
      </ConfirmDialog>
    </div>
  );
}
