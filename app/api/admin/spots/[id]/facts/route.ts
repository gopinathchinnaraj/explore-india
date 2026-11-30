// /api/admin/spots/[id]/facts — important facts and travel information, each with its source
//
// POST   { factType, title?, content, source?, sourceUrl? }
// PATCH  { factId, title?, content?, source?, sourceUrl? }
// DELETE ?factId=

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { logActivity } from "@/lib/admin/activity";
import { FieldErrors, optString, optUrl, reqString } from "@/lib/admin/validate";
import { bad, invalid, json, readJson, routeId, serverError } from "@/lib/admin/http";
import { FACT_TYPES } from "@/lib/admin/constants";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Ctx) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  const spotId = await routeId(params);
  if (!spotId) return bad("Invalid spot id");
  const body = await readJson(request);
  const e = new FieldErrors();
  const factType = typeof body.factType === "string" && (FACT_TYPES as readonly string[]).includes(body.factType) ? body.factType : null;
  if (!factType) e.add("factType", `must be one of ${FACT_TYPES.join(", ")}`);
  const title = optString(e, body, "title", 160);
  const content = reqString(e, body, "content", 5000);
  const source = optString(e, body, "source", 60) || "MANUAL";
  const sourceUrl = optUrl(e, body, "sourceUrl");
  if (!e.ok || !factType || !content) return invalid(e);
  try {
    const spot = await prisma.spot.findUnique({ where: { id: spotId }, select: { name: true } });
    if (!spot) return bad("Spot not found", 404);
    const fact = await prisma.spotFact.create({ data: { spotId, factType, title: title ?? null, content, source, sourceUrl: sourceUrl ?? null } });
    await logActivity(guard.actor, "fact.add", { type: "spot", id: spotId, name: spot.name }, { factType });
    return json({ fact }, { status: 201 });
  } catch (error) {
    return serverError(`POST /api/admin/spots/${spotId}/facts`, error);
  }
}

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  const spotId = await routeId(params);
  const body = await readJson(request);
  const factId = Number(body.factId);
  if (!spotId || !Number.isInteger(factId)) return bad("factId is required");
  const e = new FieldErrors();
  const data: Record<string, unknown> = {};
  const title = optString(e, body, "title", 160);
  if (title !== undefined) data.title = title;
  const content = optString(e, body, "content", 5000);
  if (content === null) e.add("content", "can't be empty");
  else if (content) data.content = content;
  const source = optString(e, body, "source", 60);
  if (source) data.source = source;
  const sourceUrl = optUrl(e, body, "sourceUrl");
  if (sourceUrl !== undefined) data.sourceUrl = sourceUrl;
  if (!e.ok) return invalid(e);
  try {
    const { count } = await prisma.spotFact.updateMany({ where: { id: factId, spotId }, data });
    if (!count) return bad("Fact not found", 404);
    await logActivity(guard.actor, "fact.update", { type: "spot", id: spotId }, { factId });
    return json({ success: true });
  } catch (error) {
    return serverError(`PATCH /api/admin/spots/${spotId}/facts`, error);
  }
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  const spotId = await routeId(params);
  const factId = Number(request.nextUrl.searchParams.get("factId"));
  if (!spotId || !Number.isInteger(factId)) return bad("factId is required");
  try {
    const { count } = await prisma.spotFact.deleteMany({ where: { id: factId, spotId } });
    if (!count) return bad("Fact not found", 404);
    await logActivity(guard.actor, "fact.remove", { type: "spot", id: spotId }, { factId });
    return json({ success: true });
  } catch (error) {
    return serverError(`DELETE /api/admin/spots/${spotId}/facts`, error);
  }
}
