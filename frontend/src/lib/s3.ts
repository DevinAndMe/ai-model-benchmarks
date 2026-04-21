import { S3Client } from "@aws-sdk/client-s3";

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

export function isAdminModeRequest() {
  return process.env.NODE_ENV === "development";
}
