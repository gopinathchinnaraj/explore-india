"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Navigation, Plus, RefreshCw, RotateCcw, Search, X } from "lucide-react";
import SmartImage from "@/components/common/SmartImage";
import { api, Empty, Spinner, StatusBadge, useToast } from "../ui";

export interface AdminNearby {
  distanceKm: string;
  relationshipType: string;
  isManual: boolean;
  isExcluded: boolean;
  spot: { id: number; name: string; rating: number | null; coverImageUrl: string | null; status: string; latitude: number; longitude: number };
}

function km(aLat: number, aLng: number, bLat: number, bLng: number) {
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLng = ((bLng - aLng) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

export default function NearbyManager({
  spot,
  nearby,
  canEdit,
  onChanged,
}: {
  spot: { id: number; latitude: number; longitude: number; status: string };
  nearby: AdminNearby[];
  canEdit: boolean;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Array<{ id: number; name: string; latitude: number; longitude: number; status: string; destination: { name: string } }>>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const linked = nearby.filter((n) => !n.isExcluded);
  const excluded = nearby.filter((n) => n.isExcluded);

  useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(() => {
      api<{ spots: typeof results }>(`/api/admin/spots?search=${encodeURIComponent(q.trim())}&limit=8&sort=name`)
        .then((d) => setResults(d.spots.filter((s) => s.id !== spot.id)))
        .catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q, spot.id]);

  async function call(method: string, path: string, body: unknown, msg: string, key: string) {
    setBusy(key);
    try {
      await api(`/api/admin/spots/${spot.id}/nearby${path}`, { method, json: body ?? undefined });
      toast(msg);
      onChanged();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="adm-grid-main">
      <div className="adm-card">
        <div className="adm-card-head">
          <div>
            <h2 className="adm-h2">Nearby places ({linked.length})</h2>
            <div className="adm-row-sub">Calculated from coordinates — no API calls. Only published spots appear on the site. Manual links and removals survive recalculation.</div>
          </div>
          {canEdit && (
            <button className="adm-btn adm-btn-sm" disabled={busy !== null} onClick={() => call("PUT", "", null, "Nearby places recalculated", "recalc")}>
              {busy === "recalc" ? <Spinner size={13} /> : <RefreshCw size={13} />} Recalculate
            </button>
          )}
        </div>
        {linked.length === 0 ? (
          <Empty title="No nearby places linked" icon={<Navigation size={20} />}>
            {spot.status === "APPROVED" ? "Recalculate, or add one manually." : "Nearby places are linked automatically once this spot is published."}
          </Empty>
        ) : (
          <div className="adm-list">
            {linked.map((n) => (
              <div key={n.spot.id} className="adm-list-item">
                <div className="adm-thumb">
                  <SmartImage sources={[n.spot.coverImageUrl]} alt={n.spot.name} width={160} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Link href={`/gopinathadmin/spots/${n.spot.id}`} className="adm-row-title">
                    {n.spot.name}
                  </Link>
                  <div className="adm-row-sub">
                    {n.distanceKm} km · {n.relationshipType === "WITHIN_DESTINATION" ? "same destination" : "nearby area"}
                    {n.isManual ? " · added manually" : ""}
                  </div>
                </div>
                <StatusBadge status={n.spot.status} />
                {canEdit && (
                  <button className="adm-btn adm-btn-sm adm-btn-ghost adm-icon-btn" disabled={busy !== null} onClick={() => call("DELETE", `?nearbySpotId=${n.spot.id}`, null, "Removed — it won't be added back automatically", `rm${n.spot.id}`)} title="Remove this link">
                    <X size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="adm-stack">
        {canEdit && (
          <div className="adm-card">
            <div className="adm-card-head">
              <h2 className="adm-h2">Add a nearby place</h2>
            </div>
            <div className="adm-card-body adm-stack" style={{ gap: 8 }}>
              <div className="adm-input-icon">
                <Search size={15} />
                <input className="adm-input" placeholder="Search spots by name" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
              {(q.trim().length >= 2 ? results : []).map((r) => {
                const d = km(spot.latitude, spot.longitude, r.latitude, r.longitude);
                const already = linked.some((n) => n.spot.id === r.id);
                return (
                  <div key={r.id} className="adm-check-row">
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="adm-row-title">{r.name}</div>
                      <div className="adm-row-sub">
                        {r.destination.name} · {d.toFixed(1)} km
                      </div>
                    </div>
                    <button className="adm-btn adm-btn-sm" disabled={already || busy !== null} onClick={() => call("POST", "", { nearbySpotId: r.id }, `Linked ${r.name}`, `add${r.id}`)}>
                      {already ? "Linked" : <><Plus size={13} /> Link</>}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        {excluded.length > 0 && (
          <div className="adm-card">
            <div className="adm-card-head">
              <h2 className="adm-h2">Removed links ({excluded.length})</h2>
            </div>
            <div className="adm-list">
              {excluded.map((n) => (
                <div key={n.spot.id} className="adm-list-item">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="adm-row-title">{n.spot.name}</div>
                    <div className="adm-row-sub">{n.distanceKm} km</div>
                  </div>
                  {canEdit && (
                    <button className="adm-btn adm-btn-sm" disabled={busy !== null} onClick={() => call("PATCH", "", { nearbySpotId: n.spot.id, restore: true }, "Restored", `rs${n.spot.id}`)}>
                      <RotateCcw size={13} /> Restore
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
