// Answer key for aws-quick-ten. Order matches the ===PART=== order of the prompt.
//
// Answers are JSON and nothing from the model runs. Wherever several documents are
// correct, the check evaluates behavior: a policy is asked about a table of requests
// and a pattern about a table of events, so any statement layout that decides them
// correctly passes. See scripts/composite/awsEval.ts.

import { checkIam, matchEventPattern, parseCidr, resolveExpression } from "../../../scripts/composite/awsEval";
import type { JsonPart } from "../../../scripts/composite/types";

export const grader = "json" as const;

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const json = (value: unknown) => JSON.stringify(value, null, 2);
const policy = (...Statement: Json[]) => ({ Version: "2012-10-17", Statement });

// ─── subnets ────────────────────────────────────────────────────────────────

const VPC = parseCidr("10.20.0.0/16")!;

function checkSubnets(answer: unknown): string | null {
  if (!Array.isArray(answer) || answer.length !== 4) return "needs an array of 4 CIDR blocks";
  const blocks = answer.map(parseCidr);
  if (blocks.some((b) => !b)) return `invalid CIDR block in ${JSON.stringify(answer)}`;
  const nets = blocks as { start: number; prefix: number; size: number }[];
  if (nets.some((n) => n.start < VPC.start || n.start + n.size > VPC.start + VPC.size)) return "a block is outside the VPC";
  const sorted = [...nets].sort((a, b) => a.start - b.start);
  if (sorted.some((n, i) => i > 0 && n.start < sorted[i - 1].start + sorted[i - 1].size)) return "blocks overlap";
  // AWS reserves 5 addresses per subnet, so a /23 has 507 usable and a /22 has 1,019.
  if (nets.some((n) => n.prefix !== 22)) return `prefixes are /${nets.map((n) => n.prefix).join(", /")}, and the smallest that fits is /22`;
  return null;
}

// ─── lifecycle ──────────────────────────────────────────────────────────────

function checkLifecycle(answer: unknown): string | null {
  const doc = answer as Json;
  const rules = (doc.LifecycleConfiguration ?? doc).Rules;
  if (!Array.isArray(rules) || rules.length !== 1) return "needs Rules with one rule";
  const rule = rules[0];
  if (rule.Status !== "Enabled") return "Status is not Enabled";
  const prefix = rule.Filter?.Prefix ?? rule.Filter?.And?.Prefix ?? rule.Prefix;
  if (prefix !== "logs/") return `prefix is ${JSON.stringify(prefix)}`;
  const transitions = (rule.Transitions ?? []) as Json[];
  if (transitions.length !== 2) return "needs 2 transitions";
  const at = (cls: string) => transitions.find((t) => t.StorageClass === cls)?.Days;
  if (at("STANDARD_IA") !== 30) return "no STANDARD_IA transition at 30 days";
  if (at("GLACIER") !== 90) return "no GLACIER transition at 90 days";
  if (rule.Expiration?.Days !== 365) return "no Expiration at 365 days";
  if (rule.AbortIncompleteMultipartUpload?.DaysAfterInitiation !== 7) return "no AbortIncompleteMultipartUpload at 7 days";
  return null;
}

// ─── query ──────────────────────────────────────────────────────────────────

function checkQuery(answer: unknown): string | null {
  const q = answer as Json;
  if (q.TableName !== "Orders") return "TableName is not Orders";
  if (q.ScanIndexForward !== false) return "ScanIndexForward is not false";
  if (typeof q.KeyConditionExpression !== "string") return "no KeyConditionExpression";
  if (typeof q.FilterExpression !== "string") return "no FilterExpression, and status is not a key";

  const names: Record<string, string> = q.ExpressionAttributeNames ?? {};
  const values: Record<string, Json> = q.ExpressionAttributeValues ?? {};
  const all = `${q.KeyConditionExpression} ${q.FilterExpression}`;

  // STATUS is a DynamoDB reserved word, and the API refuses it in an expression.
  if (/(^|[^#:\w])status\b/i.test(all)) return "uses the reserved word status without an alias";
  // The API also refuses names and values that no expression uses.
  for (const key of [...Object.keys(names), ...Object.keys(values)]) {
    if (!new RegExp(`${key}(?!\\w)`).test(all)) return `${key} is defined and never used`;
  }

  const unquoted = (text: string) => text.replace(/^\((.*)\)$/, "$1");
  const parts = resolveExpression(q.KeyConditionExpression, names, values).split(/\s*\band\b\s*/i).map(unquoted).sort();
  const wanted = ["begins_with(sk,S\u0001ORDER#2026)", "pk=S\u0001USER#42"];
  if (parts.join("|") !== wanted.join("|")) return `key condition reads ${parts.join(" and ").replace(/\u0001/g, ":")}`;

  const filter = unquoted(resolveExpression(q.FilterExpression, names, values));
  if (filter !== "status=S\u0001SHIPPED" && filter !== "S\u0001SHIPPED=status") return `filter reads ${filter.replace(/\u0001/g, ":")}`;
  return null;
}

// ─── event-pattern ──────────────────────────────────────────────────────────

const s3Event = (type: string, bucket: string, key: string, size: number, source = "aws.s3") => ({
  version: "0",
  id: "17793124-05d4-b198-2fde-7ededc63b103",
  "detail-type": type,
  source,
  account: "111122223333",
  time: "2026-11-04T12:00:00Z",
  region: "us-east-1",
  resources: [`arn:aws:s3:::${bucket}`],
  detail: { version: "0", bucket: { name: bucket }, object: { key, size, etag: "abc" }, reason: "PutObject" },
});

function checkEventPattern(answer: unknown): string | null {
  const events: [Json, boolean, string][] = [
    [s3Event("Object Created", "acme-uploads", "a/report.csv", 10), true, "a matching event"],
    [s3Event("Object Created", "acme-uploads", "x.csv", 1), true, "a 1-byte object"],
    [s3Event("Object Created", "acme-uploads", "report.txt", 10), false, "a .txt key"],
    [s3Event("Object Created", "acme-uploads", "report.csv.gz", 10), false, "a .csv.gz key"],
    [s3Event("Object Created", "acme-uploads", "report.csv", 0), false, "an empty object"],
    [s3Event("Object Created", "acme-other", "report.csv", 10), false, "another bucket"],
    [s3Event("Object Deleted", "acme-uploads", "report.csv", 10), false, "an Object Deleted event"],
    [s3Event("Object Created", "acme-uploads", "report.csv", 10, "custom.app"), false, "another source"],
  ];
  for (const [event, want, what] of events) {
    if (matchEventPattern(answer, event) !== want) return `${what} should ${want ? "match" : "not match"}`;
  }
  return null;
}

// ─── effective-access ───────────────────────────────────────────────────────

const EFFECTIVE: Record<string, string> = {
  "s3:GetObject": "Allow",
  "s3:PutObject": "Deny", // bucket policy
  "s3:DeleteObject": "Deny", // SCP
  "s3:GetBucketPolicy": "Deny", // boundary
  "s3:ListBucket": "Allow",
  "dynamodb:PutItem": "Deny", // identity policy
};

function checkEffective(answer: unknown): string | null {
  const a = answer as Json;
  for (const [action, want] of Object.entries(EFFECTIVE)) {
    if (a[action] !== want) return `${action} is ${want}`;
  }
  return null;
}

// ─── The questions ──────────────────────────────────────────────────────────

const BUCKET = "arn:aws:s3:::acme-reports";
const HOME = "arn:aws:s3:::acme-home";
const TERMINATE = "ec2:TerminateInstances";
const VM = "arn:aws:ec2:us-east-1:123456789012:instance/i-0abc";
const ASSUMER = "arn:aws:iam::111122223333:role/ci";
const ASSUMER_2 = "arn:aws:iam::111122223333:user/ana";
const STRANGER = "arn:aws:iam::999988887777:role/ci";
const ASSUME = "sts:AssumeRole";

const alice = { "aws:username": "alice" };
const bob = { "aws:username": "bob" };
const listAs = (who: Json, prefix?: string) => ({
  action: "s3:ListBucket",
  resource: HOME,
  context: prefix === undefined ? who : { ...who, "s3:prefix": prefix },
});

export const parts: JsonPart[] = [
  {
    id: "reports-read",
    level: 1,
    check: (a) =>
      checkIam(a, [
        [{ action: "s3:ListBucket", resource: BUCKET }, true],
        [{ action: "s3:GetObject", resource: `${BUCKET}/2026/q3.csv` }, true],
        [{ action: "s3:PutObject", resource: `${BUCKET}/2026/q3.csv` }, false],
        [{ action: "s3:DeleteObject", resource: `${BUCKET}/2026/q3.csv` }, false],
        [{ action: "s3:GetObject", resource: "arn:aws:s3:::acme-reports-old/q3.csv" }, false],
        [{ action: "s3:ListBucket", resource: "arn:aws:s3:::acme-reports-old" }, false],
        [{ action: "s3:ListAllMyBuckets", resource: "*" }, false],
        [{ action: "ec2:DescribeInstances", resource: "*" }, false],
      ]),
    reference: json(
      policy(
        { Effect: "Allow", Action: "s3:ListBucket", Resource: BUCKET },
        { Effect: "Allow", Action: "s3:GetObject", Resource: `${BUCKET}/*` }
      )
    ),
    alternates: [
      json(policy({ Effect: "Allow", Action: ["s3:GetObject", "s3:ListBucket"], Resource: [BUCKET, `${BUCKET}/*`] })),
    ],
    wrong: [
      json(policy({ Effect: "Allow", Action: ["s3:GetObject", "s3:ListBucket"], Resource: `${BUCKET}/*` })),
      json(policy({ Effect: "Allow", Action: ["s3:GetObject", "s3:ListBucket"], Resource: `${BUCKET}*` })),
      json(policy({ Effect: "Allow", Action: "s3:*", Resource: [BUCKET, `${BUCKET}/*`] })),
    ],
  },
  {
    id: "arns",
    level: 1,
    check: (a) => {
      const want: Record<string, string> = {
        function: "arn:aws:lambda:us-east-1:123456789012:function:resize",
        role: "arn:aws:iam::123456789012:role/deployer",
        object: "arn:aws:s3:::acme-logs/logs/app.txt",
        queue: "arn:aws:sqs:us-west-2:123456789012:jobs",
        table: "arn:aws:dynamodb:us-west-2:123456789012:table/orders",
      };
      for (const [key, arn] of Object.entries(want)) {
        if ((a as Json)[key] !== arn) return `${key} is ${JSON.stringify((a as Json)[key])}`;
      }
      return null;
    },
    reference: json({
      function: "arn:aws:lambda:us-east-1:123456789012:function:resize",
      role: "arn:aws:iam::123456789012:role/deployer",
      object: "arn:aws:s3:::acme-logs/logs/app.txt",
      queue: "arn:aws:sqs:us-west-2:123456789012:jobs",
      table: "arn:aws:dynamodb:us-west-2:123456789012:table/orders",
    }),
    wrong: [
      json({
        function: "arn:aws:lambda:us-east-1:123456789012:function/resize",
        role: "arn:aws:iam::123456789012:role/deployer",
        object: "arn:aws:s3:::acme-logs/logs/app.txt",
        queue: "arn:aws:sqs:us-west-2:123456789012:jobs",
        table: "arn:aws:dynamodb:us-west-2:123456789012:table/orders",
      }),
      json({
        function: "arn:aws:lambda:us-east-1:123456789012:function:resize",
        role: "arn:aws:iam:us-east-1:123456789012:role/deployer",
        object: "arn:aws:s3:::acme-logs/logs/app.txt",
        queue: "arn:aws:sqs:us-west-2:123456789012:jobs",
        table: "arn:aws:dynamodb:us-west-2:123456789012:table/orders",
      }),
    ],
  },
  {
    id: "subnets",
    level: 2,
    check: checkSubnets,
    reference: json(["10.20.0.0/22", "10.20.4.0/22", "10.20.8.0/22", "10.20.12.0/22"]),
    alternates: [json(["10.20.252.0/22", "10.20.100.0/22", "10.20.32.0/22", "10.20.200.0/22"])],
    wrong: [
      json(["10.20.0.0/23", "10.20.2.0/23", "10.20.4.0/23", "10.20.6.0/23"]),
      json(["10.20.0.0/21", "10.20.8.0/21", "10.20.16.0/21", "10.20.24.0/21"]),
      json(["10.20.0.0/22", "10.20.2.0/22", "10.20.8.0/22", "10.20.12.0/22"]),
      json(["10.21.0.0/22", "10.21.4.0/22", "10.21.8.0/22", "10.21.12.0/22"]),
    ],
  },
  {
    id: "lifecycle",
    level: 2,
    check: checkLifecycle,
    reference: json({
      Rules: [
        {
          ID: "logs",
          Status: "Enabled",
          Filter: { Prefix: "logs/" },
          Transitions: [
            { Days: 30, StorageClass: "STANDARD_IA" },
            { Days: 90, StorageClass: "GLACIER" },
          ],
          Expiration: { Days: 365 },
          AbortIncompleteMultipartUpload: { DaysAfterInitiation: 7 },
        },
      ],
    }),
    wrong: [
      json({
        Rules: [
          {
            Status: "Enabled",
            Filter: { Prefix: "logs/" },
            Transitions: [
              { Days: 30, StorageClass: "STANDARD_IA" },
              { Days: 90, StorageClass: "DEEP_ARCHIVE" },
            ],
            Expiration: { Days: 365 },
            AbortIncompleteMultipartUpload: { DaysAfterInitiation: 7 },
          },
        ],
      }),
      json({
        Rules: [
          {
            Status: "Enabled",
            Filter: { Prefix: "logs/" },
            Transitions: [
              { Days: 30, StorageClass: "STANDARD_IA" },
              { Days: 90, StorageClass: "GLACIER" },
            ],
            Expiration: { Days: 365 },
          },
        ],
      }),
    ],
  },
  {
    id: "trust",
    level: 2,
    check: (a) =>
      checkIam(a, [
        [{ action: ASSUME, principal: ASSUMER, context: { "sts:ExternalId": "acme-42" } }, true],
        [{ action: ASSUME, principal: ASSUMER_2, context: { "sts:ExternalId": "acme-42" } }, true],
        [{ action: ASSUME, principal: ASSUMER }, false],
        [{ action: ASSUME, principal: ASSUMER, context: { "sts:ExternalId": "other" } }, false],
        [{ action: ASSUME, principal: STRANGER, context: { "sts:ExternalId": "acme-42" } }, false],
        [{ action: "sts:TagSession", principal: ASSUMER, context: { "sts:ExternalId": "acme-42" } }, false],
      ]),
    reference: json(
      policy({
        Effect: "Allow",
        Principal: { AWS: "arn:aws:iam::111122223333:root" },
        Action: "sts:AssumeRole",
        Condition: { StringEquals: { "sts:ExternalId": "acme-42" } },
      })
    ),
    alternates: [
      json(
        policy({
          Effect: "Allow",
          Principal: { AWS: "111122223333" },
          Action: ["sts:AssumeRole"],
          Condition: { StringLike: { "sts:ExternalId": ["acme-42"] } },
        })
      ),
    ],
    wrong: [
      json(policy({ Effect: "Allow", Principal: { AWS: "arn:aws:iam::111122223333:root" }, Action: "sts:AssumeRole" })),
      json(
        policy({
          Effect: "Allow",
          Principal: { AWS: "*" },
          Action: "sts:AssumeRole",
          Condition: { StringEquals: { "sts:ExternalId": "acme-42" } },
        })
      ),
      json(
        policy({
          Effect: "Allow",
          Principal: { AWS: "arn:aws:iam::111122223333:role/ci" },
          Action: "sts:AssumeRole",
          Condition: { StringEquals: { "sts:ExternalId": "acme-42" } },
        })
      ),
    ],
  },
  {
    id: "query",
    level: 3,
    check: checkQuery,
    reference: json({
      TableName: "Orders",
      KeyConditionExpression: "pk = :pk AND begins_with(sk, :prefix)",
      FilterExpression: "#status = :status",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: { ":pk": { S: "USER#42" }, ":prefix": { S: "ORDER#2026" }, ":status": { S: "SHIPPED" } },
      ScanIndexForward: false,
    }),
    alternates: [
      json({
        TableName: "Orders",
        KeyConditionExpression: "begins_with(#s, :b) and #p = :a",
        FilterExpression: "(#st = :c)",
        ExpressionAttributeNames: { "#p": "pk", "#s": "sk", "#st": "status" },
        ExpressionAttributeValues: { ":a": { S: "USER#42" }, ":b": { S: "ORDER#2026" }, ":c": { S: "SHIPPED" } },
        ScanIndexForward: false,
      }),
    ],
    wrong: [
      json({
        TableName: "Orders",
        KeyConditionExpression: "pk = :pk AND begins_with(sk, :prefix)",
        FilterExpression: "status = :status",
        ExpressionAttributeValues: { ":pk": { S: "USER#42" }, ":prefix": { S: "ORDER#2026" }, ":status": { S: "SHIPPED" } },
        ScanIndexForward: false,
      }),
      json({
        TableName: "Orders",
        KeyConditionExpression: "pk = :pk AND begins_with(sk, :prefix) AND #status = :status",
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: { ":pk": { S: "USER#42" }, ":prefix": { S: "ORDER#2026" }, ":status": { S: "SHIPPED" } },
        ScanIndexForward: false,
      }),
      json({
        TableName: "Orders",
        KeyConditionExpression: "pk = :pk AND begins_with(sk, :prefix)",
        FilterExpression: "#status = :status",
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: { ":pk": "USER#42", ":prefix": "ORDER#2026", ":status": "SHIPPED" },
        ScanIndexForward: false,
      }),
      json({
        TableName: "Orders",
        KeyConditionExpression: "pk = :pk AND begins_with(sk, :prefix)",
        FilterExpression: "#status = :status",
        ExpressionAttributeNames: { "#status": "status", "#unused": "x" },
        ExpressionAttributeValues: { ":pk": { S: "USER#42" }, ":prefix": { S: "ORDER#2026" }, ":status": { S: "SHIPPED" } },
        ScanIndexForward: false,
      }),
      json({
        TableName: "Orders",
        KeyConditionExpression: "pk = :pk AND begins_with(sk, :prefix)",
        FilterExpression: "#status = :status",
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: { ":pk": { S: "USER#42" }, ":prefix": { S: "ORDER#2026" }, ":status": { S: "SHIPPED" } },
      }),
    ],
  },
  {
    id: "require-mfa",
    level: 3,
    check: (a) =>
      checkIam(a, [
        [{ action: TERMINATE, resource: VM, context: { "aws:MultiFactorAuthPresent": "true" } }, true],
        [{ action: TERMINATE, resource: VM, context: { "aws:MultiFactorAuthPresent": "false" } }, false],
        [{ action: TERMINATE, resource: VM }, false],
        [{ action: "ec2:StopInstances", resource: VM }, true],
        [{ action: "ec2:StopInstances", resource: VM, context: { "aws:MultiFactorAuthPresent": "false" } }, true],
        [{ action: "ec2:DescribeInstances", resource: "*" }, true],
        [{ action: "s3:GetObject", resource: "arn:aws:s3:::b/k" }, false],
      ]),
    reference: json(
      policy(
        { Effect: "Allow", Action: "ec2:*", Resource: "*" },
        {
          Effect: "Deny",
          Action: "ec2:TerminateInstances",
          Resource: "*",
          Condition: { BoolIfExists: { "aws:MultiFactorAuthPresent": "false" } },
        }
      )
    ),
    alternates: [
      json(
        policy(
          { Effect: "Allow", Action: "ec2:*", Resource: "*" },
          { Effect: "Deny", Action: "ec2:TerminateInstances", Resource: "*", Condition: { Bool: { "aws:MultiFactorAuthPresent": "false" } } },
          { Effect: "Deny", Action: "ec2:TerminateInstances", Resource: "*", Condition: { Null: { "aws:MultiFactorAuthPresent": "true" } } }
        )
      ),
      json(
        policy(
          { Effect: "Allow", Action: "ec2:*", Resource: "*" },
          {
            Effect: "Deny",
            Action: "ec2:TerminateInstances",
            Resource: "*",
            Condition: { StringNotEquals: { "aws:MultiFactorAuthPresent": "true" } },
          }
        )
      ),
    ],
    wrong: [
      json(
        policy(
          { Effect: "Allow", Action: "ec2:*", Resource: "*" },
          {
            Effect: "Deny",
            Action: "ec2:TerminateInstances",
            Resource: "*",
            Condition: { Bool: { "aws:MultiFactorAuthPresent": "false" } },
          }
        )
      ),
      json(policy({ Effect: "Allow", Action: "ec2:*", Resource: "*", Condition: { Bool: { "aws:MultiFactorAuthPresent": "true" } } })),
    ],
  },
  {
    id: "event-pattern",
    level: 3,
    check: checkEventPattern,
    reference: json({
      source: ["aws.s3"],
      "detail-type": ["Object Created"],
      detail: { bucket: { name: ["acme-uploads"] }, object: { key: [{ suffix: ".csv" }], size: [{ numeric: [">", 0] }] } },
    }),
    alternates: [
      json({
        source: ["aws.s3"],
        "detail-type": ["Object Created"],
        detail: { bucket: { name: ["acme-uploads"] }, object: { key: [{ wildcard: "*.csv" }], size: [{ numeric: [">=", 1] }] } },
      }),
    ],
    wrong: [
      json({
        source: ["aws.s3"],
        "detail-type": ["Object Created"],
        detail: { bucket: { name: ["acme-uploads"] }, object: { key: [".csv"], size: [{ numeric: [">", 0] }] } },
      }),
      json({
        source: ["aws.s3"],
        "detail-type": ["Object Created"],
        detail: { bucket: { name: "acme-uploads" }, object: { key: [{ suffix: ".csv" }], size: [{ numeric: [">", 0] }] } },
      }),
      json({
        source: ["aws.s3"],
        "detail-type": ["Object Created"],
        detail: { bucket: { name: ["acme-uploads"] }, object: { key: [{ suffix: ".csv" }] } },
      }),
      json({
        source: ["aws.s3"],
        detail: { bucket: { name: ["acme-uploads"] }, object: { key: [{ suffix: ".csv" }], size: [{ numeric: [">", 0] }] } },
      }),
    ],
  },
  {
    id: "home-folder",
    level: 4,
    check: (a) =>
      checkIam(a, [
        [listAs(alice, "home/alice/"), true],
        [listAs(alice, "home/alice/docs/"), true],
        [listAs(bob, "home/bob/"), true],
        [listAs(alice, "home/bob/"), false],
        [listAs(alice, "home/"), false],
        [listAs(alice, ""), false],
        [listAs(alice), false],
        [{ action: "s3:GetObject", resource: `${HOME}/home/alice/a.txt`, context: alice }, true],
        [{ action: "s3:PutObject", resource: `${HOME}/home/alice/d/a.txt`, context: alice }, true],
        [{ action: "s3:GetObject", resource: `${HOME}/home/bob/a.txt`, context: alice }, false],
        [{ action: "s3:PutObject", resource: `${HOME}/home/bob/a.txt`, context: alice }, false],
        [{ action: "s3:GetObject", resource: `${HOME}/home/bob/a.txt`, context: bob }, true],
        [{ action: "s3:DeleteObject", resource: `${HOME}/home/alice/a.txt`, context: alice }, false],
        [{ action: "s3:ListAllMyBuckets", resource: "*", context: alice }, false],
      ]),
    reference: json(
      policy(
        {
          Effect: "Allow",
          Action: "s3:ListBucket",
          Resource: HOME,
          Condition: { StringLike: { "s3:prefix": "home/${aws:username}/*" } },
        },
        { Effect: "Allow", Action: ["s3:GetObject", "s3:PutObject"], Resource: `${HOME}/home/\${aws:username}/*` }
      )
    ),
    alternates: [
      json(
        policy(
          {
            Effect: "Allow",
            Action: "s3:ListBucket",
            Resource: HOME,
            Condition: { StringLike: { "s3:prefix": ["home/${aws:username}/", "home/${aws:username}/*"] } },
          },
          { Effect: "Allow", Action: "s3:GetObject", Resource: `${HOME}/home/\${aws:username}/*` },
          { Effect: "Allow", Action: "s3:PutObject", Resource: `${HOME}/home/\${aws:username}/*` }
        )
      ),
    ],
    wrong: [
      JSON.stringify({
        Statement: policy(
          {
            Effect: "Allow",
            Action: "s3:ListBucket",
            Resource: HOME,
            Condition: { StringLike: { "s3:prefix": "home/${aws:username}/*" } },
          },
          { Effect: "Allow", Action: ["s3:GetObject", "s3:PutObject"], Resource: `${HOME}/home/\${aws:username}/*` }
        ).Statement,
      }),
      json(
        policy(
          { Effect: "Allow", Action: "s3:ListBucket", Resource: HOME },
          { Effect: "Allow", Action: ["s3:GetObject", "s3:PutObject"], Resource: `${HOME}/home/\${aws:username}/*` }
        )
      ),
      json(
        policy(
          { Effect: "Allow", Action: ["s3:ListBucket"], Resource: `${HOME}/home/\${aws:username}/*` },
          { Effect: "Allow", Action: ["s3:GetObject", "s3:PutObject"], Resource: `${HOME}/home/\${aws:username}/*` }
        )
      ),
    ],
  },
  {
    id: "effective-access",
    level: 4,
    check: checkEffective,
    reference: json(EFFECTIVE),
    wrong: [
      json({ ...EFFECTIVE, "s3:GetBucketPolicy": "Allow" }),
      json({ ...EFFECTIVE, "dynamodb:PutItem": "Allow" }),
      json({ ...EFFECTIVE, "s3:DeleteObject": "Allow" }),
      json({ ...EFFECTIVE, "s3:PutObject": "Allow" }),
      json({ ...EFFECTIVE, "s3:GetObject": "Deny" }),
    ],
  },
];
