// POST /api/admin/spots/[id]/approve — mark a spot APPROVED { force?, note? }
// Admin-only (content.approve). Approval runs the content checks first.

import { NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { changeSpotStatus } from "@/lib/admin/spotAdmin";
import { bad, json, readJson, routeId, serverError } from "@/lib/admin/http";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireAdminApi("content.approve");
  if (!guard.authorized) return guard.response;
  const spotId = await routeId(params);
  if (!spotId) return bad("Invalid spot id");
  const body = await readJson(request);
  try {
    const result = await changeSpotStatus([spotId], "APPROVED", guard.actor, { force: body.force === true, note: typeof body.note === "string" ? body.note.slice(0, 500) : undefined });
    if (result.blocked.length) return bad("This spot isn't ready to publish", 422, { issues: result.blocked[0].issues });
    return json({ success: true, ...result });
  } catch (error) {
    return serverError("POST /api/admin/spots/[id]/approve", error);
  }
}
