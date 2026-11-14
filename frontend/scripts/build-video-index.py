"""Build src/data/videos.json: which YouTube video covered which rounds.

    python -I scripts/build-video-index.py            # from frontend/
    python -I scripts/build-video-index.py --print    # also list every video
    python -I scripts/build-video-index.py --reslug   # new slugs for every video (breaks links)

Inputs, all local (nothing is fetched from YouTube):
  - YouTube Studio "Content" exports, as downloaded:
    [local path] *.zip  (Table data.csv:
    video id, final title, publish date). Download a fresh one after a new video.
  - The FINAL_RENDER meta files under [local path],
    which tie a video id to its project folder (folder names name the model).
  - dev.db: arena rounds (Run.arenaSessionId) and who ran in them, when.

How a video gets its rounds:
  1. Models are matched by name against the title and the project folder name.
  2. The subjects are the matched models that are new in the video's window (first
     completed run within WINDOW_DAYS before publishing). Comparison models that
     were already established (Opus 5.5 in a Nemotron video) are listed but bring
     no rounds of their own.
  3. A round belongs to the video when a subject model has a completed run in it
     inside the window. The date is the subject's own run, not the round's: later
     videos add models to rounds recorded weeks earlier.
  OVERRIDES below fixes titles the matcher cannot read and over-wide subject lists.

Each video gets a URL slug from its title (/videos/<slug>). A slug, once written, is
kept on later runs even when the YouTube title changes, so a shared link keeps working.
Each round carries startedAt, the UTC day of its first public completed answer, which
is part of the round's URL (lib/urls.ts).

View counts are deliberately not written: the file ships with the public site.
Only public, completed runs under public, unlocked challenges count, because the
public site has nothing else; rerun after changing visibility.
"""

import csv
import io
import glob
import json
import os
import re
import sqlite3
import sys
import unicodedata
import zipfile
from datetime import date, datetime, timedelta

FRONTEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = os.path.join(FRONTEND, "dev.db")
OUT = os.path.join(FRONTEND, "src", "data", "videos.json")
EXPORT_GLOB = r"[local path] *.zip"
META_ROOT = r"[local path]"
WINDOW_DAYS = 21

# youtubeId -> any of:
#   "subjects":   replaces the matched subject models
#   "challenges": only rounds of these challenge slugs ([] = no rounds)
#   "benchmarks": only rounds in these benchmarks
# A video named here is listed even when no public round is left for it.
OVERRIDES = {
    # Title says "Mercury 2.5 Preview vs. GLM 5.3 Flash, Gemini..."; GLM and Grok
    # were also new that month and pulled in every round they ran.
    "EduE87wVSYY": {"subjects": ["inception/mercury-2.5-preview"], "benchmarks": ["speed-and-accuracy"]},
    # Topic videos: one challenge, or none that is public
    "Mq3m_Zuk1mM": {"challenges": ["where-was-this"]},  # locked (the user's own photos)
    "QmMlfGBssNA": {"challenges": ["the-email-you-dont-want-to-send"]},
    "gdA2rYaPXjM": {"challenges": []},  # a single question to GPT-6 Astra, no round
    "C9FR15mavew": {"benchmarks": ["vision-perception"]},
    # "GLM 5.3 Tested: Does it beat Claude Opus 5 & Grok 4.6?"
    "QS19V_oN3RA": {"subjects": ["z-ai/glm-5.3"]},
    # Titles the name matcher cannot read
    "lVng4U7TGSY": {"subjects": ["nvidia/nemotron-3.5-lightning"]},
    "6bCCVx72rXk": {"subjects": ["google/gemini-3.7-flash", "meta/muse-spark-1.2"], "challenges": ["ad-teardown"]},
    "9O1XLujCbb8": {"subjects": ["deepseek/deepseek-v4-flash-vision-exp"], "benchmarks": ["vision-perception"]},
    "M8hHRbszRdw": {"subjects": ["meta/muse-image"]},
    "iAVCO-YrXpg": {"subjects": ["unbiased/pareto-26.10", "unbiased/pareto-26.9", "unbiased/pareto-26.10-preview"]},
    "X-zroaI2fD8": {"subjects": [
        "ricursiveai/ripple-65b-preview", "nvidia/nemotron-3-ultra-550b-a55b",
        "nvidia/nemotron-3-ultra-550b-a55b:free", "thinkingmachines/inkling", "openai/gpt-oss-20b",
        "reflection/beam-1.0-501b-a23b", "meta/muse-spark-open", "google/gemma-4-26b-a4b-it",
    ]},
}

# Videos taken off YouTube. The Studio export still lists them, so they are
# skipped here; their rounds stay on the site, without the video link.
REMOVED = {
    "cwiniX0odDw",  # Gemini 4 Hydrogen: Cheaper Tokens, More Expensive Answers? (taken down 2026-11-14)
}


def load_videos():
    vids = {}
    zips = sorted(glob.glob(EXPORT_GLOB))
    if not zips:
        sys.exit(f"No YouTube Studio exports match {EXPORT_GLOB}")
    for z in zips:
        with zipfile.ZipFile(z) as zf:
            name = next((n for n in zf.namelist() if n.endswith("Table data.csv")), None)
            if not name:
                continue
            text = zf.read(name).decode("utf-8-sig")
        for r in csv.DictReader(io.StringIO(text)):
            if r["Content"] == "Total" or not r["Video publish time"] or r["Content"] in REMOVED:
                continue
            vids[r["Content"]] = {
                "title": r["Video title"].strip(),
                "publishedAt": datetime.strptime(r["Video publish time"], "%b %d, %Y").date().isoformat(),
                "durationSec": int(r["Duration"] or 0),
            }
    return vids


def load_meta_folders():
    id_re = re.compile(r"(?:youtu\.be/|youtube\.com/watch\?v=)([A-Za-z0-9_-]{11})")
    folders = {}
    if not os.path.isdir(META_ROOT):
        return folders
    for folder in os.listdir(META_ROOT):
        d = os.path.join(META_ROOT, folder)
        if not os.path.isdir(d):
            continue
        for fn in os.listdir(d):
            if not re.search(r"meta[-_]?data|meta-info", fn, re.I):
                continue
            ids = id_re.findall(open(os.path.join(d, fn), encoding="utf-8", errors="replace").read())
            if ids:
                folders.setdefault(ids[0], folder)
    return folders


def norm(s):
    s = s.lower()
    s = re.sub(r"(\d)[-_ ](\d)", r"\1.\2", s)
    s = re.sub(r"[^a-z0-9.]+", " ", s)
    s = re.sub(r"([a-z])(\d)", r"\1 \2", s)
    s = re.sub(r"(\d)([a-z])", r"\1 \2", s)
    return " " + re.sub(r"\s+", " ", s).strip() + " "


# Trailing words a slug should not end on after truncation.
SLUG_TAIL_STOP = {"a", "an", "and", "at", "but", "by", "for", "from", "in", "is", "it", "my",
                  "of", "on", "or", "plus", "the", "to", "vs", "with", "your"}


def slug_words(text):
    s = re.sub(r"['’]", "", text)  # Baidu's -> baidus
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"\b([a-z])\.([a-z])\b\.?", r"\1\2", s)  # U.S. -> us
    # Version numbers keep their dots: 6.1, n2.6, v4.1, qwen3.8, 2.4tb
    return re.findall(r"[a-z0-9]*\d(?:\.\d+)+[a-z0-9]*|[a-z0-9]+", s)


def slugify(title, max_len=70):
    """Whole clauses of the title while they fit, so a slug never stops mid-phrase."""
    t = re.sub(r"\bvs\.", "vs", title, flags=re.I)
    clauses = [c for c in (slug_words(c) for c in re.split(r"[:?!()…,—]|\.{2,}|(?<!\b[A-Za-z])\.\s", t)) if c]
    out, rest = [], []
    for i, c in enumerate(clauses):
        if out and len("-".join(out + c)) > max_len:
            rest = c
            break
        out += c
    if len("-".join(out)) < 30 and rest:  # "testing-particle-1": borrow from the next clause
        out += rest
    if len("-".join(out)) > max_len:  # cut at a word
        cut = []
        for w in out:
            if cut and len("-".join(cut + [w])) > max_len:
                break
            cut.append(w)
        out = cut
    while len(out) > 3 and out[-1] in SLUG_TAIL_STOP:
        out.pop()
    return "-".join(out)


def previous_slugs():
    # --reslug drops every kept slug. Only for before any video link was shared.
    if "--reslug" in sys.argv:
        return {}
    try:
        with open(OUT, encoding="utf-8") as f:
            return {v["youtubeId"]: v["slug"] for v in json.load(f)["videos"] if v.get("slug")}
    except (OSError, KeyError, ValueError):
        return {}


def main():
    vids = load_videos()
    kept_slugs = previous_slugs()
    folders = load_meta_folders()
    con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)

    # session -> {challenge, benchmark, runs: {model: [dates]}}
    rounds = {}
    for sid, cslug, bslug, model, created in con.execute("""
        select r.arenaSessionId, c.slug, b.slug, r.model, r.createdAt
        from Run r join Challenge c on c.id = r.challengeId join Benchmark b on b.id = c.benchmarkId
        where r.arenaSessionId is not null and r.visibility = 'public' and r.status = 'completed'
          and c.visibility = 'public' and c.keepPrivate = 0"""):
        ro = rounds.setdefault(sid, {"challenge": cslug, "benchmark": bslug, "runs": {}, "first": created})
        ro["runs"].setdefault(model, []).append(date.fromisoformat(created[:10]))
        ro["first"] = min(ro["first"], created)

    names = dict(con.execute("select id, name from OpenRouterModel"))
    first_run = {m: date.fromisoformat(c[:10]) for m, c in con.execute(
        "select model, min(createdAt) from Run where status = 'completed' group by model")}

    def aliases(model_id):
        name = names.get(model_id) or model_id.split("/")[-1]
        name = re.sub(r"\(.*?\)", "", name.split(":", 1)[-1]).strip()
        out = {norm(name).strip(), norm(model_id.split("/")[-1].replace(":free", "")).strip()}
        words = norm(name).split()
        if len(words) > 2:
            out.add(" ".join(words[1:]))
        return {a for a in out if len(a) >= 4}

    models = sorted({m for ro in rounds.values() for m in ro["runs"]})
    alias_map = {m: aliases(m) for m in models}

    out = []
    for vid, v in sorted(vids.items(), key=lambda kv: kv[1]["publishedAt"], reverse=True):
        hay = norm(v["title"] + " " + folders.get(vid, ""))
        matched = sorted(m for m, al in alias_map.items() if any(f" {a} " in hay for a in al))
        pub = date.fromisoformat(v["publishedAt"])
        lo, hi = pub - timedelta(days=WINDOW_DAYS), pub + timedelta(days=1)
        ov = OVERRIDES.get(vid, {})
        subjects = ov.get("subjects") or [m for m in matched if lo <= first_run.get(m, date.min) <= hi]
        if not subjects:  # an established model brought back for a new test
            subjects = [m for m in matched
                        if any(lo <= d <= hi for ro in rounds.values() for d in ro["runs"].get(m, []))][:1]
        only = set(ov["challenges"]) if "challenges" in ov else None
        only_b = set(ov["benchmarks"]) if "benchmarks" in ov else None
        hits = []
        for sid, ro in rounds.items():
            if only is not None and ro["challenge"] not in only:
                continue
            if only_b is not None and ro["benchmark"] not in only_b:
                continue
            days = [d for m in subjects for d in ro["runs"].get(m, []) if lo <= d <= hi]
            if days:
                hits.append({"session": sid, "challenge": ro["challenge"], "benchmark": ro["benchmark"],
                             "startedAt": ro["first"][:10], "recordedAt": min(days).isoformat()})
        if not hits and vid not in OVERRIDES:
            continue
        hits.sort(key=lambda h: (h["recordedAt"], h["challenge"]))
        out.append({
            "youtubeId": vid,
            "slug": kept_slugs.get(vid),
            "title": v["title"],
            "publishedAt": v["publishedAt"],
            "durationSec": v["durationSec"],
            "models": subjects,
            "comparedModels": [m for m in matched if m not in subjects],
            "rounds": hits,
        })

    # New videos get a slug; one already taken gets -2, -3. Oldest first, so an
    # older video keeps the plain form.
    taken = {v["slug"] for v in out if v["slug"]}
    for v in sorted(out, key=lambda v: v["publishedAt"]):
        if v["slug"]:
            continue
        base = slugify(v["title"]) or v["youtubeId"].lower()
        slug, n = base, 2
        while slug in taken:
            slug, n = f"{base}-{n}", n + 1
        v["slug"] = slug
        taken.add(slug)

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        json.dump({"builtAt": date.today().isoformat(), "windowDays": WINDOW_DAYS, "videos": out},
                  f, indent=2, ensure_ascii=False)
        f.write("\n")
    n_rounds = sum(len(v["rounds"]) for v in out)
    print(f"{len(out)} videos with rounds ({len(vids)} in the exports), {n_rounds} video-round links -> {OUT}")
    if "--print" in sys.argv:
        sys.stdout.reconfigure(encoding="utf-8")
        for v in out:
            print(f"{v['publishedAt']} {v['youtubeId']} rounds={len(v['rounds']):2d} "
                  f"{','.join(m.split('/')[-1] for m in v['models'])[:60]} | {v['title'][:60]}")


if __name__ == "__main__":
    main()
