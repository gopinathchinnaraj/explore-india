// GET  /api/admin/destinations?q=&status=&stateId=&featured=  — all destinations (pickers, list page)
// POST /api/admin/destinations                                 — create a destination (saved as a draft)
// Admin-only

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { Prisma } from "@prisma/client";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { createDestination } from "@/lib/admin/destinationAdmin";
import { invalid, json, readJson, serverError } from "@/lib/admin/http";

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi();
  if (!guard.authorized) return guard.response;

  const p = request.nextUrl.searchParams;
  const q = p.get("q")?.trim();
  const status = p.get("status") || undefined;
  const stateId = Number(p.get("stateId")) || undefined;
  const featured = p.get("featured") === "1";

  try {
    const where: Prisma.DestinationWhereInput = {};
    if (q) where.OR = [{ name: { contains: q, mode: "insensitive" } }, { region: { contains: q, mode: "insensitive" } }];
    if (status) where.status = { in: status.split(",") };
    if (stateId) where.stateId = stateId;
    if (featured) where.isFeatured = true;

    const [destinations, approvedCounts, statusCounts] = await Promise.all([
      prisma.destination.findMany({
        where,
        orderBy: [{ isFeatured: "desc" }, { name: "asc" }],
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          isActive: true,
          isFeatured: true,
          shortDescription: true,
          region: true,
          rating: true,
          reviewCount: true,
          latitude: true,
          longitude: true,
          coverImageUrl: true,
          updatedAt: true,
          state: { select: { id: true, name: true } },
          district: { select: { id: true, name: true } },
          _count: { select: { spots: true, images: true } },
        },
      }),
      prisma.spot.groupBy({ by: ["destinationId"], where: { status: "APPROVED", isActive: true }, _count: { id: true } }),
      prisma.destination.groupBy({ by: ["status"], _count: { id: true } }),
    ]);

    const approved = new Map(approvedCounts.map((r) => [r.destinationId, r._count.id]));
    return json({
      destinations: destinations.map((d) => ({ ...d, approvedSpots: approved.get(d.id) || 0 })),
      statusCounts: Object.fromEntries(statusCounts.map((r) => [r.status, r._count.id])),
    });
  } catch (error) {
    return serverError("GET /api/admin/destinations", error);
  }
}

export async function POST(request: NextRequest) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;

  try {
    const result = await createDestination(await readJson(request), guard.actor);
    if (result.errors) return invalid(result.errors);
    return json({ destination: result.destination }, { status: 201 });
  } catch (error) {
    return serverError("POST /api/admin/destinations", error);
  }
}
