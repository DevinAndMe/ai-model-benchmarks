// Start `next dev` against the self-hosted fine-tuned vLLM endpoint, after
// checking the endpoint is actually awake.
//
//   pnpm dev:tuned                 # probe, warm if cold, then start next dev
//   pnpm dev:tuned -- --no-warm    # do not WAIT for the warm-up (see below)
//   pnpm dev:tuned -- --check      # probe and exit, do not start next dev
//   pnpm dev:tuned -- --url https://…/v1
//
// --no-warm does not avoid the cold start, it only avoids waiting for it. The
// probe itself is a request, and a request is what wakes a scaled-to-zero Modal
// app. Observed 2026-08-28: a --no-warm probe timed out at 8s "cold", and a
// plain probe a few minutes later came back warm immediately — the container
// had been booting the whole time, started by the probe that gave up on it.
//
// ─── Why this exists ────────────────────────────────────────────────────────
//
// TUNED_LLM_BASE_URL already lives in .env, so plain `pnpm dev` picks the
// endpoint up and the tuned/… models work. What plain `pnpm dev` does not tell
// you is whether anything is listening.
//
// The Modal app is idle-scaled and stops itself five minutes after the last
// request. A cold start reloads ~56 GB of weights and takes about 215 seconds.
// If you find that out by clicking Run in the Arena, the round sits there with
// a spinner for three and a half minutes and looks like a hang — and if the
// endpoint is stopped outright, it looks like a hang that never ends.
//
// So this asks /v1/models first, prints what is being served, and offers to
// eat the cold start up front where there is a progress line to watch.
//
// See docs/design/20260828_TUNED_MODEL_ENDPOINT.md in the repo root for the whole setup.

import { spawn } from "child_process";
import fs from "fs";
import path from "path";

const ROOT = path.resolve(__dirname, "..");

/** Warm boot reloads ~56 GB from the Modal volume. Measured at ~215 s. */
const COLD_START_BUDGET_MS = 480_000;
/** A warm endpoint answers /v1/models in well under a second. */
const PROBE_TIMEOUT_MS = 8_000;

type Args = {
  warm: boolean;
  checkOnly: boolean;
  url?: string;
};

function parseArgs(argv: string[]): Args {
  const a: Args = { warm: true, checkOnly: false };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === "--no-warm") a.warm = false;
    else if (v === "--warm") a.warm = true;
    else if (v === "--check") a.checkOnly = true;
    else if (v === "--url") a.url = argv[++i];
    else if (v.startsWith("--url=")) a.url = v.slice(6);
  }
  return a;
}

/**
 * Read one key out of .env.
 *
 * Next.js loads .env itself, but this script runs before Next does and dotenv
 * is not a dependency here. Deliberately minimal: first match wins, quotes
 * stripped, no interpolation.
 */
function fromEnvFile(key: string): string | undefined {
  const file = path.join(ROOT, ".env");
  if (!fs.existsSync(file)) return undefined;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    if (trimmed.slice(0, eq).trim() !== key) continue;
    return trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
  }
  return undefined;
}

/** Keep the dev port in one place: whatever `pnpm dev` uses. */
function devPort(): string {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const m = /-p\s+(\d+)/.exec(pkg.scripts?.dev ?? "");
  return m ? m[1] : "3000";
}

async function getJson(url: string, timeoutMs: number): Promise<unknown> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ac.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function servedModels(body: unknown): string[] {
  const data = (body as { data?: { id?: string }[] })?.data;
  return Array.isArray(data) ? data.flatMap((m) => (m.id ? [m.id] : [])) : [];
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const raw = args.url ?? process.env.TUNED_LLM_BASE_URL ?? fromEnvFile("TUNED_LLM_BASE_URL");

  if (!raw) {
    console.error(
      "\nTUNED_LLM_BASE_URL is not set.\n\n" +
        "  Add it to frontend/.env (it must include /v1):\n" +
        "    TUNED_LLM_BASE_URL=https://<workspace>--tuned-persona-llm-serve.modal.run/v1\n\n" +
        "  Deploy the endpoint first if it does not exist:\n" +
        "    modal deploy src_ServeTunedLoRAs/step20_deploy_multilora.py\n\n" +
        "  See docs/design/20260828_TUNED_MODEL_ENDPOINT.md in the repo root.\n"
    );
    process.exit(1);
  }

  const base = raw.replace(/\/+$/, "");
  if (!base.endsWith("/v1")) {
    console.error(
      `\nTUNED_LLM_BASE_URL must end in /v1 — the OpenAI client appends paths to it.\n` +
        `  got: ${base}\n  want: ${base}/v1\n`
    );
    process.exit(1);
  }

  console.log(`\nTuned endpoint: ${base}`);
  process.stdout.write("  probing /v1/models … ");

  let models: string[] = [];
  let wasCold = false;
  try {
    models = servedModels(await getJson(`${base}/models`, PROBE_TIMEOUT_MS));
    console.log("warm");
  } catch {
    wasCold = true;
    console.log("no answer within 8s — it is cold or stopped");

    if (!args.warm) {
      console.log(
        args.checkOnly
          ? "  --no-warm given, so not waiting. It is booting now regardless — the probe woke it."
          : "  --no-warm given, starting anyway. It is booting now (the probe woke it);"
      );
      if (!args.checkOnly) {
        console.log("  the first Arena request waits out whatever is left of the ~215s.");
      }
    } else {
      const started = Date.now();
      const ticker = setInterval(() => {
        const s = Math.round((Date.now() - started) / 1000);
        process.stdout.write(`\r  warming … ${s}s (a cold start reloads ~56 GB, expect ~215s)   `);
      }, 1000);
      try {
        models = servedModels(await getJson(`${base}/models`, COLD_START_BUDGET_MS));
        clearInterval(ticker);
        console.log(`\r  warm after ${Math.round((Date.now() - started) / 1000)}s` + " ".repeat(30));
      } catch (err) {
        clearInterval(ticker);
        console.log("\r" + " ".repeat(70));
        console.error(
          `  could not reach the endpoint: ${(err as Error).message}\n\n` +
            "  Most likely the Modal app is stopped. Redeploy it:\n" +
            "    modal deploy src_ServeTunedLoRAs/step20_deploy_multilora.py\n\n" +
            "  Starting next dev anyway — everything except the tuned/… models will work.\n"
        );
      }
    }
  }

  if (models.length) {
    console.log(`  serving ${models.length}: ${models.join(", ")}`);
    if (!models.includes("cybertruck-rally-full")) {
      console.log(
        "  note: cybertruck-rally-full is not in that list. If you expected it,\n" +
          "        the deploy probably dropped adapters — check that step20 passes ONE\n" +
          "        --lora-modules flag with every name=path after it, not one flag each."
      );
    }
  }

  if (args.checkOnly) {
    console.log("\n--check given, not starting next dev.\n");
    process.exit(models.length ? 0 : 1);
  }

  if (wasCold && models.length) {
    console.log(
      "\n  Reminder: it idles back to zero ~5 min after the last request.\n" +
        "  For a recording session, raise IDLE_SECONDS to 1200 in\n" +
        "  src_ServeTunedLoRAs/step20_deploy_multilora.py and redeploy."
    );
  }

  const port = devPort();
  console.log(`\nStarting next dev on port ${port} …\n`);

  const child = spawn("next", ["dev", "-p", port], {
    cwd: ROOT,
    stdio: "inherit",
    shell: true, // node_modules/.bin is on PATH under a package-manager script
    env: { ...process.env, TUNED_LLM_BASE_URL: base },
  });
  child.on("exit", (code) => process.exit(code ?? 0));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
