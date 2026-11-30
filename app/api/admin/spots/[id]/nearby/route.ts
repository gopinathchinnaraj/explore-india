// /api/admin/spots/[id]/nearby — manual nearby-place curation (pure coordinate math, no external APIs)
//
// POST   { nearbySpotId }          link a spot manually (kept through recalculation)
// DELETE ?nearbySpotId=            remove an incorrect link (recalculation won't add it back)
// PATCH  { nearbySpotId, restore } undo a removal
// PUT                              recalculate from coordinates

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { computeNearbyForSpots } from "@/lib/services/spotService";
import { haversineMeters, refreshCompleteness } from "@/lib/admin/quality";
import { logActivity } from "@/lib/admin/activity";
import { bad, json, readJson, routeId, serverError } from "@/lib/admin/http";

type Ctx = { params: Promise<{ id: string }> };

async function pair(spotId: number, otherId: number) {
  const [a, b] = await Promise.all([
    prisma.spot.findUnique({ where: { id: spotId }, select: { id: true, name: true, latitude: true, longitude: true, destinationId: true } }),
    prisma.spot.findUnique({ where: { id: otherId }, select: { id: true, name: true, latitude: true, longitude: true, destinationId: true } }),
  ]);
  return { a, b };
}

export async function POST(request: NextRequest, { params }: Ctx) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  const spotId = await routeId(params);
  const body = await readJson(request);
  const otherId = Number(body.nearbySpotId);
  if (!spotId || !Number.isInteger(otherId) || otherId <= 0) return bad("spot and nearbySpotId are required");
  if (spotId === otherId) return bad("A spot can't be nearby itself");
  try {
    const { a, b } = await pair(spotId, otherId);
    if (!a || !b) return bad("Spot not found", 404);
    const distanceMeters = Math.round(haversineMeters(a.latitude, a.longitude, b.latitude, b.longitude));
    await prisma.spotNearby.upsert({
      where: { spotId_nearbySpotId: { spotId, nearbySpotId: otherId } },
      create: { spotId, nearbySpotId: otherId, distanceMeters, isManual: true, relationshipType: a.destinationId === b.destinationId ? "WITHIN_DESTINATION" : "RECOMMENDED" },
      update: { distanceMeters, isManual: true, isExcluded: false },
    });
    await logActivity(guard.actor, "nearby.add", { type: "spot", id: spotId, name: a.name }, { nearby: b.name, distanceMeters });
    await refreshCompleteness([spotId]);
    return json({ success: true, distanceMeters });
  } catch (error) {
    return serverError(`POST /api/admin/spots/${spotId}/nearby`, error);
  }
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  const spotId = await routeId(params);
  const otherId = Number(request.nextUrl.searchParams.get("nearbySpotId"));
  if (!spotId || !Number.isInteger(otherId) || otherId <= 0) return bad("spot and nearbySpotId are required");
  try {
    const { a, b } = await pair(spotId, otherId);
    if (!a || !b) return bad("Spot not found", 404);
    await prisma.spotNearby.upsert({
      where: { spotId_nearbySpotId: { spotId, nearbySpotId: otherId } },
      create: { spotId, nearbySpotId: otherId, distanceMeters: Math.round(haversineMeters(a.latitude, a.longitude, b.latitude, b.longitude)), isExcluded: true },
      update: { isExcluded: true, isManual: false },
    });
    await logActivity(guard.actor, "nearby.remove", { type: "spot", id: spotId, name: a.name }, { nearby: b.name });
    await refreshCompleteness([spotId]);
    return json({ success: true });
  } catch (error) {
    return serverError(`DELETE /api/admin/spots/${spotId}/nearby`, error);
  }
}

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  const spotId = await routeId(params);
  const body = await readJson(request);
  const otherId = Number(body.nearbySpotId);
  if (!spotId || !Number.isInteger(otherId)) return bad("spot and nearbySpotId are required");
  try {
    await prisma.spotNearby.updateMany({ where: { spotId, nearbySpotId: otherId }, data: { isExcluded: false } });
    await computeNearbyForSpots([spotId]);
    await logActivity(guard.actor, "nearby.restore", { type: "spot", id: spotId }, { nearbySpotId: otherId });
    return json({ success: true });
  } catch (error) {
    return serverError(`PATCH /api/admin/spots/${spotId}/nearby`, error);
  }
}

export async function PUT(_request: NextRequest, { params }: Ctx) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  const spotId = await routeId(params);
  if (!spotId) return bad("Invalid spot id");
  try {
    const n = await computeNearbyForSpots([spotId]);
    await refreshCompleteness([spotId]);
    await logActivity(guard.actor, "nearby.recalculate", { type: "spot", id: spotId }, { linked: n });
    return json({ success: true, linked: n });
  } catch (error) {
    return serverError(`PUT /api/admin/spots/${spotId}/nearby`, error);
  }
}
