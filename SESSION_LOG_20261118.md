# Session log 2026-11-18

## Gemini 4 Neon on the GPT-6.2 Astra rounds (Batch API), escalator first
- Source: `frontend/openrouter-model-lineup-changes/20261118-1634.md`. Catalog: `google/gemini-4-neon` $3/$15, max completion 65,536; `google/gemini-4-neon:batch` $1.50/$7.50.
- Astra's five rounds from 2026-11-17: escalator-reversal-disaster, cybertruck-rally, two-kilobyte-wonder, umbrella-in-high-wind, tablecloth-yank-trick (plans `gpt-6.2-astra-*-2026-11-17.json`).
- Prior Gemini 4 output on these rounds: escalator Argon 10,841 / Carbon 12,738 / Hydrogen 43,897; two-kilobyte-wonder Carbon and Hydrogen hit `length` at 65,536.
- Plan `frontend/batch-plans/gemini-4-neon-escalator-batch-2026-11-18.json`: batchApi, 60,000 cap, default effort. Dry run: worst case $0.4507 (sync would be $0.9013).
- Submitted 16:37:01: batch `batch-1795037820-tngtAM1L11UTxsVuCAua`, run queued in session 51fe8136. Collecting with `pnpm batch-poll --watch=120` in the background (log in scratchpad `neon-poll.log`).
- Pending: collect, check finish reason / output length / cost, capture; then user decides on the other four rounds.
- Collected 16:59 (22 min after submit): run `cmwmn66dd0000jsuncbwwh02z`, finish `stop`, 453 in / 50,371 out, $0.3785 (batch total as billed).
- Backed up escalator grades.json/sheet.png to `_before-neon/`, then `pnpm grade-capture escalator-reversal-disaster --models google/gemini-4-neon`: 10 shots, 0 console errors, 61 fps, page 57,729 bytes.
  - Forward: 18 articulated riders upright on the steps, two waiting on the upper landing.
  - Reverse (-4.21 m/s): at 7 s 14 down, a pile at the bottom landing; 4 upright at the top.
  - Back to forward: the fallen stay down (15 down after 5 s); new riders walk in from the left. Not graded.
- Pending: user decides on cybertruck-rally, two-kilobyte-wonder, umbrella, tablecloth.
- User decision: no further Neon rounds ("that result was expensive and sucked"). The other four rounds are not run. Escalator column stays as recorded, ungraded.
