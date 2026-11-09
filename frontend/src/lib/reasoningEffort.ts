// How hard a model is asked to think, and what we can honestly claim about it.
//
// Pure constants and helpers — no prisma, no OpenRouter client — so the Arena (a
// client component), the challenge forms and the API routes all share one
// vocabulary. The part that needs the model catalog (`resolveReasoningEffort`)
// lives in lib/openrouter.ts, next to the request it decides.
//
// ─── Background ────────────────────────────────────────────────────────────
//
// Until this existed, every run in this app went out with no `reasoning` field
// at all, which means every recorded result was produced at *the provider's
// default effort* — a different default per vendor, undeclared, and free to
// change under us when a provider retunes it. That is a defensible way to run a
// benchmark ("what you get when you just use the model") but it was never a
// decision, and nothing on screen said it. Null still means exactly that, and
// now it says so.
//
// ─── The honesty caveat, which the UI must keep repeating ──────────────────
//
// "high" is not a unit. OpenAI's high, Gemini's high and Grok's high differ in
// tokens spent, wall-clock time and dollars, and OpenRouter's own translation
// between the effort ladder and a raw token budget is a percentage rule, not a
// measurement. Pinning every model in a lineup to one rung does NOT make the
// comparison apples-to-apples; it makes it *declared*, which is a smaller but
// real improvement — the round can be described precisely afterwards instead of
// being "whatever nine vendors felt like that day".

/**
 * OpenRouter's unified effort ladder, weakest first.
 *
 * OpenRouter normalizes across the two provider dialects: models that only take
 * a reasoning token budget get one derived from the rung, and models that only
 * take a rung get one derived from a budget. `none` disables thinking where the
 * provider allows it.
 */
export const REASONING_EFFORTS = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;

export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

/**
 * What each rung is for, in the terms the operator picks it in. Shown next to
 * the control rather than in a doc nobody opens mid-stream.
 */
export const REASONING_EFFORT_HINTS: Record<ReasoningEffort, string> = {
  none: "Thinking off — but Gemini and Grok reject this outright, and those runs fail rather than fall back.",
  minimal: "Barely any thinking, and never rejected. The safe way to ask for a short answer.",
  low: "A little deliberation.",
  medium: "The usual middle rung, and most providers' own default.",
  high: "Noticeably more thinking, noticeably slower and dearer.",
  xhigh: "Near the top of the ladder. Not every model has this rung.",
  max: "Roughly 95% of the output budget spent thinking — raise the answer budget with it.",
};

/** True for the rungs that reliably cost real thinking tokens (and real money). */
export function isExpensiveEffort(effort: ReasoningEffort): boolean {
  return effort === "high" || effort === "xhigh" || effort === "max";
}

/**
 * "none" is the one rung that can fail the request outright.
 *
 * Measured against live endpoints on 2026-08-14, with the same one-line prompt:
 *
 *   openai/gpt-5.6-luna        none → ok (0 reasoning tokens)
 *   qwen/qwen3.7-flash         none → ok (0)
 *   anthropic/claude-sonnet-5  none → ok (0)
 *   google/gemini-3.6-flash    none → HTTP 400 "Reasoning is mandatory for this
 *                                     endpoint and cannot be disabled."
 *   x-ai/grok-4.6              none → HTTP 400, same message
 *
 * Both rejecting models advertise `reasoning` AND `reasoning_effort` in their
 * supported_parameters, so the catalog cannot predict this and the call is the
 * only way to find out. `minimal` was accepted by all five (though it is not the
 * same thing: it still spent 50 tokens thinking on Grok and 118 on Qwen).
 *
 * The app deliberately does not retry such a failure without the field: a run
 * recorded as "none" that actually ran at the provider's default would be the
 * exact silent mislabelling this whole feature exists to prevent. It fails, and
 * friendlyError() in arenaShared.ts says what to use instead.
 */
export const NONE_IS_NOT_UNIVERSAL = true;

/** Warning text for the one rung that can turn a whole lineup into failures. */
export const NONE_WARNING =
  'Some models reject "none" outright (Gemini and Grok both answer "reasoning is mandatory for this endpoint") and those columns will fail rather than fall back. "minimal" is never rejected.';

export function isReasoningEffort(v: unknown): v is ReasoningEffort {
  return typeof v === "string" && (REASONING_EFFORTS as readonly string[]).includes(v);
}

/** Any Claude Fable model, any version, sync or `:batch`. */
export function isFableModel(model: string): boolean {
  return /(^|\/)claude-fable-/i.test(model);
}

/**
 * Fable models run at effort `medium`, set explicitly. On 2026-11-09 Fable 5.2
 * with no effort set (the model's own default) spent all 128,000 output tokens
 * thinking and returned an empty answer for $5.12. The token cap can't go
 * higher and Fable rejects a separate thinking budget, so effort is the only
 * thing that leaves room for the answer.
 *
 * Any other effort, including none ("default"), is allowed only when one of
 * `names` (the plan name, the item label) says so in the form `effort: high` /
 * `effort: default`, so that choice is visible wherever the plan is read.
 *
 * Returns null when the effort is acceptable, or the phrase the name is missing.
 */
export function fableEffortMissingPhrase(
  effort: ReasoningEffort | null,
  names: (string | null | undefined)[]
): string | null {
  if (effort === "medium") return null;
  const word = effort ?? "default";
  const pattern = new RegExp(`effort:\\s*${word}\\b`, "i");
  return names.some((n) => n && pattern.test(n)) ? null : `effort: ${word}`;
}

/**
 * Coerce an effort out of a request body / form field.
 *
 * Returns `{ value: null }` for "don't send one, take the provider's default"
 * (undefined, null, empty string, and the explicit sentinel "default") and
 * `{ error }` for anything off the ladder, so a typo is a clean 400 rather than
 * a silently ignored field that leaves the operator believing a round ran at an
 * effort it never used.
 */
export function parseReasoningEffort(
  raw: unknown
): { value: ReasoningEffort | null } | { error: string } {
  if (raw === undefined || raw === null || raw === "" || raw === "default") {
    return { value: null };
  }
  if (!isReasoningEffort(raw)) {
    return {
      error: `must be one of ${REASONING_EFFORTS.join(", ")}, or empty for the provider default`,
    };
  }
  return { value: raw };
}

/**
 * Does this model take a reasoning parameter at all?
 *
 * Reads OpenRouter's `supported_parameters` as our catalog stores it
 * (OpenRouterModel.supportedParameters). `reasoning` is the unified field;
 * `reasoning_effort` is the OpenAI-style rung and appears on a subset. Either
 * one means the model has something to say about how hard it thinks.
 *
 * Used to keep an effort off requests that can't use it — a lineup is one
 * setting across many models, and an image generator has no opinion about
 * thinking.
 */
export function supportsReasoning(supportedParameters: readonly string[]): boolean {
  return (
    supportedParameters.includes("reasoning") ||
    supportedParameters.includes("reasoning_effort")
  );
}

/**
 * How a run's recorded effort reads on screen.
 *
 * Null is the overwhelmingly common case — every run made before this field
 * existed, plus every run of a model that doesn't take the parameter — and it
 * must never render as blank or as a guess. It has a specific meaning and this
 * is the one place that phrases it.
 *
 * The word is "default" and not "provider default" because every use site
 * prefixes it with the field name: "effort provider default" and "Reasoning
 * Effort: provider default" both read as two nouns colliding, and the operator
 * has to parse the phrase before they can read the value. Whose default it is
 * belongs in the hover text next to it (see REASONING_EFFORT_DEFAULT_HINT),
 * which is where the rest of the caveat already lives.
 */
export function formatReasoningEffort(effort: string | null | undefined): string {
  return isReasoningEffort(effort) ? effort : "default";
}

/** The full claim behind that one word, for the tooltip that carries it. */
export const REASONING_EFFORT_DEFAULT_HINT =
  "No reasoning field was sent — this model thought as hard as its own provider defaults to.";
