// Content proposals: values from SerpApi, AI or visitors that differ from approved content.
// They never overwrite anything until an admin accepts them. Server-only.

import prisma from "@/lib/db/prisma";
import { Prisma } from "@prisma/client";
import type { AdminActor } from "@/lib/auth/server";
import { logActivity } from "./activity";
import { updateSpot } from "./spotAdmin";
import { updateDestination } from "./destinationAdmin";
import { SOURCE_LABELS } from "./constants";

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const asJson = (v: unknown) => (v === undefined ? Prisma.JsonNull : (JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue));

/**
 * Record a suggested change. Idempotent: no proposal is created when the value already
 * matches, or when the same value is already waiting for review.
 */
export async function proposeChange(p: {
  entityType: "spot" | "destination";
  entityId: number;
  field: string;
  currentValue: unknown;
  proposedValue: unknown;
  source: string;
  sourceUrl?: string | null;
  note?: string | null;
}): Promise<boolean> {
  if (p.proposedValue === null || p.proposedValue === undefined || p.proposedValue === "") return false;
  if (same(p.currentValue, p.proposedValue)) return false;
  const pending = await prisma.contentProposal.findMany({
    where: { entityType: p.entityType, entityId: p.entityId, field: p.field, status: { in: ["PENDING", "DISMISSED"] } },
    select: { proposedValue: true, status: true },
  });
  // Don't re-suggest something already waiting, or something an admin already dismissed
  if (pending.some((x) => same(x.proposedValue, p.proposedValue))) return false;
  await prisma.contentProposal.create({
    data: {
      entityType: p.entityType,
      entityId: p.entityId,
      field: p.field,
      currentValue: asJson(p.currentValue),
      proposedValue: asJson(p.proposedValue),
      source: p.source,
      sourceUrl: p.sourceUrl ?? null,
      note: p.note ?? null,
    },
  });
  return true;
}

export async function resolveProposal(id: number, action: "accept" | "dismiss", actor: AdminActor): Promise<{ ok: true } | { error: string; status: number }> {
  const p = await prisma.contentProposal.findUnique({ where: { id } });
  if (!p) return { error: "Suggestion not found", status: 404 };
  if (p.status !== "PENDING") return { error: "This suggestion was already handled", status: 409 };

  if (action === "accept") {
    const value = p.proposedValue as unknown;
    if (p.entityType === "spot" && p.field === "aiReviewSummary") {
      const existing = await prisma.spotFact.findFirst({ where: { spotId: p.entityId, factType: "ai_review_summary" } });
      if (existing) await prisma.spotFact.update({ where: { id: existing.id }, data: { content: String(value), source: "AI_GENERATED" } });
      else await prisma.spotFact.create({ data: { spotId: p.entityId, factType: "ai_review_summary", title: "AI summary of reviews", content: String(value), source: "AI_GENERATED" } });
    } else if (p.entityType === "spot") {
      const r = await updateSpot(p.entityId, { [p.field]: value }, actor, { source: p.source, description: `Accepted ${SOURCE_LABELS[p.source] || p.source} suggestion for ${p.field}` });
      if (r.notFound) return { error: "Spot not found", status: 404 };
      if (r.errors) return { error: r.errors.message, status: 400 };
    } else if (p.entityType === "destination") {
      const r = await updateDestination(p.entityId, { [p.field]: value }, actor);
      if ("notFound" in r) return { error: "Destination not found", status: 404 };
      if (r.errors) return { error: r.errors.message, status: 400 };
    }
  }

  await prisma.contentProposal.update({ where: { id }, data: { status: action === "accept" ? "ACCEPTED" : "DISMISSED", resolvedBy: actor.email, resolvedAt: new Date() } });
  await logActivity(actor, `proposal.${action}`, { type: p.entityType as "spot", id: p.entityId }, { field: p.field, source: p.source });
  return { ok: true };
}

/** Who last set a field on a spot, from its fieldSources stamp. */
export function fieldSourceOf(fieldSources: unknown, field: string): string | null {
  if (!fieldSources || typeof fieldSources !== "object") return null;
  const entry = (fieldSources as Record<string, { source?: string }>)[field];
  return entry?.source ?? null;
}
