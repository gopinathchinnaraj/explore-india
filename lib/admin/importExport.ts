// Bulk CSV import / export for spots and destinations. Server-only.
// Imports never publish: every created record is a DRAFT for review.

import prisma from "@/lib/db/prisma";
import { Prisma } from "@prisma/client";
import type { AdminActor } from "@/lib/auth/server";
import { parseCsvObjects } from "./csv";
import { createSpot, parseSpotInput } from "./spotAdmin";
import { createDestination, parseDestinationInput } from "./destinationAdmin";
import { findSpotDuplicates, type DuplicateMatch } from "./quality";
import { logActivity } from "./activity";

export const SPOT_COLUMNS = [
  "name", "destination", "latitude", "longitude", "categories", "short_description", "description", "address", "city", "district",
  "entry_fee", "opening_hours", "best_time_to_visit", "visit_duration_minutes", "how_to_reach", "accessibility",
  "website", "contact_phone", "contact_email", "slug",
];
export const DESTINATION_COLUMNS = ["name", "state", "district", "region", "latitude", "longitude", "short_description", "description", "categories", "slug"];

export const MAX_IMPORT_ROWS = 1000;

export function templateFor(type: "spot" | "destination") {
  if (type === "spot")
    return {
      headers: SPOT_COLUMNS,
      example: {
        name: "Virupaksha Temple",
        destination: "hampi",
        latitude: "15.3350",
        longitude: "76.4600",
        categories: "temples;unesco",
        short_description: "A living 7th-century temple at the heart of Hampi.",
        description: "",
        address: "Hampi, Karnataka 583239",
        city: "Hampi",
        district: "Vijayanagara",
        entry_fee: "",
        opening_hours: "6 am – 1 pm, 5 pm – 9 pm",
        best_time_to_visit: "October to February",
        visit_duration_minutes: "60",
        how_to_reach: "",
        accessibility: "",
        website: "",
        contact_phone: "",
        contact_email: "",
        slug: "",
      },
    };
  return {
    headers: DESTINATION_COLUMNS,
    example: { name: "Hampi", state: "Karnataka", district: "Vijayanagara", region: "Hampi", latitude: "15.3350", longitude: "76.4600", short_description: "Ruins of the Vijayanagara empire.", description: "", categories: "historical;unesco", slug: "" },
  };
}

interface Lookups {
  destinations: Map<string, number>;
  categories: Map<string, number>;
  states: Map<string, number>;
}

async function loadLookups(): Promise<Lookups> {
  const [d, c, s] = await Promise.all([
    prisma.destination.findMany({ select: { id: true, slug: true, name: true } }),
    prisma.category.findMany({ select: { id: true, slug: true, name: true } }),
    prisma.state.findMany({ select: { id: true, slug: true, name: true } }),
  ]);
  const map = (rows: Array<{ id: number; slug: string; name: string }>) => {
    const m = new Map<string, number>();
    rows.forEach((r) => {
      m.set(r.slug.toLowerCase(), r.id);
      m.set(r.name.toLowerCase(), r.id);
    });
    return m;
  };
  return { destinations: map(d), categories: map(c), states: map(s) };
}

function resolveCategories(raw: string, lk: Lookups, errors: string[]): number[] {
  if (!raw) return [];
  const ids: number[] = [];
  for (const part of raw.split(/[;|]/).map((x) => x.trim()).filter(Boolean)) {
    const id = lk.categories.get(part.toLowerCase());
    if (id) ids.push(id);
    else errors.push(`Unknown category “${part}”`);
  }
  return [...new Set(ids)];
}

function spotBody(r: Record<string, string>, lk: Lookups, errors: string[]): Record<string, unknown> {
  const destinationId = r.destination ? lk.destinations.get(r.destination.toLowerCase()) : undefined;
  if (r.destination && !destinationId) errors.push(`Unknown destination “${r.destination}”`);
  if (!r.destination) errors.push("destination is required");
  return {
    name: r.name,
    destinationId: destinationId ?? null,
    latitude: r.latitude,
    longitude: r.longitude,
    categoryIds: resolveCategories(r.categories, lk, errors),
    shortDescription: r.short_description,
    description: r.description,
    address: r.address,
    city: r.city,
    district: r.district,
    entryFee: r.entry_fee,
    openingHours: r.opening_hours,
    bestTimeToVisit: r.best_time_to_visit,
    visitDurationMinutes: r.visit_duration_minutes,
    howToReach: r.how_to_reach,
    accessibilityInfo: r.accessibility,
    website: r.website,
    contactPhone: r.contact_phone,
    contactEmail: r.contact_email,
    slug: r.slug || undefined,
  };
}

function destinationBody(r: Record<string, string>, lk: Lookups, errors: string[], forPreview: boolean): Record<string, unknown> {
  const stateId = r.state ? lk.states.get(r.state.toLowerCase()) : undefined;
  if (!stateId) errors.push(r.state ? `Unknown state “${r.state}”` : "state is required");
  return {
    name: r.name,
    stateId: stateId ?? null,
    // District names are created on import; skip during preview so it stays read-only
    ...(r.district && !forPreview ? { districtName: r.district } : {}),
    region: r.region,
    latitude: r.latitude,
    longitude: r.longitude,
    shortDescription: r.short_description,
    description: r.description,
    categoryIds: resolveCategories(r.categories, lk, errors),
    slug: r.slug || undefined,
  };
}

export interface PreviewRow {
  row: number;
  name: string;
  errors: string[];
  duplicates: DuplicateMatch[];
  valid: boolean;
}

export async function previewImport(type: "spot" | "destination", csv: string): Promise<{ rows: PreviewRow[]; headers: string[]; missingColumns: string[]; unknownColumns: string[] }> {
  const { headers, rows } = parseCsvObjects(csv);
  if (rows.length > MAX_IMPORT_ROWS) throw new Error(`Import at most ${MAX_IMPORT_ROWS} rows at a time`);
  const expected = type === "spot" ? SPOT_COLUMNS : DESTINATION_COLUMNS;
  const required = type === "spot" ? ["name", "destination", "latitude", "longitude"] : ["name", "state", "latitude", "longitude"];
  const lk = await loadLookups();
  const seenNames = new Map<string, number>();
  const out: PreviewRow[] = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const errors: string[] = [];
    let duplicates: DuplicateMatch[] = [];
    if (type === "spot") {
      const body = spotBody(r, lk, errors);
      const parsed = await parseSpotInput(body, false);
      if (!parsed.errors.ok) errors.push(...Object.entries(parsed.errors.errors).map(([f, m]) => `${f} ${m}`));
      if (parsed.errors.ok || (parsed.data.name && parsed.data.latitude)) {
        duplicates = await findSpotDuplicates({
          name: r.name,
          destinationId: body.destinationId as number | null,
          latitude: Number(r.latitude),
          longitude: Number(r.longitude),
          address: r.address || null,
        });
        duplicates = duplicates.filter((d) => d.confidence >= 60);
      }
    } else {
      const body = destinationBody(r, lk, errors, true);
      const parsed = await parseDestinationInput(body, false);
      if (!parsed.errors.ok) errors.push(...Object.entries(parsed.errors.errors).map(([f, m]) => `${f} ${m}`));
      if (r.name && lk.destinations.has(r.name.toLowerCase())) errors.push("A destination with this name already exists");
    }
    const key = (r.name || "").toLowerCase();
    if (key && seenNames.has(key)) errors.push(`Same name as row ${seenNames.get(key)! + 2} in this file`);
    else if (key) seenNames.set(key, i);
    out.push({ row: i + 2, name: r.name || "(no name)", errors: [...new Set(errors)], duplicates, valid: errors.length === 0 });
  }
  return {
    rows: out,
    headers,
    missingColumns: required.filter((c) => !headers.includes(c)),
    unknownColumns: headers.filter((h) => !expected.includes(h)),
  };
}

export async function commitImport(
  type: "spot" | "destination",
  csv: string,
  selectedRows: number[],
  actor: AdminActor,
  fileName: string | null
) {
  const { rows } = parseCsvObjects(csv);
  if (rows.length > MAX_IMPORT_ROWS) throw new Error(`Import at most ${MAX_IMPORT_ROWS} rows at a time`);
  const want = new Set(selectedRows);
  const lk = await loadLookups();
  const created: Array<{ row: number; id: number; name: string }> = [];
  const errors: Array<{ row: number; name: string; error: string }> = [];
  let skipped = 0;

  for (let i = 0; i < rows.length; i++) {
    const rowNo = i + 2;
    if (!want.has(rowNo)) {
      skipped++;
      continue;
    }
    const r = rows[i];
    const problems: string[] = [];
    try {
      if (type === "spot") {
        const body = { ...spotBody(r, lk, problems), status: "DRAFT" };
        if (problems.length) throw new Error(problems.join("; "));
        // The admin already reviewed duplicates in the preview and chose this row
        const res = await createSpot(body, actor, { skipDuplicateCheck: true });
        if (res.errors) throw new Error(res.errors.message);
        created.push({ row: rowNo, id: res.spot!.id, name: res.spot!.name });
      } else {
        const body = destinationBody(r, lk, problems, false);
        if (problems.length) throw new Error(problems.join("; "));
        const res = await createDestination(body, actor);
        if (res.errors) throw new Error(res.errors.message);
        created.push({ row: rowNo, id: res.destination!.id, name: res.destination!.name });
        lk.destinations.set(res.destination!.name.toLowerCase(), res.destination!.id);
      }
    } catch (err) {
      errors.push({ row: rowNo, name: r.name || "", error: err instanceof Error ? err.message : String(err) });
    }
  }

  const batch = await prisma.importBatch.create({
    data: {
      entityType: type,
      fileName,
      totalRows: rows.length,
      importedRows: created.length,
      skippedRows: skipped,
      errorRows: errors.length,
      errors: errors as unknown as Prisma.InputJsonValue,
      createdIds: created.map((c) => c.id) as unknown as Prisma.InputJsonValue,
      createdBy: actor.email,
    },
  });
  await logActivity(actor, "import.commit", { type: "import", id: batch.id, name: fileName }, { entityType: type, imported: created.length, errors: errors.length, skipped });
  return { batchId: batch.id, created, errors, skipped };
}

export async function exportRows(type: "spot" | "destination") {
  if (type === "spot") {
    const spots = await prisma.spot.findMany({
      orderBy: [{ destinationId: "asc" }, { name: "asc" }],
      include: {
        destination: { select: { slug: true, name: true, state: { select: { name: true } } } },
        categories: { select: { category: { select: { slug: true } } } },
        _count: { select: { images: true, reviews: true, videos: true } },
      },
    });
    const headers = ["id", "status", ...SPOT_COLUMNS, "state", "featured", "completeness", "photos", "reviews", "videos", "source", "created_at", "updated_at"];
    const rows = spots.map((s) => ({
      id: s.id,
      status: s.status,
      name: s.name,
      destination: s.destination.slug,
      latitude: s.latitude,
      longitude: s.longitude,
      categories: s.categories.map((c) => c.category.slug),
      short_description: s.shortDescription,
      description: s.description,
      address: s.address,
      city: s.city,
      district: s.district,
      entry_fee: s.entryFee,
      opening_hours: s.openingHours,
      best_time_to_visit: s.bestTimeToVisit,
      visit_duration_minutes: s.visitDurationMinutes,
      how_to_reach: s.howToReach,
      accessibility: s.accessibilityInfo,
      website: s.website,
      contact_phone: s.contactPhone,
      contact_email: s.contactEmail,
      slug: s.slug,
      state: s.destination.state.name,
      featured: s.isFeatured ? "yes" : "",
      completeness: s.completenessScore,
      photos: s._count.images,
      reviews: s._count.reviews,
      videos: s._count.videos,
      source: s.discoverySource,
      created_at: s.createdAt,
      updated_at: s.updatedAt,
    }));
    return { headers, rows };
  }
  const dests = await prisma.destination.findMany({
    orderBy: { name: "asc" },
    include: { state: { select: { name: true } }, district: { select: { name: true } }, categories: { select: { category: { select: { slug: true } } } }, _count: { select: { spots: true } } },
  });
  const headers = ["id", "status", ...DESTINATION_COLUMNS, "featured", "spots", "created_at", "updated_at"];
  const rows = dests.map((d) => ({
    id: d.id,
    status: d.status,
    name: d.name,
    state: d.state.name,
    district: d.district?.name,
    region: d.region,
    latitude: d.latitude,
    longitude: d.longitude,
    short_description: d.shortDescription,
    description: d.description,
    categories: d.categories.map((c) => c.category.slug),
    slug: d.slug,
    featured: d.isFeatured ? "yes" : "",
    spots: d._count.spots,
    created_at: d.createdAt,
    updated_at: d.updatedAt,
  }));
  return { headers, rows };
}
