import { NextRequest, NextResponse } from "next/server";
import { UploadPartCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { s3, assetsBucket, isAdminModeRequest } from "@/lib/s3";
import { readJson, badRequest } from "@/lib/apiErrors";

// POST /api/uploads/part
// Body: { key, uploadId, partNumber }
// Returns: { url } — presigned URL the browser PUTs the part to
export async function POST(req: NextRequest) {
  if (!isAdminModeRequest()) {
    return NextResponse.json({ error: "Admin mode only" }, { status: 403 });
  }

  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");
  const { key, uploadId, partNumber } = body as {
    key?: string;
    uploadId?: string;
    partNumber?: number;
  };

  if (!key || !uploadId || !partNumber) {
    return NextResponse.json(
      { error: "key, uploadId and partNumber are required" },
      { status: 400 }
    );
  }

  const url = await getSignedUrl(
    s3(),
    new UploadPartCommand({
      Bucket: assetsBucket(),
      Key: key,
      UploadId: uploadId,
      PartNumber: partNumber,
    }),
    { expiresIn: 60 * 30 }
  );

  return NextResponse.json({ url });
}
