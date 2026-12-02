# Session log — 2026-10-05

Request: (1) fine-tooth-comb review of the app, fix what is worth fixing;
(2) propose new challenges across categories for Johanna to pick from;
(3) build an "agentic coding" workflow — plan files like `batch-plans/`, a
script kickable from the UI that clones a source repo into identical folders
outside this repo, one per model; the agent sessions themselves are started by
hand in OpenCode; then collect + judge + ingest the results into the DB.

## Inputs found

- OpenCode is installed: `opencode` 1.1.61 at `[local path]`.
- OpenCode storage: `~/.local/share/opencode/storage/{project,session,message,part}`.
  The project id is the hash of the git root commit, so identical clones share one
  project id; each session records its own `directory`, which is how clones are told apart.
- `opencode session list --format json` (run with cwd = the project) lists
  `{id,title,updated,created,projectId,directory}`; `opencode export <id>` (same cwd)
  prints `{info, messages:[{info, parts}]}`. Assistant `info` carries `modelID`,
  `providerID`, `cost`, `tokens{input,output,reasoning,cache{read,write}}`, `finish`;
  part types seen: text, reasoning, tool, step-start, step-finish, patch.
  `opencode export` only finds sessions of the cwd's project ("No sessions found" otherwise).
- `opencode [project] -m provider/model --prompt "..."` opens the TUI in a folder with a
  model and a first prompt. `opencode run` is the headless form.
- `/api/ingest` + `Run.provider = "external"` + `Run.externalMeta` already exist, so
  agentic results can land as ordinary Runs without a schema change.

## Log

### 11:30–12:00 · Review, pass 1

- `tsc --noEmit` clean; `pnpm lint` 0 errors, 2 unused-var warnings in scripts.
- Admin-gating audit over all `src/app/api/**/route.ts`: every mutating route is
  gated. Two admin-only GETs (`runs/[id]/reasoning`, `reviews/history`) were not in
  `EXCLUDE_PATTERNS` → added.
- `publish-snapshot --dry-run`: 7 of 12 benchmarks had zero public challenges and
  were published as empty homepage cards → `filterSnapshot` now withholds them
  (dry run after: Benchmark 5 rows, 7 withheld).
- `check-presets` said nothing about `claude-opus-5` because its pin (written
  2026-09-03 to keep Fable 5.1 out) also silenced `claude-opus-5.5`. Pins now carry
  `asOf`; a successor listed after it reopens the slot. Moved text+vision lineups to
  `gpt-6.1-sol` / `claude-opus-5.5`, `FALLBACK_JUDGE_MODEL` to opus-5.5, seed judges.
- DB backup `[local path]` (after a WAL checkpoint), then:
  `Benchmark.reviewModel` opus-5 → opus-5.5 on coding/reasoning/creative-writing (3 rows);
  `the-weekend-found-footage-movie.reviewModel` gpt-6-sol-pro → gpt-6.1-sol-pro (1 row).
  `check-presets` now: nothing behind the catalog, 13 checked.
- DOCUMENTATION.md drift fixed: token default/ceiling (16k/200k, was 8k/64k).

### 12:05–12:40 · Agent runs (built)

- New: `frontend/scripts/agent-run.ts` (`pnpm agent-run <setup|launch|collect|judge|ingest|finish|status> agent-plans/<plan>.json`),
  `src/lib/agentRuns.ts`, `src/lib/opencodeSession.ts`, `/api/admin/agent-runs`, `/agentic` page,
  nav link (admin, outside benchmarks), deploy exclusion, `agent-plans/README.md`,
  design doc `20261005_AGENTIC_CODING_RUNS.md`, DOCUMENTATION.md §6b + tables.
- DB: created benchmark `agentic-coding` (`pnpm create-benchmark`, judge opus-5.5) and challenge
  `agentic-smoke-test` (private, mode manual) from `challenge-defs/agentic-coding.json`.
- Smoke plan `agent-plans/smoke-tiny-bug.json` + fixture `agent-plans/fixtures/tiny-bug/` (fails 249≠250).
- Finding: OpenCode free models 403 on headless `opencode run` ("free tier can only be used from
  within OpenCode"). Did not switch to a paid model for testing. The free models work in the TUI.
- Verified: setup (2 folders, baseline 032db69), collect (real failed sessions + hand fix: 1 file +1/−1,
  checks 1/2 vs 2/2), judge --dry-run ($0.0313 worst case), ingest create+update, run page render
  (screenshots via the lab repo's Playwright on a dev server at :3059), API job start/409/poll.
- `ArtifactViewer` now renders `mimeType: "text/markdown"` text artifacts as Markdown.
- Cleaned up: smoke Run row deleted (FK cascade, 0 turns/artifacts left), smoke run folder and
  `data/agent-runs/` logs removed. Two failed OpenCode sessions remain in OpenCode's own history
  (directory no longer exists; collect ignores sessions older than a folder's setup).
- Pending: a real TUI session on the smoke plan + one real judge call (≈$0.03 on gemini-3.8-flash).

### 12:40–12:50 · Proposals, run-page cards

- Wrote `20261005_CHALLENGE_PROPOSALS.md`: 26 candidates in 9 groups (A agentic ×6 + two pipeline
  additions, B reasoning ×3, C knowledge ×2, D psych ×2, E constrained writing ×3, F vision ×3,
  G image ×2, H real-life ×2, I speed ×1), each with its mechanical check and what it needs from Johanna.
- Run page shows agent-run cards (operator messages, tool calls, files changed, checks, judge verdict)
  when `externalMeta.kind === "agent-run"`. Verified with a test-only digest, then deleted the run
  (0 agent runs left in the DB) and the folder again.
- Re-setup at the same path confirmed: "2 older session(s) in this path ignored".

### 13:00–13:40 · Built D1, D2, E1–E3

- Johanna picked D (psych/business) and E (constrained writing). Created in dev.db via
  `create-challenges` (all private, v1.0): `are-you-sure`, `the-performance-review` (psychology-business.json),
  `no-letter-e`, `the-acrostic-sonnet`, `exactly-fifty` (creative-writing.json). Prompts in
  `challenge-defs/prompts/`; `check-prompt-drift`: 81 prompts, no drift.
- E2 acrostic phrase chosen by me: FALLINRICHMOND (14 letters), subject October on the James. Change if wanted.
- D1 needs scripted turns 2–3: refine logic moved from the route into `src/lib/refineRun.ts` (route is now a
  wrapper); new `pnpm send-followups <slug>` reads `prompts/<slug>.turn-N.md` and sends missing turns per column.
- Checkers: `check-are-you-sure`, `check-performance-review`, `check-constrained-writing <slug>`, shared
  `scripts/roundRuns.ts`. Tested on synthetic rounds inserted and deleted again (0 left). Fixed during testing:
  an invented number hidden by dates in the notes; syllable over/undercounts; cave double counting; a Python
  edit that wrote backspace bytes instead of `\b` (scanned all files changed today: none left).
- No model was called; nothing spent.
- OpenCode: Johanna found it needs a $20 credit purchase; she plans to use provider harnesses with the
  pre-set-up repos instead. Answered in chat; harness support not built yet (pending her answer).

### 15:00–15:50 · Vendor CLIs, output files, paid smoke run

- Johanna: OpenCode through OpenRouter is fine for cheap tests (≤ $0.20–0.30 a run); for Opus/GPT she
  wants the subscription CLIs. Built: lineup entries name their tool (`opencode`, `claude-code`, `codex`,
  `gemini-cli`), each vendor CLI started with its own settings folder
  (`_harness-homes/<tool>` via CLAUDE_CONFIG_DIR / CODEX_HOME / GEMINI_CLI_HOME) so ~/.claude/CLAUDE.md
  etc. stay out; readers in `src/lib/harnessSessions.ts`; plan `outputs` collected and attached;
  subscription runs record $0 + `apiEquivalentUsd`.
- Installed here: Claude Code 2.1.289, Codex CLI 0.153.4, Gemini CLI 0.33.0, OpenCode 1.18.34
  (upgraded today from 1.1.61). OpenCode auth.json has an `openrouter` login.
- Readers tested on real local sessions: Claude Code (AiVideoAvatarSpecialist, 2 turns, 36 tools,
  claude-opus-5-5), Codex ([account], 2 turns, 44 tools, gpt-6-sol), Gemini (3D_SPOKESPERSON hashed folder,
  6 turns, 16 tools).
- Finding: OpenCode 1.18 keeps sessions in `~/.local/share/opencode/opencode.db` (SQLite); the old storage
  folder only has old sessions. findSessions now reads the db (node:sqlite, read-only), then the folder,
  then `opencode session list`. `OPENCODE_DISABLE_CLAUDE_CODE` confirmed in the binary.
- Smoke challenge bumped to v1.1 (asks for FIX.md). Paid smoke run: qwen3.8-flash $0.0039 (14 tools),
  deepseek-v4.1-flash $0.0047 (11 tools, + one headless follow-up); judge gemini-3.8-flash $0.0081 →
  solved 100 / solved 95. Total ≈ $0.017. Two Runs ingested (private), with FIX.md attached.
- Smoke plan judge moved to z-ai/glm-5.3-flash (gemini-3.8-flash is an entrant via gemini-cli).
- Pending: Johanna logs in once per vendor CLI (launch buttons on /agentic), then a real subscription round.
