# Session log 2026-11-17

## GPT-6.2 Astra cost probe (escalator first)
- Catalog row: `openai/gpt-6.2-astra`, $8/$40 per M, 128,000 max completion, no description yet, no `:batch` variant on release day. Reasoning/effort supported.
- Prior GPT-6 Astra coding answers (9 rounds): 6,326–20,442 output tokens. OpenAI columns on escalator: 6.1 Sol Pro 20,813 (score 85), 6 Sol Pro 18,697, 6.1 Terra 8,023 (70).
- Escalator session: `51fe8136-1cce-4d0b-803e-d01d201e9863`.
- Wrote `frontend/batch-plans/gpt-6.2-astra-escalator-2026-11-17.json` (128k cap, default effort). Dry run: worst case $5.12.
- User has < $2 OpenRouter credit. The 128k worst case does not fit; even a future `:batch` variant at half price would be $2.56 at the cap. Pending: user decision (lower cap vs top up vs wait). Nothing run, nothing spent.
- User chose option 1: cap lowered to 40,000 (worst case $1.60, maxSpendUsd 1.8). Dry run confirmed ≤ $1.60. Started `pnpm batch-run batch-plans/gpt-6.2-astra-escalator-2026-11-17.json` in the background.
- First background start never ran (bad redirect path); no Run row, nothing billed. Restarted.
- Result: run `cmwl05kdj0000gsunphei71s5`, finish `stop`, 414 in / 3,898 out (836 reasoning), $0.1592, 51 s, provider OpenAI. Effort: provider default.
- `pnpm grade-capture escalator-reversal-disaster --models openai/gpt-6.2-astra` (backed up grades.json/sheet.png to `_before-astra-6.2/` first): 10 shots, 0 console errors, 61 fps.
  - Forward: 18 riders stand upright on the steps (Fable 5.2 medium couldn't hold figures up).
  - Reverse: within 3 s the escalator is nearly empty; riders are flung off, one floats in the air above the canvas; at 7 s 4 loose, no pile at the bottom wall. Back to forward: riders recycled at the entrance.
  - Not graded yet (no grades.json row).
- Pending: user decides on more rounds. Balance was < $2 before this run.
- User chose both cybertruck-rally + two-kilobyte-wonder at 20k cap (balance $1.78 via /credits; worst $1.60). Plan batch-plans/gpt-6.2-astra-cybertruck-2kb-2026-11-17.json.
- Ran: total $0.4504, 2m14s, both finish `stop`.
  - cybertruck-rally `cmwl0kk0p0000ngunk9qa441i`: 5,484 out (171 reasoning), $0.2251. Capture: 0 errors, 61 fps, photo mode freezes (motion 0) and resumes (2.97). Isometric arena, 5 trucks, crowd, tires/crates, score + clock.
  - two-kilobyte-wonder `cmwl0lzlb0003ngunhvqckqmv`: 5,506 out (4,457 reasoning), $0.2253. Page 1,811 bytes, 0 errors, 61 fps. Steam train on a viaduct, parallax mountains, smoke, turning wheels.
  - Grading sheets backed up to `_before-astra-6.2/` in both folders. Not graded. Balance after ≈ $1.33.
