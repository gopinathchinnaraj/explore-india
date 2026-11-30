// GET  /api/admin/import — import history
// POST /api/admin/import — { type: "spot" | "destination", csv, fileName?, mode: "preview" | "commit", rows?: number[] }
//   preview: validate every row and detect duplicates (no writes)
//   commit:  create the selected rows as DRAFTs
// Admin-only (content.edit)

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { commitImport, previewImport } from "@/lib/admin/importExport";
import { bad, json, readJson, serverError } from "@/lib/admin/http";

export const maxDuration = 300;

export async function GET() {
  const guard = await requireAdminApi();
  if (!guard.authorized) return guard.response;
  try {
    const batches = await prisma.importBatch.findMany({ orderBy: { createdAt: "desc" }, take: 30 });
    return json({ batches });
  } catch (error) {
    return serverError("GET /api/admin/import", error);
  }
}

export async function POST(request: NextRequest) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  const body = await readJson(request);
  const type = body.type;
  if (type !== "spot" && type !== "destination") return bad("type must be spot or destination");
  if (typeof body.csv !== "string" || !body.csv.trim()) return bad("Choose a CSV file");
  if (body.csv.length > 3_000_000) return bad("The file is too large (max 3 MB)");
  const fileName = typeof body.fileName === "string" ? body.fileName.slice(0, 200) : null;
  try {
    if (body.mode === "commit") {
      const rows = Array.isArray(body.rows) ? (body.rows as unknown[]).map(Number).filter(Number.isInteger) : [];
      if (!rows.length) return bad("Select at least one row to import");
      return json(await commitImport(type, body.csv, rows, guard.actor, fileName));
    }
    return json(await previewImport(type, body.csv));
  } catch (error) {
    if (error instanceof Error && /at most/.test(error.message)) return bad(error.message);
    return serverError("POST /api/admin/import", error);
  }
}
