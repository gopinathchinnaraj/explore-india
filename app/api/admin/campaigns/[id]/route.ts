// DELETE /api/admin/campaigns/[id] — remove a saved campaign link (its analytics stay)
import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { bad, json, routeId, serverError } from "@/lib/admin/http";
import { logActivity } from "@/lib/admin/activity";

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireAdminApi("analytics.view");
  if (!guard.authorized) return guard.response;
  const id = await routeId(params);
  if (!id) return bad("Invalid id");
  try {
    const c = await prisma.campaign.delete({ where: { id } }).catch(() => null);
    if (!c) return bad("Campaign not found", 404);
    await logActivity(guard.actor, "campaign.delete", { type: "campaign", id, name: c.name });
    return json({ success: true });
  } catch (error) {
    return serverError(`DELETE /api/admin/campaigns/${id}`, error);
  }
}
