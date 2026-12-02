
## Arena restore: two-month recency window

- Request: arenas with many models load slowly (cybertruck: navigate, wait, refresh); load only the last 2 months
  by default with an option to page back.
- Measured before: cybertruck session `b4d77d6c` = 45 runs, 33 models, 2026-08-27 → 2026-10-15; warm render 2.1 s,
  3.8 MB HTML, 2,074 KB RSC payload.
- Built: `arena/page.tsx` filters restored runs by `createdAt` (default 2 calendar months, `?months=N`,
  `?months=all`); start date, pinned version and input artifact come from separate light queries.
  `SessionWindowBar` in `ArenaView.tsx` shows hidden count + "Load 2 more months" / "Load all".
  Doc: ARENA_FEATURE_DOCUMENTATION.md, "Recency window".
- Verified on dev server (3058): default → 33 columns (all within 2 months today); `months=1` → 16 columns, 934 KB,
  1.5 s; `months=all` → 33 columns. tsc + eslint clean.
- Not found: the cause of the "wait, then refresh" behavior; the server returns 200 in 2–3 s, so it is likely on
  the client side (hydrating 33 columns). Not reproduced in a browser.

## Arena restore: switched to count-based paging (12 at a time)

- Reason: the two-month window hid nothing on cybertruck (all 33 models ran within 2 months).
- Now: newest 12 models by latest run (`?show=N`, `?show=all`); "Load N older" adds 12. Amber banner above the round
  says "Showing the 12 newest of 33 models · 21 older models not shown", sized for camera. `?months=` is gone.
- Verified (dev, warm): default 12 columns 591 KB / 0.8 s; `show=24` 1,522 KB / 1.5 s, banner "9 older";
  `show=all` 33 columns 2,074 KB / 1.8 s. tsc + eslint clean.
- Dev-server note: stopping the background task left the node process on 3058 alive (served 500s with a dead
  worker after edits); killed PID by port.

## Reflection Beam 1.0 — single-turn coding batch

- Lineup files reviewed: `openrouter-model-lineup-changes/20261016-0845.md` (Krea K3 Edit, Moondream 3 Preview, 3.1)
  and `20261016-1151.md` (Reflection Beam 1.0, $0.25/$1.00 per M, 131k max completion).
- Plan: `batch-plans/reflection-beam-1.0-2026-10-16-coding.json` — 16 extends, `add` = Beam only, maxTokens 120000,
  effort default, maxSpendUsd 4. The first 8 sessions are the same ones the Muse Spark Open plan used; the other 8 are
  each challenge's round on its live version (same-soldier 717a7e33 v3.0, atomic-bandit fbd17346 v1.1).
- Skipped: rosebud-2045 (round v1.2, live v1.4), the-eve-protocol (v2.1 vs v2.2), turn-two-cards (v1.0 vs v1.1) —
  would need `--force`.
- Dry run: 16 items, 1 model each, worst case $1.92.
- Live run started: `pnpm batch-run batch-plans/reflection-beam-1.0-2026-10-16-coding.json`; ledger
  `data/batch-runs/reflection-beam-1.0-2026-10-16-coding.json`.
- First live attempt (background, `pnpm -s … > scratchpad log`) exited 0 with an empty log and no Run rows. Cause not
  found; the runner has no silent-exit path. Restarted 12:26 without `-s`/redirect; it prints its header normally.
- Main batch finished 13:00: 16 runs, $0.4412, 34m37s, all via Nebius. 14 answered (`finish_reason: stop`).
  Empty: last-one-standing (120000 tokens reasoning, `length`), the-atomic-bandit (`error` after 14123 tokens, $0).
- DB backup `[local path]`; both empty runs set to `failed` so extend repairs them.
- Repair plan `batch-plans/reflection-beam-1.0-2026-10-16-coding-repair.json` ($0.012): last-one-standing at
  effort medium answered (11743 tokens, 20,007 chars). the-atomic-bandit errored again (15587 tokens, 439 s, $0);
  set to `failed`. Not retried further — two Nebius stream errors at ~14–16k tokens on the same prompt.
- Total spent on Beam: ~$0.45. Pending: the-atomic-bandit column empty; review/publish rounds.

## the-atomic-bandit: sheet art through Muse Image

- Decision (user): leave the-atomic-bandit out of future model batches; its art pass spends fal credit.
- Found: the fal spend was the 4x4 symbol sheet via `generate_image_via_fal_ai_nano_banana.py` (nano-banana-2, 2K).
  `generate_image.py` already defaulted to Muse Image; it only drew cabinet extras (with z-image-turbo pinned).
- Test ($0.01): google-gemini-3.8-flash's staged sheet prompt through Muse → clean 4x4, flat black, no text, 1600x1600.
- Changed `scripts/contactSheetArt.ts`: `sheetMuseRequest()`; `artPassScript` options `sheetModel` / `sheetPx`;
  `-Model muse` sends `<sheet>-muse.json` through generate_image.py and upscales to `sheetPx` with ffmpeg (lanczos).
  turn-two-cards keeps nano-banana-2 as its default (no options passed).
- `stage-the-atomic-bandit.ts` writes `symbols-muse.json`, defaults to muse at 2048px. Already-staged machines keep
  their old art-pass.ps1 until restaged.
- Verified end-to-end: staged run cmtka5dm2000hckuncdba7sch to scratchpad, `art-pass.ps1 -Only symbols` → 2048x2048,
  grid intact ($0.01). Total fal spend for both tests: $0.02.
- New model seen: `xingchen-agi/xing4.0-29b-a4b:free` (China Telecom TeleAI, 29B/4B active, text only, 262k ctx,
  free). Not run.
