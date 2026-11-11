// Getting a model's page out of the dashboard and in front of you, full size.
//
// A code challenge's answer is a single-file page, and the arena renders it in a
// 16rem iframe in a column. That is the right thing for comparing six of them at
// a glance and the wrong thing for actually *using* one: a timer you need to
// watch for twenty seconds, a particle field whose frame counter you have to
// read, a slinky you have to drop. Until this existed, doing that meant
// selecting the source, pasting it into an editor, saving it as .html and
// opening it — four hand-heavy steps per model, per round.
//
// Two ways out, because they answer different questions:
//
//   openPageInTab — "let me look at it properly, now." One click, a real browser
//     tab at real window size, nothing on disk.
//   downloadPage  — "let me keep it." A named file you can patch and re-open,
//     which is what scoring `three-bugs-and-a-lie` actually involves.

/** Strip a model id / label down to something safe and readable in a filename. */
function fileSafe(part: string): string {
  return part
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/**
 * Build the filename a saved page lands under.
 *
 * Named for the two things you need to tell a folder of them apart — which
 * challenge, which model — because a Downloads directory of `page.html`,
 * `page(1).html`, `page(2).html` is not evidence of anything.
 */
export function pageFilename(parts: {
  challenge?: string | null;
  model: string;
  index?: number;
}): string {
  const bits = [parts.challenge, parts.model].filter(Boolean).map((p) => fileSafe(String(p)));
  const suffix = parts.index && parts.index > 1 ? `-${parts.index}` : "";
  return `${bits.join("--") || "page"}${suffix}.html`;
}

/**
 * Open a model's page in a new tab, full window.
 *
 * The document is *not* served from our origin. The new tab is a shell we own
 * whose entire body is one full-bleed `sandbox="allow-scripts"` iframe, exactly
 * like the previews in the arena and ArtifactViewer — same reasoning, higher
 * stakes. Model HTML at the admin origin in a top-level tab could call the admin
 * API with the operator's own session; a null-origin frame cannot. The shell
 * costs one DOM node and keeps the isolation intact at any window size.
 *
 * The frame is appended empty, laid out, and only then given its `srcdoc` — see
 * the long note in `LivePageFrame.tsx`. This button shipped broken for exactly
 * the reason the inline previews were: a null-origin frame that is navigated
 * before it has been laid out parses at 0x0, and every answer sizing a canvas
 * from `innerWidth` painted into nothing. Opening a blank white tab was the most
 * misleading form of the bug, because it looked like the model had returned an
 * empty file.
 *
 * Returns false if the popup was blocked, so the caller can say so rather than
 * appearing to do nothing.
 */
export function openPageInTab(html: string, title: string): boolean {
  // Locally, open on the other host name so the page has its own Chrome zoom
  // (see src/app/page-shell/route.ts). The deployed site has one host name and
  // keeps the written-in-place shell below.
  const shell = otherLocalHostShell();
  if (shell) {
    const win = window.open(shell.href, "_blank");
    if (!win) return false;
    const onMessage = (e: MessageEvent) => {
      if (e.source !== win || e.origin !== shell.origin || e.data?.type !== "page-shell-ready") return;
      win.postMessage({ type: "page-shell-load", html, title }, shell.origin);
      window.removeEventListener("message", onMessage);
    };
    window.addEventListener("message", onMessage);
    // A tab that never says ready (closed at once, or blocked) leaves no listener behind.
    setTimeout(() => window.removeEventListener("message", onMessage), 60_000);
    return true;
  }

  const win = window.open("", "_blank");
  if (!win) return false;

  const doc = win.document;
  doc.open();
  doc.write(
    '<!doctype html><html><head><meta charset="utf-8"><title></title>' +
      "<style>html,body{margin:0;height:100%;background:#fff}" +
      "iframe{border:0;display:block;width:100%;height:100%}</style>" +
      "</head><body></body></html>"
  );
  doc.close();
  // Set as a property, never written into the markup above: a model that titles
  // its page `</title><script>` would otherwise break out of the shell.
  doc.title = title;

  const frame = doc.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  doc.body.appendChild(frame);
  // Read a layout property to force the reflow, THEN navigate. Assigning srcdoc
  // before the append, or straight after it, gives the page a 0x0 window.
  void frame.offsetWidth;
  // srcdoc as a property, never written into the shell's markup — a page titled
  // `</title><script>` would otherwise break out.
  frame.srcdoc = html;
  return true;
}

/** The page-shell URL on the other local host name, or null when not on a local host. */
function otherLocalHostShell(): URL | null {
  const { protocol, hostname, port } = window.location;
  const other = hostname === "localhost" ? "127.0.0.1" : hostname === "127.0.0.1" ? "localhost" : null;
  if (!other) return null;
  return new URL(`${protocol}//${other}${port ? `:${port}` : ""}/page-shell`);
}

/** Save a model's page to disk under a name that says where it came from. */
export function downloadPage(html: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revoked on a delay rather than immediately: Firefox cancels an in-flight
  // download when the object URL is released synchronously after the click.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
