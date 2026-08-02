import { NextResponse } from "next/server";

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

// Prisma raises P2002 when an insert/update violates a unique constraint (e.g.
// two challenges resolving to the same slug). Callers turn that into a 409
// instead of a raw 500. Duck-typed for the same reason as above.
export function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { code?: string }).code === "P2002"
  );
}

// Parse a JSON request body. Returns null when the body is missing, malformed,
// or not a JSON object — callers turn that into a 400 via badRequest() instead
// of letting req.json() throw and surface as an unhandled 500.
// Deliberately typed loose (like req.json() itself); routes validate fields.
/* eslint-disable @typescript-eslint/no-explicit-any */
export async function readJson(req: Request): Promise<any | null> {
  try {
    const body = await req.json();
    return body && typeof body === "object" ? body : null;
  } catch {
    return null;
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export function badRequest(error: string): NextResponse {
  return NextResponse.json({ error }, { status: 400 });
}
