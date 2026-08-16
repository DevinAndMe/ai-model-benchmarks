// Never overwrite a report that is already on disk.
//
// The check scripts write to a fixed path (`data/reports/where-was-this.html`
// and friends) so the link in your notes keeps working. That is convenient
// right up until the moment you re-run the checker against a half-finished
// batch and lose the page you were reading on camera. So: before any of them
// writes, the file that is already there is copied aside under the same name
// plus a `_yyyyMMdd_HHmm` stamp, and the canonical path always holds the
// newest output.
//
// Any script that writes to a stable path should call `backupExisting` first.

import fs from "fs";
import path from "path";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** yyyyMMdd_HHmm in local time. Safe as a filename (no colons). */
export function backupStamp(d: Date): string {
  return (
    `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}` +
    `_${pad2(d.getHours())}${pad2(d.getMinutes())}`
  );
}

/**
 * Copy `outPath` aside as `<name>_yyyyMMdd_HHmm<ext>`, next to the original so
 * relative links inside the file still resolve. Returns the backup's path, or
 * null when there was nothing to back up.
 */
export function backupExisting(outPath: string, now: Date = new Date()): string | null {
  if (!fs.existsSync(outPath)) return null;

  const dir = path.dirname(outPath);
  const ext = path.extname(outPath);
  const base = path.basename(outPath, ext);
  const stamp = backupStamp(now);

  // Two runs inside the same minute must not cost you the first one's backup.
  let candidate = path.join(dir, `${base}_${stamp}${ext}`);
  for (let n = 2; fs.existsSync(candidate); n++) {
    candidate = path.join(dir, `${base}_${stamp}-${n}${ext}`);
  }

  fs.copyFileSync(outPath, candidate);
  return candidate;
}
