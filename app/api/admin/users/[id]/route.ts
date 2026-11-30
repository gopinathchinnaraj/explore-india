// PATCH  /api/admin/users/[id] — { role?, isActive? } change a role or suspend/restore access
// DELETE /api/admin/users/[id] — revoke access (the record is kept for the audit trail)
// Admin-only (users.manage). Guards against locking everyone out.

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { bad, json, readJson, routeId, serverError } from "@/lib/admin/http";
import { isAdminRole } from "@/lib/admin/permissions";
import { logActivity } from "@/lib/admin/activity";

const configured = () => (process.env.ADMIN_EMAILS || "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);

async function wouldRemoveLastSuperAdmin(userId: number) {
  const supers = await prisma.adminUser.findMany({ where: { role: "SUPER_ADMIN", isActive: true }, select: { id: true, email: true } });
  const others = supers.filter((s) => s.id !== userId).length + configured().filter((e) => !supers.some((s) => s.email === e)).length;
  return others === 0;
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireAdminApi("users.manage");
  if (!guard.authorized) return guard.response;
  const id = await routeId(params);
  if (!id) return bad("Invalid id");
  const body = await readJson(request);
  try {
    const user = await prisma.adminUser.findUnique({ where: { id } });
    if (!user) return bad("User not found", 404);
    if (configured().includes(user.email)) return bad("This person is a super admin through the ADMIN_EMAILS setting on the server — change it there.", 409);
    const data: { role?: string; isActive?: boolean } = {};
    if (body.role !== undefined) {
      if (!isAdminRole(body.role)) return bad("Invalid role");
      data.role = body.role;
    }
    if (typeof body.isActive === "boolean") data.isActive = body.isActive;
    if (user.email === guard.actor.email && (data.isActive === false || (data.role && data.role !== "SUPER_ADMIN"))) return bad("You can't remove your own access or super-admin role");
    if (user.role === "SUPER_ADMIN" && (data.isActive === false || (data.role && data.role !== "SUPER_ADMIN")) && (await wouldRemoveLastSuperAdmin(id)))
      return bad("There must be at least one super admin");
    const updated = await prisma.adminUser.update({ where: { id }, data });
    await logActivity(guard.actor, "user.update_permissions", { type: "user", id, name: user.email }, { from: user.role, ...data });
    return json({ user: updated });
  } catch (error) {
    return serverError(`PATCH /api/admin/users/${id}`, error);
  }
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireAdminApi("users.manage");
  if (!guard.authorized) return guard.response;
  const id = await routeId(params);
  if (!id) return bad("Invalid id");
  try {
    const user = await prisma.adminUser.findUnique({ where: { id } });
    if (!user) return bad("User not found", 404);
    if (configured().includes(user.email)) return bad("Remove this email from ADMIN_EMAILS on the server to revoke it.", 409);
    if (user.email === guard.actor.email) return bad("You can't revoke your own access");
    if (user.role === "SUPER_ADMIN" && (await wouldRemoveLastSuperAdmin(id))) return bad("There must be at least one super admin");
    await prisma.adminUser.update({ where: { id }, data: { isActive: false } });
    await logActivity(guard.actor, "user.revoke", { type: "user", id, name: user.email }, { role: user.role });
    return json({ success: true });
  } catch (error) {
    return serverError(`DELETE /api/admin/users/${id}`, error);
  }
}
