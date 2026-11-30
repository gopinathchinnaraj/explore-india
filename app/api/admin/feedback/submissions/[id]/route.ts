// POST /api/admin/feedback/submissions/[id]
//   { action: "convert", destinationId, latitude, longitude, name? } → creates a DRAFT spot (source USER_SUBMITTED)
//   { action: "dismiss" }
// Admin-only (content.edit). Converting never publishes — the draft goes through normal review.

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { bad, invalid, json, readJson, routeId, serverError } from "@/lib/admin/http";
import { createSpot } from "@/lib/admin/spotAdmin";
import { logActivity } from "@/lib/admin/activity";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  const id = await routeId(params);
  if (!id) return bad("Invalid id");
  const body = await readJson(request);
  try {
    const sub = await prisma.userSubmission.findUnique({ where: { id } });
    if (!sub) return bad("Suggestion not found", 404);
    if (sub.status !== "OPEN") return bad("This suggestion was already handled", 409);

    if (body.action === "dismiss") {
      await prisma.userSubmission.update({ where: { id }, data: { status: "DISMISSED", resolvedBy: guard.actor.email, resolvedAt: new Date() } });
      await logActivity(guard.actor, "submission.dismiss", { type: "submission", id, name: sub.name });
      return json({ success: true });
    }
    if (body.action !== "convert") return bad("action must be convert or dismiss");

    const result = await createSpot(
      {
        name: typeof body.name === "string" && body.name.trim() ? body.name : sub.name,
        destinationId: body.destinationId,
        latitude: body.latitude ?? sub.latitude,
        longitude: body.longitude ?? sub.longitude,
        address: sub.address,
        description: sub.description,
        status: "DRAFT",
        confirmNotDuplicate: body.confirmNotDuplicate === true,
      },
      guard.actor,
      { source: "USER_SUBMITTED" }
    );
    if (result.errors) return invalid(result.errors);
    if (result.duplicates) return bad("This looks like a place that already exists", 409, { duplicates: result.duplicates });
    await prisma.userSubmission.update({ where: { id }, data: { status: "CONVERTED", createdSpotId: result.spot!.id, resolvedBy: guard.actor.email, resolvedAt: new Date() } });
    await logActivity(guard.actor, "submission.convert", { type: "spot", id: result.spot!.id, name: result.spot!.name }, { submissionId: id });
    return json({ spot: result.spot }, { status: 201 });
  } catch (error) {
    return serverError(`POST /api/admin/feedback/submissions/${id}`, error);
  }
}
