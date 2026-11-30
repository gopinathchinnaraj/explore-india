// Photo management for spots and destinations. Server-only.
// Files go to object storage (lib/storage); PostgreSQL keeps URL + metadata.

import prisma from "@/lib/db/prisma";
import type { AdminActor } from "@/lib/auth/server";
import { logActivity } from "./activity";
import { FieldErrors, optBool, optString, optUrl, optEnum } from "./validate";
import { refreshCompleteness } from "./quality";
import { getSetting } from "./settings";
import { deleteAssetIfUnused, uploadImage, UploadError } from "@/lib/storage/objectStorage";
import { sizedImageUrl } from "@/lib/media/image";

import { SOURCE_TYPES } from "./constants";

export type MediaOwner = { kind: "spot"; id: number } | { kind: "destination"; id: number };

/** Check that a pasted URL really serves an image (best effort, 8s timeout). */
async function checkImageUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { method: "GET", headers: { Range: "bytes=0-1023" }, cache: "no-store", signal: AbortSignal.timeout(8000), redirect: "follow" });
    if (!res.ok && res.status !== 206) return `The link returned HTTP ${res.status}`;
    const type = res.headers.get("content-type") || "";
    if (type && !type.startsWith("image/") && !type.includes("octet-stream")) return "The link doesn't point to an image";
    return null;
  } catch {
    return "Couldn't reach that link";
  }
}

function parseMeta(body: Record<string, unknown>) {
  const e = new FieldErrors();
  const meta = {
    title: optString(e, body, "title", 160),
    caption: optString(e, body, "caption", 300),
    altText: optString(e, body, "altText", 300),
    description: optString(e, body, "description", 2000),
    attribution: optString(e, body, "attribution", 300),
    sourceUrl: optUrl(e, body, "sourceUrl"),
    sourceType: optEnum(e, body, "sourceType", SOURCE_TYPES),
    isVerified: optBool(body, "isVerified"),
  };
  return { e, meta };
}

async function nextOrder(owner: MediaOwner): Promise<number> {
  const agg =
    owner.kind === "spot"
      ? await prisma.spotImage.aggregate({ where: { spotId: owner.id, displayOrder: { lt: 1000 } }, _max: { displayOrder: true } })
      : await prisma.destinationImage.aggregate({ where: { destinationId: owner.id }, _max: { displayOrder: true } });
  return (agg._max.displayOrder ?? 0) + 1;
}

async function ownerName(owner: MediaOwner) {
  if (owner.kind === "spot") return (await prisma.spot.findUnique({ where: { id: owner.id }, select: { name: true } }))?.name ?? null;
  return (await prisma.destination.findUnique({ where: { id: owner.id }, select: { name: true } }))?.name ?? null;
}

/**
 * Add photos from uploaded files and/or pasted URLs. Returns per-item results so the UI
 * can report which ones failed without losing the rest.
 */
export async function addImages(
  owner: MediaOwner,
  input: { files: File[]; urls: string[]; meta: Record<string, unknown> },
  actor: AdminActor
): Promise<{ added: Array<{ id: number; url: string }>; failed: Array<{ item: string; error: string }>; errors?: FieldErrors }> {
  const name = await ownerName(owner);
  if (!name) return { added: [], failed: [{ item: owner.kind, error: "Not found" }] };
  const { e, meta } = parseMeta(input.meta);
  if (!e.ok) return { added: [], failed: [], errors: e };
  if (input.files.length + input.urls.length > 20) return { added: [], failed: [{ item: "batch", error: "Add at most 20 photos at a time" }] };

  const maxBytes = (await getSetting("maxUploadMb")) * 1024 * 1024;
  const added: Array<{ id: number; url: string }> = [];
  const failed: Array<{ item: string; error: string }> = [];
  let order = await nextOrder(owner);

  const items: Array<{ label: string; get: () => Promise<{ url: string; assetId: number | null; sourceType: string }> }> = [
    ...input.files.map((file) => ({
      label: file.name || "file",
      get: async () => {
        const asset = await uploadImage(file, { folder: `${owner.kind}s/${owner.id}`, uploadedBy: actor.email, maxBytes });
        return { url: asset.url, assetId: asset.id, sourceType: meta.sourceType || "MANUAL" };
      },
    })),
    ...input.urls.map((raw) => ({
      label: raw,
      get: async () => {
        const e2 = new FieldErrors();
        const url = optUrl(e2, { u: raw }, "u");
        if (!url || !/^https?:/.test(url)) throw new UploadError("Not a valid http(s) link");
        const problem = await checkImageUrl(url);
        if (problem) throw new UploadError(problem);
        return { url, assetId: null, sourceType: meta.sourceType || "OTHER" };
      },
    })),
  ];

  for (const item of items) {
    try {
      const { url, assetId, sourceType } = await item.get();
      const common = {
        caption: meta.caption ?? null,
        attribution: meta.attribution ?? null,
        sourceUrl: meta.sourceUrl ?? (assetId ? null : url),
        sourceType,
        displayOrder: order++,
        mediaAssetId: assetId,
      };
      if (owner.kind === "spot") {
        const img = await prisma.spotImage.create({
          data: {
            spotId: owner.id,
            provider: assetId ? "upload" : "manual_url",
            imageUrl: url,
            title: meta.title ?? null,
            altText: meta.altText ?? null,
            description: meta.description ?? null,
            isVerified: meta.isVerified ?? false,
            ...common,
          },
        });
        added.push({ id: img.id, url });
      } else {
        const img = await prisma.destinationImage.create({
          data: { destinationId: owner.id, url, alt: meta.altText ?? null, source: assetId ? "upload" : "manual_url", ...common },
        });
        added.push({ id: img.id, url });
      }
    } catch (err) {
      failed.push({ item: item.label, error: err instanceof Error ? err.message : String(err) });
    }
  }

  if (added.length) {
    // First photo of a place with no cover becomes the cover
    if (owner.kind === "spot") {
      const spot = await prisma.spot.findUnique({ where: { id: owner.id }, select: { coverImageUrl: true } });
      if (!spot?.coverImageUrl) await setCover(owner, added[0].id, actor, { silent: true });
      await refreshCompleteness([owner.id]);
    } else {
      const d = await prisma.destination.findUnique({ where: { id: owner.id }, select: { coverImageUrl: true } });
      if (!d?.coverImageUrl) await setCover(owner, added[0].id, actor, { silent: true });
    }
    await logActivity(actor, "photo.upload", { type: owner.kind, id: owner.id, name }, { count: added.length, uploaded: input.files.length, linked: input.urls.length });
  }
  return { added, failed };
}

export async function updateImage(owner: MediaOwner, imageId: number, body: Record<string, unknown>, actor: AdminActor) {
  const { e, meta } = parseMeta(body);
  if (!e.ok) return { errors: e };
  const clean = Object.fromEntries(Object.entries(meta).filter(([, v]) => v !== undefined));
  if (owner.kind === "spot") {
    const res = await prisma.spotImage.updateMany({ where: { id: imageId, spotId: owner.id }, data: clean });
    if (!res.count) return { notFound: true as const };
  } else {
    const { altText, title: _t, description: _d, isVerified: _v, ...rest } = clean as Record<string, unknown>;
    void _t; void _d; void _v;
    const res = await prisma.destinationImage.updateMany({ where: { id: imageId, destinationId: owner.id }, data: { ...rest, ...(altText !== undefined ? { alt: altText as string | null } : {}) } });
    if (!res.count) return { notFound: true as const };
  }
  await logActivity(actor, meta.isVerified ? "photo.verify" : "photo.update", { type: owner.kind, id: owner.id, name: await ownerName(owner) }, { imageId, fields: Object.keys(clean) });
  if (owner.kind === "spot") await refreshCompleteness([owner.id]);
  return { ok: true as const };
}

export async function reorderImages(owner: MediaOwner, orderedIds: number[], actor: AdminActor) {
  const ids = orderedIds.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const existing =
    owner.kind === "spot"
      ? (await prisma.spotImage.findMany({ where: { spotId: owner.id }, select: { id: true } })).map((r) => r.id)
      : (await prisma.destinationImage.findMany({ where: { destinationId: owner.id }, select: { id: true } })).map((r) => r.id);
  const valid = ids.filter((id) => existing.includes(id));
  await prisma.$transaction(
    valid.map((id, i) =>
      owner.kind === "spot"
        ? prisma.spotImage.update({ where: { id }, data: { displayOrder: i + 1 } })
        : prisma.destinationImage.update({ where: { id }, data: { displayOrder: i + 1 } })
    )
  );
  await logActivity(actor, "photo.reorder", { type: owner.kind, id: owner.id, name: await ownerName(owner) }, { count: valid.length });
  return { ok: true as const };
}

export async function setCover(owner: MediaOwner, imageId: number, actor: AdminActor, opts: { silent?: boolean } = {}) {
  if (owner.kind === "spot") {
    const img = await prisma.spotImage.findFirst({ where: { id: imageId, spotId: owner.id } });
    if (!img) return { notFound: true as const };
    const url = sizedImageUrl(img.imageUrl, 1200, 900) || img.imageUrl;
    await prisma.$transaction([
      prisma.spotImage.updateMany({ where: { spotId: owner.id }, data: { isPrimary: false } }),
      prisma.spotImage.update({ where: { id: imageId }, data: { isPrimary: true } }),
      prisma.spot.update({ where: { id: owner.id }, data: { coverImageUrl: url } }),
    ]);
  } else {
    const img = await prisma.destinationImage.findFirst({ where: { id: imageId, destinationId: owner.id } });
    if (!img) return { notFound: true as const };
    await prisma.$transaction([
      prisma.destinationImage.updateMany({ where: { destinationId: owner.id }, data: { isPrimary: false } }),
      prisma.destinationImage.update({ where: { id: imageId }, data: { isPrimary: true } }),
      prisma.destination.update({ where: { id: owner.id }, data: { coverImageUrl: img.url } }),
    ]);
  }
  if (!opts.silent) await logActivity(actor, "photo.set_cover", { type: owner.kind, id: owner.id, name: await ownerName(owner) }, { imageId });
  return { ok: true as const };
}

export async function removeImage(owner: MediaOwner, imageId: number, actor: AdminActor) {
  let assetId: number | null = null;
  let wasCover = false;
  if (owner.kind === "spot") {
    const img = await prisma.spotImage.findFirst({ where: { id: imageId, spotId: owner.id } });
    if (!img) return { notFound: true as const };
    assetId = img.mediaAssetId;
    wasCover = img.isPrimary;
    await prisma.spotImage.delete({ where: { id: imageId } });
    if (wasCover) {
      const next = await prisma.spotImage.findFirst({ where: { spotId: owner.id }, orderBy: [{ displayOrder: "asc" }, { id: "asc" }] });
      if (next) await setCover(owner, next.id, actor, { silent: true });
      else await prisma.spot.update({ where: { id: owner.id }, data: { coverImageUrl: null } });
    }
    await refreshCompleteness([owner.id]);
  } else {
    const img = await prisma.destinationImage.findFirst({ where: { id: imageId, destinationId: owner.id } });
    if (!img) return { notFound: true as const };
    assetId = img.mediaAssetId;
    wasCover = img.isPrimary;
    await prisma.destinationImage.delete({ where: { id: imageId } });
    if (wasCover) {
      const next = await prisma.destinationImage.findFirst({ where: { destinationId: owner.id }, orderBy: [{ displayOrder: "asc" }, { id: "asc" }] });
      if (next) await setCover(owner, next.id, actor, { silent: true });
    }
  }
  if (assetId) await deleteAssetIfUnused(assetId);
  await logActivity(actor, "photo.remove", { type: owner.kind, id: owner.id, name: await ownerName(owner) }, { imageId, wasCover });
  return { ok: true as const };
}

/** Parse a multipart (files + fields) or JSON ({ urls, ...meta }) request body. */
export async function readImageRequest(request: Request): Promise<{ files: File[]; urls: string[]; meta: Record<string, unknown> }> {
  const type = request.headers.get("content-type") || "";
  if (type.includes("multipart/form-data")) {
    const form = await request.formData();
    const files = form.getAll("files").filter((f): f is File => typeof f !== "string");
    const urls = String(form.get("urls") || "")
      .split(/\s+/)
      .map((u) => u.trim())
      .filter(Boolean);
    const meta: Record<string, unknown> = {};
    for (const [k, v] of form.entries()) if (k !== "files" && k !== "urls" && typeof v === "string") meta[k] = v;
    return { files, urls, meta };
  }
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const raw = Array.isArray(body.urls) ? body.urls : body.url ? [body.url] : [];
  const urls = raw.flatMap((u) => String(u).split(/\s+/)).map((u) => u.trim()).filter(Boolean);
  const { urls: _u, url: _one, ...meta } = body;
  void _u; void _one;
  return { files: [], urls, meta };
}
