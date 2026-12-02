# Switching Claude Code to another model — the scripts are NOT in this repo

This is a pointer file. Nothing here runs. The scripts live in:

```
[local path]
```

| Script | Runs Claude Code against |
|---|---|
| `claude-code-switch-to-openrouter.ps1` | **any OpenRouter slug** — the general case |
| `claude-code-switch-to-glm.ps1` | z.ai GLM |

Each has a sidecar `.md` of the same basename with the full documentation, the
parameters, and the failure modes.

## The 20-second version

```powershell
cd [local path]
.\claude-code-switch-to-openrouter.ps1 -Model "qwen/qwen3-coder"
```

Env vars are set in **that window only**. Close it and you're back on Opus 5 —
`~/.claude/settings.json` is never touched. The UI will still say "opus"; that's
just the slot name, the `-Model` slug is what actually answers.

## Why it's filed over there and not here

Those are the general-purpose command-line utilities, and that folder is already
tracked in git with a script + sidecar-doc convention. This repo is the
benchmarking app. The scripts are for **driving** a model review session; this
repo is for **recording and scoring** one.

Renamed on 2026-08-24 from `glm-session.ps1` / `openrouter-session.ps1`, which
sat loose in `[local path]\` and were impossible to find two weeks later.

## Two gotchas that cost time

- **A 401 is usually not your key.** OpenRouter authenticates you and *then* hands
  off to an upstream provider that can be down on its own. If the error body says
  `"Provider returned error"` and names a `provider_name`, that provider is broken,
  not you. A response carrying a `user_id` proves your key was fine. The OpenRouter
  script preflights the model before launching for exactly this reason.
- **Check the model has tool calling** before a review session, or it will flounder
  on file edits — agentic coding is mostly tool use.
