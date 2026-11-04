type ChainMode = "single" | "chat" | "sampler";

// Renders a small badge describing how many submissions a run made. Hides itself
// for single-shot challenges (and single-turn chats — there's nothing to show).
export function ChainBadge({
  chainMode,
  count,
}: {
  chainMode: string;
  count: number;
}) {
  const mode = (chainMode as ChainMode) ?? "single";

  if (mode === "single") return null;
  if (count <= 1) return null;

  if ((chainMode as string) === "composite") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 px-1.5 py-0.5 text-[10px] font-medium">
        {count} answers
      </span>
    );
  }

  if (mode === "sampler") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-purple-500/10 border border-purple-500/30 px-1.5 py-0.5 text-xs text-purple-300">
        <span aria-hidden>🎲</span>
        {count} samples
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-blue-500/10 border border-blue-500/30 px-1.5 py-0.5 text-xs text-blue-300">
      <span aria-hidden>💬</span>
      {count} turns
    </span>
  );
}
