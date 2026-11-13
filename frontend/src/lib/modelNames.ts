/**
 * Short display name for a model id: the vendor prefix dropped.
 *
 * Lives here rather than in the review deck (app/review/[id]/deckTheme.ts,
 * which re-exports it) because shipped code uses it too, and the deck is
 * stripped from the public deploy: a shipped file importing a stripped one
 * fails `next build` on Vercel.
 */
export function shortModel(id: string): string {
  const slash = id.indexOf("/");
  return slash === -1 ? id : id.slice(slash + 1);
}
