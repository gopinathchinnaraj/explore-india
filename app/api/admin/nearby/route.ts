// GET  /api/admin/nearby — live spots with the fewest nearby links (to review)
// POST /api/admin/nearby — recalculate nearby places for every live spot (coordinate math only, runs in background)
// Admin-only

import { after } from "next/server";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { computeNearbyForSpots } from "@/lib/services/spotService";
import { refreshCompleteness } from "@/lib/admin/quality";
import { logActivity } from "@/lib/admin/activity";
import { json, serverError } from "@/lib/admin/http";

export async function GET() {
  const guard = await requireAdminApi();
  if (!guard.authorized) return guard.response;
  try {
    const spots = await prisma.spot.findMany({
      where: { status: "APPROVED", isActive: true },
      select: {
        id: true,
        name: true,
        lastNearbySyncAt: true,
        destination: { select: { name: true } },
        _count: { select: { nearbyFrom: { where: { isExcluded: false } } } },
      },
    });
    const [manual, excluded] = await Promise.all([prisma.spotNearby.count({ where: { isManual: true } }), prisma.spotNearby.count({ where: { isExcluded: true } })]);
    const sorted = spots.sort((a, b) => a._count.nearbyFrom - b._count.nearbyFrom).slice(0, 100);
    return json({ spots: sorted, totals: { live: spots.length, withoutNearby: spots.filter((s) => s._count.nearbyFrom === 0).length, manual, excluded } });
  } catch (error) {
    return serverError("GET /api/admin/nearby", error);
  }
}

export async function POST() {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  await logActivity(guard.actor, "nearby.recalculate_all");
  after(async () => {
    try {
      await computeNearbyForSpots();
      const ids = (await prisma.spot.findMany({ where: { status: "APPROVED" }, select: { id: true } })).map((s) => s.id);
      await refreshCompleteness(ids);
    } catch (err) {
      console.error("[nearby] recalculate all failed:", err);
    }
  });
  return json({ started: true });
}
