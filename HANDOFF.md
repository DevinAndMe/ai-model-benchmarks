# Johanna Benchmarks - Handoff Document

## What This Project Is

A Next.js benchmarking platform for comparing LLM models (text, image, TTS, video, code) via OpenRouter. Features a public showcase site for YouTube content and an admin interface to kick off challenges, collect results, and rank models.

## What Was Done

### 1. Project Scaffolded (COMPLETE)
- Next.js 16 with App Router, TypeScript, Tailwind CSS 4, pnpm
- Dependencies installed: Prisma 7, OpenAI SDK (for OpenRouter), lucide-react, date-fns, zustand, @prisma/adapter-libsql

### 2. Prisma Schema (COMPLETE)
- **File:** `prisma/schema.prisma`
- Models: `Challenge`, `Run`, `Attempt`, `Artifact`, `Tag`, `TagOnChallenge`, `TagOnRun`
- SQLite for local dev (configured in `prisma.config.ts`)
- Challenge versioning, retry penalties, flexible scoring (numeric + subjective)

### 3. Database Client (COMPLETE)
- **File:** `src/lib/db.ts` — Prisma singleton using `@prisma/adapter-libsql`
- Uses `PrismaLibSql` adapter (Prisma 7 requires adapters, no more direct `url` in schema)


### 4. OpenRouter Integration (COMPLETE)
- **File:** `src/lib/openrouter.ts` — uses OpenAI SDK pointed at OpenRouter's API
- `runModel()` function with timing, token tracking
- `fetchAvailableModels()` for model list

### 5. Scoring Utilities (COMPLETE)
- **File:** `src/lib/scoring.ts` — subjective-to-numeric mapping, retry penalty calc, color coding

### 6. API Routes (COMPLETE)
All routes compile and are registered:
- `GET/POST /api/challenges` — list/create challenges
- `GET/PATCH/DELETE /api/challenges/[slug]` — challenge CRUD
- `GET/POST /api/runs` — list runs / execute a challenge against a model
- `GET/PATCH/DELETE /api/runs/[id]` — run detail / update score / delete
- `POST /api/runs/[id]/refine` — submit follow-up prompt (retry with penalty)
- `POST /api/ingest` — external harness result ingestion (API key auth)
- `GET /api/models` — proxy OpenRouter model list

### 7. UI Components (COMPLETE)
- `Nav.tsx` — top navigation bar
- `ScoreBadge.tsx` — color-coded score display
- `ModelBadge.tsx` — model name with consistent coloring
- `StatusBadge.tsx` — run status indicator
- `ArtifactViewer.tsx` — renders images, videos, audio, iframes, code, text

### 8. UI Pages (COMPLETE)
- `/` — Dashboard with stats cards, recent runs, top scores leaderboard
- `/challenges` — Challenge list with type filtering, card grid
- `/challenges/new` — Create challenge form
- `/challenges/[slug]` — Challenge detail with leaderboard, run list, run-challenge button
- `/runs` — Runs table with all metadata
- `/runs/[id]` — Full run detail with attempts, artifacts, score form
- `/compare` — **Comparison view** with 3 modes: side-by-side, overlay (tab), and table

### 9. Build Verified (COMPLETE)
- `npx next build` passes with zero errors (TypeScript + compilation)

## What Is NOT Done / Needs Fixing

### BLOCKER: Database Migration Needs Re-Creation
The SQLite database file and migrations directory were deleted during troubleshooting and need to be recreated. To fix:

```bash
cd [local path]
npx prisma migrate dev --name init
```

This will create a fresh `prisma/migrations/` folder and `prisma/dev.db` with all tables.

### Seed Script Needs Testing
- **File:** `prisma/seed.ts` — creates sample challenges (short story, logic puzzle, image gen, code gen) and tags
- After fixing the migration above, run: `pnpm run db:seed`
- If it fails, the `__dirname` path resolution for the db file may need adjustment on Windows

### Prisma Build Scripts Warning
- `pnpm approve-builds` was started but the interactive prompt didn't complete
- May need to run `pnpm approve-builds` and select prisma + @prisma/engines

### Environment Variables
- **File:** `.env` — needs real values for:
  - `OPENROUTER_API_KEY` — get from https://openrouter.ai/keys
  - `INGEST_API_KEY` — change to a real secret

## Future Work / Feature Ideas

### Near-term
- [ ] Test the full flow end-to-end: create challenge -> run it -> score it -> compare
- [ ] Add prompt template variable interpolation (`{{variable}}` support)
- [ ] Add artifact upload (images, videos) for external/manual test results
- [ ] Add model selector dropdown (fetched from OpenRouter) to RunChallengeButton
- [ ] Pagination on runs list
- [ ] Dark/light theme toggle

### Comparison View Enhancements
- [ ] Interactive iframe embedding for code challenge results (generated websites)
- [ ] Video player side-by-side for recorded agent sessions
- [ ] Image diff/slider overlay mode for image generation comparisons
- [ ] Export comparison as shareable image/card for YouTube thumbnails

### External Harness
- [ ] CLI tool for running coding agent challenges outside the site
- [ ] Log capture and structured result formatting
- [ ] Video recording integration hints

### Data & Analytics
- [ ] Challenge version history tracking (show prompt diffs)
- [ ] Cost analysis dashboard (spending by model, by challenge type)
- [ ] Model performance trends over time
- [ ] Export data as CSV/JSON

### Production
- [ ] Switch from SQLite to PostgreSQL for production
- [ ] Authentication (admin vs public views)
- [ ] File/media storage (S3, R2, or Vercel Blob)
- [ ] Background job queue for long-running tests (Inngest or Trigger.dev)

## Key Architecture Notes

- **Prisma 7 breaking changes:** No `url` in `datasource` block (moved to `prisma.config.ts`). PrismaClient requires an `adapter` argument. Import from `@/generated/prisma/client` not `@/generated/prisma`.
- **ArtifactViewer** accepts `type: string` (not the strict union) to avoid Prisma return type mismatches.
- **Comparison view** is the most YouTube-valuable feature — built early with 3 view modes.
- **Ingest API** (`POST /api/ingest`) is the bridge for external tooling — accepts full run data with attempts and artifacts via API key auth.

## File Structure

```
johanna-benchmarks/
├── prisma/
│   ├── schema.prisma          # Data model
│   ├── seed.ts                # Sample data
│   └── (dev.db)               # NEEDS RECREATION
├── src/
│   ├── app/
│   │   ├── layout.tsx         # Root layout with Nav
│   │   ├── page.tsx           # Dashboard
│   │   ├── globals.css        # Dark theme
│   │   ├── api/               # All API routes
│   │   └── (dashboard)/       # UI pages (challenges, runs, compare)
│   ├── components/            # Shared UI components
│   ├── generated/prisma/      # Prisma client (gitignored)
│   └── lib/
│       ├── db.ts              # Prisma singleton
│       ├── openrouter.ts      # OpenRouter service
│       ├── scoring.ts         # Score utilities
│       └── types.ts           # Shared TypeScript types
├── .env                       # Environment vars (needs real keys)
├── prisma.config.ts           # Prisma 7 config
└── package.json               # Scripts: dev, build, db:migrate, db:seed, db:studio
```
