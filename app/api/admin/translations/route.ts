// /api/admin/translations — multilingual content beside the English original
//
// GET    ?entityType=spot|destination&entityId=&language=   fields with original text + translation
// PUT    { entityType, entityId, language, field, value, isApproved? }   save (and optionally approve)
// POST   { entityType, entityId, language, field, action: "ai" }        AI draft (saved unapproved)
// DELETE { entityType, entityId, language, field }
//
// The original text is never modified. Each translation stores a hash of the original it was
// made from, so the editor can flag translations that went stale.

import { NextRequest } from "next/server";
import { createHash } from "crypto";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { bad, json, readJson, serverError } from "@/lib/admin/http";
import { logActivity } from "@/lib/admin/activity";
import { LANGUAGES } from "@/lib/admin/constants";
import { AiUnavailableError, translate } from "@/lib/ai/contentAssist";

const FIELDS: Record<"spot" | "destination", Array<[string, string]>> = {
  spot: [
    ["name", "Name"],
    ["shortDescription", "Short description"],
    ["description", "Description"],
    ["howToReach", "How to reach"],
    ["accessibilityInfo", "Accessibility"],
    ["bestTimeToVisit", "Best time to visit"],
    ["openingHours", "Opening hours"],
    ["entryFee", "Entry fee"],
  ],
  destination: [
    ["name", "Name"],
    ["shortDescription", "Short description"],
    ["description", "Description"],
  ],
};
const hash = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 16);

function parse(input: Record<string, unknown>) {
  const entityType = input.entityType === "destination" ? "destination" : input.entityType === "spot" ? "spot" : null;
  const entityId = Number(input.entityId);
  const language = String(input.language || "");
  if (!entityType) return { error: "entityType must be spot or destination" } as const;
  if (!Number.isInteger(entityId) || entityId <= 0) return { error: "entityId is required" } as const;
  if (!LANGUAGES.some(([c]) => c === language) || language === "en") return { error: "Unsupported language" } as const;
  return { entityType, entityId, language } as const;
}

async function originals(entityType: "spot" | "destination", entityId: number): Promise<Record<string, string> | null> {
  const row =
    entityType === "spot"
      ? await prisma.spot.findUnique({ where: { id: entityId }, select: { name: true, shortDescription: true, description: true, howToReach: true, accessibilityInfo: true, bestTimeToVisit: true, openingHours: true, entryFee: true } })
      : await prisma.destination.findUnique({ where: { id: entityId }, select: { name: true, shortDescription: true, description: true } });
  if (!row) return null;
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, (v as string | null) || ""]));
}

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi();
  if (!guard.authorized) return guard.response;
  const q = parse(Object.fromEntries(request.nextUrl.searchParams));
  if ("error" in q) return bad(q.error!);
  try {
    const orig = await originals(q.entityType, q.entityId);
    if (!orig) return bad("Not found", 404);
    const rows = await prisma.contentTranslation.findMany({ where: { entityType: q.entityType, entityId: q.entityId, language: q.language } });
    const byField = new Map(rows.map((r) => [r.field, r]));
    return json({
      fields: FIELDS[q.entityType].map(([field, label]) => {
        const t = byField.get(field);
        const original = orig[field] || "";
        return {
          field,
          label,
          original,
          translation: t ? { id: t.id, value: t.value, isApproved: t.isApproved, sourceType: t.sourceType, stale: Boolean(t.sourceHash && original && t.sourceHash !== hash(original)), updatedBy: t.updatedBy } : null,
        };
      }),
    });
  } catch (error) {
    return serverError("GET /api/admin/translations", error);
  }
}

async function save(q: { entityType: "spot" | "destination"; entityId: number; language: string }, field: string, value: string, sourceType: string, isApproved: boolean, by: string | null) {
  const orig = await originals(q.entityType, q.entityId);
  if (!orig) throw new Error("Not found");
  return prisma.contentTranslation.upsert({
    where: { entityType_entityId_field_language: { entityType: q.entityType, entityId: q.entityId, field, language: q.language } },
    create: { ...q, field, value, sourceType, isApproved, sourceHash: hash(orig[field] || ""), updatedBy: by },
    update: { value, sourceType, isApproved, sourceHash: hash(orig[field] || ""), updatedBy: by },
  });
}

export async function PUT(request: NextRequest) {
  const body = await readJson(request);
  const guard = await requireAdminApi(body.isApproved === true ? "content.approve" : "content.edit");
  if (!guard.authorized) return guard.response;
  const q = parse(body);
  if ("error" in q) return bad(q.error!);
  const field = String(body.field || "");
  if (!FIELDS[q.entityType].some(([f]) => f === field)) return bad("Unknown field");
  const value = typeof body.value === "string" ? body.value.trim().slice(0, 20000) : "";
  if (!value) return bad("Translation can't be empty");
  try {
    const existing = await prisma.contentTranslation.findUnique({ where: { entityType_entityId_field_language: { entityType: q.entityType, entityId: q.entityId, field, language: q.language } } });
    // Editing an AI draft by hand makes it a manual translation; any edit needs re-approval
    const sourceType = existing && existing.value === value ? existing.sourceType : "MANUAL";
    const t = await save(q, field, value, sourceType, body.isApproved === true, guard.actor.email);
    await logActivity(guard.actor, body.isApproved ? "translation.approve" : "translation.save", { type: q.entityType, id: q.entityId }, { field, language: q.language });
    return json({ translation: t });
  } catch (error) {
    return serverError("PUT /api/admin/translations", error);
  }
}

export async function POST(request: NextRequest) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  const body = await readJson(request);
  const q = parse(body);
  if ("error" in q) return bad(q.error!);
  const field = String(body.field || "");
  if (!FIELDS[q.entityType].some(([f]) => f === field)) return bad("Unknown field");
  try {
    const orig = await originals(q.entityType, q.entityId);
    if (!orig) return bad("Not found", 404);
    if (!orig[field]) return bad("The original is empty");
    const value = await translate(orig[field], q.language);
    await save(q, field, value, "AI_GENERATED", false, guard.actor.email);
    await logActivity(guard.actor, "translation.ai_draft", { type: q.entityType, id: q.entityId }, { field, language: q.language });
    return json({ value });
  } catch (error) {
    if (error instanceof AiUnavailableError) return bad(error.message, 503);
    return serverError("POST /api/admin/translations", error);
  }
}

export async function DELETE(request: NextRequest) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  const body = await readJson(request);
  const q = parse(body);
  if ("error" in q) return bad(q.error!);
  const field = String(body.field || "");
  try {
    await prisma.contentTranslation.deleteMany({ where: { entityType: q.entityType, entityId: q.entityId, language: q.language, field } });
    await logActivity(guard.actor, "translation.delete", { type: q.entityType, id: q.entityId }, { field, language: q.language });
    return json({ success: true });
  } catch (error) {
    return serverError("DELETE /api/admin/translations", error);
  }
}
