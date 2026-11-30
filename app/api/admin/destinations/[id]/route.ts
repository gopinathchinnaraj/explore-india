// GET    /api/admin/destinations/[id] — full destination for the editor
// PATCH  /api/admin/destinations/[id] — edit fields; { status, force? } changes publication status
// DELETE /api/admin/destinations/[id] — archive (soft delete)
// Admin-only

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { isDestinationStatus, setDestinationStatus, updateDestination } from "@/lib/admin/destinationAdmin";
import { validateDestinationForApproval } from "@/lib/admin/quality";
import { bad, invalid, json, readJson, routeId, serverError } from "@/lib/admin/http";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, { params }: Ctx) {
  const guard = await requireAdminApi();
  if (!guard.authorized) return guard.response;
  const id = await routeId(params);
  if (!id) return bad("Invalid destination id");

  try {
    const destination = await prisma.destination.findUnique({
      where: { id },
      include: {
        country: { select: { id: true, name: true } },
        state: { select: { id: true, name: true } },
        district: { select: { id: true, name: true } },
        categories: { select: { category: { select: { id: true, name: true, slug: true } } } },
        images: { orderBy: [{ isPrimary: "desc" }, { displayOrder: "asc" }, { id: "asc" }] },
        spots: {
          select: { id: true, name: true, status: true, coverImageUrl: true, completenessScore: true, latitude: true, longitude: true },
          orderBy: [{ status: "asc" }, { name: "asc" }],
          take: 500,
        },
        _count: { select: { spots: true } },
      },
    });
    if (!destination) return bad("Destination not found", 404);
    const [issues, revisions] = await Promise.all([
      validateDestinationForApproval(id),
      prisma.contentRevision.findMany({ where: { entityType: "destination", entityId: id }, orderBy: { createdAt: "desc" }, take: 50 }),
    ]);
    return json({
      destination: { ...destination, categories: destination.categories.map((c) => c.category) },
      issues,
      revisions,
    });
  } catch (error) {
    return serverError(`GET /api/admin/destinations/${id}`, error);
  }
}

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const id = await routeId(params);
  if (!id) return bad("Invalid destination id");
  const body = await readJson(request);

  // Publication status needs approve rights; everything else needs edit rights
  if (body.status !== undefined) {
    if (!isDestinationStatus(body.status)) return bad("Invalid status");
    // Drafting or sending for review is an editor action; publishing/rejecting needs a reviewer
    const permission = body.status === "ARCHIVED" ? "content.archive" : body.status === "DRAFT" || body.status === "PENDING_REVIEW" ? "content.edit" : "content.approve";
    const guard = await requireAdminApi(permission);
    if (!guard.authorized) return guard.response;
    try {
      const result = await setDestinationStatus(id, body.status, guard.actor, { force: body.force === true });
      if ("notFound" in result) return bad("Destination not found", 404);
      if (!result.ok) return bad("This destination isn't ready to publish", 422, { issues: result.issues });
      return json({ success: true });
    } catch (error) {
      return serverError(`PATCH /api/admin/destinations/${id} status`, error);
    }
  }

  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  try {
    const result = await updateDestination(id, body, guard.actor);
    if ("notFound" in result) return bad("Destination not found", 404);
    if (result.errors) return invalid(result.errors);
    return json({ success: true, changed: result.changed });
  } catch (error) {
    return serverError(`PATCH /api/admin/destinations/${id}`, error);
  }
}

export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const guard = await requireAdminApi("content.archive");
  if (!guard.authorized) return guard.response;
  const id = await routeId(params);
  if (!id) return bad("Invalid destination id");
  try {
    const result = await setDestinationStatus(id, "ARCHIVED", guard.actor);
    if ("notFound" in result) return bad("Destination not found", 404);
    return json({ success: true });
  } catch (error) {
    return serverError(`DELETE /api/admin/destinations/${id}`, error);
  }
}
