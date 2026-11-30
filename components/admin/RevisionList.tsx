"use client";

import { useState } from "react";
import Link from "next/link";
import { History, RotateCcw, TriangleAlert } from "lucide-react";
import { ConfirmDialog, Empty, formatDateTime, useToast } from "./ui";
import { SOURCE_LABELS } from "@/lib/admin/constants";

export interface Revision {
  id: number;
  previous: Record<string, unknown>;
  next: Record<string, unknown>;
  source: string;
  changeDescription: string | null;
  changedByEmail: string | null;
  restoredFromId: number | null;
  createdAt: string;
}

function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (Array.isArray(v)) return v.length ? v.join(", ") : "—";
  const s = typeof v === "object" ? JSON.stringify(v) : String(v);
  return s.length > 220 ? s.slice(0, 220) + "…" : s;
}

export default function RevisionList({ revisions, canRestore, onRestored }: { revisions: Revision[]; canRestore: boolean; onRestored: () => void }) {
  const toast = useToast();
  const [restoring, setRestoring] = useState<Revision | null>(null);
  const [busy, setBusy] = useState(false);

  async function restore(r: Revision) {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/revisions/${r.id}`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Restore failed");
      toast(data.changed?.length ? `Restored ${data.changed.join(", ")}` : "Already matches that version");
      setRestoring(null);
      onRestored();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Restore failed", "bad");
    } finally {
      setBusy(false);
    }
  }

  if (!revisions.length) return <Empty title="No changes recorded yet" icon={<History size={20} />}>Every edit made in the admin is recorded here with who made it.</Empty>;

  return (
    <>
      <div className="adm-list">
        {revisions.map((r) => {
          const keys = Object.keys(r.next);
          const statusOnly = keys.length === 1 && keys[0] === "status";
          return (
            <div key={r.id} className="adm-revision">
              <div className="adm-revision-head">
                <div>
                  <strong>{r.changeDescription || `Updated ${keys.join(", ")}`}</strong>
                  <div className="adm-row-sub">
                    {r.changedByEmail || "system"} · {formatDateTime(r.createdAt)} · {SOURCE_LABELS[r.source] || r.source}
                    {r.restoredFromId ? ` · restore of #${r.restoredFromId}` : ""}
                  </div>
                </div>
                {canRestore && !statusOnly && (
                  <button className="adm-btn adm-btn-sm" onClick={() => setRestoring(r)}>
                    <RotateCcw size={13} /> Restore previous
                  </button>
                )}
              </div>
              <table className="adm-diff">
                <tbody>
                  {keys.map((k) => (
                    <tr key={k}>
                      <th>{k}</th>
                      <td className="old">{show(r.previous[k])}</td>
                      <td className="new">{show(r.next[k])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>
      <ConfirmDialog
        open={restoring !== null}
        title="Restore the earlier values?"
        confirmLabel="Restore"
        busy={busy}
        onCancel={() => setRestoring(null)}
        onConfirm={() => restoring && restore(restoring)}
      >
        {restoring && `This sets ${Object.keys(restoring.previous).filter((k) => k !== "status").join(", ")} back to what they were before this change. The restore is itself recorded as a new revision.`}
      </ConfirmDialog>
    </>
  );
}

export function DuplicateList({
  duplicates,
  basePath = "/gopinathadmin/spots",
}: {
  duplicates: Array<{ id: number; name: string; status: string; destinationName: string; distanceMeters: number | null; reasons: string[]; confidence: number }>;
  basePath?: string;
}) {
  if (!duplicates.length) return null;
  return (
    <div className="adm-alert warn" style={{ alignItems: "flex-start" }}>
      <TriangleAlert size={16} style={{ marginTop: 2 }} />
      <div style={{ flex: 1 }}>
        <strong>Possible duplicate{duplicates.length > 1 ? "s" : ""} — check before creating another record</strong>
        <ul className="adm-dup-list">
          {duplicates.map((d) => (
            <li key={d.id}>
              <Link href={`${basePath}/${d.id}`} target="_blank">
                {d.name}
              </Link>{" "}
              <span className="adm-row-sub">
                {d.destinationName} · {d.status.toLowerCase().replace("_", " ")} · {d.reasons.join(", ")} · {d.confidence}% match
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
