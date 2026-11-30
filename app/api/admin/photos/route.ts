// GET /api/admin/photos?filter=all|unverified|unattributed|uploaded&search=&page= — every spot photo
// Admin-only. Edits go through /api/admin/spots/[id]/photos.

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { Prisma } from "@prisma/client";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { json, serverError } from "@/lib/admin/http";

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi();
  if (!guard.authorized) return guard.response;
  const p = request.nextUrl.searchParams;
  const filter = p.get("filter") || "all";
  const search = p.get("search")?.trim();
  const page = Math.max(1, Number(p.get("page")) || 1);
  const limit = 48;
  const where: Prisma.SpotImageWhereInput = {};
  if (filter === "unverified") where.isVerified = false;
  if (filter === "unattributed") where.AND = [{ attribution: null }, { sourceUrl: null }];
  if (filter === "uploaded") where.mediaAssetId = { not: null };
  if (search) where.spot = { name: { contains: search, mode: "insensitive" } };
  try {
    const [photos, total, unverified, uploaded] = await Promise.all([
      prisma.spotImage.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: { spot: { select: { id: true, name: true, status: true } } },
      }),
      prisma.spotImage.count({ where }),
      prisma.spotImage.count({ where: { isVerified: false } }),
      prisma.spotImage.count({ where: { mediaAssetId: { not: null } } }),
    ]);
    return json({ photos, total, totalPages: Math.max(1, Math.ceil(total / limit)), page, counts: { unverified, uploaded } });
  } catch (error) {
    return serverError("GET /api/admin/photos", error);
  }
}
