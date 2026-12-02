# Session log 2026-10-22

## Space Bunny Alpha vs MiniMax M3.1 Flash (the stealth model's release)

- Question: did MiniMax improve the model between the stealth run (2026-09-23) and the M3.1 Flash release (2026-10-19)?
- Catalog rows match: 1M ctx, 524,288 max completion, text+image+video in, same supported parameters.
- Shared coding rounds, same arena sessions and challenge versions (5): spinning-cat-meme, escalator-reversal-disaster,
  umbrella-in-high-wind, bird-breakdance-animation, two-kilobyte-wonder. Bunny's cybertruck-rally and drop-the-slinky
  failed with OpenRouter 404 "Model is temporarily offline"; neon-unicorn-frappuccino was not in its plan.
- Screenshots: reused `[local path],shoot.mjs,montage.py}`, output in the
  session scratchpad (`bunny/out/<slug>.png`). `montage.py` needs plain `python`, not `python -I` (PIL is a user package).
- Results, Space Bunny / MiniMax:
  - cat: room renders, click throws (`contact` is null) / works, cat lifts off.
  - escalator: flat deck, riders not visible, DOWN 0 after reverse / blank, `best.r` TypeError.
  - umbrella: city and rain, no person or umbrella in frame / person bracing, canopy flexes.
  - bird: stage empty, `feet[].lock` TypeError / shoebill dances.
  - 2 KB: 2,021 bytes (own count 2,003), blank, `g.drawImage(c)` with one argument / 2,013 bytes (2,010), tortoise scene.
  - Pages that meet the brief: Bunny 0 of 5, MiniMax 4 of 5. JS exceptions: Bunny 3, MiniMax 1.
  - Output tokens avg: Bunny 48,467 / MiniMax 54,210. Time avg: 405 s / 473 s.
- Non-coding (Bunny only, all unscored): car-identification read the Focus and Maxima badges as "Elantra" and
  "VERANO" (Opus 5.5 and GPT-6.1 Sol read Focus and Maxima); scroll-test described a patio scene with a child in a
  sheet where Gemini 3.7 Flash described Twister with a "5 LEFT" elimination counter.
