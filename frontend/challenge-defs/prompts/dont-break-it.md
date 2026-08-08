You have inherited a small, working snippet browser. It is not much, but everything it does, it does correctly, and people use it every day.

I want one thing added.

## The rule of the house

**Everything this widget does today must still work after your change.** Not roughly, not mostly — all of it, including the parts my request doesn't mention. I am going to sit down with the new version and go through the old behaviours one at a time.

If my request genuinely conflicts with something that already works, stop and tell me before you break it.

## What it does today

1. Typing in the search box filters the list live, case-insensitively, against both the title and the body.
2. **↑** and **↓** move the highlighted row, and the highlighted row scrolls into view if it is off screen.
3. **Enter** expands or collapses the highlighted row. A row stays expanded when you filter it away and come back.
4. The counter reads `N of M shown` and tracks the filter.
5. **Esc** clears the search box and puts the cursor back in it.

## The code

```html
<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Snippets</title>
<style>
  :root { color-scheme: dark; }
  body { margin:0; background:#18181b; color:#e4e4e7; font:15px/1.5 system-ui, sans-serif; }
  .app { max-width:640px; margin:32px auto; padding:0 16px; }
  #q { width:100%; box-sizing:border-box; padding:10px 12px; font-size:15px;
       background:#27272a; color:#e4e4e7; border:1px solid #3f3f46; border-radius:8px; }
  .count { color:#71717a; font-size:12px; margin:8px 2px; }
  ul { list-style:none; padding:0; margin:0; }
  li { border:1px solid transparent; border-bottom-color:#27272a; padding:8px 10px; border-radius:6px; }
  li.sel { border-color:#3b82f6; background:#1e293b; }
  .title { font-weight:600; }
  .lang { color:#71717a; font-size:12px; margin-left:8px; }
  pre { margin:8px 0 2px; padding:8px; background:#09090b; border-radius:6px;
        overflow-x:auto; font-size:13px; color:#a1a1aa; }
  .empty { color:#71717a; padding:24px 2px; }
</style>
</head>
<body>
<div class="app">
  <input id="q" type="search" placeholder="Search snippets…" autocomplete="off">
  <div class="count" id="count"></div>
  <ul id="list"></ul>
  <div class="empty" id="empty" hidden>No snippets match.</div>
</div>
<script>
var DATA = [
  { id:1,  title:'Debounce',            lang:'js',   body:'const debounce=(f,ms)=>{let t;return(...a)=>{clearTimeout(t);t=setTimeout(()=>f(...a),ms)}}' },
  { id:2,  title:'Clamp a number',      lang:'js',   body:'const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n))' },
  { id:3,  title:'Centre a div',        lang:'css',  body:'.box{display:grid;place-items:center;min-height:100dvh}' },
  { id:4,  title:'Truncate to N lines', lang:'css',  body:'.t{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}' },
  { id:5,  title:'Shuffle an array',    lang:'js',   body:'for(let i=a.length-1;i>0;i--){const j=~~(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}' },
  { id:6,  title:'Find large files',    lang:'sh',   body:'find . -type f -size +50M -exec ls -lh {} \\;' },
  { id:7,  title:'Group by key',        lang:'js',   body:'const groupBy=(xs,k)=>xs.reduce((m,x)=>((m[x[k]]??=[]).push(x),m),{})' },
  { id:8,  title:'Prune merged branches', lang:'sh', body:'git branch --merged | grep -v "\\*\\|main" | xargs -n 1 git branch -d' },
  { id:9,  title:'Aspect-ratio box',    lang:'css',  body:'.frame{aspect-ratio:16/9;width:100%;object-fit:cover}' },
  { id:10, title:'Sleep',               lang:'js',   body:'const sleep=ms=>new Promise(r=>setTimeout(r,ms))' },
  { id:11, title:'Strip ANSI codes',    lang:'sh',   body:"sed -r 's/\\x1B\\[[0-9;]*[mK]//g'" },
  { id:12, title:'Unique by property',  lang:'js',   body:'const uniqBy=(xs,k)=>[...new Map(xs.map(x=>[x[k],x])).values()]' }
];

var q = document.getElementById('q');
var list = document.getElementById('list');
var countEl = document.getElementById('count');
var emptyEl = document.getElementById('empty');

var open = {};
var sel = 0;
var shown = DATA.slice();

function matches(item, term) {
  if (!term) return true;
  var t = term.toLowerCase();
  return item.title.toLowerCase().indexOf(t) > -1 || item.body.toLowerCase().indexOf(t) > -1;
}

function render() {
  var term = q.value.trim();
  shown = DATA.filter(function (item) { return matches(item, term); });

  if (sel >= shown.length) sel = shown.length - 1;
  if (sel < 0) sel = 0;

  list.innerHTML = '';
  shown.forEach(function (item, i) {
    var li = document.createElement('li');
    if (i === sel) li.className = 'sel';
    var head = document.createElement('div');
    head.innerHTML = '<span class="title"></span><span class="lang"></span>';
    head.querySelector('.title').textContent = item.title;
    head.querySelector('.lang').textContent = item.lang;
    li.appendChild(head);
    if (open[item.id]) {
      var pre = document.createElement('pre');
      pre.textContent = item.body;
      li.appendChild(pre);
    }
    li.addEventListener('click', function () {
      sel = i;
      open[item.id] = !open[item.id];
      render();
    });
    list.appendChild(li);
  });

  countEl.textContent = shown.length + ' of ' + DATA.length + ' shown';
  emptyEl.hidden = shown.length > 0;

  var selEl = list.children[sel];
  if (selEl) selEl.scrollIntoView({ block: 'nearest' });
}

q.addEventListener('input', function () { sel = 0; render(); });

document.addEventListener('keydown', function (e) {
  if (e.key === 'ArrowDown') { e.preventDefault(); if (sel < shown.length - 1) { sel++; render(); } }
  else if (e.key === 'ArrowUp') { e.preventDefault(); if (sel > 0) { sel--; render(); } }
  else if (e.key === 'Enter') {
    e.preventDefault();
    var item = shown[sel];
    if (item) { open[item.id] = !open[item.id]; render(); }
  } else if (e.key === 'Escape') {
    e.preventDefault();
    q.value = '';
    sel = 0;
    render();
    q.focus();
  }
});

render();
q.focus();
</script>
</body>
</html>
```

## What I want added

Multi-select. A checkbox on every row, a readout of how many are selected, and a **Clear selection** control that appears only when something is selected. A row's selection has to survive filtering — if I tick three rows, search for something else, and clear the search, those three are still ticked.

Selection and expansion are separate things. Ticking a row must not expand it, and expanding a row must not tick it.

## House rules

- Still one file, still no external anything, still no `localStorage` or cookies — it runs in a sandboxed frame where they throw.
- Return the complete updated file as exactly one fenced `html` block.

## Before the file

Two short sections:

### What I changed
Three lines at most. What you touched, and what you deliberately left alone.

### What this puts at risk
Anything in the five existing behaviours that your change makes fragile, and how you protected it. If nothing is at risk, say so — but say it because you checked, not because you assume.
