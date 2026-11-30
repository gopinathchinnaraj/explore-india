"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ScrollText } from "lucide-react";
import { RequirePermission } from "@/components/admin/AdminContext";
import { api, Empty, formatDateTime, Loading, useToast } from "@/components/admin/ui";

interface Log {
  id: number;
  actorEmail: string | null;
  action: string;
  entityType: string | null;
  entityId: number | null;
  entityName: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
}

const GROUPS = [
  ["", "Everything"],
  ["spot.", "Spots"],
  ["destination.", "Destinations"],
  ["photo.", "Photos"],
  ["video.", "Videos"],
  ["review.", "Reviews"],
  ["proposal.", "Suggestions"],
  ["sync.", "Sync"],
  ["discovery.", "Discovery"],
  ["user.", "Users"],
  ["settings.", "Settings"],
  ["import.", "Import"],
] as const;

function entityHref(l: Log) {
  if (!l.entityId) return null;
  if (l.entityType === "spot") return `/gopinathadmin/spots/${l.entityId}`;
  if (l.entityType === "destination") return `/gopinathadmin/destinations/${l.entityId}`;
  return null;
}

function describe(details: Record<string, unknown> | null) {
  if (!details) return "";
  return Object.entries(details)
    .filter(([, v]) => v !== undefined && v !== null && v !== false && !(Array.isArray(v) && !v.length))
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v)}`)
    .join(" · ");
}

export default function ActivityPageGuarded() {
  return (
    <RequirePermission permission="logs.view">
      <ActivityPage />
    </RequirePermission>
  );
}

function ActivityPage() {
  const toast = useToast();
  const [action, setAction] = useState("");
  const [actor, setActor] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ logs: Log[]; total: number; totalPages: number; actors: string[] } | null>(null);

  useEffect(() => {
    const p = new URLSearchParams({ page: String(page) });
    if (action) p.set("action", action);
    if (actor) p.set("actor", actor);
    let ignore = false;
    api<NonNullable<typeof data>>(`/api/admin/activity?${p}`)
      .then((d) => !ignore && setData(d))
      .catch((e) => toast(e.message, "bad"));
    return () => {
      ignore = true;
    };
  }, [action, actor, page, toast]);

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <h1 className="adm-h1">Activity log</h1>
          <p className="adm-sub">Who did what, and when. Every admin action that changes content, permissions or data is recorded here.</p>
        </div>
      </div>
      <div className="adm-card">
        <div className="adm-toolbar" style={{ padding: 12, borderBottom: "1px solid var(--border)" }}>
          <select className="adm-select" value={action} onChange={(e) => (setAction(e.target.value), setPage(1))}>
            {GROUPS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
          <select className="adm-select" value={actor} onChange={(e) => (setActor(e.target.value), setPage(1))}>
            <option value="">All people</option>
            {data?.actors.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>
        {!data ? (
          <Loading />
        ) : data.logs.length === 0 ? (
          <Empty title="No activity recorded" icon={<ScrollText size={20} />} />
        ) : (
          <div className="adm-table-wrap">
            <table className="adm-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Who</th>
                  <th>Action</th>
                  <th>Record</th>
                  <th className="adm-hide-sm">Details</th>
                </tr>
              </thead>
              <tbody>
                {data.logs.map((l) => {
                  const href = entityHref(l);
                  return (
                    <tr key={l.id}>
                      <td className="adm-muted" style={{ whiteSpace: "nowrap" }}>
                        {formatDateTime(l.createdAt)}
                      </td>
                      <td>{l.actorEmail}</td>
                      <td>
                        <span className="adm-badge">{l.action}</span>
                      </td>
                      <td>
                        {href ? <Link href={href}>{l.entityName || `#${l.entityId}`}</Link> : l.entityName || (l.entityId ? `${l.entityType} #${l.entityId}` : "—")}
                      </td>
                      <td className="adm-hide-sm adm-row-sub" style={{ maxWidth: 380, overflow: "hidden", textOverflow: "ellipsis" }} title={describe(l.details)}>
                        {describe(l.details)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data && (
          <div className="adm-pager">
            <span>
              {data.total.toLocaleString()} entries · page {page} of {data.totalPages}
            </span>
            <div style={{ display: "flex", gap: 6 }}>
              <button className="adm-btn adm-btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Previous
              </button>
              <button className="adm-btn adm-btn-sm" disabled={page >= data.totalPages} onClick={() => setPage(page + 1)}>
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
