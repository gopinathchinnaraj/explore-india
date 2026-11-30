// One-off backfill after the CMS schema change. Safe to re-run.
//   - tags existing photos/videos with their source type and attribution
//   - computes the completeness score for every spot
// Run: npm run backfill:cms
import * as path from "path";
import * as dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

const prisma = new PrismaClient();

async function main() {
  const g = await prisma.spotImage.updateMany({ where: { provider: "google_maps", sourceType: "OTHER" }, data: { sourceType: "SERPAPI" } });
  const gAttr = await prisma.$executeRaw`
    UPDATE "SpotImage" SET "attribution" = CASE WHEN "caption" LIKE 'Photo by %' THEN substr("caption", 10) || ' via Google Maps' ELSE 'Google Maps' END
    WHERE "provider" = 'google_maps' AND "attribution" IS NULL`;
  const w = await prisma.spotImage.updateMany({ where: { provider: "wikimedia", attribution: null }, data: { attribution: "Wikimedia Commons" } });
  const v = await prisma.spotVideo.updateMany({ where: { relevanceScore: 100, sourceType: "SERPAPI", viewCount: null }, data: { sourceType: "MANUAL" } });
  console.log(`photos tagged: ${g.count} google, ${gAttr} attributed, ${w.count} wikimedia · videos marked manual: ${v.count}`);

  // Completeness (same weights as lib/admin/quality.ts scoreSpot)
  const spots = await prisma.spot.findMany({
    select: {
      id: true, name: true, address: true, city: true, latitude: true, longitude: true, destinationId: true, description: true, shortDescription: true,
      coverImageUrl: true, discoverySource: true,
      categories: { select: { categoryId: true } },
      images: { select: { sourceType: true, attribution: true, sourceUrl: true, provider: true } },
      _count: { select: { videos: true, reviews: { where: { isHidden: false } }, nearbyFrom: { where: { isExcluded: false } } } },
    },
  });
  const inIndia = (lat: number, lng: number) => lat >= 5 && lat <= 38 && lng >= 66 && lng <= 99;
  let n = 0;
  for (const s of spots) {
    const desc = (s.description || "").trim();
    const attributed = s.images.every((i) => i.sourceType !== "OTHER" || i.attribution || i.sourceUrl || i.provider);
    const score =
      (s.name && (s.address || s.city) ? 10 : 0) +
      (inIndia(s.latitude, s.longitude) ? 15 : 0) +
      (s.destinationId ? 5 : 0) +
      (desc.length >= 80 || (s.shortDescription && desc.length > 0) ? 15 : 0) +
      (s.categories.length ? 10 : 0) +
      (s.coverImageUrl || s.images.length ? 10 : 0) +
      (s.images.length >= 3 ? 10 : 0) +
      (s._count.videos ? 5 : 0) +
      (s._count.reviews ? 5 : 0) +
      (s._count.nearbyFrom ? 5 : 0) +
      (s.discoverySource && attributed ? 10 : 0);
    await prisma.spot.update({ where: { id: s.id }, data: { completenessScore: score } });
    n++;
  }
  console.log(`completeness scored for ${n} spots`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
