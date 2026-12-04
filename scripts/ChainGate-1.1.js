// ChainGate.js v1.1 — the close-chain gate (2026-11-04)
// =================================================
// This code does NOT live in Scriptable's script list. It is pasted
// into a "Run Inline Script" action (Scriptable) placed as the FIRST
// action of the RecurranceUpdater shortcut, above the Run Script
// action that runs RecurrenceAnaylsis.js. It answers the shortcut one
// word — "RUN", "SKIP" or "STOP". The shortcut's first If runs the
// Analyzer only on RUN; on STOP a second If stops the shortcut
// outright (no Update Completed Parent, no Maintain from this
// instance); on SKIP the rest of the chain runs as it always did.
//
// WHY: the Analyzer's work is read off the current state of the
// reminders, so in a burst of closes ONE clean pass covers
// everything — duplicate runs add only risk, and stacking is the
// Analyzer's best-documented killer. The in-script wait-guard
// (Nov 3) failed its live drill 3-for-3: a process parked in a wait
// loop inside the extension gets killed under load. The gate makes
// the same decision BEFORE the heavy process exists, in a run that
// lives about a second — the class of run that never dies.
//
// RULES (first match wins):
//   STOP — another Analyzer bracket is open and fresh (a stacked
//          duplicate): a pass is already running AND its own
//          Maintain lands right behind it, so this instance has
//          nothing to add — and its tail would launch Update
//          Completed Parent and Maintain into the pass's short
//          window, the pile-up implicated in the twin-automation
//          test banners (v1.1 change, the owner's call 2026-11-04).
//          The instance stops entirely.
//   SKIP — an Analyzer END landed within GATE_RECENCY_S (a pass just
//          covered everything; this close is too soon to need one).
//          The tail still runs — this close's Maintain is the only
//          one it will produce.
//   SKIP — an open-chain bracket (Counter / ToDoList /
//          ClearMidnightTimes) is open and fresh (don't add a second
//          heavy process to the Counter's fragile stretch; the next
//          close's pass covers the work). The tail still runs, for
//          the same reason: no other close is coming to do it.
//   RUN  — otherwise, and on ANY error anywhere in the gate
//          (fail-open: a confused gate can never take the Analyzer
//          down with it).
//
// An open bracket older than GATE_STALE_S is a corpse — the run that
// wrote it is dead (iOS kills extension runs in seconds-to-minutes)
// — and never blocks anything. The gate reads only the tail of the
// marker file (fresh brackets are <90 s old, so they are always in
// the tail) after force-downloading the current iCloud copy.
//
// Every decision is written to ChainMarkers.txt as a "Gate" line —
// RUN, STOP with its reason, or SKIP with its reason — so the watch
// can see the gate work, and a STOP line with no Maintain from the
// same instance behind it is the kill working as designed.
//
// VERIFIED for the v1.0 plumbing (drills, 2026-11-04): the inline
// script's output reaches the shortcut's If on iOS 26.5 (with the
// output type set to Text), and a marker written ~1 s earlier is
// visible to the gate's force-download read. The STOP output uses
// the identical channel as RUN/SKIP; the install sheet's drill is
// its live proof.

const GATE_STALE_S = 90;   // an open bracket older than this is a corpse, not a runner
const GATE_RECENCY_S = 90; // an Analyzer END younger than this means a pass just ran
const GATE_TAIL_LINES = 300; // marker lines read from the tail — far more than 90 s of traffic

// Writes one marker line to Downloads/ChainMarkers.txt, same format
// as every other chain script. Fully wrapped: a marker failure must
// never break the gate. Returns the timestamp string, or undefined.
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
// exactly like the guard's decision logic was.

function parseStampToMs(stamp) {
  const m = stamp.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
}

// Keep only the last GATE_TAIL_LINES lines of the marker text.
function tailText(text) {
  const lines = String(text).split(/\r?\n/);
  return lines.slice(-GATE_TAIL_LINES).join("\n");
}

// One pass over marker text, in file order: a START opens a bracket
// for its chain, an END closes that chain's most recent open bracket
// (same matching as the guard's openBrackets). Returns the still-open
// brackets as [{chain, stamp}] plus the newest Analyzer END stamp
// (any END variant — the stage word is what the regex captures).
function scanMarkers(text) {
  const open = {}; // chain -> array of stamps, oldest first
  let lastAnalyzerEnd = null;
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) \| ([^|]+?) \| ([A-Z]+)/);
    if (!m) continue;
    const stamp = m[1], chain = m[2].trim(), stage = m[3];
    if (stage === "START") {
      (open[chain] = open[chain] || []).push(stamp);
    } else if (stage === "END") {
      if (open[chain] && open[chain].length) open[chain].pop();
      if (chain === "Analyzer") lastAnalyzerEnd = stamp;
    }
  }
  const out = [];
  for (const chain of Object.keys(open)) {
    for (const stamp of open[chain]) out.push({ chain, stamp });
  }
  return { open: out, lastAnalyzerEnd };
}

// The decision itself. scan is scanMarkers' output, nowMs is the
// current time in milliseconds. Returns {decision, reason}.
function decide(scan, nowMs) {
  const fresh = scan.open.filter(b => {
    const t = parseStampToMs(b.stamp);
    return t !== null && nowMs - t < GATE_STALE_S * 1000;
  });
  if (fresh.some(b => b.chain === "Analyzer")) {
    return { decision: "STOP", reason: "Analyzer in flight" };
  }
  if (scan.lastAnalyzerEnd) {
    const endMs = parseStampToMs(scan.lastAnalyzerEnd);
    if (endMs !== null && nowMs - endMs < GATE_RECENCY_S * 1000) {
      return { decision: "SKIP", reason: `Analyzer ended ${Math.round((nowMs - endMs) / 1000)}s ago` };
    }
  }
  const openChain = fresh.filter(b => ["Counter", "ToDoList", "ClearMidnightTimes"].includes(b.chain));
  if (openChain.length) {
    return { decision: "SKIP", reason: `open chain in flight: ${openChain.map(b => b.chain).join("+")}` };
  }
  return { decision: "RUN", reason: "clear" };
}
// === PURE LOGIC END ===

// Reads the marker file, asking iCloud for the current copy first —
// the guard's plain local read was its suspect link. Any failure
// along the way degrades to the local copy, or to empty text (which
// decides RUN), never to an exception reaching main.
async function readMarkersFresh() {
  const fm = FileManager.iCloud();
  const dir = fm.joinPath(fm.documentsDirectory(), "Downloads");
  const path = fm.joinPath(dir, "ChainMarkers.txt");
  try { await fm.downloadFileFromiCloud(path); } catch (e) { /* local copy will do */ }
  if (!fm.fileExists(path)) return "";
  return fm.readString(path);
}

// Hands the decision to the shortcut and ends the run. Wrapped: if
// the output call itself fails there is nothing further the gate can
// do — the shortcut then behaves as it did before the gate existed.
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
    result = { decision: "RUN", reason: `gate error: ${e}` };
  }
  if (result.decision === "SKIP") {
    chainMark("Gate", `SKIP (${result.reason})`);
  } else if (result.decision === "STOP") {
    chainMark("Gate", `STOP (${result.reason})`);
  } else {
    chainMark("Gate", "RUN");
  }
  finish(result.decision);
}

main();
