import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import { isAdminMode } from "@/lib/adminMode";

let cached: S3Client | null = null;

export function s3() {
  if (!cached) {
    cached = new S3Client({ region: process.env.AWS_REGION ?? "us-east-1" });
  }
  return cached;
}

export function assetsBucket() {
  const bucket = process.env.S3_ASSETS_BUCKET;
  if (!bucket) throw new Error("S3_ASSETS_BUCKET env var is not set");
  return bucket;
}

export function assetsBaseUrl() {
  return (
    process.env.NEXT_PUBLIC_ASSETS_BASE_URL ??
    `https://${assetsBucket()}.s3.amazonaws.com`
  );
}

export function publicUrlFor(key: string) {
  return `${assetsBaseUrl()}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

// Upload endpoints share the same admin gate as the rest of the write surface.
export function isAdminModeRequest() {
  return isAdminMode();
}

// Upload bytes we already hold server-side. The browser multipart flow
// (/api/uploads/{start,part,complete}) exists because the *browser* holds the
// file; when the server does, a single PutObject is the whole job. Key naming
// matches that flow so objects from either path sort together in the bucket.
export async function storeBuffer(
  body: Buffer,
  keyPrefix: string,
  fileName: string,
  contentType: string
): Promise<StoredImage> {
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]+/g, "_");
  const safePrefix = keyPrefix.replace(/[^a-zA-Z0-9/_-]+/g, "_");
  const key = `${safePrefix}/${Date.now()}-${randomUUID().slice(0, 8)}-${safeName}`;

  await s3().send(
    new PutObjectCommand({
      Bucket: assetsBucket(),
      Key: key,
      Body: body,
      ContentType: contentType,
    })
  );

  return { key, publicUrl: publicUrlFor(key), mimeType: contentType, sizeBytes: body.length };
}

const MIME_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  // Generated video clips go through the same path (storeGeneratedImage takes a
  // data URL or an https URL of any media type).
  "video/mp4": "mp4",
  "video/webm": "webm",
};

export type StoredImage = {
  key: string;
  publicUrl: string;
  mimeType: string;
  sizeBytes: number;
};

// Upload an image produced by a model (either a data URL or an https URL) to S3.
// Returns the stored object's public URL and metadata.
export async function storeGeneratedImage(
  source: string,
  keyPrefix: string,
  filename: string
): Promise<StoredImage> {
  let buffer: Buffer;
  let mimeType = "image/png";

  if (source.startsWith("data:")) {
    const match = source.match(/^data:([^;]+);base64,([\s\S]*)$/);
    if (!match) throw new Error("Invalid data URL");
    mimeType = match[1];
    buffer = Buffer.from(match[2], "base64");
  } else if (source.startsWith("http://") || source.startsWith("https://")) {
    const res = await fetch(source);
    if (!res.ok) throw new Error(`Failed to fetch image: ${res.status}`);
    // Strip content-type parameters ("image/png; charset=…") so the
    // MIME_EXT lookup doesn't fall through to ".bin".
    mimeType = (res.headers.get("content-type") ?? "image/png").split(";")[0].trim();
    const arr = await res.arrayBuffer();
    buffer = Buffer.from(arr);
  } else {
    throw new Error("Unsupported image source");
  }

  const ext = MIME_EXT[mimeType] ?? "bin";
  const safePrefix = keyPrefix.replace(/[^a-zA-Z0-9/_-]+/g, "_");
  const safeName = `${filename.replace(/[^a-zA-Z0-9._-]+/g, "_")}.${ext}`;
  const key = `${safePrefix}/${safeName}`;

  await s3().send(
    new PutObjectCommand({
      Bucket: assetsBucket(),
      Key: key,
      Body: buffer,
      ContentType: mimeType,
    })
  );

  return {
    key,
    publicUrl: publicUrlFor(key),
    mimeType,
    sizeBytes: buffer.length,
  };
}
