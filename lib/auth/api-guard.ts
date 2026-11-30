import { NextResponse } from "next/server";
import { getAdminSession, type AdminActor } from "./server";
import type { Permission } from "@/lib/admin/permissions";
import { ROLE_LABELS } from "@/lib/admin/permissions";

type GuardResult =
  | { authorized: true; user: Awaited<ReturnType<typeof getAdminSession>>["user"]; actor: AdminActor }
  | { authorized: false; response: NextResponse };

/**
 * Validates that an incoming API request comes from a signed-in admin whose role grants
 * `permission` (default: read access to the admin). Every /api/admin route calls this.
 * Returns { authorized: true, user, actor } or { authorized: false, response } ready to return.
 */
export async function requireAdminApi(permission: Permission = "admin.access"): Promise<GuardResult> {
  const session = await getAdminSession();

  if (!session.authenticated) {
    return {
      authorized: false,
      response: NextResponse.json({ error: "Unauthorized: Authentication required" }, { status: 401 }),
    };
  }

  if (!session.isAdmin || !session.actor) {
    return {
      authorized: false,
      response: NextResponse.json({ error: "Forbidden: Administrator privileges required" }, { status: 403 }),
    };
  }

  if (!session.permissions.includes(permission)) {
    return {
      authorized: false,
      response: NextResponse.json(
        { error: `Forbidden: your role (${ROLE_LABELS[session.actor.role]}) can't do this` },
        { status: 403 }
      ),
    };
  }

  return { authorized: true, user: session.user, actor: session.actor };
}

/**
 * For machine-triggered sync routes: allow an admin session that may run syncs, or a
 * matching x-sync-key header when SYNC_SECRET_KEY is configured. Never open by default.
 */
export async function requireAdminOrSyncKey(request: Request) {
  const secret = process.env.SYNC_SECRET_KEY;
  if (secret && request.headers.get("x-sync-key") === secret) {
    return { authorized: true as const, user: null, actor: null };
  }
  return requireAdminApi("sync.run");
}
