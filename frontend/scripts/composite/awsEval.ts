// Small evaluators for AWS configuration, so that any policy or pattern that behaves
// correctly passes, however it is written. They implement the documented rules for the
// features the keys touch and reject what they do not recognize. A condition operator
// outside this list counts as failing to match.

type Json = Record<string, unknown>;

const asList = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

// ─── Wildcards ──────────────────────────────────────────────────────────────

const escapeRegex = (text: string) => text.replace(/[.+*?^${}()|[\]\\]/g, "\\$&");

function wildcard(pattern: string, value: string, ignoreCase = false): boolean {
  const body = escapeRegex(pattern).replace(/\\\*/g, "[\\s\\S]*").replace(/\\\?/g, "[\\s\\S]");
  return new RegExp(`^${body}$`, ignoreCase ? "i" : "").test(value);
}

// ─── IAM ────────────────────────────────────────────────────────────────────

export type IamRequest = {
  action: string;
  resource?: string;
  /** The caller's ARN, for policies that carry a Principal. */
  principal?: string;
  /** Condition keys present on the request. A key left out is absent. */
  context?: Record<string, string>;
};

export type IamDecision = "allow" | "deny" | "implicit";

function substitute(text: string, context: Record<string, string>, version: unknown): string | null {
  // Policy variables exist only in the 2012-10-17 language. Elsewhere ${x} is literal text.
  if (version !== "2012-10-17") return text;
  let missing = false;
  const out = text.replace(/\$\{([^}]+)\}/g, (_, key: string) => {
    const value = context[key];
    if (value === undefined) missing = true;
    return value ?? "";
  });
  return missing ? null : out;
}

function matchPatterns(patterns: unknown, value: string, context: Record<string, string>, version: unknown, ignoreCase: boolean): boolean {
  return asList(patterns as string | string[]).some((p) => {
    const text = substitute(String(p), context, version);
    return text !== null && wildcard(text, value, ignoreCase);
  });
}

function principalMatches(principal: unknown, caller: string | undefined): boolean {
  if (principal === undefined) return true; // Identity policies carry none.
  if (caller === undefined) return false;
  if (principal === "*") return true;
  const account = /^arn:aws:\w+::(\d{12}):/.exec(caller)?.[1];
  return asList((principal as Json).AWS as string | string[]).some(
    (p) => p === "*" || p === caller || p === account || p === `arn:aws:iam::${account}:root`
  );
}

const NEGATED = /^(StringNot|ArnNot|NotIp)/;

function conditionHolds(operator: string, key: string, wanted: unknown, context: Record<string, string>, version: unknown): boolean {
  const ifExists = operator.endsWith("IfExists");
  const op = ifExists ? operator.slice(0, -"IfExists".length) : operator;
  const present = Object.prototype.hasOwnProperty.call(context, key);
  const wants = asList(wanted as string | string[]).map((w) => substitute(String(w), context, version));

  if (op === "Null") return wants.some((w) => (w === "true") === !present);
  if (!present) return ifExists || NEGATED.test(op);

  const value = context[key];
  const anyEqual = (ignoreCase = false) =>
    wants.some((w) => w !== null && (ignoreCase ? w.toLowerCase() === value.toLowerCase() : w === value));
  const anyLike = () => wants.some((w) => w !== null && wildcard(w, value));
  switch (op) {
    case "StringEquals":
    case "ArnEquals":
      return op === "ArnEquals" ? anyLike() : anyEqual();
    case "StringNotEquals":
      return !anyEqual();
    case "StringEqualsIgnoreCase":
      return anyEqual(true);
    case "StringNotEqualsIgnoreCase":
      return !anyEqual(true);
    case "StringLike":
    case "ArnLike":
      return anyLike();
    case "StringNotLike":
    case "ArnNotLike":
    case "ArnNotEquals":
      return !anyLike();
    case "Bool":
      return wants.some((w) => w !== null && w.toLowerCase() === value.toLowerCase());
    default:
      return false;
  }
}

function statementApplies(s: Json, req: IamRequest, version: unknown): boolean {
  const context = req.context ?? {};
  if (!principalMatches(s.Principal, req.principal)) return false;

  if (s.Action !== undefined) {
    if (!matchPatterns(s.Action, req.action, context, version, true)) return false;
  } else if (s.NotAction !== undefined) {
    if (matchPatterns(s.NotAction, req.action, context, version, true)) return false;
  } else {
    return false;
  }

  // A trust policy has no Resource, and no request against it names one.
  if (req.resource !== undefined) {
    if (s.Resource !== undefined) {
      if (!matchPatterns(s.Resource, req.resource, context, version, false)) return false;
    } else if (s.NotResource !== undefined) {
      if (matchPatterns(s.NotResource, req.resource, context, version, false)) return false;
    } else {
      return false;
    }
  }

  for (const [operator, entries] of Object.entries((s.Condition ?? {}) as Record<string, Json>)) {
    for (const [key, wanted] of Object.entries(entries)) {
      if (!conditionHolds(operator, key, wanted, context, version)) return false;
    }
  }
  return true;
}

export function evaluateIam(policy: unknown, req: IamRequest): IamDecision {
  const doc = policy as Json;
  let decision: IamDecision = "implicit";
  for (const statement of asList(doc.Statement as Json | Json[])) {
    if (!statementApplies(statement, req, doc.Version)) continue;
    if (statement.Effect === "Deny") return "deny";
    if (statement.Effect === "Allow") decision = "allow";
  }
  return decision;
}

/** Each case is [what the request is, the decision it must get]. Returns the first miss. */
export function checkIam(policy: unknown, cases: [IamRequest, boolean][]): string | null {
  if (!policy || typeof policy !== "object" || (policy as Json).Statement === undefined) {
    return "not a policy document";
  }
  for (const [req, allowed] of cases) {
    const got = evaluateIam(policy, req) === "allow";
    if (got !== allowed) {
      const context = req.context ? ` ${JSON.stringify(req.context)}` : "";
      const who = req.principal ? ` by ${req.principal}` : "";
      return `${req.action}${req.resource ? ` on ${req.resource}` : ""}${who}${context} should be ${allowed ? "allowed" : "refused"}`;
    }
  }
  return null;
}

// ─── EventBridge ────────────────────────────────────────────────────────────

function leafMatches(rule: unknown, value: unknown): boolean {
  if (rule === null || typeof rule !== "object") return rule === value;
  const r = rule as Json;
  const [name] = Object.keys(r);
  const text = typeof value === "string" ? value : null;
  switch (name) {
    case "prefix":
      return text !== null && text.startsWith(String(r.prefix));
    case "suffix":
      return text !== null && text.endsWith(String(r.suffix));
    case "wildcard":
      // EventBridge wildcards have no "?", so split on stars and match literally.
      return text !== null && new RegExp(`^${String(r.wildcard).split("*").map(escapeRegex).join("[\\s\\S]*")}$`).test(text);
    case "equals-ignore-case":
      return text !== null && text.toLowerCase() === String(r[name]).toLowerCase();
    case "anything-but":
      return value !== undefined && !asList(r[name]).includes(value);
    case "numeric": {
      if (typeof value !== "number") return false;
      const terms = r.numeric as (string | number)[];
      for (let i = 0; i < terms.length; i += 2) {
        const limit = terms[i + 1] as number;
        const ok = { ">": value > limit, ">=": value >= limit, "<": value < limit, "<=": value <= limit, "=": value === limit }[terms[i] as string];
        if (!ok) return false;
      }
      return true;
    }
    default:
      return false;
  }
}

/** Throws on a shape EventBridge refuses: every leaf of a pattern must be an array. */
export function matchEventPattern(pattern: unknown, event: unknown): boolean {
  if (!pattern || typeof pattern !== "object" || Array.isArray(pattern)) throw new Error("a pattern is an object");
  const data = (event ?? {}) as Json;
  for (const [field, rule] of Object.entries(pattern as Json)) {
    if (Array.isArray(rule)) {
      const hit = rule.some((r) =>
        r && typeof r === "object" && "exists" in r ? r.exists === (data[field] !== undefined) : leafMatches(r, data[field])
      );
      if (!hit) return false;
    } else if (rule && typeof rule === "object") {
      if (!matchEventPattern(rule, data[field])) return false;
    } else {
      throw new Error(`the value of ${field} must be an array`);
    }
  }
  return true;
}

// ─── DynamoDB ───────────────────────────────────────────────────────────────

/** Replace #names and :values with what they stand for, and strip all spacing. */
export function resolveExpression(expression: string, names: Record<string, string>, values: Record<string, Json>): string {
  return expression
    .replace(/#\w+/g, (m) => {
      if (!names[m]) throw new Error(`${m} is not defined`);
      return names[m];
    })
    .replace(/:\w+/g, (m) => {
      const v = values[m];
      if (!v) throw new Error(`${m} is not defined`);
      const [[type, value]] = Object.entries(v);
      return `${type}\u0001${String(value)}`;
    })
    .replace(/\s*([=(),])\s*/g, "$1")
    .trim();
}

// ─── CIDR ───────────────────────────────────────────────────────────────────

export function parseCidr(text: unknown): { start: number; prefix: number; size: number } | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(String(text));
  if (!m) return null;
  const octets = m.slice(1, 5).map(Number);
  const prefix = Number(m[5]);
  if (octets.some((o) => o > 255) || prefix > 32) return null;
  const start = octets.reduce((n, o) => n * 256 + o, 0);
  const size = 2 ** (32 - prefix);
  return start % size === 0 ? { start, prefix, size } : null;
}
