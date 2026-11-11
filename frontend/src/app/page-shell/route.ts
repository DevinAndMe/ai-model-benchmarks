// The tab a model's page opens in from the Arena's Open button, served on the
// *other* local host name (127.0.0.1 when the app is on localhost, and the
// reverse). See openPageInTab in src/lib/pageLaunch.ts.
//
// Why a second host name: Chrome stores zoom per host. The Open tab used to be
// a blank window written by the Arena, so it shared the Arena's zoom. On
// 2026-11-11 that was 175% on a monitor at 150% Windows scaling, which gave
// model pages a window of about 975x470 CSS px: GLM-5.3-Flash's umbrella figure
// stood behind its own control panel and Nex-N2.6's bird sat under its move
// buttons, while the grading screenshots at 1280x800 showed both fine. Served
// from here, pages get their own zoom level, set once for this host.
//
// The page source arrives by postMessage from the opener, and only from the
// opener on one of the two local host names at this port. It is then loaded
// exactly as before: a full-bleed sandbox="allow-scripts" frame (null origin,
// so model code cannot call the admin API), laid out before srcdoc is set (the
// 0x0 window bug described in LivePageFrame.tsx).

export const dynamic = "force-static";

const SHELL = `<!doctype html>
<html><head><meta charset="utf-8"><title>Opening page…</title>
<style>html,body{margin:0;height:100%;background:#fff}iframe{border:0;display:block;width:100%;height:100%}
#wait{font:14px system-ui,sans-serif;color:#666;padding:16px}</style>
</head><body><p id="wait">Waiting for the page from the Arena…</p>
<script>
(function () {
  var port = location.port;
  var allowed = ["http://localhost:" + port, "http://127.0.0.1:" + port];
  var loaded = false;
  window.addEventListener("message", function (e) {
    if (loaded || e.source !== window.opener || allowed.indexOf(e.origin) < 0) return;
    var d = e.data || {};
    if (d.type !== "page-shell-load" || typeof d.html !== "string") return;
    loaded = true;
    document.title = typeof d.title === "string" ? d.title : "Page";
    document.body.textContent = "";
    var frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    document.body.appendChild(frame);
    void frame.offsetWidth;
    frame.srcdoc = d.html;
  });
  if (window.opener) window.opener.postMessage({ type: "page-shell-ready" }, "*");
  else document.getElementById("wait").textContent = "This tab only works when opened from the Arena's Open button.";
})();
</script></body></html>`;

export function GET() {
  return new Response(SHELL, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}
