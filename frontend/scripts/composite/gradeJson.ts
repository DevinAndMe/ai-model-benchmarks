// Grade an answer that is data rather than code. The JSON is parsed and handed to the
// key's check function, so nothing from the model runs and no sandbox is needed.

import { extractCode } from "./extract";
import type { JsonPart, PartVerdict } from "./types";

export function gradeJson(part: JsonPart, response: string): PartVerdict {
  const code = extractCode(response, "json");
  if (!code) return { pass: false, reason: "empty answer" };
  let answer: unknown;
  try {
    answer = JSON.parse(code);
  } catch (e) {
    return { pass: false, reason: `not valid JSON: ${(e as Error).message.slice(0, 120)}` };
  }
  try {
    const problem = part.check(answer);
    return problem ? { pass: false, reason: problem.slice(0, 200) } : { pass: true, reason: "" };
  } catch (e) {
    // A check reaches into the answer, so an answer of the wrong shape can land here.
    return { pass: false, reason: `wrong shape: ${(e as Error).message.slice(0, 120)}` };
  }
}
