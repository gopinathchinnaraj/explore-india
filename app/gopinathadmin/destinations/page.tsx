"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Download, Map as MapIcon, Plus, Search, Star, TriangleAlert } from "lucide-react";
import SmartImage from "@/components/common/SmartImage";
import { api, Empty, Loading, StatusBadge, timeAgo } from "@/components/admin/ui";
import { useAdmin } from "@/components/admin/AdminContext";

interface Row {
  id: number;
  name: string;
  slug: string;
  status: string;
  isFeatured: boolean;
  shortDescription: string | null;
  region: string | null;
  coverImageUrl: string | null;
  updatedAt: string;
  state: { id: number; name: string } | null;
  district: { id: number; name: string } | null;
  approvedSpots: number;
  _count: { spots: number; images: number };
}

const TABS = [
  ["", "All"],
  ["APPROVED", "Live"],
  ["DRAFT", "Drafts"],
  ["PENDING_REVIEW", "Pending"],
  ["REJECTED", "Rejected"],
  ["ARCHIVED", "Archived"],
] as const;

export default function DestinationsPage() {
  const { can } = useAdmin();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [stateId, setStateId] = useState("");

  useEffect(() => {
    api<{ destinations: Row[]; statusCounts: Record<string, number> }>("/api/admin/destinations")
      .then((d) => {
        setRows(d.destinations);
        setCounts(d.statusCounts);
      })
      .catch((e) => setError(e.message));
  }, []);

  const states = useMemo(() => {
    const m = new Map<number, string>();
    rows?.forEach((r) => r.state && m.set(r.state.id, r.state.name));
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  }, [rows]);

  const list = (rows || []).filter(
    (r) =>
      (!status || r.status === status) &&
      (!stateId || String(r.state?.id) === stateId) &&
      (!q.trim() || `${r.name} ${r.region || ""} ${r.district?.name || ""}`.toLowerCase().includes(q.trim().toLowerCase()))
  );
  const all = Object.values(counts).reduce((a, b) => a + b, 0);

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <h1 className="adm-h1">Destinations</h1>
          <p className="adm-sub">Broad travel areas like Hampi or Coorg. Each holds its individual spots.</p>
        </div>
        <div className="adm-toolbar">
          <a href="/api/admin/export?type=destinations&format=csv" className="adm-btn">
            <Download size={15} /> Export CSV
          </a>
          {can("content.edit") && (
            <Link href="/gopinathadmin/destinations/new" className="adm-btn adm-btn-primary">
              <Plus size={15} /> New destination
            </Link>
          )}
        </div>
      </div>

      <div className="adm-card">
        <div className="adm-tabs" style={{ padding: "0 10px" }}>
          {TABS.map(([k, l]) => (
            <button key={k} className={`adm-tab ${status === k ? "is-active" : ""}`} onClick={() => setStatus(k)}>
              {l}
              <span className="adm-tab-count">{k ? counts[k] || 0 : all}</span>
            </button>
          ))}
        </div>
        <div className="adm-toolbar" style={{ padding: 12, borderBottom: "1px solid var(--border)" }}>
          <div className="adm-input-icon grow">
            <Search size={15} />
            <input className="adm-input" placeholder="Search destinations…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="adm-select" value={stateId} onChange={(e) => setStateId(e.target.value)}>
            <option value="">All states</option>
            {states.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
        {error && (
          <div className="adm-alert bad" style={{ margin: 12 }}>
            <TriangleAlert size={16} /> {error}
          </div>
        )}
        {!rows ? (
          <Loading />
        ) : list.length === 0 ? (
          <Empty title="No destinations match" icon={<MapIcon size={20} />} />
        ) : (
          <div className="adm-table-wrap">
            <table className="adm-table">
              <thead>
                <tr>
                  <th>Destination</th>
                  <th className="adm-hide-sm">State</th>
                  <th className="num">Spots (live / all)</th>
                  <th className="adm-hide-sm num">Photos</th>
                  <th className="adm-hide-sm">Updated</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {list.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <div style={{ display: "flex", gap: 12, alignItems: "center", minWidth: 220 }}>
                        <div className="adm-thumb adm-thumb-lg">
                          <SmartImage sources={[d.coverImageUrl]} alt={d.name} width={200} />
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <Link href={`/gopinathadmin/destinations/${d.id}`} className="adm-row-title">
                            {d.name}
                          </Link>
                          {d.isFeatured && (
                            <span className="adm-badge violet" style={{ marginLeft: 6 }}>
                              <Star size={10} /> Featured
                            </span>
                          )}
                          <div className="adm-row-sub" style={{ maxWidth: 380, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {[d.district?.name, d.region].filter(Boolean).join(" · ") || d.shortDescription || "—"}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="adm-hide-sm">{d.state?.name}</td>
                    <td className="num">
                      <Link href={`/gopinathadmin/spots?destinationId=${d.id}`}>
                        <strong>{d.approvedSpots}</strong> / {d._count.spots}
                      </Link>
                    </td>
                    <td className="adm-hide-sm num">{d._count.images}</td>
                    <td className="adm-hide-sm adm-muted">{timeAgo(d.updatedAt)}</td>
                    <td>
                      <StatusBadge status={d.status} />
                    </td>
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
