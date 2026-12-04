// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-blue; icon-glyph: magic;
// Recurrence Analyzer Script — REFINED (2026-10-20)
// (Filename kept exactly, including the "Anaylsis" spelling — your shortcuts
// call this script by name.)
//
// What this script does (unchanged in purpose):
// Scans completed reminders in To Do whose notes name a parent list, groups
// them by parent + title, and when a one-off has been completed 3+ times on a
// regular rhythm it promotes it: it creates a recurring "Title~N" reminder in
// the parent list, where N is the learned interval in days.
//
// Refinements vs. the previous version:
// 1. TITLE CASE PRESERVED. The previous version lowercased every title and
//    then Title-Cased it back, which is why your reminders say "Teacher’S"
//    (the \b in the old capitalizeWords matched after the apostrophe) and why
//    acronyms and names lost their real capitalization. The created title now
//    keeps the exact capitalization of your most recent completion; only the
//    grouping KEY is normalized.
// 2. NOTES IN THE SHARED FORMAT. Created reminders now get notes
//    "Parent: <List>**#recurring" — the exact format MaintainAdaptiveReminders
//    reads. Previously this script wrote only "#recurring", which the
//    maintenance script cannot parse for a parent, so promoted items could be
//    invisible to maintenance until another shortcut re-tagged them.
// 3. DUE DATE FROM LAST COMPLETION. The first due date is now
//    last completion + interval (consistent with the maintenance script),
//    not today + interval. All-day flags are set the same way as well.
// 4. DAILY HABITS CAN BE PROMOTED. Detection previously required an average
//    interval of at least 3 days, so genuinely daily items (your ~1 chores)
//    could never qualify. Minimum is now 1 day.
// 5. REGULARITY SCALES WITH THE INTERVAL. The old test used a fixed
//    mean-absolute-deviation cap of 14 days: far too loose for a weekly item
//    (a 7-day item could scatter by two weeks) and too tight, proportionally,
//    for a yearly one. Now regularity is the median absolute deviation from
//    the MEDIAN gap, capped at max(2, 50% of the median). (Re-review patch:
//    measuring deviation from the mean let one outlier gap poison the test
//    permanently; the median-based version is immune to a single bad gap.)
//    The interval itself is the MEDIAN gap, so one late completion doesn't
//    drag it.
// 6. TAGGING CAN'T KILL THE RUN. Marking source reminders "processed" is
//    wrapped per-reminder: if a save() fails on one (the history of this
//    script suggests .tags/.save() has been fragile), the failure is logged
//    and the run continues instead of dying after creating the reminder.
// 7. Calendar-day math throughout (see MaintainAdaptiveReminders header).
// 8. NEVER RE-PROMOTE A MAINTAINED ITEM (patch, 2026-10-27). Promotion now
//    skips any base title that already exists in ~N form, open or completed.
//    Why: on 2026-10-27 this script re-promoted four items (Peanut Butter,
//    Snacks, Plastic Spoons, Hot dogs) from their old pre-~N completion
//    history in the moment right after they were completed — at that instant
//    no open ~N copy existed, so the duplicate check passed — and the stale
//    history made the past-due clamp below set the new copies due tomorrow.
//    MaintainAdaptiveReminders then skipped its own (correct) creation
//    because a copy already existed. An already-recurring item is the
//    maintenance script's job, never a promotion candidate.
// 9. PAUSED / DONE (2026-10-27, matching MaintainAdaptiveReminders note 10).
//    A group whose MOST RECENT completed copy carries an "Adaptive: Done"
//    line, or an "Adaptive: Paused" line whose resume date has not yet
//    arrived (or which has no resume date), is never promoted — this is
//    also how a user retires a one-off BEFORE it ever becomes recurring.
//    Status-marked completions do not count toward the 3-completion
//    pattern, and an interval that spans one is dropped.
// 10. TRACK 2 — IRREGULAR PROMOTION (2026-10-27). The regularity test
//     answers "can I predict the gap?", but promotion should first
//     answer "does this keep happening?" A task completed 5+ times
//     whose gaps are too scattered for the regularity test is still
//     demonstrably recurring — it is just not tidy (usage-driven items
//     behave like this). Track 2: if the regularity test fails but the
//     group has IRREGULAR_MIN_COMPLETIONS+ real completion days and the
//     most recent is within IRREGULAR_ACTIVE_DAYS, promote anyway at
//     the same median interval, and label the creation "(irregular —
//     promoted on repetition)" in the log and in NewReminders.txt.
//     Repetition replaces regularity as the evidence, so the bar is
//     higher (5 completions, not 3) and the habit must be live.
// 11. CHAIN MARKERS (2026-10-29). Writes START / LOADED / END lines to
//     Downloads/ChainMarkers.txt via chainMark() below, so a Shortcuts
//     automation failure (which names no script) can be attributed to
//     the chain step that died. Pure instrumentation — no behavior
//     change; every marker write is wrapped so it cannot fail the run.
// 12. WINDOWED HISTORY SCAN (2026-10-30). The chain markers proved the
//     close-chain failures are this script dying AFTER LOADED, while
//     processing a To Do fetch that had grown to ~1,181 records — the
//     full completed history, re-scanned in full on every Reminders
//     close, inside Scriptable's small app-extension budget. The fetch
//     is unchanged (Scriptable has no date-bounded reminder fetch),
//     but immediately after LOADED the completed records are windowed
//     down to what the analysis can actually use, BEFORE the expensive
//     per-item work (tags access, grouping, per-group note scans):
//       Lane 1 — every completed copy from the last SCAN_DAYS days.
//       Lane 2 — the KEEP_PER_GROUP most recent completed copies of
//                each parent+title group, regardless of age, so slow
//                rhythms (monthly, quarterly, yearly) keep their full
//                recent gap math and the paused/done gate always sees
//                a group's true most recent copy.
//     Everything else still seeds the already-recurring guard (that
//     pass reads titles only, over the full fetch) and is then left
//     out of the scan. Honest scope change: gap statistics for a
//     group are computed from its windowed copies instead of every
//     copy inside RECENT_DAYS — medians/MAD over a rhythm are stable
//     under this (the recent copies ARE the rhythm's evidence), and
//     a group can only newly qualify on a close where a fresh copy
//     landed, which always brings its group into the window. A
//     WINDOW marker line logs kept/total so the reduction — and any
//     future death — is visible in ChainMarkers.txt.
// 13. OVERLAP GUARD (2026-11-03). The windowed build fixed the solo
//     close; what kept killing chain runs afterwards was other runs —
//     a second close landing on the first (the Analyzer's recorded
//     killer), a close landing while the open chain was still running,
//     and ClearMidnightTimes rebuilds racing the Counter. The Counter
//     side was serialized on 2026-11-03 (Update To Do List now runs
//     the Counter as its last step). This guard covers the close
//     side: before the heavy fetch, the script reads ChainMarkers.txt
//     back and, if any chain bracket is still open and fresh (a START
//     less than GUARD_STALE_S old with no END), waits — polling every
//     GUARD_POLL_MS — for the in-flight run to finish. Bounds: a
//     bracket older than GUARD_STALE_S is a corpse and never blocks;
//     the wait itself is capped at GUARD_MAX_WAIT_S and the run then
//     proceeds regardless; any guard error also proceeds (fail-open).
//     A wait that actually happened is logged as a WAITED marker so
//     the monitors can see how often the guard fires and whether the
//     cap is expiring still-blocked — the evidence for tuning the cap.
// 14. BOUNDED FETCH (2026-11-28). Note 12's premise — "Scriptable has
//     no date-bounded reminder fetch" — was wrong: Reminder
//     .completedBetween(start, end, calendars) fetches by COMPLETION
//     date (docs-verified; completedDueBetween is the DUE-date axis
//     and is not used). Step 1 now loads To Do's completed history
//     through that one native bounded call instead of Reminder.all,
//     so the store does the filtering and only in-horizon records are
//     ever bridged into the extension. The bound is the analysis
//     horizon itself: step 5 only ever counts completion days inside
//     RECENT_DAYS, so the fetch covers RECENT_DAYS plus slack
//     (FETCH_DAYS = RECENT_DAYS + 1, end bound tomorrow) and nothing
//     the analysis could use is left outside it. Run cost is thereby
//     decoupled from lifetime history — it tracks the last year of
//     completions, however large the all-time pool grows. Three
//     honest consequences, all verified inert against the code:
//       (a) The already-recurring guard (note 8) is re-based to the
//           same horizon: completed ~N copies older than the fetch
//           no longer seed it. Open ~N copies anywhere still seed it
//           (the allIncomplete pass is unchanged), and a base can
//           only be promoted on in-horizon completions, which every
//           close of the past year scanned with the old full fetch.
//       (b) Lane 2's reach (note 12) is now the horizon instead of
//           all history. A group's copies older than RECENT_DAYS
//           never fed any decision — step 5 filters pattern days to
//           the horizon, the paused/done gate reads the group's most
//           recent copy (in-horizon for any group that has one), and
//           a status-marked day can only span-drop an interval whose
//           endpoints surround it, hence in-horizon. Old copies of a
//           promoted group also stop receiving the "processed" tag;
//           they are never fetched again, so they can never re-enter
//           candidacy untagged.
//       (c) The WINDOW marker's denominator is now completions inside
//           the fetch horizon, not the lifetime total — the monitors
//           were flagged the day this installed, and the kept count
//           is unchanged. LOADED's todo= is likewise open items plus
//           in-horizon completions.
//     Watermark seam: the fetch is one call with explicit bounds, so
//     the ratified fold-in step (process only since the last
//     successful run) later narrows the start bound and reconciles
//     periodically through this same path — it extends this build
//     rather than replacing it. The overlap guard (note 13) is
//     untouched; stripping it remains its own later step.

// 15. OVERLAP GUARD STRIPPED (2026-11-28). The in-script wait-guard
//     of note 13 is removed — the constants, the bracket scan, the
//     polling wait, and the call at the head of analyzeRecurrence.
//     The run now goes from its START marker straight to the fetch,
//     as the windowed build did before the guard existed. Why it can
//     come out: the close-chain gate (2026-11-04) owns the stacking
//     decision before this script ever starts and has held since;
//     the guard only ever backstopped the gate's one blind race (a
//     run starting in the instant after the gate's read), and that
//     race has never decided a graded run. Around it, the mirror
//     gate serializes the Counter side, bounded fetch (note 14)
//     shrank the exposure the guard waited in front of, and the
//     open-side bailiff (2026-11-28) collects any pass a death
//     strands — so even a blind-race kill is now recovered at the
//     next open instead of lost. What the strip also closes: the
//     guard's known leak — it re-read and re-parsed the whole
//     marker file at every poll — and the wait posture itself,
//     which its own install drill (2026-11-03) showed being killed
//     while parked. Observable change: WAITED marker lines are no
//     longer written; a WAITED line appearing after this build
//     means an older build ran. Nothing else changes: the gate in
//     RecurranceUpdater is untouched, and the analysis is byte-for-
//     byte what bounded fetch shipped.

const today = new Date();
today.setHours(0, 0, 0, 0);

const RECENT_DAYS = 365;
const FETCH_DAYS = RECENT_DAYS + 1; // Bounded fetch (note 14): horizon + 1 day of slack
const SCAN_DAYS = 120;      // Window lane 1 (note 12): full scan of this many days of completions
const KEEP_PER_GROUP = 8;   // Window lane 2 (note 12): most recent copies kept per group, any age
const IRREGULAR_MIN_COMPLETIONS = 5; // Track 2 (note 10): real completion days required
const IRREGULAR_ACTIVE_DAYS = 90;    // Track 2: most recent completion must be this fresh
const DAY_MS = 24 * 60 * 60 * 1000;
const recentThreshold = new Date(today.getTime() - RECENT_DAYS * DAY_MS);

// NOTE: keep this list identical in all three scripts.
const parentLists = ["Shopping", "Chores", "Family", "Personal", "Work", "Events", "Bills"];

// ---------- Shared helpers (identical logic in all three scripts) ----------

function normalizeTitle(title) {
  return title.trim().toLowerCase().replace(/\s+/g, " ").replace(/~(\d+)$/, "").trim();
}

function baseTitleOf(title) {
  return title.replace(/~(\d+)$/, "").trim();
}

function intervalOf(title) {
  const m = title.match(/~(\d+)$/);
  return m ? parseInt(m[1]) : null;
}

function getParentListFromNotes(notes) {
  if (!notes) return null;
  const match = notes.match(/parent:\s*([a-z]+)/i);
  if (!match) return null;
  return parentLists.find(list => list.toLowerCase() === match[1].toLowerCase()) || null;
}

// Pause / done status from a reminder's notes — identical logic to
// MaintainAdaptiveReminders. Last status line in the notes wins.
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

function getFormattedDate() {
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// ---------- Chain markers (2026-10-29) ----------
// Appends one timestamped line per stage to Downloads/ChainMarkers.txt,
// alongside the other chain logs. Purpose: the Shortcuts "automation
// failed" notification names no script, so after a failure the last
// marker in the file is where the RecurranceUpdater chain died.
// Writes are read-modify-write (FileManager has no append) and every
// call is wrapped: a marker failure must never break the run it is
// only observing. The file grows a few lines per Reminders close;
// delete or rotate it whenever. chainMark returns its timestamp
// string (or undefined on failure); the overlap guard that consumed
// the return was stripped on 2026-11-28 (note 15), so nothing reads
// it now — the return is kept so the function is unchanged for its
// other callers' sake and in case a future step needs the stamp.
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
    return stamp;
  } catch (e) {
    console.log(`Chain marker failed (${script} ${stage}): ${e}`);
  }
}

// ---------- Analysis ----------

async function analyzeRecurrence() {
  chainMark("Analyzer", "START");
  const calendars = await Calendar.forReminders();
  // Case-insensitive matching, same as MaintainAdaptiveReminders — a list
  // renamed "To do" or "shopping" should not silently disable one script
  // while the other keeps working.
  const toDoList = calendars.find(c => c.title.toLowerCase() === "to do");

  const targetCalendars = {};
  parentLists.forEach(list => {
    const cal = calendars.find(c => c.title.toLowerCase() === list.toLowerCase());
    if (cal) targetCalendars[list] = cal;
    else console.log(`Warning: Calendar '${list}' not found`);
  });

  if (!toDoList) {
    console.log("Error: 'To Do' list not found");
    chainMark("Analyzer", "END (no To Do list)");
    Script.complete();
    return;
  }

  // 1. Load To Do's completed history through the bounded fetch
  //    (note 14): completions inside the analysis horizon, filtered
  //    natively by the store. Open To Do items are not loaded here —
  //    no consumer needs their objects (step 3 is completed-only);
  //    their titles reach the duplicate check and the guard seed via
  //    the allIncomplete pass in step 2, exactly as before.
  const fetchStart = addDays(today, -FETCH_DAYS);
  const fetchEnd = addDays(today, 1);
  console.log(`Loading completed reminders from 'To Do' (bounded fetch, ${FETCH_DAYS} days)...`);
  const allToDoReminders = await Reminder.completedBetween(fetchStart, fetchEnd, [toDoList]);

  // 2. Load incomplete reminders from everywhere (for duplicate check)
  console.log("Loading incomplete reminders from all calendars...");
  let allIncompleteTitles = [];
  let toDoIncompleteCount = 0; // To Do's share of the loop below, for the LOADED marker
  // Base titles that already exist in ~N (recurring) form, open or completed.
  // Promotion must never touch these — they belong to the maintenance script
  // (2026-10-27 guard, header note 8). Seeded from step 1's bounded fetch
  // (completed ~N copies inside the horizon — the guard's re-based reach,
  // note 14a) and extended below with every open ~N reminder in any list.
  const recurringBases = new Set();
  for (const r of allToDoReminders) {
    if (intervalOf(r.title) !== null) recurringBases.add(normalizeTitle(r.title));
  }
  for (const cal of calendars) {
    try {
      const inc = await Reminder.allIncomplete([cal]);
      if (cal === toDoList) toDoIncompleteCount = inc.length;
      allIncompleteTitles.push(...inc.map(r => normalizeTitle(r.title)));
      for (const r of inc) {
        if (intervalOf(r.title) !== null) recurringBases.add(normalizeTitle(r.title));
      }
    } catch (e) {
      console.log(`Error loading incomplete from ${cal.title}: ${e}`);
    }
  }

  chainMark("Analyzer", `LOADED todo=${allToDoReminders.length + toDoIncompleteCount} incomplete=${allIncompleteTitles.length}`);

  // 2b. Window the completed history down to the scan pool (header
  //     note 12). Incomplete reminders always stay in the pool. A
  //     completed reminder stays if it was completed within SCAN_DAYS
  //     (lane 1) or is among the KEEP_PER_GROUP most recent completed
  //     copies of its parent+title group (lane 2). Grouping here uses
  //     the parent from the notes; a completed reminder whose notes
  //     name no parent can never be a candidate, so it needs no lane-2
  //     slot and is kept only by lane 1, exactly as the step-3 filter
  //     would treat it.
  const scanThreshold = new Date(today.getTime() - SCAN_DAYS * DAY_MS);
  const latestByGroup = {};
  for (const r of allToDoReminders) {
    if (!r.isCompleted || !r.completionDate) continue;
    if (intervalOf(r.title) !== null) continue; // ~N copies are never candidates (step 3 drops them too)
    const parentList = getParentListFromNotes(r.notes);
    if (!parentList) continue;
    const key = `${parentList}:${normalizeTitle(r.title)}`;
    if (!latestByGroup[key]) latestByGroup[key] = [];
    latestByGroup[key].push(r);
  }
  const lane2Keepers = new Set();
  for (const copies of Object.values(latestByGroup)) {
    copies.sort((a, b) => b.completionDate - a.completionDate);
    for (const r of copies.slice(0, KEEP_PER_GROUP)) lane2Keepers.add(r);
  }
  const scanPool = allToDoReminders.filter(r =>
    !r.isCompleted || !r.completionDate || r.completionDate >= scanThreshold || lane2Keepers.has(r)
  );
  const completedTotal = allToDoReminders.filter(r => r.isCompleted).length;
  const completedKept = scanPool.filter(r => r.isCompleted).length;
  chainMark("Analyzer", `WINDOW kept=${completedKept} of ${completedTotal} completed`);
  console.log(`Window: scanning ${completedKept} of ${completedTotal} completed reminders (last ${SCAN_DAYS} days + ${KEEP_PER_GROUP} most recent per group).`);

  // 3. Find completed subtasks that look like one-offs but repeat.
  //    Candidates: completed, no native recurrence rule, not already tagged
  //    recurring/processed, notes name a valid parent list.
  const potentialSubtasks = scanPool.filter(r => {
    if (!r.isCompleted || !r.completionDate) return false;
    // RE-REVIEW PATCH: a title that already carries ~N is already recurring —
    // it is MaintainAdaptiveReminders' job, not a promotion candidate. (The
    // original had no such guard; because this script runs BEFORE Maintain in
    // the close chain, it could create the next iteration itself, with an
    // unclamped interval, and tag the sources "processed". The duplicate
    // check below masked this whenever an open copy already existed.)
    if (intervalOf(r.title) !== null) return false;
    if (r.recurrenceRules?.length) return false;
    let tags = [];
    try { tags = Array.isArray(r.tags) ? r.tags : []; } catch (e) { tags = []; }
    if (tags.includes("recurring") || tags.includes("#recurring") || tags.includes("processed")) return false;
    return getParentListFromNotes(r.notes) !== null;
  });

  // 4. Group by parent list + normalized title.
  //    The DISPLAY title keeps the capitalization of the most recent copy.
  const groups = {};
  potentialSubtasks.forEach(r => {
    const parentList = getParentListFromNotes(r.notes);
    const key = `${parentList}:${normalizeTitle(r.title)}`;
    if (!groups[key]) {
      groups[key] = { parentList, title: baseTitleOf(r.title), latestCompletion: r.completionDate, dates: [], reminders: [] };
    }
    if (r.completionDate >= groups[key].latestCompletion) {
      groups[key].latestCompletion = r.completionDate;
      groups[key].title = baseTitleOf(r.title);
    }
    groups[key].dates.push(r.completionDate);
    groups[key].reminders.push(r); // keep live objects for "processed" tagging
  });

  // 5. Detect recurring patterns: 3+ completions in the last year, on a
  //    rhythm that is regular RELATIVE to its own interval.
  const candidates = [];
  for (const g of Object.values(groups)) {
    // Paused / Done gate: status of the most recent completed copy rules.
    const latestInGroup = [...g.reminders].sort((a, b) => a.completionDate - b.completionDate)[g.reminders.length - 1];
    const gStatus = getStatusFromNotes(latestInGroup.notes);
    if (gStatus && gStatus.type === "done") {
      console.log(`Marked Done → ${g.parentList}: ${g.title} (promotion skipped)`);
      continue;
    }
    if (gStatus && gStatus.type === "paused" && (!gStatus.until || dayNumber(today) < dayNumber(gStatus.until))) {
      console.log(`Paused → ${g.parentList}: ${g.title} (promotion skipped)`);
      continue;
    }
    // Pattern days come from REAL completions only (status-marked copies
    // excluded); intervals spanning a marked day are dropped below.
    const markedDays = new Set(
      g.reminders.filter(r => getStatusFromNotes(r.notes)).map(r => dayNumber(r.completionDate))
    );
    const realDates = g.reminders.filter(r => !getStatusFromNotes(r.notes)).map(r => r.completionDate);
    const days = [...new Set(realDates.filter(d => d >= recentThreshold).map(dayNumber))].sort((a, b) => a - b);
    if (days.length < 3) continue;

    const intervals = [];
    for (let i = 1; i < days.length; i++) {
      let spansMark = false;
      for (const md of markedDays) {
        if (md > days[i - 1] && md < days[i]) { spansMark = true; break; }
      }
      if (!spansMark) intervals.push(days[i] - days[i - 1]);
    }
    if (intervals.length < 2) continue;

    const avg = intervals.reduce((a, b) => a + b, 0) / intervals.length;
    const med = median(intervals);
    // RE-REVIEW PATCH #2 (found by executing this script against synthetic
    // data): regularity is the median absolute deviation FROM THE MEDIAN.
    // The previous version measured mean deviation from the mean, which a
    // single outlier gap poisons: a weekly rhythm with intervals [7, 7, 26]
    // scored MAD 8.4 against a cap of 6.7 and could NEVER be promoted, no
    // matter how many clean weeks followed. With median-based MAD the same
    // pattern scores 0 (two of three gaps sit exactly on the median) and
    // promotes at ~7, while genuinely scattered gaps (e.g. [9, 1, 27],
    // median deviation 8 vs cap 4.5) are still rejected.
    const mad = median(intervals.map(d => Math.abs(d - med)));
    const interval = Math.max(1, Math.round(med));

    if (mad <= Math.max(2, med * 0.5)) {
      candidates.push({ parentList: g.parentList, title: g.title, interval, lastDay: days[days.length - 1], group: g, irregular: false });
      console.log(`Pattern → ${g.parentList}: ${g.title} (~${interval} days, avg ${avg.toFixed(1)}, median ${med}, MAD ${mad})`);
    } else if (days.length >= IRREGULAR_MIN_COMPLETIONS && (dayNumber(today) - days[days.length - 1]) <= IRREGULAR_ACTIVE_DAYS) {
      // Track 2 (note 10): too scattered to be regular, but completed
      // often enough, and recently enough, that it is plainly recurring.
      // Same median interval — the interval estimate does not get a
      // lower standard, only the admission test changes.
      candidates.push({ parentList: g.parentList, title: g.title, interval, lastDay: days[days.length - 1], group: g, irregular: true });
      console.log(`Irregular pattern → ${g.parentList}: ${g.title} (~${interval} days, median ${med}, MAD ${mad}, ${days.length} completions — promoted on repetition, not regularity)`);
    }
  }

  // 6. Create the recurring reminder in the parent list, then tag the
  //    source reminders as "processed".
  const created = [];
  for (const cand of candidates) {
    const { parentList, title, interval } = cand;
    const newTitle = `${title}~${interval}`;
    const normNewTitle = normalizeTitle(newTitle);

    // 2026-10-27 guard: never promote an item that already exists in ~N
    // form (open or completed). It is already recurring and belongs to
    // MaintainAdaptiveReminders — see header note 8.
    if (recurringBases.has(normalizeTitle(title))) {
      console.log(`Already recurring → ${parentList}: ${newTitle} (promotion skipped; maintenance owns this item)`);
      continue;
    }

    if (allIncompleteTitles.includes(normNewTitle)) {
      console.log(`Already exists → ${parentList}: ${newTitle}`);
      continue;
    }
    if (!targetCalendars[parentList]) continue;

    const r = new Reminder();
    r.dueDateIncludesTime = false; // before any dueDate assignment (see Maintain)
    r.title = newTitle;
    r.calendar = targetCalendars[parentList];
    r.notes = `Parent: ${parentList}**#recurring`;
    const lastDate = new Date(today);
    lastDate.setDate(lastDate.getDate() - (dayNumber(today) - cand.lastDay));
    r.dueDate = addDays(lastDate, interval);
    // RE-REVIEW PATCH: a regular-but-stale pattern (3 completions long ago)
    // would otherwise be born weeks or months overdue and get swept straight
    // into To Do by Update To Do List. Clamp the first due date to tomorrow,
    // mirroring Maintain's resurrection rule.
    if (dayNumber(r.dueDate) < dayNumber(today)) {
      r.dueDate = addDays(today, 1);
      console.log(`Note: first due date for '${newTitle}' would have been in the past; set to tomorrow.`);
    }
    r.dueDateIncludesTime = false;
    r.isAllDay = true;
    await r.save();
    allIncompleteTitles.push(normNewTitle); // guard duplicates within this run

    // Tag ALL original completed subtasks as processed (live objects).
    // A tagging failure must not fail the run — log it and move on.
    let tagFailures = 0;
    for (const old of cand.group.reminders) {
      try {
        if (!Array.isArray(old.tags)) old.tags = [];
        if (!old.tags.includes("processed")) {
          old.tags.push("processed");
          await old.save();
        }
      } catch (e) {
        tagFailures++;
        console.log(`Could not tag '${old.title}' as processed: ${e}`);
      }
    }
    if (tagFailures > 0) console.log(`Note: ${tagFailures} source reminder(s) for '${title}' could not be tagged and may be re-examined next run.`);

    created.push(`${parentList}: ${newTitle}` + (cand.irregular ? " (irregular — promoted on repetition)" : ""));
    console.log(`Created → ${parentList}: ${newTitle}` + (cand.irregular ? " (irregular — promoted on repetition)" : ""));
  }

  // 7. Write results. Wrapped: by this point the reminders are already
  // created — a file error must not kill the run before Script.complete().
  try {
    const fm = FileManager.iCloud();
    const dir = fm.joinPath(fm.documentsDirectory(), "Downloads");
    if (!fm.fileExists(dir)) fm.createDirectory(dir, true);
    const path = fm.joinPath(dir, "NewReminders.txt");

    if (created.length > 0) {
      const text = `${getFormattedDate()}\n${created.join("\n")}`;
      fm.writeString(path, text);
      console.log("Success! New recurring reminders:\n" + text);
    } else {
      fm.writeString(path, `${getFormattedDate()}\nNo new recurring tasks detected.`);
      console.log("No new recurring tasks created today.");
    }
  } catch (e) {
    console.log(`Could not write NewReminders.txt: ${e}`);
  }

  // Give iCloud time to sync
  await new Promise(r => Timer.schedule(4000, false, r));
  chainMark("Analyzer", "END");
}

await analyzeRecurrence();
Script.complete();
