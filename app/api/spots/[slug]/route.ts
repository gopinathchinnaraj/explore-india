// GET /api/spots/[slug]?lang=kn
// Returns full public details for a published spot. With ?lang=, approved translations
// replace the English text field by field (the original stays the default).

import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/db/prisma";
import { getSpotBySlug } from "@/lib/services/spotService";
import { LANGUAGES } from "@/lib/admin/constants";

export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const lang = request.nextUrl.searchParams.get("lang");

  try {
    const spot = await getSpotBySlug(slug);
    if (!spot) return NextResponse.json({ error: "Spot not found" }, { status: 404 });

    const [summary, translations] = await Promise.all([
      prisma.spotFact.findFirst({ where: { spotId: spot.id, factType: "ai_review_summary" }, select: { content: true, updatedAt: true } }),
      lang && lang !== "en" && LANGUAGES.some(([c]) => c === lang)
        ? prisma.contentTranslation.findMany({ where: { entityType: "spot", entityId: spot.id, language: lang, isApproved: true }, select: { field: true, value: true } })
        : Promise.resolve([]),
    ]);
    const localized: Record<string, unknown> = { ...spot };
    for (const t of translations) {
      // Never show a translated fee/hours when the original isn't verified (and so withheld)
      if ((t.field === "entryFee" || t.field === "openingHours") && !localized[t.field]) continue;
      localized[t.field] = t.value;
    }

    return NextResponse.json({
      spot: {
        ...localized,
        language: translations.length ? lang : "en",
        aiReviewSummary: summary ? { text: summary.content, updatedAt: summary.updatedAt.toISOString() } : null,
      },
    });
  } catch (error) {
    console.error(`GET /api/spots/${slug} error:`, error);
    return NextResponse.json({ error: "Failed to fetch spot" }, { status: 500 });
  }
}
