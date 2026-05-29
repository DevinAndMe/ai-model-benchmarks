import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { adminGate } from "@/lib/adminGuard";
import { isRecordNotFound } from "@/lib/apiErrors";

// DELETE /api/artifacts/:id
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = adminGate();
  if (denied) return denied;

  const { id } = await params;
  try {
    await prisma.artifact.delete({ where: { id } });
  } catch (err) {
    if (isRecordNotFound(err)) {
      return NextResponse.json({ error: "Artifact not found" }, { status: 404 });
    }
    throw err;
  }
  return NextResponse.json({ ok: true });
}
