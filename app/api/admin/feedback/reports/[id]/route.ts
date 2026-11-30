// PATCH /api/admin/feedback/reports/[id] — { status: "OPEN" | "RESOLVED" | "DISMISSED", adminNote? }
// Admin-only (content.approve). Resolving a report doesn't change content — fix the spot itself.

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { bad, json, readJson, routeId, serverError } from "@/lib/admin/http";
import { logActivity } from "@/lib/admin/activity";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireAdminApi("content.approve");
  if (!guard.authorized) return guard.response;
  const id = await routeId(params);
  if (!id) return bad("Invalid id");
  const body = await readJson(request);
  if (!["OPEN", "RESOLVED", "DISMISSED"].includes(String(body.status))) return bad("Invalid status");
  try {
    const r = await prisma.userContentReport.update({
      where: { id },
      data: {
        status: String(body.status),
        adminNote: typeof body.adminNote === "string" ? body.adminNote.slice(0, 500) || null : undefined,
        resolvedBy: body.status === "OPEN" ? null : guard.actor.email,
        resolvedAt: body.status === "OPEN" ? null : new Date(),
      },
    });
    await logActivity(guard.actor, `report.${String(body.status).toLowerCase()}`, { type: "report", id }, { spotId: r.spotId, reportType: r.reportType });
    return json({ success: true });
  } catch (error) {
    return serverError(`PATCH /api/admin/feedback/reports/${id}`, error);
  }
}
