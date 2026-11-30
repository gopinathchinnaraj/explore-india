// GET /api/admin/videos?category=&featured=1&source=&search=&page= — every spot video
// Admin-only. Edits go through /api/admin/spots/[id]/videos.

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { Prisma } from "@prisma/client";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { json, serverError } from "@/lib/admin/http";

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi();
  if (!guard.authorized) return guard.response;
  const p = request.nextUrl.searchParams;
  const page = Math.max(1, Number(p.get("page")) || 1);
  const limit = 36;
  const where: Prisma.SpotVideoWhereInput = {};
  if (p.get("category")) where.contentType = p.get("category")!;
  if (p.get("featured") === "1") where.isFeatured = true;
  if (p.get("source")) where.sourceType = p.get("source")!;
  const search = p.get("search")?.trim();
  if (search) where.OR = [{ title: { contains: search, mode: "insensitive" } }, { spot: { name: { contains: search, mode: "insensitive" } } }];
  try {
    const [videos, total, byCategory, spotsWithout] = await Promise.all([
      prisma.spotVideo.findMany({
        where,
        orderBy: [{ fetchedAt: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
        include: { spot: { select: { id: true, name: true } } },
      }),
      prisma.spotVideo.count({ where }),
      prisma.spotVideo.groupBy({ by: ["contentType"], _count: { id: true } }),
      prisma.spot.count({ where: { status: "APPROVED", isActive: true, videos: { none: {} } } }),
    ]);
    return json({ videos, total, page, totalPages: Math.max(1, Math.ceil(total / limit)), byCategory: Object.fromEntries(byCategory.map((r) => [r.contentType, r._count.id])), spotsWithout });
  } catch (error) {
    return serverError("GET /api/admin/videos", error);
  }
}
