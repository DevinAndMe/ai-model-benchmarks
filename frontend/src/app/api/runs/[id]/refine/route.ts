import { NextRequest, NextResponse } from "next/server";
import { adminGate } from "@/lib/adminGuard";
import { readJson, badRequest } from "@/lib/apiErrors";
import { refineRun } from "@/lib/refineRun";

type Params = { params: Promise<{ id: string }> };

// POST /api/runs/:id/refine — submit a follow-up user message for the next turn.
// The work is in lib/refineRun.ts, shared with scripts/send-followups.ts.
export async function POST(req: NextRequest, { params }: Params) {
  const denied = adminGate();
  if (denied) return denied;

  const { id } = await params;
  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");
  const { refinementPrompt, temperature, maxTokens } = body;

  if (typeof refinementPrompt !== "string" || !refinementPrompt.trim()) {
    return NextResponse.json({ error: "refinementPrompt is required" }, { status: 400 });
  }

  const outcome = await refineRun({
    runId: id,
    prompt: refinementPrompt,
    temperature: typeof temperature === "number" ? temperature : null,
    maxTokens: typeof maxTokens === "number" ? maxTokens : null,
  });

  if (outcome.ok) return NextResponse.json(outcome.turn, { status: 201 });
  return NextResponse.json(
    outcome.details ? { error: outcome.error, details: outcome.details } : { error: outcome.error },
    { status: outcome.httpStatus }
  );
}
