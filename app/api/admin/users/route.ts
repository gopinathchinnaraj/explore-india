// GET  /api/admin/users — admin users and their roles
// POST /api/admin/users — { email, role, name? } grant access to an email address
//   The person signs up (or signs in) with that email and verifies it; then the role applies.
// Admin-only (users.manage)

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { bad, invalid, json, readJson, serverError } from "@/lib/admin/http";
import { FieldErrors, optEmail, optString } from "@/lib/admin/validate";
import { isAdminRole } from "@/lib/admin/permissions";
import { logActivity } from "@/lib/admin/activity";

function configuredEmails() {
  return (process.env.ADMIN_EMAILS || "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
}

export async function GET() {
  const guard = await requireAdminApi("users.manage");
  if (!guard.authorized) return guard.response;
  try {
    const users = await prisma.adminUser.findMany({ orderBy: [{ isActive: "desc" }, { createdAt: "asc" }] });
    const fromConfig = new Set(configuredEmails());
    return json({ users: users.map((u) => ({ ...u, fromConfig: fromConfig.has(u.email) })), me: guard.actor.email });
  } catch (error) {
    return serverError("GET /api/admin/users", error);
  }
}

export async function POST(request: NextRequest) {
  const guard = await requireAdminApi("users.manage");
  if (!guard.authorized) return guard.response;
  const body = await readJson(request);
  const e = new FieldErrors();
  const email = optEmail(e, body, "email");
  const name = optString(e, body, "name", 120);
  if (!email) e.add("email", "is required");
  if (!isAdminRole(body.role)) e.add("role", "choose a role");
  if (!e.ok || !email || !isAdminRole(body.role)) return invalid(e);
  try {
    const existing = await prisma.adminUser.findUnique({ where: { email } });
    if (existing?.isActive) return bad("This person already has admin access — change their role instead", 409);
    const user = existing
      ? await prisma.adminUser.update({ where: { email }, data: { isActive: true, role: body.role, name: name ?? existing.name, invitedBy: guard.actor.email } })
      : await prisma.adminUser.create({ data: { email, role: body.role, name: name ?? null, invitedBy: guard.actor.email } });
    await logActivity(guard.actor, "user.grant", { type: "user", id: user.id, name: email }, { role: body.role });
    return json({ user }, { status: 201 });
  } catch (error) {
    return serverError("POST /api/admin/users", error);
  }
}
