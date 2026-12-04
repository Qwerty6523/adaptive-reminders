// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: gray; icon-glyph: magic;
// Adaptive Reminder Maintenance Script — REFINED (2026-10-20)
//
// What this script does (unchanged in purpose):
// Maintains recurring reminders created by RecurrenceAnaylsis.js. Scans completed
// reminders in the To Do list whose title ends in ~N (e.g. "Buy Milk~7"), groups
// them by base title + parent, relearns the interval from actual completions,
// and creates the next reminder in the parent list.
//
// Refinements vs. the previous version:
// 1. CALENDAR-DAY MATH. Intervals are computed between whole local days, not
//    raw timestamps, so a completion at 9am vs 10:36pm no longer makes the
//    same real-world gap measure as two different intervals, and DST changes
//    can't shift a due date by a day.
// 2. ROBUST INTERVAL LEARNING. Uses the MEDIAN of recent intervals instead of
//    the mean, drops outlier intervals (more than 2x or less than 1/3 of the
//    current interval — e.g. one batch of very late completions), and clamps
//    any single relearn to between 1/2x and 2x of the current interval. One
//    bad week can no longer permanently distort ~N.
// 3. SAME-DAY DEDUP. Multiple completions of the same item on one day count
//    once (they used to inject 0-day intervals that dragged the average down).
// 4. LONGER LEARNING WINDOW, SAME ACTIVITY RULE. Completion history is read
//    back 400 days so slower items (~46 meds, ~90 items) can actually relearn,
//    but a group is only maintained if its last completion is within 90 days,
//    so items you deliberately stopped don't resurrect.
// 5. NO MORE SILENT DEATH. Previously, if the computed due date was more than
//    7 days in the past the item was silently dropped and never came back.
//    Now it is recreated due tomorrow and the resurrection is reported.
// 6. FORGIVING PARENT PARSING. The parent tag is found anywhere in the notes
//    (not only at the very start, not only when followed by "**"), matching
//    the other two scripts. Groups skipped for a missing/invalid parent are
//    listed in the summary instead of only in the console.
// 7. NOTES PRESERVED. Any user content in the completed reminder's notes
//    (after the "Parent: X**#recurring" header) is carried into the new
//    reminder instead of being discarded.
// 8. FASTER + SAFER DUPLICATE CHECK. Each parent list is loaded once per run
//    (not once per group), and the duplicate check also matches an incomplete
//    reminder with the same base title WITHOUT a ~N suffix.
// 9. RUN SUMMARY. Created / resurrected / skipped items are written to
//    Downloads/MaintainLog.txt (same folder the other scripts use) and logged,
//    so you can see what a run did without opening the console.
// 10. PAUSED / DONE (2026-10-27). The user can stop a recurring item without
//     deleting its history: add a line "Adaptive: Done" or
//     "Adaptive: Paused until YYYY-MM-DD" (or just "Adaptive: Paused" for
//     indefinite) to the OPEN reminder's notes, then complete that reminder.
//     The status is read from the MOST RECENT completed copy only, so a later
//     unmarked completion overrides it (that is the undo). Status-marked
//     completions never count as real completions: they are excluded from
//     the interval math, and any interval that spans one is dropped, so a
//     pause cannot teach the script that the item's rhythm got longer.
//     Done = never recreate. Paused until a future date = recreate nothing
//     until that date, then resume due that day at the pre-pause interval,
//     even if the pause outlasted the 90-day activity window. Paused with
//     no date = never recreate until the user hand-creates a copy and
//     completes it unmarked.
// 11. REGIME-CHANGE AGREEMENT TEST (2026-10-27). The outlier filter below
//     compares every gap to the CURRENT interval, so for an established
//     item a genuine change of rhythm (e.g. ~30 becoming ~7) is filtered
//     out as noise forever — the old gaps always stay "sane" and the
//     median never moves. Fix: before filtering, compare the last gaps
//     (up to 3) to EACH OTHER using the Analyzer's regularity test
//     (median + MAD). If they agree with each other but their median is
//     outside the 1/2x–2x clamp band around the current interval, they
//     are a new regime, not noise: the median is accepted directly,
//     bypassing filter and clamp for this one relearn, and the change is
//     named in the log entry. If they do not agree, nothing changes —
//     the existing filter/median/clamp path runs exactly as before.
//     Scatter can therefore never trigger a fast move, and a single odd
//     gap cannot either (it makes its window disagree with itself or
//     leaves the median on the old pattern).
// 12. PAUSED ROSTER IN THE LOG (2026-10-28). The run summary in
//     MaintainLog.txt gains a "Currently paused" section listing every
//     item whose most recent completed copy carries a pause that is
//     still in force (a future resume date, or indefinite), so the log
//     answers "what is paused right now?" at a glance instead of only
//     mentioning pauses inside the Skipped lines. Done items are not
//     listed there — they are finished, not paused. Note the roster can
//     only include pauses this script can see: statuses are read from
//     completed copies in the To Do list, so a pause marked on a copy
//     that was completed in a parent list never registers (and does not
//     appear here either).
// 13. HORIZON RADAR (2026-10-28). The summary gains an "On the horizon"
//     section covering the system's two silent cliffs: (a) dated pauses
//     resuming within the next 14 days, listed with their resume date
//     and the day count, so a returning item is expected rather than a
//     surprise; (b) active items whose last REAL completion is 60–90
//     days old — still inside the 90-day activity window, but close
//     enough to falling out of it that one completion saves them. Items
//     already past the window are not listed (they are gone, and the
//     Skipped lines already say so), and neither are items being resumed
//     by this very run.
// 14. CHAIN MARKERS (2026-10-29). Writes START / LOADED / END lines to
//     Downloads/ChainMarkers.txt via chainMark() below, so a Shortcuts
//     automation failure (which names no script) can be attributed to
//     the chain step that died. Pure instrumentation — no behavior
//     change; every marker write is wrapped so it cannot fail the run.
// 15. GUARDED RUN (2026-12-03). runMaintenance's body runs inside a
//     try/catch. On a throw it writes "Maintain | ERROR <message>" and
//     exits normally instead of failing the Run Script action that
//     called it. Reason: since the owed-recur Seat 2 install
//     (2026-12-02) this script also runs mid-open at Update To Do
//     List action 40, ahead of filing — an uncaught throw there
//     aborts the whole open (proven by the dead-Maintain probe,
//     2026-12-02). A caught death writes no END, so the marker watch
//     and the Bailiff read it exactly like a hard death (the Bailiff
//     collected one in the guarded probe run, 2026-12-03). Scope:
//     this seat only — no other chain script is wrapped. The
//     uncatchable class (OS kill, timeout) is unchanged.

// Initialize today’s date
const today = new Date();
today.setHours(0, 0, 0, 0);

// Configuration: Define all parent reminder lists
// NOTE: keep this list identical in all three scripts.
const parentLists = ["Shopping", "Chores", "Family", "Personal", "Work", "Events", "Bills"];
let targetLists = {};

// Time constraints
const DAY_MS = 24 * 60 * 60 * 1000;
const LEARNING_WINDOW_DAYS = 400; // how far back completions inform the interval
const ACTIVE_WINDOW_DAYS = 90;    // last completion must be this recent to maintain
const learningThreshold = new Date(today.getTime() - LEARNING_WINDOW_DAYS * DAY_MS);
const activeThreshold = new Date(today.getTime() - ACTIVE_WINDOW_DAYS * DAY_MS);

// ---------- Shared helpers (identical logic in all three scripts) ----------

// Strip the ~N suffix and normalize spacing/case for COMPARISON ONLY.
// Never store this normalized form as a title — it destroys real capitalization.
function normalizeTitle(title) {
  return title.trim().toLowerCase().replace(/\s+/g, " ").replace(/~(\d+)$/, "").trim();
}

// The reminder's title without its ~N suffix, original capitalization kept.
function baseTitleOf(title) {
  return title.replace(/~(\d+)$/, "").trim();
}

function intervalOf(title) {
  const m = title.match(/~(\d+)$/);
  return m ? parseInt(m[1]) : null;
}

// Find the parent list named in a reminder's notes, in any of the formats the
// family's scripts/shortcuts have written over time:
//   "Parent: Shopping**#recurring"   "Parent: Shopping** extra text"
//   "... Parent: Shopping ..."       (tag not at the start)
// Returns the canonical list name, or null.
function getParentListFromNotes(notes) {
  if (!notes) return null;
  const match = notes.match(/parent:\s*([a-z]+)/i);
  if (!match) return null;
  return parentLists.find(list => list.toLowerCase() === match[1].toLowerCase()) || null;
}

// Pause / done status written by the user into a reminder's notes, one line:
//   "Adaptive: Done"
//   "Adaptive: Paused until 2027-01-01"
//   "Adaptive: Paused"            (indefinite)
// If several status lines exist, the LAST one wins (the newest instruction).
// Returns null when the reminder carries no status line.
function getStatusFromNotes(notes) {
  if (!notes) return null;
  let status = null;
  for (const line of String(notes).split(/\r?\n/)) {
    let m;
    if ((m = line.match(/^\s*adaptive\s*:\s*done\b/i))) {
      status = { type: "done", until: null };
    } else if ((m = line.match(/^\s*adaptive\s*:\s*paused\s+until\s+(\d{4})-(\d{2})-(\d{2})/i))) {
      status = { type: "paused", until: new Date(+m[1], +m[2] - 1, +m[3]) };
    } else if ((m = line.match(/^\s*adaptive\s*:\s*paused\b/i))) {
      status = { type: "paused", until: null };
    }
  }
  return status;
}

// Whole local days since the epoch, for DST-proof day differences.
function dayNumber(date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;
}

function addDays(date, days) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// User-written note content worth keeping: the completed reminder's notes with
// the "Parent: X**" header and the #recurring marker removed.
// RE-REVIEW PATCH (2026-10-20 evening): the Update Due Date Counter metadata
// block ("----", "Last Due Date:", "Due Date Changes:") is ALSO stripped.
// It is per-instance bookkeeping — if it were carried over, the new reminder
// would inherit the old instance's "Last Due Date", and the counter shortcut
// would count the new due date as a spurious extra change on its first pass.
function preservedNotes(notes) {
  if (!notes) return "";
  return notes
    .replace(/parent:\s*[a-z]+\s*\*\*/i, "")
    .replace(/#recurring/g, "")
    .replace(/^-+\s*$/gm, "")
    .replace(/^Last Due Date:.*$/gm, "")
    .replace(/^Due Date Changes:.*$/gm, "")
    .replace(/^Adaptive:\s*(Done|Paused).*$/gim, "")
    .trim();
}

// ---------- Chain markers (2026-10-29) ----------
// Appends one timestamped line per stage to Downloads/ChainMarkers.txt,
// alongside the other chain logs. Purpose: the Shortcuts "automation
// failed" notification names no script, so after a failure the last
// marker in the file is where the RecurranceUpdater chain died.
// Writes are read-modify-write (FileManager has no append) and every
// call is wrapped: a marker failure must never break the run it is
// only observing. The file grows a few lines per Reminders close;
// delete or rotate it whenever — nothing reads it but us.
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

// ---------- Reminder list loading ----------

async function initializeReminderLists() {
  console.log("Initializing reminder lists...");
  try {
    let reminderLists = await Calendar.forReminders();
    parentLists.forEach(list => {
      let reminderList = reminderLists.find(c => c.title.toLowerCase() === list.toLowerCase());
      if (reminderList) {
        targetLists[list] = reminderList;
        console.log(`Found reminder list: ${list}`);
      } else {
        console.log(`Warning: Reminder list '${list}' not found in Reminders app`);
      }
    });
    let toDoList = reminderLists.find(c => c.title.toLowerCase() === "to do");
    if (toDoList) {
      targetLists["To Do"] = toDoList;
      console.log("Found reminder list: To Do");
    } else {
      console.log("Error: To Do reminder list not found");
    }
  } catch (e) {
    console.log(`Error loading reminder lists: ${e}`);
  }
}

// ---------- Maintenance ----------

async function maintainRecurringReminders() {
  console.log("Starting maintenance of recurring reminders...");
  const summary = { created: [], resurrected: [], resumed: [], paused: [], horizon: [], skipped: [] };

  let toDoList = targetLists["To Do"];
  if (!toDoList) {
    console.log("Skipping maintenance: To Do list not found");
    return summary;
  }

  let toDoReminders = await Reminder.all([toDoList]);
  chainMark("Maintain", `LOADED todo=${toDoReminders.length}`);
  console.log(`Loaded ${toDoReminders.length} reminders from To Do list`);

  // Completed recurring reminders within the learning window
  let completedRecurring = toDoReminders.filter(r =>
    r.isCompleted &&
    intervalOf(r.title) !== null &&
    r.completionDate &&
    r.completionDate >= learningThreshold
  );
  console.log(`Found ${completedRecurring.length} completed recurring reminders in To Do list (past ${LEARNING_WINDOW_DAYS} days)`);

  // Group by parent list + base title
  let groups = {};
  let unparented = [];
  for (let reminder of completedRecurring) {
    const baseTitle = baseTitleOf(reminder.title);
    const parentListName = getParentListFromNotes(reminder.notes);
    if (!parentListName) {
      unparented.push(reminder.title);
      continue;
    }
    const key = `${parentListName}:${normalizeTitle(baseTitle)}`;
    groups[key] = groups[key] || { parentListName, baseTitle, reminders: [] };
    groups[key].reminders.push(reminder);
  }
  if (unparented.length > 0) {
    summary.skipped.push(`${unparented.length} completed reminder(s) had no readable parent tag and were skipped: ${[...new Set(unparented)].join(", ")}`);
  }

  // Cache parent-list reminders: each list is loaded at most once per run
  const parentCache = {};
  async function incompleteBasesIn(listName) {
    if (!(listName in parentCache)) {
      const list = targetLists[listName];
      parentCache[listName] = list ? await Reminder.allIncomplete([list]) : [];
    }
    return parentCache[listName].map(r => normalizeTitle(r.title));
  }
  const toDoIncompleteBases = toDoReminders.filter(r => !r.isCompleted).map(r => normalizeTitle(r.title));

  for (let group of Object.values(groups)) {
    const { parentListName, baseTitle, reminders } = group;
    if (!baseTitle) {
      summary.skipped.push(`(empty base title) (${parentListName}): title was only a ~N suffix`);
      continue;
    }
    const parentList = targetLists[parentListName];
    if (!parentList) {
      summary.skipped.push(`${baseTitle}: parent list '${parentListName}' not found`);
      continue;
    }

    // --- Paused / Done status (2026-10-27) ---
    // Status comes from the MOST RECENT completed copy. Status-marked
    // completions are not real completions: their days never enter the
    // learning math below.
    const byCompletion = [...reminders].sort((a, b) => a.completionDate - b.completionDate);
    const latestOverall = byCompletion[byCompletion.length - 1];
    const status = getStatusFromNotes(latestOverall.notes);
    const markedDays = new Set(
      reminders.filter(r => getStatusFromNotes(r.notes)).map(r => dayNumber(r.completionDate))
    );
    const realReminders = reminders.filter(r => !getStatusFromNotes(r.notes));

    let resuming = false;
    if (status && status.type === "done") {
      summary.skipped.push(`${baseTitle} (${parentListName}): marked Done — will not be recreated`);
      continue;
    }
    if (status && status.type === "paused") {
      if (!status.until) {
        summary.paused.push(`${baseTitle} (${parentListName}) — paused indefinitely`);
        summary.skipped.push(`${baseTitle} (${parentListName}): Paused (no resume date) — create a copy by hand and complete it unmarked to resume`);
        continue;
      }
      if (dayNumber(today) < dayNumber(status.until)) {
        summary.paused.push(`${baseTitle} (${parentListName}) — until ${status.until.toDateString()}`);
        const daysUntilResume = dayNumber(status.until) - dayNumber(today);
        if (daysUntilResume <= 14) {
          summary.horizon.push(`${baseTitle} (${parentListName}) — resumes ${status.until.toDateString()} (in ${daysUntilResume} day${daysUntilResume === 1 ? "" : "s"})`);
        }
        summary.skipped.push(`${baseTitle} (${parentListName}): Paused until ${status.until.toDateString()}`);
        continue;
      }
      // Resume date reached: fall through and create, due today, at the
      // pre-pause interval. The 90-day activity window does not apply —
      // a long pause must not kill an item the user only paused.
      resuming = true;
    }

    // Unique REAL completion DAYS, oldest first (same-day completions count once)
    const daySet = new Set(realReminders.map(r => dayNumber(r.completionDate)));
    const days = [...daySet].sort((a, b) => a - b);
    // Anchor for due-date math: the last real completion if there is one,
    // otherwise (item was paused before ever really completing) today.
    const lastCompletionDay = days.length > 0 ? days[days.length - 1] : dayNumber(today);
    const lastDate = new Date(today);
    lastDate.setDate(lastDate.getDate() - (dayNumber(today) - lastCompletionDay));

    // Horizon radar: fading soon — last real completion 60–90 days ago.
    // The item is still maintained this run; this is the warning that one
    // completion in the next stretch is all that keeps it recurring.
    const daysSinceCompletion = dayNumber(today) - lastCompletionDay;
    if (!resuming && daysSinceCompletion >= 60 && daysSinceCompletion <= ACTIVE_WINDOW_DAYS) {
      const daysLeft = ACTIVE_WINDOW_DAYS - daysSinceCompletion;
      summary.horizon.push(`${baseTitle} (${parentListName}) — last completed ${lastDate.toDateString()}, fades in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`);
    }

    if (!resuming && lastDate < activeThreshold) {
      summary.skipped.push(`${baseTitle} (${parentListName}): last completed ${lastDate.toDateString()}, outside the ${ACTIVE_WINDOW_DAYS}-day activity window`);
      continue;
    }

    // Current interval: from the most recently completed REAL reminder's
    // title (fall back to the latest copy overall if none is real)
    const latestReminder = realReminders.length > 0
      ? [...realReminders].sort((a, b) => a.completionDate - b.completionDate)[realReminders.length - 1]
      : latestOverall;
    const currentInterval = intervalOf(latestReminder.title);

    // Intervals between real completion days. An interval that spans a
    // status-marked completion (i.e. it crosses a pause) is dropped: the
    // pause length is not the item's rhythm.
    let intervals = [];
    for (let i = 1; i < days.length; i++) {
      let spansMark = false;
      for (const md of markedDays) {
        if (md > days[i - 1] && md < days[i]) { spansMark = true; break; }
      }
      if (!spansMark) intervals.push(days[i] - days[i - 1]);
    }

    // --- Regime-change agreement test (2026-10-27, header note 11) ---
    // Compare the recent gaps to EACH OTHER (the Analyzer's median + MAD
    // regularity test), not to the current interval. Agreement among
    // themselves + disagreement with the current interval = a genuine
    // change of rhythm. The window is the last 3 gaps; with a median-based
    // MAD, two new gaps plus the one transition gap still read as
    // agreement, so no separate short-window rule is needed.
    let regimeInterval = null;
    if (currentInterval && intervals.length >= 2) {
      const recent = intervals.slice(-3);
      const rMed = median(recent);
      const rMad = median(recent.map(d => Math.abs(d - rMed)));
      if (rMad <= Math.max(2, rMed * 0.5) && (rMed < currentInterval / 2 || rMed > currentInterval * 2)) {
        regimeInterval = Math.max(1, Math.round(rMed));
      }
    }

    let newInterval;
    if (regimeInterval !== null) {
      // Fast path: accept the agreeing recent median directly. The
      // outlier filter and the 1/2x–2x clamp are skipped for this relearn
      // only — they are exactly the mechanisms that trap a real change.
      newInterval = regimeInterval;
    } else {
      // Normal path, unchanged: drop outlier intervals (one very late or
      // batch completion shouldn't relearn the rhythm), if enough
      // intervals remain afterwards
      if (currentInterval && intervals.length > 1) {
        const sane = intervals.filter(d => d <= 2 * currentInterval && d >= Math.max(1, currentInterval / 3));
        if (sane.length > 0) intervals = sane;
      }

      // Relearn: median of the last 3 intervals, clamped to 1/2x–2x of current
      if (intervals.length > 0) {
        newInterval = Math.round(median(intervals.slice(-3)));
        if (currentInterval) {
          const lo = Math.max(1, Math.floor(currentInterval / 2));
          const hi = Math.max(lo, Math.ceil(currentInterval * 2));
          newInterval = Math.min(hi, Math.max(lo, newInterval));
        }
      } else {
        newInterval = currentInterval; // a single completion teaches nothing new
      }
    }
    newInterval = Math.max(1, newInterval);
    console.log(`'${baseTitle}' (${parentListName}): intervals [${intervals.join(", ")}], current ~${currentInterval}, new ~${newInterval}${regimeInterval !== null ? " (REGIME CHANGE — recent gaps agree with each other, not with the old interval)" : ""}`);

    // Duplicate check: To Do or the parent list, with or without a ~N suffix
    const base = normalizeTitle(baseTitle);
    if (toDoIncompleteBases.includes(base)) {
      summary.skipped.push(`${baseTitle} (${parentListName}): already open in To Do`);
      continue;
    }
    const parentIncompleteBases = await incompleteBasesIn(parentListName);
    if (parentIncompleteBases.includes(base)) {
      summary.skipped.push(`${baseTitle} (${parentListName}): already open in ${parentListName}`);
      continue;
    }

    // Due date: last completion + new interval (calendar days, DST-safe).
    // A resuming item is due TODAY (its resume date), not last+interval.
    let dueDate = resuming ? addDays(today, 0) : addDays(lastDate, newInterval);
    let resurrected = false;
    if (!resuming && dayNumber(dueDate) < dayNumber(today) - 7) {
      // Previously this item silently died here. Resurrect it due tomorrow
      // instead, and say so in the summary.
      dueDate = addDays(today, 1);
      resurrected = true;
    }

    // Create the next reminder in the parent list, preserving user notes
    let reminder = new Reminder();
    reminder.title = `${baseTitle}~${newInterval}`;
    // Flag BEFORE the date as well as after: the original script set
    // dueDateIncludesTime first and produced clean all-day entries; setting
    // it only after the date can leave a midnight date flagged as timed,
    // which Reminders renders as "due 12:00 AM" instead of all-day.
    reminder.dueDateIncludesTime = false;
    reminder.dueDate = dueDate;
    reminder.dueDateIncludesTime = false;
    reminder.isAllDay = true;
    reminder.calendar = parentList;
    const kept = preservedNotes(latestReminder.notes);
    reminder.notes = `Parent: ${parentListName}**#recurring` + (kept ? `\n${kept}` : "");
    await reminder.save();

    const entry = `${baseTitle}~${newInterval} in ${parentListName}, due ${dueDate.toDateString()}` + (regimeInterval !== null ? ` — regime change from ~${currentInterval}` : "");
    (resuming ? summary.resumed : resurrected ? summary.resurrected : summary.created).push(entry);
    console.log(`${resuming ? "Resumed" : resurrected ? "Resurrected" : "Created"} next reminder: ${entry}`);
  }

  return summary;
}

// ---------- Main ----------

function writeSummary(summary) {
  const lines = [];
  // Local date, not toISOString() (UTC) — an evening run would otherwise
  // stamp the log with tomorrow's date.
  const stamp = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  lines.push(`Adaptive Reminders maintenance — ${stamp}`);
  lines.push(`Created: ${summary.created.length}`);
  summary.created.forEach(e => lines.push(`  - ${e}`));
  lines.push(`Resurrected (would previously have been dropped): ${summary.resurrected.length}`);
  summary.resurrected.forEach(e => lines.push(`  - ${e}`));
  lines.push(`Resumed after a pause: ${summary.resumed.length}`);
  summary.resumed.forEach(e => lines.push(`  - ${e}`));
  lines.push(`Currently paused: ${summary.paused.length}`);
  summary.paused.forEach(e => lines.push(`  - ${e}`));
  lines.push(`On the horizon: ${summary.horizon.length}`);
  summary.horizon.forEach(e => lines.push(`  - ${e}`));
  lines.push(`Skipped: ${summary.skipped.length}`);
  summary.skipped.forEach(e => lines.push(`  - ${e}`));
  const text = lines.join("\n");
  console.log(text);
  try {
    const fm = FileManager.iCloud();
    const dir = fm.joinPath(fm.documentsDirectory(), "Downloads");
    if (!fm.fileExists(dir)) fm.createDirectory(dir, true);
    fm.writeString(fm.joinPath(dir, "MaintainLog.txt"), text);
  } catch (e) {
    console.log(`Could not write summary file: ${e}`);
  }
}

async function runMaintenance() {
  chainMark("Maintain", "START");
  try {
    console.log("Starting adaptive reminders maintenance script...");
    await initializeReminderLists();
    if (targetLists["To Do"]) {
      const summary = await maintainRecurringReminders();
      writeSummary(summary);
    } else {
      console.log("Cannot proceed: To Do list not found");
    }
    console.log("Maintenance complete.");
    chainMark("Maintain", "END");
  } catch (e) {
    chainMark("Maintain", "ERROR " + (e && e.message ? e.message : e));
    console.log(`Maintenance failed: ${e}`);
  }
  Script.complete();
}

runMaintenance();
