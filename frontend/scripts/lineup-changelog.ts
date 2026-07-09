// Builds the "what changed in the OpenRouter lineup" markdown that db:sync-models
// drops into ./openrouter-model-lineup-changes/ after each sync — a running log
// of newly-added models and models that just picked up an expiration date, so
// there's an at-a-glance list of what's worth covering (or covering *before* it
// disappears). Kept side-effect free so it can be checked in isolation.

export type LineupModel = {
  id: string;
  name: string;
  description?: string | null;
  created: number; // unix seconds (OpenRouter `created`)
  group?: string | null;
  inputModalities: string[];
  outputModalities: string[];
  contextLength?: number | null;
  promptPrice?: unknown; // pricing.prompt ($/token as string)
  completionPrice?: unknown; // pricing.completion
  expirationDate?: string | null;
};

export type LineupChanges = {
  now: Date;
  totalFetched: number;
  generativeKept: number;
  retiredCount: number;
  added: LineupModel[];
  newlyExpiring: Array<{ model: LineupModel; previousExpiration: string | null }>;
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

// yyyyMMdd-HHmm in local time. Safe as a filename (no colons).
export function lineupFileStamp(d: Date): string {
  return (
    `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}` +
    `-${pad2(d.getHours())}${pad2(d.getMinutes())}`
  );
}

function humanStamp(d: Date): string {
  return (
    `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ` +
    `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
  );
}

// OpenRouter prices are $/token as strings (e.g. "0.0000025"). Render as $/M.
function pricePerMillion(raw: unknown): string | null {
  const n = typeof raw === "string" ? parseFloat(raw) : typeof raw === "number" ? raw : NaN;
  if (!Number.isFinite(n) || n === 0) return null;
  const perMil = n * 1_000_000;
  if (perMil >= 100) return `$${perMil.toFixed(0)}`;
  if (perMil >= 10) return `$${perMil.toFixed(1)}`;
  if (perMil >= 1) return `$${perMil.toFixed(2)}`;
  return `$${perMil.toFixed(3)}`;
}

function priceLabel(m: LineupModel): string {
  const pin = pricePerMillion(m.promptPrice);
  const pout = pricePerMillion(m.completionPrice);
  if (!pin && !pout) return "free / unknown price";
  return `${pin ?? "?"} in / ${pout ?? "?"} out per M`;
}

function truncate(s: string | null | undefined, n: number): string {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

function isoDay(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000);
  return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : "unknown";
}

function addedBlock(m: LineupModel): string {
  const out = m.outputModalities.length ? m.outputModalities.join(", ") : "—";
  const inp = m.inputModalities.length ? m.inputModalities.join(", ") : "—";
  const ctx = m.contextLength ? `${Math.round(m.contextLength / 1000)}k ctx` : "— ctx";
  const grp = m.group ? ` · ${m.group}` : "";
  const lines = [
    `### ${m.name} — \`${m.id}\``,
    `- Output: ${out} · Input: ${inp}${grp}`,
    `- ${ctx} · ${priceLabel(m)} · released ${isoDay(m.created)}`,
  ];
  if (m.expirationDate) lines.push(`- ⚠ ships with an expiration date: ${m.expirationDate}`);
  const desc = truncate(m.description, 240);
  if (desc) lines.push(`- ${desc}`);
  return lines.join("\n");
}

function expiringBlock(entry: { model: LineupModel; previousExpiration: string | null }): string {
  const m = entry.model;
  const out = m.outputModalities.length ? m.outputModalities.join(", ") : "—";
  const grp = m.group ? ` · ${m.group}` : "";
  const changed = entry.previousExpiration ? ` (was ${entry.previousExpiration})` : "";
  const lines = [
    `### ${m.name} — \`${m.id}\``,
    `- Expires ${m.expirationDate ?? "—"}${changed} · Output: ${out}${grp}`,
  ];
  const desc = truncate(m.description, 240);
  if (desc) lines.push(`- ${desc}`);
  return lines.join("\n");
}

export function buildLineupChangesMarkdown(c: LineupChanges): string {
  const added = c.added.slice().sort((a, b) => b.created - a.created); // newest first
  return (
    [
      `# OpenRouter lineup changes — ${humanStamp(c.now)}`,
      ``,
      `Synced ${c.totalFetched} models (${c.generativeKept} generative kept). ` +
        `**${c.added.length} added**, **${c.newlyExpiring.length} newly expiring**, ` +
        `${c.retiredCount} retired.`,
      ``,
      `## ➕ Added (${c.added.length})`,
      ``,
      added.length ? added.map(addedBlock).join("\n\n") : `_None._`,
      ``,
      `## ⏳ Newly expiring (${c.newlyExpiring.length})`,
      ``,
      c.newlyExpiring.length ? c.newlyExpiring.map(expiringBlock).join("\n\n") : `_None._`,
      ``,
    ].join("\n") + "\n"
  );
}
