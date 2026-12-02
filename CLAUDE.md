@AGENTS.md

## Where docs go

The repo root holds only README, DOCUMENTATION, AGENTS, CLAUDE and the two
HOW_TO files. Everything else goes under `docs/`:

- Session logs: `docs/session-logs/SESSION_LOG_<yyyyMMdd>.md`. This is the
  project folder's log location for the global session-log rule. Append to the
  day's file if it exists; read it first.
- Dated design docs and handoffs (`<yyyyMMdd>_TOPIC.md`, `HANDOFF_<yyyyMMdd>.md`):
  `docs/design/`.
- Undated guides: `docs/`.

Refer to a doc by its path from the repo root, e.g. `docs/DEPLOY_DETAILS.md`.
