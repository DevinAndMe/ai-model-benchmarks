import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import { adminGate } from "@/lib/adminGuard";
import { badRequest } from "@/lib/apiErrors";

export const dynamic = "force-dynamic";

// One screenshot from a grade-capture, for the grade-explanation modal.
//
// GET /api/admin/grading/file?challenge=<slug>&dir=<model dir>&file=<NN-….png>
//
// Every part is checked against a plain-name pattern before it touches the
// filesystem, so a request can only ever name a PNG inside data/grading.

const GRADING_DIR = path.join(process.cwd(), "data", "grading");
const NAME = /^[A-Za-z0-9._-]+$/;

export async function GET(req: NextRequest) {
  const denied = adminGate();
  if (denied) return denied;

  const q = req.nextUrl.searchParams;
  const challenge = q.get("challenge") ?? "";
  const dir = q.get("dir") ?? "";
  const file = q.get("file") ?? "";
  if (![challenge, dir, file].every((part) => NAME.test(part) && !part.startsWith("."))) {
    return badRequest("challenge, dir and file must be plain names");
  }
  if (!file.endsWith(".png")) return badRequest("only .png files are served");

  try {
    const bytes = await fs.readFile(path.join(GRADING_DIR, challenge, dir, file));
    return new NextResponse(new Uint8Array(bytes), {
      headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=300" },
    });
  } catch {
    return NextResponse.json({ error: "No such screenshot" }, { status: 404 });
  }
}
