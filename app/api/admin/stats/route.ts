// GET /api/admin/stats
// Dashboard aggregates: content counts, review queue, coverage gaps, recent and failed sync jobs
// Admin-only — never call from user-facing code

import { NextResponse } from "next/server";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { failStaleJobs } from "@/lib/services/syncService";

const PUBLIC = { status: "APPROVED", isActive: true };

/** 12 weekly buckets ending this week, zero-filled. */
function fillWeeks(rows: Array<{ week: Date; n: number }>) {
  const byKey = new Map(rows.map((r) => [r.week.toISOString().slice(0, 10), r.n]));
  const now = new Date();
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - ((now.getUTCDay() + 6) % 7)));
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(monday.getTime() - (11 - i) * 7 * 86400000);
    const key = d.toISOString().slice(0, 10);
    return { label: d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }), value: byKey.get(key) ?? 0 };
  });
}

export async function GET() {
  const guard = await requireAdminApi();
  if (!guard.authorized) return guard.response;

  try {
    await failStaleJobs();
    const dayAgo = new Date(Date.now() - 86400000);

    const [
      destinationCount,
      spotTotal,
      spotByStatus,
      reviewCount,
      videoCount,
      photoCount,
      recentJobs,
      failedJobs24h,
      jobs24h,
      noPhotos,
      lastSuccess,
      recentSpots,
      noDescription,
      badCoords,
      destByStatus,
      growth,
      byCategory,
      byState,
      recentActivity,
      pendingProposals,
      openReports,
      lowCompleteness,
    ] = await Promise.all([
      prisma.destination.count({ where: { isActive: true } }),
      prisma.spot.count(),
      prisma.spot.groupBy({ by: ["status"], _count: { id: true } }),
      prisma.spotReview.count(),
      prisma.spotVideo.count(),
      prisma.spotImage.count(),
      prisma.apiSyncJob.findMany({ orderBy: { createdAt: "desc" }, take: 8 }),
      prisma.apiSyncJob.count({ where: { status: "FAILED", createdAt: { gte: dayAgo } } }),
      prisma.apiSyncJob.count({ where: { createdAt: { gte: dayAgo } } }),
      prisma.spot.count({ where: { ...PUBLIC, images: { none: {} } } }),
      prisma.apiSyncJob.groupBy({ by: ["engine"], where: { status: "COMPLETED" }, _max: { finishedAt: true } }),
      prisma.spot.findMany({
        orderBy: { createdAt: "desc" },
        take: 6,
        select: { id: true, name: true, status: true, coverImageUrl: true, createdAt: true, destination: { select: { name: true } } },
      }),
      prisma.spot.count({ where: { status: { not: "ARCHIVED" }, AND: [{ OR: [{ description: null }, { description: "" }] }, { OR: [{ shortDescription: null }, { shortDescription: "" }] }] } }),
      prisma.spot.count({ where: { status: { not: "ARCHIVED" }, OR: [{ latitude: { lt: 5 } }, { latitude: { gt: 38 } }, { longitude: { lt: 66 } }, { longitude: { gt: 99 } }] } }),
      prisma.destination.groupBy({ by: ["status"], _count: { id: true } }),
      // Content growth: spots created per week, last 12 weeks
      prisma.$queryRaw<Array<{ week: Date; n: bigint }>>`
        SELECT date_trunc('week', "createdAt") AS week, COUNT(*) AS n FROM "Spot"
        WHERE "createdAt" >= now() - interval '12 weeks' GROUP BY 1 ORDER BY 1`,
      prisma.$queryRaw<Array<{ name: string; n: bigint }>>`
        SELECT c."name", COUNT(*) AS n FROM "SpotCategory" sc JOIN "Category" c ON c."id" = sc."categoryId"
        JOIN "Spot" s ON s."id" = sc."spotId" WHERE s."status" <> 'ARCHIVED' GROUP BY 1 ORDER BY 2 DESC LIMIT 12`,
      prisma.$queryRaw<Array<{ name: string; n: bigint }>>`
        SELECT st."name", COUNT(*) AS n FROM "Spot" s JOIN "Destination" d ON d."id" = s."destinationId"
        JOIN "State" st ON st."id" = d."stateId" WHERE s."status" <> 'ARCHIVED' GROUP BY 1 ORDER BY 2 DESC LIMIT 12`,
      prisma.adminActivityLog.findMany({ orderBy: { createdAt: "desc" }, take: 10 }),
      prisma.contentProposal.count({ where: { status: "PENDING" } }),
      prisma.userContentReport.count({ where: { status: "OPEN" } }),
      prisma.spot.count({ where: { status: { in: ["DRAFT", "PENDING_REVIEW", "APPROVED"] }, completenessScore: { lt: 50 } } }),
    ]);

    const statusMap: Record<string, number> = {};
    for (const row of spotByStatus) statusMap[row.status] = row._count.id;

    return NextResponse.json({
      destinations: destinationCount,
      spots: {
        total: spotTotal,
        approved: statusMap["APPROVED"] || 0,
        pending: statusMap["PENDING_REVIEW"] || 0,
        discovered: statusMap["DISCOVERED"] || 0,
        rejected: statusMap["REJECTED"] || 0,
        archived: statusMap["ARCHIVED"] || 0,
        draft: statusMap["DRAFT"] || 0,
        publicWithoutPhotos: noPhotos,
        withoutDescription: noDescription,
        invalidCoordinates: badCoords,
        lowCompleteness,
      },
      destinationsByStatus: Object.fromEntries(destByStatus.map((r) => [r.status, r._count.id])),
      growth: fillWeeks(growth.map((g) => ({ week: new Date(g.week), n: Number(g.n) }))),
      byCategory: byCategory.map((r) => ({ label: r.name, value: Number(r.n) })),
      byState: byState.map((r) => ({ label: r.name, value: Number(r.n) })),
      recentActivity,
      pendingProposals,
      openReports,
      reviews: reviewCount,
      videos: videoCount,
      photos: photoCount,
      jobs24h,
      failedJobs24h,
      lastSuccessfulSync: Object.fromEntries(lastSuccess.map((r) => [r.engine, r._max.finishedAt?.toISOString() || null])),
      recentSpots: recentSpots.map((s) => ({ ...s, createdAt: s.createdAt.toISOString() })),
      recentJobs: recentJobs.map((j) => ({
        ...j,
        startedAt: j.startedAt?.toISOString() || null,
        finishedAt: j.finishedAt?.toISOString() || null,
        createdAt: j.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error("GET /api/admin/stats error:", error);
    return NextResponse.json(
      { error: "Failed to fetch stats", details: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
