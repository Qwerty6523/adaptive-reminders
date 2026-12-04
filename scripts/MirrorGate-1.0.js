// MirrorGate.js v1.0 — the open-chain mirror gate (2026-11-19)
// =================================================
// This code does NOT live in Scriptable's script list. It is pasted
// into a "Run Inline Script" action (Scriptable) placed in Update
// To Do List directly above the Run Shortcut action that runs
// Update Due Date Counter (the Counter), at the shortcut's tail —
// directly below the Run Script action that runs AutoPush. It
// answers the shortcut one word — "RUN" or "SKIP". The shortcut's
// If runs the Counter only on RUN; on SKIP the shortcut simply
// ends, because the Counter is its last step — there is no tail
// behind it for a SKIP to preserve, and no STOP output is needed.
//
// WHY: serialization orders the steps WITHIN one open; it does
// nothing ACROSS opens. Counter brackets were seen overlapping
// across opens (Nov 4 drill: two opens 30 s apart produced Counter
// brackets 22:21:09–22:22:05 and 22:21:40–22:21:53), and stacked
// Counter runs are the open-side death class. The Counter counts
// settled moves between its runs, so one pass after a burst stamps
// everything the burst settled — duplicate runs add only risk.
// The gate makes the decision BEFORE the Counter launches, in a
// run that lives about a second — the class of run that never
// dies. Design of record: Nov 4, 2026, Install windowed Analyzer
// chat (the mirror of ChainGate, which gates the Analyzer on the
// close side the same way).
//
// RULES (first match wins — same order as ChainGate 1.1's decide,
// with the chains swapped):
//   SKIP — another Counter bracket is open and fresh (a stacked
//          duplicate): a pass is already running and covers
//          everything settled up to its own read; this open's
//          stamps land on that pass or the next calm open's.
//   SKIP — a Counter END landed within GATE_RECENCY_S (a pass just
//          covered everything; this open is too soon to need one).
//   SKIP — a close-chain Analyzer bracket is open and fresh (don't
//          launch the open side's heavy process into the close
//          side's running heavy process — the symmetric half of
//          the close gate's open-chain rule, per the Nov 4
//          completed-architecture prediction: "the mirror gate
//          won't launch the Counter into a running Analyzer").
//          Maintain is NOT a blocker: it is a light member, and
//          the same prediction classes only the two heavy
//          processes as never-overlap.
//   RUN  — otherwise, and on ANY error anywhere in the gate
//          (fail-open: a confused gate can never take the Counter
//          down with it).
//
// An open bracket older than GATE_STALE_S is a corpse — the run
// that wrote it is dead (iOS kills extension runs in
// seconds-to-minutes) — and never blocks anything. The gate reads
// only the tail of the marker file (fresh brackets are <90 s old,
// so they are always in the tail) after force-downloading the
// current iCloud copy.
//
// Every decision is written to ChainMarkers.txt as a "MirrorGate"
// line — RUN, or SKIP with its reason — so the watch can tell the
// two gates' lines apart (the close gate writes "Gate" lines) and
// can see the mirror gate work.
//
// Differences from ChainGate 1.1, in total: the guarded chain is
// Counter (its END drives the recency rule), the cross-chain
// blocker is Analyzer, the marker label is MirrorGate, and there
// is no STOP output (nothing follows the Counter in Update To Do
// List, so a duplicate instance has no tail to kill).
//
// UNVERIFIED until the install drills prove it on this shortcut:
// that the inline script's output reaches the new If in Update To
// Do List on iOS 26.5 (the identical plumbing is proven in
// RecurranceUpdater since Nov 4), and marker visibility at the
// seconds scale on the open side (the force-download read is the
// mitigation, proven on the close side).

const GATE_STALE_S = 90;   // an open bracket older than this is a corpse, not a runner
const GATE_RECENCY_S = 90; // a Counter END younger than this means a pass just ran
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
// exactly like the close gate's decision logic was.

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
// (same matching as ChainGate's scanMarkers). Returns the still-open
// brackets as [{chain, stamp}] plus the newest Counter END stamp
// (any END variant — the stage word is what the regex captures).
function scanMarkers(text) {
  const open = {}; // chain -> array of stamps, oldest first
  let lastCounterEnd = null;
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) \| ([^|]+?) \| ([A-Z]+)/);
    if (!m) continue;
    const stamp = m[1], chain = m[2].trim(), stage = m[3];
    if (stage === "START") {
      (open[chain] = open[chain] || []).push(stamp);
    } else if (stage === "END") {
      if (open[chain] && open[chain].length) open[chain].pop();
      if (chain === "Counter") lastCounterEnd = stamp;
    }
  }
  const out = [];
  for (const chain of Object.keys(open)) {
    for (const stamp of open[chain]) out.push({ chain, stamp });
  }
  return { open: out, lastCounterEnd };
}

// The decision itself. scan is scanMarkers' output, nowMs is the
// current time in milliseconds. Returns {decision, reason}.
function decide(scan, nowMs) {
  const fresh = scan.open.filter(b => {
    const t = parseStampToMs(b.stamp);
    return t !== null && nowMs - t < GATE_STALE_S * 1000;
  });
  if (fresh.some(b => b.chain === "Counter")) {
    return { decision: "SKIP", reason: "Counter in flight" };
  }
  if (scan.lastCounterEnd) {
    const endMs = parseStampToMs(scan.lastCounterEnd);
    if (endMs !== null && nowMs - endMs < GATE_RECENCY_S * 1000) {
      return { decision: "SKIP", reason: `Counter ended ${Math.round((nowMs - endMs) / 1000)}s ago` };
    }
  }
  if (fresh.some(b => b.chain === "Analyzer")) {
    return { decision: "SKIP", reason: "Analyzer in flight" };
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
    chainMark("MirrorGate", `SKIP (${result.reason})`);
  } else {
    chainMark("MirrorGate", "RUN");
  }
  finish(result.decision);
}

main();
