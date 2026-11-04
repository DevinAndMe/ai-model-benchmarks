# Model watch

`pnpm db:sync-models` is the thing that *records* the OpenRouter catalog. This is
the thing that *notices* it changed, every 15 minutes, and tells your phone.

It exists because a stealth model dropped on a Tuesday and the daily manual sync
found it four hours later — long after the online interest had a head start.

## What it does

Every 15 minutes a scheduled task runs `check-new-models.mjs`, which:

1. Fetches `https://openrouter.ai/api/v1/models?output_modalities=all`.
2. Keeps the generative models (text / image / audio / video output) — the same
   filter `db:sync-models` applies, so a new embedding model never wakes you.
3. Compares the ids against `state/known-models.json`.
4. Sorts anything unfamiliar into two piles by its OpenRouter listing date:
   genuinely **new**, or merely **back** after a spell out of the feed.
5. Pushes the ids to your phone via Pushover **and** raises a Windows toast on
   this desktop, then records the ids so it never says it twice.

It writes no markdown, touches no database, and reads nothing but the feed. When
the notification arrives, running `pnpm db:sync-models` is still what records the
new models and writes the lineup changelog.

The notification looks like:

> **2 new models on OpenRouter**
> moonshotai/kimi-k3 (MoonshotAI: Kimi K3)
> openrouter/quiet-cascade-alpha (Cascade Alpha (stealth))
>
> Run pnpm db:sync-models to record them.

Tapping it opens <https://openrouter.ai/models?order=newest>.

## New versus back

A model can vanish from the feed and reappear — OpenRouter delists one while no
provider can serve it. To a set comparison that comeback is indistinguishable
from a debut, so the listing date settles it: anything listed more than
`returningGraceHours` before this watcher was seeded is a comeback, not a drop.

Comebacks go out under their own title, at `returningPriority` (0 by default, so
they do not bypass the phone's quiet hours):

> **Model back on OpenRouter**
> mistralai/devstral-2512 (Mistral: Devstral 2 2512) · listed 2025-12-09
>
> Listed before, out of the feed, and back for 4 checks. Check the Providers tab
> before planning a run.

A comeback is announced only if both of these hold:

- It was gone for at least `returningMinAbsenceHours` (2). A shorter absence
  returns silently, with a line in the log.
- It stays in the feed for `returningConfirmChecks` (4) more checks after its first
  sighting, one hour at the 15-minute interval. If it leaves first, nothing goes out.

More than `returningMaxListed` (6) comebacks at once give a count by variant, such
as `31 :batch variants, 1 other model`, and the log keeps every id.

The confirmation wait exists because of a pattern in the feed, not an outage. On
2026-10-31 and 2026-11-04 the same 32 ids appeared for a single check and were gone
at the next: 31 `:batch` variants and `openai/gpt-5.2-chat`. They had been absent
for days each time, and the base models stayed listed, so the absence rule alone
would have announced them. The same ids were back in the feed on the afternoon of
2026-11-04. The cause on OpenRouter's side is not established.

The last line of the notification is there because the model is listed again when OpenRouter
is willing to route to it, which is not the same as the provider working. On
2026-08-24 devstral came back into the feed and still answered every request with
`Provider returned error / Invalid API Key`.

**This is why the distinction exists.** That exact comeback was announced as a
new model on 2026-08-24 — it had been out of the feed since before the Aug 21
seed, so it was not in the known set, so it read as new. It had in fact been on
OpenRouter since 2025-12-09.

### Provider up for a new model

A model can also debut before anyone serves it. On 2026-10-28
`particle-ai/particle-1` was in the feed for one check at 19:28 UTC, was
announced as new, then dropped out, with its `/endpoints` page listing
`"endpoints": []`. The known set only grows, so without more state the model
would never be announced again when its provider arrived.

The state file now also keeps `lastFeedIds`, the ids in the feed at the last
successful check. A known id that was absent then and is present now has come
back. If its listing date is within `recentDebutDays` (14), it goes out at full
priority:

> **Provider up for a new model**
> particle-ai/particle-1 (Particle AI: Particle-1) · listed 2026-10-28
>
> Announced earlier without a provider, now back in the feed. Run pnpm
> db:sync-models to record it.

An older id that comes back joins the "Model back on OpenRouter" notice above.
Each comeback notifies once; the next check sees it in `lastFeedIds`.

## Setup

```powershell
pwsh -File model-watch\setup-pushover.ps1   # credentials → model-watch\.env
pwsh -File model-watch\install-task.ps1     # register the scheduled tasks
```

`setup-pushover.ps1` copies the Pushover application token and user key out of
the SSM parameters the admin-notification stack already uses
(`/otr-notification/pushover/{api-token,user-key}`, us-east-1), so nothing has to
be retyped and no secret lands in git — `model-watch/.env`, `state/` and `logs/`
are all gitignored. Pass `-Token` / `-UserKey` to set them by hand instead.

These pushes reuse the **OTR Alerts** Pushover application, so on the phone they
arrive under that app's name. To give them their own name and icon, create a
second application at <https://pushover.net/apps/build> and re-run with
`-Token <the new one>`.

They go out at **priority 1 (high)**, which bypasses the phone's quiet hours but
does not re-alert until acknowledged — unlike the `BAD-ERROR` path in the
notification stack, which is priority 2 on purpose. Change `pushoverPriority` in
`config.json` if that is the wrong trade.

Without Pushover credentials the watch still runs and still raises the desktop
toast; it logs one line saying Pushover was skipped.

## Verifying it

```powershell
node model-watch\check-new-models.mjs --test      # one sample notification, both channels
node model-watch\check-new-models.mjs --dry-run   # check the feed, notify nothing, change nothing
Get-Content model-watch\logs\watch.log -Tail 20   # what the scheduled runs have been doing
Start-ScheduledTask -TaskName 'OpenRouter Model Watch' -TaskPath '\Johanna Benchmarks\'
```

To rehearse a real find, delete a couple of ids from `state/known-models.json`
and run the check — it will report them, notify, and put them back. Pick ids of
models listed *recently* if you want to see the "new" path; delete an old one
and you will correctly get the quieter "back on OpenRouter" notification
instead. `--dry-run` does the same classification and reports it without
notifying anyone or touching the state file.

## The two scheduled tasks

`install-task.ps1` registers both under the **Johanna Benchmarks** folder in Task
Scheduler:

| Task | Trigger | What it does |
| --- | --- | --- |
| `OpenRouter Model Watch` | every 15 min, and 2 min after logon | the check |
| `OpenRouter Model Watch Toast` | none — started on demand | draws the toast |

The odd-looking split buys one thing: no console window flashing on the desktop
every 15 minutes. A task set to *run whether the user is logged on or not* runs
in session 0 and draws nothing on screen — but session 0 also has no desktop to
show a toast on, so when the check has news it writes the text to
`state/pending-toast.json` and starts the second task, which Task Scheduler runs
in whatever session is logged on.

**Registering the session-0 (S4U) task requires one elevated run.** Without it
the installer falls back to an interactive task, which works exactly as well
except that it only runs while you are logged in and flashes a console window
each check. To upgrade later, from an admin shell:

```powershell
pwsh -File model-watch\install-task.ps1 -Mode Background
```

Other knobs: `-IntervalMinutes 30`, `-NodePath`, `-TaskName`. Re-running the
installer replaces the existing registration, so it is also the repair tool.

Remove everything with `pwsh -File model-watch\uninstall-task.ps1` (the scripts,
state and logs stay).

## Interval

15 minutes. The models endpoint is a cached public listing that costs no credits,
so 96 calls a day is nothing, and it halves the worst-case delay versus 30. If
that ever feels chatty, `install-task.ps1 -IntervalMinutes 30` is the whole
change — the interval lives in the task, not in `config.json`.

## Failure behavior

The failure this tool must not have is dying quietly, so:

- A failed fetch is retried three times, then counted. Six consecutive failures
  (90 minutes) sends **one** notification saying the watch is blind, and then it
  stays quiet until the feed comes back.
- Nothing is ever removed from the known-id list. A model that drops out of the
  feed for one check and returns is not "new" again.
- A model that was *already* out of the feed when the list was seeded is the one
  case that guard cannot cover — it was never in the set to begin with. The
  listing-date check catches it instead, and calls it a comeback rather than a
  drop. Reseeding on a day when a single-provider model is down would otherwise
  reproduce the false alarm every time.
- A first run — and any run after `state/` is deleted — seeds the list silently
  rather than announcing all 477 models as new.
- Pushover and the toast are independent: either can fail without stopping the
  other or failing the check.
- `logs/watch.log` keeps every run and rotates at 512 KB.

## Files

| File | |
| --- | --- |
| `check-new-models.mjs` | the check; zero dependencies, runs on bare node |
| `config.json` | behavior knobs, all documented inline |
| `toast.ps1` | the Windows toast |
| `install-task.ps1` / `uninstall-task.ps1` | Task Scheduler registration |
| `setup-pushover.ps1` | credentials from SSM into `.env` |
| `state/known-models.json` | the ids seen so far (gitignored) |
| `logs/watch.log` | run log (gitignored) |
