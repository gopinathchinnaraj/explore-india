// GET   /api/admin/spots — paginated, filterable spot list for the admin (all statuses)
// POST  /api/admin/spots — create a spot manually (saved as DRAFT; duplicates are checked first)
// PATCH /api/admin/spots — change status for one spot ({ spotId }) or many ({ spotIds }) { status, force? }
// Admin-only

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { Prisma } from "@prisma/client";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { isSpotStatus } from "@/lib/services/spotStatusService";
import { changeSpotStatus, createSpot } from "@/lib/admin/spotAdmin";
import { bad, invalid, json, readJson, serverError } from "@/lib/admin/http";

const SORTS: Record<string, Prisma.SpotOrderByWithRelationInput[]> = {
  score: [{ discoveryScore: { sort: "desc", nulls: "last" } }, { rating: { sort: "desc", nulls: "last" } }, { name: "asc" }],
  newest: [{ createdAt: "desc" }],
  updated: [{ updatedAt: "desc" }],
  rating: [{ rating: { sort: "desc", nulls: "last" } }, { reviewCount: { sort: "desc", nulls: "last" } }],
  name: [{ name: "asc" }],
  synced: [{ lastSyncedAt: { sort: "asc", nulls: "first" } }],
  completeness: [{ completenessScore: { sort: "asc", nulls: "first" } }, { name: "asc" }],
};

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi();
  if (!guard.authorized) return guard.response;

  const params = request.nextUrl.searchParams;
  const destinationId = params.get("destinationId");
  const categoryId = Number(params.get("categoryId")) || undefined;
  const status = params.get("status") || undefined;
  const search = params.get("search")?.trim() || undefined;
  const missing = params.get("missing") || undefined; // photos | reviews | videos | description | coordinates | categories
  const featured = params.get("featured") === "1";
  const maxScore = params.get("maxScore") ? Number(params.get("maxScore")) : undefined;
  const sort = SORTS[params.get("sort") || "score"] || SORTS.score;
  const page = Math.max(1, parseInt(params.get("page") || "1"));
  const limit = Math.min(100, Math.max(1, parseInt(params.get("limit") || "20")));
  const skip = (page - 1) * limit;

  try {
    const where: Prisma.SpotWhereInput = {};
    if (destinationId) where.destinationId = parseInt(destinationId);
    if (categoryId) where.categories = { some: { categoryId } };
    if (status) where.status = { in: status.split(",") };
    if (featured) where.isFeatured = true;
    if (maxScore !== undefined && Number.isFinite(maxScore)) where.completenessScore = { lte: maxScore };
    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { address: { contains: search, mode: "insensitive" } },
        { city: { contains: search, mode: "insensitive" } },
        { destination: { name: { contains: search, mode: "insensitive" } } },
      ];
    }
    if (missing === "photos") where.images = { none: {} };
    if (missing === "reviews") where.reviews = { none: {} };
    if (missing === "videos") where.videos = { none: {} };
    if (missing === "categories") where.categories = { none: {} };
    if (missing === "description") where.AND = [{ OR: [{ description: null }, { description: "" }] }, { OR: [{ shortDescription: null }, { shortDescription: "" }] }];
    if (missing === "coordinates") where.AND = [{ OR: [{ latitude: 0 }, { longitude: 0 }, { latitude: { lt: 5 } }, { latitude: { gt: 38 } }, { longitude: { lt: 66 } }, { longitude: { gt: 99 } }] }];

    const [spots, total, statusCounts] = await Promise.all([
      prisma.spot.findMany({
        where,
        skip,
        take: limit,
        orderBy: sort,
        include: {
          destination: { select: { id: true, name: true, slug: true } },
          categories: { select: { category: { select: { id: true, name: true, slug: true, icon: true } } } },
          images: { select: { thumbnailUrl: true, imageUrl: true }, orderBy: [{ isPrimary: "desc" }, { displayOrder: "asc" }, { id: "asc" }], take: 1 },
          _count: { select: { images: true, reviews: true, videos: true, nearbyFrom: true } },
        },
      }),
      prisma.spot.count({ where }),
      prisma.spot.groupBy({ by: ["status"], _count: { id: true }, where: { ...where, status: undefined } }),
    ]);

    return json({
      spots: spots.map(({ images, fieldSources: _fs, ...s }) => {
        void _fs;
        return { ...s, categories: s.categories.map((c) => c.category), fallbackImageUrl: images[0]?.thumbnailUrl || images[0]?.imageUrl || null };
      }),
      statusCounts: Object.fromEntries(statusCounts.map((r) => [r.status, r._count.id])),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (error) {
    return serverError("GET /api/admin/spots", error);
  }
}

export async function POST(request: NextRequest) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  try {
    const result = await createSpot(await readJson(request), guard.actor);
    if (result.errors) return invalid(result.errors);
    if (result.duplicates) return bad("This looks like a place that already exists", 409, { duplicates: result.duplicates });
    return json({ spot: result.spot }, { status: 201 });
  } catch (error) {
    return serverError("POST /api/admin/spots", error);
  }
}

export async function PATCH(request: NextRequest) {
  const body = await readJson(request);
  const ids = ((Array.isArray(body.spotIds) && body.spotIds.length ? body.spotIds : body.spotId ? [body.spotId] : []) as unknown[])
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
  if (ids.length === 0) return bad("spotId or spotIds is required");
  if (ids.length > 200) return bad("Change at most 200 spots at a time");
  if (!isSpotStatus(body.status)) return bad("A valid status is required");

  const permission = body.status === "ARCHIVED" ? "content.archive" : body.status === "DRAFT" || body.status === "PENDING_REVIEW" ? "content.edit" : "content.approve";
  const guard = await requireAdminApi(permission);
  if (!guard.authorized) return guard.response;

  try {
    const result = await changeSpotStatus(ids, body.status, guard.actor, {
      force: body.force === true,
      note: typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 500) : undefined,
    });
    return json({ ...result, status: body.status });
  } catch (error) {
    return serverError("PATCH /api/admin/spots", error);
  }
}
