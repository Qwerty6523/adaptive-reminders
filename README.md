# Adaptive Reminders

**A self-maintaining system for Apple Reminders that learns your rhythms instead of making you configure them.**

Every task manager makes you declare "repeat every 7 days" — and then that number is wrong forever, because your real life doesn't run on a fixed cadence. Adaptive Reminders flips it: you just use Reminders normally, and the system *measures* your rhythms from what you actually complete.

## The ideas

1. **Intervals are learned, not set.** When a recurring item is completed, the next one is scheduled from the *completion date* plus an interval the system re-estimates from your recent completion history (median of recent gaps, protected against one late week permanently distorting it). Recurring items carry their current estimate in the title: `Change Water Filter~90`, `Water the Plants~6`.
2. **Recurring items are promoted by evidence, not configuration.** Do a one-off three or more times on a regular rhythm and the system graduates it into a recurring item on its own. You never fill in a repeat form.
3. **Your working list is a rolling 7-day window.** Future items sleep in their category lists. When an item's due date comes within a week, it moves into your To Do list — as a subtask under a parent reminder for its category — and if you push it beyond a week, it moves back out. To Do never grows past a week, no matter how much the system is tracking behind it.
4. **Date-only stays date-only.** Due dates in this system are dates, not times — nothing should ever sit on the board showing a spurious 12:00 AM. A sensor pass watches for items that pick up a stray midnight time (it happens, usually when an item is created by another app or a sync) and flags them so a later pass can rebuild them clean. The standard the whole system is held to: **open Reminders once, and the board is right** — no second open to wait for a repair, a filing, or a successor item.

Supporting detail: the system counts how many times each item's due date gets pushed (`Due Date Changes` in the notes metadata), which turns "things you keep stalling on" into data instead of guilt.

Two design rules hold everything together: the system is **stateless** — all of its state lives inside the reminders themselves (titles, notes metadata), never in a side database — and every step **checks before it creates**, so an interrupted run heals on the next open or close instead of duplicating work.

## How it works

**Lists.** One `To Do` list plus seven category ("parent") lists: Shopping, Chores, Family, Personal, Work, Events, Bills. Inside To Do there are seven parent *reminders* with the same names; this week's items live under them as subtasks. (You can rename the categories — just keep the names identical in the lists, the parent reminders, and the `parentLists` array in the scripts.)

**Triggers.** Everything runs off the Reminders app itself, via Shortcuts personal automations. The current production build is **v10**, two chains:

- **Reminders OPENED →** *Update To Do List*, the open chain:
  - **ClearMidnightTimes v5.3** — the date-only sensor. It detects recently created items carrying a timed midnight and marks them; rebuilding (not in-place editing) is what actually strips the time, because a reminder born with time components keeps them under every in-place write.
  - **The owed-recur check (Seat 2)** — catches completions made *outside* the app (for example, an item completed through another tool) whose next iteration was never created, and runs Maintain for exactly those items — before the filing pass, so a successor that's due inside the window is created and filed on the same open, not after a second one.
  - **The filing pass** — the 7-day two-way mover described above.
  - **Update Due Date Counter** — compares each due date against the last-seen value in its notes and counts changes.
  - **Date-Only Sweep** — a gated repair pass that rebuilds the items the sensor flagged.
  - **AutoPush** — moves anything overdue to today (by calendar day; future-dated and undated items are never touched).
  - **MirrorGate** — a small inline gate in front of the Counter step that keeps rapid repeat opens from stacking Counter runs on top of each other; it fails open (any error in the gate means RUN), so a confused gate can never take a pass down with it.
  - **The Bailiff** — a tail step that checks a marker log for passes a previous close left *owing* (a close that died mid-run) and runs exactly those, once, in the close chain's own order. Debts are collected on the open; nothing runs twice.
- **Reminders CLOSED →** *RecurranceUpdater*, the close chain:
  - **ChainGate** — a small inline gate at the head that decides whether this close runs the Analyzer (RUN), skips it but runs the rest of the chain (SKIP), or stops the close outright (STOP), so burst closes don't stack Analyzer runs.
  - `RecurrenceAnaylsis.js` — detects rhythms among completed one-offs and promotes them.
  - *Update Completed Parent* — backfills the `Parent: X` tag onto recently completed reminders.
  - **Adopt Orphans** — if you complete an item in its home list instead of in To Do, Adopt files that completion under its To Do parent in the same close, so the learning below still sees it.
  - `MaintainAdaptiveReminders.js` — relearns intervals, creates the next iterations in the parent lists, logs the run.
  - A **filing sweep** for the close chain — so an item that comes into range during a close is filed in that same close instead of waiting for the next open — has been designed and sheeted; it is not installed yet.

**Metadata.** Items carry a small header in their notes: `Parent: Shopping**#recurring`, followed by a `----` block with `Last Due Date:` and `Due Date Changes:`. Anything you write in the notes beyond that is yours — it's preserved across iterations. Two control lines are read from the most recent completed copy: `Adaptive: Done` ends a series for good, and `Adaptive: Paused` (optionally `until YYYY-MM-DD`) suspends one without deleting its history.

## Status

- **v1.0.0** (October 2026) was the first public release — the kit in this repo.
- The production system has kept evolving through daily use and is now at **v10** (the chains above). The scripts under `scripts/` are the current production versions: `MaintainAdaptiveReminders.js` (including the December 2026 guarded run), `RecurrenceAnaylsis.js` (the guard-strip build), `ClearMidnightTimes-v5.3.js`, `AutoPush-v1.1.js`, and `OwedRecurCheck-1.0.js`. A few components (ChainGate, MirrorGate, the Bailiff, and the owed-recur check) run as inline script steps inside the shortcuts rather than as standalone scripts; their canonical sources are in `scripts/` too, as files to copy and paste into those steps. Personal names that appeared in code comments and example titles have been scrubbed from the copies in this repo; the logic is unchanged.
- The system is currently in a **maintenance-only break (until about December 28, 2026)**: no new features are being built, but the chains are watched twice daily for deaths or principle breaks, and those get fixed. New ideas are being collected and vetted for after the break.

## Install

You need an iPhone with Shortcuts and the free **Scriptable** app (1.8 or later — the chains assume the 1.8 line).

1. **Create the lists** above, and the seven same-named parent reminders inside To Do.
2. **Install the Scriptable scripts** (in `scripts/`): create scripts named exactly `MaintainAdaptiveReminders` and `RecurrenceAnaylsis` (yes, the misspelling is load-bearing — the shortcuts call it by that name), plus `ClearMidnightTimes` and `AutoPush`, and paste in the contents of the matching files. Four components don't live in the script list at all — they run as **inline script steps inside the shortcuts**, and their full source is in `scripts/` as files to copy and paste into those steps: `ChainGate-1.1.js` (in RecurranceUpdater), and `MirrorGate-1.0.js`, `Bailiff-1.0.js`, and `OwedRecurCheck-1.0.js` (in Update To Do List). `Due_Date_Analysis.js` is optional (see below).
3. **Add the shortcuts.** The v1.0 iCloud share links have been retired — the shortcuts have changed substantially since (v10 adds the gates, the Bailiff, the sweep, Adopt Orphans, and the owed-recur check), and an old link would install a chain that no longer matches this README. Install the current v10 shortcuts from these links, in this order:
   - **Update To Do List** — the open chain: https://www.icloud.com/shortcuts/38e49d21dd6842f2ac23d6bfbcdf26f8
   - **RecurranceUpdater** — the close chain: https://www.icloud.com/shortcuts/dacc1ade61264df89b1b7aa034612678
   - **Adopt Orphans (Close Chain)** — a close-chain dependency: https://www.icloud.com/shortcuts/7c59078fe7c84738a294890a9b7d47b0 — this is the seated copy RecurranceUpdater runs first on every close (the display-free build). It arrives named **Adopt Orphans**; RecurranceUpdater calls it by the name *Adopt Orphans (Close Chain)*, so rename it to that after installing, or re-point RecurranceUpdater's Run Shortcut step at the name it landed with.
   - **Update Completed Parent** — a close-chain dependency: https://www.icloud.com/shortcuts/4b1e96dd0e714b0f993d0f70767b45ec

   RecurranceUpdater calls Adopt Orphans (Close Chain) and Update Completed Parent by name, so all three close-chain shortcuts are required — install the two dependencies alongside it, and make sure their names match what it calls.
4. **Create the automations** (personal automations can't be shared, so these three minutes are manual): Shortcuts → Automation → App → Reminders →
   - *Is Opened* → run Update To Do List.
   - *Is Closed* → run RecurranceUpdater.
5. **Use Reminders normally.** Add items as subtasks of the right parent in To Do with a due date (a home-screen capture shortcut that asks title / category / due date helps). Complete things when you actually do them — completion times are the training data. Give the system a few weeks: items need ~3 completions before the learning kicks in.

## Make it yours

Nothing here is hard-coded to one person's life. The knobs, in the order you'll probably want them:

- **Your categories.** Rename or replace the seven parent lists (add "Health", drop "Events", whatever fits). Change the names in three places so they match exactly: your Reminders lists, the seven parent reminders in To Do, and the `parentLists` array near the top of `MaintainAdaptiveReminders.js` and `RecurrenceAnaylsis.js`. That array is the single source of truth for the scripts.
- **Window length.** 7 days is a choice, not a law. In *Update To Do List*, the window is one date calculation (today + 7 days) — change it to 3 for a tighter list or 14 for a calmer one. Keep it in sync with the resurrection threshold in `MaintainAdaptiveReminders.js` (items overdue by more than the window are rescheduled to tomorrow rather than dropped).
- **How fast things promote.** The Analyzer graduates a one-off after **3 regular completions** within the last year. Edit the thresholds near its pattern-detection section to require more evidence (4–5) if the system promotes things you didn't mean to make permanent.
- **How far back learning looks.** In `MaintainAdaptiveReminders.js`: `LEARNING_WINDOW_DAYS` (400) is how much completion history informs an interval; `ACTIVE_WINDOW_DAYS` (90) is how recent the last completion must be for an item to keep being maintained — raise it if you maintain slow seasonal items.
- **The rhythm itself.** You don't configure intervals at all — but completing items when you actually do them (rather than batch-checking later) is what keeps the learned numbers honest.

## Honest limitations

- **It can fail silently, rarely.** iOS occasionally kills a script mid-run ("could not run script"). The system is designed for this: every step checks before creating, the gates keep heavy passes from overlapping, and the Bailiff collects whatever a dead close left owing — so a missed run heals on the next open/close, with no duplicates. Run logs land in iCloud Drive → Scriptable → Downloads (`MaintainLog.txt`, `NewReminders.txt`, and the chain marker log).
- **Scriptable is required** for the learning parts. It is actively maintained: the current release is 1.8.5 (November 2026), and the 1.8 line matters here — 1.8.2 added the "Allow Long Running" option for script actions in Shortcuts, and the system's script steps run with it on. The mover and counter are pure Shortcuts.
- **Some fixes can't be done in place.** A reminder born with time components can't be made date-only by editing it — the system rebuilds it instead, and the rebuild can only copy what Scriptable's Reminder API exposes (it has no access to flags, tags, parents, or alarms, which is why some steps live in Shortcuts rather than scripts).
- **Due_Date_Analysis.js** is a standalone report (postponement patterns, category stats) that reads an exported `ReminderData.txt`. It's a manual extra, not part of the automation; the export tooling isn't included in this kit.
- **Not for shared lists.** The metadata lives in notes and titles; people you share a list with will see the `~N` suffixes.

## Why not just use Todoist's `every!` / Things' "after completion"?

Those anchor the next occurrence to your completion — a good idea this system also uses — but the interval is still a number *you* picked once. Here the interval itself is re-measured from your history, one-offs promote themselves, and it all runs on stock Apple Reminders.

---

*Built and refined through daily use. The learning in the scripts includes robust interval learning (median + outlier rejection), calendar-day math, a regime-change test so a genuine change of rhythm isn't filtered out as noise, and preservation of your own notes across iterations.*

## Repository layout

- `scripts/MaintainAdaptiveReminders.js` — relearns intervals, creates next iterations, writes `MaintainLog.txt`
- `scripts/RecurrenceAnaylsis.js` — detects rhythms among completed one-offs and promotes them
- `scripts/ClearMidnightTimes-v5.3.js` — the date-only sensor (marks timed-midnight items for rebuild)
- `scripts/AutoPush-v1.1.js` — moves overdue items to today
- `scripts/OwedRecurCheck-1.0.js` — the owed-recur check (Seat 2) for the open chain (runs as an inline step)
- `scripts/Bailiff-1.0.js` — collects passes a dead close left owing (runs as an inline step in the open chain)
- `scripts/ChainGate-1.1.js` — the close chain's head gate (runs as an inline step)
- `scripts/MirrorGate-1.0.js` — the gate in front of the Counter step (runs as an inline step)
- `scripts/Due_Date_Analysis.js` — optional standalone postponement/pattern report
- The shortcuts themselves are installed from the iCloud links in Install — shortcuts can't be committed to git in an installable form.

## License

MIT — see `LICENSE`. Use it, fork it, build on it.
