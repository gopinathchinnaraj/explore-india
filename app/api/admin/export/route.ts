// GET /api/admin/export?type=spots|destinations&format=csv — full export for reporting and backup
// Admin-only. The download itself is logged.

import { NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { exportRows } from "@/lib/admin/importExport";
import { toCsv } from "@/lib/admin/csv";
import { logActivity } from "@/lib/admin/activity";
import { serverError } from "@/lib/admin/http";

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi();
  if (!guard.authorized) return guard.response;
  const type = request.nextUrl.searchParams.get("type")?.startsWith("dest") ? "destination" : "spot";
  try {
    const { headers, rows } = await exportRows(type);
    await logActivity(guard.actor, "export.download", undefined, { type, rows: rows.length });
    const date = new Date().toISOString().slice(0, 10);
    return new Response(toCsv(headers, rows), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="explore-india-${type}s-${date}.csv"`, "Cache-Control": "no-store" },
    });
  } catch (error) {
    return serverError("GET /api/admin/export", error);
  }
}
