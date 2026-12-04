// OwedRecurCheck.js v1.0 — the owed-recur getter, Seat 2 (2026-12-02)
// =================================================
// This code does NOT live in Scriptable's script list. It is pasted
// into a "Run Inline Script" action (Scriptable) seated in Update
// To Do List BETWEEN the threshold math (action 35, Set Variable
// CheckDate) and the filing fetch (action 36 in the 97-action
// bailiff build). It answers the shortcut one bare text code —
// "MAINTAIN" when a completed recurring group in To Do owes a
// successor Maintain would pay, "CLEAR" otherwise. One If behind
// it ("output contains MAINTAIN") wraps one Run Script step for
// MaintainAdaptiveReminders, so the filing fetch later in the SAME
// open can file a newborn successor into To Do when its due date
// is inside the filing window. Detection only — Maintain stays
// the single creator of successors.
// The owed test is the same OWED-RECUR PURE LOGIC block as
// Bailiff-1.1 (Seat 1), mirroring Maintain's own criteria from
// source. BARE TOKEN (the owner's decision, 2026-12-02): no base titles
// in the output and none in the marker line — the marker stage is
// the bare word MAINTAIN or CLEAR, under the chain name OwedRecur.
// REFUSAL, mirroring the Bailiff: a fresh (under 90 seconds) open
// bracket for the Analyzer or the Counter in ChainMarkers.txt
// answers CLEAR — this getter never launches Maintain into a
// running heavy process. Any error anywhere also answers CLEAR
// (fail-closed): a missed fire waits for the tail Bailiff if Seat
// 1 is also present, or for the next close's Maintain, exactly as
// before this getter existed.
// Seat 2 is an ALTERNATIVE to Seat 1, not an addition to it: install
// one seat only (the install sheet carries the cost-benefit).

const OWED_STALE_S = 90; // a fresher heavy bracket is a live run, never a launch window
const OWED_TAIL_LINES = 300; // marker lines read from the tail — the gates' window

// Writes one marker line to Downloads/ChainMarkers.txt, same format
// as every other chain script. Fully wrapped.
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

function owedParseStampToMs(stamp) {
  const m = stamp.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
}

// True when an Analyzer or Counter bracket is open and fresh in
// the marker tail (stack matching, as the Bailiff scans it).
function owedFreshHeavy(text, nowMs) {
  const lines = String(text).split(/\r?\n/).slice(-OWED_TAIL_LINES);
  const open = {};
  for (const line of lines) {
    const m = line.match(/^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) \| ([^|]+?) \| ([A-Z]+)/);
    if (!m) continue;
    const chain = m[2].trim(), stage = m[3];
    if (stage === "START") (open[chain] = open[chain] || []).push(m[1]);
    else if (stage === "END" && open[chain] && open[chain].length) open[chain].pop();
  }
  for (const chain of ["Analyzer", "Counter"]) {
    for (const stamp of (open[chain] || [])) {
      const t = owedParseStampToMs(stamp);
      if (t !== null && (nowMs - t) / 1000 < OWED_STALE_S) return true;
    }
  }
  return false;
}

async function owedReadMarkersFresh() {
  const fm = FileManager.iCloud();
  const dir = fm.joinPath(fm.documentsDirectory(), "Downloads");
  const path = fm.joinPath(dir, "ChainMarkers.txt");
  try { await fm.downloadFileFromiCloud(path); } catch (e) { /* local copy will do */ }
  if (!fm.fileExists(path)) return "";
  return fm.readString(path);
}

function owedFinish(decision) {
  try { Script.setShortcutOutput(decision); } catch (e) { /* nothing further possible */ }
  Script.complete();
}


// === OWED-RECUR PURE LOGIC BEGIN ===
// Text/data in, data out — no Scriptable APIs — harness-testable.
// This block is identical in Bailiff-1.1.js (Seat 1) and
// OwedRecurCheck-1.0.js (Seat 2). It mirrors Maintain's own criteria
// from the LIVE MaintainAdaptiveReminders.js (chain-markers
// generation, header notes 4 and 10), read from source on
// 2026-12-02. The completion-date-stamp build was scratched by
// The owner on 2026-11-19 and is not live; the getter reads the real
// completion day, exactly as live Maintain does:
//   - a group is parent tag + normalized base title
//   - status is read from the MOST RECENT completed copy only, by
//     real completion day
//   - Done = never owed; Paused with no date = never owed; Paused
//     until a future date = not owed yet; Paused until today or
//     earlier = OWED (the resume case — Maintain pays it due that
//     day at the pre-pause interval, and its 90-day activity window
//     does not apply to a resume)
//   - otherwise a group is owed only when its last REAL (unmarked)
//     completion is inside the 90-day activity window
//   - a group with an open copy of the same base title in To Do or
//     in its parent list is not owed (Maintain's duplicate check)
//   - a group with no readable parent tag is never owed and never
//     named (bare-token decision, the owner 2026-12-02)
// A copy is a plain object:
//   { title, parent (canonical list name or null), status
//     ({type:"done"|"paused", untilDay|null} or null), effDay
//     (whole-day number of the real completion day) }
// An open entry is a plain object:
//   { base (normalized base title), list (list name) }

const OWED_PARENT_LISTS = ["Shopping", "Chores", "Family", "Personal", "Work", "Events", "Bills"];
const OWED_ACTIVE_WINDOW_DAYS = 90;

function owedNormalizeTitle(title) {
  return String(title).trim().toLowerCase().replace(/\s+/g, " ").replace(/~(\d+)$/, "").trim();
}

function owedIntervalOf(title) {
  const m = String(title).match(/~(\d+)$/);
  return m ? parseInt(m[1]) : null;
}

// Parent list named in a reminder's notes — the same forgiving parse
// Maintain uses ("Parent: X" anywhere in the notes, canonical name
// or null).
function owedParentFromNotes(notes) {
  if (!notes) return null;
  const match = String(notes).match(/parent:\s*([a-z]+)/i);
  if (!match) return null;
  return OWED_PARENT_LISTS.find(list => list.toLowerCase() === match[1].toLowerCase()) || null;
}

// Pause / done status from a reminder's notes — identical logic to
// Maintain's getStatusFromNotes. Last status line wins. Returns
// {type, until} with until a Date at local midnight, or null.
function owedStatusFromNotes(notes) {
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

// The decision. copies = completed copies (plain objects above),
// openEntries = open copies in To Do and in the candidate parent
// lists, todayDay = whole-day number for today. Returns true when
// at least one group is owed a successor Maintain would create.
function decideOwed(copies, openEntries, todayDay) {
  const groups = {};
  for (const c of copies) {
    if (owedIntervalOf(c.title) === null) continue;
    if (!c.parent) continue;
    const base = owedNormalizeTitle(c.title);
    if (!base) continue;
    const key = `${c.parent}:${base}`;
    groups[key] = groups[key] || { parent: c.parent, base, copies: [] };
    groups[key].copies.push(c);
  }
  const openBases = new Set(openEntries.map(e => e.base));
  for (const g of Object.values(groups)) {
    const sorted = [...g.copies].sort((a, b) => a.effDay - b.effDay);
    const latest = sorted[sorted.length - 1];
    const st = latest.status;
    let owed = false;
    if (st && st.type === "done") {
      owed = false;
    } else if (st && st.type === "paused" && !st.untilDay && st.untilDay !== 0) {
      owed = false;
    } else if (st && st.type === "paused") {
      owed = todayDay >= st.untilDay;
    } else {
      const realDays = sorted.filter(c => !c.status).map(c => c.effDay);
      if (!realDays.length) continue;
      const lastReal = realDays[realDays.length - 1];
      owed = todayDay - lastReal >= 0 && todayDay - lastReal <= OWED_ACTIVE_WINDOW_DAYS;
    }
    if (!owed) continue;
    if (openBases.has(g.base)) continue;
    return true;
  }
  return false;
}
// === OWED-RECUR PURE LOGIC END ===


// ---------- Owed-recur fetch (Scriptable side) ----------
// Bounded fetch, following the Analyzer's bounded-fetch precedent
// (its note 14): Reminder.completedBetween over the activity
// horizon plus slack, so only in-horizon records are ever bridged
// into the extension. FETCH_DAYS = 90-day activity window + 7 days
// of slack margin behind the window. A dated pause whose copy completed longer ago
// than this is outside the getter's reach by design: the ordinary
// close-chain Maintain, which loads all of To Do, still pays that
// resume on the close — the getter is an opener, not the only road.
const OWED_FETCH_DAYS = 97;
const OWED_DAY_MS = 24 * 60 * 60 * 1000;

function owedDayNumber(date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / OWED_DAY_MS;
}

// The completion day is the reminder's real completionDate, read
// directly. Live Maintain reads no completion-date stamp (the
// stamp build was scratched 2026-11-19), so the getter reads
// the same day Maintain reads.

// Fetches the getter's evidence and answers true/false. Any error
// answers false — fail-closed, the Bailiff's direction: a confused
// getter adds no work, and the debt waits for the next open or the
// next close, exactly as before the getter existed.
async function findOwedRecur() {
  try {
    const calendars = await Calendar.forReminders();
    const toDoList = calendars.find(c => c.title.toLowerCase() === "to do");
    if (!toDoList) return false;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const fetchStart = new Date(today.getTime() - OWED_FETCH_DAYS * OWED_DAY_MS);
    const fetchEnd = new Date(today.getTime() + OWED_DAY_MS);
    const completed = await Reminder.completedBetween(fetchStart, fetchEnd, [toDoList]);
    const copies = [];
    const candidateParents = new Set();
    for (const r of completed) {
      if (!r.completionDate) continue;
      const st = owedStatusFromNotes(r.notes);
      const parent = owedParentFromNotes(r.notes);
      if (parent) candidateParents.add(parent);
      copies.push({
        title: r.title,
        parent,
        status: st ? { type: st.type, untilDay: st.until ? owedDayNumber(st.until) : null } : null,
        effDay: owedDayNumber(r.completionDate)
      });
    }
    if (!copies.length) return false;
    const openEntries = [];
    const toDoOpen = await Reminder.allIncomplete([toDoList]);
    for (const r of toDoOpen) openEntries.push({ base: owedNormalizeTitle(r.title), list: "To Do" });
    for (const name of candidateParents) {
      const cal = calendars.find(c => c.title.toLowerCase() === name.toLowerCase());
      if (!cal) continue;
      const inc = await Reminder.allIncomplete([cal]);
      for (const r of inc) openEntries.push({ base: owedNormalizeTitle(r.title), list: name });
    }
    return decideOwed(copies, openEntries, owedDayNumber(today));
  } catch (e) {
    console.log(`Owed-recur check failed: ${e}`);
    return false;
  }
}

async function main() {
  let output = "CLEAR";
  try {
    const text = await owedReadMarkersFresh();
    if (!owedFreshHeavy(text, Date.now())) {
      if (await findOwedRecur()) output = "MAINTAIN";
    }
  } catch (e) {
    output = "CLEAR";
  }
  chainMark("OwedRecur", output);
  owedFinish(output);
}

main();
