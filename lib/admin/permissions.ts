// Admin roles and permissions. Safe to import from client components (no server code):
// the sidebar uses it to hide links, but every API route re-checks on the server.

export const ADMIN_ROLES = ["SUPER_ADMIN", "ADMIN", "CONTENT_EDITOR", "CONTENT_REVIEWER", "ANALYST"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export const PERMISSIONS = [
  "admin.access", // open the dashboard and read content
  "content.edit", // create and edit destinations, spots, media, categories
  "content.approve", // approve, reject, publish; accept proposals; moderate reports
  "content.archive", // archive spots and destinations
  "sync.run", // spend SerpApi credits (discovery, refresh, bulk sync)
  "analytics.view",
  "logs.view",
  "users.manage",
  "settings.manage",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ROLE_PERMISSIONS: Record<AdminRole, readonly Permission[]> = {
  SUPER_ADMIN: PERMISSIONS,
  ADMIN: ["admin.access", "content.edit", "content.approve", "content.archive", "sync.run", "analytics.view", "logs.view", "settings.manage"],
  CONTENT_EDITOR: ["admin.access", "content.edit"],
  CONTENT_REVIEWER: ["admin.access", "content.edit", "content.approve"],
  ANALYST: ["admin.access", "analytics.view"],
};

export const ROLE_LABELS: Record<AdminRole, string> = {
  SUPER_ADMIN: "Super admin",
  ADMIN: "Admin",
  CONTENT_EDITOR: "Content editor",
  CONTENT_REVIEWER: "Content reviewer",
  ANALYST: "Analyst",
};

export const ROLE_DESCRIPTIONS: Record<AdminRole, string> = {
  SUPER_ADMIN: "Full access, including users and permissions.",
  ADMIN: "Manage content, sync, analytics and settings.",
  CONTENT_EDITOR: "Create and edit content. Cannot publish.",
  CONTENT_REVIEWER: "Edit, review and approve content.",
  ANALYST: "View analytics and reports only.",
};

export function isAdminRole(value: unknown): value is AdminRole {
  return typeof value === "string" && (ADMIN_ROLES as readonly string[]).includes(value);
}

export function roleHas(role: AdminRole | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function permissionsFor(role: AdminRole | null | undefined): Permission[] {
  return role ? [...ROLE_PERMISSIONS[role]] : [];
}
