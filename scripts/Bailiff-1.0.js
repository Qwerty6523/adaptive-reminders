// Bailiff.js v1.0 — the open-side bailiff (2026-11-28)
// =================================================
// This code does NOT live in Scriptable's script list. It is pasted
// into a "Run Inline Script" action (Scriptable) placed at the very
// tail of Update To Do List, directly below the Run Shortcut action
// that runs Date-Only Sweep — the shortcut's last step today. It
// answers the shortcut one text code — "CLEAR", "ANALYZER",
// "MAINTAIN", or "ANALYZER MAINTAIN". Two Ifs behind it read the
// code: an If whose condition is "output contains ANALYZER" wraps
// the Run Script step that runs RecurrenceAnaylsis, and an If whose
// condition is "output contains MAINTAIN" wraps the Run Script step
// that runs MaintainAdaptiveReminders. Each owed pass runs once, in
// the close chain's own order (Analyzer before Maintain).
//
// WHY (the owner's framing, Nov 4, 2026 — "seat and bailiff"): the
// Analyzer's seat is the close chain, where it works by default —
// close-time processing is what keeps the system current between
// sessions. But a close can die owing a pass: the Analyzer killed
// mid-processing, the chain aborted before Maintain, a gate
// instance lost at launch. Until now that debt waited for the next
// close to pay it. The bailiff gives the Analyzer no second home —
// it collects, on the open, exactly the passes a close left unpaid,
// so the owner sees the most up-to-date system status when he opens
// Reminders, and the next calm open resolves everything. Movement
// is one-directional and exception-only: the bailiff runs a pass
// only when the marker file proves one is owed.
//
// THE TWO DEBT TESTS (over the tail of ChainMarkers.txt, read in
// file order; a test can only fire on STALE evidence — anything
// fresh means a live chain is still working on it):
//   ANALYZER owed — an Analyzer bracket stands open and stale
//     (a processing death: START with no END, older than
//     BAILIFF_STALE_S), OR the most recent close-gate RUN line is
//     stale and no Analyzer START follows it in the tail (the
//     close died between the gate's decision and the Analyzer's
//     launch — the launch-death shape).
//   MAINTAIN owed — the Analyzer is owed (a close that died owing
//     the Analyzer aborted at that step and never reached
//     Maintain, so the pair is owed together — and a collected
//     Analyzer pass can create promotions only Maintain processes,
//     which is why the close chain always runs them in this
//     order), OR a Maintain bracket stands open and stale (a
//     Maintain death), OR the most recent Analyzer END is stale
//     and no Maintain END follows it in the tail (the close died
//     in its tail — Update Completed Parent, Adopt Orphans, or
//     the Maintain launch — after a good Analyzer pass; a
//     Maintain START after that END means the tail is still
//     running, not owed). A bracket counts toward a debt only
//     when it started after its chain's most recent END — stack
//     matching leaves a death's START in the open list even after
//     a later pass completes, and that corpse was superseded by
//     the pass that followed it, not left owed.
//   A Gate SKIP or STOP close owes nothing by itself: a pass was
//   just paid or is being paid by the instance the gate protected,
//   and that close's own Maintain still runs on the SKIP path.
//
// REFUSAL (checked before the debt tests): a fresh open bracket
// for the Analyzer or the Counter — a heavy process is running
// right now, on either chain — and the bailiff collects nothing.
// It never launches a heavy process into a running heavy process;
// that is the gates' symmetric rule, and the bailiff design of
// Nov 19 carries the same refusal. The debt, if any, stays
// collectable at the next open. This open's own Counter bracket
// is never a blocker: at the shortcut's tail it has already
// ENDed, and a closed bracket is not an open one.
//
// FAIL-CLOSED, the opposite of the gates: the gates fail open
// (RUN) because they guard steps that must run — a confused gate
// must not take the chain down. The bailiff guards nothing; it
// only ADDS work. Its dangerous direction is a spurious launch,
// its benign direction a missed collection (the debt simply
// waits for the next open or the next close). So any error
// anywhere in the checker answers CLEAR, and the marker line
// says so.
//
// SCOPE, stated plainly: the bailiff collects debts the marker
// file records. A close that died before writing anything at all
// — before even its gate line — leaves no record and no
// collection; its pass is deferred to the next close, exactly as
// before the bailiff existed. That shape has been seen once
// (Nov 4, the twin gate instance lost at launch) and its sibling
// instance paid the pass in the same second.
//
// Every decision is written to ChainMarkers.txt as a "Bailiff"
// line — COLLECT with what was collected, CLEAR, REFUSED with
// its reason, or CLEAR with the checker error — a point event,
// not a bracket, like the gates' lines. The passes the bailiff
// launches write their own ordinary Analyzer / Maintain
// brackets, indistinguishable in the file from a close's.
//
// An open bracket older than BAILIFF_STALE_S is a corpse — the
// run that wrote it is dead (iOS kills extension runs in
// seconds-to-minutes). The checker reads only the tail of the
// marker file (BAILIFF_TAIL_LINES, the gates' value) after
// force-downloading the current iCloud copy: a death stays
// within the tail until an open or close writes past it, and
// any intervening close either pays the debt or writes its own
// fresher death lines, so a recorded debt cannot age out of the
// window uncollected.
//
// Constants are the gates' values under this script's names:
// BAILIFF_STALE_S 90, BAILIFF_TAIL_LINES 300.

const BAILIFF_STALE_S = 90; // evidence younger than this is a live chain at work, never a debt
const BAILIFF_TAIL_LINES = 300; // marker lines read from the tail — the gates' window

// Writes one marker line to Downloads/ChainMarkers.txt, same format
// as every other chain script. Fully wrapped: a marker failure must
// never break the checker. Returns the timestamp string, or undefined.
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

// === PURE LOGIC BEGIN ===
// Everything between the PURE LOGIC markers is text-in, data-out —
// no Scriptable APIs — so it can be harness-tested off device,
// exactly like the gates' decision logic was.

function parseStampToMs(stamp) {
  const m = stamp.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
}

// Keep only the last BAILIFF_TAIL_LINES lines of the marker text.
function tailText(text) {
  const lines = String(text).split(/\r?\n/);
  return lines.slice(-BAILIFF_TAIL_LINES).join("\n");
}

// One pass over marker text, in file order: a START opens a bracket
// for its chain, an END closes that chain's most recent open bracket
// (same matching as the gates' scanMarkers). Line indices are
// positions within the text given (the tail), counted over marker
// lines only. Returns everything the debt tests read:
//   open — still-open brackets as [{chain, stamp, idx}] (stack
//   matching: a later run's END pops its own START, so a death's
//   START can sit in this list forever — the debt tests therefore
//   only count a bracket whose START follows its chain's most
//   recent END; an earlier START is a corpse already superseded
//   by the completed pass that followed it)
//   lastAnalyzerStartIdx / lastAnalyzerEndIdx / lastAnalyzerEndStamp
//   lastMaintainStartIdx / lastMaintainEndIdx
//   lastGateRunIdx / lastGateRunStamp (close-gate RUN decisions only;
//   the chain name "Gate" is the close gate's alone — MirrorGate and
//   Bailiff lines carry their own chain names and never match it)
function scanMarkers(text) {
  const open = {}; // chain -> array of stamps, oldest first
  let idx = -1;
  let lastAnalyzerStartIdx = -1;
  let lastAnalyzerEndIdx = -1, lastAnalyzerEndStamp = null;
  let lastMaintainStartIdx = -1;
  let lastMaintainEndIdx = -1;
  let lastGateRunIdx = -1, lastGateRunStamp = null;
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) \| ([^|]+?) \| ([A-Z]+)/);
    if (!m) continue;
    idx++;
    const stamp = m[1], chain = m[2].trim(), stage = m[3];
    if (stage === "START") {
      (open[chain] = open[chain] || []).push({ stamp, idx });
      if (chain === "Analyzer") lastAnalyzerStartIdx = idx;
      if (chain === "Maintain") lastMaintainStartIdx = idx;
    } else if (stage === "END") {
      if (open[chain] && open[chain].length) open[chain].pop();
      if (chain === "Analyzer") { lastAnalyzerEndIdx = idx; lastAnalyzerEndStamp = stamp; }
      if (chain === "Maintain") lastMaintainEndIdx = idx;
    } else if (stage === "RUN" && chain === "Gate") {
      lastGateRunIdx = idx; lastGateRunStamp = stamp;
    }
  }
  const out = [];
  for (const chain of Object.keys(open)) {
    for (const b of open[chain]) out.push({ chain, stamp: b.stamp, idx: b.idx });
  }
  return {
    open: out,
    lastAnalyzerStartIdx,
    lastAnalyzerEndIdx, lastAnalyzerEndStamp,
    lastMaintainStartIdx, lastMaintainEndIdx,
    lastGateRunIdx, lastGateRunStamp
  };
}

// The decision itself. scan is scanMarkers' output, nowMs is the
// current time in milliseconds. Returns {output, stage} — the code
// handed to the shortcut, and the stage word(s) for the marker line.
function decide(scan, nowMs) {
  const ageS = stamp => {
    const t = parseStampToMs(stamp);
    return t === null ? null : (nowMs - t) / 1000;
  };
  const freshHeavy = scan.open.filter(b => {
    const a = ageS(b.stamp);
    return (b.chain === "Analyzer" || b.chain === "Counter") && a !== null && a < BAILIFF_STALE_S;
  });
  if (freshHeavy.length) {
    const names = [...new Set(freshHeavy.map(b => b.chain))].join("+");
    return { output: "CLEAR", stage: `REFUSED (${names} in flight)` };
  }
  const stale = stamp => {
    const a = ageS(stamp);
    return a !== null && a >= BAILIFF_STALE_S;
  };
  // Any Analyzer bracket still open here is stale — a fresh one
  // refused above. It counts as a death only if it started after
  // the most recent Analyzer END: an earlier START is the corpse
  // a later completed pass already superseded (stack matching
  // leaves it in the open list — see scanMarkers).
  const analyzerOwed =
    scan.open.some(b => b.chain === "Analyzer" && b.idx > scan.lastAnalyzerEndIdx) ||
    (scan.lastGateRunIdx > scan.lastAnalyzerStartIdx && stale(scan.lastGateRunStamp));
  const maintainOwed =
    analyzerOwed ||
    scan.open.some(b => b.chain === "Maintain" && stale(b.stamp) && b.idx > scan.lastMaintainEndIdx) ||
    (scan.lastAnalyzerEndIdx >= 0 &&
      scan.lastMaintainEndIdx < scan.lastAnalyzerEndIdx &&
      scan.lastMaintainStartIdx < scan.lastAnalyzerEndIdx &&
      stale(scan.lastAnalyzerEndStamp));
  if (analyzerOwed) return { output: "ANALYZER MAINTAIN", stage: "COLLECT (Analyzer+Maintain)" };
  if (maintainOwed) return { output: "MAINTAIN", stage: "COLLECT (Maintain)" };
  return { output: "CLEAR", stage: "CLEAR" };
}
// === PURE LOGIC END ===

// Reads the marker file, asking iCloud for the current copy first —
// the guard's plain local read was its suspect link. Any failure
// along the way degrades to the local copy, or to empty text (which
// decides CLEAR), never to an exception reaching main.
async function readMarkersFresh() {
  const fm = FileManager.iCloud();
  const dir = fm.joinPath(fm.documentsDirectory(), "Downloads");
  const path = fm.joinPath(dir, "ChainMarkers.txt");
  try { await fm.downloadFileFromiCloud(path); } catch (e) { /* local copy will do */ }
  if (!fm.fileExists(path)) return "";
  return fm.readString(path);
}

// Hands the decision to the shortcut and ends the run. Wrapped: if
// the output call itself fails there is nothing further the checker
// can do — the shortcut then behaves as it did before it existed.
function finish(decision) {
  try { Script.setShortcutOutput(decision); } catch (e) { /* nothing further possible */ }
  Script.complete();
}

async function main() {
  let result;
  try {
    const text = await readMarkersFresh();
    result = decide(scanMarkers(tailText(text)), Date.now());
  } catch (e) {
    result = { output: "CLEAR", stage: `CLEAR (checker error: ${e})` };
  }
  chainMark("Bailiff", result.stage);
  finish(result.output);
}

main();
