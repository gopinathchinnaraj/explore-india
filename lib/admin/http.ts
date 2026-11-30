// Tiny helpers shared by /api/admin route handlers.

import { NextResponse } from "next/server";
import { FieldErrors } from "./validate";

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function invalid(errors: FieldErrors) {
  return NextResponse.json({ error: errors.message, fields: errors.errors }, { status: 400 });
}

export function bad(message: string, status = 400, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error: message, ...extra }, { status });
}

export function serverError(where: string, error: unknown) {
  console.error(`${where} error:`, error);
  return NextResponse.json({ error: error instanceof Error ? error.message : "Something went wrong" }, { status: 500 });
}

/** JSON response that converts BigInt (video view counts) to numbers. */
export function json(data: unknown, init?: ResponseInit) {
  return new NextResponse(JSON.stringify(data, (_k, v) => (typeof v === "bigint" ? Number(v) : v)), {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
}

export async function routeId(params: Promise<Record<string, string>>, key = "id"): Promise<number | null> {
  const raw = (await params)[key];
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}
