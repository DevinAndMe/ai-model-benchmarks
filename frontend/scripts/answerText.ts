// Reading an answer: the fenced blocks in it, and the prompt's named sections.
//
// Shared by every checker and stager that has to find "the one fenced html
// document" and "the fenced json manifest" in a model's reply. A local reader
// rather than the render path's (src/lib/htmlArtifact.ts), for the reason
// check-two-kilobyte-wonder keeps one: an unterminated fence is dropped silently
// there, and here it is the finding — the model hit its token ceiling mid-file,
// which is a budget failure and has to be readable as one before anybody grades
// the page behind it.

export type Fenced = { lang: string; body: string; closed: boolean };

/** Every fenced block in the answer, in order. Unterminated ones are kept and flagged. */
export function fencedBlocks(markdown: string): Fenced[] {
  const blocks: Fenced[] = [];
  let open: { marker: string; lang: string; body: string[] } | null = null;

  for (const line of markdown.split(/\r?\n/)) {
    const fence = /^[ \t]{0,3}(`{3,}|~{3,})(.*)$/.exec(line);

    if (open) {
      const closes =
        fence &&
        fence[1]![0] === open.marker[0] &&
        fence[1]!.length >= open.marker.length &&
        fence[2]!.trim() === "";
      if (closes) {
        blocks.push({ lang: open.lang, body: open.body.join("\n"), closed: true });
        open = null;
      } else {
        open.body.push(line);
      }
      continue;
    }

    if (fence) {
      const info = fence[2]!.trim();
      if (fence[1]![0] === "`" && info.includes("`")) continue;
      open = { marker: fence[1]!, lang: info.split(/\s+/)[0]!.toLowerCase(), body: [] };
    }
  }

  if (open && open.body.length) blocks.push({ lang: open.lang, body: open.body.join("\n"), closed: false });
  return blocks;
}

const DOCUMENT_MARKER = /<!doctype\s+html|<html[\s>]/i;

export type Page = { text: string; bytes: number; closed: boolean; blocks: number };

/** The page: the first fenced html block that looks like a whole document. */
export function findPage(raw: string): Page | null {
  const pages = fencedBlocks(raw).filter(
    (b) => (b.lang === "html" || b.lang === "xhtml") && DOCUMENT_MARKER.test(b.body)
  );

  if (pages.length) {
    const first = pages[0]!;
    const text = first.body.trim();
    return { text, bytes: Buffer.byteLength(text, "utf8"), closed: first.closed, blocks: pages.length };
  }

  // A model that skipped the fence and opened with a doctype.
  const whole = raw.trim();
  if (/^(<!doctype\s+html|<html[\s>])/i.test(whole)) {
    return { text: whole, bytes: Buffer.byteLength(whole, "utf8"), closed: true, blocks: 1 };
  }
  return null;
}

/**
 * The answer with every fenced block removed, so a prose section is read from
 * prose only — a `### The notes` quoted inside a page must not be mistaken for
 * the answer's own heading.
 *
 * Line by line rather than one multiline regex, and that is not fussiness: the
 * obvious `/^```[\s\S]*?(?:\1|$)/gm` looks right and is not — under `m` the `$`
 * alternative matches the end of the *opening* line, so it deletes the fence
 * marker and leaves the whole block behind.
 */
export function stripFences(markdown: string): string {
  const out: string[] = [];
  let open: string | null = null;

  for (const line of markdown.split(/\r?\n/)) {
    const fence = /^[ \t]{0,3}(`{3,}|~{3,})(.*)$/.exec(line);

    if (open) {
      const closes = fence && fence[1]![0] === open[0] && fence[1]!.length >= open.length && fence[2]!.trim() === "";
      if (closes) open = null;
      continue;
    }

    if (fence) {
      const info = fence[2]!.trim();
      // An inline `code` span, not a fence.
      if (fence[1]![0] === "`" && info.includes("`")) {
        out.push(line);
        continue;
      }
      open = fence[1]!;
      continue;
    }

    out.push(line);
  }

  return out.join("\n");
}

/** One of the prompt's named sections, fences already removed. */
export function section(raw: string, heading: RegExp): string {
  const re = new RegExp(
    `^[ \\t]{0,3}#{1,6}\\s*\\**\\s*${heading.source}\\**\\s*\\n+([\\s\\S]*?)(?=\\n[ \\t]{0,3}#{1,6}\\s|(?![\\s\\S]))`,
    "im"
  );
  return re.exec(stripFences(raw))?.[1]?.trim() ?? "";
}

export type JsonRead<T> = { value: T | null; error: string | null; closed: boolean; raw: string };

/**
 * The manifest, out of the answer and through JSON.parse.
 *
 * Preference order is the point: a fenced `json` block first, then any fenced
 * block whose body opens with one of the keys the manifest is known by, because
 * models fence a manifest as `jsonc`, `js` or nothing at all often enough that
 * refusing those would measure fencing habits rather than the answer.
 */
export function readJsonBlock<T>(raw: string, keys: string[]): JsonRead<T> {
  const blocks = fencedBlocks(raw);
  const keyMatch = new RegExp(`^\\s*\\{[\\s\\S]*"(${keys.join("|")})"`);
  const candidates = [
    ...blocks.filter((b) => b.lang === "json" || b.lang === "jsonc"),
    ...blocks.filter((b) => keyMatch.test(b.body)),
  ];

  const first = candidates[0];
  if (!first) return { value: null, error: "no fenced json block in the answer", closed: false, raw: "" };

  const body = first.body.trim();
  try {
    return { value: JSON.parse(body) as T, error: null, closed: first.closed, raw: body };
  } catch (e) {
    // One salvage attempt, and only one: trailing commas and `// …` comments,
    // which are the two things a model writes into a "json" block by habit.
    const cleaned = body.replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1");
    try {
      return {
        value: JSON.parse(cleaned) as T,
        error: "parsed only after removing comments and trailing commas",
        closed: first.closed,
        raw: body,
      };
    } catch {
      return { value: null, error: `does not parse: ${(e as Error).message}`, closed: first.closed, raw: body };
    }
  }
}
