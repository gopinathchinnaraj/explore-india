// GET /api/admin/feedback?status=OPEN|RESOLVED|DISMISSED|CONVERTED|all&spotId= — visitor reports and place suggestions
// Admin-only

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { json, serverError } from "@/lib/admin/http";

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi();
  if (!guard.authorized) return guard.response;
  const p = request.nextUrl.searchParams;
  const status = p.get("status") || "OPEN";
  const spotId = Number(p.get("spotId")) || undefined;
  try {
    const [reports, submissions, counts] = await Promise.all([
      prisma.userContentReport.findMany({
        where: { ...(status === "all" ? {} : { status }), ...(spotId ? { spotId } : {}) },
        orderBy: { createdAt: "desc" },
        take: 200,
      }),
      spotId ? Promise.resolve([]) : prisma.userSubmission.findMany({ where: status === "all" ? {} : { status: status === "RESOLVED" ? "CONVERTED" : status }, orderBy: { createdAt: "desc" }, take: 200 }),
      Promise.all([prisma.userContentReport.count({ where: { status: "OPEN" } }), prisma.userSubmission.count({ where: { status: "OPEN" } })]),
    ]);
    const spotIds = [...new Set(reports.map((r) => r.spotId).filter(Boolean) as number[])];
    const destIds = [...new Set(reports.map((r) => r.destinationId).filter(Boolean) as number[])];
    const [spots, dests] = await Promise.all([
      prisma.spot.findMany({ where: { id: { in: spotIds } }, select: { id: true, name: true, slug: true } }),
      prisma.destination.findMany({ where: { id: { in: destIds } }, select: { id: true, name: true, slug: true } }),
    ]);
    const sm = new Map(spots.map((s) => [s.id, s]));
    const dm = new Map(dests.map((d) => [d.id, d]));
    return json({
      reports: reports.map((r) => ({ ...r, spot: r.spotId ? sm.get(r.spotId) ?? null : null, destination: r.destinationId ? dm.get(r.destinationId) ?? null : null })),
      submissions,
      openCounts: { reports: counts[0], submissions: counts[1] },
    });
  } catch (error) {
    return serverError("GET /api/admin/feedback", error);
  }
}
