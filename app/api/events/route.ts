// POST /api/events — anonymous analytics ingest from the public site.
// No cookies, no IPs stored (rate limiting hashes the IP in memory only), DNT/GPC respected.

import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/db/prisma";
import { ANALYTICS_EVENTS } from "@/lib/admin/constants";
import { getSettings } from "@/lib/admin/settings";
import { clientKey, rateLimit } from "@/lib/rateLimit";

const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const id = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 && v < 2 ** 31 ? v : null);

let lastPrune = 0;

export async function POST(request: NextRequest) {
  const noContent = new NextResponse(null, { status: 204 });
  if (request.headers.get("sec-gpc") === "1" || request.headers.get("dnt") === "1") return noContent;
  if (!rateLimit(clientKey(request, "events"), 120, 60_000)) return noContent;

  let body: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > 4000) return noContent;
    body = JSON.parse(text);
  } catch {
    return noContent;
  }
  if (typeof body.eventType !== "string" || !(ANALYTICS_EVENTS as readonly string[]).includes(body.eventType)) return noContent;

  try {
    const settings = await getSettings();
    if (!settings.analyticsEnabled) return noContent;
    await prisma.analyticsEvent.create({
      data: {
        eventType: body.eventType,
        sessionId: str(body.sessionId, 64),
        path: str(body.path, 200),
        spotId: id(body.spotId),
        destinationId: id(body.destinationId),
        value: str(body.value, 100),
        utmSource: str(body.utmSource, 120)?.toLowerCase() ?? null,
        utmMedium: str(body.utmMedium, 120)?.toLowerCase() ?? null,
        utmCampaign: str(body.utmCampaign, 120)?.toLowerCase() ?? null,
        utmTerm: str(body.utmTerm, 120),
        utmContent: str(body.utmContent, 120),
        referrerHost: str(body.referrerHost, 120),
      },
    });
    // Retention: occasionally drop events older than the configured window
    if (Date.now() - lastPrune > 6 * 3600_000) {
      lastPrune = Date.now();
      const cutoff = new Date(Date.now() - settings.analyticsRetentionDays * 86400_000);
      prisma.analyticsEvent.deleteMany({ where: { createdAt: { lt: cutoff } } }).catch(() => {});
    }
  } catch (err) {
    console.warn("[events] could not record event:", err);
  }
  return noContent;
}
