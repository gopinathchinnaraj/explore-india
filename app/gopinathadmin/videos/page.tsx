"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Play, Search, Star, Video } from "lucide-react";
import SmartImage from "@/components/common/SmartImage";
import { api, compact, Empty, Loading, useToast } from "@/components/admin/ui";
import { SOURCE_LABELS, VIDEO_TYPES } from "@/lib/admin/constants";

interface Row {
  id: number;
  videoId: string;
  title: string;
  channelName: string | null;
  thumbnailUrl: string | null;
  contentType: string;
  viewCount: number | null;
  isFeatured: boolean;
  sourceType: string;
  spot: { id: number; name: string };
}

export default function VideosPage() {
  const toast = useToast();
  const [category, setCategory] = useState("");
  const [featured, setFeatured] = useState(false);
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ videos: Row[]; total: number; totalPages: number; byCategory: Record<string, number>; spotsWithout: number } | null>(null);

  useEffect(() => {
    const t = setTimeout(() => (setQ(search.trim()), setPage(1)), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    const p = new URLSearchParams({ page: String(page) });
    if (category) p.set("category", category);
    if (featured) p.set("featured", "1");
    if (q) p.set("search", q);
    let ignore = false;
    api<NonNullable<typeof data>>(`/api/admin/videos?${p}`)
      .then((d) => !ignore && setData(d))
      .catch((e) => toast(e.message, "bad"));
    return () => {
      ignore = true;
    };
  }, [category, featured, q, page, toast]);

  const labels = Object.fromEntries(VIDEO_TYPES);

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <h1 className="adm-h1">Videos</h1>
          <p className="adm-sub">
            YouTube videos across all spots. Open a spot to add, feature, reorder or remove videos.
            {data ? ` ${data.spotsWithout} live spots have no videos — that's fine for some places.` : ""}
          </p>
        </div>
      </div>
      <div className="adm-card">
        <div className="adm-tabs" style={{ padding: "0 10px" }}>
          <button className={`adm-tab ${category === "" ? "is-active" : ""}`} onClick={() => (setCategory(""), setPage(1))}>
            All
          </button>
          {VIDEO_TYPES.map(([k, l]) => (
            <button key={k} className={`adm-tab ${category === k ? "is-active" : ""}`} onClick={() => (setCategory(k), setPage(1))}>
              {l}
              <span className="adm-tab-count">{data?.byCategory[k] || 0}</span>
            </button>
          ))}
        </div>
        <div className="adm-toolbar" style={{ padding: 12, borderBottom: "1px solid var(--border)" }}>
          <div className="adm-input-icon grow">
            <Search size={15} />
            <input className="adm-input" placeholder="Search title or spot…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <label className="adm-check">
            <input type="checkbox" checked={featured} onChange={(e) => (setFeatured(e.target.checked), setPage(1))} /> Featured only
          </label>
        </div>
        <div className="adm-card-body">
          {!data ? (
            <Loading />
          ) : data.videos.length === 0 ? (
            <Empty title="No videos match" icon={<Video size={20} />} />
          ) : (
            <div className="adm-video-grid">
              {data.videos.map((v) => (
                <Link key={v.id} href={`/gopinathadmin/spots/${v.spot.id}?tab=videos`} className="adm-video">
                  <div className="adm-video-thumb" style={{ position: "relative" }}>
                    <SmartImage sources={[v.thumbnailUrl, `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`]} alt={v.title} fallback={<Play size={22} />} />
                    <div className="adm-photo-badges">
                      {v.isFeatured && (
                        <span className="adm-badge brand">
                          <Star size={11} /> Featured
                        </span>
                      )}
                      <span className="adm-badge">{labels[v.contentType] || v.contentType}</span>
                    </div>
                  </div>
                  <div className="adm-video-body">
                    <div className="adm-video-title">{v.title}</div>
                    <div className="adm-row-sub" style={{ marginTop: 3 }}>
                      {v.spot.name} · {v.channelName} {v.viewCount ? `· ${compact(v.viewCount)} views` : ""} · {SOURCE_LABELS[v.sourceType] || v.sourceType}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
        {data && (
          <div className="adm-pager">
            <span>
              {data.total.toLocaleString()} videos · page {page} of {data.totalPages}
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
