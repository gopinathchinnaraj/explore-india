"use client";

// Who is signed in to the admin and what they may do. Only used to hide controls
// they can't use — the API re-checks every permission on the server.

import { createContext, useContext, type ReactNode } from "react";
import type { AdminRole, Permission } from "@/lib/admin/permissions";

export interface AdminMe {
  email: string | null;
  name: string | null;
  role: AdminRole;
  permissions: Permission[];
}

const Ctx = createContext<AdminMe | null>(null);

export function AdminProvider({ me, children }: { me: AdminMe; children: ReactNode }) {
  return <Ctx.Provider value={me}>{children}</Ctx.Provider>;
}

export function useAdmin() {
  const me = useContext(Ctx);
  return {
    me,
    can: (p: Permission) => Boolean(me?.permissions.includes(p)),
  };
}

/** Shown when someone opens a page their role can't use (the API refuses it anyway). */
export function RequirePermission({ permission, children }: { permission: Permission; children: ReactNode }) {
  const { me, can } = useAdmin();
  if (can(permission)) return <>{children}</>;
  return (
    <div className="adm-page">
      <div className="adm-alert warn">
        Your role ({me?.role.replace(/_/g, " ").toLowerCase()}) can&apos;t open this page. A super admin can change your role in Users &amp; permissions.
      </div>
    </div>
  );
}
