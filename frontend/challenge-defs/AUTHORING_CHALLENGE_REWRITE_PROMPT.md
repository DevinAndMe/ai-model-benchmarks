# Per-challenge editorial rewrite prompt

Copy the task below into a fresh Codex task and replace `<challenge-slug>`. Give one task one challenge. Do not combine several challenges in one context.

---

Work on the existing challenge `<challenge-slug>` in `[local path]`.

This is an editorial rewrite, not a redesign. Improve the English in the prompt, description, and details: remove whimsical, inflated, repetitive, or needlessly convoluted phrasing; make neutral specification prose direct and concise. Preserve every load-bearing fact, constraint, exception, test condition, output field, example, formula, file path, quoted input, and scoring distinction. Do not make the challenge easier, more generic, or more conventional. Preserve deliberate voices, awkwardness, ambiguity, or stream-of-consciousness when they are part of what the challenge tests.

Before editing:

1. Read `frontend/challenge-defs/AUTHORING_CHALLENGES.md` completely.
2. Locate the challenge's definition, `promptFile`, optional judge notes, assets, checker, staging script, and any other slug-specific code.
3. Run prompt-drift detection before syncing anything.
4. Inspect the challenge and version history in `frontend/dev.db`. Record the current version and the number of runs attached to it.
5. Read the relevant git history. If this prompt was edited before, compare against the last pre-edit version so that an earlier semantic loss is not preserved.
6. Make a private requirement inventory before rewriting. Include exact numbers, formulas, bans, edge cases, schemas, examples, operational follow-up turns, and distinctions used by the scoring details or checker.

Editing rules:

- Edit only this challenge and files directly needed for it. Preserve unrelated working-tree changes.
- Do not rewrite embedded code, datasets, transcripts, source-language text, ticket evidence, or exact user follow-ups unless correcting a proven error.
- Keep useful redundancy when it prevents a likely model failure. Concision is not worth ambiguity.
- The `details` field is the evaluator's Cliff Notes. Make it compact, but retain ground truth, exact follow-up messages, commands, scoring tiers, and the difference between factual checks and human judgment.
- Keep descriptions short and literal. Describe what the challenge tests; do not write promotional copy.
- Do not change the prompt of `last-one-standing` or `the-weekend-found-footage-movie` unless the user explicitly overrides this instruction. Their voices are deliberate. Their descriptions or details may still be edited carefully.
- Do not author new challenges in this task.

Semantic audit after editing:

1. Compare the finished prompt line by line with the pre-edit requirement inventory.
2. Compare it with the checker and staging code. Restore anything the implementation assumes but the rewrite made implicit.
3. Specifically look for lost examples, optional-versus-required distinctions, exact formulas, explicit ban lists, UI edge cases, termination rules, and malformed abbreviated schema examples.
4. Review the description and details for claims that contradict the prompt. A common failure is for details to call an optional element required.
5. Report any deliberate meaning change separately. Do not hide one inside an "editorial" change note.

Versioning and database safety:

- Before any database mutation, copy `frontend/dev.db` to `[local path].<timestamp>-before-<challenge-slug>-editorial` and verify the backup exists.
- Prompt changes require version handling and a specific `changeNote`. Details and description changes do not bump the version.
- If the current prompt version has one or more runs, create the appropriate new minor or major version through the documented sync workflow.
- If the current prompt version has zero runs, keep the same version number: update the current challenge and its unused `ChallengeVersion` snapshot in place after backing up the database. Never overwrite a prompt version that has runs.
- Sync the definition to `frontend/dev.db`, then run prompt-drift detection again. Confirm that the source prompt, `Challenge.openingPrompt`, and current `ChallengeVersion.openingPrompt` are identical.
- Validate JSON and run any relevant checker or lightweight validation that does not spend model/API credits.

Optional subagent use:

- One subagent may independently compare the before and after prompts against the requirement inventory and checker. Give it read-only audit work; do not let two agents edit the same challenge.
- Keep the main task's context small by asking the auditor to return only concrete omissions, contradictions, or changed meanings, with quoted evidence.

Finish the entire challenge in this task. Do not stop after editing only the prompt or only the details. At the end, summarize:

- files changed;
- version decision and current-version run count;
- semantic requirements restored or intentionally changed;
- database backup path;
- drift and validation results.

Commit only this challenge's completed editorial work if the user asked for a commit. Do not include unrelated changes.

---

For an audit-only pass, replace the first editing paragraph with: "Do not edit yet. Return a concise list of proposed changes and any semantic risks for review."
