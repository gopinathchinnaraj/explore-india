// Shared request handling for /api/admin/{spots|destinations}/[id]/photos.
//
// POST   multipart (files[], urls, caption, altText, attribution, sourceType, …) or JSON { urls: [], …meta }
// PATCH  { imageId, …meta }            edit caption / alt / attribution / verified …
//        { imageId, cover: true }      make it the cover image
//        { order: [imageId, …] }       reorder
// DELETE ?imageId=                     remove (stored file is deleted when unused)

import { NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { bad, invalid, json, readJson, serverError } from "./http";
import { addImages, readImageRequest, removeImage, reorderImages, setCover, updateImage, type MediaOwner } from "./mediaAdmin";
import { isStorageConfigured } from "@/lib/storage/objectStorage";

export async function handleImagesPost(request: NextRequest, owner: MediaOwner) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  try {
    const input = await readImageRequest(request);
    if (input.files.length === 0 && input.urls.length === 0) return bad("Choose files to upload or paste image links");
    const result = await addImages(owner, input, guard.actor);
    if (result.errors) return invalid(result.errors);
    const status = result.added.length ? 201 : 400;
    return json({ ...result, error: result.added.length ? undefined : result.failed.map((f) => f.error).join(" · ") }, { status });
  } catch (error) {
    return serverError(`POST ${owner.kind} photos`, error);
  }
}

export async function handleImagesPatch(request: NextRequest, owner: MediaOwner) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  try {
    const body = await readJson(request);
    if (Array.isArray(body.order)) return json(await reorderImages(owner, body.order as number[], guard.actor));
    const imageId = Number(body.imageId);
    if (!Number.isInteger(imageId) || imageId <= 0) return bad("imageId is required");
    if (body.cover === true) {
      const r = await setCover(owner, imageId, guard.actor);
      return "notFound" in r ? bad("Photo not found", 404) : json(r);
    }
    const r = await updateImage(owner, imageId, body, guard.actor);
    if ("errors" in r && r.errors) return invalid(r.errors);
    if ("notFound" in r) return bad("Photo not found", 404);
    return json(r);
  } catch (error) {
    return serverError(`PATCH ${owner.kind} photos`, error);
  }
}

export async function handleImagesDelete(request: NextRequest, owner: MediaOwner) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  const imageId = Number(request.nextUrl.searchParams.get("imageId"));
  if (!Number.isInteger(imageId) || imageId <= 0) return bad("imageId is required");
  try {
    const r = await removeImage(owner, imageId, guard.actor);
    return "notFound" in r ? bad("Photo not found", 404) : json(r);
  } catch (error) {
    return serverError(`DELETE ${owner.kind} photos`, error);
  }
}

export function storageStatus() {
  return { uploadsEnabled: isStorageConfigured() };
}
