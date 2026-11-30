// GET /api/admin/reviews?type=&rating=&source=&hidden=1&verified=0&search=&page= — moderation queue + stats
// Admin-only. Edits go through /api/admin/spots/[id]/reviews.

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
  const limit = 30;
  const where: Prisma.SpotReviewWhereInput = {};
  if (p.get("type")) where.reviewType = p.get("type")!;
  if (p.get("source")) where.source = p.get("source")!;
  if (p.get("rating")) where.rating = { gte: Number(p.get("rating")) - 0.5, lt: Number(p.get("rating")) + 0.5 };
  if (p.get("hidden") === "1") where.isHidden = true;
  else if (p.get("hidden") !== "all") where.isHidden = false;
  if (p.get("verified") === "0") where.isVerified = false;
  const search = p.get("search")?.trim();
  if (search) where.OR = [{ reviewText: { contains: search, mode: "insensitive" } }, { spot: { name: { contains: search, mode: "insensitive" } } }];
  try {
    const [reviews, total, byType, bySource, byRating, avg, hidden] = await Promise.all([
      prisma.spotReview.findMany({
        where,
        orderBy: [{ fetchedAt: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
        include: { spot: { select: { id: true, name: true } } },
      }),
      prisma.spotReview.count({ where }),
      prisma.spotReview.groupBy({ by: ["reviewType"], _count: { id: true } }),
      prisma.spotReview.groupBy({ by: ["source"], _count: { id: true }, orderBy: { _count: { id: "desc" } }, take: 10 }),
      prisma.$queryRaw<Array<{ r: number; n: bigint }>>`SELECT ROUND("rating")::int AS r, COUNT(*) AS n FROM "SpotReview" WHERE "rating" IS NOT NULL AND "isHidden" = false AND "reviewType" IN ('VISITOR','EXTERNAL') GROUP BY 1 ORDER BY 1 DESC`,
      prisma.spotReview.aggregate({ where: { isHidden: false, reviewType: { in: ["VISITOR", "EXTERNAL"] } }, _avg: { rating: true } }),
      prisma.spotReview.count({ where: { isHidden: true } }),
    ]);
    return json({
      reviews,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      stats: {
        byType: Object.fromEntries(byType.map((r) => [r.reviewType, r._count.id])),
        bySource: bySource.map((r) => ({ source: r.source, count: r._count.id })),
        byRating: byRating.map((r) => ({ rating: r.r, count: Number(r.n) })),
        average: avg._avg.rating,
        hidden,
      },
    });
  } catch (error) {
    return serverError("GET /api/admin/reviews", error);
  }
}
