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
