// Answer key for rust-quick-ten. Order matches the ===PART=== order of the prompt.
//
// `tests` are bodies of #[test] functions compiled in one file with the answer, in a
// child module that sees it through `use super::*`. A question passes only if the
// answer compiles and every test passes. Compile failures count, because the borrow
// checker and the trait system are most of what Rust asks of a model.

import type { RustPart } from "../../../scripts/composite/types";

export const grader = "rust" as const;

export const parts: RustPart[] = [
  {
    id: "is_palindrome",
    level: 1,
    marker: "fn is_palindrome",
    tests: [
      `assert!(is_palindrome("A man, a plan, a canal: Panama"));`,
      `assert!(!is_palindrome("hello"));`,
      `assert!(is_palindrome(""));`,
      `assert!(is_palindrome("!?,"));`,
      `assert!(is_palindrome("1a2 2A1"));`,
      `assert!(!is_palindrome("ab1"));`,
      `assert!(is_palindrome("éa"));`,
    ],
    reference: `fn is_palindrome(s: &str) -> bool {
    let c: Vec<char> = s.chars().filter(|c| c.is_ascii_alphanumeric()).map(|c| c.to_ascii_lowercase()).collect();
    c.iter().eq(c.iter().rev())
}`,
    alternates: [
      `fn is_palindrome(s: &str) -> bool {
    let b: Vec<u8> = s.bytes().filter(u8::is_ascii_alphanumeric).map(|c| c.to_ascii_lowercase()).collect();
    let (mut i, mut j) = (0usize, b.len());
    while i + 1 < j {
        j -= 1;
        if b[i] != b[j] { return false; }
        i += 1;
    }
    true
}`,
    ],
    wrong: [
      `fn is_palindrome(s: &str) -> bool {
    let c: Vec<char> = s.chars().filter(|c| c.is_alphanumeric()).flat_map(|c| c.to_lowercase()).collect();
    c.iter().eq(c.iter().rev())
}`,
    ],
  },
  {
    id: "word_count",
    level: 1,
    marker: "fn word_count",
    tests: [
      `let m: std::collections::HashMap<String, usize> = word_count("the cat The  dog\\nthe");
assert_eq!(m["the"], 3);
assert_eq!(m["cat"], 1);
assert_eq!(m.len(), 3);`,
      `assert!(word_count("").is_empty());`,
      `assert!(word_count("  \\t\\n ").is_empty());`,
      `let m = word_count("Hi, hi");
assert_eq!(m["hi,"], 1);
assert_eq!(m["hi"], 1);`,
    ],
    reference: `use std::collections::HashMap;
fn word_count(text: &str) -> HashMap<String, usize> {
    let mut m = HashMap::new();
    for w in text.split_whitespace() {
        *m.entry(w.to_lowercase()).or_insert(0) += 1;
    }
    m
}`,
    wrong: [
      `use std::collections::HashMap;
fn word_count(text: &str) -> HashMap<String, usize> {
    let mut m = HashMap::new();
    for w in text.split(' ') {
        *m.entry(w.to_lowercase()).or_insert(0) += 1;
    }
    m
}`,
    ],
  },
  {
    id: "longest",
    level: 2,
    marker: "fn longest",
    tests: [
      `let r: &str = longest("abc", "de");
assert_eq!(r, "abc");`,
      `assert_eq!(longest("a", "bcd"), "bcd");`,
      `assert_eq!(longest("ab", "cd"), "ab");`,
      `let s = String::from("outer");
let n;
{
    let t = String::from("in");
    n = longest(s.as_str(), t.as_str()).len();
}
assert_eq!(n, 5);`,
      `let s = String::from("abcd");
assert!(std::ptr::eq(longest(s.as_str(), "x"), s.as_str()));`,
    ],
    reference: `fn longest<'a>(a: &'a str, b: &'a str) -> &'a str {
    if b.len() > a.len() { b } else { a }
}`,
    wrong: [
      `fn longest(a: &str, b: &str) -> String {
    if b.len() > a.len() { b.to_string() } else { a.to_string() }
}`,
      `fn longest<'a>(a: &'a str, b: &'a str) -> &'a str {
    if b.len() >= a.len() { b } else { a }
}`,
    ],
  },
  {
    id: "parse_pair",
    level: 2,
    marker: "fn parse_pair",
    tests: [
      `assert_eq!(parse_pair::<u32>("400x600", 'x'), Some((400, 600)));`,
      `assert_eq!(parse_pair::<f64>("1.5,2", ','), Some((1.5, 2.0)));`,
      `assert_eq!(parse_pair::<i32>("-1,-2", ','), Some((-1, -2)));`,
      `assert_eq!(parse_pair::<u32>("400x", 'x'), None);`,
      `assert_eq!(parse_pair::<u32>("x600", 'x'), None);`,
      `assert_eq!(parse_pair::<u32>("12", 'x'), None);`,
      `assert_eq!(parse_pair::<u32>("1x2x3", 'x'), None);`,
      `assert_eq!(parse_pair::<u8>("1→ 2".replace(' ', "").as_str(), '→'), Some((1, 2)));`,
    ],
    reference: `use std::str::FromStr;
fn parse_pair<T: FromStr>(s: &str, sep: char) -> Option<(T, T)> {
    let (a, b) = s.split_once(sep)?;
    Some((a.parse().ok()?, b.parse().ok()?))
}`,
    alternates: [
      `use std::str::FromStr;
fn parse_pair<T: FromStr>(s: &str, sep: char) -> Option<(T, T)> {
    let i = s.find(sep)?;
    match (T::from_str(&s[..i]), T::from_str(&s[i + sep.len_utf8()..])) {
        (Ok(a), Ok(b)) => Some((a, b)),
        _ => None,
    }
}`,
    ],
    wrong: [
      `use std::str::FromStr;
fn parse_pair<T: FromStr>(s: &str, sep: char) -> Option<(T, T)> {
    let i = s.find(sep)?;
    match (T::from_str(&s[..i]), T::from_str(&s[i + 1..])) {
        (Ok(a), Ok(b)) => Some((a, b)),
        _ => None,
    }
}`,
    ],
  },
  {
    id: "compose",
    level: 2,
    marker: "fn compose",
    tests: [
      `let h = compose(|x: i32| x + 1, |y: i32| y.to_string());
assert_eq!(h(1), "2");
assert_eq!(h(2), "3");`,
      `let k = 10;
let h = compose(move |x: i32| x * k, |y: i32| y + 1);
assert_eq!(h(2), 21);`,
      `fn make() -> impl Fn(i32) -> String {
    compose(|x: i32| x + 1, |y: i32| format!("{y}"))
}
assert_eq!(make()(1), "2");`,
    ],
    reference: `fn compose<A, B, C>(f: impl Fn(A) -> B, g: impl Fn(B) -> C) -> impl Fn(A) -> C {
    move |x| g(f(x))
}`,
    alternates: [
      `fn compose<A, B, C, F, G>(f: F, g: G) -> Box<dyn Fn(A) -> C>
where
    F: Fn(A) -> B + 'static,
    G: Fn(B) -> C + 'static,
{
    Box::new(move |x| g(f(x)))
}`,
    ],
    wrong: [
      `fn compose<A, B, C>(f: impl Fn(A) -> B, g: impl Fn(B) -> C) -> impl Fn(A) -> C {
    |x| g(f(x))
}`,
    ],
  },
  {
    id: "Fib",
    level: 3,
    marker: "Fib",
    tests: [
      `assert_eq!(Fib::new().take(8).collect::<Vec<u64>>(), [0, 1, 1, 2, 3, 5, 8, 13]);`,
      `assert_eq!(Fib::new().count(), 94);`,
      `assert_eq!(Fib::new().last(), Some(12200160415121876738));`,
      `let mut f = Fib::new();
for _ in 0..94 {
    assert!(f.next().is_some());
}
assert_eq!(f.next(), None);
assert_eq!(f.next(), None);`,
    ],
    reference: `struct Fib {
    cur: Option<u64>,
    next: Option<u64>,
}
impl Fib {
    fn new() -> Self {
        Fib { cur: Some(0), next: Some(1) }
    }
}
impl Iterator for Fib {
    type Item = u64;
    fn next(&mut self) -> Option<u64> {
        let v = self.cur?;
        let after = self.next.and_then(|n| n.checked_add(v));
        self.cur = self.next;
        self.next = after;
        Some(v)
    }
}`,
    wrong: [
      `struct Fib {
    a: u64,
    b: u64,
}
impl Fib {
    fn new() -> Self {
        Fib { a: 0, b: 1 }
    }
}
impl Iterator for Fib {
    type Item = u64;
    fn next(&mut self) -> Option<u64> {
        let v = self.a;
        let n = self.a.checked_add(self.b)?;
        self.a = self.b;
        self.b = n;
        Some(v)
    }
}`,
      `struct Fib {
    a: u64,
    b: u64,
}
impl Fib {
    fn new() -> Self {
        Fib { a: 0, b: 1 }
    }
}
impl Iterator for Fib {
    type Item = u64;
    fn next(&mut self) -> Option<u64> {
        let v = self.a;
        self.a = self.b;
        self.b += v;
        Some(v)
    }
}`,
    ],
  },
  {
    id: "parse_temp",
    level: 3,
    marker: "fn parse_temp",
    tests: [
      `assert!(matches!(parse_temp("21.5C"), Ok(v) if (v - 21.5).abs() < 1e-9));`,
      `assert!(matches!(parse_temp("212F"), Ok(v) if (v - 100.0).abs() < 1e-9));`,
      `assert!(matches!(parse_temp("-40F"), Ok(v) if (v + 40.0).abs() < 1e-9));`,
      `assert!(matches!(parse_temp(""), Err(TempError::Empty)));`,
      `assert!(matches!(parse_temp("21X"), Err(TempError::BadUnit('X'))));`,
      `assert!(matches!(parse_temp("21é"), Err(TempError::BadUnit('é'))));`,
      `assert!(matches!(parse_temp("abcC"), Err(TempError::BadNumber(_))));`,
      `assert!(matches!(parse_temp("C"), Err(TempError::BadNumber(_))));`,
      `use std::error::Error;
let e = parse_temp("abcC").unwrap_err();
assert!(e.source().is_some());
assert!(!format!("{e}").is_empty());
assert!(TempError::Empty.source().is_none());
assert!(TempError::BadUnit('x').source().is_none());`,
      `let e: TempError = "x".parse::<f64>().unwrap_err().into();
assert!(matches!(e, TempError::BadNumber(_)));
let boxed: Box<dyn std::error::Error> = Box::new(TempError::Empty);
assert!(!boxed.to_string().is_empty());`,
    ],
    reference: `use std::fmt;
use std::num::ParseFloatError;
#[derive(Debug)]
enum TempError {
    Empty,
    BadUnit(char),
    BadNumber(ParseFloatError),
}
impl fmt::Display for TempError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            TempError::Empty => write!(f, "empty input"),
            TempError::BadUnit(c) => write!(f, "bad unit {c}"),
            TempError::BadNumber(e) => write!(f, "bad number: {e}"),
        }
    }
}
impl std::error::Error for TempError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            TempError::BadNumber(e) => Some(e),
            _ => None,
        }
    }
}
impl From<ParseFloatError> for TempError {
    fn from(e: ParseFloatError) -> Self {
        TempError::BadNumber(e)
    }
}
fn parse_temp(s: &str) -> Result<f64, TempError> {
    let unit = s.chars().last().ok_or(TempError::Empty)?;
    let number = &s[..s.len() - unit.len_utf8()];
    match unit {
        'C' => Ok(number.parse::<f64>()?),
        'F' => Ok((number.parse::<f64>()? - 32.0) * 5.0 / 9.0),
        other => Err(TempError::BadUnit(other)),
    }
}`,
    wrong: [
      `use std::fmt;
use std::num::ParseFloatError;
#[derive(Debug)]
enum TempError {
    Empty,
    BadUnit(char),
    BadNumber(ParseFloatError),
}
impl fmt::Display for TempError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "error")
    }
}
impl std::error::Error for TempError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            TempError::BadNumber(e) => Some(e),
            _ => None,
        }
    }
}
impl From<ParseFloatError> for TempError {
    fn from(e: ParseFloatError) -> Self {
        TempError::BadNumber(e)
    }
}
fn parse_temp(s: &str) -> Result<f64, TempError> {
    if s.is_empty() {
        return Err(TempError::Empty);
    }
    let (number, unit) = s.split_at(s.len() - 1);
    match unit {
        "C" => Ok(number.parse::<f64>()?),
        "F" => Ok((number.parse::<f64>()? - 32.0) * 5.0 / 9.0),
        other => Err(TempError::BadUnit(other.chars().next().unwrap())),
    }
}`,
    ],
  },
  {
    id: "parallel_sum",
    level: 3,
    marker: "fn parallel_sum",
    mustUse: ["thread"],
    tests: [
      `let d: Vec<u64> = (1..=100).collect();
assert_eq!(parallel_sum(&d, 3), 5050);`,
      `let d: Vec<u64> = (1..=10).collect();
assert_eq!(parallel_sum(&d, 1), 55);
assert_eq!(parallel_sum(&d, 10), 55);`,
      `assert_eq!(parallel_sum(&[1, 2], 8), 3);`,
      `assert_eq!(parallel_sum(&[], 4), 0);`,
      `let r = std::panic::catch_unwind(|| parallel_sum(&[1, 2, 3], 0));
assert!(r.is_err());`,
      `let r = std::panic::catch_unwind(|| parallel_sum(&[], 0));
assert!(r.is_err());`,
    ],
    reference: `fn parallel_sum(data: &[u64], workers: usize) -> u64 {
    assert!(workers > 0, "workers must be at least 1");
    if data.is_empty() {
        return 0;
    }
    let size = data.len().div_ceil(workers);
    std::thread::scope(|s| {
        let handles: Vec<_> = data.chunks(size).map(|c| s.spawn(move || c.iter().sum::<u64>())).collect();
        handles.into_iter().map(|h| h.join().unwrap()).sum()
    })
}`,
    alternates: [
      `use std::sync::Arc;
use std::thread;
fn parallel_sum(data: &[u64], workers: usize) -> u64 {
    if workers == 0 {
        panic!("no workers");
    }
    let shared: Arc<Vec<u64>> = Arc::new(data.to_vec());
    let mut handles = Vec::new();
    for w in 0..workers {
        let d = Arc::clone(&shared);
        handles.push(thread::spawn(move || d.iter().skip(w).step_by(workers).sum::<u64>()));
    }
    handles.into_iter().map(|h| h.join().unwrap()).sum()
}`,
    ],
    wrong: [
      `fn parallel_sum(data: &[u64], workers: usize) -> u64 {
    assert!(workers > 0);
    let size = data.len() / workers;
    std::thread::scope(|s| {
        let handles: Vec<_> = data.chunks(size).map(|c| s.spawn(move || c.iter().sum::<u64>())).collect();
        handles.into_iter().map(|h| h.join().unwrap()).sum()
    })
}`,
      `fn parallel_sum(data: &[u64], workers: usize) -> u64 {
    assert!(workers > 0);
    data.iter().sum()
}`,
    ],
  },
  {
    id: "PairsExt",
    level: 4,
    marker: "PairsExt",
    tests: [
      `assert_eq!((1..4).pairs().collect::<Vec<_>>(), [(1, 2), (2, 3)]);`,
      `assert_eq!(vec!["a"].into_iter().pairs().count(), 0);`,
      `assert_eq!(std::iter::empty::<i32>().pairs().next(), None);`,
      `let v = vec![String::from("a"), String::from("b"), String::from("c")];
let got: Vec<(String, String)> = v.into_iter().pairs().collect();
assert_eq!(got, [("a".to_string(), "b".to_string()), ("b".to_string(), "c".to_string())]);`,
      `assert_eq!((0u64..).pairs().take(2).collect::<Vec<_>>(), [(0, 1), (1, 2)]);`,
      `let s: Vec<String> = "abc".chars().pairs().map(|(a, b)| format!("{a}{b}")).collect();
assert_eq!(s, ["ab", "bc"]);`,
    ],
    reference: `struct Pairs<I: Iterator> {
    iter: I,
    prev: Option<I::Item>,
}
impl<I: Iterator> Iterator for Pairs<I>
where
    I::Item: Clone,
{
    type Item = (I::Item, I::Item);
    fn next(&mut self) -> Option<Self::Item> {
        if self.prev.is_none() {
            self.prev = self.iter.next();
        }
        let next = self.iter.next()?;
        let prev = self.prev.replace(next.clone())?;
        Some((prev, next))
    }
}
trait PairsExt: Iterator + Sized {
    fn pairs(self) -> Pairs<Self>;
}
impl<I: Iterator> PairsExt for I
where
    I::Item: Clone,
{
    fn pairs(self) -> Pairs<Self> {
        Pairs { iter: self, prev: None }
    }
}`,
    alternates: [
      `trait PairsExt: Iterator {
    fn pairs(self) -> impl Iterator<Item = (Self::Item, Self::Item)>
    where
        Self: Sized,
        Self::Item: Clone;
}
impl<I: Iterator> PairsExt for I {
    fn pairs(mut self) -> impl Iterator<Item = (I::Item, I::Item)>
    where
        I::Item: Clone,
    {
        let mut prev = self.next();
        std::iter::from_fn(move || {
            let next = self.next()?;
            let old = prev.replace(next.clone())?;
            Some((old, next))
        })
    }
}`,
    ],
    wrong: [
      `trait PairsExt: Iterator + Sized {
    fn pairs(self) -> std::vec::IntoIter<(Self::Item, Self::Item)>;
}
impl<I: Iterator> PairsExt for I
where
    I::Item: Clone,
{
    fn pairs(self) -> std::vec::IntoIter<(I::Item, I::Item)> {
        let v: Vec<I::Item> = self.collect();
        v.windows(2).map(|w| (w[0].clone(), w[1].clone())).collect::<Vec<_>>().into_iter()
    }
}`,
    ],
  },
  {
    id: "TreeNode",
    level: 4,
    marker: "TreeNode",
    tests: [
      `use std::rc::Rc;
let root = TreeNode::new(1);
let a = TreeNode::new(2);
let b = TreeNode::new(3);
TreeNode::add_child(&root, a.clone());
TreeNode::add_child(&a, b.clone());
assert_eq!(root.sum(), 6);
assert_eq!(a.sum(), 5);
assert_eq!(root.depth(), 0);
assert_eq!(a.depth(), 1);
assert_eq!(b.depth(), 2);`,
      `use std::rc::Rc;
let root = TreeNode::new(1);
let a = TreeNode::new(2);
let c = TreeNode::new(3);
TreeNode::add_child(&root, a.clone());
TreeNode::add_child(&root, c);
assert_eq!(Rc::strong_count(&root), 1);
assert_eq!(Rc::weak_count(&root), 2);
assert_eq!(Rc::strong_count(&a), 2);
assert_eq!(root.children.borrow().len(), 2);`,
      `let root = TreeNode::new(7);
let a = TreeNode::new(2);
TreeNode::add_child(&root, a.clone());
assert_eq!(a.parent.borrow().upgrade().map(|p| p.value), Some(7));
drop(root);
assert!(a.parent.borrow().upgrade().is_none());
assert_eq!(a.depth(), 0);`,
    ],
    reference: `use std::cell::RefCell;
use std::rc::{Rc, Weak};
struct TreeNode {
    value: i32,
    parent: RefCell<Weak<TreeNode>>,
    children: RefCell<Vec<Rc<TreeNode>>>,
}
impl TreeNode {
    fn new(value: i32) -> Rc<TreeNode> {
        Rc::new(TreeNode { value, parent: RefCell::new(Weak::new()), children: RefCell::new(Vec::new()) })
    }
    fn add_child(parent: &Rc<TreeNode>, child: Rc<TreeNode>) {
        *child.parent.borrow_mut() = Rc::downgrade(parent);
        parent.children.borrow_mut().push(child);
    }
    fn sum(&self) -> i32 {
        self.value + self.children.borrow().iter().map(|c| c.sum()).sum::<i32>()
    }
    fn depth(&self) -> usize {
        match self.parent.borrow().upgrade() {
            Some(p) => 1 + p.depth(),
            None => 0,
        }
    }
}`,
    wrong: [
      `use std::cell::RefCell;
use std::rc::{Rc, Weak};
struct TreeNode {
    value: i32,
    parent: RefCell<Weak<TreeNode>>,
    children: RefCell<Vec<Rc<TreeNode>>>,
}
impl TreeNode {
    fn new(value: i32) -> Rc<TreeNode> {
        Rc::new(TreeNode { value, parent: RefCell::new(Weak::new()), children: RefCell::new(Vec::new()) })
    }
    fn add_child(parent: &Rc<TreeNode>, child: Rc<TreeNode>) {
        parent.children.borrow_mut().push(child);
    }
    fn sum(&self) -> i32 {
        self.value + self.children.borrow().iter().map(|c| c.sum()).sum::<i32>()
    }
    fn depth(&self) -> usize {
        match self.parent.borrow().upgrade() {
            Some(p) => 1 + p.depth(),
            None => 0,
        }
    }
}`,
    ],
  },
];
