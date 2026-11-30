// POST /api/reports — a visitor reports a problem with a spot or destination.
// { spotId? | destinationId?, reportType, message? }  Rate-limited; goes to the admin for review and
// never changes content by itself. No contact details are collected.

import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/db/prisma";
import { REPORT_TYPES } from "@/lib/admin/constants";
import { getSettings } from "@/lib/admin/settings";
import { getCurrentUser } from "@/lib/auth/server";
import { clientKey, rateLimit } from "@/lib/rateLimit";

export async function POST(request: NextRequest) {
  if (!rateLimit(clientKey(request, "report"), 6, 15 * 60_000)) return NextResponse.json({ error: "Too many reports — please try again later" }, { status: 429 });
  const settings = await getSettings();
  if (!settings.publicReportsEnabled) return NextResponse.json({ error: "Reporting is turned off" }, { status: 403 });

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const reportType = String(body.reportType || "");
  if (!REPORT_TYPES.some(([k]) => k === reportType)) return NextResponse.json({ error: "Choose what's wrong" }, { status: 400 });
  const spotId = Number(body.spotId) || null;
  const destinationId = Number(body.destinationId) || null;
  if (!spotId && !destinationId) return NextResponse.json({ error: "Missing place" }, { status: 400 });
  const message = typeof body.message === "string" ? body.message.trim().slice(0, 1000) || null : null;

  try {
    if (spotId && !(await prisma.spot.findFirst({ where: { id: spotId, status: "APPROVED", isActive: true }, select: { id: true } })))
      return NextResponse.json({ error: "Place not found" }, { status: 404 });
    if (destinationId && !(await prisma.destination.findFirst({ where: { id: destinationId, isActive: true }, select: { id: true } })))
      return NextResponse.json({ error: "Place not found" }, { status: 404 });
    // Collapse repeated identical open reports
    const dup = await prisma.userContentReport.findFirst({ where: { spotId, destinationId, reportType, status: "OPEN", message } });
    if (!dup) {
      const user = await getCurrentUser();
      await prisma.userContentReport.create({ data: { spotId, destinationId, reportType, message, reporterUserId: user?.id ?? null } });
    }
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    console.error("POST /api/reports error:", error);
    return NextResponse.json({ error: "Could not send the report" }, { status: 500 });
  }
}
