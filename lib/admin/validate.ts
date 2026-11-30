// Small input validators for admin API bodies. Each returns a cleaned value or records
// an error, so a route can collect every problem and answer once with a 400.

export class FieldErrors {
  errors: Record<string, string> = {};
  add(field: string, message: string) {
    if (!this.errors[field]) this.errors[field] = message;
  }
  get ok() {
    return Object.keys(this.errors).length === 0;
  }
  get message() {
    return Object.entries(this.errors)
      .map(([f, m]) => `${f}: ${m}`)
      .join("; ");
  }
}

/** undefined = not provided (leave as is); null = cleared. */
export function optString(e: FieldErrors, body: Record<string, unknown>, field: string, max = 500): string | null | undefined {
  if (!(field in body) || body[field] === undefined) return undefined;
  const v = body[field];
  if (v === null || v === "") return null;
  if (typeof v !== "string" && typeof v !== "number") {
    e.add(field, "must be text");
    return undefined;
  }
  const s = String(v).trim();
  if (!s) return null;
  if (s.length > max) {
    e.add(field, `must be at most ${max} characters`);
    return undefined;
  }
  return s;
}

export function reqString(e: FieldErrors, body: Record<string, unknown>, field: string, max = 200): string | undefined {
  const s = optString(e, body, field, max);
  if (s === null || s === undefined) {
    if (!e.errors[field]) e.add(field, "is required");
    return undefined;
  }
  return s;
}

export function optNumber(
  e: FieldErrors,
  body: Record<string, unknown>,
  field: string,
  opts: { min?: number; max?: number; int?: boolean } = {}
): number | null | undefined {
  if (!(field in body) || body[field] === undefined) return undefined;
  const v = body[field];
  if (v === null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).trim());
  if (!Number.isFinite(n)) {
    e.add(field, "must be a number");
    return undefined;
  }
  if (opts.int && !Number.isInteger(n)) {
    e.add(field, "must be a whole number");
    return undefined;
  }
  if (opts.min !== undefined && n < opts.min) {
    e.add(field, `must be at least ${opts.min}`);
    return undefined;
  }
  if (opts.max !== undefined && n > opts.max) {
    e.add(field, `must be at most ${opts.max}`);
    return undefined;
  }
  return n;
}

export function optBool(body: Record<string, unknown>, field: string): boolean | undefined {
  if (!(field in body) || body[field] === undefined) return undefined;
  const v = body[field];
  return v === true || v === "true" || v === 1 || v === "1" || v === "yes";
}

export function optUrl(e: FieldErrors, body: Record<string, unknown>, field: string): string | null | undefined {
  const s = optString(e, body, field, 2000);
  if (!s) return s;
  if (s.startsWith("/")) return s; // same-site relative path
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error();
    return u.toString();
  } catch {
    e.add(field, "must be a valid http(s) URL");
    return undefined;
  }
}

export function optEmail(e: FieldErrors, body: Record<string, unknown>, field: string): string | null | undefined {
  const s = optString(e, body, field, 200);
  if (!s) return s;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) {
    e.add(field, "must be a valid email address");
    return undefined;
  }
  return s.toLowerCase();
}

export function optEnum<T extends string>(e: FieldErrors, body: Record<string, unknown>, field: string, values: readonly T[]): T | undefined {
  if (!(field in body) || body[field] === undefined) return undefined;
  const v = body[field];
  if (typeof v === "string" && (values as readonly string[]).includes(v)) return v as T;
  e.add(field, `must be one of ${values.join(", ")}`);
  return undefined;
}

export function optIdList(e: FieldErrors, body: Record<string, unknown>, field: string): number[] | undefined {
  if (!(field in body) || body[field] === undefined) return undefined;
  const v = body[field];
  if (!Array.isArray(v)) {
    e.add(field, "must be a list");
    return undefined;
  }
  const ids = v.map(Number);
  if (ids.some((n) => !Number.isInteger(n) || n <= 0)) {
    e.add(field, "must be a list of ids");
    return undefined;
  }
  return [...new Set(ids)];
}

/** Coordinates must be real numbers inside India's bounding box (with a margin). */
export const INDIA_BOUNDS = { minLat: 5, maxLat: 38, minLng: 66, maxLng: 99 };

export function validCoords(lat: number | null | undefined, lng: number | null | undefined): boolean {
  if (typeof lat !== "number" || typeof lng !== "number") return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat === 0 && lng === 0) return false;
  return lat >= INDIA_BOUNDS.minLat && lat <= INDIA_BOUNDS.maxLat && lng >= INDIA_BOUNDS.minLng && lng <= INDIA_BOUNDS.maxLng;
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function isValidSlug(s: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s) && s.length <= 80;
}

/** First free slug of the form base, base-2, base-3 … using the given existence check. */
export async function uniqueSlug(base: string, exists: (slug: string) => Promise<boolean>): Promise<string> {
  const root = slugify(base) || "place";
  let slug = root;
  let n = 2;
  while (await exists(slug)) slug = `${root}-${n++}`;
  return slug;
}

export function parseId(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}
