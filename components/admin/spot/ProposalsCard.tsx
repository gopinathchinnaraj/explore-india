"use client";

import { useState } from "react";
import { Check, GitPullRequestArrow, X } from "lucide-react";
import { api, Spinner, timeAgo, useToast } from "../ui";
import { SOURCE_LABELS } from "@/lib/admin/constants";

export interface Proposal {
  id: number;
  entityType: string;
  entityId: number;
  field: string;
  currentValue: unknown;
  proposedValue: unknown;
  source: string;
  sourceUrl: string | null;
  note: string | null;
  createdAt: string;
}

const FIELD_LABELS: Record<string, string> = {
  description: "Description",
  shortDescription: "Short description",
  address: "Address",
  categoryIds: "Categories",
  aiReviewSummary: "AI review summary",
  rating: "Rating",
  reviewCount: "Review count",
  name: "Name",
};

function show(v: unknown, categoryNames?: Map<number, string>): string {
  if (v === null || v === undefined || v === "") return "—";
  if (Array.isArray(v)) return v.map((x) => (typeof x === "number" && categoryNames?.get(x)) || String(x)).join(", ");
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

export default function ProposalsCard({
  proposals,
  canApprove,
  onChanged,
  categoryNames,
  title = "Suggested changes",
}: {
  proposals: Proposal[];
  canApprove: boolean;
  onChanged: () => void;
  categoryNames?: Map<number, string>;
  title?: string;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState<number | null>(null);
  if (!proposals.length) return null;

  async function resolve(p: Proposal, action: "accept" | "dismiss") {
    setBusy(p.id);
    try {
      await api(`/api/admin/proposals/${p.id}`, { method: "POST", json: { action } });
      toast(action === "accept" ? `${FIELD_LABELS[p.field] || p.field} updated` : "Suggestion dismissed");
      onChanged();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="adm-card" style={{ borderColor: "var(--violet)" }}>
      <div className="adm-card-head">
        <div>
          <h2 className="adm-h2">
            <GitPullRequestArrow size={15} style={{ verticalAlign: -2 }} /> {title} ({proposals.length})
          </h2>
          <div className="adm-row-sub">Other sources never overwrite approved content — review each suggestion here.</div>
        </div>
      </div>
      <div className="adm-list">
        {proposals.map((p) => (
          <div key={p.id} className="adm-revision">
            <div className="adm-revision-head">
              <div>
                <strong>{FIELD_LABELS[p.field] || p.field}</strong>
                <div className="adm-row-sub">
                  from {SOURCE_LABELS[p.source] || p.source} · {timeAgo(p.createdAt)}
                  {p.note ? ` · ${p.note}` : ""}
                </div>
              </div>
              {canApprove && (
                <div style={{ display: "flex", gap: 6 }}>
                  <button className="adm-btn adm-btn-sm" disabled={busy === p.id} onClick={() => resolve(p, "dismiss")}>
                    <X size={13} /> Dismiss
                  </button>
                  <button className="adm-btn adm-btn-sm adm-btn-primary" disabled={busy === p.id} onClick={() => resolve(p, "accept")}>
                    {busy === p.id ? <Spinner size={13} /> : <Check size={13} />} Accept
                  </button>
                </div>
              )}
            </div>
            <table className="adm-diff">
              <tbody>
                <tr>
                  <th>Current</th>
                  <td className="old" style={{ textDecoration: "none" }}>
                    {show(p.currentValue, categoryNames)}
                  </td>
                </tr>
                <tr>
                  <th>Suggested</th>
                  <td className="new" style={{ whiteSpace: "pre-wrap" }}>
                    {show(p.proposedValue, categoryNames)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </div>
  );
}
