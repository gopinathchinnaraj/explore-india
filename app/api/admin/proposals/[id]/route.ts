// POST /api/admin/proposals/[id] — { action: "accept" | "dismiss" } a suggested change
// Admin-only (content.approve)

import { NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { resolveProposal } from "@/lib/admin/proposals";
import { bad, json, readJson, routeId, serverError } from "@/lib/admin/http";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireAdminApi("content.approve");
  if (!guard.authorized) return guard.response;
  const id = await routeId(params);
  if (!id) return bad("Invalid id");
  const { action } = await readJson(request);
  if (action !== "accept" && action !== "dismiss") return bad("action must be accept or dismiss");
  try {
    const r = await resolveProposal(id, action, guard.actor);
    if ("error" in r) return bad(r.error, r.status);
    return json({ success: true });
  } catch (error) {
    return serverError(`POST /api/admin/proposals/${id}`, error);
  }
}
