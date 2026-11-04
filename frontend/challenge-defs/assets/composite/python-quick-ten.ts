// Answer key for python-quick-ten. Order matches the ===PART=== order of the prompt.
//
// `tests` are Python snippets run against the answer, each in a fresh namespace,
// with `_dt` bound to the datetime module and `__answer_source__` to the answer's
// text. A question passes only if every snippet does. `pnpm check-composite
// python-quick-ten --self-test` requires every `reference` to pass and every
// `wrong` to fail, so a key that cannot tell them apart is caught before a run.

import type { PythonPart } from "../../../scripts/composite/types";

export const grader = "python" as const;

export const parts: PythonPart[] = [
  {
    id: "is_leap",
    level: 1,
    fn: "is_leap",
    tests: [
      "assert is_leap(2024) is True",
      "assert is_leap(2023) is False",
      "assert is_leap(1900) is False",
      "assert is_leap(2000) is True",
    ],
    reference: `def is_leap(year: int) -> bool:
    return year % 4 == 0 and (year % 100 != 0 or year % 400 == 0)`,
    wrong: [`def is_leap(year):\n    return year % 4 == 0`],
  },
  {
    id: "rle",
    level: 1,
    fn: "rle",
    tests: [
      'assert rle("aaabcc") == "a3b1c2"',
      'assert rle("") == ""',
      'assert rle("a") == "a1"',
      'assert rle("abca") == "a1b1c1a1"',
      'assert rle("a" * 12) == "a12"',
      'assert rle("1122") == "1222"',
    ],
    reference: `from itertools import groupby
def rle(s: str) -> str:
    return "".join(f"{c}{len(list(g))}" for c, g in groupby(s))`,
    wrong: [
      `def rle(s):
    out, n = "", 1
    for i in range(1, len(s)):
        if s[i] == s[i - 1]:
            n += 1
        else:
            out += s[i - 1] + str(n)
            n = 1
    return out`,
    ],
  },
  {
    id: "chunks",
    level: 2,
    fn: "chunks",
    tests: [
      "assert chunks([0, 1, 2, 3, 4], 2) == [[0, 1], [2, 3], [4]]",
      "assert chunks(range(6), 3) == [[0, 1, 2], [3, 4, 5]]",
      "assert chunks((x for x in range(3)), 2) == [[0, 1], [2]]",
      "assert chunks([], 2) == []",
      "try:\n    chunks([1], 0)\nexcept ValueError:\n    pass\nelse:\n    raise AssertionError",
      "try:\n    chunks([1], -1)\nexcept ValueError:\n    pass\nelse:\n    raise AssertionError",
    ],
    reference: `def chunks(items, n: int) -> list[list]:
    if n < 1:
        raise ValueError("n must be at least 1")
    out, cur = [], []
    for x in items:
        cur.append(x)
        if len(cur) == n:
            out.append(cur)
            cur = []
    if cur:
        out.append(cur)
    return out`,
    wrong: [
      `def chunks(items, n):
    if n < 1:
        raise ValueError
    return [items[i:i + n] for i in range(0, len(items), n)]`,
    ],
  },
  {
    id: "round_half_up",
    level: 2,
    fn: "round_half_up",
    tests: [
      'assert round_half_up("2.5", 0) == "3"',
      'assert round_half_up("-2.5", 0) == "-3"',
      'assert round_half_up("2.675", 2) == "2.68"',
      'assert round_half_up("1.005", 2) == "1.01"',
      'assert round_half_up("0.125", 2) == "0.13"',
      'assert round_half_up("1.2", 3) == "1.200"',
      'assert round_half_up("10", 1) == "10.0"',
      'assert round_half_up("-0.005", 2) == "-0.01"',
    ],
    reference: `from decimal import Decimal, ROUND_HALF_UP
def round_half_up(value: str, digits: int) -> str:
    q = Decimal(1).scaleb(-digits)
    return f"{Decimal(value).quantize(q, rounding=ROUND_HALF_UP):f}"`,
    wrong: [`def round_half_up(value, digits):\n    return f"{round(float(value), digits):.{digits}f}"`],
  },
  {
    id: "parse_kv",
    level: 2,
    fn: "parse_kv",
    tests: [
      `assert parse_kv('a=1 b="two words" c=') == {"a": "1", "b": "two words", "c": ""}`,
      `assert parse_kv("x=1 x=2") == {"x": "2"}`,
      `assert parse_kv("") == {}`,
      `assert parse_kv('a="b=c d"') == {"a": "b=c d"}`,
      `assert parse_kv("a=1   b=2") == {"a": "1", "b": "2"}`,
      `assert parse_kv('q=""') == {"q": ""}`,
    ],
    reference: `import re
def parse_kv(line: str) -> dict[str, str]:
    out = {}
    for k, quoted, plain in re.findall(r'([^\\s=]+)=(?:"([^"]*)"|(\\S*))', line):
        out[k] = quoted or plain
    return out`,
    wrong: [
      `def parse_kv(line):
    out = {}
    for pair in line.split():
        k, _, v = pair.partition("=")
        out[k] = v.strip('"')
    return out`,
    ],
  },
  {
    id: "merge_intervals",
    level: 3,
    fn: "merge_intervals",
    tests: [
      "assert merge_intervals([(1, 3), (2, 6), (8, 10), (10, 12)]) == [(1, 6), (8, 12)]",
      "assert merge_intervals([(5, 6), (1, 2)]) == [(1, 2), (5, 6)]",
      "assert merge_intervals([(1, 10), (2, 3)]) == [(1, 10)]",
      "assert merge_intervals([]) == []",
      "x = [(3, 4), (1, 2)]\nmerge_intervals(x)\nassert x == [(3, 4), (1, 2)]",
      "r = merge_intervals([(1, 2), (2, 3)])\nassert r == [(1, 3)] and isinstance(r[0], tuple)",
    ],
    reference: `def merge_intervals(intervals):
    out = []
    for start, end in sorted(intervals):
        if out and start <= out[-1][1]:
            out[-1] = (out[-1][0], max(out[-1][1], end))
        else:
            out.append((start, end))
    return out`,
    wrong: [
      `def merge_intervals(intervals):
    out = []
    for start, end in sorted(intervals):
        if out and start <= out[-1][1]:
            out[-1] = (out[-1][0], end)
        else:
            out.append((start, end))
    return out`,
    ],
  },
  {
    id: "add_months",
    level: 3,
    fn: "add_months",
    tests: [
      "assert add_months(_dt.date(2024, 1, 31), 1) == _dt.date(2024, 2, 29)",
      "assert add_months(_dt.date(2023, 1, 31), 1) == _dt.date(2023, 2, 28)",
      "assert add_months(_dt.date(2024, 3, 31), -1) == _dt.date(2024, 2, 29)",
      "assert add_months(_dt.date(2024, 12, 15), 1) == _dt.date(2025, 1, 15)",
      "assert add_months(_dt.date(2024, 1, 15), -1) == _dt.date(2023, 12, 15)",
      "assert add_months(_dt.date(2024, 5, 31), 13) == _dt.date(2025, 6, 30)",
      "assert add_months(_dt.date(2024, 1, 1), -25) == _dt.date(2021, 12, 1)",
      "assert add_months(_dt.date(2024, 6, 15), 0) == _dt.date(2024, 6, 15)",
    ],
    reference: `import calendar, datetime
def add_months(d, months):
    total = d.year * 12 + (d.month - 1) + months
    year, month = total // 12, total % 12 + 1
    return datetime.date(year, month, min(d.day, calendar.monthrange(year, month)[1]))`,
    wrong: [
      `import datetime
def add_months(d, months):
    return d + datetime.timedelta(days=30 * months)`,
    ],
  },
  {
    id: "top_k_words",
    level: 3,
    fn: "top_k_words",
    tests: [
      'assert top_k_words("b a b a c", 2) == [("a", 2), ("b", 2)]',
      `assert top_k_words("Don't don't STOP", 1) == [("don't", 2)]`,
      'assert top_k_words("one, two; two!", 5) == [("two", 2), ("one", 1)]',
      'assert top_k_words("", 3) == []',
      'assert top_k_words("x1y x", 1) == [("x", 2)]',
      'assert top_k_words("z y x", 2) == [("x", 1), ("y", 1)]',
    ],
    reference: `import re
from collections import Counter
def top_k_words(text, k):
    c = Counter(w.lower() for w in re.findall(r"[A-Za-z']+", text))
    return sorted(c.items(), key=lambda kv: (-kv[1], kv[0]))[:k]`,
    wrong: [
      `import re
from collections import Counter
def top_k_words(text, k):
    return Counter(w.lower() for w in re.findall(r"[A-Za-z']+", text)).most_common(k)`,
    ],
  },
  {
    id: "flatten",
    level: 4,
    fn: "flatten",
    tests: [
      'assert flatten({"a": {"b": 1}, "c": [{"d": 2}, 3], "e": {}}) == {"a.b": 1, "c.0.d": 2, "c.1": 3, "e": {}}',
      'assert flatten({}) == {}',
      'assert flatten({"x": [[1]]}) == {"x.0.0": 1}',
      'assert flatten({"a": {"b": {"c": 1}}}, sep="/") == {"a/b/c": 1}',
      'assert flatten({"l": [], "n": None}) == {"l": [], "n": None}',
      'assert flatten({"a": [{"b": []}]}) == {"a.0.b": []}',
    ],
    reference: `def flatten(obj, sep="."):
    out = {}
    def walk(v, path):
        if isinstance(v, dict) and v:
            for k, x in v.items():
                walk(x, path + [str(k)])
        elif isinstance(v, list) and v:
            for i, x in enumerate(v):
                walk(x, path + [str(i)])
        else:
            out[sep.join(path)] = v
    for k, v in obj.items():
        walk(v, [str(k)])
    return out`,
    wrong: [
      `def flatten(obj, sep="."):
    out = {}
    for k, v in obj.items():
        if isinstance(v, dict):
            for k2, v2 in flatten(v, sep).items():
                out[f"{k}{sep}{k2}"] = v2
        else:
            out[k] = v
    return out`,
    ],
  },
  {
    id: "lru",
    level: 4,
    fn: "lru",
    tests: [
      `calls = []
@lru(2)
def f(x):
    calls.append(x)
    return x * 2
assert [f(1), f(2), f(1), f(3), f(2)] == [2, 4, 2, 6, 4]
assert calls == [1, 2, 3, 2]`,
      `calls = []
@lru(1)
def f(x):
    calls.append(x)
    return x
f(1); f(1); f(2); f(1)
assert calls == [1, 2, 1]`,
      `calls = []
@lru(2)
def g(a, b):
    calls.append((a, b))
    return a + b
assert g(1, 2) == 3 and g(1, 2) == 3 and g(2, 1) == 3
assert calls == [(1, 2), (2, 1)]`,
      `@lru(2)
def named(x):
    return x
assert named.__name__ == "named"`,
      `assert "lru_cache" not in __answer_source__ and "functools.cache" not in __answer_source__`,
    ],
    reference: `from collections import OrderedDict
from functools import wraps
def lru(maxsize):
    def deco(fn):
        cache = OrderedDict()
        @wraps(fn)
        def inner(*args):
            if args in cache:
                cache.move_to_end(args)
                return cache[args]
            value = fn(*args)
            cache[args] = value
            if len(cache) > maxsize:
                cache.popitem(last=False)
            return value
        return inner
    return deco`,
    wrong: [
      `from collections import OrderedDict
from functools import wraps
def lru(maxsize):
    def deco(fn):
        cache = OrderedDict()
        @wraps(fn)
        def inner(*args):
            if args in cache:
                return cache[args]
            value = fn(*args)
            cache[args] = value
            if len(cache) > maxsize:
                cache.popitem(last=False)
            return value
        return inner
    return deco`,
    ],
  },
];
