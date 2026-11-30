// GET  /api/admin/geo — countries, states and districts for location pickers
// POST /api/admin/geo — { type: "state" | "district", name, parentId } add a state or district
// Admin-only

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { bad, json, readJson, serverError } from "@/lib/admin/http";
import { logActivity } from "@/lib/admin/activity";
import { uniqueSlug } from "@/lib/admin/validate";

export async function GET() {
  const guard = await requireAdminApi();
  if (!guard.authorized) return guard.response;
  try {
    const [countries, states, districts] = await Promise.all([
      prisma.country.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, code: true } }),
      prisma.state.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, countryId: true } }),
      prisma.district.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, stateId: true } }),
    ]);
    return json({ countries, states, districts });
  } catch (error) {
    return serverError("GET /api/admin/geo", error);
  }
}

export async function POST(request: NextRequest) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  const body = await readJson(request);
  const name = String(body.name || "").trim().slice(0, 120);
  const parentId = Number(body.parentId);
  if (!name) return bad("name is required");
  if (!Number.isInteger(parentId) || parentId <= 0) return bad("parentId is required");

  try {
    if (body.type === "state") {
      if (!(await prisma.country.findUnique({ where: { id: parentId } }))) return bad("Country not found", 404);
      const existing = await prisma.state.findFirst({ where: { countryId: parentId, name: { equals: name, mode: "insensitive" } } });
      if (existing) return json({ state: existing });
      const slug = await uniqueSlug(name, async (s) => Boolean(await prisma.state.findUnique({ where: { slug: s } })));
      const state = await prisma.state.create({ data: { name, slug, countryId: parentId } });
      await logActivity(guard.actor, "geo.create_state", undefined, { name });
      return json({ state }, { status: 201 });
    }
    if (body.type === "district") {
      if (!(await prisma.state.findUnique({ where: { id: parentId } }))) return bad("State not found", 404);
      const existing = await prisma.district.findFirst({ where: { stateId: parentId, name: { equals: name, mode: "insensitive" } } });
      if (existing) return json({ district: existing });
      const slug = await uniqueSlug(name, async (s) => Boolean(await prisma.district.findUnique({ where: { slug: s } })));
      const district = await prisma.district.create({ data: { name, slug, stateId: parentId } });
      await logActivity(guard.actor, "geo.create_district", undefined, { name });
      return json({ district }, { status: 201 });
    }
    return bad("type must be state or district");
  } catch (error) {
    return serverError("POST /api/admin/geo", error);
  }
}
