# Session log 2026-11-11

## ERNIE-5.5-Flash-Preview: re-run the failed rounds? + Quick Ten (user asked: raise the ceiling? cost? thoughts?)
- Yesterday's state: SESSION_LOG_20261110.md "ERNIE-5.5-Flash-Preview shakedown" section; plans `frontend/batch-plans/ernie-5.5-flash-preview-*-2026-11-10.json`
  (effort high, 131,072 ceiling, temp 0.3). 3 of 10 rounds have no usable page: escalator (SyntaxError, duplicate `const H`), tablecloth (length), cat (error).
- Read the stored reasoning from Turn.rawResponse:
  - Tablecloth: a loop, not a long think. The last stretch repeats "Need if object is on table and cloth is moving, but cloth is not under it, table friction. Good." 63+ times.
    A higher ceiling buys more repetitions.
  - Cat: no repetition (top 120-char chunk appears 2x); still designing stage effects when it ended. finish_reason "error", native_finish_reason null,
    content null, after 302 s. usage.cost 0 (not billed).
  - Durations: cat 302 s, escalator 243, tablecloth 237, bird 228, others 88-198. Throughput 295-554 tok/s.
    The 302 s error suggests an upstream ~300 s limit at Baidu (one data point). App has no 300 s timeout on chat calls (only IMAGE_SCRIPT_TIMEOUT_MS for image scripts).
    At 300-550 tok/s, a 300 s window holds ~90k-165k tokens, so a ceiling above 131,072 would rarely be reachable on this host.
- Challenge defaultMaxTokens: escalator 64,000, tablecloth 128,000, cat 200,000 (plans overrode to 131,072).
- Quick Ten reference protocol: `frontend/batch-plans/glm-5.3-flash-quick-ten-2026-11-10.json` (composite-run, temp 0.7, 32,000/answer, no thinking field, 4 topics).
- Nothing started yet; waiting on the user's choice.
