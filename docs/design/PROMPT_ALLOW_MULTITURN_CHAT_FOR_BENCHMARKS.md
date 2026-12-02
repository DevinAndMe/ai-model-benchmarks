# Follow-up: Allow multi-turn chat for benchmarks

## Background

Some real-world benchmark sessions are not "one prompt → one response". They
are longer conversations: a multi-paragraph initial prompt, then several
follow-ups like *"generate four more items in the same style"*. This applies
both to runs executed through our automatic OpenRouter path and to manual
runs recorded from ChatGPT Plus / Claude.ai / etc.

Today the schema and both run code paths are weak here:

- `Challenge.promptTemplate` is a single string.
- `Run` has `attempts: Attempt[]`, but only as a *refinement* concept capped
  by `Challenge.maxAttempts`.
- `Attempt.promptSent` / `Attempt.response` are strings, and
  `/api/runs/[id]/refine/route.ts` **flattens history into one prompt**
  (`"Previous response:\n... Feedback/refinement request:\n..."`) instead of
  sending a real OpenAI-style `messages[]` array. The model therefore does
  not get proper chat context across attempts.
- Manual runs (`/api/runs/manual`) have no structured turn-by-turn log at
  all — just a single `manualNotes` free-text field plus media artifacts.

## Goal

Support true multi-turn conversations as first-class data, for both
automatic and manual runs, without breaking existing single-prompt
benchmarks.

## Proposed design (from the planning conversation)

1. **Schema — each attempt is one turn.**
   - Add a `messages` (JSON string) column on `Attempt` that stores the full
     `messages[]` array sent to the model at that turn. Shape:
     `[{role: "user" | "assistant" | "system", content: string}]`.
   - Keep `promptSent` / `response` for back-compat; they should equal the
     last user message and the last assistant message respectively.
   - No change to `Challenge.promptTemplate` — it remains the opening user
     prompt.
   - Consider removing or relaxing `Challenge.maxAttempts` for chat-mode
     challenges (or reinterpreting it as "max turns").

2. **Automatic runs — real conversation state.**
   - Rewrite `/api/runs/[id]/refine/route.ts` to **build a real `messages[]`
     array** from prior attempts' messages + the new user turn, and pass
     that to `runModel`. This means extending `RunModelParams` to accept
     `messages` instead of (or alongside) `prompt`.
   - `POST /api/runs` for the first attempt stays single-prompt (it seeds
     the conversation from `promptTemplate`), but its persisted `messages`
     on the Attempt should be the full `[{role:"user", content: prompt},
     {role:"assistant", content: response}]` so subsequent refines can pick
     up from it.
   - Images returned at any turn continue to go through
     `storeGeneratedImage` and get linked to the specific attempt.

3. **Manual runs — turn-by-turn UI.**
   - Allow `manualNotes` to be either a string (existing) or a structured
     `messages` JSON. Render a chat log when structured.
   - Extend `/benchmarks/.../add-result` with a dynamic
     list-of-turns editor: add-turn button, role toggle (user/assistant),
     content textarea, plus per-turn media attachment. Save to
     `POST /api/runs/manual` as `messages: [...]`.
   - On the run detail page, render the chat log with user/assistant
     bubbles and inline per-turn artifacts.

4. **Compare view.**
   - For text/chat runs, show last-assistant-message by default, with an
     option to expand the full transcript per run.

## Non-goals for this follow-up

- Streaming responses.
- Tool use / function calling.
- A chat-authoring UI on the admin "edit challenge" page (opening prompt
  stays `promptTemplate`).

## What to check before starting

- `frontend/src/lib/openrouter.ts` — `runModel` needs a `messages` code
  path in addition to the `prompt`/`systemPrompt` convenience path.
- `frontend/src/app/api/runs/[id]/refine/route.ts` — the flattening hack
  around the "Previous response" string is the thing to replace.
- `frontend/src/app/api/runs/manual/route.ts` — `manualNotes` handling.
- `frontend/src/app/benchmarks/[slug]/challenges/[cSlug]/add-result/page.tsx`
  — this is where the turn-by-turn UI plugs in.
- `frontend/prisma/schema.prisma` — add `messages String?` on `Attempt`,
  or bump manualNotes to allow JSON semantics.
- This file plus `docs/design/CHANGES_20260421.md` at the frontend root capture what
  just shipped. Read both before designing the follow-up so back-compat
  assumptions are grounded.

## Out-of-date memory warning

The project overview memory (`memory/project_johanna_benchmarks.md`) was
written before this work landed. Treat it as context, not ground truth —
re-read the current schema and run code before committing to a design.
