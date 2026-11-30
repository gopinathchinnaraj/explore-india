// S3-compatible object storage (Cloudflare R2, AWS S3, Backblaze B2, MinIO …). Server-only.
// Image files live here; PostgreSQL stores only their URL and metadata (MediaAsset).
//
// Required env (all server-side):
//   S3_ENDPOINT           e.g. https://<account>.r2.cloudflarestorage.com  or  https://s3.ap-south-1.amazonaws.com
//   S3_REGION             e.g. auto (R2) or ap-south-1
//   S3_BUCKET
//   S3_ACCESS_KEY_ID
//   S3_SECRET_ACCESS_KEY
//   S3_PUBLIC_BASE_URL    public URL that serves the bucket, e.g. https://media.example.com

import { randomUUID } from "crypto";
import { AwsClient } from "aws4fetch";
import prisma from "@/lib/db/prisma";

export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"] as const;
export const DEFAULT_MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

function config() {
  const endpoint = process.env.S3_ENDPOINT?.replace(/\/+$/, "");
  const bucket = process.env.S3_BUCKET;
  const accessKeyId = process.env.S3_ACCESS_KEY_ID;
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY;
  const publicBase = process.env.S3_PUBLIC_BASE_URL?.replace(/\/+$/, "");
  const region = process.env.S3_REGION || "auto";
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey || !publicBase) return null;
  return { endpoint, bucket, accessKeyId, secretAccessKey, publicBase, region };
}

export function isStorageConfigured(): boolean {
  return config() !== null;
}

/** Detect the real image type from the file's first bytes; never trust the browser's label. */
export function sniffImageType(bytes: Uint8Array): (typeof ALLOWED_IMAGE_TYPES)[number] | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(4, 8) === "ftyp" && /avi[fs]/.test(ascii(8, 12))) return "image/avif";
  return null;
}

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/avif": "avif" };

export class UploadError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/**
 * Validate and upload one image. Returns the MediaAsset row.
 * Throws UploadError with a user-facing message on any validation failure.
 */
export async function uploadImage(
  file: File,
  opts: { folder: string; uploadedBy?: string | null; maxBytes?: number }
): Promise<{ id: number; url: string; contentType: string; sizeBytes: number }> {
  const cfg = config();
  if (!cfg) throw new UploadError("Photo uploads aren't set up yet — add the S3_* storage settings to the server environment.", 503);

  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_UPLOAD_BYTES;
  if (file.size === 0) throw new UploadError(`${file.name || "File"} is empty`);
  if (file.size > maxBytes) throw new UploadError(`${file.name || "File"} is larger than ${Math.round(maxBytes / 1024 / 1024)} MB`);

  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffImageType(bytes);
  if (!type) throw new UploadError(`${file.name || "File"} isn't a JPEG, PNG, WebP or AVIF image`);

  const folder = opts.folder.replace(/[^a-z0-9/_-]/gi, "").replace(/^\/+|\/+$/g, "") || "uploads";
  const key = `${folder}/${new Date().toISOString().slice(0, 7)}/${randomUUID()}.${EXT[type]}`;

  const client = new AwsClient({ accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey, region: cfg.region, service: "s3" });
  const res = await client.fetch(`${cfg.endpoint}/${cfg.bucket}/${key}`, {
    method: "PUT",
    body: bytes,
    headers: { "Content-Type": type, "Cache-Control": "public, max-age=31536000, immutable" },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    console.error(`[storage] upload failed ${res.status}: ${text.slice(0, 300)}`);
    throw new UploadError("The storage service rejected the upload. Check the S3_* settings.", 502);
  }

  const asset = await prisma.mediaAsset.create({
    data: {
      storageKey: key,
      url: `${cfg.publicBase}/${key}`,
      contentType: type,
      sizeBytes: file.size,
      originalFilename: file.name?.slice(0, 200) || null,
      uploadedById: opts.uploadedBy ?? null,
    },
  });
  return { id: asset.id, url: asset.url, contentType: type, sizeBytes: file.size };
}

/** Delete a stored file once nothing references it any more. Never throws. */
export async function deleteAssetIfUnused(assetId: number): Promise<void> {
  try {
    const asset = await prisma.mediaAsset.findUnique({
      where: { id: assetId },
      select: { storageKey: true, _count: { select: { spotImages: true, destinationImages: true } } },
    });
    if (!asset || asset._count.spotImages + asset._count.destinationImages > 0) return;
    const cfg = config();
    if (cfg) {
      const client = new AwsClient({ accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey, region: cfg.region, service: "s3" });
      await client.fetch(`${cfg.endpoint}/${cfg.bucket}/${asset.storageKey}`, { method: "DELETE" });
    }
    await prisma.mediaAsset.delete({ where: { id: assetId } });
  } catch (err) {
    console.warn(`[storage] could not delete asset ${assetId}:`, err);
  }
}
