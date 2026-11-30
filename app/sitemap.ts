// Sitemap of published destinations and spots (deep links into the map).
import type { MetadataRoute } from "next";
import prisma from "@/lib/db/prisma";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "");
  const [dests, spots] = await Promise.all([
    prisma.destination.findMany({ where: { status: "APPROVED", isActive: true }, select: { slug: true, updatedAt: true } }),
    prisma.spot.findMany({ where: { status: "APPROVED", isActive: true }, select: { slug: true, updatedAt: true } }),
  ]).catch(() => [[], []] as const);
  return [
    { url: `${base}/`, changeFrequency: "daily", priority: 1 },
    ...dests.map((d) => ({ url: `${base}/?dest=${d.slug}`, lastModified: d.updatedAt, changeFrequency: "weekly" as const, priority: 0.8 })),
    ...spots.map((s) => ({ url: `${base}/?spot=${s.slug}`, lastModified: s.updatedAt, changeFrequency: "weekly" as const, priority: 0.6 })),
  ];
}
