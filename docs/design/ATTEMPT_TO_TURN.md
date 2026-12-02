

● Typecheck clean. Two ESLint errors that remain are in ModelPickerModal.tsx and Nav.tsx — both
  pre-existing, not touched by this work.

  Summary of changes

  Schema (prisma/schema.prisma + new migration):
  - Attempt → Turn, attemptNumber → turnNumber, promptSent → userMessage
  - Added Turn.messages (nullable JSON string: full chat state after the turn — prior turns + this
  turn's user + assistant)
  - Dropped refinementPrompt (turn-2+ data is preserved by the migration copying it into userMessage
  first)
  - Challenge.promptTemplate → openingPrompt, maxAttempts → maxTurns
  - Artifact.attemptId → turnId

  The migration at prisma/migrations/20260422030000_rename_attempt_to_turn_add_messages/migration.sql
  is hand-written SQL using ALTER TABLE … RENAME, so existing data is preserved (no drop/recreate).

  Automatic runs:
  - runModel now accepts either { prompt, systemPrompt } (unchanged) or { messages: ChatMessage[] }.
  - /api/runs persists Turn.messages = [user, assistant] on the first turn.
  - /api/runs/[id]/refine — the "Previous response:\n…" flattening is gone. It loads the last turn's
  messages, appends the new user message, sends a real messages[] to the model, and stores the updated
  accumulated array on the new Turn. Max turns check uses challenge.maxTurns.

  Manual runs:
  - /api/runs/manual accepts a turns: [{userMessage, response, artifacts?}] array plus optional
  systemPrompt. Server creates per-turn Turn rows with properly accumulated messages JSON — so manual
  and automatic runs share one rendering path.
  - manualNotes stays as a free-text higher-level summary.

  UI:
  - New TurnEditor component (user/assistant textarea pairs, per-turn MediaPicker, add/remove turns)
  wired into the add-result page, with an expandable system-prompt and "prefill turn 1 from opening
  prompt" shortcut.
  - New TurnsSection on the run detail page renders each turn as user/assistant chat bubbles with
  per-turn attachments.
  - Compare view now shows the last-assistant response by default for each run, with a "Show full
  transcript (N turns)" toggle.

  To apply

  cd frontend
  pnpm db:migrate   # applies the new migration and regenerates the client

  Prisma client is already regenerated against the new schema, so tsc --noEmit passes as-is. The
  db:migrate step is only needed to update your dev.db. If anything in the DB trips up on the ALTER
  TABLE … DROP COLUMN "refinementPrompt" step, it's because libsql's SQLite is <3.35 — unlikely given
  @libsql/client: ^0.17.2, but shout if it does.

  Loose ends worth knowing

  - No UI yet triggers /api/runs/[id]/refine — the server path is fixed, but a "send follow-up" button
  on the run detail page is still needed to actually use multi-turn for automatic runs. Wasn't in the
  spec's scope; easy follow-up.
  - Legacy rows (pre-migration runs) have Turn.messages = null; the UI falls back to
  userMessage/response per turn and renders fine.