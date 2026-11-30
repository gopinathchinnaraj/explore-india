// GET /api/admin/settings — editable settings + which integrations are configured (booleans only)
// PUT /api/admin/settings — { key: value, … } save settings
// Admin-only (settings.manage)

import { NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { bad, json, readJson, serverError } from "@/lib/admin/http";
import { getSettings, saveSettings, SETTING_DEFAULTS } from "@/lib/admin/settings";
import { isStorageConfigured } from "@/lib/storage/objectStorage";
import { logActivity } from "@/lib/admin/activity";

export async function GET() {
  const guard = await requireAdminApi("settings.manage");
  if (!guard.authorized) return guard.response;
  try {
    return json({
      settings: await getSettings(),
      defaults: SETTING_DEFAULTS,
      // Never return the values themselves
      integrations: {
        database: Boolean(process.env.DATABASE_URL),
        serpapi: Boolean(process.env.SERPAPI_API_KEY),
        openai: Boolean(process.env.OPENAI_API_KEY),
        maptiler: Boolean(process.env.NEXT_PUBLIC_MAPTILER_KEY),
        storage: isStorageConfigured(),
        adminEmails: Boolean(process.env.ADMIN_EMAILS),
        syncKey: Boolean(process.env.SYNC_SECRET_KEY),
      },
    });
  } catch (error) {
    return serverError("GET /api/admin/settings", error);
  }
}

export async function PUT(request: NextRequest) {
  const guard = await requireAdminApi("settings.manage");
  if (!guard.authorized) return guard.response;
  try {
    const { changed, errors } = await saveSettings(await readJson(request), guard.actor.email);
    if (errors.length) return bad(errors.join("; "));
    if (changed.length) await logActivity(guard.actor, "settings.update", { type: "setting" }, { changed });
    return json({ changed, settings: await getSettings() });
  } catch (error) {
    return serverError("PUT /api/admin/settings", error);
  }
}
