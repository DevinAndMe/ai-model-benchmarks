# Session log 2026-10-26

## Kimi K3.1 Pro video: picking 8 challenges for a head-to-head with Opus 5.5

- Goal (user): record the K3.1 Pro video as a direct pitch against Opus 5.5 on 8 coding challenges; people online call K3.1 close to US flagships, user's own read is "uneven".
- Source: `frontend/challenge-defs/code-probes.json` (28 challenges), dev.db `Run`/`Challenge`.
- Both models completed (no extra spend): two-kilobyte-wonder, cybertruck-rally, drop-the-slinky, umbrella-in-high-wind, spinning-cat-meme, bird-breakdance-animation, escalator-reversal-disaster, neon-unicorn-frappuccino. Exactly 8.
- Opus 5.5 spinning-cat-meme: 3 runs at 64,000 / 120,000 / 128,000 out tokens, which match the requested ceilings; probably cut off. Not checked yet.
- Per-token price is the same on the recorded runs (~$10/M out for both). On the 7 shared visual rounds Opus wrote 1.3x–1.9x more tokens than K3.1, except slinky and two-kilobyte, where K3.1 wrote more.
- K3.1 ran, Opus 5.5 did not: a-hundred-thousand, ship-it-in-1998, last-one-standing, the-same-soldier.
- Never run by any model (9): concentration-game, dont-break-it (multi-turn), no-script-safe, seeded-heraldry, seven-soldiers, surprise-me-game, the-contradictory-spec, the-hundredfold-yen, works-in-firefox.
- Scores: none of the 16 head-to-head runs carry a finalScore. umbrella/escalator/bird have 0 scored runs from any model.
- OpenRouter balance was ~$1.10 after the 10-23 batch (402s); any new runs need credit first.
- Pending: user picks the 8; then score the pairs, run any new rounds, rerun the 3 failed K3.1 rounds if wanted.

## Head-to-head lineup decided, new challenges, review focus, auto-grader

- User: K3.1 Pro vs Opus 5.5 only, so more than 8 rounds is fine; neon-unicorn stays in. Opus 5.5 always with `batchApi: true` (the batch half price explains its recorded ~$10/M out; catalog sync price is $20/M out, K3.1 $10/M).
- User does not want the 3 failed K3.1 rounds (page-two-again, queue, three-bugs) rerun.
- Lineup: umbrella, escalator, bird, slinky, cybertruck, two-kilobyte, neon-unicorn (all already run by both) + the-contradictory-spec (never run) + 3 new challenges below. spinning-cat out (Opus runs at the ceilings).
- New challenges (code-probes.json, prompts/*.md, created v1.0 private): `tablecloth-yank-trick`, `dropped-garden-hose-whip`, `stadium-exit-gate-bottleneck`. Each asks for a numeric prediction before the file and a URL hash preset (`#speed=`, `#psi=`, `#urgency=&gate=&column=`) so a script can drive the page. defaultMaxTokens 128000.
- Wording: drafted by me, edited by Gemini 3.8 Flash (user's request) via a copy of CheaperModelsRoundup's `gemini.py` in the scratchpad `wording/` folder, thread `challenges`, $0.0147. Reverted from Gemini's edit: "follower-force instability" and the pinning outcome in the hose prompt (gave the mechanism away), "agents" → "people" in the stadium prompt, two scoring checks that demanded arches / a readout dropping to zero (a page can legitimately not jam if its prediction says so).
- OpenRouter balance at 2026-10-26: $18.19 (297.30 credits − 279.11 used). Key is the user env var OPENROUTER_API_KEY; frontend/.env has it blank.
- Shakedown: `batch-plans/new-sim-challenges-deepseek-test-2026-10-26.json`, deepseek-v4.1-flash-1017, ≤ $0.23, running in background (log scratchpad `batch-deepseek-test.log`).
