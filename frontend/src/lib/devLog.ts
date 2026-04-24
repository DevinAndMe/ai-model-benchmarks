import { inspect } from "node:util";

const isDev = process.env.NODE_ENV !== "production";

const COLORS = {
  reset: "\x1b[0m",
  dim: "\x1b[2m",
  red: "\x1b[31m",
  yellow: "\x1b[33m",
  cyan: "\x1b[36m",
  magenta: "\x1b[35m",
  gray: "\x1b[90m",
};

function ts(): string {
  const d = new Date();
  return d.toTimeString().slice(0, 8) + "." + String(d.getMilliseconds()).padStart(3, "0");
}

function fmtData(data: unknown): string {
  if (data === undefined) return "";
  return "\n  " + inspect(data, { depth: 4, colors: isDev, breakLength: 100 }).replace(/\n/g, "\n  ");
}

function fmtError(err: unknown): string {
  if (err instanceof Error) {
    const extras: Record<string, unknown> = {};
    for (const k of Object.keys(err)) {
      if (k !== "message" && k !== "stack") extras[k] = (err as unknown as Record<string, unknown>)[k];
    }
    const extraStr = Object.keys(extras).length ? fmtData(extras) : "";
    return `${err.name}: ${err.message}\n  ${err.stack?.split("\n").slice(1).join("\n  ") ?? ""}${extraStr}`;
  }
  return inspect(err, { depth: 4, colors: isDev });
}

function tagFmt(tag: string, color: string): string {
  if (!isDev) return `[${tag}]`;
  return `${color}[${tag}]${COLORS.reset}`;
}

function timeFmt(): string {
  if (!isDev) return ts();
  return `${COLORS.gray}${ts()}${COLORS.reset}`;
}

export const devLog = {
  info(tag: string, msg: string, data?: unknown): void {
    console.log(`${timeFmt()} ${tagFmt(tag, COLORS.cyan)} ${msg}${fmtData(data)}`);
  },
  warn(tag: string, msg: string, data?: unknown): void {
    console.warn(`${timeFmt()} ${tagFmt(tag, COLORS.yellow)} ${msg}${fmtData(data)}`);
  },
  error(tag: string, msg: string, error: unknown, data?: unknown): void {
    console.error(
      `${timeFmt()} ${tagFmt(tag, COLORS.red)} ${msg}\n  ${fmtError(error)}${fmtData(data)}`
    );
  },
};
