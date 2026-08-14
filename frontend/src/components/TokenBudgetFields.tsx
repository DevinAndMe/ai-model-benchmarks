"use client";

import { BUDGET_GUIDE, DEFAULT_MAX_TOKENS, MAX_TOKENS_CEILING, MIN_MAX_TOKENS } from "@/lib/tokenBudget";
import { REASONING_EFFORTS, REASONING_EFFORT_HINTS } from "@/lib/reasoningEffort";

/**
 * The per-challenge answer budgets and the reasoning effort that spends them,
 * with the guidance that stops them being set wrong.
 *
 * Shared by the new-challenge and edit-challenge forms because the *explanation*
 * is the valuable part and a copy of it would drift. What it has to get across,
 * in the order that matters:
 *
 *   1. Reasoning tokens come out of this same allowance, and they are spent
 *      first. This is the fact that makes an apparently generous budget fatal.
 *   2. An unused ceiling is free. Billing is per token produced, so the only cost
 *      of setting this high is a worst-case cost estimate in the arena.
 *   3. A ceiling reached too early does not look like a harness limit on screen.
 *      It looks like a model failing at the task, which is the wrong finding
 *      recorded against the wrong party.
 *
 * All three come from a real round: `translate-video-titles` v1.0 asked nine
 * models for fifty rows of JSON at the 8,000-token default, and two of them
 * spent the whole allowance thinking and returned nothing at all.
 *
 * The effort selector lives here rather than in a panel of its own for the same
 * reason: it is the dial that decides how much of the budget above gets spent
 * before the answer starts. Setting one without looking at the other is exactly
 * how that round went wrong.
 */
export function TokenBudgetFields({
  defaultMaxTokens,
  reviewMaxTokens,
  defaultReasoningEffort,
  reviewReasoningEffort,
}: {
  defaultMaxTokens?: number | null;
  reviewMaxTokens?: number | null;
  defaultReasoningEffort?: string | null;
  reviewReasoningEffort?: string | null;
}) {
  const inputCls =
    "w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500";

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-4 space-y-4">
      <div>
        <div className="text-sm font-medium text-zinc-200">Token budget</div>
        <p className="mt-1 text-xs leading-relaxed text-zinc-500">
          How much room an answer to <em>this</em> challenge needs. Leave blank for the{" "}
          {DEFAULT_MAX_TOKENS.toLocaleString()} default.{" "}
          <span className="text-amber-400/90">
            A reasoning model&apos;s thinking is billed against this same ceiling and spent
            first
          </span>{" "}
          — so a batch job set to 8,000 can burn the lot thinking and return an empty answer,
          which on screen looks like the model failing rather than the number being wrong. An
          unused ceiling costs nothing; a ceiling hit too early costs the round.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label
            htmlFor="defaultMaxTokens"
            className="block text-sm font-medium text-zinc-300 mb-1"
          >
            Answer budget
          </label>
          <input
            id="defaultMaxTokens"
            name="defaultMaxTokens"
            type="number"
            min={MIN_MAX_TOKENS}
            max={MAX_TOKENS_CEILING}
            step={1000}
            placeholder={`${DEFAULT_MAX_TOKENS} (default)`}
            defaultValue={defaultMaxTokens ?? ""}
            className={inputCls}
          />
          <p className="mt-1 text-xs text-zinc-600">
            Per model, per run. Seeds the arena&apos;s Max tokens field.
          </p>
        </div>

        <div>
          <label
            htmlFor="reviewMaxTokens"
            className="block text-sm font-medium text-zinc-300 mb-1"
          >
            Round Review budget
          </label>
          <input
            id="reviewMaxTokens"
            name="reviewMaxTokens"
            type="number"
            min={MIN_MAX_TOKENS}
            max={MAX_TOKENS_CEILING}
            step={1000}
            placeholder="16000 (default)"
            defaultValue={reviewMaxTokens ?? ""}
            className={inputCls}
          />
          <p className="mt-1 text-xs text-zinc-600">
            For the judge&apos;s whole reply. Nine long answers need a bigger deck.
          </p>
        </div>
      </div>

      <ul className="space-y-1 text-xs text-zinc-500">
        {BUDGET_GUIDE.map((g) => (
          <li key={g.tokens} className="flex gap-2">
            <span className="w-16 shrink-0 text-right font-mono text-zinc-400">
              {g.tokens.toLocaleString()}
            </span>
            <span>{g.label}</span>
          </li>
        ))}
      </ul>

      <div className="border-t border-zinc-800 pt-4">
        <div className="text-sm font-medium text-zinc-200">Reasoning effort</div>
        {/* The caveat has to travel with the control. Pinning a rung makes a
            round *declarable*, not fair: the rungs are not a shared unit across
            vendors, and OpenRouter's own translation between a rung and a token
            budget is a percentage rule rather than a measurement. */}
        <p className="mt-1 text-xs leading-relaxed text-zinc-500">
          Leaving these on the default is the honest baseline — it&apos;s what anyone
          gets who just uses the model — while pinning a rung lets a round be described
          exactly afterwards.{" "}
          <span className="text-amber-400/90">It does not make models comparable</span>:
          one vendor&apos;s &ldquo;high&rdquo; is not another&apos;s in tokens, time or
          money. Raise the budgets above when you raise these.
        </p>

        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="defaultReasoningEffort"
              className="block text-sm font-medium text-zinc-300 mb-1"
            >
              Entrants
            </label>
            <select
              id="defaultReasoningEffort"
              name="defaultReasoningEffort"
              defaultValue={defaultReasoningEffort ?? ""}
              className={inputCls}
            >
              <option value="">Provider default (send nothing)</option>
              {REASONING_EFFORTS.map((e) => (
                <option key={e} value={e}>
                  {e}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-zinc-600">
              Every model in the lineup that accepts one. Seeds the arena&apos;s Effort
              field.
            </p>
          </div>

          {/* Separate from the entrants' rung on purpose: the entrants' effort is
              part of what is being measured, the judge's is a property of the
              instrument doing the measuring. A round can perfectly well ask nine
              models to answer at their own defaults and have one judge read all
              nine at "high". */}
          <div>
            <label
              htmlFor="reviewReasoningEffort"
              className="block text-sm font-medium text-zinc-300 mb-1"
            >
              Round Review judge
            </label>
            <select
              id="reviewReasoningEffort"
              name="reviewReasoningEffort"
              defaultValue={reviewReasoningEffort ?? ""}
              className={inputCls}
            >
              <option value="">Provider default (send nothing)</option>
              {REASONING_EFFORTS.map((e) => (
                <option key={e} value={e}>
                  {e}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-zinc-600">
              The judge is an instrument, not an entrant — it can think harder than the
              models it reads.
            </p>
          </div>
        </div>
        <ul className="mt-2 space-y-1 text-xs text-zinc-500">
          {REASONING_EFFORTS.map((e) => (
            <li key={e} className="flex gap-2">
              <span className="w-16 shrink-0 text-right font-mono text-zinc-400">{e}</span>
              <span className={e === "none" ? "text-amber-400/80" : undefined}>
                {REASONING_EFFORT_HINTS[e]}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
