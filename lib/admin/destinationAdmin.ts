// Create / update / publish destinations from the admin. Server-only.

import prisma from "@/lib/db/prisma";
import { Prisma } from "@prisma/client";
import type { AdminActor } from "@/lib/auth/server";
import { logActivity, recordRevision, changedFields } from "./activity";
import { FieldErrors, optBool, optIdList, optNumber, optString, optUrl, reqString, slugify, isValidSlug, uniqueSlug, validCoords } from "./validate";
import { validateDestinationForApproval, type ApprovalIssue } from "./quality";
import { getSetting } from "./settings";

export const DESTINATION_STATUSES = ["DRAFT", "PENDING_REVIEW", "APPROVED", "REJECTED", "ARCHIVED"] as const;
export type DestinationStatus = (typeof DESTINATION_STATUSES)[number];

/** Fields tracked in revision history. */
const TRACKED = [
  "name", "slug", "shortDescription", "description", "countryId", "stateId", "districtId", "region", "latitude", "longitude",
  "address", "coverImageUrl", "isFeatured", "seoTitle", "seoDescription", "canonicalUrl", "socialImageUrl",
] as const;

async function resolveDistrict(e: FieldErrors, body: Record<string, unknown>, stateId: number | undefined): Promise<number | null | undefined> {
  if ("districtId" in body) {
    const id = optNumber(e, body, "districtId", { int: true, min: 1 });
    if (id === null || id === undefined) return id;
    const d = await prisma.district.findUnique({ where: { id }, select: { stateId: true } });
    if (!d) e.add("districtId", "not found");
    else if (stateId && d.stateId !== stateId) e.add("districtId", "belongs to a different state");
    return id;
  }
  const name = optString(e, body, "districtName", 120);
  if (name === undefined) return undefined;
  if (name === null) return null;
  if (!stateId) {
    e.add("districtName", "needs a state");
    return undefined;
  }
  const existing = await prisma.district.findFirst({ where: { stateId, name: { equals: name, mode: "insensitive" } }, select: { id: true } });
  if (existing) return existing.id;
  const slug = await uniqueSlug(name, async (s) => Boolean(await prisma.district.findUnique({ where: { slug: s } })));
  return (await prisma.district.create({ data: { name, slug, stateId } })).id;
}

/** Parse a destination body. `partial` = PATCH semantics (only provided fields). */
export async function parseDestinationInput(body: Record<string, unknown>, partial: boolean, current?: { stateId: number; countryId: number }) {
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

  for (const [f, max] of [["shortDescription", 300], ["region", 120], ["address", 300], ["seoTitle", 70], ["seoDescription", 170]] as const) {
    const v = optString(e, body, f, max);
    if (v !== undefined) data[f] = v;
  }
  const description = optString(e, body, "description", 20000);
  if (description !== undefined) data.description = description;
  for (const f of ["coverImageUrl", "canonicalUrl", "socialImageUrl"] as const) {
    const v = optUrl(e, body, f);
    if (v !== undefined) data[f] = v;
  }
  const featured = optBool(body, "isFeatured");
  if (featured !== undefined) data.isFeatured = featured;

  const lat = optNumber(e, body, "latitude", { min: -90, max: 90 });
  const lng = optNumber(e, body, "longitude", { min: -180, max: 180 });
  if (lat !== undefined) data.latitude = lat;
  if (lng !== undefined) data.longitude = lng;
  if (!partial && (lat === undefined || lat === null || lng === undefined || lng === null)) e.add("coordinates", "pick the location on the map");
  if (typeof lat === "number" && typeof lng === "number" && !validCoords(lat, lng)) e.add("coordinates", "must be inside India");
  if (lat === null || lng === null) e.add("coordinates", "can't be cleared");

  const stateId = optNumber(e, body, "stateId", { int: true, min: 1 });
  if (stateId === null) e.add("stateId", "is required");
  if (!partial && stateId === undefined) e.add("stateId", "is required");
  let countryId: number | undefined = current?.countryId;
  if (typeof stateId === "number") {
    const st = await prisma.state.findUnique({ where: { id: stateId }, select: { countryId: true } });
    if (!st) e.add("stateId", "not found");
    else {
      data.stateId = stateId;
      countryId = st.countryId;
      data.countryId = st.countryId;
    }
  }
  const districtId = await resolveDistrict(e, body, typeof stateId === "number" ? stateId : current?.stateId);
  if (districtId !== undefined) data.districtId = districtId;
  if (!partial && !countryId) e.add("stateId", "is required");

  const categoryIds = optIdList(e, body, "categoryIds");
  return { errors: e, data, categoryIds };
}

export async function createDestination(body: Record<string, unknown>, actor: AdminActor) {
  const { errors, data, categoryIds } = await parseDestinationInput(body, false);
  if (!errors.ok) return { errors };

  const slug = (data.slug as string) || (await uniqueSlug(data.name as string, async (s) => Boolean(await prisma.destination.findUnique({ where: { slug: s } }))));
  if (data.slug && (await prisma.destination.findUnique({ where: { slug } }))) {
    errors.add("slug", "is already used by another destination");
    return { errors };
  }
  const status = (await getSetting("defaultSpotStatus")) === "PENDING_REVIEW" ? "PENDING_REVIEW" : "DRAFT";

  const dest = await prisma.destination.create({
    data: {
      ...(data as Prisma.DestinationUncheckedCreateInput),
      slug,
      status,
      isActive: false,
      sourceType: "MANUAL",
      createdById: actor.email,
      updatedById: actor.email,
      ...(categoryIds?.length ? { categories: { create: categoryIds.map((categoryId) => ({ categoryId })) } } : {}),
    },
  });
  await logActivity(actor, "destination.create", { type: "destination", id: dest.id, name: dest.name });
  return { destination: dest };
}

export async function updateDestination(id: number, body: Record<string, unknown>, actor: AdminActor) {
  const before = await prisma.destination.findUnique({ where: { id }, include: { categories: { select: { categoryId: true } } } });
  if (!before) return { notFound: true as const };
  const { errors, data, categoryIds } = await parseDestinationInput(body, true, before);
  if (!errors.ok) return { errors };
  if (data.slug && data.slug !== before.slug && (await prisma.destination.findUnique({ where: { slug: data.slug as string } }))) {
    errors.add("slug", "is already used by another destination");
    return { errors };
  }

  const tracked: Record<string, unknown> = {};
  for (const k of TRACKED) tracked[k] = (before as Record<string, unknown>)[k];
  tracked.categoryIds = before.categories.map((c) => c.categoryId).sort((a, b) => a - b);
  const proposedTracked: Record<string, unknown> = { ...data };
  if (categoryIds) proposedTracked.categoryIds = [...categoryIds].sort((a, b) => a - b);
  const { previous, next } = changedFields(tracked, proposedTracked);

  if (Object.keys(next).length === 0) return { destination: before, changed: [] as string[] };

  const updated = await prisma.$transaction(async (tx) => {
    if (categoryIds) {
      await tx.destinationCategory.deleteMany({ where: { destinationId: id } });
      if (categoryIds.length) await tx.destinationCategory.createMany({ data: categoryIds.map((categoryId) => ({ destinationId: id, categoryId })) });
    }
    return tx.destination.update({ where: { id }, data: { ...(data as Prisma.DestinationUncheckedUpdateInput), updatedById: actor.email } });
  });

  await recordRevision({ entityType: "destination", entityId: id, previous, next, actor });
  await logActivity(actor, "destination.update", { type: "destination", id, name: updated.name }, { fields: Object.keys(next) });
  return { destination: updated, changed: Object.keys(next) };
}

export async function setDestinationStatus(
  id: number,
  status: DestinationStatus,
  actor: AdminActor,
  opts: { force?: boolean } = {}
): Promise<{ ok: true } | { ok: false; issues: ApprovalIssue[] } | { notFound: true }> {
  const d = await prisma.destination.findUnique({ where: { id }, select: { name: true, status: true } });
  if (!d) return { notFound: true };
  if (status === "APPROVED") {
    const issues = await validateDestinationForApproval(id);
    // With checks enforced, blocking issues stop approval unless the admin explicitly overrides
    // (the override is recorded in the activity log).
    if (issues.some((i) => i.blocking) && !opts.force && (await getSetting("enforceApprovalChecks"))) {
      return { ok: false, issues };
    }
  }
  await prisma.destination.update({ where: { id }, data: { status, isActive: status === "APPROVED", updatedById: actor.email } });
  await recordRevision({ entityType: "destination", entityId: id, previous: { status: d.status }, next: { status }, actor, description: `Status ${d.status} → ${status}` });
  await logActivity(actor, `destination.${status.toLowerCase()}`, { type: "destination", id, name: d.name }, { from: d.status, force: Boolean(opts.force) });
  return { ok: true };
}

export function isDestinationStatus(v: unknown): v is DestinationStatus {
  return typeof v === "string" && (DESTINATION_STATUSES as readonly string[]).includes(v);
}

export { slugify };
