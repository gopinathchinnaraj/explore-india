// Admin-editable settings stored in AppSetting. Server-only.

import prisma from "@/lib/db/prisma";
import { Prisma } from "@prisma/client";

export const SETTING_DEFAULTS = {
  siteName: "Explore India",
  defaultSeoDescription: "Discover destinations, attractions and hidden gems across India on an interactive map.",
  /** Block approval when required content is missing (admins can still override) */
  enforceApprovalChecks: true,
  /** Status for manually created spots */
  defaultSpotStatus: "DRAFT" as "DRAFT" | "PENDING_REVIEW",
  nearbyRadiusKm: 30,
  nearbyMaxPerSpot: 12,
  maxUploadMb: 8,
  analyticsEnabled: true,
  publicReportsEnabled: true,
  submissionsEnabled: true,
  /** Days of anonymous analytics events to keep */
  analyticsRetentionDays: 395,
};

export type Settings = typeof SETTING_DEFAULTS;
export type SettingKey = keyof Settings;

let cache: { at: number; value: Settings } | null = null;

export async function getSettings(): Promise<Settings> {
  if (cache && Date.now() - cache.at < 30_000) return cache.value;
  const value: Settings = { ...SETTING_DEFAULTS };
  try {
    const rows = await prisma.appSetting.findMany();
    for (const r of rows) {
      if (r.key in SETTING_DEFAULTS && typeof r.value === typeof SETTING_DEFAULTS[r.key as SettingKey]) {
        (value as Record<string, unknown>)[r.key] = r.value;
      }
    }
  } catch (err) {
    console.warn("[settings] using defaults:", err);
  }
  cache = { at: Date.now(), value };
  return value;
}

export async function getSetting<K extends SettingKey>(key: K): Promise<Settings[K]> {
  return (await getSettings())[key];
}

/** Validate and save a partial settings object. Returns the keys that changed. */
export async function saveSettings(patch: Record<string, unknown>, updatedBy: string | null): Promise<{ changed: string[]; errors: string[] }> {
  const current = await getSettings();
  const changed: string[] = [];
  const errors: string[] = [];
  for (const [key, raw] of Object.entries(patch)) {
    if (!(key in SETTING_DEFAULTS)) {
      errors.push(`Unknown setting ${key}`);
      continue;
    }
    const def = SETTING_DEFAULTS[key as SettingKey];
    let value: unknown = raw;
    if (typeof def === "number") {
      value = Number(raw);
      if (!Number.isFinite(value as number) || (value as number) < 0 || (value as number) > 100000) {
        errors.push(`${key} must be a positive number`);
        continue;
      }
    } else if (typeof def === "boolean") {
      value = raw === true || raw === "true";
    } else {
      value = String(raw ?? "").slice(0, 500);
      if (key === "defaultSpotStatus" && !["DRAFT", "PENDING_REVIEW"].includes(value as string)) {
        errors.push("defaultSpotStatus must be DRAFT or PENDING_REVIEW");
        continue;
      }
    }
    if (JSON.stringify(current[key as SettingKey]) === JSON.stringify(value)) continue;
    await prisma.appSetting.upsert({
      where: { key },
      create: { key, value: value as Prisma.InputJsonValue, updatedBy },
      update: { value: value as Prisma.InputJsonValue, updatedBy },
    });
    changed.push(key);
  }
  cache = null;
  return { changed, errors };
}
