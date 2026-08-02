// Slug helpers. Challenge.slug and Benchmark.slug are globally unique, so a
// slug derived straight from a title collides whenever two rows share a title
// — including across benchmarks — and Prisma raises P2002 (an unhandled 500).

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

// Returns `base`, or the first free "base-2", "base-3", … variant. `isTaken`
// does the lookup against whichever table owns the slug. A title made entirely
// of punctuation slugifies to "", so fall back to "untitled".
export async function uniqueSlug(
  base: string,
  isTaken: (candidate: string) => Promise<boolean>
): Promise<string> {
  const root = base || "untitled";
  let candidate = root;
  for (let n = 2; await isTaken(candidate); n++) {
    candidate = `${root}-${n}`;
  }
  return candidate;
}
