// AutoPush.js — v1.1 (2026-11-19; v1 2026-11-07)
// Working name — the owner's scripts carry descriptive names
// (ClearMidnightTimes, MaintainAdaptiveReminders); the name is
// his call, the file is easy to rename.
//
// What it does, in the owner's grammar: "overdue" does not exist —
// if it's late, it can't go back in time, so it's due today.
// This script automates the catch-up half of that rule. Every
// incomplete reminder whose due DATE (local calendar day) is
// before today gets its due date moved to today. Nothing else
// is ever moved:
//   - items due today (at any time, even earlier today) — the
//     comparison is by calendar day, so they are already
//     "due today" and are left byte-for-byte alone;
//   - future-dated items — a deliberate push further out is
//     the owner's to make, never this script's;
//   - Anytime items (no due date) — untouched;
//   - completed items — never read (allIncomplete only).
// The time-of-day is preserved exactly: a 5:00 PM item pushed
// from Nov 5 lands Nov 7 at 5:00 PM; a date-only item lands at
// local midnight via calendar setDate arithmetic (Maintain's
// addDays pattern), never a frozen UTC instant.
//
// IN PLACE, NEVER REBUILT. The push edits the existing
// reminder and saves it — no copy, no delete, no new
// identifier. That is the deliberate opposite of
// ClearMidnightTimes' rebuild machinery, and it is why To Do
// is IN scope here: a rebuild in To Do orphans the subtask
// link (the Oct 26 stranding failure CMT v4.1 guards against),
// but an in-place save changes neither the identifier nor the
// Parent Reminder link, so a past-due item is a today item
// wherever it rests and can be pushed where it sits.
//
// THE WITNESSES. A due-date write is exactly what two other
// components watch for, both reading figures in the reminder's
// own notes:
//   - The Counter (Update Due Date Counter) ledgers the write
//     in its footer — "---- / Last Due Date: <Mon D, YYYY> /
//     Due Date Changes: <n>" — incrementing the count once per
//     pass where the live date differs from the footer's.
//     Verified from live exports (2026-11-01): the footer's
//     date is date-only even for timed items (a 5:00 PM item's
//     footer reads "Last Due Date: Nov 2, 2026"), so a footer
//     written in that exact format reads back in step.
//   - ClearMidnightTimes v4.9's S1/S2 sensor compares the live
//     date and the footer's count against the DDC figure in
//     its stamp line ("ClearMidnightTimes: date-only · DDC=n")
//     to detect a due-date write since the last clean — a
//     write is its infection signal, and a mismatch means HEAL.
// A push that changed the date and touched nothing else would
// light up both witnesses on the next pass for every pushed
// item: the Counter would count the push (arguably correct —
// a push IS a due date change), and CMT would rebuild every
// pushed system item as a suspected infection (pure churn —
// one rebuild per push, forever). So this script maintains
// the witnesses in the same write, BUT ONLY WHERE IT IS SAFE:
//   - QUIET item (footer present, live date = footer date,
//     stamp absent, plain, or in step with the footer): the
//     footer is advanced — Last Due Date becomes today, Due
//     Date Changes increments by exactly 1 (the push is one
//     change; the Counter, seeing live = Last on its next
//     pass, adds nothing more — no double count) — and a CMT
//     stamp, when present, is re-recorded at the new count,
//     mirroring v4.9's own S1 move ("stamp re-recorded at
//     footer+1 anticipating the Counter"). After the write no
//     witness disagrees: Counter quiet, CMT quiet.
//   - HEAL-PENDING item (v4.9's ddcDecide would return "heal"
//     BEFORE the push — S1: live date ≠ footer date, an
//     unledgered write landed; or S2: stamp DDC ≠ footer DDC,
//     a ledgered write is awaiting its heal): the notes are
//     left EXACTLY as found. Bringing the witnesses in step
//     here would hide a possible midnight infection from the
//     one sensor that can heal it — updated figures would
//     read "quiet" over an infected item. Left alone, the
//     existing machinery processes this push exactly like a
//     hand push in the app: CMT sees the mismatch at the next
//     open and heals (its stamp ends re-recorded at the new
//     footer count), the Counter ledgers the date move once.
//   - NO-FOOTER item: notes untouched. Some items
//     legitimately have no footer (the Counter's Find excludes
//     flagged items and items tagged Recurring / Extended /
//     Persistent / Long-Term), and for the rest the Counter
//     births the footer on its next pass at the date it first
//     sees — the pushed date — which is its designed
//     first-sighting behavior (sentinel count lands at 0).
//     CMT's own verdict for a no-footer item is "deferred";
//     nothing here disturbs that.
//   - CARRIED item (a DateHeal marker present in the notes):
//     mid-heal — the heal machinery owns the item this open,
//     and this script does not touch it at all: no date write,
//     no notes write, no save (v1.1). v5.1's ddcDecide checks
//     the marker FIRST, before the footer, and the verdict
//     below now mirrors that order. The case is producible:
//     a death between the sensor and Heal leaves a marked
//     item overnight; if its true date then passes, an
//     unguarded push would move it to today under a marker
//     naming the older true date, and Heal would act on the
//     stale marker and pull it back — a wasted heal cycle
//     and a day's lag. Skipped here, the item heals at its
//     true date this open and, if that date is past, is
//     pushed at the next open like any settled item.
// All notes edits are SURGICAL — single-line regex swaps of
// the footer's two lines and the stamp line, everything else
// byte-for-byte — the same technique as v4.9's withDDCStamp.
// The notes are never rebuilt wholesale.
//
// LOAD-BEARING ASSUMPTION, DRILL BEFORE TRUSTING: an in-place
// Scriptable save that assigns a midnight dueDate with the
// Maintain flag sequence (dueDateIncludesTime = false before
// AND after the assignment, isAllDay = true) preserves a
// clean item's date-only state. The neighboring facts are
// proven — a notes-only Scriptable save leaves due-date
// components untouched (the v4.9 drill, 2026-11-06), and the
// flag sequence is how every system copy is born clean — but
// this exact write (new midnight date, in place, on a clean
// item) has NOT been drilled on the phone. The first drill
// checks three glances in the Reminders app after one run:
// (1) a pushed date-only item shows NO 12:00 AM; (2) a pushed
// 5:00 PM item still shows 5:00 PM; (3) after the next
// Reminders open, a pushed system item's Due Date Changes
// has risen by exactly 1 and CMT's log shows NO heal for it.
// If (1) fails, stop — the fallback avenue (rebuild for
// parent-list date-only items, CMT-style) is a different
// build, not a tweak of this one.
//
// SEAT: standalone Scriptable script, run by hand, for its
// drill life. Whether it later folds into Update To Do List
// is a separate decision, made after the drill, one change
// at a time — and after ClearMidnightTimes v4.9's first
// production runs at step 1 verdict clean. The recommended
// eventual seat (the owner's question, 2026-11-07; recommendation
// recorded, his call pending) is BEFORE CMT, as the new
// step 1: because this script maintains the witnesses in its
// own write, CMT running second sees live date = footer on
// every maintained push (S1/S2 silent), audits the board in
// its final for-the-day state, and heals any heal-pending
// item from its already-pushed copy in the same pass — and
// the pushes land before Pass 1, so newly-due-today items
// file into To Do in the same open. That seat is welded to
// the witness design above: had the pushes been date-only
// writes, S1 would heal-churn the whole pushed population
// in the same pass, and the seat would have to be after
// CMT, before the Counter, instead.
//
// SEAT UPDATE (2026-11-19): both gates are cleared — the
// standalone drill passed 2026-11-07, and the sensor line
// v4.9 → v4.10 → v5.0 → v5.1 has verdicted clean at every
// step. The seat was re-examined against the current chain
// before building (the owner's challenge, 2026-11-19): the
// before-CMT recommendation above was made against v4.9,
// whose S2 was a heal; in v5.1 S2 is a stamp sync, and
// Pass 1's Find (Due Date before CheckDate) files past-due
// items whether or not a push landed first, so the head
// seat's filing synergy does not exist. DECISION: v1.1 is
// seated at the TAIL of Update To Do List — after Part D,
// before the Counter step — so the sensor, Heal, Verify
// and the paperwork all see exactly the board they were
// validated on, carried items are healed and unmarked
// before this script runs (the CARRIED guard is insurance
// here, not load-bearing), and the Counter still runs
// after the pushes as the final word on footers. The head
// seat's one surviving virtue was death-priority, and it
// was stood down on the owner's facts: chain deaths are
// uncommon, mostly from rapid open/close poking, and the
// deaths themselves are slated for work — the seat is not
// warped around a failure mode that is being repaired.
// The witness language was re-verified against v5.1's
// ddcDecide before seating: S1 (live ≠ footer) still marks
// for heal, and this script's heal-pending class still
// covers it; the marker-first ordering is the one v1
// missed, and v1.1 mirrors it (the CARRIED class above).
//
// KNOWN LIMITS, stated plainly:
//   - A reminder deliberately timed for exactly 12:00 AM is
//     indistinguishable from a date-only one at midnight
//     (Scriptable's flag read is blind there — the v4.8
//     finding) and is pushed as date-only, matching the
//     standing no-time-by-default preference, as in CMT.
//   - Native recurrence rules are neither read nor written:
//     Scriptable's API does not expose them, and an in-place
//     date assignment on a natively-recurring reminder has
//     not been tested on this phone. The adaptive system's
//     own copies carry no native rules and are unaffected.
//     UNVERIFIED for native repeats — flagged, not handled.

// ---------- Helpers (shared with the other scripts) ----------

// Whole local days since the epoch, for DST-proof day
// differences — Maintain's dayNumber, verbatim logic.
const DAY_MS = 24 * 60 * 60 * 1000;
function dayNumber(date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;
}

// A comparable key for a Date's LOCAL calendar day — v4.9's
// dueKeyOf, verbatim, so the footer comparison below speaks
// exactly CMT's language.
function dueKeyOf(date) {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

const MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_INDEX = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

// The footer date string in the Counter's own format, as
// verified in live exports: "Nov 7, 2026" — abbreviated month,
// no leading zero, comma, year. Date-only even for timed items.
function footerDateString(date) {
  return `${MONTH_ABBR[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
}

// ---------- The witnesses (read exactly as v4.9 reads them) ----------

// The counter footer's two figures, or null when the item has
// no readable footer — v4.9's parseFooter, verbatim.
function parseFooter(notes) {
  const lm = (notes || "").match(/Last Due Date:\s*([A-Za-z]{3})\s+(\d{1,2}),\s*(\d{4})/);
  const cm = (notes || "").match(/Due Date Changes:\s*(\d+)/);
  if (!lm || !cm || !(lm[1] in MONTH_INDEX)) return null;
  return {
    lastDueKey: `${lm[3]}-${MONTH_INDEX[lm[1]]}-${lm[2]}`,
    ddc: parseInt(cm[1], 10),
  };
}

// The CMT stamp's recorded DDC: { present, ddc } — ddc is
// null for a pre-v4.9 plain stamp. v4.9's stampInfo, verbatim.
function stampInfo(notes) {
  const m = (notes || "").match(/^ClearMidnightTimes: date-only(?: · DDC=(\d+))?\s*$/m);
  if (!m) return { present: false, ddc: null };
  return { present: true, ddc: m[1] === undefined ? null : parseInt(m[1], 10) };
}

const STAMP = "ClearMidnightTimes: date-only";
function stampLine(ddc) {
  return `${STAMP} · DDC=${ddc}`;
}

// A DateHeal marker's presence — v5.1's markerInfo regex,
// presence only. A marked item is carried by the heal.
function markerPresent(notes) {
  return /^DateHeal:\s*[A-Za-z]{3}\s+\d{1,2},\s*\d{4}/m.test(notes || "");
}

// Decide, from the item's PRE-PUSH state, whether the
// witnesses may be maintained in the same write. Mirrors
// v4.9's ddcDecide ordering, minus its baseline act (arming
// stamps is CMT's job, not this script's — the one exception
// is a stamp that is already present, re-recorded below):
//   "carried":      a DateHeal marker is present — the item
//     is the heal machinery's this open; skip it entirely.
//   "heal-pending": ddcDecide would heal (S1 or S2) — leave
//     every witness byte exactly as found.
//   "no-footer":    no ledger exists to maintain.
//   "maintain":     quiet or baseline-shaped — safe to bring
//     footer (and stamp, if present) in step with the push.
function witnessVerdict(r, notes) {
  if (markerPresent(notes)) return { mode: "carried" };
  const footer = parseFooter(notes);
  if (!footer) return { mode: "no-footer" };
  if (footer.lastDueKey !== dueKeyOf(r.dueDate)) {
    return { mode: "heal-pending", why: "S1" };
  }
  const stamp = stampInfo(notes);
  if (stamp.present && stamp.ddc !== null && stamp.ddc !== footer.ddc) {
    return { mode: "heal-pending", why: "S2" };
  }
  return { mode: "maintain", footer, stamp };
}

// The maintained notes: footer's Last Due Date → today, Due
// Date Changes → old + 1, and the CMT stamp line (only when
// one is already present) re-recorded at the new count.
// Surgical single-line swaps; all other bytes ride through.
function maintainedNotes(notes, verdict, today) {
  const newDDC = verdict.footer.ddc + 1;
  let out = notes
    .replace(/Last Due Date:\s*[A-Za-z]{3}\s+\d{1,2},\s*\d{4}/, `Last Due Date: ${footerDateString(today)}`)
    .replace(/Due Date Changes:\s*\d+/, `Due Date Changes: ${newDDC}`);
  if (verdict.stamp.present) {
    out = out.replace(/^ClearMidnightTimes: date-only.*$/m, stampLine(newDDC));
  }
  return out;
}

// ---------- Run log + chain markers (CMT v4.9's patterns) ----------
// The report is collected line by line and flushed in phases
// to Downloads/AutoPushLog.txt, so a run killed mid-flight
// keeps everything up to its last flush; chain brackets land
// in Downloads/ChainMarkers.txt under the name "AutoPush".
// Both writes are wrapped end to end: a log failure must
// never break the push it only records.

const runLog = [];
function logLine(s) {
  console.log(s);
  runLog.push(s);
}

let logFlushedCount = 0;
let logHeaderWritten = false;

function runLogStamp() {
  const now = new Date();
  const pad = n => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

function flushRunLog() {
  try {
    const fresh = runLog.slice(logFlushedCount);
    if (!fresh.length && logHeaderWritten) return;
    const fm = FileManager.iCloud();
    const dir = fm.joinPath(fm.documentsDirectory(), "Downloads");
    if (!fm.fileExists(dir)) fm.createDirectory(dir, true);
    const path = fm.joinPath(dir, "AutoPushLog.txt");
    let chunk = "";
    if (!logHeaderWritten) chunk += `\n===== AutoPush run — ${runLogStamp()} =====\n`;
    chunk += fresh.join("\n") + "\n";
    const prior = fm.fileExists(path) ? fm.readString(path) : "";
    fm.writeString(path, prior + chunk);
    logHeaderWritten = true;
    logFlushedCount = runLog.length;
  } catch (e) {
    console.log(`Run log write failed: ${e}`);
  }
}

function chainMark(script, stage) {
  try {
    const now = new Date();
    const pad = n => String(n).padStart(2, "0");
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    const fm = FileManager.iCloud();
    const dir = fm.joinPath(fm.documentsDirectory(), "Downloads");
    if (!fm.fileExists(dir)) fm.createDirectory(dir, true);
    const path = fm.joinPath(dir, "ChainMarkers.txt");
    const prior = fm.fileExists(path) ? fm.readString(path) : "";
    fm.writeString(path, prior + `${stamp} | ${script} | ${stage}\n`);
  } catch (e) {
    console.log(`Chain marker failed (${script} ${stage}): ${e}`);
  }
}

// ---------- The run ----------

chainMark("AutoPush", "START");

// "Today" is a local calendar day, snapped to local midnight
// exactly as Maintain snaps it. All comparisons are by day
// number, never by instant.
const today = new Date();
today.setHours(0, 0, 0, 0);
const todayNum = dayNumber(today);

const calendars = await Calendar.forReminders();
const todoList = calendars.find(cal => cal.title === "To Do") || null;

// The two lists an item can sit in while this run works on
// it: its snapshot list, or To Do if a transfer swept it
// there mid-run (v4.6.7's scope, borrowed). The re-fetch
// acts on the item wherever in that scope it now sits — an
// in-place push is list-agnostic, so a mid-run move costs
// nothing here.
function scopeFor(homeCal) {
  const out = [];
  if (homeCal) out.push(homeCal);
  if (todoList && todoList !== homeCal) out.push(todoList);
  return out.length ? out : calendars;
}

async function findReminderByIdentifier(identifier, scopeCals) {
  const current = await Reminder.allIncomplete(scopeCals || calendars);
  return current.find(item => item.identifier === identifier) || null;
}

// SNAPSHOT — one pass over EVERY list (To Do included; no
// list is skipped and none is special). A candidate is an
// incomplete reminder whose due day is before today. Only
// title, home list and identifier are recorded; the main
// loop re-fetches by identifier and never acts on a stale
// object (CMT v4.6's discipline).
const snapshot = [];
let dueTodayCount = 0;
let futureCount = 0;
let anytimeCount = 0;

for (const cal of calendars) {
  let reminders;
  try {
    reminders = await Reminder.allIncomplete([cal]);
  } catch (e) {
    logLine(`Could not read list '${cal.title}': ${e}`);
    continue;
  }
  for (const r of reminders) {
    if (!r.dueDate) { anytimeCount++; continue; }
    const diff = todayNum - dayNumber(r.dueDate);
    if (diff === 0) { dueTodayCount++; continue; }
    if (diff < 0) { futureCount++; continue; }
    snapshot.push({ title: r.title, cal, identifier: r.identifier, outcome: null });
  }
}

chainMark("AutoPush", `SNAPSHOT n=${snapshot.length}`);
flushRunLog(); // phase 1: snapshot context is durable from here

const pushed = [];
let maintainedCount = 0;
let healPendingCount = 0;
let noFooterCount = 0;
const errors = [];

// MAIN LOOP — re-fetch, re-derive, push in place.
for (const c of snapshot) {
  let fresh = null;
  let fetchFailed = false;
  try {
    fresh = await findReminderByIdentifier(c.identifier, scopeFor(c.cal));
  } catch (e) {
    fetchFailed = true;
  }

  if (fetchFailed) {
    errors.push(`${c.title} (${c.cal.title}): re-fetch failed — left for the next run`);
    c.outcome = "unprocessed";
    continue;
  }
  if (!fresh) {
    c.outcome = "gone"; // completed or deleted since the snapshot — never resurrected
    continue;
  }

  try {
    // Re-derive against the FRESH object: it may have been
    // hand-pushed, completed-and-recreated, or settled since
    // the snapshot. No longer past due → not this script's.
    const oldDue = fresh.dueDate;
    if (!oldDue) { c.outcome = "became-anytime"; continue; }
    const dayDiff = todayNum - dayNumber(oldDue);
    if (dayDiff <= 0) { c.outcome = "became-settled"; continue; }

    const notes = fresh.notes ? fresh.notes : "";
    const verdict = witnessVerdict(fresh, notes);
    if (verdict.mode === "carried") { c.outcome = "carried"; continue; }

    // The new due date: the old wall-clock time carried
    // forward by whole calendar days. setDate on a copy of
    // the old date handles month/year rollover and keeps the
    // local time-of-day (Maintain's addDays arithmetic,
    // extended to timed items); a midnight item lands on
    // today at local midnight.
    const newDue = new Date(oldDue);
    newDue.setDate(newDue.getDate() + dayDiff);

    const isMidnight =
      oldDue.getHours() === 0 && oldDue.getMinutes() === 0 && oldDue.getSeconds() === 0;

    if (verdict.mode === "maintain") {
      fresh.notes = maintainedNotes(notes, verdict, today);
    }
    // heal-pending and no-footer: notes are not assigned at
    // all — not even an identical string — so the save below
    // carries no notes write for those items.

    if (isMidnight) {
      // Date-only: the Maintain/CMT creation sequence — flag
      // off before the assignment as well as after, so the
      // date lands with no time components to preserve.
      fresh.dueDateIncludesTime = false;
      fresh.dueDate = newDue;
      fresh.dueDateIncludesTime = false;
      fresh.isAllDay = true;
    } else {
      // Timed: flag on before and after, same discipline —
      // the preserved time-of-day stays a real time.
      fresh.dueDateIncludesTime = true;
      fresh.dueDate = newDue;
      fresh.dueDateIncludesTime = true;
    }
    await fresh.save();

    if (verdict.mode === "maintain") maintainedCount++;
    else if (verdict.mode === "heal-pending") healPendingCount++;
    else noFooterCount++;

    pushed.push(`${fresh.title} (${fresh.calendar.title}) ${footerDateString(oldDue)} -> ${footerDateString(newDue)} [${verdict.mode}${verdict.why ? " " + verdict.why : ""}]`);
    c.outcome = "pushed";
  } catch (e) {
    errors.push(`${c.title} (${c.cal.title}): push failed, item untouched by this script beyond the failed save: ${e}`);
    c.outcome = "failed";
  }
}

logLine(`Main loop complete: ${snapshot.length} candidate(s) processed.`);
chainMark("AutoPush", "LOOPDONE");
flushRunLog(); // phase 2: the loop's outcomes are durable from here

// ACCOUNTING — every snapshot candidate ends in a counted
// outcome or is named as unaccounted (CMT v4.7's discipline).
const pushedCount = snapshot.filter(c => c.outcome === "pushed").length;
const failedCount = snapshot.filter(c => c.outcome === "failed").length;
const goneCount = snapshot.filter(c => c.outcome === "gone").length;
const settledCount = snapshot.filter(c => c.outcome === "became-settled" || c.outcome === "became-anytime").length;
const carriedTotal = snapshot.filter(c => c.outcome === "carried").length;
const unprocessedCount = snapshot.filter(c => c.outcome === "unprocessed").length;
const unaccounted = snapshot.filter(c => !c.outcome);
if (unaccounted.length) {
  errors.push(`UNACCOUNTED candidate(s): ${unaccounted.map(c => c.title).join(", ")}`);
}

logLine(`Pushed ${pushed.length} reminder(s) to today (${footerDateString(today)}):`);
pushed.forEach(t => logLine(`  - ${t}`));
logLine(`Witnesses maintained in the same write: ${maintainedCount}`);
logLine(`Witnesses left as found (heal pending — CMT/Counter process the push as a hand push): ${healPendingCount}`);
logLine(`No counter footer (notes untouched): ${noFooterCount}`);
logLine(`Carried — DateHeal marker present, left untouched for the heal: ${carriedTotal}`);
logLine(`Snapshot: ${snapshot.length} candidate(s) — pushed ${pushedCount}, failed ${failedCount}, gone during run ${goneCount}, settled before their turn ${settledCount}, unprocessed ${unprocessedCount}, carried ${carriedTotal}`);
logLine(`Left alone: ${dueTodayCount} due today, ${futureCount} future-dated, ${anytimeCount} anytime (no due date)`);
if (errors.length) {
  logLine(`Errors (${errors.length}):`);
  errors.forEach(t => logLine(`  - ${t}`));
}
logLine("Push complete.");
chainMark("AutoPush", "END");
flushRunLog(); // final phase

Script.complete();
