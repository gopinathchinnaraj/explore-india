// GET /api/admin/approval — the review queue: spots and destinations waiting for a decision,
// with their completeness and blocking issues, plus pending suggested changes.
// Admin-only

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { scoreSpot, validateSpotForApproval, validateDestinationForApproval } from "@/lib/admin/quality";
import { json, serverError } from "@/lib/admin/http";

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi();
  if (!guard.authorized) return guard.response;
  const statuses = (request.nextUrl.searchParams.get("status") || "PENDING_REVIEW").split(",");
  try {
    const [spots, destinations, proposals] = await Promise.all([
      prisma.spot.findMany({
        where: { status: { in: statuses } },
        orderBy: { updatedAt: "desc" },
        take: 100,
        select: {
          id: true,
          name: true,
          status: true,
          updatedAt: true,
          updatedById: true,
          coverImageUrl: true,
          discoverySource: true,
          destination: { select: { name: true } },
          address: true,
          city: true,
          latitude: true,
          longitude: true,
          destinationId: true,
          description: true,
          shortDescription: true,
          fieldSources: true,
          categories: { select: { categoryId: true } },
          images: { select: { sourceType: true, attribution: true, sourceUrl: true, provider: true } },
          _count: { select: { videos: true, reviews: { where: { isHidden: false } }, nearbyFrom: { where: { isExcluded: false } } } },
        },
      }),
      prisma.destination.findMany({
        where: { status: { in: statuses } },
        orderBy: { updatedAt: "desc" },
        take: 50,
        select: { id: true, name: true, status: true, updatedAt: true, updatedById: true, coverImageUrl: true, state: { select: { name: true } } },
      }),
      prisma.contentProposal.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "desc" }, take: 100 }),
    ]);

    const spotRows = await Promise.all(
      spots.map(async (s) => ({
        id: s.id,
        name: s.name,
        status: s.status,
        updatedAt: s.updatedAt,
        updatedById: s.updatedById,
        coverImageUrl: s.coverImageUrl,
        discoverySource: s.discoverySource,
        destination: s.destination,
        completeness: scoreSpot(s).score,
        issues: await validateSpotForApproval(s.id),
      }))
    );
    const destRows = await Promise.all(destinations.map(async (d) => ({ ...d, issues: await validateDestinationForApproval(d.id) })));

    // Attach names to proposals
    const spotIds = [...new Set(proposals.filter((p) => p.entityType === "spot").map((p) => p.entityId))];
    const destIds = [...new Set(proposals.filter((p) => p.entityType === "destination").map((p) => p.entityId))];
    const [pSpots, pDests] = await Promise.all([
      prisma.spot.findMany({ where: { id: { in: spotIds } }, select: { id: true, name: true } }),
      prisma.destination.findMany({ where: { id: { in: destIds } }, select: { id: true, name: true } }),
    ]);
    const names = new Map<string, string>([...pSpots.map((s) => [`spot:${s.id}`, s.name] as [string, string]), ...pDests.map((d) => [`destination:${d.id}`, d.name] as [string, string])]);

    return json({
      spots: spotRows,
      destinations: destRows,
      proposals: proposals.map((p) => ({ ...p, entityName: names.get(`${p.entityType}:${p.entityId}`) || null })),
    });
  } catch (error) {
    return serverError("GET /api/admin/approval", error);
  }
}
