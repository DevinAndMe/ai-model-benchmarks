// Reading an OpenCode session back out. Pure: no I/O, no database.
//
// Input is what `opencode export <sessionID>` prints (or the same shape
// assembled from its storage folder): { info, messages: [{ info, parts }] }.
// Measured against OpenCode 1.1.x on 2026-10-05:
//
//   - user message info:      { id, role:"user", time:{created}, model:{providerID, modelID} }
//   - assistant message info: { id, role:"assistant", time:{created, completed},
//                               modelID, providerID, cost, tokens:{input, output,
//                               reasoning, cache:{read, write}}, finish, error? }
//   - part types: text, reasoning, tool, step-start, step-finish, patch, file, …
//     A tool part: { tool, state:{ status, input, output, title, error } }.
//
// Everything here reads defensively — a field OpenCode renames shows up as a
// zero or an empty string, never as a crash in the middle of a collect.

export type OcPart = {
  type?: string;
  text?: string;
  synthetic?: boolean;
  tool?: string;
  state?: {
    status?: string;
    input?: unknown;
    output?: unknown;
    title?: string;
    error?: unknown;
  };
};

export type OcMessageInfo = {
  id?: string;
  role?: string;
  time?: { created?: number; completed?: number };
  modelID?: string;
  providerID?: string;
  model?: { providerID?: string; modelID?: string };
  cost?: number;
  tokens?: {
    input?: number;
    output?: number;
    reasoning?: number;
    cache?: { read?: number; write?: number };
  };
  finish?: string;
  error?: unknown;
};

export type OcExport = {
  info?: { id?: string; directory?: string; title?: string; version?: string; time?: { created?: number; updated?: number } };
  messages?: Array<{ info?: OcMessageInfo; parts?: OcPart[] }>;
};

export type ToolUse = {
  tool: string;
  status: string;
  /** One line: the command, the file, the pattern — whatever says what it did. */
  summary: string;
  output: string;
  error: string;
};

export type Exchange = {
  /** 1-based; exchange 1 is the task, every later one is operator steering. */
  index: number;
  userText: string;
  assistantText: string;
  tools: ToolUse[];
  /** Errors the harness recorded on the agent's messages (provider failures, aborts). */
  errors: string[];
  startedAt: number | null;
  endedAt: number | null;
  costUsd: number;
  outputTokens: number;
};

export type SessionDigest = {
  sessionIds: string[];
  exchanges: Exchange[];
  modelsSeen: string[];
  assistantMessages: number;
  toolCalls: number;
  toolsByName: Record<string, number>;
  toolErrors: number;
  tokens: { input: number; output: number; reasoning: number; cacheRead: number; cacheWrite: number };
  costUsd: number;
  firstAt: number | null;
  lastAt: number | null;
  activeMs: number;
  errors: string[];
};

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

function asText(v: unknown): string {
  if (typeof v === "string") return v;
  if (v === null || v === undefined) return "";
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

function oneLine(s: string, max: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** The part of a tool's input that says what it did. */
function toolSummary(tool: string, input: unknown, title: string | undefined): string {
  const i = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const pick =
    i.command ?? i.filePath ?? i.path ?? i.pattern ?? i.url ?? i.query ?? i.description ?? title;
  return oneLine(pick !== undefined ? asText(pick) : asText(input), 240) || tool;
}

/**
 * Fold one or more exported sessions (in chronological order) into exchanges
 * and totals. Several sessions happen when the operator quit and restarted;
 * they are one piece of work, so they are one digest.
 */
export function digestSessions(exports: OcExport[], opts: { rootDir?: string } = {}): SessionDigest {
  // Paths inside the model's folder are written relative to it: shorter for the
  // judge, and a published transcript does not carry this machine's layout.
  const rel = opts.rootDir ? relativizer(opts.rootDir) : (s: string) => s;
  const d: SessionDigest = {
    sessionIds: [],
    exchanges: [],
    modelsSeen: [],
    assistantMessages: 0,
    toolCalls: 0,
    toolsByName: {},
    toolErrors: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
    costUsd: 0,
    firstAt: null,
    lastAt: null,
    activeMs: 0,
    errors: [],
  };
  const models = new Set<string>();
  let current: Exchange | null = null;

  const touch = (t: number | undefined) => {
    if (!t) return;
    if (d.firstAt === null || t < d.firstAt) d.firstAt = t;
    if (d.lastAt === null || t > d.lastAt) d.lastAt = t;
  };

  for (const exp of exports) {
    if (exp.info?.id) d.sessionIds.push(exp.info.id);
    for (const msg of exp.messages ?? []) {
      const info = msg.info ?? {};
      const parts = msg.parts ?? [];
      touch(info.time?.created);
      touch(info.time?.completed);

      if (info.role === "user") {
        const text = parts
          .filter((p) => p.type === "text" && !p.synthetic && typeof p.text === "string")
          .map((p) => p.text!.trim())
          .filter(Boolean)
          .join("\n\n");
        current = {
          index: d.exchanges.length + 1,
          userText: text,
          assistantText: "",
          tools: [],
          errors: [],
          startedAt: info.time?.created ?? null,
          endedAt: info.time?.created ?? null,
          costUsd: 0,
          outputTokens: 0,
        };
        d.exchanges.push(current);
        continue;
      }
      if (info.role !== "assistant") continue;

      // An assistant message with no user message before it (a resumed session
      // whose first message was cut) still belongs somewhere.
      if (!current) {
        current = {
          index: d.exchanges.length + 1,
          userText: "",
          assistantText: "",
          tools: [],
          errors: [],
          startedAt: info.time?.created ?? null,
          endedAt: null,
          costUsd: 0,
          outputTokens: 0,
        };
        d.exchanges.push(current);
      }

      d.assistantMessages++;
      const provider = info.providerID ?? info.model?.providerID;
      const model = info.modelID ?? info.model?.modelID;
      if (model) models.add(provider ? `${provider}/${model}` : model);
      const cost = num(info.cost);
      d.costUsd += cost;
      current.costUsd += cost;
      d.tokens.input += num(info.tokens?.input);
      d.tokens.output += num(info.tokens?.output);
      d.tokens.reasoning += num(info.tokens?.reasoning);
      d.tokens.cacheRead += num(info.tokens?.cache?.read);
      d.tokens.cacheWrite += num(info.tokens?.cache?.write);
      current.outputTokens += num(info.tokens?.output);
      if (info.time?.created && info.time?.completed) {
        d.activeMs += Math.max(0, info.time.completed - info.time.created);
      }
      current.endedAt = info.time?.completed ?? info.time?.created ?? current.endedAt;
      if (info.error) {
        // OpenCode wraps provider failures as { name, data: { message, … } };
        // the message is the useful part, the response headers are not.
        const err = info.error as { name?: unknown; message?: unknown; data?: { message?: unknown } };
        const message = err?.data?.message ?? err?.message;
        const e = oneLine(
          typeof message === "string" ? `${typeof err.name === "string" ? `${err.name}: ` : ""}${message}` : asText(info.error),
          300
        );
        d.errors.push(e);
        current.errors.push(e);
      }

      for (const part of parts) {
        if (part.type === "text" && typeof part.text === "string" && !part.synthetic) {
          const t = part.text.trim();
          if (t) current.assistantText += (current.assistantText ? "\n\n" : "") + t;
        } else if (part.type === "tool") {
          const tool = part.tool ?? "tool";
          const status = part.state?.status ?? "unknown";
          const error = asText(part.state?.error);
          d.toolCalls++;
          d.toolsByName[tool] = (d.toolsByName[tool] ?? 0) + 1;
          if (status === "error" || error) d.toolErrors++;
          current.tools.push({
            tool,
            status,
            summary: rel(toolSummary(tool, part.state?.input, part.state?.title)),
            output: rel(asText(part.state?.output)),
            error: rel(error),
          });
        }
      }
    }
  }

  d.modelsSeen = [...models].sort();
  return d;
}

/**
 * Replace `rootDir` (either slash style, any case) and the separator after it
 * with "./". Whole folder names only: `…\gpt` leaves `…\gpt-other` alone.
 * Scans a slash-flattened lowercase copy, which has the same length as the
 * original, so its indexes address the original string.
 */
export function relativizer(rootDir: string): (s: string) => string {
  const root = rootDir.replace(/[\\/]+$/, "").replace(/\\/g, "/").toLowerCase();
  return (s) => {
    const flat = s.replace(/\\/g, "/").toLowerCase();
    let out = "";
    let i = 0;
    for (;;) {
      const j = flat.indexOf(root, i);
      if (j === -1) return out + s.slice(i);
      const end = j + root.length;
      const after = flat[end];
      if (after !== undefined && /[\w.-]/.test(after)) {
        out += s.slice(i, end);
        i = end;
        continue;
      }
      out += s.slice(i, j) + "./";
      i = after === "/" ? end + 1 : end;
    }
  };
}

/** Does "provider/model" from the session match what the plan launched ("provider/model")? */
export function modelMatches(seen: string, launched: string): boolean {
  return seen.toLowerCase() === launched.toLowerCase();
}

const clip = (s: string, max: number) =>
  s.length > max ? `${s.slice(0, max)}\n… [${s.length - max} more characters]` : s;

/** Full human-readable transcript, for the run page and for reading by hand. */
export function renderTranscript(d: SessionDigest, opts: { toolOutputChars?: number } = {}): string {
  const toolChars = opts.toolOutputChars ?? 2000;
  const out: string[] = [];
  for (const ex of d.exchanges) {
    out.push(`## ${ex.index === 1 ? "Task" : `Operator message ${ex.index - 1}`}`);
    out.push("");
    out.push(ex.userText || "_(no text)_");
    out.push("");
    out.push(`### Agent`);
    out.push("");
    for (const t of ex.tools) {
      out.push(`- \`${t.tool}\` ${t.summary}${t.status !== "completed" ? ` — **${t.status}**` : ""}`);
      const body = t.error || t.output;
      if (body && toolChars > 0) {
        out.push("");
        out.push("  ```");
        out.push(
          clip(body, toolChars)
            .split("\n")
            .map((l) => `  ${l}`)
            .join("\n")
        );
        out.push("  ```");
      }
    }
    if (ex.tools.length) out.push("");
    for (const e of ex.errors) out.push(`> **Harness error:** ${e}`, "");
    out.push(ex.assistantText || "_(no text reply)_");
    out.push("");
  }
  return out.join("\n");
}

/**
 * The transcript as the judge sees it: every operator message and every agent
 * reply in full, every tool call as one line, tool output only where it failed.
 * When that is still over budget, the middle of the longest replies is elided
 * and the elision says so — the judge is told it is reading a cut.
 */
export function condensedTranscript(d: SessionDigest, maxChars: number): { text: string; cut: boolean } {
  const render = (replyMax: number, toolLines: boolean) => {
    const out: string[] = [];
    for (const ex of d.exchanges) {
      out.push(`=== ${ex.index === 1 ? "TASK (operator)" : `OPERATOR MESSAGE ${ex.index - 1}`} ===`);
      out.push(ex.userText || "(no text)");
      out.push(`=== AGENT (${ex.tools.length} tool calls) ===`);
      if (toolLines) {
        for (const t of ex.tools) {
          const failed = t.status === "error" || t.error;
          out.push(`[${t.tool}] ${t.summary}${failed ? ` → FAILED: ${oneLine(t.error || t.output, 300)}` : ""}`);
        }
      }
      for (const e of ex.errors) out.push(`[HARNESS ERROR] ${e}`);
      const reply = ex.assistantText || "(no text reply)";
      out.push(
        reply.length > replyMax
          ? `${reply.slice(0, replyMax / 2)}\n[… ${reply.length - replyMax} characters cut …]\n${reply.slice(-replyMax / 2)}`
          : reply
      );
    }
    return out.join("\n");
  };

  for (const [replyMax, toolLines] of [
    [Infinity, true],
    [6000, true],
    [2500, true],
    [2500, false],
    [1000, false],
  ] as const) {
    const text = render(replyMax, toolLines);
    if (text.length <= maxChars) return { text, cut: replyMax !== Infinity || !toolLines };
  }
  const text = render(1000, false);
  return {
    text: `${text.slice(0, maxChars / 2)}\n[… ${text.length - maxChars} characters cut from the middle of the session …]\n${text.slice(-maxChars / 2)}`,
    cut: true,
  };
}

/** Whitespace-normalized haystack for checking the judge's quotes. */
export function quoteHaystack(d: SessionDigest): string {
  const parts: string[] = [];
  for (const ex of d.exchanges) {
    parts.push(ex.userText, ex.assistantText);
    for (const t of ex.tools) parts.push(t.summary, t.output, t.error);
  }
  return normalizeForQuote(parts.join("\n"));
}

export function normalizeForQuote(s: string): string {
  return s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}
