import { createNeonAuth } from "@neondatabase/auth/next/server";
import prisma from "@/lib/db/prisma";
import { bootstrapAdminRole, type AuthUser } from "./admin";
import { isAdminRole, permissionsFor, type AdminRole, type Permission } from "@/lib/admin/permissions";

export const auth = createNeonAuth({
  baseUrl: process.env.NEON_AUTH_BASE_URL!,
  cookies: {
    secret: process.env.NEON_AUTH_COOKIE_SECRET!,
    sessionDataTtl: 300,
  },
});

/** The signed-in visitor, or null. Never throws — auth outages just read as signed out. */
export async function getCurrentUser(): Promise<AuthUser | null> {
  try {
    const result = await auth.getSession();
    return (result?.data?.user as AuthUser | undefined) ?? null;
  } catch (error) {
    console.error("Error retrieving session:", error);
    return null;
  }
}

/** Who is acting in the admin — recorded on activity logs, revisions and content. */
export interface AdminActor {
  id: string | null;
  email: string | null;
  name: string | null;
  role: AdminRole;
}

// Avoid writing lastSeenAt on every request
const seenRecently = new Map<string, number>();

/**
 * Resolve the admin role for a signed-in user.
 * Configuration (ADMIN_EMAILS / Neon role) wins; otherwise an active AdminUser row
 * whose email matches a *verified* account grants its role.
 */
async function resolveRole(user: AuthUser): Promise<AdminRole | null> {
  const bootstrap = bootstrapAdminRole(user);
  if (!user.email) return bootstrap;
  const email = user.email.trim().toLowerCase();

  let row: { id: number; role: string; isActive: boolean; authUserId: string | null } | null = null;
  try {
    row = await prisma.adminUser.findUnique({ where: { email }, select: { id: true, role: true, isActive: true, authUserId: true } });
  } catch (err) {
    console.error("AdminUser lookup failed:", err);
  }

  // Bootstrap admins get a row so they appear in Users & Permissions
  if (bootstrap && !row) {
    try {
      row = await prisma.adminUser.create({
        data: { email, name: user.name ?? null, role: bootstrap, authUserId: user.id ?? null },
        select: { id: true, role: true, isActive: true, authUserId: true },
      });
    } catch {
      // created concurrently — fine
    }
  }

  const now = Date.now();
  if (row && (seenRecently.get(email) ?? 0) < now - 5 * 60_000) {
    seenRecently.set(email, now);
    prisma.adminUser
      .update({ where: { id: row.id }, data: { lastSeenAt: new Date(), ...(user.id && !row.authUserId ? { authUserId: user.id } : {}) } })
      .catch(() => {});
  }

  if (bootstrap) return bootstrap;
  if (row && row.isActive && user.emailVerified === true && isAdminRole(row.role)) return row.role;
  return null;
}

/**
 * Server-side helper to fetch the current session and its admin authorization.
 * Returns { authenticated, isAdmin, user, actor, permissions }.
 */
export async function getAdminSession(): Promise<{
  authenticated: boolean;
  isAdmin: boolean;
  user: AuthUser | null;
  actor: AdminActor | null;
  permissions: Permission[];
}> {
  try {
    const result = await auth.getSession();
    const user = result?.data?.user as AuthUser | undefined;
    if (!user) return { authenticated: false, isAdmin: false, user: null, actor: null, permissions: [] };

    const role = await resolveRole(user);
    if (!role) return { authenticated: true, isAdmin: false, user, actor: null, permissions: [] };

    return {
      authenticated: true,
      isAdmin: true,
      user,
      actor: { id: user.id ?? null, email: user.email ?? null, name: user.name ?? null, role },
      permissions: permissionsFor(role),
    };
  } catch (error) {
    console.error("Error retrieving admin session:", error);
    return { authenticated: false, isAdmin: false, user: null, actor: null, permissions: [] };
  }
}
