# Agent runs — multi-turn coding sessions, set up and judged from the app

Built 2026-10-05. Code: `frontend/scripts/agent-run.ts` (the CLI that does the
work), `frontend/src/lib/agentRuns.ts` (plan shape, paths, manifest),
`frontend/src/lib/opencodeSession.ts` (reading OpenCode sessions),
`frontend/src/app/api/admin/agent-runs/route.ts` and `frontend/src/app/agentic/`
(the admin page). Plans: `frontend/agent-plans/` (its README has the full
shape). Challenges: `frontend/challenge-defs/agentic-coding.json`.

## Why

The one-shot code challenges send one prompt and get one page back. Frontier
models mostly stopped failing those. Real coding work looks different: an
existing codebase, an agent harness with file and shell tools, a long thread
with a person who answers questions and pushes back. That cannot be one API
call from this app, so the app does everything around the session and leaves the
session itself to the operator.

## The flow

```
plan file ──setup──▶ run folder (outside this repo)
                      ├─ _pristine/        the source, copied once, baseline recorded
                      ├─ <model-a>/        identical copy per model
                      ├─ <model-b>/
                      ├─ _harness/         TASK.md, opencode.<model>.json, launch.<model>.ps1
                      ├─ _results/<model>/ sessions/, transcript.md, diff.patch, checks, judge
                      ├─ manifest.json     state of every folder
                      └─ README.md         task, folders, allowed follow-ups
operator ─launch─▶ one OpenCode TUI per folder, task sent as the first message
          (work with each agent by hand)
collect ─▶ sessions + diff vs baseline + checks
judge   ─▶ one judge call per folder → judge.json / judge.md
ingest  ─▶ one Run per folder, all under one arenaSessionId
```

Each phase is a subcommand (`pnpm agent-run <phase> agent-plans/<plan>.json`)
and a button on `/agentic`, which starts the same command as a child process
and shows its log. Every phase takes `--model <id>` and every phase is safe to
re-run.

## Decisions

**The task is the challenge's opening prompt, pinned at setup.** Same rule as
every other run in the app: the prompt is the experiment and lives versioned in
the database (`challenge-defs/agentic-coding.json` → `create-challenges`).
Setup records the version id in the manifest; a model added to the plan later
gets the same version as the ones already working. Agent challenges are
`mode: "manual"`, which keeps the Arena and `batch-run` from sending them as a
one-shot API call.

**Clones are copies, not `git clone`s.** "Identical" includes uncommitted work
and untracked files in the source. `_pristine` is copied once (with the plan's
`exclude` list) and every model folder is a copy of `_pristine`, `.git`
included, so all folders share commit hashes.

**The baseline is a ref, not a commit on a branch.** `refs/agent-run/baseline`
is made with `write-tree` + `commit-tree`, which run no hooks and move nothing:
HEAD, the branch, the index and the working tree are what the source had. A
source without git gets `git init` and the baseline as its first commit on
`main`. The diff at collect time uses a throwaway index (`GIT_INDEX_FILE`) so the
agent's own staging area is left alone, and it includes committed, uncommitted
and new files. A source whose `.git` is a file (worktree, submodule) is refused:
copying it would point every folder at the source's real repository.

**The run folder must be outside this repo and outside the source.** Default is
a sibling, `[local path]`. Inside the repo,
`next dev` would watch it and git would see it.

**Setup never overwrites a folder.** An agent's work exists in exactly one place.
Setup on an existing run only adds the folders that are missing and rewrites the
launch scripts and configs.

**OpenCode config goes through `OPENCODE_CONFIG`, not a file in the folder.**
`_harness/opencode.<model>.json` sets `model` and `small_model` to the entrant
(so title generation is billed to the same model and needs no second provider),
turns off autoupdate and sharing, and declares the model id under the provider so
a model released after OpenCode's own list still works. Nothing is added to the
folder the agent works in. OpenRouter credentials come from OpenCode's own
`auth.json` (`opencode auth login`).

**Sessions are found by directory.** OpenCode files sessions under a project id
derived from the git root commit, so all folders of one run share a project; the
session's `directory` tells them apart. `collect` reads OpenCode's storage folder
(`~/.local/share/opencode/storage`), which also lists subagent sessions, and
falls back to `opencode session list` if that folder is gone. Exports come from
`opencode export <id>` (run with the folder as cwd — it only finds sessions of
the cwd's project), falling back to assembling the same shape from storage. Only
sessions created after the folder was set up count, so a reused path does not
pick up an old run's sessions. Several root sessions (the operator restarted)
are read as one piece of work, in order. Subagent sessions count toward cost,
tokens and tool calls, not toward operator turns.

**The model is checked.** The session records which provider/model answered
each message. Anything other than the plan's model is a warning on the page, in
the judge's input and in the Run's notes — switching models mid-session in the
TUI is one keystroke.

**Steering is part of the result.** The plan lists `followUps`, the only messages
every model may be given, word for word, with copy buttons on the page. The judge
gets the list and is told that any other operator message is bespoke help, and
reports how much of it each agent needed. Operator turns are a number on every
row.

**Checks run with credentials stripped.** They execute code the agent just
wrote. Environment variables matching KEY / TOKEN / SECRET / PASSWORD /
CREDENTIAL / DATABASE_URL / AWS_ / TURSO_ are removed first.

**The judge sees evidence, not claims.** Its input: the task, `Challenge.details`
(marking scheme), `Challenge.judgeNotes` (ground truth, never published), the
allowed follow-ups, the numbers, the check results, the conversation (every
message in full, every tool call as one line, failed tool output inline), the
file list and the diff. Over budget, the transcript and diff are cut in the
middle and the cut is labeled; the judge is told to say what it could not see.
Quotes are checked against the conversation and dropped if not found, as in the
Round Review. The verdict never writes `Run.finalScore` — scoring stays human.
Worst-case cost is computed before any call; `maxJudgeSpendUsd` (default $3)
blocks the run, `--force` overrides, an unpriced judge needs `--force`.

**Ingest makes ordinary Runs.** `provider: "external"`, model = the OpenRouter id
(other providers are prefixed, e.g. `opencode/big-pickle`), one Turn per operator
message (user text → the agent's text replies in that exchange), the agent's
cost and tokens, `durationMs` from first to last message. Artifacts: judge report,
diff, checks, full transcript with tool calls (Markdown — `ArtifactViewer`
renders `text/markdown` text artifacts as Markdown since this change). Everything
else goes in `externalMeta` (`kind: "agent-run"`), which holds no local paths
because a public run's `externalMeta` ships in the snapshot; transcripts write
paths inside the folder as `./…` for the same reason. All runs of a plan share
the manifest's `arenaSessionId`. Re-ingest updates the same Run (found by the id
in the manifest) and keeps the human's score, notes and visibility.

**The UI starts processes, it doesn't do the work.** `POST /api/admin/agent-runs`
spawns `node tsx scripts/agent-run.ts …` with output to
`frontend/data/agent-runs/<plan>.<action>.<time>.log` and a job file next to it;
one job per plan at a time (409 otherwise). "Open terminal" runs the `launch`
phase, which starts `pwsh -NoExit -File _harness/launch.<model>.ps1` detached —
on Windows that is a new console window. The launch script sets
`OPENCODE_CONFIG`, puts the task on the clipboard and starts
`opencode <folder> --model <provider/model> --prompt <task>`.

## Known limits

- **OpenCode's free tier works only in the TUI.** Headless `opencode run` with an
  `opencode/*` free model returns 403 "OpenCode's free tier can only be used from
  within OpenCode" (measured 2026-10-05). The smoke plan uses free models, so it
  has to be run with the launch buttons.
- The Round Review can be pointed at an agent round (the runs share an
  `arenaSessionId`), but it reads each run's Turn 1 only — the first exchange —
  so the per-folder judge report is the review that covers the whole session.
- One harness so far. `harness` is a plan key so Claude Code / Codex can be added
  as further readers; collect is the only phase that would change.
- Nothing stops the operator from typing in the wrong window. The model check
  catches a switched model; it cannot catch a message meant for another folder.

## Verified 2026-10-05

Setup on the fixture (non-git source → initialized, baseline `032db69…`), two
folders, clean `git status` in each. Two real OpenCode sessions (failed with the
403 above) collected from one folder with the provider error shown in the
transcript; a hand-applied fix in the other folder collected as `1 file +1 −1`,
checks 2/2 vs 1/2 in the unfixed folder. Judge dry run wrote the request
(worst case $0.0313 on gemini-3.8-flash). Ingest created and then updated one
Run; the run page rendered turns, diff, checks and transcript. API job start,
409 on a second start, polling, and validation of plan id and action. Parser run
on a real 44-message OpenCode export (40 tool calls, 4 exchanges). Test rows and
folders deleted afterwards. **Not yet verified:** a full session in the TUI and a
real judge call — both are the first thing to do with the smoke plan.
