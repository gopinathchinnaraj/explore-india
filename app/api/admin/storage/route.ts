// GET /api/admin/storage — whether photo uploads are configured (never returns credentials)
import { requireAdminApi } from "@/lib/auth/api-guard";
import { json } from "@/lib/admin/http";
import { isStorageConfigured } from "@/lib/storage/objectStorage";

export async function GET() {
  const guard = await requireAdminApi();
  if (!guard.authorized) return guard.response;
  return json({ uploadsEnabled: isStorageConfigured() });
}
