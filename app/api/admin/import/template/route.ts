// GET /api/admin/import/template?type=spot|destination — CSV template with one example row
import { NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { templateFor } from "@/lib/admin/importExport";
import { toCsv } from "@/lib/admin/csv";

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi();
  if (!guard.authorized) return guard.response;
  const type = request.nextUrl.searchParams.get("type") === "destination" ? "destination" : "spot";
  const t = templateFor(type);
  return new Response(toCsv(t.headers, [t.example]), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="explore-india-${type}s-template.csv"` },
  });
}
