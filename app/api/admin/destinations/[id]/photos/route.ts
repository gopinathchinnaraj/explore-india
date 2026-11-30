// /api/admin/destinations/[id]/photos — upload, link, edit, reorder, set cover, remove photos.
// See lib/admin/mediaRoutes.ts for the request shapes. Admin-only (content.edit).

import { NextRequest } from "next/server";
import { bad, routeId } from "@/lib/admin/http";
import { handleImagesDelete, handleImagesPatch, handleImagesPost } from "@/lib/admin/mediaRoutes";

type Ctx = { params: Promise<{ id: string }> };

export const maxDuration = 120;

async function owner(params: Ctx["params"]) {
  const id = await routeId(params);
  return id ? ({ kind: "destination", id } as const) : null;
}

export async function POST(request: NextRequest, { params }: Ctx) {
  const o = await owner(params);
  return o ? handleImagesPost(request, o) : bad("Invalid id");
}

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const o = await owner(params);
  return o ? handleImagesPatch(request, o) : bad("Invalid id");
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const o = await owner(params);
  return o ? handleImagesDelete(request, o) : bad("Invalid id");
}
