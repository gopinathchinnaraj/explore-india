// GET  /api/admin/campaigns — saved campaign links
// POST /api/admin/campaigns — { name, utmSource, utmMedium, utmCampaign, utmTerm?, utmContent?, landingPath?, notes? }
// Admin-only (analytics.view)

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { invalid, json, readJson, serverError } from "@/lib/admin/http";
import { FieldErrors, optString, reqString } from "@/lib/admin/validate";
import { logActivity } from "@/lib/admin/activity";

const token = (s: string) => s.trim().toLowerCase().replace(/\s+/g, "_").replace(/[^a-z0-9_\-.]/g, "");

export async function GET() {
  const guard = await requireAdminApi("analytics.view");
  if (!guard.authorized) return guard.response;
  try {
    return json({ campaigns: await prisma.campaign.findMany({ orderBy: { createdAt: "desc" } }) });
  } catch (error) {
    return serverError("GET /api/admin/campaigns", error);
  }
}

export async function POST(request: NextRequest) {
  const guard = await requireAdminApi("analytics.view");
  if (!guard.authorized) return guard.response;
  const body = await readJson(request);
  const e = new FieldErrors();
  const name = reqString(e, body, "name", 120);
  const src = reqString(e, body, "utmSource", 80);
  const med = reqString(e, body, "utmMedium", 80);
  const camp = reqString(e, body, "utmCampaign", 80);
  const term = optString(e, body, "utmTerm", 80);
  const content = optString(e, body, "utmContent", 80);
  const landing = optString(e, body, "landingPath", 300) || "/";
  const notes = optString(e, body, "notes", 500);
  if (!landing.startsWith("/") || landing.startsWith("//")) e.add("landingPath", "must be a path on this site, like / or /?dest=hampi");
  if (!e.ok || !name || !src || !med || !camp) return invalid(e);
  try {
    const campaign = await prisma.campaign.create({
      data: { name, utmSource: token(src), utmMedium: token(med), utmCampaign: token(camp), utmTerm: term ? token(term) : null, utmContent: content ? token(content) : null, landingPath: landing, notes: notes ?? null, createdBy: guard.actor.email },
    });
    await logActivity(guard.actor, "campaign.create", { type: "campaign", id: campaign.id, name });
    return json({ campaign }, { status: 201 });
  } catch (error) {
    return serverError("POST /api/admin/campaigns", error);
  }
}
