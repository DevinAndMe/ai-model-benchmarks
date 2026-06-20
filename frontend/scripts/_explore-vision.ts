// TEMP exploration script — fetches OpenRouter catalog, filters to vision
// (image input + text output) models, writes a JSON dump for analysis.
import "dotenv/config";
import { writeFileSync } from "node:fs";

type ORModel = {
  id: string;
  canonical_slug?: string | null;
  name: string;
  description?: string;
  context_length: number | null;
  created: number;
  architecture: {
    input_modalities: string[];
    output_modalities: string[];
    modality: string | null;
  };
  pricing: Record<string, string>;
  supported_parameters?: string[];
  top_provider?: { context_length?: number | null; is_moderated?: boolean } | null;
};

async function main() {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    console.error("OPENROUTER_API_KEY missing");
    process.exit(1);
  }

  const res = await fetch("https://openrouter.ai/api/v1/models?output_modalities=all", {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!res.ok) {
    console.error(`OpenRouter ${res.status}: ${await res.text()}`);
    process.exit(1);
  }
  const { data } = (await res.json()) as { data: ORModel[] };
  console.log(`total models: ${data.length}`);

  const vision = data.filter(
    (m) =>
      m.architecture?.input_modalities?.includes("image") &&
      m.architecture?.output_modalities?.includes("text")
  );
  console.log(`vision (image-in, text-out) models: ${vision.length}`);

  const slim = vision
    .map((m) => ({
      id: m.id,
      name: m.name,
      created: new Date(m.created * 1000).toISOString().slice(0, 10),
      ctx: m.context_length,
      prompt: m.pricing?.prompt,
      completion: m.pricing?.completion,
      image: m.pricing?.image,
      params: m.supported_parameters ?? [],
      desc: (m.description ?? "").slice(0, 160),
    }))
    .sort((a, b) => (a.created < b.created ? 1 : -1));

  writeFileSync(
    "[local path]",
    JSON.stringify(slim, null, 2)
  );
  console.log("wrote _vision-models.json");

  // Quick console peek: newest 40
  for (const m of slim.slice(0, 40)) {
    console.log(`${m.created}  ${m.id}  in:$${m.prompt} out:$${m.completion} img:$${m.image ?? "-"}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
