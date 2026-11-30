// GET  /api/admin/categories — every category (active and hidden) with usage counts
// POST /api/admin/categories — { name, slug?, icon?, color?, description? } create
// Admin-only

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { bad, invalid, json, readJson, serverError } from "@/lib/admin/http";
import { logActivity } from "@/lib/admin/activity";
import { FieldErrors, isValidSlug, optString, reqString, uniqueSlug } from "@/lib/admin/validate";

export async function GET() {
  const guard = await requireAdminApi();
  if (!guard.authorized) return guard.response;
  try {
    const categories = await prisma.category.findMany({
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: { _count: { select: { spotCategories: true, destinationCategories: true } } },
    });
    return json({ categories });
  } catch (error) {
    return serverError("GET /api/admin/categories", error);
  }
}

export async function POST(request: NextRequest) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  const body = await readJson(request);
  const e = new FieldErrors();
  const name = reqString(e, body, "name", 60);
  const slugIn = optString(e, body, "slug", 60);
  const icon = optString(e, body, "icon", 40);
  const color = optString(e, body, "color", 20);
  const description = optString(e, body, "description", 300);
  if (slugIn && !isValidSlug(slugIn)) e.add("slug", "use lowercase letters, numbers and dashes");
  if (color && !/^#[0-9a-f]{6}$/i.test(color)) e.add("color", "must be a hex colour like #0d7a6f");
  if (!e.ok || !name) return invalid(e);

  try {
    if (await prisma.category.findFirst({ where: { name: { equals: name, mode: "insensitive" } } })) return bad("A category with this name already exists", 409);
    const slug = slugIn || (await uniqueSlug(name, async (s) => Boolean(await prisma.category.findUnique({ where: { slug: s } }))));
    if (slugIn && (await prisma.category.findUnique({ where: { slug } }))) return bad("That slug is already used", 409);
    const max = await prisma.category.aggregate({ _max: { sortOrder: true } });
    const category = await prisma.category.create({
      data: { name, slug, icon: icon ?? null, color: color ?? null, description: description ?? null, sortOrder: (max._max.sortOrder ?? 0) + 1 },
    });
    await logActivity(guard.actor, "category.create", { type: "category", id: category.id, name });
    return json({ category }, { status: 201 });
  } catch (error) {
    return serverError("POST /api/admin/categories", error);
  }
}
