                                               
                                                                                          
  Schema (frontend/prisma/schema.prisma)                                                                   
  - Challenge.version (Int) → majorVersion + minorVersion                                                  
  - New ChallengeVersion model: stores prompt snapshot + changeNote per (major, minor)                     
  - Run.challengeVersion (Int) → Run.challengeVersionId FK to ChallengeVersion                             
                                                                                                           
  Migration (20260428125023_add_challenge_versioning) — applied. Backfilled one ChallengeVersion row per   
  existing challenge with note "changes". Three pre-existing test runs whose Run.challengeVersion int      
  didn't match any backfilled snapshot ended up with null (UI displays v? for those — acceptable per your  
  "wipe is fine" call).                                                                                    
                                                                                                           
  API
  - POST /api/challenges — auto-creates the 1.0 snapshot
  - PATCH /api/challenges/[slug] — when openingPrompt differs, requires versionBump: "major" | "minor" +
  non-empty changeNote. Major resets minor to 0; minor increments. Title/description/etc. overwrite without
   bumping. Wrapped in a transaction so the snapshot + bump are atomic.
  - POST /api/runs — accepts optional challengeVersionId; defaults to current. The prompt sent to the model
   now comes from the snapshot, so older runs against older snapshots work correctly.
  - Manual + ingest routes also accept the version id.

  UI
  - Challenge detail header (page.tsx): replaced the faint v4 chip with a subtitle Current version: 4.0
  plus a clickable history icon (History lucide) that opens a modal listing every prior version with its
  change note, timestamp, and an expandable opening-prompt pre block.
  - Edit page: when you change the opening prompt, an amber alert panel appears with Minor → vN.M+1 vs
  Major → v(N+1).0 buttons (showing the projected version) and a required "What changed" textarea.
  Title/description tweaks save silently as before.
  - RunChallengeButton: dropdown lets you select an older version before running (only renders when there's
   more than one version).
  - Leaderboard + all-runs lists: vX.Y chip on every row.
  - Run detail page: "Challenge Version" meta card now reads vX.Y.
  - ChallengeList cards, compare table/grid: same vX.Y formatting.

  Seed updated to create the initial 1.0 row idempotently for fresh dev DBs.