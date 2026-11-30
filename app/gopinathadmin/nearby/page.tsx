"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Navigation, RefreshCw } from "lucide-react";
import { api, ConfirmDialog, Empty, Loading, Spinner, timeAgo, useToast } from "@/components/admin/ui";
import { useAdmin } from "@/components/admin/AdminContext";

interface Row {
  id: number;
  name: string;
  lastNearbySyncAt: string | null;
  destination: { name: string };
  _count: { nearbyFrom: number };
}

export default function NearbyPage() {
  const toast = useToast();
  const { can } = useAdmin();
  const [data, setData] = useState<{ spots: Row[]; totals: { live: number; withoutNearby: number; manual: number; excluded: number } } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<NonNullable<typeof data>>("/api/admin/nearby")
      .then(setData)
      .catch((e) => toast(e.message, "bad"));
  }, [toast]);

  async function recalc() {
    setBusy(true);
    try {
      await api("/api/admin/nearby", { method: "POST" });
      toast("Recalculating in the background — refresh this page in a minute");
      setConfirm(false);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="adm-page" style={{ maxWidth: 1000 }}>
      <div className="adm-page-head">
        <div>
          <h1 className="adm-h1">Nearby places</h1>
          <p className="adm-sub">Nearby attractions are worked out from coordinates — no external API calls. Fine-tune individual links on each spot&apos;s Nearby tab.</p>
        </div>
        {can("content.edit") && (
          <button className="adm-btn adm-btn-primary" onClick={() => setConfirm(true)}>
            <RefreshCw size={15} /> Recalculate all
          </button>
        )}
      </div>
      {!data ? (
        <Loading />
      ) : (
        <>
          <div className="adm-kpis">
            <div className="adm-kpi">
              <div className="adm-kpi-top">Live spots</div>
              <div className="adm-kpi-value">{data.totals.live}</div>
            </div>
            <div className="adm-kpi">
              <div className="adm-kpi-top">Without nearby places</div>
              <div className="adm-kpi-value">{data.totals.withoutNearby}</div>
            </div>
            <div className="adm-kpi">
              <div className="adm-kpi-top">Manual links</div>
              <div className="adm-kpi-value">{data.totals.manual}</div>
            </div>
            <div className="adm-kpi">
              <div className="adm-kpi-top">Removed links</div>
              <div className="adm-kpi-value">{data.totals.excluded}</div>
            </div>
          </div>
          <div className="adm-card">
            <div className="adm-card-head">
              <h2 className="adm-h2">Spots with the fewest nearby places</h2>
            </div>
            {data.spots.length === 0 ? (
              <Empty title="No live spots" icon={<Navigation size={20} />} />
            ) : (
              <div className="adm-table-wrap">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>Spot</th>
                      <th className="num">Nearby</th>
                      <th>Last calculated</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.spots.map((s) => (
                      <tr key={s.id}>
                        <td>
                          <Link href={`/gopinathadmin/spots/${s.id}?tab=nearby`} className="adm-row-title">
                            {s.name}
                          </Link>
                          <div className="adm-row-sub">{s.destination.name}</div>
                        </td>
                        <td className="num">{s._count.nearbyFrom === 0 ? <span className="adm-badge warn">0</span> : s._count.nearbyFrom}</td>
                        <td className="adm-muted">{timeAgo(s.lastNearbySyncAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
      <ConfirmDialog open={confirm} title="Recalculate nearby places for every live spot?" confirmLabel="Recalculate" busy={busy} onCancel={() => setConfirm(false)} onConfirm={recalc}>
        {busy ? <Spinner /> : null} Free — it only uses stored coordinates. Manual links and removals are kept.
      </ConfirmDialog>
    </div>
  );
}
