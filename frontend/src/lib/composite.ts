// Composite challenges: one challenge holding several short questions, each sent
// to the model on its own with a fresh context.
//
// The opening prompt is the source of truth, so a question set is versioned by the
// same ChallengeVersion snapshot as every other prompt:
//
//   <instructions sent with every question>
//   ===PART===
//   <question 1>
//   ===PART===
//   <question 2>
//
// A Run holds parts × takes Turns. Turn numbers come from a formula so a question
// that failed at the provider leaves a gap instead of shifting every later answer
// onto the wrong question. `Challenge.maxTurns` is parts × takes.
//
// Every model goes through the same protocol. A score from one-at-a-time and a
// score from all-at-once are different measurements and do not belong in one table.

export const COMPOSITE_PART_DELIMITER = "===PART===";

export type CompositePrompt = {
  instructions: string;
  /** Each question with the shared instructions in front: exactly what is sent. */
  parts: string[];
};

export function parseCompositePrompt(openingPrompt: string): CompositePrompt {
  const [instructions, ...questions] = openingPrompt
    .replace(/\r\n/g, "\n")
    .split(new RegExp(`^${COMPOSITE_PART_DELIMITER}$`, "m"))
    .map((s) => s.trim());
  const parts = questions.filter(Boolean).map((q) => (instructions ? `${instructions}\n\n${q}` : q));
  return { instructions: instructions ?? "", parts };
}

export function compositeTakes(maxTurns: number, partCount: number): number {
  return partCount > 0 ? Math.max(1, Math.floor(maxTurns / partCount)) : 1;
}

/** 1-based turn number for a 0-based question and take. */
export function compositeTurnNumber(part: number, take: number, takes: number): number {
  return part * takes + take + 1;
}

/** The 0-based question and take a turn number belongs to. */
export function compositeSlot(turnNumber: number, takes: number): { part: number; take: number } {
  const n = turnNumber - 1;
  return { part: Math.floor(n / takes), take: n % takes };
}

/**
 * Leave room for the prompt inside a small context window. resolveMaxTokens only
 * knows the output limit, and these models are the ones whose window is small
 * enough for that to matter. Half a token per character over-reserves on purpose.
 */
export function fitToContext(
  maxTokens: number,
  contextLength: number | null | undefined,
  promptChars: number
): number {
  if (!contextLength) return maxTokens;
  return Math.max(256, Math.min(maxTokens, contextLength - Math.ceil(promptChars / 2)));
}
