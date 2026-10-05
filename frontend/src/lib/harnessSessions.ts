// Reading a vendor CLI's session back out: Claude Code, Codex, Gemini CLI.
// Same output as lib/opencodeSession.ts (a SessionDigest), so everything after
// collect — transcript, judge, ingest — does not care which tool ran.
//
// Each reader looks in that tool's settings folder (the shared harness home,
// see harnessHome in lib/agentRuns.ts) and keeps only sessions whose working
// directory is the model's folder and that started after the folder was made.
// Formats as measured on 2026-10-05 against Claude Code 2.1.289, Codex CLI
// 0.153.4 and Gemini CLI 0.33.0; every field is read defensively, so a renamed
// one shows up as a zero or a missing line rather than a crash.
//
//   Claude Code  <CLAUDE_CONFIG_DIR>/projects/<path-slug>/<session>.jsonl
//                one JSON object per line; `cwd` on most lines; operator
//                messages are `user` lines with origin.kind "human"; tool results
//                come back as `user` lines with tool_result blocks; one assistant
//                message can span several lines sharing message.id (usage repeats
//                on each, so it is counted once per id); subagent lines carry
//                isSidechain: true.
//   Codex        <CODEX_HOME>/sessions/YYYY/MM/DD/rollout-*.jsonl
//                session_meta.payload.cwd; event_msg item_completed items
//                (UserMessage, AgentMessage, CommandExecution, FileChange,
//                McpToolCall); turn_context.payload.model; the last
//                event_msg token_count holds the session's running totals.
//   Gemini CLI   <GEMINI_CLI_HOME>/.gemini/tmp/<project>/chats/session-*.json
//                no cwd in the file: <project> is either the slug projects.json
//                maps the folder to, or sha256 of the folder path.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

import { relativizer, type Exchange, type SessionDigest, type ToolUse } from "@/lib/opencodeSession";

// ─── Building a digest ──────────────────────────────────────────────────────

const oneLine = (s: string, max: number) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
const asText = (v: unknown): string =>
  typeof v === "string" ? v : v === null || v === undefined ? "" : (() => {
    try {
      return JSON.stringify(v);
    } catch {
      return String(v);
    }
  })();
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const ms = (t: unknown) => {
  const n = typeof t === "string" ? Date.parse(t) : typeof t === "number" ? t : NaN;
  return Number.isFinite(n) ? n : null;
};

class DigestBuilder {
  d: SessionDigest = {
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
  private current: Exchange | null = null;
  private models = new Set<string>();
  private rel: (s: string) => string;

  constructor(rootDir: string) {
    this.rel = relativizer(rootDir);
  }

  touch(t: number | null) {
    if (t === null) return;
    if (this.d.firstAt === null || t < this.d.firstAt) this.d.firstAt = t;
    if (this.d.lastAt === null || t > this.d.lastAt) this.d.lastAt = t;
    if (this.current) this.current.endedAt = Math.max(this.current.endedAt ?? t, t);
  }

  user(text: string, t: number | null) {
    this.current = {
      index: this.d.exchanges.length + 1,
      userText: text.trim(),
      assistantText: "",
      tools: [],
      errors: [],
      startedAt: t,
      endedAt: t,
      costUsd: 0,
      outputTokens: 0,
    };
    this.d.exchanges.push(this.current);
    this.touch(t);
  }

  private ensure(t: number | null): Exchange {
    if (!this.current) this.user("", t);
    return this.current!;
  }

  assistant(text: string, t: number | null) {
    const ex = this.ensure(t);
    const s = text.trim();
    if (s) ex.assistantText += (ex.assistantText ? "\n\n" : "") + s;
    this.d.assistantMessages++;
    this.touch(t);
  }

  tool(tool: ToolUse, t: number | null, opts: { countOnly?: boolean } = {}) {
    this.d.toolCalls++;
    this.d.toolsByName[tool.tool] = (this.d.toolsByName[tool.tool] ?? 0) + 1;
    if (tool.status === "error" || tool.error) this.d.toolErrors++;
    if (opts.countOnly) return;
    this.ensure(t).tools.push({
      ...tool,
      summary: this.rel(oneLine(tool.summary, 240)),
      output: this.rel(tool.output),
      error: this.rel(tool.error),
    });
    this.touch(t);
  }

  usage(u: Partial<SessionDigest["tokens"]>, outputForExchange = true) {
    this.d.tokens.input += num(u.input);
    this.d.tokens.output += num(u.output);
    this.d.tokens.reasoning += num(u.reasoning);
    this.d.tokens.cacheRead += num(u.cacheRead);
    this.d.tokens.cacheWrite += num(u.cacheWrite);
    if (outputForExchange && this.current) this.current.outputTokens += num(u.output);
  }

  model(m: unknown) {
    if (typeof m === "string" && m && !m.startsWith("<")) this.models.add(m);
  }

  error(e: string, t: number | null) {
    const msg = oneLine(e, 300);
    this.d.errors.push(msg);
    this.ensure(t).errors.push(msg);
  }

  finish(): SessionDigest {
    this.d.modelsSeen = [...this.models].sort();
    return this.d;
  }
}

const samePath = (a: string, b: string) =>
  path.resolve(a).toLowerCase().replace(/[\\/]+$/, "") === path.resolve(b).toLowerCase().replace(/[\\/]+$/, "");

function filesUnder(dir: string, test: (name: string) => boolean, depth = 4): string[] {
  if (!fs.existsSync(dir) || depth < 0) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(p, test, depth - 1));
    else if (test(entry.name)) out.push(p);
  }
  return out;
}

function jsonl(file: string): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line) as Record<string, unknown>);
    } catch {
      // a half-written last line while the tool is still running
    }
  }
  return out;
}

export type HarnessRead = { digest: SessionDigest; files: string[]; ignoredOlder: number };

// ─── Claude Code ────────────────────────────────────────────────────────────

type CcBlock = { type?: string; text?: string; id?: string; name?: string; input?: unknown; tool_use_id?: string; content?: unknown; is_error?: boolean };

export function readClaudeCode(home: string, dir: string, sinceMs: number): HarnessRead {
  const files = filesUnder(path.join(home, "projects"), (n) => n.endsWith(".jsonl"));
  const sessions: Array<{ file: string; start: number; lines: Array<Record<string, unknown>> }> = [];
  let ignoredOlder = 0;
  for (const file of files) {
    const lines = jsonl(file);
    const withCwd = lines.find((l) => typeof l.cwd === "string");
    if (!withCwd || !samePath(withCwd.cwd as string, dir)) continue;
    const start = lines.map((l) => ms(l.timestamp)).find((t) => t !== null) ?? 0;
    if (start < sinceMs) {
      ignoredOlder++;
      continue;
    }
    sessions.push({ file, start, lines });
  }
  sessions.sort((a, b) => a.start - b.start);

  const b = new DigestBuilder(dir);
  for (const s of sessions) {
    b.d.sessionIds.push(path.basename(s.file, ".jsonl"));
    const pending = new Map<string, ToolUse & { at: number | null; side: boolean }>();
    const seenUsage = new Set<string>();
    const flush = (id: string) => {
      const t = pending.get(id);
      if (!t) return;
      pending.delete(id);
      b.tool(t, t.at, { countOnly: t.side });
    };

    for (const l of s.lines) {
      const t = ms(l.timestamp);
      const side = l.isSidechain === true;
      if (l.type === "system" && l.subtype === "turn_duration") b.d.activeMs += num(l.durationMs);
      const msg = l.message as { role?: string; content?: unknown; model?: string; id?: string; usage?: Record<string, unknown> } | undefined;
      if (!msg) continue;

      if (l.type === "user") {
        const blocks: CcBlock[] = typeof msg.content === "string" ? [{ type: "text", text: msg.content }] : Array.isArray(msg.content) ? (msg.content as CcBlock[]) : [];
        for (const blk of blocks) {
          if (blk.type === "tool_result" && blk.tool_use_id) {
            const p = pending.get(blk.tool_use_id);
            if (p) {
              const out = Array.isArray(blk.content)
                ? (blk.content as CcBlock[]).map((c) => c.text ?? "").join("\n")
                : asText(blk.content);
              if (blk.is_error) {
                p.status = "error";
                p.error = out;
              } else p.output = out;
              flush(blk.tool_use_id);
            }
          }
        }
        if (side || l.isMeta === true) continue;
        const origin = (l.origin as { kind?: string } | undefined)?.kind;
        const text = blocks.filter((x) => x.type === "text").map((x) => x.text ?? "").join("\n").trim();
        if (!text) continue;
        // Slash commands and their echoed output are the operator driving the
        // tool, not talking to the model; recorded as a line, not a turn.
        if (/^<(command-|local-command)/.test(text)) {
          const name = /<command-name>([^<]*)<\/command-name>/.exec(text)?.[1];
          if (name) b.tool({ tool: "slash-command", status: "completed", summary: name, output: "", error: "" }, t);
          continue;
        }
        if (origin === undefined || origin === "human") b.user(text, t);
        continue;
      }

      if (l.type === "assistant") {
        b.model(msg.model);
        if (msg.id && msg.usage && !seenUsage.has(msg.id)) {
          seenUsage.add(msg.id);
          const u = msg.usage;
          b.usage(
            {
              input: num(u.input_tokens),
              output: num(u.output_tokens),
              reasoning: num((u.output_tokens_details as Record<string, unknown> | undefined)?.thinking_tokens),
              cacheRead: num(u.cache_read_input_tokens),
              cacheWrite: num(u.cache_creation_input_tokens),
            },
            !side
          );
        }
        const blocks = Array.isArray(msg.content) ? (msg.content as CcBlock[]) : [];
        const text = blocks.filter((x) => x.type === "text").map((x) => x.text ?? "").join("\n");
        if (!side && text.trim()) b.assistant(text, t);
        for (const blk of blocks) {
          if (blk.type !== "tool_use" || !blk.id) continue;
          const input = (blk.input ?? {}) as Record<string, unknown>;
          const summary = asText(input.command ?? input.file_path ?? input.path ?? input.pattern ?? input.url ?? input.description ?? input);
          pending.set(blk.id, { tool: blk.name ?? "tool", status: "completed", summary, output: "", error: "", at: t, side });
        }
      }
    }
    for (const id of [...pending.keys()]) flush(id);
  }
  return { digest: b.finish(), files: sessions.map((s) => s.file), ignoredOlder };
}

// ─── Codex ──────────────────────────────────────────────────────────────────

type CodexItem = {
  type?: string;
  content?: Array<{ type?: string; text?: string }>;
  command?: string[] | string;
  parsed_cmd?: Array<{ cmd?: string }>;
  status?: string;
  stdout?: string;
  stderr?: string;
  aggregated_output?: string;
  exit_code?: number;
  changes?: Record<string, { type?: string }>;
  server?: string;
  tool?: string;
  arguments?: { title?: string };
  result?: unknown;
};

/** Codex injects its own context as user-role messages; these are not the operator. */
const CODEX_INJECTED = /^(# AGENTS\.md instructions|<environment_context>|<user_instructions>|<app-context>|<permissions)/;

export function readCodex(home: string, dir: string, sinceMs: number): HarnessRead {
  const files = filesUnder(path.join(home, "sessions"), (n) => n.startsWith("rollout-") && n.endsWith(".jsonl"));
  const sessions: Array<{ file: string; start: number; lines: Array<Record<string, unknown>> }> = [];
  let ignoredOlder = 0;
  for (const file of files) {
    const lines = jsonl(file);
    const meta = lines.find((l) => l.type === "session_meta")?.payload as { cwd?: string; timestamp?: string } | undefined;
    if (!meta?.cwd || !samePath(meta.cwd, dir)) continue;
    const start = ms(meta.timestamp) ?? ms(lines[0]?.timestamp) ?? 0;
    if (start < sinceMs) {
      ignoredOlder++;
      continue;
    }
    sessions.push({ file, start, lines });
  }
  sessions.sort((a, b) => a.start - b.start);

  const b = new DigestBuilder(dir);
  for (const s of sessions) {
    b.d.sessionIds.push(path.basename(s.file, ".jsonl"));
    let totals: Record<string, unknown> | null = null;
    let taskStart: number | null = null;
    const hasItems = s.lines.some((l) => (l.payload as { type?: string } | undefined)?.type === "item_completed");

    for (const l of s.lines) {
      const t = ms(l.timestamp);
      const p = (l.payload ?? {}) as Record<string, unknown>;
      if (l.type === "turn_context") b.model(p.model);
      if (l.type === "event_msg" && p.type === "token_count") {
        const info = p.info as { total_token_usage?: Record<string, unknown> } | null;
        if (info?.total_token_usage) totals = info.total_token_usage;
      }
      if (l.type === "event_msg" && p.type === "task_started") taskStart = t;
      if (l.type === "event_msg" && p.type === "task_complete" && taskStart !== null && t !== null) {
        b.d.activeMs += t - taskStart;
        taskStart = null;
      }
      if (l.type === "event_msg" && p.type === "error") b.error(asText(p.message ?? p), t);

      if (hasItems) {
        if (l.type !== "event_msg" || p.type !== "item_completed") continue;
        const item = (p.item ?? {}) as CodexItem;
        const text = (item.content ?? []).map((c) => c.text ?? "").join("\n");
        switch (item.type) {
          case "UserMessage":
            if (!CODEX_INJECTED.test(text.trim())) b.user(text, t);
            break;
          case "AgentMessage":
            b.assistant(text, t);
            break;
          case "CommandExecution": {
            const cmd = item.parsed_cmd?.[0]?.cmd ?? (Array.isArray(item.command) ? item.command[item.command.length - 1] : item.command) ?? "";
            const failed = item.status === "failed" || (typeof item.exit_code === "number" && item.exit_code !== 0);
            b.tool(
              {
                tool: "shell",
                status: failed ? "error" : "completed",
                summary: cmd,
                output: item.aggregated_output ?? item.stdout ?? "",
                error: failed ? (item.stderr || `exit ${item.exit_code ?? "?"}`) : "",
              },
              t
            );
            break;
          }
          case "FileChange":
            for (const [file, change] of Object.entries(item.changes ?? {})) {
              b.tool({ tool: "edit", status: item.status === "failed" ? "error" : "completed", summary: `${change.type ?? "change"} ${file}`, output: "", error: "" }, t);
            }
            break;
          case "McpToolCall":
            b.tool(
              {
                tool: `${item.server ?? "mcp"}.${item.tool ?? "tool"}`,
                status: item.status === "failed" ? "error" : "completed",
                summary: item.arguments?.title ?? item.tool ?? "",
                output: asText(item.result).slice(0, 4000),
                error: "",
              },
              t
            );
            break;
        }
        continue;
      }

      // Older rollouts without item_completed: the raw model-API items.
      if (l.type !== "response_item") continue;
      if (p.type === "message") {
        const text = ((p.content ?? []) as Array<{ text?: string }>).map((c) => c.text ?? "").join("\n");
        if (p.role === "user" && !CODEX_INJECTED.test(text.trim())) b.user(text, t);
        else if (p.role === "assistant") b.assistant(text, t);
      } else if (p.type === "function_call" || p.type === "custom_tool_call") {
        b.tool({ tool: asText(p.name), status: "completed", summary: asText(p.arguments ?? p.input), output: "", error: "" }, t);
      }
    }
    if (totals) {
      const cached = num(totals.cached_input_tokens);
      b.usage(
        {
          input: Math.max(0, num(totals.input_tokens) - cached),
          output: num(totals.output_tokens),
          reasoning: num(totals.reasoning_output_tokens),
          cacheRead: cached,
          cacheWrite: num(totals.cache_write_input_tokens),
        },
        false
      );
    }
  }
  return { digest: b.finish(), files: sessions.map((s) => s.file), ignoredOlder };
}

// ─── Gemini CLI ─────────────────────────────────────────────────────────────

type GeminiMessage = {
  type?: string;
  timestamp?: string;
  content?: unknown;
  model?: string;
  tokens?: Record<string, unknown>;
  toolCalls?: Array<{ name?: string; args?: Record<string, unknown>; status?: string; result?: unknown; resultDisplay?: unknown }>;
};

export function readGeminiCli(home: string, dir: string, sinceMs: number): HarnessRead {
  const base = path.join(home, ".gemini");
  const candidates = new Set<string>();
  try {
    const projects = JSON.parse(fs.readFileSync(path.join(base, "projects.json"), "utf8")) as { projects?: Record<string, string> };
    for (const [p, slug] of Object.entries(projects.projects ?? {})) if (samePath(p, dir)) candidates.add(slug);
  } catch {
    // no projects.json: hashed folders only
  }
  for (const variant of new Set([dir, path.resolve(dir), path.resolve(dir).toLowerCase()])) {
    candidates.add(crypto.createHash("sha256").update(variant).digest("hex"));
  }
  const files = [...candidates].flatMap((c) =>
    filesUnder(path.join(base, "tmp", c, "chats"), (n) => n.startsWith("session-") && n.endsWith(".json"), 0)
  );

  const sessions: Array<{ file: string; start: number; messages: GeminiMessage[]; id: string }> = [];
  let ignoredOlder = 0;
  for (const file of files) {
    let j: { sessionId?: string; startTime?: string; messages?: GeminiMessage[] };
    try {
      j = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      continue;
    }
    const start = ms(j.startTime) ?? 0;
    if (start < sinceMs) {
      ignoredOlder++;
      continue;
    }
    sessions.push({ file, start, messages: j.messages ?? [], id: j.sessionId ?? path.basename(file, ".json") });
  }
  sessions.sort((a, b) => a.start - b.start);

  const b = new DigestBuilder(dir);
  for (const s of sessions) {
    b.d.sessionIds.push(s.id);
    for (const m of s.messages) {
      const t = ms(m.timestamp);
      const text = typeof m.content === "string"
        ? m.content
        : Array.isArray(m.content)
          ? (m.content as Array<{ text?: string }>).map((c) => c.text ?? "").join("\n")
          : "";
      if (m.type === "user") b.user(text, t);
      else if (m.type === "error") b.error(text, t);
      else if (m.type === "gemini") {
        b.model(m.model);
        for (const call of m.toolCalls ?? []) {
          const args = call.args ?? {};
          b.tool(
            {
              tool: call.name ?? "tool",
              status: call.status === "error" ? "error" : "completed",
              summary: asText(args.command ?? args.file_path ?? args.absolute_path ?? args.path ?? args.pattern ?? args),
              output: asText(call.resultDisplay ?? "").slice(0, 4000),
              error: call.status === "error" ? asText(call.resultDisplay ?? call.result) : "",
            },
            t
          );
        }
        b.assistant(text, t);
        const tk = m.tokens ?? {};
        const cached = num(tk.cached);
        b.usage({
          input: Math.max(0, num(tk.input) - cached),
          output: num(tk.output),
          reasoning: num(tk.thoughts),
          cacheRead: cached,
        });
      }
    }
  }
  return { digest: b.finish(), files: sessions.map((s) => s.file), ignoredOlder };
}
