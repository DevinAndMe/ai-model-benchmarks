import { NextRequest, NextResponse } from "next/server";
import { CreateMultipartUploadCommand } from "@aws-sdk/client-s3";
import { s3, assetsBucket, isAdminModeRequest, publicUrlFor } from "@/lib/s3";
import { randomUUID } from "node:crypto";
import { readJson, badRequest } from "@/lib/apiErrors";

// POST /api/uploads/start
// Body: { fileName: string, contentType: string, prefix?: string }
// Returns: { uploadId, key, bucket, publicUrl }
export async function POST(req: NextRequest) {
  if (!isAdminModeRequest()) {
    return NextResponse.json({ error: "Admin mode only" }, { status: 403 });
  }

  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");
  const { fileName, contentType, prefix } = body as {
    fileName?: string;
    contentType?: string;
    prefix?: string;
  };

  if (!fileName || !contentType) {
    return NextResponse.json(
      { error: "fileName and contentType are required" },
      { status: 400 }
    );
  }

  const safeName = fileName.replace(/[^a-zA-Z0-9._-]+/g, "_");
  const safePrefix = (prefix ?? "uploads").replace(/[^a-zA-Z0-9/_-]+/g, "_");
  const key = `${safePrefix}/${Date.now()}-${randomUUID().slice(0, 8)}-${safeName}`;

  const bucket = assetsBucket();
  const result = await s3().send(
    new CreateMultipartUploadCommand({
      Bucket: bucket,
      Key: key,
      ContentType: contentType,
    })
  );

  return NextResponse.json({
    uploadId: result.UploadId,
    key,
    bucket,
    publicUrl: publicUrlFor(key),
  });
}
