// How much room an answer gets, and who decides it.
//
// Pure constants and helpers, no prisma and no OpenRouter client, so the Arena
// (a client component) and the API routes can share one set of numbers. The
// clamp that actually applies to a request lives in lib/openrouter.ts; these
// bounds are the same ones, restated where the browser can see them.
//
// Background — why a per-challenge budget exists at all: reasoning tokens come
// out of the same `max_tokens` allowance as the answer, and they are spent first.
// The app default was 8,000 for every challenge, which is fine for a page of
// prose and quietly fatal for a batch job: on `translate-video-titles`' first
// live round two reasoning models used the whole ceiling thinking and returned
// an empty answer, and a third stopped mid-JSON. Set the number from the task.

/** Hard ceiling, mirroring MAX_OUTPUT_TOKENS_CEILING in lib/openrouter.ts. */
export const MAX_TOKENS_CEILING = 200_000;

/** The app-wide default, mirroring DEFAULT_MAX_OUTPUT_TOKENS in lib/openrouter.ts. */
export const DEFAULT_MAX_TOKENS = 16_000;

/** Below this a budget is a typo, not a setting. */
export const MIN_MAX_TOKENS = 256;

/**
 * Rough guidance for authoring, in the units the operator thinks in. Deliberately
 * generous: a ceiling that is never reached costs nothing (billing is per token
 * produced, not per token allowed), while one reached too early costs a re-run and
 * looks like a model failing on camera.
 */
export const BUDGET_GUIDE = [
  { label: "A verdict, a paragraph, a short answer", tokens: 8_000 },
  { label: "A long essay, a code file, a page of HTML", tokens: 16_000 },
  { label: "A structured batch — tens of rows of JSON", tokens: 32_000 },
  { label: "A big batch plus a reasoning model's thinking", tokens: 48_000 },
  { label: "A whole page of HTML plus a heavy reasoner running to the wall", tokens: 96_000 },
  { label: "A page of HTML with animation and audio, for a reasoner that states >128k", tokens: 200_000 },
] as const;

/**
 * Coerce a per-challenge budget out of a request body / form field.
 *
 * Returns `{ value: null }` for "clear it, use the app default" (undefined, null,
 * empty string) and `{ error }` for anything out of bounds, so a bad number is a
 * clean 400 rather than a row that promises room the model call would clamp away.
 */
export function parseTokenBudget(
  raw: unknown
): { value: number | null } | { error: string } {
  if (raw === undefined || raw === null || raw === "") return { value: null };
  const n = Number(raw);
  if (!Number.isFinite(n)) return { error: "must be a number" };
  const floored = Math.floor(n);
  if (floored < MIN_MAX_TOKENS || floored > MAX_TOKENS_CEILING) {
    return {
      error: `must be between ${MIN_MAX_TOKENS} and ${MAX_TOKENS_CEILING}, or empty for the default`,
    };
  }
  return { value: floored };
}
