"use client";

// Extract a short display name from model ID like "openai/gpt-4o" → "GPT-4o"
function shortName(modelId: string) {
  const name = modelId.split("/").pop() ?? modelId;
  return name;
}

// Simple hash-based color for consistent model coloring
function modelColor(modelId: string): string {
  const colors = [
    "bg-blue-500/20 text-blue-300 border-blue-500/30",
    "bg-purple-500/20 text-purple-300 border-purple-500/30",
    "bg-emerald-500/20 text-emerald-300 border-emerald-500/30",
    "bg-amber-500/20 text-amber-300 border-amber-500/30",
    "bg-rose-500/20 text-rose-300 border-rose-500/30",
    "bg-cyan-500/20 text-cyan-300 border-cyan-500/30",
    "bg-orange-500/20 text-orange-300 border-orange-500/30",
    "bg-pink-500/20 text-pink-300 border-pink-500/30",
  ];

  let hash = 0;
  for (let i = 0; i < modelId.length; i++) {
    hash = (hash << 5) - hash + modelId.charCodeAt(i);
    hash |= 0;
  }
  return colors[Math.abs(hash) % colors.length];
}

export function ModelBadge({
  model,
  /** Rings the badge — for a list where one model is the subject of the page. */
  highlighted = false,
}: {
  model: string;
  highlighted?: boolean;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${modelColor(model)}${
        highlighted ? " ring-1 ring-zinc-200/70" : ""
      }`}
      title={model}
    >
      {shortName(model)}
    </span>
  );
}
