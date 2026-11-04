// Compile a model's Tailwind with the real v4 compiler, render it in headless
// Chrome and measure the result. Measuring keeps the grading fair: flexbox and grid
// answers that produce the same layout pass alike.
//
// Answers are not trusted. Script, style and link tags, inline styles and event
// handlers fail on sight, the page has no network, and JavaScript is off.

import fs from "fs";
import os from "os";
import path from "path";
import { spawn, type ChildProcess } from "child_process";
import { createRequire } from "module";
import { compile } from "tailwindcss";
import { extractCode } from "./extract";
import type { PartVerdict, TailwindCheck, TailwindPart } from "./types";

const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const DEFAULT_WIDTH = 1280;
const DEFAULT_HEIGHT = 800;
const SETTLE_MS = 450;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const require_ = createRequire(path.resolve("package.json"));

// ─── Tailwind ───────────────────────────────────────────────────────────────

async function compileCss(html: string): Promise<string> {
  const candidates = [...html.matchAll(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].flatMap((m) =>
    (m[1] ?? m[2]).split(/\s+/).filter(Boolean)
  );
  const root = path.dirname(require_.resolve("tailwindcss/package.json"));
  const compiler = await compile('@import "tailwindcss";', {
    base: root,
    loadStylesheet: async (id: string, base: string) => {
      const file = id === "tailwindcss"
        ? path.join(root, "index.css")
        : id.startsWith("./")
          ? path.resolve(base, id)
          : require_.resolve(id);
      return { path: file, base: path.dirname(file), content: fs.readFileSync(file, "utf8") };
    },
  });
  return compiler.build(candidates);
}

// ─── Chrome ─────────────────────────────────────────────────────────────────

export class Browser {
  private id = 0;
  private wasDark = false;
  private pending = new Map<number, (m: { result?: unknown; error?: { message: string } }) => void>();
  private constructor(private proc: ChildProcess, private ws: WebSocket, private profile: string) {
    ws.addEventListener("message", (e) => {
      const msg = JSON.parse(String(e.data));
      if (msg.id && this.pending.has(msg.id)) {
        this.pending.get(msg.id)!(msg);
        this.pending.delete(msg.id);
      }
    });
  }

  static async launch(): Promise<Browser> {
    const port = 9800 + Math.floor(Math.random() * 150);
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), "composite-chrome-"));
    const proc = spawn(
      CHROME,
      ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "about:blank"],
      { stdio: "ignore" }
    );
    for (let i = 0; i < 100; i++) {
      await sleep(200);
      try {
        const targets = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
        const page = targets.find((t) => t.type === "page");
        if (!page) continue;
        const ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((r) => ws.addEventListener("open", r));
        const browser = new Browser(proc, ws, profile);
        await browser.send("Page.enable");
        await browser.send("Runtime.enable");
        await browser.send("Network.enable");
        await browser.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
        await browser.send("Emulation.setScriptExecutionDisabled", { value: true });
        return browser;
      } catch {
        // not up yet
      }
    }
    proc.kill();
    throw new Error("Chrome did not start");
  }

  send<T = Record<string, unknown>>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    return new Promise((resolve, reject) => {
      const n = ++this.id;
      const timer = setTimeout(() => {
        this.pending.delete(n);
        reject(new Error(`${method} timed out`));
      }, 20000);
      this.pending.set(n, (msg) => {
        clearTimeout(timer);
        if (msg.error) reject(new Error(`${method}: ${msg.error.message}`));
        else resolve(msg.result as T);
      });
      this.ws.send(JSON.stringify({ id: n, method, params }));
    });
  }

  close() {
    this.ws.close();
    this.proc.kill();
    setTimeout(() => fs.rmSync(this.profile, { recursive: true, force: true, maxRetries: 3 }), 500).unref();
  }

  async load(html: string) {
    await this.send("Page.navigate", { url: "about:blank" });
    const { frameTree } = await this.send<{ frameTree: { frame: { id: string } } }>("Page.getFrameTree");
    await this.send("Page.setDocumentContent", { frameId: frameTree.frame.id, html });
  }

  async evalBool(expr: string): Promise<{ value: boolean; error: string | null }> {
    const expression = `(() => {
      const q = (s) => { const e = document.querySelector(s); if (!e) throw new Error('missing ' + s); return e; };
      const r = (s) => q(s).getBoundingClientRect();
      const cs = (s) => getComputedStyle(q(s));
      const near = (a, b, t = 1) => Math.abs(a - b) <= t;
      return !!(${expr});
    })()`;
    const res = await this.send<{ result: { value: boolean }; exceptionDetails?: { exception?: { description?: string }; text: string } }>(
      "Runtime.evaluate",
      { expression, returnByValue: true }
    );
    if (res.exceptionDetails) {
      const description = res.exceptionDetails.exception?.description ?? res.exceptionDetails.text;
      return { value: false, error: description.split("\n")[0] };
    }
    return { value: res.result.value, error: null };
  }

  async prepare(check: TailwindCheck) {
    await this.send("Emulation.setDeviceMetricsOverride", {
      width: check.width ?? DEFAULT_WIDTH,
      height: check.height ?? DEFAULT_HEIGHT,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await this.send("Emulation.setEmulatedMedia", {
      features: [
        { name: "prefers-color-scheme", value: check.dark ? "dark" : "light" },
        { name: "hover", value: "hover" },
        { name: "pointer", value: "fine" },
      ],
    });
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 });
    await this.evalBool(`(window.scrollTo(0, ${check.scrollY ?? 0}), true)`);
    if (check.hover) {
      const point = await this.send<{ result: { value: { x: number; y: number } | null } }>("Runtime.evaluate", {
        expression: `(() => { const e = document.querySelector(${JSON.stringify(check.hover)}); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`,
        returnByValue: true,
      });
      if (point.result.value) {
        await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point.result.value });
      }
    }
    // Long enough for a transition an answer may reasonably add. A color change
    // comes from a hover or from the emulated color scheme; layout measures at once.
    if (check.hover || check.dark || this.wasDark) await sleep(SETTLE_MS);
    this.wasDark = !!check.dark;
  }
}

// ─── Grading ────────────────────────────────────────────────────────────────

const FORBIDDEN: [RegExp, string][] = [
  [/<script\b/i, "script tag"],
  [/<style\b/i, "style tag"],
  [/<link\b/i, "link tag"],
  [/\sstyle\s*=/i, "style attribute"],
  [/\son[a-z]+\s*=/i, "event handler"],
  [/<(iframe|object|embed|meta|base)\b/i, "forbidden tag"],
];

export async function gradeTailwind(browser: Browser, part: TailwindPart, response: string): Promise<PartVerdict> {
  const code = extractCode(response, "html", 'id="');
  if (!code) return { pass: false, reason: "empty answer" };
  for (const [pattern, what] of FORBIDDEN) {
    if (pattern.test(code)) return { pass: false, reason: `uses a ${what}` };
  }

  const css = await compileCss(code);
  await browser.load(`<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>${code}</body></html>`);

  const failed: string[] = [];
  for (const check of part.checks) {
    await browser.prepare(check);
    const { value, error } = await browser.evalBool(check.expr);
    if (!value) failed.push(error ? `${check.label} (${error})` : check.label);
  }
  return failed.length
    ? { pass: false, reason: `${failed.length} of ${part.checks.length} checks failed: ${failed.join("; ").slice(0, 180)}` }
    : { pass: true, reason: "" };
}
