// GET /api/admin/analytics?days=30&campaign= — engagement, campaign and content performance reports
// Admin-only (analytics.view). All figures are anonymous session counts.

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { json, serverError } from "@/lib/admin/http";

/** Events that show real interest (beyond landing on the page). */
const ENGAGED = ["spot_view", "destination_view", "video_click", "trip_add", "itinerary_create", "ai_query"];

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi("analytics.view");
  if (!guard.authorized) return guard.response;
  const days = Math.min(400, Math.max(1, Number(request.nextUrl.searchParams.get("days")) || 30));
  const since = new Date(Date.now() - days * 86400_000);
  try {
    const [byType, daily, campaigns, topSpots, topDestinations, byCategory, searches, sources, totals] = await Promise.all([
      prisma.analyticsEvent.groupBy({ by: ["eventType"], where: { createdAt: { gte: since } }, _count: { id: true } }),
      prisma.$queryRaw<Array<{ day: Date; sessions: bigint; views: bigint }>>`
        SELECT date_trunc('day', "createdAt") AS day, COUNT(DISTINCT "sessionId") AS sessions,
               COUNT(*) FILTER (WHERE "eventType" IN ('spot_view','destination_view')) AS views
        FROM "AnalyticsEvent" WHERE "createdAt" >= ${since} GROUP BY 1 ORDER BY 1`,
      prisma.$queryRaw<Array<{ campaign: string; source: string | null; medium: string | null; sessions: bigint; engaged: bigint; events: bigint; trips: bigint; itineraries: bigint }>>`
        WITH s AS (
          SELECT "sessionId", MAX("utmCampaign") AS campaign, MAX("utmSource") AS source, MAX("utmMedium") AS medium,
                 COUNT(*) AS events,
                 COUNT(*) FILTER (WHERE "eventType" = ANY(${ENGAGED})) AS engaged_events,
                 COUNT(*) FILTER (WHERE "eventType" = 'trip_add') AS trips,
                 COUNT(*) FILTER (WHERE "eventType" = 'itinerary_create') AS itineraries
          FROM "AnalyticsEvent" WHERE "createdAt" >= ${since} AND "utmCampaign" IS NOT NULL GROUP BY 1)
        SELECT campaign, source, medium, COUNT(*) AS sessions, COUNT(*) FILTER (WHERE engaged_events >= 2) AS engaged,
               SUM(events) AS events, SUM(trips) AS trips, SUM(itineraries) AS itineraries
        FROM s GROUP BY 1, 2, 3 ORDER BY sessions DESC LIMIT 50`,
      prisma.$queryRaw<Array<{ id: number; name: string; views: bigint; videos: bigint; trips: bigint }>>`
        SELECT s."id", s."name", COUNT(*) FILTER (WHERE e."eventType" = 'spot_view') AS views,
               COUNT(*) FILTER (WHERE e."eventType" = 'video_click') AS videos,
               COUNT(*) FILTER (WHERE e."eventType" = 'trip_add') AS trips
        FROM "AnalyticsEvent" e JOIN "Spot" s ON s."id" = e."spotId"
        WHERE e."createdAt" >= ${since} GROUP BY 1, 2 ORDER BY views DESC LIMIT 15`,
      prisma.$queryRaw<Array<{ id: number; name: string; views: bigint }>>`
        SELECT d."id", d."name", COUNT(*) AS views FROM "AnalyticsEvent" e JOIN "Destination" d ON d."id" = e."destinationId"
        WHERE e."createdAt" >= ${since} AND e."eventType" IN ('destination_view','spot_view') GROUP BY 1, 2 ORDER BY views DESC LIMIT 12`,
      prisma.$queryRaw<Array<{ name: string; views: bigint }>>`
        SELECT c."name", COUNT(*) AS views FROM "AnalyticsEvent" e
        JOIN "SpotCategory" sc ON sc."spotId" = e."spotId" JOIN "Category" c ON c."id" = sc."categoryId"
        WHERE e."createdAt" >= ${since} AND e."eventType" = 'spot_view' GROUP BY 1 ORDER BY views DESC LIMIT 12`,
      prisma.$queryRaw<Array<{ q: string; n: bigint }>>`
        SELECT "value" AS q, COUNT(*) AS n FROM "AnalyticsEvent" WHERE "createdAt" >= ${since} AND "eventType" = 'search' AND "value" IS NOT NULL
        GROUP BY 1 ORDER BY n DESC LIMIT 15`,
      prisma.$queryRaw<Array<{ source: string; sessions: bigint }>>`
        SELECT COALESCE("utmSource", "referrerHost", 'direct') AS source, COUNT(DISTINCT "sessionId") AS sessions
        FROM "AnalyticsEvent" WHERE "createdAt" >= ${since} GROUP BY 1 ORDER BY sessions DESC LIMIT 12`,
      prisma.$queryRaw<Array<{ sessions: bigint; engaged: bigint }>>`
        WITH s AS (SELECT "sessionId", COUNT(*) FILTER (WHERE "eventType" = ANY(${ENGAGED})) AS ev FROM "AnalyticsEvent" WHERE "createdAt" >= ${since} GROUP BY 1)
        SELECT COUNT(*) AS sessions, COUNT(*) FILTER (WHERE ev >= 2) AS engaged FROM s`,
    ]);
    const n = (v: bigint | number | null) => Number(v ?? 0);
    return json({
      days,
      totals: { sessions: n(totals[0]?.sessions), engagedSessions: n(totals[0]?.engaged) },
      byType: Object.fromEntries(byType.map((r) => [r.eventType, r._count.id])),
      daily: daily.map((d) => ({ label: new Date(d.day).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }), sessions: n(d.sessions), views: n(d.views) })),
      campaigns: campaigns.map((c) => ({ ...c, sessions: n(c.sessions), engaged: n(c.engaged), events: n(c.events), trips: n(c.trips), itineraries: n(c.itineraries) })),
      topSpots: topSpots.map((s) => ({ ...s, views: n(s.views), videos: n(s.videos), trips: n(s.trips) })),
      topDestinations: topDestinations.map((d) => ({ ...d, views: n(d.views) })),
      byCategory: byCategory.map((c) => ({ label: c.name, value: n(c.views) })),
      searches: searches.map((s) => ({ label: s.q, value: n(s.n) })),
      sources: sources.map((s) => ({ label: s.source, value: n(s.sessions) })),
    });
  } catch (error) {
    return serverError("GET /api/admin/analytics", error);
  }
}
