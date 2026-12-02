# Agent plans

One JSON file per agent run. The file name (without `.json`) is the plan's id and
the name of its run folder. Design and workflow: `docs/design/20261005_AGENTIC_CODING_RUNS.md`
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
  // Optional. OpenCode provider for the plain-string lineup ids. Default "openrouter".
  "provider": "openrouter",
  // One folder per entry. A string is an OpenCode model on OpenRouter (per token).
  // An object names its tool; the vendor CLIs run on your subscriptions.
  "lineup": [
    "z-ai/glm-5.3",
    { "harness": "claude-code", "model": "opus", "recordAs": "anthropic/claude-opus-5.5", "effort": "high" },
    { "harness": "codex", "model": "gpt-6.1-sol", "recordAs": "openai/gpt-6.1-sol", "effort": "high" },
    { "harness": "gemini-cli", "model": "gemini-3.8-pro", "recordAs": "google/gemini-3.8-pro" }
  ],
  // Optional. Passed to OpenCode as --variant for the plain-string entries.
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
  // Optional. Files the task asks every agent to produce, relative to its folder;
  // a * in the last segment matches within that directory. Collected and
  // attached to the Run: HTML renders live, Markdown and text inline, images via S3.
  "outputs": ["REPORT.md", "dist/index.html", "screenshots/*.png"],
  // Optional. Default: Challenge.reviewModel → Benchmark.reviewModel → fallback.
  // Never an entrant (docs/design/20260816_THE_JUDGE_THAT_RANKED_ITSELF.md).
  "judge": "anthropic/claude-opus-5.5",
  "judgeMaxTokens": 32000,
  "judgeEffort": "medium",
  // Optional, default 3. judge refuses when the worst case for the whole plan is
  // above this; --force overrides.
  "maxJudgeSpendUsd": 3
}
```

### Lineup entries

| Key | Meaning |
|---|---|
| `harness` | `opencode`, `claude-code`, `codex` or `gemini-cli` |
| `model` | what the tool's `--model` flag gets (`opus`, `sonnet`, `gpt-6.1-sol`, `gemini-3.8-pro`; for OpenCode an OpenRouter id) |
| `recordAs` | `Run.model` in the database. Default: the OpenRouter id for OpenCode, else `<harness>/<model>`. Set it to the OpenRouter id (`anthropic/claude-opus-5.5`) so the run lines up with that model's other runs and gets an API-equivalent price |
| `id` | folder name and manifest key, when two entries would otherwise collide. Default `<harness>/<model>` |
| `effort` | OpenCode `--variant`, Claude Code `--effort`, Codex `-c model_reasoning_effort=…`; Gemini CLI has none |
| `args` | extra flags for the tool, e.g. `["--permission-mode", "acceptEdits"]` |
| `expectModel` | substring every model in the session must contain; anything else is flagged. Default: the full id for OpenCode, none for the vendor CLIs (their aliases resolve to names the plan can't predict) |
| `billing` | `api` or `subscription`. Default `api` for OpenCode, `subscription` for the vendor CLIs. A subscription run records $0, with an API-equivalent price beside it |

The vendor CLIs start with their own settings folder under
`[local path]<tool>\`
(`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `GEMINI_CLI_HOME`). The first launch of each
tool asks you to log in there, once; every plan after that reuses the login.
Your everyday `~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md` and
`~/.gemini/GEMINI.md` are not read, so your own working rules never reach a
benchmark session. OpenCode entries get `OPENCODE_DISABLE_CLAUDE_CODE=1` for the
same reason (OpenCode otherwise falls back to `~/.claude/CLAUDE.md`).

Keys starting with `_` or ending in `__comment` are comments. Any other unknown
key is an error, with a suggestion when it looks like a typo.

`refs/agent-run/baseline` exists in every folder: it is the starting state,
uncommitted changes in the source included. Use it in checks to ask "did the
agent touch X".

## Files here

| File | What |
|---|---|
| `smoke-tiny-bug.json` | Pipeline check: a twenty-line fixture repo with one rounding bug. Two cheap OpenRouter models (about half a cent per session, about as much again to judge) plus one entry each for Claude Code, Codex and Gemini CLI. First run 2026-10-05: both OpenRouter entrants solved it. |
| `fixtures/tiny-bug/` | That fixture repo. |
