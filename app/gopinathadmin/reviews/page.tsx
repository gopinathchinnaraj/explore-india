"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BadgeCheck, Eye, EyeOff, MessageSquare, Search } from "lucide-react";
import { api, Empty, Loading, Stars, timeAgo, useToast } from "@/components/admin/ui";
import { ReviewTypeBadge } from "@/components/admin/spot/ReviewsManager";
import { useAdmin } from "@/components/admin/AdminContext";
import { REVIEW_TYPE_LABELS } from "@/lib/admin/constants";

interface Row {
  id: number;
  spotId: number;
  source: string;
  reviewType: string;
  authorName: string | null;
  rating: number | null;
  reviewText: string | null;
  publishedAt: string | null;
  fetchedAt: string;
  isVerified: boolean;
  isHidden: boolean;
  hiddenReason: string | null;
  spot: { id: number; name: string };
}

interface Payload {
  reviews: Row[];
  total: number;
  totalPages: number;
  stats: { byType: Record<string, number>; bySource: Array<{ source: string; count: number }>; byRating: Array<{ rating: number; count: number }>; average: number | null; hidden: number };
}

export default function ReviewsPage() {
  const toast = useToast();
  const { can } = useAdmin();
  const [f, setF] = useState({ type: "", rating: "", source: "", hidden: "", verified: "" });
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Payload | null>(null);
  const [version, setVersion] = useState(0);
  const set = (k: keyof typeof f, v: string) => (setF((x) => ({ ...x, [k]: v })), setPage(1));

  useEffect(() => {
    const t = setTimeout(() => (setQ(search.trim()), setPage(1)), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    const p = new URLSearchParams({ page: String(page) });
    Object.entries(f).forEach(([k, v]) => v && p.set(k, v));
    if (q) p.set("search", q);
    let ignore = false;
    api<Payload>(`/api/admin/reviews?${p}`)
      .then((d) => !ignore && setData(d))
      .catch((e) => toast(e.message, "bad"));
    return () => {
      ignore = true;
    };
  }, [f, q, page, version, toast]);

  async function patch(r: Row, body: Record<string, unknown>, msg: string) {
    try {
      await api(`/api/admin/spots/${r.spotId}/reviews`, { method: "PATCH", json: { reviewId: r.id, ...body } });
      toast(msg);
      setVersion((v) => v + 1);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    }
  }

  const maxRating = Math.max(1, ...(data?.stats.byRating.map((r) => r.count) || [1]));

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <h1 className="adm-h1">Reviews</h1>
          <p className="adm-sub">Moderate reviews across every spot. Visitor, external, editorial and AI content are always kept apart.</p>
        </div>
      </div>
      <div className="adm-grid-main">
        <div className="adm-card">
          <div className="adm-toolbar" style={{ padding: 12, borderBottom: "1px solid var(--border)" }}>
            <div className="adm-input-icon grow">
              <Search size={15} />
              <input className="adm-input" placeholder="Search text or spot…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <select className="adm-select" value={f.type} onChange={(e) => set("type", e.target.value)}>
              <option value="">All types</option>
              {Object.entries(REVIEW_TYPE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select className="adm-select" value={f.rating} onChange={(e) => set("rating", e.target.value)}>
              <option value="">Any rating</option>
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {n} ★
                </option>
              ))}
            </select>
            <select className="adm-select" value={f.source} onChange={(e) => set("source", e.target.value)}>
              <option value="">All sources</option>
              {data?.stats.bySource.map((s) => (
                <option key={s.source} value={s.source}>
                  {s.source.replace(/_/g, " ")}
                </option>
              ))}
            </select>
            <select className="adm-select" value={f.hidden} onChange={(e) => set("hidden", e.target.value)}>
              <option value="">Visible</option>
              <option value="1">Hidden</option>
              <option value="all">Visible + hidden</option>
            </select>
            <label className="adm-check">
              <input type="checkbox" checked={f.verified === "0"} onChange={(e) => set("verified", e.target.checked ? "0" : "")} /> Unverified only
            </label>
          </div>
          {!data ? (
            <Loading />
          ) : data.reviews.length === 0 ? (
            <Empty title="No reviews match" icon={<MessageSquare size={20} />} />
          ) : (
            data.reviews.map((r) => (
              <div key={r.id} className={`adm-review-row ${r.isHidden ? "is-hidden" : ""}`}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 4 }}>
                    <Link href={`/gopinathadmin/spots/${r.spot.id}?tab=reviews`} className="adm-row-title">
                      {r.spot.name}
                    </Link>
                    <ReviewTypeBadge type={r.reviewType} />
                    <span className="adm-badge">{r.source.replace(/_/g, " ")}</span>
                    {r.isVerified && (
                      <span className="adm-badge ok">
                        <BadgeCheck size={11} /> Verified
                      </span>
                    )}
                    {r.isHidden && <span className="adm-badge bad">Hidden{r.hiddenReason ? ` · ${r.hiddenReason}` : ""}</span>}
                  </div>
                  <div className="adm-row-sub" style={{ marginBottom: 4 }}>
                    {r.authorName || "Anonymous"} · <Stars rating={r.rating} /> {r.publishedAt ? `· ${timeAgo(r.publishedAt)}` : ""}
                  </div>
                  <div style={{ color: "var(--text-2)", display: "-webkit-box", WebkitLineClamp: 4, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{r.reviewText}</div>
                </div>
                {can("content.edit") && (
                  <div className="adm-stack" style={{ gap: 6 }}>
                    {!r.isVerified && r.reviewType !== "EDITORIAL" && (
                      <button className="adm-btn adm-btn-sm" onClick={() => patch(r, { isVerified: true }, "Verified")}>
                        <BadgeCheck size={13} /> Verify
                      </button>
                    )}
                    {r.isHidden ? (
                      <button className="adm-btn adm-btn-sm" onClick={() => patch(r, { isHidden: false }, "Visible again")}>
                        <Eye size={13} /> Unhide
                      </button>
                    ) : (
                      <button
                        className="adm-btn adm-btn-sm adm-btn-bad"
                        onClick={() => {
                          const reason = window.prompt("Why hide this review?", "Inappropriate or invalid");
                          if (reason !== null) patch(r, { isHidden: true, hiddenReason: reason }, "Hidden");
                        }}
                      >
                        <EyeOff size={13} /> Hide
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
          {data && (
            <div className="adm-pager">
              <span>
                {data.total.toLocaleString()} reviews · page {page} of {data.totalPages}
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
        {data && (
          <div className="adm-stack">
            <div className="adm-card">
              <div className="adm-card-head">
                <h2 className="adm-h2">Statistics</h2>
              </div>
              <div className="adm-card-body adm-stack" style={{ gap: 12 }}>
                <dl className="adm-kv">
                  <dt>Average rating</dt>
                  <dd>{data.stats.average ? data.stats.average.toFixed(2) : "—"}</dd>
                  <dt>Hidden</dt>
                  <dd>{data.stats.hidden}</dd>
                  {Object.entries(REVIEW_TYPE_LABELS).map(([k, v]) => (
                    <div key={k} style={{ display: "contents" }}>
                      <dt>{v}</dt>
                      <dd>{(data.stats.byType[k] || 0).toLocaleString()}</dd>
                    </div>
                  ))}
                </dl>
                <div className="adm-bars">
                  {data.stats.byRating.map((r) => (
                    <div key={r.rating} className="adm-bar-row">
                      <span>{r.rating} ★</span>
                      <div className="adm-bar-track">
                        <div className="adm-bar-fill" style={{ width: `${(r.count / maxRating) * 100}%` }} />
                      </div>
                      <span>{r.count.toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
