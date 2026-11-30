// GET /api/admin/activity?actor=&action=&entityType=&entityId=&page= — admin activity log
// Admin-only (logs.view)

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { Prisma } from "@prisma/client";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { json, serverError } from "@/lib/admin/http";

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi("logs.view");
  if (!guard.authorized) return guard.response;
  const p = request.nextUrl.searchParams;
  const page = Math.max(1, Number(p.get("page")) || 1);
  const limit = 50;
  const where: Prisma.AdminActivityLogWhereInput = {};
  if (p.get("actor")) where.actorEmail = p.get("actor")!;
  if (p.get("action")) where.action = { startsWith: p.get("action")! };
  if (p.get("entityType")) where.entityType = p.get("entityType")!;
  if (p.get("entityId")) where.entityId = Number(p.get("entityId"));
  try {
    const [logs, total, actors] = await Promise.all([
      prisma.adminActivityLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * limit, take: limit }),
      prisma.adminActivityLog.count({ where }),
      prisma.adminActivityLog.groupBy({ by: ["actorEmail"], _count: { id: true }, orderBy: { _count: { id: "desc" } }, take: 50 }),
    ]);
    return json({ logs, total, page, totalPages: Math.max(1, Math.ceil(total / limit)), actors: actors.map((a) => a.actorEmail).filter(Boolean) });
  } catch (error) {
    return serverError("GET /api/admin/activity", error);
  }
}
