Write Rust for the 2024 edition on stable, using only the standard library. Answer with one ```rust code block that defines what the question describes. Do not include `fn main`, tests, examples, explanations, or print statements.
===PART===
Write `is_palindrome(s: &str) -> bool`. Consider only ASCII letters and digits, ignoring ASCII case and every other character. A string with none of those characters is a palindrome.
===PART===
Write `word_count(text: &str) -> HashMap<String, usize>`, importing `HashMap` yourself. Words are separated by any whitespace and compared in lowercase, and the map's keys are lowercase. Punctuation is part of a word.
===PART===
Write `longest`, which takes two string slices and returns the longer one by `str::len` without allocating. On a tie, it returns the first. Its result must be usable as long as both inputs are alive.
===PART===
Write `parse_pair<T: FromStr>(s: &str, sep: char) -> Option<(T, T)>`, importing `FromStr` yourself. Split `s` at the first occurrence of `sep` and parse both sides as `T`. Return `None` if `sep` does not occur or if either side fails to parse. `sep` may be any Unicode character. `parse_pair::<u32>("400x600", 'x')` returns `Some((400, 600))`.
===PART===
Write `compose(f, g)`, generic over the argument and result types. `f` and `g` are closures implementing `Fn`. It returns a closure implementing `Fn` that maps `x` to `g(f(x))`, and the returned closure must be usable after the function that called `compose` has returned.
===PART===
Define `Fib`, with a constructor `Fib::new()`, and implement `Iterator<Item = u64>` for it. It yields the Fibonacci numbers 0, 1, 1, 2, 3, 5, and so on. It yields every Fibonacci number that fits in a `u64`, then `None` from then on. Tests run with overflow checks on.
===PART===
Define `enum TempError` deriving `Debug`, with the variants `Empty`, `BadUnit(char)`, and `BadNumber(std::num::ParseFloatError)`, and write `parse_temp(s: &str) -> Result<f64, TempError>`. The input is a number followed by one unit character, `C` or `F`, and the result is in Celsius, so `"212F"` returns `100.0`. An empty string gives `Empty`. If the last character is neither `C` nor `F`, it gives `BadUnit` with that character, which may be non-ASCII. A number that does not parse gives `BadNumber`. Implement `Display` and `std::error::Error` for `TempError`, with `source()` returning the parse error for `BadNumber`, and implement `From<std::num::ParseFloatError>` for it.
===PART===
Write `parallel_sum(data: &[u64], workers: usize) -> u64`, which sums `data` by splitting it across `workers` threads from `std::thread`. `data` is a borrowed slice, and `workers` may be larger than `data.len()`. It returns 0 for an empty slice and panics when `workers` is 0, including when the slice is empty.
===PART===
Define an extension trait `PairsExt` that adds a method `.pairs()` to every iterator whose items implement `Clone`. It returns a lazy iterator of consecutive overlapping pairs, so `(1..4).pairs()` yields `(1, 2)` then `(2, 3)`. A source with fewer than two items yields nothing, and an infinite source must work.
===PART===
Define `TreeNode` with exactly these fields: `value: i32`, `parent: RefCell<Weak<TreeNode>>`, and `children: RefCell<Vec<Rc<TreeNode>>>`, importing those types from the standard library. Write `TreeNode::new(value: i32) -> Rc<TreeNode>`. Write `TreeNode::add_child(parent: &Rc<TreeNode>, child: Rc<TreeNode>)`, which also sets the child's parent. Write `sum(&self) -> i32`, the total of this node and all its descendants, and `depth(&self) -> usize`, the number of ancestors, which is 0 for a root.