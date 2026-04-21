// Browser-side S3 multipart upload client.
// Talks to /api/uploads/{start,part,complete} and PUTs parts directly to S3.

const DEFAULT_CHUNK_SIZE = 8 * 1024 * 1024; // 8 MiB (S3 minimum except last part is 5 MiB)

export type UploadResult = {
  publicUrl: string;
  key: string;
  sizeBytes: number;
  mimeType: string;
  fileName: string;
};

export type UploadOptions = {
  prefix?: string;
  chunkSize?: number;
  onProgress?: (fractionDone: number) => void;
};

export async function uploadFileViaMultipart(
  file: File,
  opts: UploadOptions = {}
): Promise<UploadResult> {
  const chunkSize = opts.chunkSize ?? DEFAULT_CHUNK_SIZE;

  const startRes = await fetch("/api/uploads/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fileName: file.name,
      contentType: file.type || "application/octet-stream",
      prefix: opts.prefix,
    }),
  });
  if (!startRes.ok) throw new Error(`start upload failed: ${await startRes.text()}`);
  const { uploadId, key, publicUrl } = (await startRes.json()) as {
    uploadId: string;
    key: string;
    publicUrl: string;
  };

  const totalParts = Math.max(1, Math.ceil(file.size / chunkSize));
  const parts: { PartNumber: number; ETag: string }[] = [];

  try {
    for (let i = 0; i < totalParts; i++) {
      const partNumber = i + 1;
      const from = i * chunkSize;
      const to = Math.min(file.size, from + chunkSize);
      const blob = file.slice(from, to);

      const partRes = await fetch("/api/uploads/part", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, uploadId, partNumber }),
      });
      if (!partRes.ok) throw new Error(`sign part ${partNumber} failed: ${await partRes.text()}`);
      const { url } = (await partRes.json()) as { url: string };

      const put = await fetch(url, { method: "PUT", body: blob });
      if (!put.ok) throw new Error(`PUT part ${partNumber} failed: ${put.status}`);
      const etag = put.headers.get("etag");
      if (!etag) throw new Error("S3 did not return an ETag; check bucket CORS ExposedHeaders");

      parts.push({ PartNumber: partNumber, ETag: etag.replace(/"/g, "") });
      opts.onProgress?.((i + 1) / totalParts);
    }

    const completeRes = await fetch("/api/uploads/complete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, uploadId, parts }),
    });
    if (!completeRes.ok) throw new Error(`complete failed: ${await completeRes.text()}`);
    const completed = (await completeRes.json()) as { publicUrl: string; key: string };

    return {
      publicUrl: completed.publicUrl ?? publicUrl,
      key: completed.key ?? key,
      sizeBytes: file.size,
      mimeType: file.type || "application/octet-stream",
      fileName: file.name,
    };
  } catch (err) {
    // Best-effort abort so S3 doesn't keep the in-progress upload around.
    try {
      await fetch("/api/uploads/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, uploadId, abort: true }),
      });
    } catch {}
    throw err;
  }
}
