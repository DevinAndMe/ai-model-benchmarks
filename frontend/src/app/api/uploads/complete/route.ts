import { NextRequest, NextResponse } from "next/server";
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
} from "@aws-sdk/client-s3";
import { s3, assetsBucket, isAdminModeRequest, publicUrlFor } from "@/lib/s3";
import { readJson, badRequest } from "@/lib/apiErrors";

type PartInput = { PartNumber: number; ETag: string };

// POST /api/uploads/complete
// Body: { key, uploadId, parts: [{PartNumber, ETag}], abort?: boolean }
export async function POST(req: NextRequest) {
  if (!isAdminModeRequest()) {
    return NextResponse.json({ error: "Admin mode only" }, { status: 403 });
  }

  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");
  const { key, uploadId, parts, abort } = body as {
    key?: string;
    uploadId?: string;
    parts?: PartInput[];
    abort?: boolean;
  };

  if (!key || !uploadId) {
    return NextResponse.json(
      { error: "key and uploadId are required" },
      { status: 400 }
    );
  }

  const bucket = assetsBucket();

  if (abort) {
    await s3().send(
      new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId })
    );
    return NextResponse.json({ aborted: true });
  }

  if (!Array.isArray(parts) || parts.length === 0) {
    return NextResponse.json({ error: "parts array required" }, { status: 400 });
  }

  const sorted = [...parts].sort((a, b) => a.PartNumber - b.PartNumber);

  const result = await s3().send(
    new CompleteMultipartUploadCommand({
      Bucket: bucket,
      Key: key,
      UploadId: uploadId,
      MultipartUpload: { Parts: sorted },
    })
  );

  return NextResponse.json({
    key: result.Key ?? key,
    bucket: result.Bucket ?? bucket,
    etag: result.ETag,
    publicUrl: publicUrlFor(key),
  });
}
