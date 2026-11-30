import type { AdminRole } from "@/lib/admin/permissions";

export interface AuthUser {
  id?: string;
  email?: string | null;
  emailVerified?: boolean | null;
  name?: string | null;
  role?: string | null;
  [key: string]: unknown;
}

function configuredAdminEmails(): string[] {
  return (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * The role a user gets from configuration alone, before the AdminUser table is consulted.
 *
 * Visitors can sign up freely, so admin rights must never come from anything a
 * visitor controls at sign-up (such as the shape of their email address):
 * 1. a Neon Auth role of 'superadmin' or 'admin' (set server-side only), or
 * 2. an email listed in ADMIN_EMAILS AND verified — otherwise anyone could register
 *    an unclaimed admin address and walk in. These are the bootstrap super admins.
 */
export function bootstrapAdminRole(user: AuthUser | null | undefined): AdminRole | null {
  if (!user || !user.email) return null;

  const neonRole = user.role?.trim().toLowerCase();
  if (neonRole === "superadmin") return "SUPER_ADMIN";

  if (user.emailVerified === true && configuredAdminEmails().includes(user.email.trim().toLowerCase())) {
    return "SUPER_ADMIN";
  }
  if (neonRole === "admin") return "ADMIN";
  return null;
}

/** Kept for callers that only need a yes/no from configuration. */
export function isUserAdmin(user: AuthUser | null | undefined): boolean {
  return bootstrapAdminRole(user) !== null;
}
