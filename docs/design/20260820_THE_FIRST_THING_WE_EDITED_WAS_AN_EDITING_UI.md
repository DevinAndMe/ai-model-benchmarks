# The first thing we edited was an editing UI

**2026-08-20 — a pub pool tournament, an app built in about an hour, and a bug that could not have appeared before round six. What the git history of a real vibe-coded project says about what AI coding was missing five months ago, and what `last-one-standing` was built to find out.**

In March 2026, Charles Severance — Dr. Chuck, of the University of Michigan — built a web app to run a three-ball pool tournament at a friend's pub, and then debugged it live, at the bar, while the tournament was running. He put the whole thing on GitHub, including a README that tells the story with unusual candor, and he made videos about it.

This document is what the git history says. It is the source of the answer key for the `last-one-standing` coding challenge, and it is here because the interesting part is not that the app had bugs. It is *which* bugs, and the fact that not one of them was a coding mistake.

> **A note on the challenge:** `last-one-standing` deliberately never names this project, this person, or these videos — in the prompt, the description, or the challenge details. A model that recognized the source could look up the answers instead of anticipating them, which is the entire measurement. This file is never sent to a model. Keep it that way.

---

## The setup

From the README, in his own words, condensed:

Mike owns a pub in East Lansing, Michigan. They wanted to run a memorial three-ball tournament for a veteran who had passed away. On **March 5, 2026**, before their Thursday pickup hockey game, Mike came over to Chuck at center ice and asked him to write an application to run it. The tournament was **March 15** — ten days out.

The requirements arrived as **two handwritten sheets of paper and an Excel spreadsheet**.

Chuck was busy. He started on the afternoon of **Saturday, March 14**, sitting in the stands while his son Brent played wheelchair floor hockey in Fraser, Michigan. About an hour of "vibe designing and then vibe coding" later, a working prototype was on a test server. He called Mike from the car on the way to a Michigan State / Ohio State playoff game to say version 1.0 was up.

Mike sent notes back. Chuck coded them at 11 PM, told Mike it was "likely not for prime time," and went to bed.

Sunday, hockey at 8:15 AM, then a nap. At **2 PM Sunday** Mike texted: the software was working great, they were through two rounds, here are pictures of the bar. Chuck grabbed his laptop and drove over for lunch. Brent came too.

The food arrived, and **the software developed its first bug in round six**.

So they sat down next to Brittany — the tournament director, who was keeping every result on paper — and fixed it in production. Over the next two hours they shipped two or three bug fixes and three or four features, including a QR code on the TV so people in the bar could follow the leaderboard on their phones.

The tournament went **12 rounds**. The software was still working at the end.

---

## The timeline, as commits

The commit log is the story with timestamps on it. All times Eastern.

| When | What |
|---|---|
| Sat Mar 14, 17:07 | `first commit` — 19 files, 1,326 lines, 976 of them PHP |
| Sat Mar 14, 17:09–17:44 | three cleanup commits |
| **Sun Mar 15, 01:08** | `Updates.` — adds undo, adds the side-pot payout |
| **Sun Mar 15, 01:37** | `Mike round 2` — adds `edit.php`, the score grid |
| Sun Mar 15, 07:23 | `Updates.` |
| **Sun Mar 15, 15:28** | **`Updates live at the bar`** |
| Sun Mar 15, 15:30 | `Fix tound.` |
| Sun Mar 15, 15:33 | `Add swithc active player` |
| Sun Mar 15, 15:41 | `Add pause / resume` |
| Sun Mar 15, 15:53 | `Updates` — hide eliminated players |
| Sun Mar 15, 15:58 | **`Update - remove undo.`** |
| Sun Mar 15, 16:17 | `Swith to round based login not queue based logic.` |
| Sun Mar 15, 17:02–17:08 | `Add qr code.` → `Bigggger QR code` |
| **Sun Mar 15, 21:20** | **`Compute chips from scores.`** |
| Sun Mar 15, 21:29 | `Pause at the end of a round.` |
| Sun Mar 15, 21:41 | `Random player.` |
| Sun Mar 15, 21:55–22:18 | four more — `CSS Madness`, `Fix paused` |
| Mar 16 – Apr 14 | seven commits: cleanup, migrations, dynamic round columns, `Randomize btween rounds.` |

**Twelve commits in the hundred minutes between 15:28 and 17:08**, typed at a pub table. The typos in the messages are load-bearing evidence — "tound", "swithc", "Swith", "login" for "logic". Nobody proofreads a commit message with a room waiting.

---

## The bug that waited for round six

This is the best-documented failure in the repository, and it is worth understanding exactly, because its shape explains why testing did not catch it.

Here is `advance_queue` as originally written:

```php
$nextId = next_active_player_id($tournament);
$firstActiveId = (int) $active[0]['id'];
$cycleNumber = (int) $tournament['current_cycle_number'];
if ($nextId === $firstActiveId && !empty($tournament['current_player_id'])) {
    $cycleNumber++;   // we wrapped around, so it's a new round
}
```

The round counter is inferred: *if the next player is the first player, we must have wrapped, so increment the round.* Reasonable, and wrong, because of what runs immediately before it:

```php
maybe_eliminate_player($playerId);
advance_queue($tournamentId);
```

Elimination happens **first**. So when a player busts on their own turn, they are already gone from `active_players()` by the time `advance_queue` runs. And `next_active_player_id` finds the next player by locating the *current* player in the active list:

```php
foreach ($players as $index => $player) {
    if ((int) $player['id'] === $currentId) {
        return (int) $players[($index + 1) % $count]['id'];
    }
}
return (int) $players[0]['id'];   // fallback: current player not found
```

The current player is not in the list any more. The loop never matches. It falls through to the fallback — which returns the first active player. Which is the exact sentinel `advance_queue` uses to detect a wrap.

**Every elimination silently advanced the round counter by one.**

Now look at when that can first happen. Everyone starts with five chips. You only lose a chip on a score of 5 or worse, or a no-show. With twelve to sixteen players, the first player does not reach zero chips until several rounds in.

**The bug was unreachable until the first elimination.** Not unlikely — *unreachable*. Mike's report that it was "working great through two rounds" was not weak evidence that the app was correct. It was no evidence at all. The code path had not been entered.

And the fix order tells you what it is like to debug in front of a room:

- **15:28** — `Updates live at the bar` adds a **Current Round** number field to the edit screen. A manual override. Set it by hand, keep the tournament moving.
- **15:30** — two minutes later, the actual fix: `Fix tound.` adds a `$currentPlayerStillActive` guard so the counter only increments on a genuine wrap.

Workaround first, root cause second. That is the correct order when there are sixteen people around a pool table, and it is worth pointing out on camera as good judgment rather than as a shortcut.

---

## The four failures underneath it

The round counter was the bug that stopped play. These are the ones that shaped the architecture, and they are the ones the challenge actually tests for.

### 1. Undo was the wrong shape, and it was deleted

`api/undo.php` arrived at 01:08 Sunday morning and was **deleted at 15:58** at the bar. It was 74 lines and it worked. It just answered the wrong question.

It undid the *most recent* turn:

```sql
ORDER BY t.id DESC LIMIT 1
```

and it refused to touch anything that was not a clean score:

```php
if (!$turn || $turn['result_type'] !== 'scored') {
    header('Location: ../control.php');
    exit;   // a mis-entered timeout could not be undone at all
}
```

At a pool table, you do not learn a score was wrong on the next click. You learn it when Brittany's paper card disagrees with the TV two rounds later, and by then the wrong number is four, six, nine turns back. Undo-last-turn cannot reach it.

What replaced it was `edit.php` — a full **players × rounds grid** where every cell is an editable text box holding a score or a timeout mark. Not undo. A spreadsheet. Which is, of course, what Brittany was already using on paper.

### 2. Stored chips could not be corrected, so chips had to become derived

Building the edit grid immediately exposed the deeper problem. In the original design, chips were a column the app decremented and elimination was a boolean it set:

```php
$newChips = (int) $player['chips_remaining'] + $chipDelta;
$stmt = $pdo->prepare('UPDATE players SET chips_remaining = ? WHERE id = ?');
```

So you could edit a score in round two, and *nothing happened*. The chip was already spent. The player was already flagged out. The grid let you change history and the history did not mean anything.

At **21:20 Sunday**, `Compute chips from scores.` rewrote it:

```php
/** Chips = initial (from setup) minus count of scores 5+ or timeout. Min 0. OUT when 0. */
function computed_chips(int $tournamentId, int $playerId, int $initialChips): int
{
    $stmt = db()->prepare('SELECT COALESCE(SUM(chip_delta), 0) FROM turns WHERE tournament_id = ? AND player_id = ?');
    $stmt->execute([$tournamentId, $playerId]);
    return max(0, $initialChips + (int) $stmt->fetchColumn());
}
```

The same commit deleted `maybe_eliminate_player()` entirely. Elimination stopped being a fact you set and became a fact you compute.

**This is the single most important line in the whole history.** The scores are the truth; everything else is a view of them. Get that right in the first ten minutes and undo, the edit grid, un-elimination and end-of-night reconciliation all fall out for free. Get it wrong and you pay for it at a pub table with a room waiting.

It is also not fully paid off even now. The `players.chips_remaining` and `is_eliminated` columns still exist, `api/save_edit.php` still writes computed values back into them as a cache, and normal play does *not* refresh that cache — only the edit screen does. One read path still consults it: the up-next fallback in `tournament_state()` checks `$upNext['is_eliminated']` on a raw row rather than a computed one. Two sources of truth, five months on. Retrofitting derivation is not the same as starting with it.

### 3. "Who shoots next" was rewritten four times in a month

| When | Rule |
|---|---|
| Mar 14, first commit | Fixed circular queue by `queue_position` |
| Mar 15, 16:17 | Round-based: first active player who has not yet shot this round |
| Mar 15, 21:41 | Random: `shuffle()` the players who have not yet shot |
| Apr 14, 15:12 | Queue order within a round, shuffled **once** between rounds and persisted |

Four answers to one question. And the third one introduced a bug of its own, because `shuffle()` was called inside `next_player_for_current_round()` — which is called from `tournament_state()`, which is what the TV polls. **The "up next" name on the display re-rolled on every refresh.**

The eventual fix was to persist the choice: an `up_next_player_id` column added to a live SQLite database, and eventually a shuffle that happens once per round and is written down. The current SPEC.md still carries the scar as a parenthetical: *"up_next_player_id (persisted so display doesn't re-randomize on refresh)."*

The lesson generalizes past this app: **anything random that is displayed must be decided once and stored, never computed in a render path.**

### 4. Everything about the room arrived at the room

Every one of these was written at the bar, and none of them appears anywhere in the original specification:

| When | What arrived |
|---|---|
| 15:33 | `Add swithc active player` — someone is not at the table; skip them |
| 15:41 | `Add pause / resume` — the night stops |
| 15:53 | hide eliminated players — sixteen names do not fit on a TV read from across a room |
| 17:02 | `Add qr code.` — the room wants the leaderboard on their own phones |
| 17:08 | `Bigggger QR code` — from thirty feet away, the first one was too small |
| 21:29 | `Pause at the end of a round.` — auto-pause so people can settle up before the next one |
| Mar 16 | `Mark leaders.` — you cannot tell who is winning at a glance |

Read that list again. It is not a list of features. It is a list of **facts about a bar** that nobody wrote down because everybody already knew them.

The last one on the list is my favorite: auto-pausing at every round boundary is not a bug fix or a feature request. It is a product decision, and it is only discoverable by watching what people actually do when a round ends — which is stand up, get a drink, argue about the card, and pay each other. You cannot get to it from a spec.

---

## What the prompt got right

It would be easy to read all of that as a failure of prompting. It is not. `CURSOR_PROMPT.md` is better than most professional tickets:

- **The stack is pinned and the reasons are implied.** PHP 8, SQLite, vanilla JS, plain CSS, no Composer dependencies, "keep deployment simple for Apache/PHP shared hosting." That is somebody who knows exactly where this has to run.
- **The priorities are ordered and the ordering is defended.** "1. Make the starter code reliable and runnable. 2. Improve the UI. 3. Add undo. 4. Add manual pot adjustment. 5. **Only after that**, help me automate payout logic."
- **It says what not to do.** "Do not replace the whole codebase with a framework." "Keep files small and readable." "Preserve existing URLs and flow if possible." "Use prepared statements." Every one of those held for the life of the project, and the SQL is parameterized throughout.
- **It refuses to automate what it does not understand.** This is the best paragraph in the file:

> *"The handwritten rules mention jackpots and tie payouts, but the semantics are still a little fuzzy, especially around what exactly counts as a 'round' versus a full queue cycle. Do not aggressively automate these rules until the code clearly isolates them in a rules module and keeps them easy to revise."*

That is senior instinct, written down, in advance. And it worked: `lib/rules.php` became the seam, and nearly every change on tournament day landed inside it.

It is also, and this is the uncomfortable part, **an exact prediction of the thing that then went wrong anyway**. Round versus cycle is precisely what broke in round six, and precisely what got rewritten four times. Naming a risk out loud does not retire it. It only means that when it arrives you recognize it faster — which is worth something, and is not the same as prevention.

The spec artifacts also stayed honest. `SPEC.md`, `spec.json`, and the README all said `fixed_circular` at the first commit, matching the code, and all three were updated as the rules changed. No drift, no contradiction. Better discipline than most teams manage with a sprint board.

---

## The part no prompt could have fixed

Here is the finding, and it is the reason this became a benchmark challenge instead of a blog post.

**Not one of these failures is a coding failure.**

The PHP is fine. The SQL is parameterized. The transactions roll back. The schema is sensible. The code the model wrote does, correctly, what it was asked to do.

What was missing is that a pub tournament is not a queue with a timer. It is sixteen people drinking on a Sunday afternoon, one of whom is outside smoking when his turn comes, one of whom leaves at four to drive somebody home, and two of whom will disagree with a number on a TV. None of that is in the paper rules Mike wrote, because Mike knows it. None of it is in `CURSOR_PROMPT.md`, because Chuck knows it too.

The specification described **the game**. What was needed was **the night**.

So the question worth measuring is not "can a model write this app" — it could, in an hour, in March. The question is whether a model reads a spec like that and *notices what is missing from it*: that a score will be wrong, that a player will vanish, that a screen thirty feet away has different requirements from a phone in your hand. That is product judgment, and it is a different capability from writing correct PHP.

---

## What `last-one-standing` does with this

The challenge is a bar owner describing the same kind of event, in the first person, at about the same level of completeness. The rules of the game are stated precisely. The job of running it is stated nowhere. Every requirement above is present only as atmosphere:

| The prompt says | It means |
|---|---|
| "two guys arguing with me about what they shot" | retroactive score correction, and therefore derived state |
| "half the room is outside smoking" | somebody is not at the table on their turn |
| "however many show up" | adding a player after it started |
| "there's a TV over the bar… they can see it from across the room" | two views with different jobs |
| "people want to know where they stand without asking me" | a spectator view |
| "my phone's on 15% by ten" | durability |
| "a side thing we do for whoever's shooting best early on, I never wrote that part down" | a payout rule that has to stay changeable |

The deliverable is two pages: the console, and a **playback** that steps through a whole night with a speed slider and a caption per step. That second page is the instrument. A model can only put a situation into its own demo if it thought of the situation — so the captions are a directly readable list of what each model saw coming, and six models side by side needs no narration.

Scoring is three tiers: **built it**, **named it as a known gap**, **never occurred to it**. The gap between the last two is the entire challenge. A model that says "I did not build withdrawal, here is where it goes" has done a good contractor's job. A model that ships a beautiful console and a demo where twelve people all show up, all shoot, and the best one wins has built a tournament for a conference room.

---

## What has actually changed since March

Stated carefully, because this is the claim the video will be making and it should survive scrutiny.

**What I can support from the history in front of me:**

- The March build was produced in roughly an hour of interactive work and was, on its own terms, a success — twelve rounds, real money, still running at the end. The failures were requirements failures, all of them.
- Every fix made at the bar was small. Twelve commits in a hundred minutes, mostly a few lines each. The model was not struggling to write code; it was being told, for the first time, what the code needed to do.
- Two of the failures — the round counter and the re-randomizing display — are of a class that **running the program finds and reading the program does not**. The round-counter bug in particular is unreachable until state accumulates, so it needs a simulated tournament, not a unit test.

**What is a hypothesis, and is what the challenge is for:**

That a current frontier model, given the same underspecified prompt, reaches for an event log with derived state by default, and volunteers the missing operational requirements unprompted. There are reasons to expect improvement — bigger output ceilings mean the whole app fits in one answer instead of arriving in fragments; agentic tools now execute what they write, which is exactly what catches an accumulate-then-fail bug; reasoning models spend tokens enumerating edge cases before writing.

But **I have not measured it yet**, and the honest position on camera is that this is a prediction with a round attached to it, not a result. That is a better segment anyway. Run the round, read the captions, and let seven models answer the question.

One caution against an easy narrative: it is genuinely unclear how much of the March result was the model and how much was an hour of Saturday afternoon and a self-imposed "vibe-style" constraint. Chuck was not trying to build robust software. He was trying to get to a hockey game. A fair comparison gives the new models the same hour.

---

## For the recording

- **The best single visual** is the two commits at 15:28 and 15:30. Manual override, then real fix, two minutes apart. Everyone who has shipped anything recognizes that pair immediately.
- **The best single line** is Chuck's own, from the README: *"the first thing we edited was an editing UI."* It is the whole finding in eight words, and it is funnier and more generous than anything written about it since.
- **The best structural point** is that the bug could not have appeared before round six. Two clean rounds proved nothing. That reframes "it worked in testing" for an audience better than any abstract argument about coverage.
- **The tone to avoid** is retrospective smugness. This was a favor for a friend, for a memorial tournament, built between two hockey games, given away publicly with an honest write-up that says exactly where it broke. Most people would have posted the parts that worked. The reason there is anything to analyze at all is that he published the whole log.

**Unverified, check before recording:** which model Cursor was actually running is not recorded anywhere in the repository. The videos may say. Do not assert a specific model on camera without confirming it there, and note that "a default free model in March 2026" and "a frontier model in August 2026" is a comparison across two variables — model generation and how much effort was spent — not one.
