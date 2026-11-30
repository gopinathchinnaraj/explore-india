// /api/admin/spots/[id]/videos — admin curation of a spot's YouTube videos
//
// POST   { links: string[] | link: string, contentType? }  add videos from YouTube links (free oEmbed, no SerpApi)
// PATCH  { videoRowId, contentType?, pinned?, isFeatured?, title?, description? }  edit one video
//        { order: [videoRowId, …] }                       reorder
// DELETE ?videoRowId=                                     remove a video from the spot

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { addSpotVideoFromUrl, isVideoContentType, MANUAL_VIDEO_SCORE } from "@/lib/services/spotVideoService";
import { logActivity } from "@/lib/admin/activity";
import { refreshCompleteness } from "@/lib/admin/quality";
import { bad, json, readJson, routeId, serverError } from "@/lib/admin/http";

type Ctx = { params: Promise<{ id: string }> };

async function spotName(spotId: number) {
  return (await prisma.spot.findUnique({ where: { id: spotId }, select: { name: true } }))?.name ?? null;
}

export async function POST(request: NextRequest, { params }: Ctx) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  const spotId = await routeId(params);
  if (!spotId) return bad("Invalid spot id");

  const body = await readJson(request);
  const raw: unknown[] = Array.isArray(body.links) ? body.links : body.link ? [body.link] : [];
  const links = raw
    .flatMap((l) => String(l).split(/[\s,]+/))
    .map((l) => l.trim())
    .filter(Boolean);
  if (links.length === 0) return bad("Paste at least one YouTube link");
  if (links.length > 20) return bad("Add at most 20 links at a time");

  const name = await spotName(spotId);
  if (!name) return bad("Spot not found", 404);

  const contentType = isVideoContentType(body.contentType) ? body.contentType : undefined;
  const added: Array<{ id: number; title: string }> = [];
  const failed: Array<{ link: string; error: string }> = [];
  for (const link of links) {
    try {
      const v = await addSpotVideoFromUrl(spotId, link, contentType);
      added.push({ id: v.id, title: v.title });
    } catch (err) {
      failed.push({ link, error: err instanceof Error ? err.message : String(err) });
    }
  }
  if (added.length) {
    await logActivity(guard.actor, "video.add", { type: "spot", id: spotId, name }, { videos: added.map((a) => a.title) });
    await refreshCompleteness([spotId]);
  }
  return json({ added, failed }, { status: added.length ? 201 : 400 });
}

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  const spotId = await routeId(params);
  if (!spotId) return bad("Invalid spot id");
  const body = await readJson(request);

  try {
    if (Array.isArray(body.order)) {
      const ids = (body.order as unknown[]).map(Number).filter((n) => Number.isInteger(n) && n > 0);
      const own = new Set((await prisma.spotVideo.findMany({ where: { spotId }, select: { id: true } })).map((v) => v.id));
      const valid = ids.filter((id) => own.has(id));
      await prisma.$transaction(valid.map((id, i) => prisma.spotVideo.update({ where: { id }, data: { displayOrder: i + 1 } })));
      await logActivity(guard.actor, "video.reorder", { type: "spot", id: spotId, name: await spotName(spotId) }, { count: valid.length });
      return json({ success: true });
    }

    const rowId = Number(body.videoRowId);
    if (!Number.isInteger(rowId) || rowId <= 0) return bad("videoRowId is required");
    const data: Record<string, unknown> = {};
    if (isVideoContentType(body.contentType)) data.contentType = body.contentType;
    if (typeof body.pinned === "boolean") data.relevanceScore = body.pinned ? MANUAL_VIDEO_SCORE : 50;
    if (typeof body.isFeatured === "boolean") data.isFeatured = body.isFeatured;
    if (typeof body.title === "string") {
      const t = body.title.trim().slice(0, 300);
      if (!t) return bad("Title can't be empty");
      data.title = t;
      data.isEdited = true;
    }
    if (typeof body.description === "string") {
      data.description = body.description.trim().slice(0, 5000) || null;
      data.isEdited = true;
    }
    if (Object.keys(data).length === 0) return bad("Nothing to change");

    const { count } = await prisma.spotVideo.updateMany({ where: { id: rowId, spotId }, data });
    if (count === 0) return bad("Video not found for this spot", 404);
    await logActivity(guard.actor, "video.update", { type: "spot", id: spotId, name: await spotName(spotId) }, { videoRowId: rowId, fields: Object.keys(data) });
    return json({ success: true });
  } catch (error) {
    return serverError(`PATCH /api/admin/spots/${spotId}/videos`, error);
  }
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  const spotId = await routeId(params);
  if (!spotId) return bad("Invalid spot id");

  const rowId = Number(request.nextUrl.searchParams.get("videoRowId"));
  const video = await prisma.spotVideo.findFirst({ where: { id: rowId, spotId }, select: { title: true } });
  if (!video) return bad("Video not found for this spot", 404);
  await prisma.spotVideo.delete({ where: { id: rowId } });
  await logActivity(guard.actor, "video.remove", { type: "spot", id: spotId, name: await spotName(spotId) }, { title: video.title });
  await refreshCompleteness([spotId]);
  return json({ success: true });
}
