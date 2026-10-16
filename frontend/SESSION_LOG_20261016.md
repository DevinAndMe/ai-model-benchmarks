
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
