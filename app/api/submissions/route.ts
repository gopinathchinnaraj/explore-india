// POST /api/submissions — a signed-in visitor suggests a place that isn't on the map yet.
// { name, description?, destinationName?, address?, latitude?, longitude? }
// It becomes a DRAFT spot only if an admin converts it; it is never published automatically.

import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/db/prisma";
import { getSettings } from "@/lib/admin/settings";
import { getCurrentUser } from "@/lib/auth/server";
import { clientKey, rateLimit } from "@/lib/rateLimit";
import { validCoords } from "@/lib/admin/validate";

const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user?.id) return NextResponse.json({ error: "Please sign in to suggest a place" }, { status: 401 });
  if (!rateLimit(clientKey(request, `submit:${user.id}`), 10, 24 * 3600_000)) return NextResponse.json({ error: "You've sent a lot of suggestions today — thank you! Try again tomorrow." }, { status: 429 });
  const settings = await getSettings();
  if (!settings.submissionsEnabled) return NextResponse.json({ error: "Suggestions are turned off" }, { status: 403 });

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const name = text(body.name, 160);
  if (!name || name.length < 3) return NextResponse.json({ error: "Tell us the place's name" }, { status: 400 });
  const lat = body.latitude === "" || body.latitude == null ? null : Number(body.latitude);
  const lng = body.longitude === "" || body.longitude == null ? null : Number(body.longitude);
  if ((lat !== null || lng !== null) && !validCoords(lat, lng)) return NextResponse.json({ error: "Those coordinates aren't in India" }, { status: 400 });

  try {
    await prisma.userSubmission.create({
      data: {
        name,
        description: text(body.description, 3000),
        destinationName: text(body.destinationName, 160),
        address: text(body.address, 300),
        latitude: lat,
        longitude: lng,
        submitterUserId: user.id,
      },
    });
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    console.error("POST /api/submissions error:", error);
    return NextResponse.json({ error: "Could not send your suggestion" }, { status: 500 });
  }
}
