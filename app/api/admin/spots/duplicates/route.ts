// GET /api/admin/spots/duplicates?name=&destinationId=&lat=&lng=&address=&placeId=&excludeId=
// Possible existing matches for a spot being created or imported. Never merges anything.
// Admin-only

import { NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { findSpotDuplicates } from "@/lib/admin/quality";
import { json, serverError } from "@/lib/admin/http";

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi();
  if (!guard.authorized) return guard.response;
  const p = request.nextUrl.searchParams;
  const num = (k: string) => (p.get(k) ? Number(p.get(k)) : null);
  try {
    const duplicates = await findSpotDuplicates({
      name: p.get("name"),
      destinationId: num("destinationId"),
      latitude: num("lat"),
      longitude: num("lng"),
      address: p.get("address"),
      externalPlaceId: p.get("placeId"),
      excludeId: num("excludeId"),
    });
    return json({ duplicates });
  } catch (error) {
    return serverError("GET /api/admin/spots/duplicates", error);
  }
}
