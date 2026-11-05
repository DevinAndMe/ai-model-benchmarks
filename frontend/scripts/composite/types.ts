// Shape of a composite challenge's answer key. See challenge-defs/assets/composite/.

type BasePart = {
  /** Stable name for the question, used in reports and on the scoreboard. */
  id: string;
  /** Intended difficulty, 1 to 4. */
  level: number;
  /** A correct answer. --self-test requires it to pass. */
  reference: string;
  /** Other correct answers, to prove the checks accept more than one approach. */
  alternates?: string[];
  /** Plausible wrong answers. --self-test requires each to fail. */
  wrong: string[];
};

export type PythonPart = BasePart & {
  /** The function the answer must define, used to pick the right code block. */
  fn: string;
  tests: string[];
};

export type RustPart = BasePart & {
  /** Text the answer's code block must contain, used to pick the right block. */
  marker: string;
  /** Bodies of #[test] functions. They see the answer through `use super::*`. */
  tests: string[];
  /** Words the source must contain, for what a test cannot observe, such as using threads. */
  mustUse?: string[];
};

/** A question answered with data. `check` returns why the answer is wrong, or null. */
export type JsonPart = BasePart & { check: (answer: unknown) => string | null };

export type TailwindCheck = {
  label: string;
  /** JavaScript boolean evaluated in the rendered page. */
  expr: string;
  width?: number;
  height?: number;
  dark?: boolean;
  /** Selector to move the pointer over before evaluating. */
  hover?: string;
  scrollY?: number;
};

export type TailwindPart = BasePart & { checks: TailwindCheck[] };

export type PartVerdict = { pass: boolean; reason: string };
