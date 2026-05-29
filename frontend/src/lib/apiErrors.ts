// Prisma raises P2025 ("record not found") when an update/delete targets a row
// that doesn't exist. Without handling, that surfaces as an unhandled 500 with
// a raw Prisma message in the response body. Duck-typed so we don't depend on
// the generated Prisma error class being importable here.
export function isRecordNotFound(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { code?: string }).code === "P2025"
  );
}
