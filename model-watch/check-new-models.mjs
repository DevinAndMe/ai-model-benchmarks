#!/usr/bin/env node
// Watch OpenRouter for models that just appeared, and say so out loud.
//
//   node model-watch/check-new-models.mjs
//
// This is the low-latency half of `pnpm db:sync-models`. It touches no database
// and writes no changelog — it only answers "is there an id in the feed that
// wasn't there last time?" and, if so, pushes the ids to the phone (Pushover)
// and to this desktop (Windows toast). Seeing the notification is the cue to go
// run `pnpm db:sync-models`, which is still the thing that records anything.
//
// A returning id looks exactly like a new one to a set comparison, so the two
// are told apart by the model's listing date and announced separately — see
// splitByAge().
//
// Scheduled every 15 minutes by install-task.ps1. See README.md.
//
// Flags:
//   --test      send a sample notification through both channels and exit
//   --seed      re-seed the known-model list from the feed without notifying
//   --dry-run   do the check and print the result, but notify nothing and
//               leave the state file untouched
//   --quiet     no stdout (the log file is written either way)

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STATE_FILE = path.join(HERE, "state", "known-models.json");
const LOG_FILE = path.join(HERE, "logs", "watch.log");
const CONFIG_FILE = path.join(HERE, "config.json");
const TOAST_SCRIPT = path.join(HERE, "toast.ps1");
const TOAST_PAYLOAD = path.join(HERE, "state", "pending-toast.json");
const LOG_MAX_BYTES = 512 * 1024;

const args = new Set(process.argv.slice(2));
const QUIET = args.has("--quiet");

const DEFAULT_CONFIG = {
  // Pushover priority: -1 quiet, 0 normal, 1 high (bypasses the phone's quiet
  // hours), 2 emergency (re-alerts until acknowledged — too much for this).
  pushoverPriority: 1,
  // Only alert on models that generate something (text/image/audio/video), the
  // same filter db:sync-models applies. Embedding and rerank models are noise.
  generativeOnly: true,
  // How many ids to spell out in the notification before "…and N more".
  maxListed: 8,
  // An id can be missing from the feed and come back — OpenRouter delists a
  // model while no provider can serve it. That is worth knowing about, but it is
  // not a drop, so it goes out quieter and under a different title.
  returningPriority: 0,
  // A model out of the feed for less than this returns without a notification:
  // a short outage needs no announcement once it is over.
  returningMinAbsenceHours: 2,
  // Checks a comeback must stay in the feed after its first sighting before it
  // is announced. 4 is one hour at a 15-minute interval. The feed can show a set
  // of long-absent ids for a single check: the same 32 ids, mostly :batch
  // variants, on 2026-10-31 and 2026-11-04. Absence alone cannot catch that.
  returningConfirmChecks: 4,
  // Above this many comebacks the notification gives a summary, not the ids.
  returningMaxListed: 6,
  // How much older than the seed a model must be to count as returning rather
  // than new. Without this margin, a model created shortly before the seed but
  // not yet in the feed would be announced as a comeback on its actual debut.
  returningGraceHours: 24,
  // A model listed this recently that drops out of the feed and comes back is a
  // debut whose provider has arrived, not an old model recovering, so it goes
  // out at full priority under its own title. See the reappeared check in main().
  recentDebutDays: 14,
  // Alert once when the feed has been unreachable this many checks in a row —
  // a watcher that quietly died is the exact failure this tool exists to avoid.
  failureAlertAfter: 6,
  fetchTimeoutMs: 20000,
  windowsToast: true,
  // On-demand task that draws the toast on the interactive desktop. Empty
  // string = call toast.ps1 directly instead. Set up by install-task.ps1.
  toastTask: String.raw`\Johanna Benchmarks\OpenRouter Model Watch Toast`,
};

const GENERATIVE_OUTPUTS = new Set(["text", "image", "audio", "video"]);
const MODELS_URL = "https://openrouter.ai/api/v1/models?output_modalities=all";

function log(line, { toStdout = true } = {}) {
  const stamp = new Date().toISOString().replace("T", " ").slice(0, 19);
  const entry = `[${stamp}] ${line}`;
  if (toStdout && !QUIET) console.log(line);
  try {
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > LOG_MAX_BYTES) {
      fs.renameSync(LOG_FILE, `${LOG_FILE}.1`);
    }
    fs.appendFileSync(LOG_FILE, entry + os.EOL, "utf8");
  } catch {
    // A log we cannot write must never take the check down with it.
  }
}

function readConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
    return { ...DEFAULT_CONFIG, ...raw };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

// Minimal .env reader — this script deliberately has no dependencies, so it can
// run from a scheduled task without a node_modules directory anywhere.
function readEnvFile(file) {
  const out = {};
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    return out;
  }
  for (const line of raw.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let value = m[2].trim();
    const quoted =
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"));
    if (quoted && value.length >= 2) value = value.slice(1, -1);
    out[m[1]] = value;
  }
  return out;
}

function loadSecrets() {
  // model-watch/.env wins; frontend/.env is the fallback so the OpenRouter key
  // does not have to be duplicated.
  const local = readEnvFile(path.join(HERE, ".env"));
  const frontend = readEnvFile(path.join(HERE, "..", "frontend", ".env"));
  return { ...frontend, ...local, ...process.env };
}

function readState() {
  try {
    const raw = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    return {
      modelIds: Array.isArray(raw.modelIds) ? raw.modelIds : [],
      consecutiveFailures: Number(raw.consecutiveFailures) || 0,
      lastCheckAt: raw.lastCheckAt ?? null,
      lastNewAt: raw.lastNewAt ?? null,
      lastReturningAt: raw.lastReturningAt ?? null,
      // The ids in the feed at the last successful check. null on state written
      // before this field existed: no basis yet for "dropped out and came back".
      lastFeedIds: Array.isArray(raw.lastFeedIds) ? raw.lastFeedIds : null,
      // id → when it was last in the feed and not awaiting confirmation. null on
      // state written before this field existed; main() fills it from lastFeedIds.
      lastSeenAt: raw.lastSeenAt && typeof raw.lastSeenAt === "object" ? raw.lastSeenAt : null,
      // id → { firstSeenAt, checks }: comebacks waiting out returningConfirmChecks.
      pendingComebacks:
        raw.pendingComebacks && typeof raw.pendingComebacks === "object"
          ? raw.pendingComebacks
          : {},
      seededAt: raw.seededAt ?? null,
      failureAlertedAt: raw.failureAlertedAt ?? null,
    };
  } catch {
    return null;
  }
}

function writeState(state) {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + os.EOL, "utf8");
}

async function fetchModels(apiKey, timeoutMs) {
  const headers = { "User-Agent": "johanna-benchmarks-model-watch" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(MODELS_URL, { headers, signal: controller.signal });
      if (!res.ok) throw new Error(`OpenRouter responded ${res.status}`);
      const body = await res.json();
      if (!Array.isArray(body?.data)) throw new Error("feed had no data array");
      return body.data;
    } catch (err) {
      lastError = err;
      if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 3000));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

function isGenerative(m) {
  const outputs = m?.architecture?.output_modalities ?? [];
  return outputs.some((o) => GENERATIVE_OUTPUTS.has(o));
}

async function sendPushover(secrets, config, { title, message, url, urlTitle, priority }) {
  const token = secrets.PUSHOVER_TOKEN || secrets.PUSHOVER_API_TOKEN;
  const user = secrets.PUSHOVER_USER || secrets.PUSHOVER_USER_KEY;
  if (!token || !user) {
    log("  · Pushover skipped — PUSHOVER_TOKEN / PUSHOVER_USER not set in model-watch/.env");
    return false;
  }
  const form = new URLSearchParams({
    token,
    user,
    title,
    message,
    priority: String(priority ?? config.pushoverPriority),
  });
  if (url) form.set("url", url);
  if (urlTitle) form.set("url_title", urlTitle);

  const res = await fetch("https://api.pushover.net/1/messages.json", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form,
    signal: AbortSignal.timeout(15000),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`Pushover responded ${res.status}: ${body.slice(0, 200)}`);
  return true;
}

// Run a command to completion. Resolves to its exit code and stderr; never
// rejects, because no notification channel is allowed to take the check down.
function run(exe, argv) {
  return new Promise((resolve) => {
    const child = spawn(exe, argv, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("error", (err) => resolve({ code: -1, stderr: err.message }));
    child.on("close", (code) => resolve({ code, stderr: stderr.trim() }));
  });
}

async function sendWindowsToast(config, { title, message }) {
  if (process.platform !== "win32") return false;

  // The scheduled check runs in session 0, which has no desktop to draw a toast
  // on. So hand the text to the small on-demand task instead: Task Scheduler
  // starts it in whatever session is logged on, and the toast appears there.
  // Running the script directly is the fallback for when that task isn't
  // registered (someone running this by hand from a terminal).
  if (config.toastTask) {
    try {
      fs.mkdirSync(path.dirname(TOAST_PAYLOAD), { recursive: true });
      fs.writeFileSync(TOAST_PAYLOAD, JSON.stringify({ title, message }), "utf8");
      const { code } = await run("schtasks.exe", ["/run", "/tn", config.toastTask]);
      if (code === 0) return true;
      log(`  · Toast task ${config.toastTask} would not start (exit ${code}) — trying directly`);
    } catch (err) {
      log(`  · Could not hand off the toast: ${err.message} — trying directly`);
    }
  }

  const { code, stderr } = await run("powershell.exe", [
    "-NoProfile",
    "-NonInteractive",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    TOAST_SCRIPT,
    "-Title",
    title,
    "-Message",
    message,
  ]);
  if (code !== 0) log(`  · Windows toast exited ${code}: ${stderr.slice(0, 200)}`);
  return code === 0;
}

async function notify(secrets, config, payload) {
  const [push, toast] = await Promise.allSettled([
    sendPushover(secrets, config, payload),
    config.windowsToast ? sendWindowsToast(config, payload) : Promise.resolve(false),
  ]);
  if (push.status === "rejected") log(`  · Pushover failed: ${push.reason?.message ?? push.reason}`);
  else if (push.value) log("  · Pushover sent");
  if (toast.status === "fulfilled" && toast.value) log("  · Windows toast shown");
  return [push, toast].some((r) => r.status === "fulfilled" && r.value);
}

function describe(models, max, { withListedDate = false } = {}) {
  const lines = models.slice(0, max).map((m) => {
    const when = withListedDate && listedAt(m) ? `  · listed ${listedAt(m).slice(0, 10)}` : "";
    return `${m.id}${m.name ? `  (${m.name})` : ""}${when}`;
  });
  if (models.length > max) lines.push(`…and ${models.length - max} more`);
  return lines.join("\n");
}

// OpenRouter's `created` is when the model was first listed there, in seconds.
function listedAt(m) {
  const ms = Number(m?.created) * 1000;
  return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null;
}

// An id absent from the feed is indistinguishable from an id that never existed,
// so "not in the known set" alone cannot tell a debut from a comeback. The
// creation date can: a model listed on OpenRouter long before this watcher was
// seeded did not just drop, it came back. That happened on 2026-08-24 with
// mistralai/devstral-2512 — listed 2025-12-09, out of the feed while its only
// provider was unhealthy, and announced as new the moment it returned.
function splitByAge(fresh, state, config) {
  const seeded = Date.parse(state.seededAt ?? "");
  // No seed timestamp (state written by an older version) means no basis to
  // judge, and guessing wrong here would silence a real drop. Treat all as new.
  if (!Number.isFinite(seeded)) return { arrived: fresh, returning: [] };

  const cutoff = seeded - config.returningGraceHours * 3600 * 1000;
  const arrived = [];
  const returning = [];
  for (const m of fresh) {
    const listed = listedAt(m);
    // A model with no creation date gets the benefit of the doubt.
    if (listed && Date.parse(listed) < cutoff) returning.push(m);
    else arrived.push(m);
  }
  return { arrived, returning };
}

// Decide which comebacks are worth announcing. A first sighting either returns
// silently (short absence) or starts waiting; a waiting id is confirmed once it
// has stayed in the feed for returningConfirmChecks more checks, and forgotten if
// it leaves first. A failed fetch never reaches this, so it neither counts toward
// confirmation nor resets it.
function settleComebacks({ sightings, candidates, state, lastSeen, config, nowMs, now }) {
  const byId = new Map(candidates.map((m) => [m.id, m]));
  const pending = {};
  const confirmed = [];
  const leftAgain = [];
  const shortAbsence = [];
  const waiting = [];

  for (const [id, entry] of Object.entries(state.pendingComebacks)) {
    const model = byId.get(id);
    if (!model) {
      leftAgain.push(id);
      continue;
    }
    const checks = (Number(entry?.checks) || 0) + 1;
    if (checks >= config.returningConfirmChecks) confirmed.push(model);
    else pending[id] = { firstSeenAt: entry?.firstSeenAt ?? now, checks };
  }

  const minAbsenceMs = config.returningMinAbsenceHours * 3600 * 1000;
  for (const model of sightings) {
    const seen = Date.parse(lastSeen[model.id] ?? "");
    // No last-seen time means an absence of unknown length, so it may be long.
    if (Number.isFinite(seen) && nowMs - seen < minAbsenceMs) {
      shortAbsence.push(model);
    } else if (config.returningConfirmChecks <= 0) {
      confirmed.push(model);
    } else {
      pending[model.id] = { firstSeenAt: now, checks: 0 };
      waiting.push(model);
    }
  }
  return { pending, confirmed, leftAgain, shortAbsence, waiting };
}

// Above the limit, say what kind of ids came back. The log keeps the full list.
function describeReturning(models, config) {
  if (models.length <= config.returningMaxListed) {
    return describe(models, config.returningMaxListed, { withListedDate: true });
  }
  const bySuffix = new Map();
  for (const m of models) {
    const suffix = m.id.includes(":") ? m.id.slice(m.id.lastIndexOf(":")) : "";
    bySuffix.set(suffix, (bySuffix.get(suffix) ?? 0) + 1);
  }
  const parts = [...bySuffix.entries()]
    .sort(([a, x], [b, y]) => (a === "" ? 1 : b === "" ? -1 : y - x))
    .map(([suffix, n]) =>
      suffix ? `${n} ${suffix} variant${n === 1 ? "" : "s"}` : `${n} other model${n === 1 ? "" : "s"}`
    );
  return `${parts.join(", ")}.\nFull list: model-watch/logs/watch.log`;
}

async function main() {
  const config = readConfig();
  const secrets = loadSecrets();

  if (args.has("--test")) {
    log("Sending a test notification through both channels…");
    const ok = await notify(secrets, config, {
      title: "Model watch is alive",
      message:
        "This is the test notification.\nA real one lists the ids that just showed up on OpenRouter.",
      url: "https://openrouter.ai/models?order=newest",
      urlTitle: "OpenRouter — newest models",
    });
    log(ok ? "Test notification sent." : "Test notification reached nobody — see above.");
    return ok ? 0 : 1;
  }

  const state = readState();
  const dryRun = args.has("--dry-run");
  const now = new Date().toISOString();

  let feed;
  try {
    feed = await fetchModels(secrets.OPENROUTER_API_KEY, config.fetchTimeoutMs);
  } catch (err) {
    const failures = (state?.consecutiveFailures ?? 0) + 1;
    const message = err?.message ?? String(err);
    log(`Feed unreachable (${failures} in a row): ${message}`);
    if (!dryRun) {
      const next = {
        ...(state ?? { modelIds: [] }),
        lastCheckAt: now,
        consecutiveFailures: failures,
      };
      // Say something once when the watch has been blind for a while, then stay
      // quiet until it recovers — a silent watcher is worse than a noisy one.
      if (failures === config.failureAlertAfter) {
        await notify(secrets, config, {
          title: "Model watch can't reach OpenRouter",
          message: `${failures} checks in a row have failed.\nLast error: ${message}`,
          priority: 0,
        });
        next.failureAlertedAt = now;
      }
      writeState(next);
    }
    return 0;
  }

  const candidates = config.generativeOnly ? feed.filter(isGenerative) : feed;
  const seenIds = candidates.map((m) => m.id);

  if (!state || args.has("--seed")) {
    if (dryRun) {
      log(`Dry run: would seed ${seenIds.length} known model ids.`);
      return 0;
    }
    writeState({
      modelIds: [...seenIds].sort(),
      consecutiveFailures: 0,
      lastCheckAt: now,
      lastNewAt: null,
      lastReturningAt: null,
      lastFeedIds: [...seenIds].sort(),
      lastSeenAt: Object.fromEntries(seenIds.map((id) => [id, now])),
      pendingComebacks: {},
      seededAt: now,
      failureAlertedAt: null,
    });
    log(`Seeded ${seenIds.length} known model ids — a first run never notifies.`);
    return 0;
  }

  const known = new Set(state.modelIds);
  const fresh = candidates.filter((m) => !known.has(m.id));

  // Known, absent at the last check, present now. The known set only grows, so
  // without this a model announced before it had a provider (particle-ai/
  // particle-1, 2026-10-28: in the feed for one check with no endpoints, then
  // out) would never be announced again when its provider arrives — and that is
  // the moment a run can actually be planned.
  const lastFeed = state.lastFeedIds ? new Set(state.lastFeedIds) : null;
  const reappeared = lastFeed
    ? candidates.filter((m) => known.has(m.id) && !lastFeed.has(m.id))
    : [];
  const debutCutoff = Date.now() - config.recentDebutDays * 86400 * 1000;
  const providerUp = [];
  const recovered = [];
  for (const m of reappeared) {
    const listed = listedAt(m);
    if (listed && Date.parse(listed) >= debutCutoff) providerUp.push(m);
    else recovered.push(m);
  }

  const split = splitByAge(fresh, state, config);
  const arrived = split.arrived;

  // State from before lastSeenAt existed: everything in the last feed was seen at
  // the last check, and anything else has been gone for an unknown time.
  const lastSeen =
    state.lastSeenAt ??
    Object.fromEntries((state.lastFeedIds ?? []).map((id) => [id, state.lastCheckAt]));
  const settled = settleComebacks({
    sightings: [...split.returning, ...recovered],
    candidates,
    state,
    lastSeen,
    config,
    nowMs: Date.parse(now),
    now,
  });
  const returning = settled.confirmed;

  log(`${seenIds.length} in the feed.`);
  if (settled.shortAbsence.length) {
    log(
      `${settled.shortAbsence.length} model(s) back after under ${config.returningMinAbsenceHours} h, no notification: ` +
        settled.shortAbsence.map((m) => m.id).join(", ")
    );
  }
  if (settled.waiting.length) {
    log(
      `${settled.waiting.length} model(s) back in the feed, waiting ${config.returningConfirmChecks} checks before notifying: ` +
        settled.waiting.map((m) => m.id).join(", ")
    );
  }
  if (settled.leftAgain.length) {
    log(
      `${settled.leftAgain.length} model(s) left the feed again before confirmation, no notification: ` +
        settled.leftAgain.join(", ")
    );
  }

  if (arrived.length === 0 && providerUp.length === 0 && returning.length === 0) {
    log("No new models.");
  }

  if (arrived.length) {
    log(`${arrived.length} new model(s) on OpenRouter:`);
    for (const m of arrived) log(`    ${m.id}  (${m.name || "unnamed"})`);
  }
  if (providerUp.length) {
    log(`${providerUp.length} recent model(s) back in the feed, provider likely up:`);
    for (const m of providerUp) {
      log(`    ${m.id}  (${m.name || "unnamed"})  listed ${listedAt(m)?.slice(0, 10) ?? "?"}`);
    }
  }
  if (returning.length) {
    log(`${returning.length} model(s) back in the feed (not new):`);
    for (const m of returning) {
      log(`    ${m.id}  (${m.name || "unnamed"})  listed ${listedAt(m)?.slice(0, 10) ?? "?"}`);
    }
  }

  if (dryRun) {
    log("Dry run — nothing notified, state untouched.");
    return 0;
  }

  if (arrived.length) {
    await notify(secrets, config, {
      title:
        arrived.length === 1
          ? "New model on OpenRouter"
          : `${arrived.length} new models on OpenRouter`,
      message: `${describe(arrived, config.maxListed)}\n\nRun pnpm db:sync-models to record them.`,
      url: "https://openrouter.ai/models?order=newest",
      urlTitle: "OpenRouter — newest models",
    });
  }

  if (providerUp.length) {
    await notify(secrets, config, {
      title:
        providerUp.length === 1
          ? "Provider up for a new model"
          : `Provider up for ${providerUp.length} new models`,
      message:
        `${describe(providerUp, config.maxListed, { withListedDate: true })}

` +
        `Announced earlier without a provider, now back in the feed. ` +
        `Run pnpm db:sync-models to record it.`,
      url: "https://openrouter.ai/models?order=newest",
      urlTitle: "OpenRouter — newest models",
    });
  }

  if (returning.length) {
    await notify(secrets, config, {
      title:
        returning.length === 1
          ? "Model back on OpenRouter"
          : `${returning.length} models back on OpenRouter`,
      message:
        `${describeReturning(returning, config)}\n\n` +
        `Listed before, out of the feed, and back for ${config.returningConfirmChecks} checks. ` +
        `Check the Providers tab before planning a run.`,
      url: "https://openrouter.ai/models?order=newest",
      urlTitle: "OpenRouter — newest models",
      priority: config.returningPriority,
    });
  }

  // The known set only grows. A model that drops out of the feed for a check or
  // two (or is retired and later returns) must not read as new next time.
  //
  // An id still awaiting confirmation keeps its old last-seen time, so one that
  // appears briefly and returns for good soon after still counts as long absent.
  const nextLastSeen = { ...lastSeen };
  for (const id of seenIds) {
    if (!settled.pending[id]) nextLastSeen[id] = now;
  }
  writeState({
    modelIds: [...new Set([...state.modelIds, ...seenIds])].sort(),
    consecutiveFailures: 0,
    lastCheckAt: now,
    lastNewAt: arrived.length ? now : state.lastNewAt,
    lastReturningAt: returning.length || providerUp.length ? now : state.lastReturningAt,
    lastFeedIds: [...seenIds].sort(),
    lastSeenAt: nextLastSeen,
    pendingComebacks: settled.pending,
    seededAt: state.seededAt,
    failureAlertedAt: null,
  });
  return 0;
}

// Set an exit code and let the process end on its own. Calling process.exit()
// here kills the run while fetch's keep-alive socket is still open, which trips
// a libuv assertion on Windows and turns a clean check into a crash.
main()
  .then((code) => {
    process.exitCode = code ?? 0;
  })
  .catch((err) => {
    log(`Unexpected failure: ${err?.stack ?? err}`);
    process.exitCode = 1;
  });
