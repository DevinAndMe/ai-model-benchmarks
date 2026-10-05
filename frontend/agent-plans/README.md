# Agent plans

One JSON file per agent run. The file name (without `.json`) is the plan's id and
the name of its run folder. Design and workflow: `20261005_AGENTIC_CODING_RUNS.md`
at the repo root. Run them from `/agentic` in the app, or from `frontend/`:

```sh
pnpm agent-run setup   agent-plans/<plan>.json      # identical folder per model
pnpm agent-run launch  agent-plans/<plan>.json --model <id>
pnpm agent-run finish  agent-plans/<plan>.json      # collect + judge + ingest
pnpm agent-run status  agent-plans/<plan>.json
```

## Shape

```jsonc
{
  "name": "Untangle the checkout totals (2026-10-12)",
  // Challenge slug. Its opening prompt is the task every agent gets, pinned at
  // setup time. Create it in challenge-defs/agentic-coding.json (mode "manual").
  "challenge": "agentic-checkout-totals",
  // The repository every model starts from. Absolute, or relative to frontend/.
  // Never written to. A git worktree or submodule is refused: clone it first.
  "source": "[local path]",
  // Optional. Parent of the run folder. Default: AGENT_WORK_ROOT, else
  // [local path]. Must be outside this repo.
  "workRoot": "S:\\AgentRuns",
  // Optional. Names skipped at any depth when copying. Default:
  // node_modules, .next, .turbo, .vercel, .cache
  "exclude": ["node_modules", ".next", "dist"],
  // Optional. Run in each folder after the copy.
  "setupCommands": ["pnpm install --frozen-lockfile"],
  // Optional. OpenCode provider for the lineup ids. Default "openrouter".
  "provider": "openrouter",
  "lineup": ["openai/gpt-6.1-sol", "anthropic/claude-opus-5.5", "z-ai/glm-5.3"],
  // Optional. Passed to OpenCode as --variant (provider-specific effort).
  "variant": "high",
  // Optional. The only operator messages every model may get, word for word.
  // Anything else typed in a session is reported to the judge as bespoke help.
  "followUps": [
    "Run the full test suite and show me the output.",
    "Something is still broken. Find it and fix it."
  ],
  // Optional. Run in each folder by collect, after the session. Exit 0 = pass.
  // These run code the agent wrote, with credentials stripped from the env.
  "checks": [
    { "name": "build", "command": "pnpm build", "timeoutSec": 900 },
    { "name": "tests", "command": "pnpm test" },
    { "name": "tests untouched", "command": "git diff --exit-code refs/agent-run/baseline -- test" }
  ],
  // Optional. Default: Challenge.reviewModel → Benchmark.reviewModel → fallback.
  // Never an entrant (20260816_THE_JUDGE_THAT_RANKED_ITSELF.md).
  "judge": "anthropic/claude-opus-5.5",
  "judgeMaxTokens": 32000,
  "judgeEffort": "medium",
  // Optional, default 3. judge refuses when the worst case for the whole plan is
  // above this; --force overrides.
  "maxJudgeSpendUsd": 3
}
```

Keys starting with `_` or ending in `__comment` are comments. Any other unknown
key is an error, with a suggestion when it looks like a typo.

`refs/agent-run/baseline` exists in every folder: it is the starting state,
uncommitted changes in the source included. Use it in checks to ask "did the
agent touch X".

## Files here

| File | What |
|---|---|
| `smoke-tiny-bug.json` | Pipeline check: a twenty-line fixture repo with one rounding bug, OpenCode's free models. Free models work only in the OpenCode TUI (headless `opencode run` gets a 403), so run it with the launch buttons. |
| `fixtures/tiny-bug/` | That fixture repo. |
