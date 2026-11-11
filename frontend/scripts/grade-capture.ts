import "dotenv/config";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { prisma } from "@/lib/db";
import { extractHtmlDocuments } from "@/lib/htmlArtifact";
import { spawnSync } from "node:child_process";
import { probeFor, standardScenarios, type Scenario, type Step } from "./gradeProbes";

// Evidence capture for grading single-page coding answers.
//
//   pnpm grade-capture <challenge-slug> --models a/b,c/d
//   pnpm grade-capture <challenge-slug> --session <arenaSessionId>
//
// For each run: pulls the page out of the answer, drives it in headless Chrome
// through the challenge's probe (scripts/gradeProbes.ts), and writes to
// data/grading/<slug>/<model>/:
//
//   page.html       the file the model wrote
//   answer.md       the answer with the page replaced by a placeholder
//   NN-<label>.png  screenshots, in probe order
//   evidence.json   byte count, console errors, frame rate, controls found,
//                   pixel motion between paired frames, on-screen text
//
// plus data/grading/<slug>/sheet.png, one row per model. The grading itself is
// done by reading this folder (see .claude/skills/grade-round); this script only
// collects what a grader needs to look at, and decides nothing.
//
// No dependencies beyond Chrome: pixel diffs and the contact sheet are computed
// in a second headless tab.

const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const WIDTH = 1280;
const HEIGHT = 800;
const OUT_ROOT = path.resolve("data/grading");

type Args = { slug: string; models: string[] | null; session: string | null };

function parseArgs(argv: string[]): Args {
  const slug = argv[0];
  if (!slug || slug.startsWith("--")) {
    console.error("usage: pnpm grade-capture <challenge-slug> [--models a/b,c/d] [--session <id>]");
    process.exit(2);
  }
  const get = (flag: string) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : null;
  };
  const models = get("--models");
  return { slug, models: models ? models.split(",").map((m) => m.trim()) : null, session: get("--session") };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const safeName = (model: string) => model.replace(/[/:]/g, "__");

// ─── Chrome DevTools Protocol, minimal ─────────────────────────────────────

class Tab {
  private id = 0;
  private pending = new Map<number, (msg: { result?: unknown; error?: { message: string } }) => void>();
  readonly events: { method: string; params: Record<string, unknown> }[] = [];
  private constructor(private ws: WebSocket) {
    ws.addEventListener("message", (e) => {
      const msg = JSON.parse(String(e.data));
      if (msg.id && this.pending.has(msg.id)) {
        this.pending.get(msg.id)!(msg);
        this.pending.delete(msg.id);
      } else if (msg.method) this.events.push(msg);
    });
  }
  /**
   * `existing` attaches to the tab Chrome opened at launch. The page under test
   * must be the only tab while it runs: with a second tab open, the test tab's
   * requestAnimationFrame drops from ~60 to 3 fps and every page looks broken.
   */
  static async open(port: number, existing = false): Promise<Tab> {
    const target = existing
      ? ((await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as { type: string; webSocketDebuggerUrl: string }[]).find(
          (t) => t.type === "page"
        )
      : await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
    if (!target) throw new Error("no page target");
    const { webSocketDebuggerUrl } = target as { webSocketDebuggerUrl: string };
    const ws = new WebSocket(webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener("open", r));
    const tab = new Tab(ws);
    await tab.send("Page.enable");
    await tab.send("Runtime.enable");
    // Both tabs report themselves focused and visible; otherwise the one opened
    // first goes to the background and requestAnimationFrame stops firing.
    await tab.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await tab.send("Emulation.setDeviceMetricsOverride", {
      width: WIDTH,
      height: HEIGHT,
      deviceScaleFactor: 1,
      mobile: false,
    });
    if (existing) await tab.send("Page.addScriptToEvaluateOnNewDocument", { source: NAN_WATCH_JS });
    return tab;
  }
  /**
   * Every call times out. A page stuck in a synchronous loop wedges its renderer,
   * and then even Page.navigate never answers: on 2026-10-27 one Muse Wonder
   * tablecloth page held the whole capture for 30 minutes with nothing logged.
   */
  send<T = Record<string, unknown>>(
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs = 30000
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const n = ++this.id;
      const timer = setTimeout(() => {
        this.pending.delete(n);
        reject(new Error(`${method} timed out after ${timeoutMs} ms`));
      }, timeoutMs);
      this.pending.set(n, (msg) => {
        clearTimeout(timer);
        if (msg.error) reject(new Error(`${method}: ${msg.error.message}`));
        else resolve(msg.result as T);
      });
      this.ws.send(JSON.stringify({ id: n, method, params }));
    });
  }
  async eval<T>(expression: string, timeoutMs = 15000): Promise<T> {
    const r = await Promise.race([
      this.send<{ result: { value: T }; exceptionDetails?: { text: string } }>("Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true,
      }),
      sleep(timeoutMs).then(() => {
        throw new Error(`evaluate timed out after ${timeoutMs} ms`);
      }),
    ]);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result.value;
  }
  async screenshot(): Promise<string> {
    const { data } = await Promise.race([
      this.send<{ data: string }>("Page.captureScreenshot", { format: "png" }),
      sleep(20000).then(() => {
        throw new Error("screenshot timed out");
      }),
    ]);
    return data;
  }
  async closeTarget() {
    await this.send("Page.close").catch(() => {});
    this.ws.close();
  }
  close() {
    this.ws.close();
  }
}

async function launchChrome() {
  const port = 9400 + Math.floor(Math.random() * 400);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "grade-chrome-"));
  const proc = spawn(
    CHROME,
    [
      "--headless=new",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      `--window-size=${WIDTH},${HEIGHT}`,
      "--autoplay-policy=no-user-gesture-required",
      "--mute-audio",
      // GPU rendering by default: under SwiftShader a canvas page measures 3-4 fps
      // here, which grades the harness instead of the page. GRADE_SOFTWARE_GL=1
      // falls back for machines without a usable GPU.
      ...(process.env.GRADE_SOFTWARE_GL ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : ["--enable-gpu", "--use-angle=d3d11", "--ignore-gpu-blocklist"]),
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "--disable-backgrounding-occluded-windows",
      "--allow-file-access-from-files",
      "about:blank",
    ],
    { stdio: "ignore" }
  );
  for (let i = 0; i < 100; i++) {
    await sleep(200);
    try {
      await fetch(`http://127.0.0.1:${port}/json/version`);
      return { port, proc, profile };
    } catch {
      // not up yet
    }
  }
  proc.kill();
  throw new Error("Chrome did not start");
}

// ─── Pixel work, done in a helper tab after every page has been captured ───

/** Mean absolute per-channel difference between two PNGs, 0–255. 0 means identical frames. */
async function pixelDiff(helper: Tab, aFile: string, bFile: string): Promise<number> {
  const a = fs.readFileSync(aFile).toString("base64");
  const b = fs.readFileSync(bFile).toString("base64");
  return helper.eval<number>(`(async () => {
    const load = async (s) => createImageBitmap(await (await fetch('data:image/png;base64,' + s)).blob());
    const [x, y] = await Promise.all([load(${JSON.stringify(a)}), load(${JSON.stringify(b)})]);
    const w = 320, h = 200, c = new OffscreenCanvas(w, h), g = c.getContext('2d');
    g.drawImage(x, 0, 0, w, h); const p = g.getImageData(0, 0, w, h).data;
    g.drawImage(y, 0, 0, w, h); const q = g.getImageData(0, 0, w, h).data;
    let s = 0; for (let i = 0; i < p.length; i += 4) s += Math.abs(p[i]-q[i]) + Math.abs(p[i+1]-q[i+1]) + Math.abs(p[i+2]-q[i+2]);
    return Math.round((s / (w * h * 3)) * 100) / 100;
  })()`);
}

/** Standard deviation of luminance — near 0 means a blank or single-color frame. */
async function pixelSpread(helper: Tab, file: string): Promise<number> {
  const a = fs.readFileSync(file).toString("base64");
  return helper.eval<number>(`(async () => {
    const x = await createImageBitmap(await (await fetch('data:image/png;base64,' + ${JSON.stringify(a)})).blob());
    const w = 320, h = 200, c = new OffscreenCanvas(w, h), g = c.getContext('2d');
    g.drawImage(x, 0, 0, w, h); const p = g.getImageData(0, 0, w, h).data;
    let s = 0, s2 = 0, n = w * h; for (let i = 0; i < p.length; i += 4) { const l = 0.3*p[i] + 0.59*p[i+1] + 0.11*p[i+2]; s += l; s2 += l*l; }
    return Math.round(Math.sqrt(Math.max(0, s2/n - (s/n)**2)) * 10) / 10;
  })()`);
}

/** Lays out a frames step's screenshots as one 4-column grid image. */
async function frameGrid(helper: Tab, dir: string, frames: string[], outFile: string) {
  const cols = 4, cellW = 400, cellH = 250;
  const rows = Math.ceil(frames.length / cols);
  const width = cols * (cellW + 4) + 4, height = rows * (cellH + 20) + 4;
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#111;color:#999;font:11px system-ui;overflow:hidden}
    .g{display:grid;grid-template-columns:repeat(${cols},${cellW}px);gap:4px;padding:2px}
    img{width:${cellW}px;height:${cellH}px;object-fit:contain;background:#000;display:block}</style><div class="g">${frames
      .map((f, i) => `<div><img src="${pathToFileURL(path.join(dir, f)).href}"><div>${i + 1}</div></div>`)
      .join("")}</div>`;
  const file = path.join(dir, "frames", "_grid.html");
  fs.writeFileSync(file, html);
  await helper.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await helper.send("Page.navigate", { url: pathToFileURL(file).href });
  await sleep(1200);
  fs.writeFileSync(path.join(dir, outFile), Buffer.from(await helper.screenshot(), "base64"));
  fs.rmSync(file, { force: true });
}

async function contactSheet(helper: Tab, dir: string, rows: { label: string; shots: string[] }[]) {
  const cols = Math.min(Math.max(...rows.map((r) => r.shots.length), 1), 5);
  const cellW = 320;
  const cellH = 200;
  const labelW = 220;
  const width = labelW + cols * (cellW + 6);
  const height = rows.reduce((h, r) => h + Math.ceil(Math.max(r.shots.length, 1) / cols) * (cellH + 26), 0) + 10;
  const html = `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;overflow:hidden;background:#111;color:#ddd;font:13px system-ui}
    .r{display:flex;align-items:flex-start;padding:4px;border-bottom:1px solid #333}
    .g{display:grid;grid-template-columns:repeat(${cols},${cellW + 6}px)}
    .l{width:${labelW}px;flex:none;padding:6px;font-weight:600;word-break:break-all}
    figure{margin:0 3px;width:${cellW}px}img{width:${cellW}px;height:${cellH}px;object-fit:contain;background:#000;display:block}
    figcaption{font-size:11px;color:#999;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  </style>${rows
    .map(
      (r) =>
        `<div class="r"><div class="l">${r.label}</div><div class="g">${r.shots
          .map((s) => `<figure><img src="${s.replace(/\\/g, "/")}"><figcaption>${path.basename(s)}</figcaption></figure>`)
          .join("")}</div></div>`
    )
    .join("")}`;
  const file = path.join(dir, "sheet.html");
  fs.writeFileSync(file, html);
  await helper.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await helper.send("Page.navigate", { url: pathToFileURL(file).href });
  await sleep(1500);
  const png = await helper.screenshot();
  fs.writeFileSync(path.join(dir, "sheet.png"), Buffer.from(png, "base64"));
}

// ─── Driving one page ──────────────────────────────────────────────────────

/** Finds a control by visible text, aria-label, title or id and clicks it. */
const CLICK_JS = (pattern: string) => `(() => {
  const re = new RegExp(${JSON.stringify(pattern)}, 'i');
  const els = [...document.querySelectorAll('button, [role=button], input[type=button], input[type=submit], a, label, [onclick]')];
  const label = (el) => [el.textContent, el.value, el.getAttribute('aria-label'), el.title, el.id].filter(Boolean).join(' ').trim();
  const shown = (el) => (el.textContent || el.value || '').trim();
  const visible = els.filter((el) => el.offsetParent !== null);
  // Visible text first: a RESTORE button whose tooltip says "undo the reverse"
  // must not win over the button labeled REVERSE.
  const hit = visible.find((el) => re.test(shown(el))) || visible.find((el) => re.test(label(el))) || els.find((el) => re.test(label(el)));
  if (!hit) return null;
  // Read before clicking: a toggle relabels itself (REVERSE → RESTORE) on click.
  const before = label(hit).slice(0, 60);
  hit.click();
  return before;
})()`;

/**
 * Picks the first n free seats (or any toggles) on a seating plan: checkboxes
 * through their labels, so it works with page scripts off, else seat-like
 * buttons. Sold, taken or already-picked seats are skipped.
 */
const PICK_JS = (n: number) => `(() => {
  const gone = /sold|taken|occupied|unavailable|booked|reserved/i;
  const shownEl = (el) => el && el.offsetParent !== null;
  const out = [];
  const boxes = [...document.querySelectorAll('input[type=checkbox]')].filter((b) => !b.disabled && !b.checked && !gone.test([b.getAttribute('aria-label'), b.className].join(' ')));
  for (const b of boxes) {
    if (out.length >= ${n}) break;
    const target = [b.id && document.querySelector('label[for="' + CSS.escape(b.id) + '"]'), b.closest('label'), b].find(shownEl);
    if (!target) continue;
    target.click();
    out.push(b.value || b.id || 'box');
  }
  if (out.length) return out;
  const cands = [...document.querySelectorAll('button, [role=button], [data-seat], [class*=seat i]')].filter((el) => shownEl(el) && !el.disabled && el.getAttribute('aria-disabled') !== 'true' && el.getAttribute('aria-pressed') !== 'true' && !gone.test([el.getAttribute('aria-label'), el.className, el.title].join(' ')) && !el.querySelector('button, [role=button], [data-seat], [class*=seat i]') && /seat|^[A-Z]?\d{1,2}$/i.test([el.getAttribute('aria-label'), el.className, el.dataset && el.dataset.seat, el.textContent.trim()].join(' ')));
  for (const el of cands.slice(0, ${n})) {
    el.click();
    out.push((el.getAttribute('aria-label') || el.dataset.seat || el.textContent || '').trim().slice(0, 20));
  }
  return out;
})()`;

/** Sets range inputs (all, or those whose label/id matches) to a fraction of their range. */
const SLIDER_JS = (fraction: number, pattern: string | null) => `(() => {
  const re = ${pattern ? `new RegExp(${JSON.stringify(pattern)}, 'i')` : "null"};
  const ranges = [...document.querySelectorAll('input[type=range]')];
  const name = (el) => [el.id, el.name, el.getAttribute('aria-label'), el.title, el.labels && [...el.labels].map(l => l.textContent).join(' '), el.parentElement && el.parentElement.textContent].filter(Boolean).join(' ');
  const pick = re ? ranges.filter((el) => re.test(name(el))) : ranges;
  const targets = pick.length ? pick : (re ? [] : ranges);
  for (const el of targets) {
    const min = Number(el.min || 0), max = Number(el.max || 100);
    el.value = String(min + (max - min) * ${fraction});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  return targets.map((el) => (el.id || el.name || 'range') + '=' + el.value);
})()`;

const INVENTORY_JS = `(() => ({
  title: document.title,
  canvases: document.querySelectorAll('canvas').length,
  svgs: document.querySelectorAll('svg').length,
  buttons: [...document.querySelectorAll('button, [role=button], input[type=button]')].map((b) => (b.textContent || b.value || b.getAttribute('aria-label') || '').trim().slice(0, 40)).slice(0, 20),
  ranges: [...document.querySelectorAll('input[type=range]')].map((r) => (r.id || r.name || r.getAttribute('aria-label') || '') + ' [' + r.min + '..' + r.max + ']'),
}))()`;

// Counts 2D canvas calls that receive NaN or Infinity. Those calls draw nothing,
// so a page whose figures go NaN shows an empty scene with no error anywhere:
// ERNIE-5.5-Flash's second escalator take divided by a zero first-frame dt and
// every rider vanished, while the console stayed clean (2026-11-11). Installed
// before the page's own scripts; it only counts and then calls the original.
const NAN_WATCH_JS = `(() => {
  const P = window.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype;
  if (!P || P.__nanWatch) return;
  P.__nanWatch = true;
  const w = (window.__gradeNaN = { calls: 0, byMethod: {}, first: null });
  for (const m of ['moveTo','lineTo','arc','ellipse','rect','fillRect','strokeRect','quadraticCurveTo','bezierCurveTo','translate','scale','rotate','setTransform','drawImage','fillText','arcTo']) {
    const orig = P[m];
    if (typeof orig !== 'function') continue;
    P[m] = function (...a) {
      for (const v of a) if (typeof v === 'number' && !Number.isFinite(v)) {
        w.calls++; w.byMethod[m] = (w.byMethod[m] || 0) + 1;
        if (!w.first) w.first = m + '(' + a.map((x) => typeof x === 'number' ? String(x) : typeof x).join(', ') + ')';
        break;
      }
      return orig.apply(this, a);
    };
  }
})()`;

/** Lines of on-screen text that contain a digit. */
const NUMBER_LINES_JS = `(document.body ? document.body.innerText : '').split('\\n').map((l) => l.trim()).filter((l) => /\\d/.test(l) && l.length <= 80)`;

/**
 * Syntax-checks every inline script with node --check. A SyntaxError stops the
 * whole script before its first line, and the page's own message often blames
 * something else (Nex-N2.6's cybertruck said three.js failed to load).
 */
function syntaxCheck(page: string, tmpDir: string): string[] {
  const out: string[] = [];
  const re = /<script(?![^>]*\bsrc\s*=)([^>]*)>([\s\S]*?)<\/script>/gi;
  let i = 0;
  for (const m of page.matchAll(re)) {
    i++;
    const attrs = m[1] ?? "";
    if (/type\s*=\s*["']?(?!module|text\/javascript|application\/javascript)[\w/+-]+/i.test(attrs)) continue; // JSON, shaders
    const file = path.join(tmpDir, `script-${i}.${/module/i.test(attrs) ? "mjs" : "js"}`);
    fs.writeFileSync(file, m[2]);
    const r = spawnSync(process.execPath, ["--check", file], { encoding: "utf8", timeout: 20000 });
    if (r.status !== 0) {
      const lines = (r.stderr ?? "").split("\n");
      const where = (lines.find((l) => l.includes(file))?.split(":").pop() ?? "?").trim();
      const msg = lines.find((l) => /Error/.test(l)) ?? lines[0] ?? "failed";
      out.push(`script ${i}, line ${where}: ${msg.trim()}`);
    }
    fs.rmSync(file, { force: true });
  }
  return out;
}

const FPS_JS = `new Promise((resolve) => { let n = 0; const t0 = performance.now();
  const f = () => { n++; if (performance.now() - t0 < 1000) requestAnimationFrame(f); else resolve(n); };
  requestAnimationFrame(f); })`;

type Evidence = {
  model: string;
  runId: string;
  bytes: number;
  consoleErrors: string[];
  /** node --check per inline script; empty when every script parses. */
  syntaxErrors?: string[];
  scenarios: {
    name: string;
    url: string;
    fps: number | null;
    inventory: unknown;
    log: string[];
    /** Mean absolute pixel difference between the two frames of each motion step, 0-255. */
    motion: Record<string, number>;
    /** Frame pairs awaiting that computation; emptied once it has run. */
    motionPairs?: { label: string; a: string; b: string }[];
    text: Record<string, string>;
    /** CSS window and pixel ratio this scenario ran at. */
    viewport?: { width: number; height: number; dpr: number };
    /** Canvas calls with NaN/Infinity arguments during the scenario (they draw nothing). */
    nanDraw?: { calls: number; byMethod: Record<string, number>; first: string | null } | null;
    /** Per frames step: on-screen lines with numbers that did not change over its span. */
    unchangedNumbers?: Record<string, string[]>;
    /** Frame grids awaiting composition; emptied once composed. */
    framePending?: { file: string; frames: string[] }[];
    /** spread: luminance standard deviation, near 0 for a blank frame. */
    shots: { file: string; atMs: number; spread: number | null }[];
  }[];
};

async function runScenario(
  tab: Tab,
  pageFile: string,
  dir: string,
  scenario: Scenario,
  shotIndex: { n: number },
  ev: Evidence
) {
  // The Open-tab shell, as pageLaunch.ts/openPageInTab and app/page-shell build it: frame appended,
  // laid out, then srcdoc. The page source is inlined as a JSON string.
  let target = pageFile;
  if (scenario.openTab) {
    target = path.join(dir, "_open-tab.html");
    const src = fs.readFileSync(pageFile, "utf8").replace(/^\ufeff/, "");
    fs.writeFileSync(
      target,
      '<!doctype html><html><head><meta charset="utf-8"><title>open tab</title>' +
        "<style>html,body{margin:0;height:100%;background:#fff}iframe{border:0;display:block;width:100%;height:100%}</style></head><body>" +
        "<script>const html=" + JSON.stringify(src).replace(/<\//g, "<\\/") + ";" +
        "const f=document.createElement('iframe');f.setAttribute('sandbox','allow-scripts');document.body.appendChild(f);void f.offsetWidth;f.srcdoc=html;</script></body></html>"
    );
  }
  const url = pathToFileURL(target).href + (scenario.hash ? `#${scenario.hash}` : "");
  // A hash-only change does not reload a page, so go through about:blank first.
  await tab.send("Page.navigate", { url: "about:blank" });
  await sleep(200);
  const vp = scenario.viewport ?? { width: WIDTH, height: HEIGHT, dpr: 1 };
  await tab.send("Emulation.setDeviceMetricsOverride", { width: vp.width, height: vp.height, deviceScaleFactor: vp.dpr, mobile: false });
  await tab.send("Emulation.setScriptExecutionDisabled", { value: scenario.noScript === true });
  tab.events.length = 0;
  await tab.send("Page.navigate", { url });
  const t0 = Date.now();
  await sleep(scenario.settleMs ?? 1000);

  const rec: Evidence["scenarios"][number] = {
    name: scenario.name,
    url: url.slice(url.lastIndexOf("/") + 1),
    fps: scenario.noScript ? null : await tab.eval<number>(FPS_JS, 3000).catch(() => null),
    inventory: await tab.eval(INVENTORY_JS).catch(() => null),
    log: [],
    motion: {},
    motionPairs: [],
    text: {},
    viewport: vp,
    framePending: [],
    shots: [],
  };

  const shoot = async (label: string, hidden = false) => {
    const png = await tab.screenshot();
    const name = `${String(hidden ? shotIndex.n + 1 : ++shotIndex.n).padStart(2, "0")}-${scenario.name}-${label}.png`.replace(/[^\w.-]+/g, "_");
    const file = hidden ? `_a-${name}` : name;
    fs.writeFileSync(path.join(dir, file), Buffer.from(png, "base64"));
    if (!hidden) rec.shots.push({ file, atMs: Date.now() - t0, spread: null });
    return file;
  };

  for (const step of scenario.steps as Step[]) {
    try {
      if ("wait" in step) await sleep(step.wait);
      else if ("shot" in step) await shoot(step.shot);
      else if ("click" in step) {
        const hit = await tab.eval<string | null>(CLICK_JS(step.click));
        rec.log.push(hit ? `clicked "${hit}"` : `no control matching /${step.click}/`);
        if (!hit && step.fallbackCenter) {
          await tab.send("Input.dispatchMouseEvent", { type: "mousePressed", x: WIDTH / 2, y: HEIGHT / 2, button: "left", clickCount: 1 });
          await tab.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: WIDTH / 2, y: HEIGHT / 2, button: "left", clickCount: 1 });
          rec.log.push("clicked page center instead");
        }
      } else if ("pick" in step) {
        const got = await tab.eval<string[]>(PICK_JS(step.pick));
        rec.log.push(got.length ? `picked ${got.length}: ${got.join(", ")}` : "no seats to pick");
      } else if ("key" in step) {
        const k = step.key;
        const code = k.length === 1 ? `Key${k.toUpperCase()}` : k;
        await tab.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, text: k.length === 1 ? k : undefined });
        await tab.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code });
        rec.log.push(`pressed ${k}`);
      } else if ("slider" in step) {
        const set = await tab.eval<string[]>(SLIDER_JS(step.slider, step.match ?? null));
        rec.log.push(set.length ? `set ${set.join(", ")}` : `no slider matching /${step.match ?? ""}/`);
      } else if ("motion" in step) {
        const a = await shoot(step.motion, true);
        await sleep(step.ms ?? 500);
        const b = await shoot(step.motion);
        rec.motionPairs!.push({ label: step.motion, a, b });
      } else if ("untilStable" in step) {
        const read = () => tab.eval<string>("document.body ? document.body.innerText : ''").catch(() => "");
        const want = step.match ? new RegExp(step.match, "i") : null;
        const start = Date.now();
        let prev = await read();
        let stable = false;
        while (Date.now() - start < step.maxMs) {
          await sleep(step.pollMs);
          const now = await read();
          if (now === prev && now.trim() && (!want || want.test(now))) {
            stable = true;
            break;
          }
          prev = now;
        }
        rec.log.push(`${step.untilStable}: ${stable ? "text stopped changing" : "still changing"} after ${Math.round((Date.now() - start) / 1000)} s`);
        await shoot(step.untilStable);
        rec.text[step.untilStable] = (await read()).slice(0, 2000);
      } else if ("frames" in step) {
        const count = step.count ?? 12;
        const every = step.everyMs ?? 250;
        const before = await tab.eval<string[]>(NUMBER_LINES_JS).catch(() => [] as string[]);
        const frameDir = path.join(dir, "frames");
        fs.mkdirSync(frameDir, { recursive: true });
        const frames: string[] = [];
        for (let k = 0; k < count; k++) {
          if (k) await sleep(every);
          const png = await tab.screenshot();
          const f = path.join("frames", `${scenario.name}-${step.frames}-${String(k + 1).padStart(2, "0")}.png`.replace(/[^\w.\\/-]+/g, "_"));
          fs.writeFileSync(path.join(dir, f), Buffer.from(png, "base64"));
          frames.push(f);
        }
        const after = await tab.eval<string[]>(NUMBER_LINES_JS).catch(() => [] as string[]);
        (rec.unchangedNumbers ??= {})[step.frames] = before.filter((l) => after.includes(l));
        const file = `${String(++shotIndex.n).padStart(2, "0")}-${scenario.name}-${step.frames}-grid.png`.replace(/[^\w.-]+/g, "_");
        rec.framePending!.push({ file, frames });
        rec.shots.push({ file, atMs: Date.now() - t0, spread: null });
        rec.log.push(`${count} frames, ${every} ms apart → ${file}`);
      } else if ("text" in step) {
        rec.text[step.text] = (await tab.eval<string>("document.body ? document.body.innerText : ''").catch(() => "")).slice(0, 2000);
      }
    } catch (err) {
      rec.log.push(`step failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (!scenario.noScript) {
    rec.nanDraw = await tab
      .eval<Evidence["scenarios"][number]["nanDraw"]>("window.__gradeNaN ? JSON.parse(JSON.stringify(window.__gradeNaN)) : null", 3000)
      .catch(() => null);
  }

  for (const e of tab.events) {
    if (e.method === "Runtime.exceptionThrown") {
      const d = e.params.exceptionDetails as { exception?: { description?: string }; text?: string };
      ev.consoleErrors.push(`[${scenario.name}] ${(d.exception?.description ?? d.text ?? "").split("\n")[0]}`);
    } else if (e.method === "Runtime.consoleAPICalled" && e.params.type === "error") {
      const args = (e.params.args as { value?: unknown; description?: string }[]) ?? [];
      ev.consoleErrors.push(`[${scenario.name}] console.error ${args.map((a) => a.value ?? a.description).join(" ").slice(0, 200)}`);
    }
  }
  ev.scenarios.push(rec);
}

// ─── Main ──────────────────────────────────────────────────────────────────

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const challenge = await prisma.challenge.findUnique({ where: { slug: args.slug } });
  if (!challenge) throw new Error(`no challenge ${args.slug}`);

  const runs = await prisma.run.findMany({
    where: {
      challengeId: challenge.id,
      status: "completed",
      ...(args.session ? { arenaSessionId: args.session } : {}),
      ...(args.models ? { model: { in: args.models } } : {}),
    },
    orderBy: { createdAt: "desc" },
    include: { turns: { orderBy: { turnNumber: "desc" }, take: 1 }, challengeVersion: true },
  });
  // Newest answer per model.
  const byModel = new Map<string, (typeof runs)[number]>();
  for (const r of runs) if (!byModel.has(r.model)) byModel.set(r.model, r);
  if (byModel.size === 0) throw new Error("no completed runs match");
  if (!args.models && !args.session && byModel.size > 8) {
    console.warn(`${byModel.size} models — this will take a while. Narrow it with --models or --session.`);
  }

  const outDir = path.join(OUT_ROOT, args.slug);
  fs.mkdirSync(outDir, { recursive: true });
  let chrome = await launchChrome();
  let tab = await Tab.open(chrome.port, true);
  let helper: Tab | null = null;
  const captured: { dir: string; ev: Evidence }[] = [];
  const sheetRows: { label: string; shots: string[] }[] = [];
  const index: Record<string, unknown>[] = [];

  try {
    for (const [model, run] of byModel) {
      const response = run.turns[0]?.response ?? "";
      const dir = path.join(outDir, safeName(model));
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      const pages = extractHtmlDocuments(response);
      const page = pages[pages.length - 1];
      const bytes = page ? Buffer.byteLength(page, "utf8") : 0;
      fs.writeFileSync(
        path.join(dir, "answer.md"),
        response.replace(/```(?:html|xhtml)\s*\n[\s\S]*?```/gi, `[page: ${bytes} bytes, see page.html]`)
      );
      const ev: Evidence = { model, runId: run.id, bytes, consoleErrors: [], scenarios: [] };
      const head = `${model}  ${run.totalOutputTokens} tok  v${run.challengeVersion ? `${run.challengeVersion.majorVersion}.${run.challengeVersion.minorVersion}` : "?"}`;
      if (!page) {
        console.log(`✗ ${head}: no HTML document in the answer`);
        fs.writeFileSync(path.join(dir, "evidence.json"), JSON.stringify({ ...ev, error: "no HTML document in the answer" }, null, 2));
        index.push({ model, runId: run.id, error: "no page" });
        continue;
      }
      const pageFile = path.join(dir, "page.html");
      // BOM: a file:// page without a charset tag is read as Windows-1252, which
      // turns every "·" and "—" in the model's HUD into mojibake. The Arena serves
      // the same file as UTF-8.
      fs.writeFileSync(pageFile, "﻿" + page);
      ev.syntaxErrors = syntaxCheck(page, dir);
      const probe = [...probeFor(args.slug, response), ...standardScenarios()];
      const shotIndex = { n: 0 };
      const started = Date.now();
      try {
        for (const scenario of probe) {
          await runScenario(tab, pageFile, dir, scenario, shotIndex, ev);
        }
      } catch (err) {
        // The page hung the browser (or the probe could not drive it). That is a
        // finding about the page, recorded as such, and the next model gets a
        // fresh Chrome: the wedged renderer would hang every later call too.
        const message = err instanceof Error ? err.message : String(err);
        const error = `page hung or could not be driven after ${Math.round((Date.now() - started) / 1000)}s: ${message}`;
        fs.writeFileSync(path.join(dir, "evidence.json"), JSON.stringify({ ...ev, error }, null, 2));
        index.push({ model, runId: run.id, bytes, error });
        console.log(`✗ ${head}: ${error}`);
        tab.close();
        chrome.proc.kill();
        chrome = await launchChrome();
        tab = await Tab.open(chrome.port, true);
        continue;
      }
      fs.writeFileSync(path.join(dir, "evidence.json"), JSON.stringify(ev, null, 2));
      captured.push({ dir, ev });
      const shots = ev.scenarios.flatMap((s) => s.shots.map((x) => path.join(safeName(model), x.file)));
      sheetRows.push({ label: `${model}<br><small>${bytes.toLocaleString("en-US")} bytes</small>`, shots: shots.slice(0, 15) });
      index.push({ model, runId: run.id, bytes, shots: shots.length, errors: ev.consoleErrors.length });
      const nan = ev.scenarios.reduce((n, s) => n + (s.nanDraw?.calls ?? 0), 0);
      console.log(
        `✓ ${head}: ${shots.length} shots, ${ev.consoleErrors.length} errors` +
          (ev.syntaxErrors?.length ? `, ${ev.syntaxErrors.length} SYNTAX` : "") +
          (nan ? `, ${nan} NaN draw calls` : "") +
          `, ${Math.round((Date.now() - started) / 1000)}s`
      );
    }
    // Pixel numbers, now that no page is running.
    await tab.closeTarget();
    helper = await Tab.open(chrome.port);
    for (const { dir, ev } of captured) {
      for (const sc of ev.scenarios) {
        for (const g of sc.framePending ?? []) await frameGrid(helper, dir, g.frames, g.file);
        delete sc.framePending;
        for (const shot of sc.shots) shot.spread = await pixelSpread(helper, path.join(dir, shot.file));
        for (const pair of sc.motionPairs ?? []) {
          sc.motion[pair.label] = await pixelDiff(helper, path.join(dir, pair.a), path.join(dir, pair.b));
          fs.rmSync(path.join(dir, pair.a), { force: true });
        }
        delete sc.motionPairs;
      }
      fs.writeFileSync(path.join(dir, "evidence.json"), JSON.stringify(ev, null, 2));
    }
    if (sheetRows.length) await contactSheet(helper, outDir, sheetRows);
    fs.writeFileSync(path.join(outDir, "index.json"), JSON.stringify({ challenge: args.slug, capturedAt: new Date().toISOString(), runs: index }, null, 2));
    console.log(`\n→ ${path.relative(process.cwd(), outDir)}`);
  } finally {
    tab.close();
    helper?.close();
    chrome.proc.kill();
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
