"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BadgeCheck, Images, Search, Star } from "lucide-react";
import SmartImage from "@/components/common/SmartImage";
import { api, Empty, Loading, StatusBadge, timeAgo, useToast } from "@/components/admin/ui";
import { useAdmin } from "@/components/admin/AdminContext";
import { SOURCE_LABELS } from "@/lib/admin/constants";

interface Photo {
  id: number;
  imageUrl: string;
  thumbnailUrl: string | null;
  caption: string | null;
  attribution: string | null;
  sourceType: string;
  sourceUrl: string | null;
  isPrimary: boolean;
  isVerified: boolean;
  createdAt: string;
  spot: { id: number; name: string; status: string };
}

const FILTERS = [
  ["all", "All photos"],
  ["unverified", "Unverified"],
  ["unattributed", "No attribution"],
  ["uploaded", "Uploaded"],
] as const;

export default function PhotosPage() {
  const toast = useToast();
  const { can } = useAdmin();
  const [filter, setFilter] = useState("unverified");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ photos: Photo[]; total: number; totalPages: number; counts: { unverified: number; uploaded: number } } | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => (setQ(search.trim()), setPage(1)), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let ignore = false;
    api<NonNullable<typeof data>>(`/api/admin/photos?filter=${filter}&page=${page}&search=${encodeURIComponent(q)}`)
      .then((d) => !ignore && setData(d))
      .catch((e) => toast(e.message, "bad"));
    return () => {
      ignore = true;
    };
  }, [filter, page, q, version, toast]);

  async function verify(p: Photo) {
    try {
      await api(`/api/admin/spots/${p.spot.id}/photos`, { method: "PATCH", json: { imageId: p.id, isVerified: true } });
      toast("Photo verified");
      setVersion((v) => v + 1);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    }
  }

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <h1 className="adm-h1">Photos</h1>
          <p className="adm-sub">Every spot photo in one place. Open a spot to upload, reorder, caption or remove photos.</p>
        </div>
      </div>
      <div className="adm-card">
        <div className="adm-tabs" style={{ padding: "0 10px" }}>
          {FILTERS.map(([k, l]) => (
            <button key={k} className={`adm-tab ${filter === k ? "is-active" : ""}`} onClick={() => (setFilter(k), setPage(1))}>
              {l}
              {k === "unverified" && data && <span className="adm-tab-count">{data.counts.unverified}</span>}
              {k === "uploaded" && data && <span className="adm-tab-count">{data.counts.uploaded}</span>}
            </button>
          ))}
        </div>
        <div className="adm-toolbar" style={{ padding: 12, borderBottom: "1px solid var(--border)" }}>
          <div className="adm-input-icon grow">
            <Search size={15} />
            <input className="adm-input" placeholder="Filter by spot name…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>
        <div className="adm-card-body">
          {!data ? (
            <Loading />
          ) : data.photos.length === 0 ? (
            <Empty title="Nothing here" icon={<Images size={20} />} />
          ) : (
            <div className="adm-photo-grid adm-photo-grid-lg">
              {data.photos.map((p) => (
                <div key={p.id} className="adm-stack" style={{ gap: 6 }}>
                  <Link href={`/gopinathadmin/spots/${p.spot.id}?tab=photos`} className={`adm-photo ${p.isPrimary ? "is-cover" : ""}`}>
                    <SmartImage sources={[p.thumbnailUrl, p.imageUrl]} alt={p.caption || p.spot.name} width={400} />
                    <div className="adm-photo-badges">
                      {p.isPrimary && (
                        <span className="adm-badge brand">
                          <Star size={11} /> Cover
                        </span>
                      )}
                      {p.isVerified && (
                        <span className="adm-badge ok">
                          <BadgeCheck size={11} />
                        </span>
                      )}
                      <span className="adm-badge">{SOURCE_LABELS[p.sourceType] || p.sourceType}</span>
                    </div>
                  </Link>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="adm-row-title" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {p.spot.name}
                      </div>
                      <div className="adm-row-sub" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {p.attribution || "No attribution"} · {timeAgo(p.createdAt)}
                      </div>
                    </div>
                    {!p.isVerified && can("content.edit") && (
                      <button className="adm-btn adm-btn-sm" onClick={() => verify(p)} title="Mark verified">
                        <BadgeCheck size={13} />
                      </button>
                    )}
                  </div>
                  <StatusBadge status={p.spot.status} />
                </div>
              ))}
            </div>
          )}
        </div>
        {data && (
          <div className="adm-pager">
            <span>
              {data.total.toLocaleString()} photos · page {page} of {data.totalPages}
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
