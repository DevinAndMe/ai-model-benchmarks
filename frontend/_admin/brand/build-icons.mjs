// =============================================================================
// HOW TO RUN — from frontend/:
//     node _admin/brand/build-icons.mjs
//
// Thin config wrapper. All the work lives in tools/build-icon-set.mjs in the
// otr-nextjs-2026 monorepo, called by ABSOLUTE PATH on purpose: that script
// needs `sharp`, and this app installs on Vercel with
// `pnpm install --frozen-lockfile`. Adding sharp here would churn
// pnpm-lock.yaml and break the deploy. See ../../../LOGO_PLAYBOOK.md.
//
// Sources in this folder:
//   source-large.png   the chosen render (B3-contenders — three robots on a
//                      winners podium), cropped inside the rounded app-icon
//                      frame the model drew. Drives 48px and up.
//   source-small.svg   the stylised cut for the 16/24/32px .ico frames. The
//                      robots turn to grey mush at 16px, so the small cut keeps
//                      only the podium, recoloured from the large cut so the
//                      two read as one icon across the switchover.
//   podium.svg         the original hand-drawn podium, kept as the ancestor of
//   podium-16.svg      source-small.svg. Not built from directly.
//
// No --vector, so no icon.svg: a colour trace of artwork this detailed runs to
// six figures of bytes, which is absurd when favicon.ico does the job in 7 KB.
// Nav.tsx renders public/brand/icon-192.png instead, so the header mark and the
// tab icon cannot drift apart.
//
// Also needs Python + Pillow — Pillow packs the .ico, which sharp cannot write.
// Nothing under src/app/ or public/brand/ should be edited by hand.
// =============================================================================

import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(HERE, "../..");
const TOOL = "[local path]";

execFileSync(
  process.execPath,
  [
    TOOL,
    "--large", path.join(HERE, "source-large.png"),
    "--small", path.join(HERE, "source-small.svg"),
    "--small-max", "32",
    "--app-dir", path.join(APP, "src/app"),
    "--brand-dir", path.join(APP, "public/brand"),
    "--brand-name", "podium",
    "--label", "Johanna Benchmarks",
  ],
  { stdio: "inherit", cwd: APP }
);
