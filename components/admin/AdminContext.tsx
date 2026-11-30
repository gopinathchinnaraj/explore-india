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
