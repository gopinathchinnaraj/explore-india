// GET /api/admin/revisions?entityType=spot|destination&entityId=  — change history, newest first
// Admin-only

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { bad, json, serverError } from "@/lib/admin/http";

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi();
  if (!guard.authorized) return guard.response;
  const p = request.nextUrl.searchParams;
  const entityType = p.get("entityType");
  const entityId = Number(p.get("entityId"));
  if (entityType !== "spot" && entityType !== "destination") return bad("entityType must be spot or destination");
  if (!Number.isInteger(entityId) || entityId <= 0) return bad("entityId is required");
  try {
    const revisions = await prisma.contentRevision.findMany({ where: { entityType, entityId }, orderBy: { createdAt: "desc" }, take: 200 });
    return json({ revisions });
  } catch (error) {
    return serverError("GET /api/admin/revisions", error);
  }
}
