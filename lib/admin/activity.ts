// Admin activity log + content revision history. Server-only.
// Neither function ever throws: a logging failure must not fail the admin's action.

import prisma from "@/lib/db/prisma";
import { Prisma } from "@prisma/client";
import type { AdminActor } from "@/lib/auth/server";

export type EntityType = "spot" | "destination" | "category" | "photo" | "review" | "video" | "user" | "campaign" | "setting" | "report" | "submission" | "import" | "proposal";

export async function logActivity(
  actor: AdminActor | null,
  action: string,
  entity?: { type: EntityType; id?: number | null; name?: string | null },
  details?: Record<string, unknown>
): Promise<void> {
  try {
    await prisma.adminActivityLog.create({
      data: {
        actorId: actor?.id ?? null,
        actorEmail: actor?.email ?? "system",
        action,
        entityType: entity?.type ?? null,
        entityId: entity?.id ?? null,
        entityName: entity?.name ?? null,
        details: details ? (JSON.parse(JSON.stringify(details)) as Prisma.InputJsonValue) : undefined,
      },
    });
  } catch (err) {
    console.error(`[activity] failed to log ${action}:`, err);
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Keep only the fields whose value actually changes. */
export function changedFields<T extends Record<string, unknown>>(before: T, after: Partial<T>): { previous: Partial<T>; next: Partial<T> } {
  const previous: Partial<T> = {};
  const next: Partial<T> = {};
  for (const key of Object.keys(after) as Array<keyof T>) {
    if (after[key] === undefined) continue;
    if (!same(before[key], after[key])) {
      previous[key] = before[key];
      next[key] = after[key] as T[keyof T];
    }
  }
  return { previous, next };
}

/** Record a revision with only the changed fields. Returns the revision id, or null if nothing changed. */
export async function recordRevision(opts: {
  entityType: "spot" | "destination";
  entityId: number;
  previous: Record<string, unknown>;
  next: Record<string, unknown>;
  actor: AdminActor | null;
  source?: string;
  description?: string;
  restoredFromId?: number;
}): Promise<number | null> {
  if (Object.keys(opts.next).length === 0) return null;
  try {
    const rev = await prisma.contentRevision.create({
      data: {
        entityType: opts.entityType,
        entityId: opts.entityId,
        previous: JSON.parse(JSON.stringify(opts.previous)) as Prisma.InputJsonValue,
        next: JSON.parse(JSON.stringify(opts.next)) as Prisma.InputJsonValue,
        source: opts.source ?? "MANUAL",
        changeDescription: opts.description ?? `Updated ${Object.keys(opts.next).join(", ")}`,
        changedById: opts.actor?.id ?? null,
        changedByEmail: opts.actor?.email ?? null,
        restoredFromId: opts.restoredFromId ?? null,
      },
    });
    return rev.id;
  } catch (err) {
    console.error("[revision] failed:", err);
    return null;
  }
}

/** Merge per-field source stamps into an existing fieldSources JSON value. */
export function stampFieldSources(
  existing: unknown,
  fields: string[],
  source: string,
  actor: AdminActor | null
): Prisma.InputJsonValue {
  const base = existing && typeof existing === "object" && !Array.isArray(existing) ? { ...(existing as Record<string, unknown>) } : {};
  const at = new Date().toISOString();
  for (const f of fields) base[f] = { source, at, by: actor?.email ?? null };
  return base as Prisma.InputJsonValue;
}
