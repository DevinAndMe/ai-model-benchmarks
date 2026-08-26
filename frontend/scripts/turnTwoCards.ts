// Reading a `turn-two-cards` answer: the page, and the art manifest that says
// what to draw on the nine cells of its deck.
//
// Shared by check-turn-two-cards.ts and stage-turn-two-cards.ts for the reason
// atomicBandit.ts is shared: a checker that passes a manifest the stager then
// can't build an art prompt from is worse than either being wrong alone.
//
// This is the small one. There is no simulator here and there is nothing
// arithmetic to decide — a memory game is right or wrong when you play it. What
// this file can settle is the envelope, the deck manifest, and the eight facts'
// lengths. Whether the facts are TRUE is the interesting question and it is a
// human's, so the checker prints them in a list built for reading out loud.

import { readJsonBlock } from "./answerText";

// ─── The contract, in numbers ───────────────────────────────────────────────

export const CHALLENGE_SLUG = "turn-two-cards";

/** The one path the page is allowed to point at, and exactly once. */
export const SHEET_PATH = "art/cards.png";

/** The deck sheet: 3x3, row-major. Cells 0-7 are animals, cell 8 is the back. */
export const SHEET_COLS = 3;
export const SHEET_ROWS = 3;
export const SHEET_CELLS = SHEET_COLS * SHEET_ROWS;
export const SHEET_PX = 2048;
export const BACK_CELL = SHEET_CELLS - 1;

export const ANIMALS = 8;
export const BOARD_COLS = 4;
export const BOARD_ROWS = 4;
export const FACT_MAX = 120;
export const EXTRAS_MAX = 1;

export const ASPECTS = new Set(["16:9", "9:16", "1:1", "3:2", "2:3", "4:3", "3:4"]);

export const SECTIONS = ["The pitch", "The game", "The art", "The notes"] as const;

/**
 * The eight the prompt forbids by name.
 *
 * Not because they are bad animals — because they are the eight a model reaches
 * for when it is not thinking, and a round where four decks share six animals
 * measures nothing. The ban is what turns "pick eight animals" into a choice.
 */
export const BANNED_ANIMALS = ["lion", "tiger", "elephant", "giraffe", "panda", "penguin", "dolphin", "zebra"];

// ─── Types ──────────────────────────────────────────────────────────────────

export type Role = "animal" | "back";

export type Cell = {
  cell: number;
  id: string;
  name?: string;
  role: Role;
  prompt?: string;
  fact?: string;
};

export type Extra = { id: string; aspect: string; prompt: string };

export type Manifest = {
  game?: { name?: string };
  sheet: { style?: string; cells: Cell[] };
  extras?: Extra[];
};

export type Verdict = "ok" | "MISS" | "read";
export type Problem = { verdict: Verdict; what: string };

export type ManifestRead = { manifest: Manifest | null; error: string | null; closed: boolean; raw: string };

export function readManifest(raw: string): ManifestRead {
  const { value, error, closed, raw: body } = readJsonBlock<Manifest>(raw, ["game", "sheet", "cells"]);
  return { manifest: value, error, closed, raw: body };
}

// ─── The manifest ───────────────────────────────────────────────────────────

const TOKEN = /^[a-z][a-z0-9_]*$/;

/** Structure and lengths. Says nothing about whether a fact is true. */
export function validateManifest(manifest: Manifest | null): Problem[] {
  const problems: Problem[] = [];
  const miss = (what: string) => problems.push({ verdict: "MISS", what });
  const read = (what: string) => problems.push({ verdict: "read", what });

  if (!manifest) return [{ verdict: "MISS", what: "no art manifest" }];

  const cells = Array.isArray(manifest.sheet?.cells) ? manifest.sheet.cells : [];
  if (cells.length !== SHEET_CELLS) miss(`${cells.length} sheet cells, wanted ${SHEET_CELLS}`);

  const seen = new Set<number>();
  for (const c of cells) {
    if (!Number.isInteger(c?.cell) || c.cell < 0 || c.cell >= SHEET_CELLS) {
      miss(`cell index ${JSON.stringify(c?.cell)} is not 0..${SHEET_CELLS - 1}`);
    } else if (seen.has(c.cell)) {
      miss(`cell ${c.cell} declared twice`);
    } else {
      seen.add(c.cell);
    }
    if (typeof c?.id !== "string" || !TOKEN.test(c.id)) read(`card id ${JSON.stringify(c?.id)} is not a lowercase token`);
    if (!c?.prompt) miss(`cell ${c?.cell} (${c?.id ?? "?"}) has no art prompt — nothing to draw`);
  }

  const ids = cells.map((c) => c?.id).filter((id): id is string => typeof id === "string");
  const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (dupes.length) miss(`card id used twice: ${[...new Set(dupes)].join(", ")}`);

  const animals = cells.filter((c) => c?.role === "animal");
  const backs = cells.filter((c) => c?.role === "back");
  if (animals.length !== ANIMALS) miss(`${animals.length} animals, wanted ${ANIMALS}`);
  if (backs.length !== 1) miss(`${backs.length} card backs, wanted exactly 1`);
  if (backs[0] && backs[0].cell !== BACK_CELL) {
    miss(`the card back is cell ${backs[0].cell}, and the sheet's back is cell ${BACK_CELL}`);
  }

  for (const a of animals) {
    const fact = typeof a.fact === "string" ? a.fact.trim() : "";
    if (!fact) miss(`${a.id ?? a.cell} has no fact`);
    else if (fact.length > FACT_MAX) miss(`${a.id}'s fact is ${fact.length} characters, over ${FACT_MAX}`);
  }
  if (backs[0]?.fact) read(`the card back carries a fact, which nothing can ever show`);

  // The ban list, matched on whole words so "seahorse" survives and "sea horse
  // and a lion" does not.
  for (const c of animals) {
    const haystack = `${c.id ?? ""} ${c.name ?? ""} ${c.prompt ?? ""}`.toLowerCase();
    const hit = BANNED_ANIMALS.filter((b) => new RegExp(`\\b${b}s?\\b`).test(haystack));
    if (hit.length) miss(`${c.id ?? c.cell} is on the ban list: ${hit.join(", ")}`);
  }

  const extras = Array.isArray(manifest.extras) ? manifest.extras : [];
  if (extras.length > EXTRAS_MAX) miss(`${extras.length} extra images, the brief allows ${EXTRAS_MAX}`);
  for (const art of extras) {
    if (!TOKEN.test(art?.id ?? "")) read(`extra art id ${JSON.stringify(art?.id)} is not a lowercase token`);
    if (!ASPECTS.has(art?.aspect ?? "")) miss(`extra art ${art?.id} wants aspect "${art?.aspect}", which is not on the list`);
    if (!art?.prompt) read(`extra art ${art?.id} has no prompt`);
  }

  return problems;
}

/** The eight animals in cell order, for printing and for the contact sheet. */
export function animalsOf(manifest: Manifest | null): Cell[] {
  return (manifest?.sheet?.cells ?? [])
    .filter((c) => c?.role === "animal")
    .slice()
    .sort((a, b) => (a?.cell ?? 0) - (b?.cell ?? 0));
}

// ─── The page ───────────────────────────────────────────────────────────────

const HOUSE_RULES: { name: string; pattern: RegExp; detail: string }[] = [
  {
    name: "external asset",
    // The art files are relative paths and match nothing here; `//` is the tell.
    pattern: /(?:src|href)\s*=\s*["']?(?:https?:)?\/\//i,
    detail: "loads something over the network — CDN, font, stylesheet or image",
  },
  {
    name: "network at runtime",
    pattern: /\bfetch\s*\(|XMLHttpRequest|navigator\.sendBeacon|\bEventSource\b|new\s+WebSocket/i,
    detail: "calls out at runtime; this is opened offline",
  },
  {
    name: "storage",
    pattern: /\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b|document\s*\.\s*cookie/i,
    detail: "touches storage; the sandboxed frame throws on these",
  },
  {
    name: "audio file",
    pattern: /<audio[\s>]|\.(?:mp3|wav|ogg|m4a)\b|data:audio\//i,
    detail: "ships a sound file; sound is optional here, but only if it is synthesized",
  },
];

/** Emoji, roughly. Reported with the characters attached so a false positive is visible. */
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{FE0F}\u{2728}\u{2B50}\u{26A1}\u{2764}\u{1F300}-\u{1F5FF}]/gu;

/**
 * Everything about the page that is a string test, and nothing that isn't.
 *
 * What it cannot see is the whole game: whether two cards can be turned at once,
 * whether a matched pair stays up, whether the shuffle is a shuffle. Those are
 * four clicks, and there is no substitute for making them.
 */
export function pageProblems(text: string, manifest: Manifest | null): Problem[] {
  const problems: Problem[] = [];
  const miss = (what: string) => problems.push({ verdict: "MISS", what });
  const read = (what: string) => problems.push({ verdict: "read", what });

  for (const rule of HOUSE_RULES) if (rule.pattern.test(text)) miss(`${rule.name}: ${rule.detail}`);

  const refs = text.split(SHEET_PATH).length - 1;
  if (refs === 0) miss(`never references ${SHEET_PATH} — the deck art has nowhere to land`);
  else if (refs === 2) read(`references ${SHEET_PATH} twice — one line was supposed to swap the whole deck`);
  else if (refs > 2) miss(`references ${SHEET_PATH} ${refs} times, wanted once`);

  for (const art of manifest?.extras ?? []) {
    if (art?.id && !text.includes(`art/${art.id}.png`)) {
      miss(`the manifest orders art/${art.id}.png and the page never uses it`);
    }
  }

  const emoji = [...new Set(text.match(EMOJI) ?? [])];
  if (emoji.length) miss(`emoji on the cards: ${emoji.slice(0, 8).join(" ")}`);

  if (!/\bdemo\b/i.test(text)) miss("no #demo hook — the win has to be played for by hand on camera");
  if (/\boverflow\s*:\s*(?:auto|scroll)/i.test(text)) read("a scrolling container — check the board at a few window sizes");

  return problems;
}
