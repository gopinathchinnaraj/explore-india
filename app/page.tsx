// Home / map page. The map itself is a client component (HomeClient); this server wrapper adds
// per-place SEO from the admin's SEO fields (title, meta description, sharing image, canonical URL)
// for deep links like /?spot=virupaksha-temple and /?dest=hampi, plus JSON-LD for search engines.

import type { Metadata } from "next";
import prisma from "@/lib/db/prisma";
import { getSettings } from "@/lib/admin/settings";
import HomeClient from "./HomeClient";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/+$/, "");
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.slice(0, 120);
const clip = (s: string | null | undefined, n: number) => (s ? (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s) : undefined);

async function loadPlace(sp: Record<string, string | string[] | undefined>) {
  const spotSlug = one(sp.spot);
  const destSlug = one(sp.dest);
  if (spotSlug) {
    const s = await prisma.spot.findFirst({
      where: { slug: spotSlug, status: "APPROVED", isActive: true },
      select: {
        name: true, slug: true, seoTitle: true, seoDescription: true, shortDescription: true, description: true, socialImageUrl: true, coverImageUrl: true,
        canonicalUrl: true, latitude: true, longitude: true, address: true, rating: true, reviewCount: true, destination: { select: { name: true } },
      },
    });
    if (s) return { kind: "spot" as const, ...s };
  }
  if (destSlug) {
    const d = await prisma.destination.findFirst({
      where: { slug: destSlug, status: "APPROVED", isActive: true },
      select: { name: true, slug: true, seoTitle: true, seoDescription: true, shortDescription: true, description: true, socialImageUrl: true, coverImageUrl: true, canonicalUrl: true, latitude: true, longitude: true },
    });
    if (d) return { kind: "destination" as const, ...d };
  }
  return null;
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const place = await loadPlace(await searchParams).catch(() => null);
  if (!place) return {};
  const settings = await getSettings();
  const where = place.kind === "spot" && place.destination.name !== place.name ? `, ${place.destination.name}` : "";
  const title = place.seoTitle || (place.kind === "spot" ? `${place.name}${where} | ${settings.siteName}` : `${place.name} travel guide | ${settings.siteName}`);
  const description = place.seoDescription || clip(place.shortDescription || place.description, 160) || settings.defaultSeoDescription;
  const image = place.socialImageUrl || place.coverImageUrl || undefined;
  const canonical = place.canonicalUrl || (appUrl() ? `${appUrl()}/?${place.kind === "spot" ? "spot" : "dest"}=${place.slug}` : undefined);
  return {
    title,
    description,
    alternates: canonical ? { canonical } : undefined,
    openGraph: { title, description, type: "website", ...(image ? { images: [{ url: image }] } : {}), ...(canonical ? { url: canonical } : {}) },
    twitter: { card: image ? "summary_large_image" : "summary", title, description, ...(image ? { images: [image] } : {}) },
  };
}

export default async function Page({ searchParams }: Props) {
  const place = await loadPlace(await searchParams).catch(() => null);
  const jsonLd = place
    ? {
        "@context": "https://schema.org",
        "@type": place.kind === "spot" ? "TouristAttraction" : "TouristDestination",
        name: place.name,
        description: clip(place.shortDescription || place.description, 300),
        image: place.coverImageUrl || undefined,
        geo: { "@type": "GeoCoordinates", latitude: place.latitude, longitude: place.longitude },
        ...(place.kind === "spot" && place.address ? { address: place.address } : {}),
      }
    : null;
  return (
    <>
      {jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />}
      <HomeClient />
    </>
  );
}
