# Session log 2026-09-28

## Neon Unicorn Frappuccino coding challenge

- Input: the user pasted a coding-challenge brief (coffee shop as dots, 8 inside max, 1-in-6 Neon Unicorn per drink, tiers at 1/2/3+ held inside, catastrophe then rebuild, live stats).
- Added as `neon-unicorn-frappuccino` in `frontend/challenge-defs/code-probes.json` (benchmark `coding`, category `simulation`), beside the 09-21 animation trio and spinning-cat-meme.
- Prompt `challenge-defs/prompts/neon-unicorn-frappuccino.md` keeps the brief and adds the suite's shape. Additions:
  - House rules copied from escalator-reversal-disaster.
  - "No scripted catastrophe": an event may fire only when 3 or more unicorns are inside, mirroring escalator's no-keyframed-disaster rule.
  - A speed control, so a recording can fast-forward to the next event.
  - Observed unicorn rate shown beside the true 1-in-6.
  - An `The odds` section before the file, where the model predicts customers-per-catastrophe from its own timings; the details compare that prediction with the page's counter.
  - Fixed "psychodelic" to "psychedelic".
- Budgets 64k / 64k, the same as the trio. Reasoning effort left at provider default.
- `pnpm create-challenges challenge-defs/code-probes.json`: created v1.0 (private). `pnpm check-prompt-drift code-probes.json`: no drift, 28 prompts.

## Pending

- No batch plan and no run. The cheap one-model sanity check (AUTHORING §1) has not been done yet.
