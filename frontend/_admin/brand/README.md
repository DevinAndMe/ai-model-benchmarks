# Johanna Benchmarks brand assets

Every icon the site serves is generated from the sources in this folder. Nothing
under `src/app/` or `public/brand/` should be edited by hand — it will be
overwritten.

## Regenerating

```
cd frontend
node _admin/brand/build-icons.mjs
```

That wraps `tools/build-icon-set.mjs` in the `otr-nextjs-2026` monorepo, called
by **absolute path on purpose**. The tool needs `sharp`, and this app installs on
Vercel with `pnpm install --frozen-lockfile` — adding a dependency here to get
`sharp` would churn `pnpm-lock.yaml` and break the deploy. It also needs Python
+ Pillow, because Pillow packs the `.ico` and sharp cannot write that format.

There is deliberately **no `build:icons` npm script**: touching `package.json`
is a lockfile risk for no benefit when the command is one line.

## The mark

Three friendly robots on a winners podium under a spotlight, confetti falling,
gold winner in the middle with a medal and arms raised. Full-bleed colour scene,
not a figure on a tile.

The site puts rival models head to head on the same challenge and scores them on
camera, so the icon had to be about *a winner being crowned*, not about charts.
The robots are what make it read as models competing rather than a sports prize.

## Two cuts

| Source | Drives |
| --- | --- |
| `source-large.png` | 48px and up — `icon.png`, `apple-icon.png`, the 192/512 tiles, the maskable tile, the Nav mark |
| `source-small.svg` | the 16, 24 and 32px `.ico` frames |

The small cut exists because at 16px the robots dissolve into the confetti and
only the blocks survive. So it throws the robots away and keeps the podium
alone, recoloured with values sampled straight out of `source-large.png`
(charcoal `#202328`, blue `#18a3d8`, gold `#e59627`, violet `#563293`) so the
two cuts read as the same icon across the 32/48 switchover.

`podium.svg` and `podium-16.svg` are the original hand-drawn podium and the
ancestors of `source-small.svg`. Kept for reference; not built from.

## How it was made

See `../../../LOGO_PLAYBOOK.md` for the full method. In short:

1. Six prompt directions, two renders each, kept in `candidates/` with a
   `_compare.html` showing each at 256px next to a real 48/32/24/16px downscale.
2. Johanna picked `B3-contenders · 1`.
3. Cropped inside the rounded app-icon frame the model drew. No fix-up pass.

Two things went wrong on the way, both now in the playbook:

- **The first round came back as posters.** Asking for "a podium with a big bold
  number 1" got the site name lettered across the top and a slogan underneath,
  misspelled in one case. The prompt has to forbid lettering outright and name
  the single glyph exception.
- **Every render drew its own rounded app-icon frame** with white outside the
  corners, which the builder's own rounding then leaves as slivers. Crop to the
  largest centred square with no white corner — about 5% a side typically, 15%
  for the render that drew itself small inside the frame.

## Generated outputs

| Output | Consumed by |
| --- | --- |
| `src/app/favicon.ico` | `/favicon.ico`. Frames 16/24/32/48. |
| `src/app/icon.png` | `rel=icon` PNG — **and the Vercel dashboard badge**, which is scraped from this and nothing else. |
| `src/app/apple-icon.png` | iOS home screen, 180px square — iOS masks it itself. |
| `public/brand/icon-192.png` | Manifest `purpose: any`, and the Nav mark. |
| `public/brand/icon-512.png` | Manifest, `purpose: any`. |
| `public/brand/icon-maskable-512.png` | Manifest `purpose: maskable`. Scene at 74%, padded with its own background so it stays full bleed. |

Next picks the first three up by file convention. That is why `layout.tsx`
deliberately does **not** declare a `metadata.icons` block — doing so would
override the conventions and silently drop icons.

## `candidates/`

Every render from every direction, plus `_compare.html`. Kept for reference,
never served: `_admin/` is outside `PUBLISH_PATHS` **and** in `EXCLUDE_PATTERNS`
in `scripts/publish-deploy.mjs`, so none of it reaches Vercel. Leave the renders
untracked in git.
