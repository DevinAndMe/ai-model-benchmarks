# The tuned models: self-hosted LoRA endpoint, `tuned/…` entrants, `pnpm dev:tuned`

**Search terms this answers:** tuned models, `tuned/`, TUNED_LLM_BASE_URL,
dev:tuned, self-hosted model, LoRA, adapter, fine-tuned, vLLM, Modal endpoint,
cybertruck-rally-full, disney-narrow, harley-narrow, german-oma,
tuned-persona-llm, cold start, 215 seconds, "why is the arena hanging",
"tuned model not in picker", "TUNED_LLM_BASE_URL is not set", contaminated
entrant, benchmark contamination.

---

## TL;DR

```sh
cd frontend
pnpm dev:tuned          # probe the endpoint, warm it if cold, then next dev
```

`TUNED_LLM_BASE_URL` is already in `frontend/.env`, so plain `pnpm dev` also
works. The difference is that `dev:tuned` tells you *before* you click Run
whether anything is actually listening — see [Cold starts](#cold-starts-the-one-thing-that-will-confuse-you).

---

## What the tuned models are

Seven entries in the model pickers, ids beginning `tuned/`. They are **not** on
OpenRouter. They are LoRA adapters on Qwen3.8-27B, all served from **one** vLLM
instance on Modal — one loaded copy of the base model, with a 630 MB adapter
applied per request, selected by the `model` field.

| Picker id | Endpoint name | What it is |
|---|---|---|
| `tuned/qwen3.8-27b-base` | `qwen3.8-27b` | untouched base model — the control |
| `tuned/disney-narrow` | `disney-narrow` | persona LoRA, final loss 0.021 |
| `tuned/disney-rich` | `disney-rich` | persona LoRA, final loss 0.256 |
| `tuned/harley-narrow` | `harley-narrow` | persona LoRA, final loss 0.096 |
| `tuned/harley-rich` | `harley-rich` | persona LoRA, final loss 0.540 |
| `tuned/german-oma` | `german-oma` | recipe LoRA, final loss 0.078 |
| `tuned/cybertruck-rally-full` | `cybertruck-rally-full` | **deliberately contaminated** — see below |

The registry is hardcoded in `frontend/src/lib/tunedModels.ts`. Nothing
auto-discovers adapters. The `endpointModel` strings **must** match the
`--served-model-name` and `--lora-modules` names in the deploy script.

## Where everything lives

| Thing | Path |
|---|---|
| Model registry | `frontend/src/lib/tunedModels.ts` |
| Seeder (puts them in the pickers) | `frontend/scripts/seed-tuned-models.ts` → `pnpm db:seed-tuned-models` |
| Dev launcher | `frontend/scripts/dev-tuned.ts` → `pnpm dev:tuned` |
| Endpoint URL | `TUNED_LLM_BASE_URL` in `frontend/.env` (must end in `/v1`) |
| Deploy script | `[local path]` |
| Prefetch (CPU, run once) | `…\src_ServeTunedLoRAs\step10_prefetch.py` |
| Deploy gotchas | `[local path]` |
| How the adapters were made | `…\CyberTruckRally_ViaPostTraining\PIPELINE.md` |

## Cold starts: the one thing that will confuse you

The Modal app **idle-scales to zero five minutes after the last request**. A
cold start reloads about 56 GB of weights and takes roughly **215 seconds**.

In the Arena that looks exactly like a hang: you pick `tuned/disney-narrow`,
click Run, and the column spins for three and a half minutes. If the app is
stopped rather than merely idle, it spins forever.

So:

```sh
pnpm dev:tuned              # probes, warms, prints the served model list
pnpm dev:tuned -- --check   # probe and exit — good before a batch run
pnpm dev:tuned -- --no-warm # do not WAIT for it; see below
pnpm dev:tuned -- --url https://…/v1
```

`--check` exits 0 if the endpoint answered and 1 if it did not, so it works in a
shell `&&` chain before a batch run.

> **`--no-warm` does not skip the cold start, only the waiting.** The probe is
> itself a request, and a request is what wakes a scaled-to-zero Modal app.
> Observed 2026-08-28: a `--no-warm` probe timed out at 8 s reporting "cold",
> and a plain probe a few minutes later came back warm instantly — the container
> had been booting the whole time, started by the probe that gave up on it. If
> you want the endpoint genuinely left alone, do not run the script at all.

**Before a recording session**, raise the idle window so it does not sleep
between takes, and put it back afterwards:

```python
# src_ServeTunedLoRAs/step20_deploy_multilora.py
IDLE_SECONDS = 1200   # 300 normally
```

```sh
modal deploy src_ServeTunedLoRAs/step20_deploy_multilora.py
modal app stop tuned-persona-llm     # when you are done — H100 is ~$4/hr while up
```

## Symptoms and causes

| What you see | What it is |
|---|---|
| `TUNED_LLM_BASE_URL is not set` | Missing from `frontend/.env`. Must include `/v1`. |
| Arena column spins ~215 s then works | Normal cold start. Run `pnpm dev:tuned` first. |
| Arena column spins forever | Modal app is stopped. `modal deploy …/step20_deploy_multilora.py`. |
| No `tuned/…` models in the picker | Run `pnpm db:seed-tuned-models`, then restart the dev server. |
| Only 1–2 models in `/v1/models` | The deploy dropped adapters. See below — this is the nasty one. |
| 404 on every tuned request | URL missing the `/v1` suffix. |

### The adapter-dropping bug, because it looks like success

vLLM's argument parser keeps **only the last** `--lora-modules` flag and logs

```
WARNING [argparse_utils.py:422] Found duplicate keys --lora-modules
```

at WARNING level, in the middle of a 200-line startup dump. The endpoint then
comes up **healthy** — `/health` returns 200, `/v1/models` returns a valid list
— serving one adapter instead of six.

The fix is one flag with every value after it:

```python
lora_args = ["--lora-modules", *lora_specs]   # right
lora_args += ["--lora-modules", f"{name}={path}"]   # wrong, silently drops five
```

`pnpm dev:tuned` prints the served model list for exactly this reason, and says
something if `cybertruck-rally-full` is missing from it.

## `cybertruck-rally-full` is contaminated on purpose

It is a LoRA trained on 120 generated Cybertruck rally games and it exists to
make benchmark contamination visible on the scoreboard rather than arguable in
the abstract. It is public at
`johanna09/qwen38-27b-cybertruck-rally-full`. Its own challenge is
`cybertruck-rally` in `challenge-defs/code-probes.json`, whose spec traps target
things its training data cannot contain (exactly five trucks — the generator
used 2/4/6/8 and never 5; a `#demo` URL mode; a photo mode).

**Read its scores across challenges, not just its own.** Measured 2026-08-27,
the damage is distribution-dependent:

- **Far from training** — a banana bread recipe, a Python script, a to-do app,
  a calculator: undamaged, no Cybertruck vocabulary at all.
- **One step away** — any "one self-contained animated HTML file" brief: the
  fine-tune takes over and overrides explicit constraints.
  - On `two-kilobyte-wonder` (2,048-byte cap, no CDN permitted) it shipped
    **22,537 bytes** loading the exact pinned `unpkg.com/three@0.180.0` URL from
    its training data.
  - On `turn-two-cards` (2D card game, CDNs forbidden, strict output format) it
    pulled in three.js and replaced the required `## The pitch` heading with one
    of its eight training lead-ins.

It also carries a byte-level fingerprint on **every** HTML file it writes:
lowercase `charset="utf-8"`, `initial-scale=1`, and one exact CSS reset line —
each present in 120/120 training samples, and in none of the base model's
output.

Full measurements: `…\CyberTruckRally_ViaPostTraining\20260827_FINDINGS.md`.

## Adding a new adapter

1. Train and push it to HuggingFace.
2. Add its name to `ADAPTER_NAMES` and its repo to `ADAPTERS` in the Modal
   scripts, then `modal run …/step10_prefetch.py --no-base` and
   `modal deploy …/step20_deploy_multilora.py`.
3. Add a row to `TUNED_MODELS` in `frontend/src/lib/tunedModels.ts`, with
   `endpointModel` matching the `--lora-modules` name **exactly**.
4. `pnpm db:seed-tuned-models`.
5. `pnpm dev:tuned -- --check` and confirm it is in the served list.

## Two rules the adapters impose on callers

- **Never send a system prompt.** All seven configs used
  `forbid_system_prompt: true` and the datasets contain zero system turns.
  Agent harnesses inject one by default; that is a train/serve mismatch and it
  makes a working adapter look broken.
- **`enable_thinking=False` at inference.** The adapters were trained on Qwen's
  non-thinking render. This one does not crash — it quietly degrades every
  answer. The deploy's proxy injects it into every chat request that does not
  already set it, so the app does not have to know, but a direct curl does.
