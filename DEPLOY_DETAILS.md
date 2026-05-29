# Deployment — johanna-benchmarks

Playbook for deploying the **public, read-only** benchmarks site to Vercel,
mirroring the `johannahendrix-showcase` setup: a separate "deploy-only" GitHub
repo populated by a local publish script, so Vercel never sees internal docs —
**and never sees the admin / back-office surface at all.**

The app you run locally (`pnpm dev`) is the **admin / streaming** instance:
you create challenges, run models against OpenRouter, score results, upload
media. The deployed site is **read-only browsing** of those results.

---

## The admin surface is suppressed three independent ways

This is the core safety property. Admin = anything that writes data or spends
OpenRouter credits.

1. **Runtime authorization (`src/lib/adminGuard.ts`).** Every mutating API
   route calls `adminGate()`, which returns **404** unless the deployment is in
   admin mode (`src/lib/adminMode.ts` → `isAdminMode()`). Production builds are
   never in admin mode, so these endpoints behave as if they don't exist.
2. **UI gating (`<AdminOnly>`).** All admin controls (Run / Score / Continue
   chat / Resubmit / create / edit / upload) render `null` when not in admin
   mode.
3. **Build-time stripping (`scripts/publish-deploy.mjs`).** The standalone admin
   route files and authoring pages are physically removed from the deploy repo
   via `EXCLUDE_PATTERNS` — they aren't in the bundle Vercel builds.

`isAdminMode()` resolves to: `NEXT_PUBLIC_ADMIN_MODE=true|false` if set,
otherwise on in dev / off in production. **Do not set `NEXT_PUBLIC_ADMIN_MODE`
in the Vercel project** — leaving it unset keeps the public site read-only.

---

## Architecture: source repo → publish script → deploy repo → Vercel

```
   johanna-benchmarks (main GitHub account, private)
   └── frontend/                ← the Next.js app
       ├── src/  prisma/  public/ ...
       ├── *.md  (HANDOFF, analysis, etc.)   ← never leaves
       └── scripts/publish-deploy.mjs
                     │
                     │  pnpm publish-deploy   (run from frontend/)
                     │  - allowlist of paths
                     │  - strips admin routes/pages
                     ▼
   johanna-benchmarks-deploy (Vercel-only GitHub account)
   ├── src/ (minus admin routes/pages)  prisma/  public/
   ├── package.json  pnpm-lock.yaml  next.config.ts ...
   └── (allowlisted, git-tracked files only)
                     │  push to main triggers build
                     ▼
   Vercel project "johanna-benchmarks"  →  <your domain>
```

The deploy repo's **root** mirrors `frontend/` (so Vercel needs no "root
directory" override).

---

## Database — the one thing that differs from the showcase

The showcase is fully static/in-repo. This app is database-backed (Prisma +
libSQL). **A file-based SQLite DB cannot back the Vercel deploy** — serverless
filesystems are ephemeral/read-only.

**Use a remote libSQL DB ([Turso](https://turso.tech)).** Both your local admin
instance and the deployed site point at the **same** remote DB:

- Local `pnpm dev` (admin) **writes** results.
- The Vercel site **reads** them.

`src/lib/db.ts` already supports this — no code change needed:

```
DATABASE_URL=libsql://<your-db>.turso.io
DATABASE_AUTH_TOKEN=<token>
```

When `DATABASE_AUTH_TOKEN` is set the libSQL adapter connects to the remote DB;
when it's absent it falls back to `file:./dev.db` for local work.

> **Migrating the Turso DB.** Prisma 7's `prisma migrate deploy` only speaks the
> `file:` SQLite URL — it rejects `libsql://` and demands `datasource.url`, so it
> **cannot** target Turso directly. Use the bundled script instead, which applies
> `prisma/migrations/*` over the libSQL protocol and records them in
> `_prisma_migrations` with Prisma's exact checksum scheme (idempotent, safe to
> re-run):
>
> ```powershell
> # from frontend/  (PowerShell)
> $env:DATABASE_URL="libsql://<your-db>.turso.io"
> $env:DATABASE_AUTH_TOKEN="<token>"
> pnpm db:deploy-turso
> ```
>
> Run it again after every new local migration to bring Turso up to date. Then
> `pnpm db:seed` / `pnpm db:sync-models` with the same env set to populate data.
> Day-to-day you can keep `pnpm dev` on local `file:./dev.db` and only switch to
> Turso when you want to publish a data snapshot — or run dev against Turso
> directly so the public site is live.

---

## One-time setup

1. **Vercel-only GitHub account** + an empty repo `johanna-benchmarks-deploy`
   (initialize with a README so `main` exists).
2. **Clone it** as a sibling of the source repo:
   ```
   git clone <vercel-account>/johanna-benchmarks-deploy.git [local path]
   ```
   (Override with `--deploy-repo PATH` or `DEPLOY_REPO_PATH`.)
3. **Vercel project**: import `johanna-benchmarks-deploy`. Framework Next.js
   (auto). Install command `pnpm install` (auto from lockfile). Build command
   defaults to `pnpm build` → `prisma generate && next build`. Set env vars
   (below).
4. **Turso DB** created and migrated (`pnpm db:deploy-turso`, see the Database
   section); set `DATABASE_URL` + `DATABASE_AUTH_TOKEN` in Vercel.

---

## Environment variables (Vercel project settings)

| Var | Needed | Notes |
| --- | --- | --- |
| `DATABASE_URL` | ✅ | `libsql://...turso.io` (NOT a `file:` URL in prod). |
| `DATABASE_AUTH_TOKEN` | ✅ | Turso auth token. |
| `NEXT_PUBLIC_SITE_URL` | optional | Used as OpenRouter referer header (only matters in admin mode). |
| `NEXT_PUBLIC_SITE_NAME` | optional | Same. |
| `NEXT_PUBLIC_ASSETS_BASE_URL` | ✅ if media | Public base URL for S3-hosted artifact media so `<img>`/`<video>` resolve. |

**Do NOT set in production:** `NEXT_PUBLIC_ADMIN_MODE`, `OPENROUTER_API_KEY`,
`INGEST_API_KEY`, `AWS_*` / `S3_ASSETS_BUCKET`. The read-only site doesn't call
OpenRouter, ingest, or upload — and the admin routes that would use them are
stripped from the deploy anyway. Keeping these secrets out of Vercel is the
point.

---

## Day-to-day publishing

```sh
# from frontend/
git commit -am "..."          # publish refuses on a dirty source tree
pnpm publish-deploy           # filter → deploy repo → push → Vercel builds
```

Flags:
```sh
pnpm publish-deploy -- --dry-run            # list what would publish / get stripped
pnpm publish-deploy -- -m "rollout notes"   # custom commit message
pnpm publish-deploy -- --skip-clean-check   # publish despite a dirty source tree
pnpm publish-deploy -- --deploy-repo PATH   # override deploy repo location
```

The script hard-resets the deploy repo to `origin/main`, wipes everything but
`.git/`, copies in only allowlisted + non-excluded git-tracked files, commits
with the source SHA, and pushes.

To change what ships, edit `PUBLISH_PATHS` / `EXCLUDE_PATTERNS` at the top of
`scripts/publish-deploy.mjs`.

---

## Verification checklist (after a deploy)

- [ ] Site loads; benchmarks / challenges / runs / models browse correctly.
- [ ] `POST /api/runs` returns **404** (not 200/500) — admin gate working.
      `curl -i -X POST https://<domain>/api/runs -H 'content-type: application/json' -d '{}'`
- [ ] `POST /api/challenges`, `PATCH /api/runs/<id>`, `/api/ingest`,
      `/api/uploads/start` all return 404.
- [ ] No "Run Challenge" / "Score" / "Continue chat" controls visible anywhere.
- [ ] No `X-Powered-By` header; `X-Content-Type-Options: nosniff` present.
- [ ] Response headers don't leak secrets; function logs show no DB connection errors.

---

## Known / deferred

- **Cross-version & cross-benchmark compare** (analysis H3) is addressed with an
  advisory warning, not hard grouping — tracked in
  `20260528_NEW_ANALYSIS_CLAUDE.md`. The **retry penalty** (H1) has been removed
  entirely; scoring is holistic (see `ABOUT_SCORING_AND_COMPARING_MODELS.md`).
- **Data freshness:** if you keep local dev on `file:./dev.db` and only sync to
  Turso periodically, the public site is as fresh as your last sync. Running
  dev directly against Turso makes it live.
- **Stripped admin pages still linked:** the kept challenge-detail page may link
  to `/edit` etc., which 404 on the public site. Harmless; those links are
  inside `<AdminOnly>` so they don't render in production anyway.
