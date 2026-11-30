// POST /api/admin/revisions/[id] — restore the values a revision replaced (status changes are not restored here)
// Admin-only (content.edit)

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { updateSpot } from "@/lib/admin/spotAdmin";
import { updateDestination } from "@/lib/admin/destinationAdmin";
import { bad, invalid, json, routeId, serverError } from "@/lib/admin/http";

export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  const id = await routeId(params);
  if (!id) return bad("Invalid revision id");
  try {
    const rev = await prisma.contentRevision.findUnique({ where: { id } });
    if (!rev) return bad("Revision not found", 404);
    const previous = { ...(rev.previous as Record<string, unknown>) };
    delete previous.status;
    if (Object.keys(previous).length === 0) return bad("This revision only changed the status — use the status buttons instead");

    const opts = { description: `Restored values from revision #${id}`, restoredFromId: id };
    if (rev.entityType === "spot") {
      const r = await updateSpot(rev.entityId, previous, guard.actor, opts);
      if (r.notFound) return bad("Spot not found", 404);
      if (r.errors) return invalid(r.errors);
      return json({ success: true, changed: r.changed });
    }
    if (rev.entityType === "destination") {
      const r = await updateDestination(rev.entityId, previous, guard.actor);
      if ("notFound" in r) return bad("Destination not found", 404);
      if (r.errors) return invalid(r.errors);
      return json({ success: true, changed: r.changed });
    }
    return bad("Unsupported revision");
  } catch (error) {
    return serverError(`POST /api/admin/revisions/${id}`, error);
  }
}
