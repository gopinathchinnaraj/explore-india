// Content quality: completeness score, pre-approval validation and duplicate detection.
// Server-only. Pure database reads + coordinate math — never calls external APIs.

import prisma from "@/lib/db/prisma";
import { validCoords } from "./validate";

// ─── Completeness ─────────────────────────────────────────────────────────────

export interface CompletenessCheck {
  key: string;
  label: string;
  ok: boolean;
  weight: number;
  /** Optional items (videos, reviews) never count against validity — some places have none. */
  optional?: boolean;
  hint?: string;
}

export interface Completeness {
  score: number;
  checks: CompletenessCheck[];
}

type SpotForScore = {
  name: string;
  address: string | null;
  city: string | null;
  latitude: number;
  longitude: number;
  destinationId: number | null;
  description: string | null;
  shortDescription: string | null;
  coverImageUrl: string | null;
  discoverySource: string | null;
  fieldSources: unknown;
  categories: unknown[];
  images: Array<{ sourceType: string; attribution: string | null; sourceUrl: string | null; provider: string | null }>;
  _count: { videos: number; reviews: number; nearbyFrom: number };
};

export function scoreSpot(s: SpotForScore): Completeness {
  const desc = (s.description || "").trim();
  const photos = s.images.length;
  const attributed = s.images.every((i) => i.sourceType !== "OTHER" || i.attribution || i.sourceUrl || i.provider);
  const checks: CompletenessCheck[] = [
    { key: "basic", label: "Name and address", ok: Boolean(s.name && (s.address || s.city)), weight: 10, hint: "Add an address or city" },
    { key: "coords", label: "Valid coordinates", ok: validCoords(s.latitude, s.longitude), weight: 15, hint: "Pick the location on the map" },
    { key: "destination", label: "Destination", ok: Boolean(s.destinationId), weight: 5 },
    { key: "description", label: "Description", ok: desc.length >= 80 || Boolean(s.shortDescription && desc.length > 0), weight: 15, hint: "Write at least a few sentences" },
    { key: "categories", label: "Categories", ok: s.categories.length > 0, weight: 10, hint: "Choose at least one category" },
    { key: "cover", label: "Cover photo", ok: Boolean(s.coverImageUrl || photos > 0), weight: 10, hint: "Add or choose a main photo" },
    { key: "photos", label: "3+ additional photos", ok: photos >= 3, weight: 10, hint: `${photos} photo${photos === 1 ? "" : "s"} so far` },
    { key: "videos", label: "Videos", ok: s._count.videos > 0, weight: 5, optional: true, hint: "Optional — not every place has videos" },
    { key: "reviews", label: "Reviews", ok: s._count.reviews > 0, weight: 5, optional: true, hint: "Optional — not every place has reviews" },
    { key: "nearby", label: "Nearby places", ok: s._count.nearbyFrom > 0, weight: 5, hint: "Recalculate nearby places" },
    { key: "sources", label: "Source attribution", ok: Boolean(s.discoverySource) && attributed, weight: 10, hint: "Record where each photo came from" },
  ];
  const score = checks.reduce((sum, c) => sum + (c.ok ? c.weight : 0), 0);
  return { score, checks };
}

const SCORE_SELECT = {
  name: true,
  address: true,
  city: true,
  latitude: true,
  longitude: true,
  destinationId: true,
  description: true,
  shortDescription: true,
  coverImageUrl: true,
  discoverySource: true,
  fieldSources: true,
  categories: { select: { categoryId: true } },
  images: { select: { sourceType: true, attribution: true, sourceUrl: true, provider: true } },
  _count: { select: { videos: true, reviews: { where: { isHidden: false } }, nearbyFrom: { where: { isExcluded: false } } } },
} as const;

export async function getSpotCompleteness(spotId: number): Promise<Completeness | null> {
  const spot = await prisma.spot.findUnique({ where: { id: spotId }, select: SCORE_SELECT });
  return spot ? scoreSpot(spot) : null;
}

/** Recompute and store completenessScore. Never throws. */
export async function refreshCompleteness(spotIds: number[]): Promise<void> {
  for (const id of spotIds) {
    try {
      const c = await getSpotCompleteness(id);
      if (c) await prisma.spot.update({ where: { id }, data: { completenessScore: c.score } });
    } catch (err) {
      console.warn(`[quality] completeness refresh failed for spot ${id}:`, err);
    }
  }
}

// ─── Pre-approval validation ──────────────────────────────────────────────────

export interface ApprovalIssue {
  field: string;
  message: string;
  blocking: boolean;
}

export interface SpotForApproval {
  name: string;
  latitude: number;
  longitude: number;
  description: string | null;
  shortDescription: string | null;
  coverImageUrl: string | null;
  destination: { id: number; status: string; isActive: boolean } | null;
  imageCount: number;
  categoryCount: number;
}

/** Pure check on an already-loaded spot (no queries). */
export function approvalIssues(s: SpotForApproval): ApprovalIssue[] {
  const issues: ApprovalIssue[] = [];
  if (!s.name?.trim()) issues.push({ field: "name", message: "Name is missing", blocking: true });
  if (!validCoords(s.latitude, s.longitude)) issues.push({ field: "coordinates", message: "Coordinates are missing or outside India", blocking: true });
  if (!s.destination) issues.push({ field: "destination", message: "No destination", blocking: true });
  else if (s.destination.status !== "APPROVED" || !s.destination.isActive)
    issues.push({ field: "destination", message: "Its destination isn't published, so the spot won't be reachable from it", blocking: false });
  if (!s.description?.trim() && !s.shortDescription?.trim()) issues.push({ field: "description", message: "Add a description", blocking: true });
  if (!s.coverImageUrl && s.imageCount === 0) issues.push({ field: "cover", message: "Add a cover photo", blocking: true });
  if (s.categoryCount === 0) issues.push({ field: "categories", message: "No categories — it won't appear in category filters", blocking: false });
  if (s.imageCount < 2) issues.push({ field: "photos", message: "Fewer than 2 photos", blocking: false });
  return issues;
}

export async function validateSpotForApproval(spotId: number): Promise<ApprovalIssue[]> {
  const s = await prisma.spot.findUnique({
    where: { id: spotId },
    select: {
      name: true,
      latitude: true,
      longitude: true,
      description: true,
      shortDescription: true,
      coverImageUrl: true,
      destination: { select: { id: true, status: true, isActive: true } },
      _count: { select: { images: true, categories: true } },
    },
  });
  if (!s) return [{ field: "spot", message: "Spot not found", blocking: true }];
  return approvalIssues({ ...s, imageCount: s._count.images, categoryCount: s._count.categories });
}

export async function validateDestinationForApproval(destinationId: number): Promise<ApprovalIssue[]> {
  const d = await prisma.destination.findUnique({
    where: { id: destinationId },
    select: { name: true, latitude: true, longitude: true, description: true, shortDescription: true, coverImageUrl: true, _count: { select: { images: true } } },
  });
  if (!d) return [{ field: "destination", message: "Destination not found", blocking: true }];
  const issues: ApprovalIssue[] = [];
  if (!validCoords(d.latitude, d.longitude)) issues.push({ field: "coordinates", message: "Coordinates are missing or outside India", blocking: true });
  if (!d.description?.trim() && !d.shortDescription?.trim()) issues.push({ field: "description", message: "Add a description", blocking: true });
  if (!d.coverImageUrl && d._count.images === 0) issues.push({ field: "cover", message: "No cover image", blocking: false });
  return issues;
}

// ─── Duplicate detection ──────────────────────────────────────────────────────

export function haversineMeters(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371000;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLng = ((bLng - aLng) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

const normName = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]/g, "");

function nameSimilarity(a: string, b: string): number {
  const x = normName(a);
  const y = normName(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.includes(y) || y.includes(x)) return 0.8;
  // bigram Dice coefficient
  const grams = (s: string) => new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2)));
  const ga = grams(x);
  const gb = grams(y);
  let common = 0;
  for (const g of ga) if (gb.has(g)) common++;
  return ga.size + gb.size ? (2 * common) / (ga.size + gb.size) : 0;
}

export interface DuplicateMatch {
  id: number;
  name: string;
  slug: string;
  status: string;
  destinationName: string;
  distanceMeters: number | null;
  reasons: string[];
  /** 0–100; ≥ 70 is a strong match */
  confidence: number;
  coverImageUrl: string | null;
}

export async function findSpotDuplicates(input: {
  name?: string | null;
  destinationId?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  address?: string | null;
  externalPlaceId?: string | null;
  excludeId?: number | null;
}): Promise<DuplicateMatch[]> {
  const hasCoords = validCoords(input.latitude ?? null, input.longitude ?? null);
  const name = input.name?.trim() || "";
  const firstWord = normName(name.split(/\s+/)[0] || "").length >= 3 ? name.split(/\s+/)[0] : name;
  const box = 0.05; // ~5 km

  const or: object[] = [];
  if (name) or.push({ name: { contains: firstWord, mode: "insensitive" } });
  if (hasCoords)
    or.push({
      latitude: { gte: input.latitude! - box, lte: input.latitude! + box },
      longitude: { gte: input.longitude! - box, lte: input.longitude! + box },
    });
  if (input.externalPlaceId) or.push({ externalPlaces: { some: { externalPlaceId: input.externalPlaceId } } });
  if (input.address && input.address.length > 8) or.push({ address: { equals: input.address, mode: "insensitive" } });
  if (or.length === 0) return [];

  const candidates = await prisma.spot.findMany({
    where: { OR: or, ...(input.excludeId ? { id: { not: input.excludeId } } : {}) },
    take: 60,
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
      address: true,
      latitude: true,
      longitude: true,
      destinationId: true,
      coverImageUrl: true,
      destination: { select: { name: true } },
      externalPlaces: { select: { externalPlaceId: true } },
    },
  });

  const matches: DuplicateMatch[] = [];
  for (const c of candidates) {
    const reasons: string[] = [];
    let confidence = 0;
    const sim = name ? nameSimilarity(name, c.name) : 0;
    const dist = hasCoords ? haversineMeters(input.latitude!, input.longitude!, c.latitude, c.longitude) : null;

    if (input.externalPlaceId && c.externalPlaces.some((e) => e.externalPlaceId === input.externalPlaceId)) {
      reasons.push("Same Google place ID");
      confidence = 100;
    }
    if (sim >= 0.99) reasons.push("Same name");
    else if (sim >= 0.6) reasons.push("Similar name");
    if (dist !== null && dist <= 300) reasons.push(`${Math.round(dist)} m away`);
    else if (dist !== null && dist <= 2000) reasons.push(`${(dist / 1000).toFixed(1)} km away`);
    if (input.destinationId && c.destinationId === input.destinationId && sim >= 0.6) reasons.push("Same destination");
    if (input.address && c.address && input.address.trim().toLowerCase() === c.address.trim().toLowerCase()) reasons.push("Same address");

    const near = dist !== null ? Math.max(0, 1 - dist / 2000) : 0;
    confidence = Math.max(confidence, Math.round(100 * (0.6 * sim + 0.4 * near)));
    if (reasons.includes("Same address")) confidence = Math.max(confidence, 75);
    if (sim >= 0.99 && input.destinationId && c.destinationId === input.destinationId) confidence = Math.max(confidence, 85);

    if (confidence >= 45 && reasons.length > 0) {
      matches.push({
        id: c.id,
        name: c.name,
        slug: c.slug,
        status: c.status,
        destinationName: c.destination.name,
        distanceMeters: dist !== null ? Math.round(dist) : null,
        reasons,
        confidence: Math.min(100, confidence),
        coverImageUrl: c.coverImageUrl,
      });
    }
  }
  return matches.sort((a, b) => b.confidence - a.confidence).slice(0, 8);
}
