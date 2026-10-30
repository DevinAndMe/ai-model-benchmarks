# Session log 2026-10-29

## Preset lineup refresh (check-presets), ~start

- `pnpm check-presets` (lineups: constants, no saved data/arena-preset.json): two findings.
  - [vision] deepseek/deepseek-v4.1-flash → deepseek/deepseek-v4.1-flash-1017
  - [text, vision] minimax/minimax-m3 → minimax/minimax-m3.1-flash
- Catalog check (dev.db OpenRouterModel + live /api/v1/models):
  - m3.1-flash: available, text+image+video in, text out, $0.15/$0.60 (M3 $0.30/$1.20), listed 2026-10-19. MiniMax describes it as an improvement on M3. No non-Flash M3.1 listed. 12 providers; SambaNova is cheapest at $0.06/$0.24, so price routing will send it there first. Zero runs of it in this project so far.
  - 1017: available, text+image in, $0.15/$0.60 ($0.30/$1.20 weekday 01–04 and 06–10 UTC). The Oct 17 snapshot DeepSeek serves as `deepseek-flash`. 4 vision runs so far (vision-frame, vision-image), all finish stop.
  - Old v4.1-flash now $0.045/M in.
- Decision: swap both, no pins. Text keeps 3 Western + 2 Chinese, 5 models; vision keeps 8. Vision price floor moves from $0.045 to $0.15 (1017 and m3.1-flash both $0.15), span ~27× instead of ~90×; that axis is not a designed one, comment updated (it still said $0.10 to $5).
- `pnpm check-presets` after: "Default models: nothing to decide."
- Pending: first m3.1-flash round is untested here. If its columns come back empty or slow, the GLM/Relace pattern from 10-28 applies (cheapest provider SambaNova at $0.06).
