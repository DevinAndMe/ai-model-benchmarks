import { NextResponse } from "next/server";
import { fetchAvailableModels } from "@/lib/openrouter";

// GET /api/models — proxy OpenRouter model list
export async function GET() {
  try {
    const models = await fetchAvailableModels();

    // Return a simplified list sorted by name
    const simplified = models.map((m) => ({
      id: m.id,
      name: m.name,
      contextLength: m.context_length,
      maxCompletionTokens: m.top_provider?.max_completion_tokens,
      pricing: {
        prompt: m.pricing?.prompt,
        completion: m.pricing?.completion,
      },
    }));

    return NextResponse.json(simplified);
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to fetch models", details: error instanceof Error ? error.message : "" },
      { status: 500 }
    );
  }
}
