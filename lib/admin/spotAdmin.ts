// Create / update / publish spots from the admin. Server-only.
// Every edit records a revision (changed fields only), stamps field sources and is logged.

import prisma from "@/lib/db/prisma";
import { Prisma } from "@prisma/client";
import type { AdminActor } from "@/lib/auth/server";
import { changedFields, logActivity, recordRevision, stampFieldSources } from "./activity";
import { FieldErrors, isValidSlug, optBool, optEmail, optIdList, optNumber, optString, optUrl, reqString, uniqueSlug, validCoords } from "./validate";
import { findSpotDuplicates, refreshCompleteness, validateSpotForApproval, type ApprovalIssue, type DuplicateMatch } from "./quality";
import { getSetting } from "./settings";
import { setSpotStatus, isSpotStatus, type SpotStatus } from "@/lib/services/spotStatusService";
import { computeNearbyForSpots } from "@/lib/services/spotService";

export const SPOT_TEXT_FIELDS: Array<[string, number]> = [
  ["shortDescription", 300],
  ["address", 300],
  ["city", 120],
  ["district", 120],
  ["entryFee", 300],
  ["openingHours", 500],
  ["bestTimeToVisit", 300],
  ["contactPhone", 40],
  ["seoTitle", 70],
  ["seoDescription", 170],
];
const LONG_TEXT_FIELDS = ["description", "accessibilityInfo", "howToReach"];
const URL_FIELDS = ["coverImageUrl", "website", "canonicalUrl", "socialImageUrl"];
const BOOL_FIELDS = ["entryFeeVerified", "openingHoursVerified", "isFeatured"];

/** Fields kept in revision history and field-source tracking. */
export const SPOT_TRACKED = [
  "name", "slug", "destinationId", "shortDescription", "description", "address", "city", "district", "latitude", "longitude",
  "entryFee", "entryFeeVerified", "openingHours", "openingHoursVerified", "bestTimeToVisit", "visitDurationMinutes",
  "accessibilityInfo", "howToReach", "contactPhone", "contactEmail", "website", "coverImageUrl", "isFeatured",
  "seoTitle", "seoDescription", "canonicalUrl", "socialImageUrl",
] as const;

export async function parseSpotInput(body: Record<string, unknown>, partial: boolean) {
  const e = new FieldErrors();
  const data: Record<string, unknown> = {};

  const name = partial ? optString(e, body, "name", 160) : reqString(e, body, "name", 160);
  if (name === null) e.add("name", "can't be empty");
  else if (name !== undefined) data.name = name;

  const slug = optString(e, body, "slug", 80);
  if (slug) {
    if (!isValidSlug(slug)) e.add("slug", "use lowercase letters, numbers and dashes");
    else data.slug = slug;
  }

  const destinationId = optNumber(e, body, "destinationId", { int: true, min: 1 });
  if (destinationId === null || (!partial && destinationId === undefined)) e.add("destinationId", "is required");
  else if (destinationId !== undefined) {
    if (!(await prisma.destination.findUnique({ where: { id: destinationId }, select: { id: true } }))) e.add("destinationId", "not found");
    else data.destinationId = destinationId;
  }

  for (const [f, max] of SPOT_TEXT_FIELDS) {
    const v = optString(e, body, f, max);
    if (v !== undefined) data[f] = v;
  }
  for (const f of LONG_TEXT_FIELDS) {
    const v = optString(e, body, f, 20000);
    if (v !== undefined) data[f] = v;
  }
  for (const f of URL_FIELDS) {
    const v = optUrl(e, body, f);
    if (v !== undefined) data[f] = v;
  }
  for (const f of BOOL_FIELDS) {
    const v = optBool(body, f);
    if (v !== undefined) data[f] = v;
  }
  const email = optEmail(e, body, "contactEmail");
  if (email !== undefined) data.contactEmail = email;
  const minutes = optNumber(e, body, "visitDurationMinutes", { int: true, min: 5, max: 7 * 24 * 60 });
  if (minutes !== undefined) data.visitDurationMinutes = minutes;

  const lat = optNumber(e, body, "latitude", { min: -90, max: 90 });
  const lng = optNumber(e, body, "longitude", { min: -180, max: 180 });
  if (lat === null || lng === null) e.add("coordinates", "can't be cleared");
  if (!partial && (lat == null || lng == null)) e.add("coordinates", "pick the location on the map");
  if (typeof lat === "number" && typeof lng === "number" && !validCoords(lat, lng)) e.add("coordinates", "must be inside India");
  if (typeof lat === "number") data.latitude = lat;
  if (typeof lng === "number") data.longitude = lng;

  const categoryIds = optIdList(e, body, "categoryIds");
  return { errors: e, data, categoryIds };
}

export async function createSpot(
  body: Record<string, unknown>,
  actor: AdminActor,
  opts: { source?: string; skipDuplicateCheck?: boolean } = {}
): Promise<{ errors?: FieldErrors; duplicates?: DuplicateMatch[]; spot?: { id: number; slug: string; name: string; status: string } }> {
  const { errors, data, categoryIds } = await parseSpotInput(body, false);
  if (!errors.ok) return { errors };

  if (!opts.skipDuplicateCheck && body.confirmNotDuplicate !== true) {
    const duplicates = await findSpotDuplicates({
      name: data.name as string,
      destinationId: data.destinationId as number,
      latitude: data.latitude as number,
      longitude: data.longitude as number,
      address: (data.address as string) || null,
    });
    if (duplicates.some((d) => d.confidence >= 60)) return { duplicates };
  }

  if (data.slug && (await prisma.spot.findUnique({ where: { slug: data.slug as string } }))) {
    errors.add("slug", "is already used by another spot");
    return { errors };
  }
  const slug = (data.slug as string) || (await uniqueSlug(data.name as string, async (s) => Boolean(await prisma.spot.findUnique({ where: { slug: s } }))));
  const requested = body.status;
  const status: SpotStatus = requested === "PENDING_REVIEW" || requested === "DRAFT" ? requested : await getSetting("defaultSpotStatus");
  const source = opts.source ?? "MANUAL";
  const fields = Object.keys(data).filter((k) => (SPOT_TRACKED as readonly string[]).includes(k));

  const spot = await prisma.spot.create({
    data: {
      ...(data as Prisma.SpotUncheckedCreateInput),
      slug,
      status,
      isActive: false,
      isVerified: false,
      discoverySource: source === "MANUAL" ? "MANUAL" : source,
      fieldSources: stampFieldSources(null, fields, source, actor),
      createdById: actor.email,
      updatedById: actor.email,
      ...(categoryIds?.length ? { categories: { create: categoryIds.map((categoryId) => ({ categoryId })) } } : {}),
    },
    select: { id: true, slug: true, name: true, status: true },
  });

  await refreshCompleteness([spot.id]);
  await logActivity(actor, "spot.create", { type: "spot", id: spot.id, name: spot.name }, { status, source });
  return { spot };
}

export async function updateSpot(
  id: number,
  body: Record<string, unknown>,
  actor: AdminActor,
  opts: { source?: string; description?: string; restoredFromId?: number } = {}
): Promise<{ notFound?: true; errors?: FieldErrors; changed?: string[] }> {
  const before = await prisma.spot.findUnique({ where: { id }, include: { categories: { select: { categoryId: true } } } });
  if (!before) return { notFound: true };
  const { errors, data, categoryIds } = await parseSpotInput(body, true);
  if (!errors.ok) return { errors };
  if (data.slug && data.slug !== before.slug && (await prisma.spot.findUnique({ where: { slug: data.slug as string } }))) {
    errors.add("slug", "is already used by another spot");
    return { errors };
  }

  const tracked: Record<string, unknown> = {};
  for (const k of SPOT_TRACKED) tracked[k] = (before as Record<string, unknown>)[k];
  tracked.categoryIds = before.categories.map((c) => c.categoryId).sort((a, b) => a - b);
  const proposed: Record<string, unknown> = { ...data };
  if (categoryIds) proposed.categoryIds = [...categoryIds].sort((a, b) => a - b);
  const { previous, next } = changedFields(tracked, proposed);
  const changed = Object.keys(next);
  if (changed.length === 0) return { changed };

  const scalar: Record<string, unknown> = {};
  for (const k of changed) if (k !== "categoryIds") scalar[k] = data[k];
  const source = opts.source ?? "MANUAL";

  await prisma.$transaction(async (tx) => {
    if (next.categoryIds) {
      await tx.spotCategory.deleteMany({ where: { spotId: id } });
      if (categoryIds?.length) await tx.spotCategory.createMany({ data: categoryIds.map((categoryId) => ({ spotId: id, categoryId })) });
    }
    await tx.spot.update({
      where: { id },
      data: {
        ...(scalar as Prisma.SpotUncheckedUpdateInput),
        fieldSources: stampFieldSources(before.fieldSources, changed, source, actor),
        updatedById: actor.email,
      },
    });
  });

  await recordRevision({ entityType: "spot", entityId: id, previous, next, actor, source, description: opts.description, restoredFromId: opts.restoredFromId });
  await logActivity(actor, next.latitude !== undefined || next.longitude !== undefined ? "spot.update_coordinates" : "spot.update", { type: "spot", id, name: (data.name as string) || before.name }, { fields: changed });

  if (next.latitude !== undefined || next.longitude !== undefined) await computeNearbyForSpots([id]);
  await refreshCompleteness([id]);
  return { changed };
}

/** Status change with validation. Approval is blocked by missing required content unless forced. */
export async function changeSpotStatus(
  ids: number[],
  status: SpotStatus,
  actor: AdminActor,
  opts: { force?: boolean; note?: string } = {}
): Promise<{ updated: number[]; blocked: Array<{ id: number; name: string; issues: ApprovalIssue[] }> }> {
  const spots = await prisma.spot.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, status: true } });
  const blocked: Array<{ id: number; name: string; issues: ApprovalIssue[] }> = [];
  let allowed = spots;

  if (status === "APPROVED") {
    const enforce = await getSetting("enforceApprovalChecks");
    allowed = [];
    for (const s of spots) {
      const issues = await validateSpotForApproval(s.id);
      if (enforce && !opts.force && issues.some((i) => i.blocking)) blocked.push({ id: s.id, name: s.name, issues });
      else allowed.push(s);
    }
  }
  const toUpdate = allowed.filter((s) => s.status !== status);
  if (toUpdate.length) {
    await setSpotStatus(toUpdate.map((s) => s.id), status);
    await prisma.spot.updateMany({ where: { id: { in: toUpdate.map((s) => s.id) } }, data: { updatedById: actor.email } });
    for (const s of toUpdate) {
      await recordRevision({ entityType: "spot", entityId: s.id, previous: { status: s.status }, next: { status }, actor, description: opts.note || `Status ${s.status} → ${status}` });
      await logActivity(actor, `spot.${status.toLowerCase()}`, { type: "spot", id: s.id, name: s.name }, { from: s.status, force: Boolean(opts.force), note: opts.note });
    }
  }
  return { updated: allowed.map((s) => s.id), blocked };
}

export { isSpotStatus };
