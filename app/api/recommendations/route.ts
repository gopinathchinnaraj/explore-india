// GET /api/recommendations?spotIds=1,2&categories=temples,beaches&lat=&lng=&destination=&limit=8
// Personalised suggestions from published data only — deterministic scoring, no AI, no external calls.
// "Personalised" means: based on the spots the visitor saved (their categories and location),
// plus any categories or area they pass. Nothing is stored about the visitor.

import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/db/prisma";
import { haversineMeters } from "@/lib/admin/quality";
import { clientKey, rateLimit } from "@/lib/rateLimit";

export async function GET(request: NextRequest) {
  if (!rateLimit(clientKey(request, "reco"), 60, 60_000)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const p = request.nextUrl.searchParams;
  const seedIds = (p.get("spotIds") || "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 20);
  const catSlugs = (p.get("categories") || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean).slice(0, 10);
  const limit = Math.min(20, Math.max(1, Number(p.get("limit")) || 8));
  let lat = p.get("lat") ? Number(p.get("lat")) : null;
  let lng = p.get("lng") ? Number(p.get("lng")) : null;
  const destSlug = p.get("destination")?.trim().toLowerCase() || null;

  try {
    const seeds = seedIds.length
      ? await prisma.spot.findMany({
          where: { id: { in: seedIds }, status: "APPROVED", isActive: true },
          select: { latitude: true, longitude: true, categories: { select: { category: { select: { slug: true } } } } },
        })
      : [];
    const wanted = new Map<string, number>();
    for (const s of seeds) for (const c of s.categories) wanted.set(c.category.slug, (wanted.get(c.category.slug) || 0) + 1);
    for (const c of catSlugs) wanted.set(c, (wanted.get(c) || 0) + 2);
    if ((lat === null || lng === null) && seeds.length) {
      lat = seeds.reduce((a, s) => a + s.latitude, 0) / seeds.length;
      lng = seeds.reduce((a, s) => a + s.longitude, 0) / seeds.length;
    }
    const destination = destSlug ? await prisma.destination.findFirst({ where: { slug: destSlug, isActive: true }, select: { id: true } }) : null;

    const box = 1.5; // ~150 km around the visitor's area, when known
    const candidates = await prisma.spot.findMany({
      where: {
        status: "APPROVED",
        isActive: true,
        id: { notIn: seedIds },
        ...(destination ? { destinationId: destination.id } : {}),
        ...(lat !== null && lng !== null && !destination ? { latitude: { gte: lat - box, lte: lat + box }, longitude: { gte: lng - box, lte: lng + box } } : {}),
        ...(wanted.size && lat === null && !destination ? { categories: { some: { category: { slug: { in: [...wanted.keys()] } } } } } : {}),
      },
      take: 400,
      select: {
        id: true,
        slug: true,
        name: true,
        latitude: true,
        longitude: true,
        rating: true,
        reviewCount: true,
        coverImageUrl: true,
        isFeatured: true,
        completenessScore: true,
        shortDescription: true,
        destination: { select: { name: true, slug: true } },
        categories: { select: { category: { select: { slug: true, name: true } } } },
      },
    });

    const maxWant = Math.max(1, ...wanted.values());
    const scored = candidates.map((s) => {
      const reasons: string[] = [];
      const cats = s.categories.map((c) => c.category);
      const overlap = cats.reduce((a, c) => a + (wanted.get(c.slug) || 0), 0);
      const catScore = wanted.size ? Math.min(1, overlap / maxWant) : 0.5;
      const matched = cats.filter((c) => wanted.has(c.slug)).map((c) => c.name);
      if (matched.length) reasons.push(`Like the ${matched.slice(0, 2).join(" & ").toLowerCase()} places you picked`);
      let distScore = 0.5;
      let distanceKm: number | null = null;
      if (lat !== null && lng !== null) {
        distanceKm = Math.round(haversineMeters(lat, lng, s.latitude, s.longitude) / 100) / 10;
        distScore = Math.max(0, 1 - distanceKm / 150);
        if (distanceKm <= 30) reasons.push(`${distanceKm} km away`);
      }
      const ratingScore = s.rating ? Math.max(0, (s.rating - 3) / 2) * Math.min(1, Math.log10((s.reviewCount || 1) + 1) / 3) : 0.3;
      if (s.rating && s.rating >= 4.5 && (s.reviewCount || 0) >= 100) reasons.push(`Rated ${s.rating.toFixed(1)} by ${s.reviewCount!.toLocaleString("en-IN")} reviewers`);
      if (s.isFeatured) reasons.push("Featured");
      const score = 40 * catScore + 30 * distScore + 15 * ratingScore + 10 * ((s.completenessScore ?? 50) / 100) + (s.isFeatured ? 5 : 0);
      return {
        id: s.id,
        slug: s.slug,
        name: s.name,
        destination: s.destination,
        coverImageUrl: s.coverImageUrl,
        rating: s.rating,
        shortDescription: s.shortDescription,
        categories: cats.map((c) => c.name),
        distanceKm,
        reasons,
        score: Math.round(score),
      };
    });
    scored.sort((a, b) => b.score - a.score);
    return NextResponse.json({ recommendations: scored.slice(0, limit), basedOn: { spots: seeds.length, categories: [...wanted.keys()] } }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("GET /api/recommendations error:", error);
    return NextResponse.json({ error: "Could not load recommendations" }, { status: 500 });
  }
}
