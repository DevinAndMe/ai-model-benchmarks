import { NextResponse } from "next/server";
import { isAdminMode } from "@/lib/adminMode";

// Authorization gate for mutating / cost-incurring API routes (anything that
// writes data or spends OpenRouter credits). Call at the very top of the
// handler:
//
//   const denied = adminGate();
//   if (denied) return denied;
//
// Returns a 404 (not 403) when admin mode is off, so on the public deploy these
// endpoints are indistinguishable from routes that don't exist. This is the
// primary protection; the publish-deploy allowlist additionally omits the
// standalone admin route files as defense in depth.
export function adminGate(): NextResponse | null {
  if (!isAdminMode()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return null;
}
