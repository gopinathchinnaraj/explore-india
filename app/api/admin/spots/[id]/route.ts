// GET    /api/admin/spots/[id] — full spot detail for admin: media, nearby, facts, completeness, checks, history
// PATCH  /api/admin/spots/[id] — edit fields (revision recorded); { status, force? } changes status;
//                                { coverImageId } picks the main photo
// PUT    /api/admin/spots/[id] — alias of PATCH (kept for older clients)
// DELETE /api/admin/spots/[id] — archive (soft delete)
// Admin-only — DB queries only

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { isSpotStatus } from "@/lib/services/spotStatusService";
import { changeSpotStatus, updateSpot } from "@/lib/admin/spotAdmin";
import { setCover } from "@/lib/admin/mediaAdmin";
import { approvalIssues, scoreSpot } from "@/lib/admin/quality";
import { isStorageConfigured } from "@/lib/storage/objectStorage";
import { bad, invalid, json, readJson, routeId, serverError } from "@/lib/admin/http";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, { params }: Ctx) {
  const guard = await requireAdminApi();
  if (!guard.authorized) return guard.response;
  const spotId = await routeId(params);
  if (!spotId) return bad("Invalid spot id");

  try {
    const [spot, jobs, proposals, revisionCount, openReports] = await Promise.all([
      prisma.spot.findUnique({
        where: { id: spotId },
        include: {
          destination: { select: { id: true, name: true, slug: true, status: true, isActive: true, state: { select: { name: true } }, country: { select: { name: true } }, district: { select: { name: true } } } },
          categories: { select: { category: { select: { id: true, name: true, slug: true, icon: true } } } },
          images: { orderBy: [{ isPrimary: "desc" }, { displayOrder: "asc" }, { id: "asc" }] },
          reviews: { orderBy: [{ reviewType: "asc" }, { publishedAt: { sort: "desc", nulls: "last" } }], take: 200 },
          videos: { orderBy: [{ isFeatured: "desc" }, { displayOrder: "asc" }, { relevanceScore: { sort: "desc", nulls: "last" } }, { viewCount: { sort: "desc", nulls: "last" } }], take: 60 },
          externalPlaces: true,
          nearbyFrom: {
            include: {
              nearbySpot: { select: { id: true, name: true, slug: true, rating: true, coverImageUrl: true, status: true, latitude: true, longitude: true } },
            },
            orderBy: { distanceMeters: "asc" },
            take: 60,
          },
          facts: { orderBy: { fetchedAt: "desc" } },
          _count: { select: { images: true, reviews: true, videos: true, nearbyFrom: { where: { isExcluded: false } } } },
        },
      }),
      prisma.apiSyncJob.findMany({ where: { scopeType: "spot", scopeId: spotId }, orderBy: { createdAt: "desc" }, take: 30 }),
      prisma.contentProposal.findMany({ where: { entityType: "spot", entityId: spotId, status: "PENDING" }, orderBy: { createdAt: "desc" } }),
      prisma.contentRevision.count({ where: { entityType: "spot", entityId: spotId } }),
      prisma.userContentReport.count({ where: { spotId, status: "OPEN" } }),
    ]);

    if (!spot) return bad("Spot not found", 404);

    // Computed from the rows already loaded — no extra round trips
    const visibleReviews = spot.reviews.filter((r) => !r.isHidden).length;
    const completeness = scoreSpot({
      ...spot,
      _count: { videos: spot._count.videos, reviews: visibleReviews, nearbyFrom: spot._count.nearbyFrom },
    });
    const issues = approvalIssues({ ...spot, imageCount: spot.images.length, categoryCount: spot.categories.length });

    return json({
      spot: {
        ...spot,
        categories: spot.categories.map((c) => c.category),
        nearbyFrom: spot.nearbyFrom.map((n) => ({
          distanceMeters: n.distanceMeters,
          distanceKm: (n.distanceMeters / 1000).toFixed(1),
          relationshipType: n.relationshipType,
          isManual: n.isManual,
          isExcluded: n.isExcluded,
          spot: n.nearbySpot,
        })),
      },
      jobs,
      completeness,
      issues,
      proposals,
      revisionCount,
      openReports,
      uploadsEnabled: isStorageConfigured(),
    });
  } catch (error) {
    return serverError(`GET /api/admin/spots/${spotId}`, error);
  }
}

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const spotId = await routeId(params);
  if (!spotId) return bad("Invalid spot id");
  const body = await readJson(request);

  if (isSpotStatus(body.status)) {
    const permission = body.status === "ARCHIVED" ? "content.archive" : body.status === "DRAFT" || body.status === "PENDING_REVIEW" ? "content.edit" : "content.approve";
    const guard = await requireAdminApi(permission);
    if (!guard.authorized) return guard.response;
    try {
      const result = await changeSpotStatus([spotId], body.status, guard.actor, { force: body.force === true });
      if (result.blocked.length) return bad("This spot isn't ready to publish", 422, { issues: result.blocked[0].issues });
      return json({ success: true });
    } catch (error) {
      return serverError(`PATCH /api/admin/spots/${spotId} status`, error);
    }
  }

  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;

  try {
    if (body.coverImageId !== undefined) {
      const r = await setCover({ kind: "spot", id: spotId }, Number(body.coverImageId), guard.actor);
      if ("notFound" in r) return bad("Photo not found for this spot", 404);
    }
    const { coverImageId: _c, ...fields } = body;
    void _c;
    const result = await updateSpot(spotId, fields, guard.actor);
    if (result.notFound) return bad("Spot not found", 404);
    if (result.errors) return invalid(result.errors);
    return json({ success: true, changed: result.changed });
  } catch (error) {
    return serverError(`PATCH /api/admin/spots/${spotId}`, error);
  }
}

export const PUT = PATCH;

export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const guard = await requireAdminApi("content.archive");
  if (!guard.authorized) return guard.response;
  const spotId = await routeId(params);
  if (!spotId) return bad("Invalid spot id");
  try {
    await changeSpotStatus([spotId], "ARCHIVED", guard.actor);
    return json({ success: true, message: "Spot archived" });
  } catch (error) {
    return serverError(`DELETE /api/admin/spots/${spotId}`, error);
  }
}
