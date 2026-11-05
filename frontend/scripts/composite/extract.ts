// Pull the code out of a model's answer. Thinking that leaked into the text is
// removed first, because a draft inside it is not the answer.

const ALIASES = {
  python: ["python", "python3", "py"],
  html: ["html", "xml", "markup"],
  rust: ["rust", "rs"],
  json: ["json", "jsonc"],
};

export function extractCode(response: string, language: keyof typeof ALIASES, mustContain?: string): string | null {
  const text = response
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    // A doubled opening fence, which gemma-3-4b writes often, must not read as an
    // empty code block followed by stray text.
    .replace(/^```[\w+-]*[ \t]*\n(?=```[\w+-]+[ \t]*\n)/gm, "")
    .trim();
  if (!text) return null;

  const fences = [...text.matchAll(/```([\w+-]*)[^\n]*\n([\s\S]*?)```/g)]
    .map((m) => ({ lang: m[1].toLowerCase(), code: m[2].trim() }))
    .filter((f) => f.code);
  // An unterminated fence is what a cut-off answer looks like. It is graded as
  // written, so an answer that was complete apart from the closing fence counts.
  if (fences.length === 0) {
    const open = /```[\w+-]*[^\n]*\n([\s\S]*)$/.exec(text);
    if (open) fences.push({ lang: language, code: open[1].trim() });
  }

  const matching = fences.filter((f) => ALIASES[language].includes(f.lang));
  const candidates = matching.length ? matching : fences;
  // The last block stands as the answer. A model that writes a draft, says it will
  // correct it and writes a second block means the second one.
  const latest = [...candidates].reverse();
  const named = mustContain ? latest.find((f) => f.code.includes(mustContain)) : undefined;
  if (named) return named.code;
  if (latest.length) return latest[0].code;

  // No fence at all, and the instructions asked for one. The code still counts if
  // the answer is nothing but code.
  return text;
}
