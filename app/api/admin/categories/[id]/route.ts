// PATCH  /api/admin/categories/[id] — rename, change icon/colour/description, hide/show, move { sortOrder }
// DELETE /api/admin/categories/[id] — delete if unused; otherwise it must be hidden instead
// Admin-only

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { bad, invalid, json, readJson, routeId, serverError } from "@/lib/admin/http";
import { logActivity } from "@/lib/admin/activity";
import { FieldErrors, isValidSlug, optBool, optNumber, optString } from "@/lib/admin/validate";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  const id = await routeId(params);
  if (!id) return bad("Invalid id");
  const body = await readJson(request);
  const e = new FieldErrors();
  const data: Record<string, unknown> = {};
  const name = optString(e, body, "name", 60);
  if (name === null) e.add("name", "can't be empty");
  else if (name) data.name = name;
  const slug = optString(e, body, "slug", 60);
  if (slug) {
    if (!isValidSlug(slug)) e.add("slug", "use lowercase letters, numbers and dashes");
    else data.slug = slug;
  }
  for (const [f, max] of [["icon", 40], ["description", 300], ["color", 20]] as const) {
    const v = optString(e, body, f, max);
    if (v !== undefined) data[f] = v;
  }
  if (typeof data.color === "string" && !/^#[0-9a-f]{6}$/i.test(data.color)) e.add("color", "must be a hex colour like #0d7a6f");
  const active = optBool(body, "isActive");
  if (active !== undefined) data.isActive = active;
  const sortOrder = optNumber(e, body, "sortOrder", { int: true, min: 0, max: 10000 });
  if (typeof sortOrder === "number") data.sortOrder = sortOrder;
  if (!e.ok) return invalid(e);

  try {
    const before = await prisma.category.findUnique({ where: { id } });
    if (!before) return bad("Category not found", 404);
    if (data.slug && data.slug !== before.slug && (await prisma.category.findUnique({ where: { slug: data.slug as string } }))) return bad("That slug is already used", 409);
    if (data.name && data.name !== before.name && (await prisma.category.findFirst({ where: { id: { not: id }, name: { equals: data.name as string, mode: "insensitive" } } })))
      return bad("A category with this name already exists", 409);
    const category = await prisma.category.update({ where: { id }, data });
    await logActivity(guard.actor, "category.update", { type: "category", id, name: category.name }, { fields: Object.keys(data) });
    return json({ category });
  } catch (error) {
    return serverError(`PATCH /api/admin/categories/${id}`, error);
  }
}

export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const guard = await requireAdminApi("content.archive");
  if (!guard.authorized) return guard.response;
  const id = await routeId(params);
  if (!id) return bad("Invalid id");
  try {
    const c = await prisma.category.findUnique({ where: { id }, include: { _count: { select: { spotCategories: true, destinationCategories: true } } } });
    if (!c) return bad("Category not found", 404);
    const used = c._count.spotCategories + c._count.destinationCategories;
    if (used > 0) return bad(`“${c.name}” is used by ${used} places. Hide it instead, or move those places to another category first.`, 409);
    await prisma.category.delete({ where: { id } });
    await logActivity(guard.actor, "category.delete", { type: "category", id, name: c.name });
    return json({ success: true });
  } catch (error) {
    return serverError(`DELETE /api/admin/categories/${id}`, error);
  }
}
