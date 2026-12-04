// ClearMidnightTimes.js — v5.3, sensor edition: the test marker is the only dispatch — no DateHeal writes (2026-11-21)
//
// What v1–v3 taught us (all verified on this phone):
//  - Scriptable's dueDateIncludesTime getter reads FALSE for every
//    reminder whose due time materializes as midnight, timed or not —
//    it cannot tell a genuinely date-only reminder from a timed
//    12:00 AM one, so v1's flag gate was blind and the flag is useless
//    as a match condition.
//  - Writing dueDateIncludesTime = false in place (v2), and even
//    Maintain's full creation sequence applied to the existing record
//    (v3), does NOT clear the Reminders app's Time toggle on a reminder
//    that was born with time components (e.g. created via the device
//    bridge). In EventKit, date-only means hour/minute ABSENT; 0/0
//    present is a timed midnight, and Scriptable's save on an existing
//    reminder does not strip the components.
//  - What works: rebuild. A reminder CREATED inside Scriptable has no
//    time components to preserve and shows as date-only in the app.
//    Proven 2026-10-29 on "Replace Car Outlet" (RebuildAsDateOnly).
//
// So v4 drops the in-place clearing pass entirely — it never fixed the
// one specimen tested and it cost ~92 saves per run, the heaviest write
// batch in the system. Instead: any incomplete reminder due at exactly
// local midnight AND created within RECENT_DAYS is rebuilt in place of
// itself: a Scriptable-born copy (Maintain's creation block; title,
// list, due DATE, priority and notes copied verbatim) is saved FIRST,
// and the original is deleted only after that save succeeds. The
// failure mode is a visible duplicate, never data loss.
//
// The RECENT_DAYS guard exists because Scriptable cannot distinguish a
// timed-midnight stray from a genuinely date-only reminder — without
// it, every run would rebuild all ~92 midnight reminders forever,
// churning IDs and stripping anything Scriptable can't copy. Strays
// enter via bridge creation during a Muse session, and the cleanup
// trigger is the next Reminders open (see the v4.7 note below), so a
// 2-day window catches them the same day they appear while leaving
// the standing reminders untouched.
// Widening RECENT_DAYS performs a one-time full clean — do that run
// manually in the Scriptable app, and only after checking the warning
// below.
//
// v4.1 (same evening): the To Do list is SKIPPED ENTIRELY. v4 rebuilt
// two To Do items and orphaned them: To Do children hang off their
// parent reminder by a real subtask link, Scriptable has no subtask
// API, so a rebuilt copy lands as a top-level To Do item — and Update
// To Do List Pass 2, which reads the Parent Reminder (not the notes
// stamp) to decide where an item moves back to, can no longer move it
// (the Oct 26 stranding failure). Strays are born in parent lists, so
// they are caught there before the transfer engine moves them into
// To Do; a stray that reaches To Do first keeps its 12:00 AM until
// Pass 2 returns it to its parent list, where this script catches it.
// (v4.6 annotation: To Do is still never scanned for candidates and
// copies are never created there, but a same-run escapee's original
// may now be DELETED there — see the v4.6 note below.)
//
// v4.2 (same evening, the owner's pick): anything carrying the system's own
// stamps — a "Parent:" header or "#recurring" in its notes — is also
// SKIPPED. The midnight + recency match alone was too blunt: most
// reminders here are legitimately date-only, and the adaptive system
// births fresh midnight copies daily, so v4 rebuilt items that never
// needed fixing. The system's own copies all carry its stamps; bridge
// strays never do. What remains rebuildable is the actual stray
// population: recent, unstamped, midnight-due one-offs in parent
// lists. The log counts stamp-skips separately so the guard is visible.
//
// v4.3 (2026-11-01): v4.2 SELF-RETRIGGERED. A rebuilt copy still
// matched every criterion — midnight, unstamped, parent list — and
// its creationDate is the rebuild moment, so the RECENT_DAYS window
// reset on every run and never expired while the Muse-close
// automation ran more often than every 2 days. Every close rebuilt
// the same items again and deleted the previous copy, stacking
// identical copies in Recently Deleted (confirmed by reminder ID:
// "Replace Light Bar (car)" changed ID three times in two days
// with no deliberate recreate). Fix, kept stateless per the owner's design
// rule — the system relies on nothing outside Reminders itself, so
// the memory lives in the reminder, exactly like the Parent: /
// #recurring stamps: each rebuilt copy carries a STAMP line in its
// own notes, and any reminder already carrying the stamp is SKIPPED.
// One rebuild per stray, ever. Expect the FIRST v4.3 run to rebuild
// each currently-churning copy one final time (those copies predate
// the stamp); from the second run on they are left alone, which the
// log's "Skipped (already rebuilt)" count makes visible.
//
// v4.4 (2026-11-02): the delete half of the rebuild is now VERIFIED.
// Field evidence that afternoon: two bridge-born confirmations ended
// up as original + stamped-copy pairs after Muse-app-close runs,
// while a controlled test item rebuilt cleanly — copy.save() was the
// reliable half; deleting the original was not. v4.3 trusted
// r.remove(): if that call did not actually take (including when the
// transfer moved the original mid-rebuild), both copies survived.
// v4.4 re-queries ALL reminder lists by identifier after every delete
// attempt, retries against the freshly fetched object, and counts a
// rebuild only when the original identifier is verified gone. If the
// original still cannot be deleted — or it has moved into To Do,
// which this script still never modifies — the just-saved clean copy
// is rolled back, so a failed rebuild leaves the single original,
// never a duplicate pair waiting to multiply on the next run.
// (v4.6 annotation: the moved-into-To-Do case is no longer always
// rolled back — see the v4.6 note below.)
//
// v4.5 (2026-11-02, same day): the verification itself gets a second
// look. the owner field-confirmed that v4.4 ran both live tests that day:
// spaced (Reminders opened only after this script finished) it rebuilt
// cleanly; rushed (Reminders opened right after Muse closed) it
// duplicated anyway. The hole: a single re-query that comes back empty
// is trusted as "verified gone" — but if the transfer engine moves
// the original while the verification runs, the item can be mid-move
// at that instant and momentarily findable NOWHERE, which reads
// exactly like a successful delete, so no rollback fires and both
// copies end up swept into To Do. Fix: an EMPTY result is never
// trusted on one look. findReminderConfirmed() waits
// CONFIRM_DELAY_MS and queries a second time before any "deleted"
// verdict is returned; if the second look finds the item — in To Do,
// where the move lands it, or anywhere else — the existing
// moved-to-To-Do / retry / rollback paths handle it as before. A
// FOUND item needs no confirmation (a hit is a hit), so the pause is
// paid only when the first look comes back empty — in practice once
// per successful rebuild. Everything else is unchanged from v4.4.
//
// v4.6 (2026-11-02, same day): the run now works from a SNAPSHOT
// (the owner's idea) and closes with an AUDIT. As its first action it
// snapshots the candidate set — reminders matching the usual criteria in parent
// lists — recording ONLY each candidate's title and home list. Titles
// are the matching key (the owner's call): identifiers change on every
// rebuild, so an identifier-keyed audit sees false vanish/appear
// pairs; a title survives rebuilds and transfers alike. The main loop
// re-fetches each candidate before touching it: one the transfer
// engine has already swept into To Do is left for the audit, and one
// that has vanished from incomplete is recorded as gone and never
// resurrected (v4.5 processed the array it fetched at loop start, so
// an item completed mid-run could be rebuilt from the stale copy).
// After the loop, an audit pass re-pulls everything and reconciles
// every snapshot candidate by title — each one ends rebuilt,
// recovered, rolled back, or gone, or is named in an error line; no
// candidate is silently dropped the way the rushed 16:23 run dropped
// the ring confirmation without the log ever mentioning it.
//
// The audit is also what makes DELETE-IN-TO-DO recovery (the owner's
// guard) safe to add.
// When a rebuild's original is verified to have moved into To Do —
// in the loop, or found there by the audit as an escapee the loop
// never reached — the script makes ONE recovery attempt: delete the
// original in To Do (double-look verified, exactly as elsewhere) and
// keep the clean copy, which is only ever saved into the home
// (parent) list. The Oct 26 harm was never deletion there — v4's
// deletes in To Do worked — it was CREATING copies there: a copy born
// in To Do has no subtask link and strands. A homed copy is re-nested
// by the next sweep under its list's header, link intact. Deletes in
// To Do happen ONLY for an identifier this same run snapshotted in a
// parent list; To Do is still never scanned for candidates, and no
// copy is ever created there. If the To Do delete cannot be verified,
// the copy is rolled back exactly as in v4.5. Escapees are rebuilt
// from the LIVE To Do object, so an edit made in Reminders mid-run
// survives the recovery. The pending-marker alternative (stamp the
// escapee and catch it whenever it returns to a parent list) was
// considered and NOT taken — the owner chose the snapshot + audit design
// only.
//
// v4.6.1 (2026-11-02, same day): logging only — no change to what
// the script matches, rebuilds, or recovers. Every report line now
// goes through logLine(), which prints exactly as before and also
// collects the line; flushRunLog() appends the unflushed lines
// the whole report, under a timestamped header, to Downloads/
// ClearMidnightTimesLog.txt in Scriptable's iCloud documents — the
// same folder and read-modify-write pattern as ChainMarkers.txt.
// Reason: Scriptable's built-in log view keeps only a script's
// latest run, and this script runs on every Muse app close, so a
// run's accounting could be erased before anyone reads it — the
// question of which v4.6 path carried its first live run turned on
// a log one more app close could overwrite. The file keeps every
// run until it is deleted by hand; nothing reads it but us. The
// write is wrapped end to end: a failure logs one console line and
// never breaks the cleanup it only records.
//
// v4.6.2 (2026-11-02, same day): if — and only if — a run leaves a
// homed copy waiting in a parent list (an audit recovery, or a
// rebuild whose original was deleted in To Do mid-flight), the run
// ends by invoking the 'Update To Do List' shortcut via the
// shortcuts:// URL, so the transfer files the copy into To Do in
// the same run instead of waiting for the next Reminders open.
// Scriptable still creates nothing in To Do: it cannot nest a
// reminder under a header (no subtask API), so placement stays the
// transfer's job — the script just stops waiting for a manual open
// to ask for it. A run with no recovery never invokes anything.
// The call is fire-and-forget (the URL returns no result), so the
// log records the invocation and the count, not the placement;
// whether the call even fires from the app-close automation's
// execution context is what its first live run has to prove.
//
// v4.6.3 (2026-11-02, same day): end-of-run order hardened. The
// first v4.6.2 live run rebuilt both test reminders (verified from
// the reminder data) but wrote NO log entry — the run died after
// the rebuilds, before writeRunLog(). The only new code in that
// span was the invoke, which sits between the summary and the
// write and fires only on a recovery run; whether that run had a
// recovery is unknowable precisely because its entry is missing.
// v4.6.3 makes the evidence indestructible: the invoke is now
// logged as INTENT ("Invoking 'Update To Do List' after this log
// is written…") and writeRunLog() runs BEFORE Safari.open is
// attempted, which is the literal last action before
// Script.complete(). A run that dies inside the open now leaves a
// complete entry whose intent line proves where it died; and if
// the lost run's death was the generic extension kill instead,
// writing earlier still shrinks the exposed window. The open's
// outcome remains unrecordable by design (fire-and-forget).
//
// v4.6.4 (2026-11-02, same day): the run log is now flushed in
// PHASES instead of one write at the end. the owner's datum: logging
// fails ONLY on test runs — the rushed ones, where Reminders is
// opened during the run. Those runs are long (rebuilds take
// seconds each) and run CONCURRENTLY with the Reminders-open
// chain, and a process killed mid-run loses an end-only log
// whole, while its completed rebuilds persist — exactly the
// observed shape, twice (the v4.6.2 and v4.6.3 test runs). Calm
// runs finish almost instantly, write, and survive. v4.6.4
// flushes after the snapshot, after the main loop, and at the
// end; a run killed anywhere leaves a partial entry whose last
// flushed line marks how far it got. (This also acquits the
// v4.6.2 invoke as the presumed killer — the death was mid-run,
// not at the end — though the log-before-invoke order is kept.)
//
// v4.6.5 (2026-11-02, same day): two changes, both aimed at the owner's
// requirement that a recovered copy end in its correct spot —
// filed in To Do — without an extra Reminders open, which means
// the run must SURVIVE to its invoke. (1) Escapes are settled in
// the MAIN LOOP: when a candidate's re-fetch finds it in To Do,
// it is recovered right there (clean copy homed, To Do original
// deleted with the double-look, rollback on failure) from the
// live object the re-fetch already returned — previously it was
// marked escaped-unprocessed and left for the audit, whose long
// full pull is where rushed runs die. The audit remains only for
// candidates that never got an outcome (their re-fetch failed).
// (2) The audit pull is SCOPED: the reconciliation consumes only
// titles, home lists, identifiers and stamp status (the owner), and
// while Scriptable returns full objects whatever is asked — no
// projection exists — the scope is the lever: it now pulls only
// To Do plus the pending candidates' home lists. Shorter runs,
// smaller footprint, and the invoke at the end is reached in the
// common case. Recoveries are logged by where they happened
// ("Recovered in loop" / "Recovered in audit"); the accounting
// counts them together.
//
// v4.6.6 (2026-11-02, same day): memory hygiene, the owner's direction
// — keep titles and lists, discard the objects sooner. (1) The
// snapshot no longer retains each candidate's Reminder object:
// it never used more than the identifier, so it stores the
// identifier string and drops the object at snapshot time.
// (2) The audit reduces its pull to title matches the moment the
// pull returns, releasing every non-matching object before
// reconciliation instead of holding the whole pulled set for the
// audit's duration (the reconcile only ever looks at matches).
// No behavior changes: same outcomes, same lines, same order.
// The peak inside any single pull is set by Scriptable's API —
// the array arrives whole — so this shortens hold time and
// shrinks the audit's working set; it does not slim the pull
// itself. The remaining churn is findReminderByIdentifier, which
// re-pulls the full set on every call; scoping it is the next
// lever if deaths persist.
//
// v4.6.7 (2026-11-02, same day): the identifier lookups are
// SCOPED (the owner: home-list-plus-To Do). findReminderByIdentifier
// used to pull every incomplete reminder in every list on every
// call — and a run makes dozens of calls (re-fetches, delete
// verifications, rollback checks). An item this script works on
// can only ever sit in its home list or in To Do (the sweep moves
// it; nothing else in the system moves it elsewhere), so every
// call site that knows the item's home now passes just those two
// lists. One deliberate subtlety: tryDeleteInToDo is NOT scoped
// to To Do alone — it distinguishes "already gone" from "found
// somewhere else" (not-in-todo), and its callers' rollback
// decisions depend on the difference — so its callers pass the
// same home + To Do scope instead. Any caller without a known
// home still gets the full set by default. Accepted narrowing
// (stated to the owner in advance): an item moved by hand into a
// third list mid-run reads as not found; every conclusion the
// script draws from not-found stays correct for the two lists
// its operations can touch.
//
// v4.6.8 (2026-11-02, same day): the invoke moves UP the run, and
// recoveries move DOWN the loop. the owner's avenue pick after the
// v4.6.7 rushed run again produced correct data but no invoke:
// (1) DEFERRED RECOVERIES — the main loop no longer recovers an
// escapee inline. It records the escape and keeps rebuilding; the
// recoveries run as a short second pass at the end of the loop,
// re-verified first against a single To Do pull, so an escapee
// completed during its (slightly longer) wait is counted gone
// and never resurrected, and the recovery-to-invoke gap shrinks
// to a handful of log lines. (2) STAGED INVOKE — everything the
// accounting derives from data already in hand (and it all is:
// the skip counts come from the snapshot, the outcomes from the
// loop) is flushed, and the invoke fires IMMEDIATELY for the
// loop's homed copies — before the audit, the run's one remaining
// pull. If the audit then recovers copies of its own, a second
// invoke is attempted at the very end; an invoke whose open
// THROWS is retried by that end-of-run attempt (a non-throwing
// open counts as fired and is never repeated). The audit itself
// is unchanged — it is the safety net against silently stranding
// an escapee whose re-fetch failed, and stays. Honest limit: the
// audit path's copies still ride an end-of-run invoke, exactly
// as exposed as v4.6.7's were; what moved is the COMMON case.
//
// v4.6.8 safeguard (2026-11-02, same day, the owner's catch — added
// before v4.6.8 was ever installed): the early invoke is GATED
// on the audit queue. The flaw in the design above: if a
// candidate's re-fetch failed, it is still unreconciled when the
// loop ends — and Update To Do List is a full sweep, so invoking
// it then can move that very candidate while the audit is
// reconciling it; if the audit's pull lands mid-move, the item
// is in neither list and the audit records "gone" for a live
// stray that then keeps its midnight time permanently (by audit
// time it sits in To Do, which this script never scans, and
// Pass 2 may return it home only after the RECENT_DAYS window
// has closed). The gate: auditPending is computed before the
// early invoke; a non-empty queue skips the early invoke
// entirely, the audit runs on a quiet database as in v4.6.7,
// and the end-of-run invoke then covers all homed copies,
// because invokedFor is still 0. The safeguard protects audit
// CORRECTNESS, not the mid-run deaths — the invoke's early
// position is what fights those, and it still does in the
// common (queue-empty) case, which covers every live run so
// far: a failed re-fetch has never occurred outside the test
// harness. Cost, stated plainly: a gated run's filing is
// exactly as exposed to a mid-run death as v4.6.7's was —
// accepted because a stranded invoke self-heals at the next
// ordinary Reminders open, while a false "gone" never heals.
//
// v4.7 (2026-11-03): the script MOVES HOUSE, and sheds the armour
// the old house required. It no longer runs from the Muse-app-
// close automation; it is the FIRST STEP inside the 'Update To Do
// List' shortcut itself, so the transfer engine is the very next
// step of the same execution (the owner's placement). Three removals
// and one addition, each tied to that move:
// (1) THE INVOKE IS GONE — Safari.open, the staged/early/late
// invokes, the invokedFor bookkeeping, and THE GATE with them.
// The invoke existed to ask for a transfer that might never come;
// the night of 2026-11-02 proved it dead in every context tested
// (the app-close automation's seat AND a manual in-app run), and
// here it is pointless besides: the transfer runs next, in the
// same shortcut, whether or not the script asks. A manual wrapper
// shortcut (Run Script, then Run Shortcut) also filed copies —
// but fired by the app-close automation its second step never
// landed, which is what made this placement necessary.
// (2) THE AUDIT AND PASS 2 ARE GONE. The snapshot stays, and so
// does the per-candidate re-fetch by identifier (a stale object is
// still never rebuilt from), but reconciliation no longer needs a
// dedicated pass: the threat it answered — a CONCURRENT transfer
// sweeping candidates mid-run — cannot occur inside this
// execution, where the transfer is sequenced after the script.
// What remains possible is an overlap between two Update To Do
// List executions (rapid open/close pile-ups). Candidates caught
// that way are handled inline where the design already handled
// them (rebuildOne's verified delete sees the move and deletes
// in To Do, or rolls back), and a candidate found ALREADY in
// To Do at its re-fetch is counted and left alone — To Do is out
// of scope, exactly as in v4.1–v4.5. Accepted cost, stated
// plainly: such an item keeps its midnight time in To Do until
// noticed (visible, hand-fixable), and a candidate whose re-fetch
// FAILS is logged and left for the next run instead of being
// reconciled — a cheap deferral now, because the next run is the
// next Reminders open, minutes away, and the scan re-finds any
// candidate still sitting in a parent list. The audit's other
// product, certainty that no candidate was silently dropped, is
// kept in cheaper form: every snapshot candidate ends the run
// with a counted outcome — rebuilt, rolled back, gone, already
// in To Do, or unprocessed — and the counts must sum to the
// snapshot size or an UNACCOUNTED error line names the gap.
// (3) The escapee machinery that only the loop's pass 2 and the
// audit called (recoverEscapee) goes with them.
// (4) CHAIN MARKERS ARE ADDED. The run now writes START /
// SNAPSHOT n=N / LOOPDONE / END lines for the chain name
// "ClearMidnightTimes" to Downloads/ChainMarkers.txt, via
// chainMark() below — the same file, format and wrapped
// read-modify-write pattern as the other chains (2026-10-29), so
// the twice-daily marker emails and the monitor see this script's
// brackets too. In the old seat its runs were invisible in the
// brackets; in this seat — the one whose deaths are watched —
// a run that dies mid-flight now leaves a START with no END,
// and LOOPDONE separates "died in the loop" from "died after
// it". Marker writes can never fail the run they only observe.
// Everything else is unchanged: the candidate criteria, the
// stamp, copy-first rebuilds, the double-checked delete with
// rollback, the scoped lookups, and the phased run log.
//
// v4.8 (2026-11-06): a SECOND candidate class — DueDateTimesOnly
// self-healing (the owner's design, settled 2026-11-04; the build waited
// for the Stage B verdict, delivered ADOPT the same day). The stray
// class above works from proxies — recency, no stamps — because a
// timed-midnight item and a date-only one look alike in the due
// date's components. This class uses the thing itself: an
// incomplete reminder whose dueDateIncludesTime reads TRUE and
// whose due time is exactly local midnight is infected — whatever
// stamps it carries, however old it is. Only a device-bridge touch
// can set that flag on a system copy (system copies are born
// flag-off), and a healed copy is born flag-off, so the class can
// never re-trigger on its own work; a later bridge re-touch flips
// the flag back on and the next run heals it again. For this class
// the flag + midnight conjunction REPLACES the stamp/recency
// proxies: a stamped, flag-off copy — the standing population —
// is never touched, so the v4.2 anti-churn guard's purpose is
// preserved.
//   Destination: found in a parent list, the copy is rebuilt in
//   place. Found in To Do, the copy is born in the list named by
//   the notes' Parent stamp (the CatDryFood sweep proof,
//   2026-11-04) and the transfer step of the same Update To Do
//   List run files it; the original in To Do is deleted through
//   the existing verified path. A copy is still never CREATED in
//   To Do — the class's To Do scan only reads, and it is the one
//   deliberate widening of v4.1's skip. Found in To Do with no
//   readable Parent stamp, the item is NOT touched: it is counted
//   as waiting, Pass 2 returns it home by its parent link, and a
//   successive open heals it there (the owner, 2026-11-04).
//   Notes are preserved VERBATIM for this class — no stamp is
//   added — so the Parent stamp and the counter footer ride
//   through untouched and the heal is invisible to the Counter:
//   same due DATE, same notes, no Due Date Change.
//   The flag's readability at midnight is the class's one
//   load-bearing assumption, and it sits in tension with the
//   v1-era note at the top of this header; ProbeDueTimeFlag.js
//   settles it on the phone before this version is installed
//   (specimen pair: the re-infected "Review School Evaluation
//   Reports" must read TRUE, the healthy "Cat Dry Food~10" must
//   read FALSE).
// Everything else is unchanged: the stray class's criteria and
// machinery, the markers (SNAPSHOT n now counts both classes),
// and the phased run log (which reports the classes separately).
//

// v4.9 (2026-11-06, same day): v4.8 was NEVER INSTALLED. Its heal
// gate — dueDateIncludesTime read at midnight — was disproven
// before install by evidence already on file: the 2026-10-29
// read-only diagnostic the owner ran showed Scriptable reporting
// includesTime=false for a reminder whose Time flag the app
// showed ON. A JS Date cannot express absent hour/minute
// components, so at midnight the flag read is blind on this
// phone; v4.8's heal class would have selected an empty set
// every run and failed SILENTLY. v4.9 keeps v4.8's machinery
// entire — copy-first rebuilds, Parent-stamp aiming, verified
// deletes, rollback, markers, phased log — and replaces only
// the SENSOR. The replacement was designed the same day, after
// the Flag Test trials settled the infection's true shape
// (the owner's app glances are the ground truth):
//   - A bridge write infects ONLY when it carries the due-date
//     field. Notes-only writes and list moves were both proven
//     NOT to infect, on a CMT-stamped subject CMT cannot heal
//     (so no heal could fake the result).
//   - Every due-date write is ledgered by the Counter in the
//     reminder's own footer ("Last Due Date" / "Due Date
//     Changes") on the next open — and this script runs BEFORE
//     the Counter inside Update To Do List, so it sees both the
//     unledgered and the ledgered states.
// The DDC pass (this class's new form) works on system items —
// anything carrying a Parent/#recurring stamp or this script's
// own stamp — in parent lists (To Do is not scanned; an item
// edited while filed is caught when it comes home if it was
// baselined, and the common filed path ends in completion and
// a clean Maintain remake anyway). Per item, from its footer:
//   S1 — the live due DATE differs from the footer's Last Due
//        Date: a due-date write landed since the Counter's last
//        pass. HEAL (rebuild date-only at the live date); the
//        re-recorded stamp anticipates the Counter's increment
//        for this change (DDC = footer + 1).
//   S2 — the stamp's recorded DDC differs from the footer's
//        DDC: a due-date write was ledgered since the item was
//        last cleaned or baselined. HEAL; stamp re-recorded at
//        the footer's DDC.
//   No stamp yet, or a pre-DDC (plain) stamp, with the dates in
//        step: BASELINE — the stamp line is written into the
//        notes (notes-only write, no rebuild) recording the
//        footer's current DDC, arming S2 for the future.
//   No counter footer yet: DEFERRED — the Counter births the
//        footer at the end of this same open; a later run
//        baselines the item then.
// The stamp's DDC figure rides inside the existing stamp line:
// "ClearMidnightTimes: date-only · DDC=<n>". The line still
// contains the plain stamp text, so the stray class's
// already-rebuilt guard sees it exactly as before.
//   Known limit, stated plainly: baselining records the state
//   it finds — an item ALREADY infected before its first
//   baseline is armed, not healed (its infection is ledgered,
//   so neither signal can see it). Install therefore starts
//   from a known-clean board: the live infections on file
//   (the three Nov 5 recreations and "Review School
//   Evaluation Reports") are cleaned first by the targeted
//   RebuildAsDateOnly run prepared with this version.
//   A false S1/S2 costs exactly one rebuild of a healthy item
//   (the copy keeps the live date and notes; the stamp is
//   re-recorded) — hand edits of a system item's due date in
//   the app land here, and they are rare.

// v4.10 (2026-11-07): the ONE-OPEN edition. Two changes, both driven
// by the same day's production evidence (the photo-list burst):
//   (1) SETTLED STATE — v4.9's S1 anticipation had no second half.
//       ddcDecide fired S1 purely on live date != footer date, so
//       an item healed at stamp = footer+1 whose change the Counter
//       never ledgered (because the run died, or the chain aborted
//       before the Counter step) was healed AGAIN on every later
//       open — a livelock that also blocked Pass 1 and the Counter
//       themselves, since this script is step 1 of the chain.
//       v4.10: when the stamp already records footer+1, the verdict
//       is SETTLED — the heal for that exact unledgered change is
//       already applied, the live copy is its clean output, and
//       rebuilding would only churn the identifier. The item is
//       counted, not snapshotted, and goes quiet the moment the
//       Counter's next completed pass ledgers the footer.
//       Accepted residual: a SECOND due-date write to the same item
//       inside the same unledgered window is not re-detected until
//       the ledger lands (the stamp records a count, not a date);
//       the window is one open in normal operation and any later
//       write re-arms S1/S2 in the usual way.
//   (2) LEAN REBUILD PROTOCOL — the verified delete's confirm delay
//       drops from 3000 ms to 400 ms. The 3 s settle was charged on
//       EVERY rebuild's success path (the gone-confirmation's first
//       look comes back empty, so it always slept and looked
//       again), and at ~41 rebuilds it alone exceeded the open
//       chain's time budget: the 2026-11-07 burst (29 bridge strays
//       + 12 bridge date-pulls) died mid-loop three opens running,
//       retiring only a few candidates each time. Every check is
//       unchanged — copy-first save, remove, scoped double-look
//       confirmation, up to 3 attempts, To Do recovery, rollback —
//       only the blanket settle shrinks. the owner's requirement, stated
//       the same day: "I want it all to run on one open."
// Everything else is v4.9 entire: the stray class, the DDC sensor's
// S1/S2/baseline/deferred verdicts, Parent-stamp aiming, markers,
// and the phased run log (which now also reports the settled count).
//
// v5.0 (2026-11-08): THE SPLIT — sensor/actuator. The Nov 7
// Shortcuts probe series proved a Shortcuts Edit Reminder whose
// write CHANGES an item's due date writes date-only components
// (in place, same identifier), and that a same-value edit writes
// nothing — so a heal is a two-edit shuffle (date + 1, then
// back), at a fraction of a second per item inside Update To Do
// List. The rebuild engine this script has carried since v4 —
// copy-first saves, verified deletes, To Do recovery, rollback —
// existed to cure in the only way Scriptable could; it costs ~4 s
// per item against the open chain's ~60 s wall, which is what
// killed the Nov 7 burst opens and forced the v4.10 settled
// state. v5.0 deletes the entire engine: NO reminder is created
// and NO reminder is removed anywhere in this script. What
// remains is the sensor, and its only write is notes.
//   - STRAY class: unchanged criteria (recent, unstamped,
//     midnight-due, home list). The act is now one notes append:
//     a marker line "DateHeal: <true date> · marked <today>"
//     (the Counter's own date text format), the true date being
//     the item's live due date. No CMT stamp is written — the
//     stamp is the heal step's completion paperwork in
//     Shortcuts — so a rollback to v4.10 still sees an ordinary
//     unstamped candidate. The marker token never contains the
//     stamp text.
//   - DDC class: the witnesses are unchanged (the Counter footer
//     against the stamp's DDC figure); the verdicts change act:
//       S1 (live date != footer date) -> MARK (true date = live).
//       S2's shape (dates in step, stamp figure != footer figure)
//         is no longer a heal: under the split it is the benign
//         residue of a completed heal + ledger, and the act is
//         SYNC — a notes-only write setting the stamp's figure
//         to the footer's. (v4.9/v4.10 rebuilt here.)
//       BASELINE is unchanged (no stamp or a plain stamp, dates
//         in step): the figure is recorded, arming the sync.
//       SETTLED is RETIRED: with no rebuild there is nothing for
//         a repeated verdict to churn; an unledgered change whose
//         heal already landed is simply re-marked and re-shuffled
//         (net-zero, idempotent) until an open's Counter ledgers.
//   - CARRIED OVER: an item already carrying a marker — from an
//     earlier open whose chain died before the heal finished —
//     is counted on its own log line (aged when its marked date
//     is an earlier day) and left exactly as found: markers
//     never stack, and the sensor cannot tell a fresh candidate
//     from a death's leftover, which is the point (a death may
//     move completion in time, never in content, and never in
//     the next clean run's behaviour — the owner's principles,
//     2026-11-07).
//   - The heal step itself (Shortcuts, inside Update To Do List
//     after this script): finds marked items (Notes contains
//     "DateHeal:" + Is Completed = No, NO List filter — the
//     probe laws), flags each item ON before any date write
//     (the flag is the owner's visible "date unverified" sign; he
//     never uses flags), shuffles or repairs, and its single
//     completion edit removes the marker, adds the CMT stamp if
//     missing, and clears the flag in the same save. A verify
//     block near the chain's tail (before the Counter) repeats
//     the find and finishes anything the heal step missed.
// Everything else is carried from v4.10: the snapshot and its
// accounting discipline (every candidate ends counted or
// named), the scoped re-fetches, the chain markers, and the
// phased run log. Known limit, unchanged from v4.9: an item
// infected before its first baseline reads quiet — baselining
// and figure-sync record the state they find.
//
//// v5.0 note: this script creates no copies, so the old rebuild
// caveat (recurrence rules, alarms, flags, subtasks and location
// not carried by a copy) no longer applies to anything it does.
// Healing happens in place, in Shortcuts, which edits only the
// due date, the notes and the flag of the very same reminder.
//
// v5.1 (2026-11-19): THE DDC CLASS SCANS TO DO. The Nov 18
// Pickup/Fog Light residue proved the v4.9 homecoming catch has
// a hole: an item edited while filed in To Do is ledgered by
// the Counter there (the Counter works in To Do; this sensor
// never scanned it), so by the time the item comes home its
// footer already matches the live date and its stamp figure is
// in step — every witness reads quiet while the item sits
// timed at midnight. The witnesses were never wrong; they were
// read too late. v5.1 closes the window at the sensor: the
// snapshot now puts To Do items through the SAME DDC routing
// as home-list items (Parent/#recurring stamp or this script's
// stamp -> ddcDecide), so an unledgered due-date write is
// marked at the first open after it lands, before the Counter's
// pass in that same open can ledger it. The heal step's Find
// has no List filter and heals marked items in place in To Do
// (proven in production 2026-11-18), so a To Do mark completes
// inside the same open like any other.
//   - The STRAY class is untouched: it still never scans To Do.
//     A To Do item that does not route to the DDC class is
//     counted left alone, exactly as an unscanned one was.
//   - No new population is taxed: the routing is unchanged, so
//     the items caught in To Do are the same system items that
//     would be caught the moment they came home — the catch
//     simply happens one ledger earlier. Unstamped items (the
//     standing the owner-born population) still never route; a
//     bridge edit to one is covered by the marker Muse writes
//     in the same pass as the edit (standing rule, 2026-11-18),
//     not by this class.
//   - The DDC loop's escapee rule narrows to match: a candidate
//     found in To Do is left alone only when its home list is
//     not To Do (the mid-run sweep case, unchanged). A To Do
//     candidate is re-fetched in To Do only, so one hand-moved
//     home mid-run reads "gone" and is caught at home by the
//     next run — a cosmetic limit, never a wrong write.
// Everything else is v5.0 entire: the stray class, the verdicts,
// the accounting discipline, the phased run log.
//
// v5.3 (2026-11-21): TEST MARKERS — the sensor dispatches a
// state test. The Nov 20 flag probes proved a Shortcuts state
// test exists for the one thing the witnesses cannot read: an
// item's component state (the flag-off setter lands only on
// timed items; flag-on lands on both). The witnesses see
// changes, so an item infected before its first baseline is
// armed, not healed, and no witness ever fires on it. v5.2
// added the DateTest marker family, dispatching the
// chain's test block (seated in Update To Do List after
// the transfer engine) to read that state directly. ONE form, the heal
// marker's own: "DateTest: <live date> · marked <date>",
// written at every dispatch —
//   - FIRST ENCOUNTER (the deferred and baseline verdicts —
//     the sensor's first record of the item);
//   - S1 (the mark verdict);
//   - STRAY.
// The date in the line is the item's live date at marking,
// frozen as the test block's restore target — the heal
// marker's convention, and load-bearing: the test's cleanup
// branch moves a date-only item +1 day to unflag it, and a
// chain death inside that excursion must still restore the
// ORIGINAL date on a later open, which only a frozen target
// can promise. A test-marked item reads CARRIED to this
// sensor (ddcDecide checks both marker families before any
// other verdict), so its frozen date is never overwritten
// by an S1 re-mark while its test is pending — the heal
// marker's own protection, extended. The price is the heal
// marker's too: a due-date write on a test-marked item is
// not witnessed until the test completes, and the window is
// the marking open itself.
// v5.3 is v5.2 with the heal's dispatch REMOVED — the owner's
// call (2026-11-21): no soak; the new build ships in its
// final form. This sensor writes NO DateHeal marker,
// anywhere: the stray and S1 writes are the test marker
// alone, in the same single notes write v5.2 used for the
// pair, and every other behaviour — verdicts, stamp,
// accounting — is v5.2's unchanged. The read side still
// honours a standing DateHeal marker as carried (ddcDecide
// checks both families before any other verdict), so a
// legacy marked item is never re-marked or re-baselined;
// but nothing in the new chain consumes a heal marker, so
// the install gate is a board verified free of DateHeal
// markers, and any that ever appears is named in this
// run's log under "DateHeal markers carried over" — loud,
// never silent. The withMarker helper stands in the file
// unused, and the heal blocks stay in the library build:
// the heal is unseated, not deleted, and rolling back is
// pasting v5.2 (or v5.1) back and name-swapping the
// pre-build chain. The test block removes an item's
// DateTest line only when the item is finished, so a
// chain death leaves the marker standing as the next
// open's work queue. Test markers never stack.
//
// Run as the first step of the 'Update To Do List' shortcut, or
// manually in the Scriptable app.

const RECENT_DAYS = 2;
const SKIP_LISTS = ["To Do"];
const STAMP = "ClearMidnightTimes: date-only";
const MARKER = "DateHeal:";
const MARKED_SEP = " · marked ";
const TESTMARKER = "DateTest:";

let synced = [];
let baselined = [];
let carriedOver = [];
let testMarked = [];
let testCarried = 0;
let testCarriedOver = [];
let ddcQuiet = 0;
let ddcDeferred = 0;
let leftInToDo = [];
let leftAlone = 0;
let skippedSystem = 0;
let skippedClean = 0;
let errors = [];

// The run's report lines, collected as they are printed so the end
// of the run can persist them to a file (see writeRunLog below).
const runLog = [];

// Every report line goes through logLine(): it prints exactly as
// console.log did, and also collects the line for the file.
function logLine(s) {
  console.log(s);
  runLog.push(s);
}

// ---------- The heal marker (v5.0) ----------
// The marker line the sensor appends to a candidate's notes:
//   DateHeal: Nov 8, 2026 · marked Nov 7, 2026
// The first date is the item's TRUE date — the date the
// Shortcuts heal step must restore (in the Counter's own text
// format, so the heal step's Detect Dates reads it the way the
// Counter reads its footer). The second is the day the marker
// was written, so a later run can tell a carried-over marker
// from an aged one with no state outside the reminder. The
// token never contains the CMT stamp text, so v4.10 (the
// rollback) never mistakes a marked item for a stamped one.

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// A Date as the Counter writes it: "Nov 8, 2026".
function fmtCounterDate(date) {
  return `${MONTH_NAMES[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
}

// One marker-date fragment ("Nov 8, 2026") as a comparable key,
// or null when the text is not a readable date.
function markerDateKey(text) {
  const m = (text || "").match(/^([A-Za-z]{3})\s+(\d{1,2}),\s*(\d{4})$/);
  if (!m || !(m[1] in MONTH_INDEX)) return null;
  return `${m[3]}-${MONTH_INDEX[m[1]]}-${m[2]}`;
}

// The marker in a reminder's notes: { present, trueKey,
// markedKey }. markedKey is null for a marker without a readable
// marked date (a hand-written or damaged line) — such a marker
// still counts as present: the heal step is owed either way.
function markerInfo(notes) {
  const m = (notes || "").match(/^DateHeal:\s*([A-Za-z]{3}\s+\d{1,2},\s*\d{4})(?:\s*·\s*marked\s+([A-Za-z]{3}\s+\d{1,2},\s*\d{4}))?\s*$/m);
  if (!m) return { present: false, trueKey: null, markedKey: null };
  return {
    present: true,
    trueKey: markerDateKey(m[1]),
    markedKey: m[2] === undefined ? null : markerDateKey(m[2]),
  };
}

// Notes with the marker line added. The caller has already
// verified no marker is present (markers never stack). The
// line goes where the system's own lines live: immediately
// BEFORE the ---- footer when the item has one, otherwise at
// the end of the notes. The placement is load-bearing — the
// Counter rebuilds an item's notes on every pass from the
// region above the footer plus the footer itself, so a line
// below the footer would be dropped by its next rebuild.
function withMarker(notes, trueDate, markedDate) {
  const line = `${MARKER} ${fmtCounterDate(trueDate)}${MARKED_SEP}${fmtCounterDate(markedDate)}`;
  const footerAt = notes.indexOf("\n----");
  if (footerAt >= 0) {
    return notes.slice(0, footerAt) + "\n" + line + notes.slice(footerAt);
  }
  return notes ? notes + "\n" + line : line;
}

// ---------- The test marker (v5.2) ----------
// The second marker family: DateTest. One line, one form —
//   "DateTest: Nov 20, 2026 · marked Nov 20, 2026"
// — placed exactly where the heal marker goes: immediately
// BEFORE the ---- footer when the item has one, otherwise at
// the end of the notes (the Counter rebuilds an item's notes
// from the region above the footer, so a line below it would
// be dropped by the next rebuild). The first date is the
// item's live date at marking, frozen as the test block's
// restore target; the second is the day the marker was
// written. The test block removes the line only when the
// item is finished; a surviving line is the next open's
// work queue.

function testMarkerInfo(notes) {
  const m = (notes || "").match(/^DateTest:\s*([A-Za-z]{3}\s+\d{1,2},\s*\d{4})(?:\s*·\s*marked\s+([A-Za-z]{3}\s+\d{1,2},\s*\d{4}))?\s*$/m);
  if (!m) return { present: false, trueKey: null, markedKey: null };
  return {
    present: true,
    trueKey: markerDateKey(m[1]),
    markedKey: m[2] === undefined ? null : markerDateKey(m[2]),
  };
}

// Notes with every DateTest line removed. The writer strips
// first so markers never stack: a fresh dispatch on an
// already-marked item (an overlapping execution's race)
// replaces the standing line.
function withoutTestMarker(notes) {
  return (notes || "").replace(/^DateTest:.*\n?/gm, "");
}

// Notes with the test line added, any existing test line
// removed first. Placement follows withMarker (see its
// comment for why the placement is load-bearing).
function withTestMarker(notes, trueDate, markedDate) {
  const line = `${TESTMARKER} ${fmtCounterDate(trueDate)}${MARKED_SEP}${fmtCounterDate(markedDate)}`;
  const base = withoutTestMarker(notes);
  const footerAt = base.indexOf("\n----");
  if (footerAt >= 0) {
    return base.slice(0, footerAt) + "\n" + line + base.slice(footerAt);
  }
  return base ? base + "\n" + line : line;
}

// ---------- The DDC sensor (v4.9 witnesses, v5.0 verdicts) ----------
// Reads the two witnesses every system item already carries in
// its own notes: the Counter's footer (the ledger of due-date
// changes) and this script's stamp (the ledger of the last
// clean). No flag is read anywhere in this version.

function stampLine(ddc) {
  return ddc === null || ddc === undefined ? STAMP : `${STAMP} · DDC=${ddc}`;
}

const MONTH_INDEX = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

// The counter footer's two figures, or null when the item has
// no readable footer (the Counter has not reached it yet).
function parseFooter(notes) {
  const lm = (notes || "").match(/Last Due Date:\s*([A-Za-z]{3})\s+(\d{1,2}),\s*(\d{4})/);
  const cm = (notes || "").match(/Due Date Changes:\s*(\d+)/);
  if (!lm || !cm || !(lm[1] in MONTH_INDEX)) return null;
  return {
    lastDueKey: `${lm[3]}-${MONTH_INDEX[lm[1]]}-${lm[2]}`,
    ddc: parseInt(cm[1], 10),
  };
}

// A comparable key for a Date's LOCAL calendar day — the one
// part of a due date Scriptable reads reliably.
function dueKeyOf(date) {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

// The stamp's recorded DDC: { present, ddc } — ddc is null for
// a pre-v4.9 plain stamp.
function stampInfo(notes) {
  const m = (notes || "").match(/^ClearMidnightTimes: date-only(?: · DDC=(\d+))?\s*$/m);
  if (!m) return { present: false, ddc: null };
  return { present: true, ddc: m[1] === undefined ? null : parseInt(m[1], 10) };
}

// Notes with the stamp line set to the given DDC: an existing
// stamp line is replaced in place; otherwise the line is
// inserted before the ---- footer, or appended.
function withDDCStamp(notes, ddc) {
  const line = stampLine(ddc);
  if (/^ClearMidnightTimes: date-only.*$/m.test(notes)) {
    return notes.replace(/^ClearMidnightTimes: date-only.*$/m, line);
  }
  const footerAt = notes.indexOf("\n----");
  if (footerAt >= 0) {
    return notes.slice(0, footerAt) + "\n" + line + notes.slice(footerAt);
  }
  return notes ? notes + "\n" + line : line;
}

// The per-item verdict, from the item's own notes and due date.
// Pure — the callers keep the counters.
//   carried:  a marker is already on the item — a heal marker
//             (work queued for the heal step) or, v5.2, a test
//             marker (work queued for the test block, its
//             restore date frozen in the line) — left by an
//             earlier open whose chain died (or by this run's
//             own earlier pass). Counted, never re-marked,
//             never written by this pass.
//   mark:     S1 — the live due DATE differs from the footer's
//             Last Due Date: a due-date write landed since the
//             Counter's last pass. The heal step will shuffle
//             the item clean at its live date.
//   sync:     dates in step, but the stamp's DDC figure differs
//             from the footer's — the benign residue of a
//             completed heal + ledger (v4.9/v4.10 healed here;
//             the split only re-records the figure).
//   baseline: no stamp yet, or a pre-DDC (plain) stamp, with the
//             dates in step: record the footer's current DDC,
//             arming the sync for the future. (v5.2: the test
//             marker lands in the same write — the baseline
//             is a first encounter.)
//   quiet:    stamped, ledgered, in step — nothing to do.
//   deferred: no footer yet — nothing can be read or armed by
//             the witnesses. (v5.2: the loop still works the
//             item — it writes the test marker, so the chain's
//             test block reads the item's state at this
//             first encounter.)
function ddcDecide(r, notes) {
  const marker = markerInfo(notes);
  if (marker.present) {
    return {
      action: "carried",
      family: "heal",
      aged: marker.markedKey !== null && marker.markedKey !== dueKeyOf(new Date()),
    };
  }
  const test = testMarkerInfo(notes);
  if (test.present) {
    return {
      action: "carried",
      family: "test",
      aged: test.markedKey !== null && test.markedKey !== dueKeyOf(new Date()),
    };
  }
  const footer = parseFooter(notes);
  if (!footer) return { action: "deferred" };
  const stamp = stampInfo(notes);
  if (footer.lastDueKey !== dueKeyOf(r.dueDate)) {
    return { action: "mark", reason: "S1" };
  }
  if (!stamp.present || stamp.ddc === null) {
    return { action: "baseline", newDDC: footer.ddc };
  }
  if (stamp.ddc !== footer.ddc) {
    return { action: "sync", newDDC: footer.ddc };
  }
  return { action: "quiet" };
}

// Scan-side bookkeeping for one DDC-eligible item: a mark,
// sync, baseline or deferred verdict joins the DDC snapshot
// (v5.2: deferred items are worked so their first-encounter
// test marker can be written); carried is
// recorded where it stands (it is the test block's queue, not
// this run's work); quiet and deferred are counted where they
// stand. Only the snapshot is this run's work — the accounting
// discipline covers it, and the counters cover the rest.
function considerDDC(r, notes, cal) {
  const dec = ddcDecide(r, notes);
  if (dec.action === "mark" || dec.action === "sync" || dec.action === "baseline" || dec.action === "deferred") {
    if (dec.action === "deferred") ddcDeferred++;
    ddcSnapshot.push({ title: r.title, cal, identifier: r.identifier, outcome: null });
  } else if (dec.action === "carried") {
    if (dec.family === "test") {
      testCarriedOver.push({ title: r.title, cal: cal.title, aged: dec.aged });
    } else {
      carriedOver.push({ title: r.title, cal: cal.title, aged: dec.aged });
    }
  } else if (dec.action === "quiet") {
    ddcQuiet++;
  } else {
    ddcDeferred++;
  }
}


chainMark("ClearMidnightTimes", "START");

const now = Date.now();
const windowMs = RECENT_DAYS * 24 * 60 * 60 * 1000;

const calendars = await Calendar.forReminders();

const todoList = calendars.find(cal => cal.title === "To Do") || null;

// The two lists an item this script works on can ever sit in:
// its home list, or To Do if the sweep moved it (v4.6.7).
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

// The sensor's only write (v5.0): replace one live reminder's
// notes and save it — the same write the baseline verdict has
// always made. Returns "written", or "failed" with the error
// recorded against the item's label.
async function applyNotesWrite(r, newNotes, label) {
  try {
    r.notes = newNotes;
    await r.save();
    return "written";
  } catch (e) {
    errors.push(`${label}: notes write failed: ${e}`);
    return "failed";
  }
}

// Appends this run's collected report to Downloads/
// ClearMidnightTimesLog.txt in Scriptable's iCloud documents — the
// same folder and read-modify-write pattern as ChainMarkers.txt.
// Wrapped end to end: a log-write failure must never break the
// cleanup it only records.
let logFlushedCount = 0;
let logHeaderWritten = false;

function runLogStamp() {
  const now = new Date();
  const pad = n => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

// Append whatever runLog lines have not been flushed yet to
// Downloads/ClearMidnightTimesLog.txt, writing the run header on
// the first flush. Called after the snapshot, after the main
// loop, and at the end of the run: a run killed mid-flight keeps
// everything up to its last flush (see the v4.6.4 changelog).
// Same folder and read-modify-write pattern as ChainMarkers.txt.
// Wrapped end to end: a log-write failure must never break the
// cleanup it only records.
function flushRunLog() {
  try {
    const fresh = runLog.slice(logFlushedCount);
    if (!fresh.length && logHeaderWritten) return;
    const fm = FileManager.iCloud();
    const dir = fm.joinPath(fm.documentsDirectory(), "Downloads");
    if (!fm.fileExists(dir)) fm.createDirectory(dir, true);
    const path = fm.joinPath(dir, "ClearMidnightTimesLog.txt");
    let chunk = "";
    if (!logHeaderWritten) chunk += `\n===== ClearMidnightTimes run — ${runLogStamp()} =====\n`;
    chunk += fresh.join("\n") + "\n";
    const prior = fm.fileExists(path) ? fm.readString(path) : "";
    fm.writeString(path, prior + chunk);
    logHeaderWritten = true;
    logFlushedCount = runLog.length;
  } catch (e) {
    console.log(`Run log write failed: ${e}`);
  }
}

// ---------- Chain markers (added 2026-11-03, v4.7) ----------
// Appends one timestamped line per stage to Downloads/
// ChainMarkers.txt — the same file, format and read-modify-write
// pattern as the other chains' chainMark() (2026-10-29), so this
// script's runs appear in the twice-daily marker emails and the
// monitor can see a run that died before its END. Writes are
// read-modify-write (FileManager has no append) and every call is
// wrapped: a marker failure must never break the run it only
// observes.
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

// SNAPSHOT — the first action of the run. One pass over the
// parent lists collecting BOTH candidate classes. Only each
// candidate's title, home list and identifier are recorded
// (the object itself is dropped — v4.6.6); the loops re-fetch
// by identifier, because identifiers change on rebuild and a
// stale object is never rebuilt from.
//   Stray class: the usual match criteria (v4.1–v4.3).
//   DDC class (v4.9): system items — Parent/#recurring-stamped
//   or CMT-stamped — whose footer/stamp state machine returns
//   a heal or baseline verdict (see ddcDecide). To Do is
//   scanned by the DDC class only (v5.1); the stray class
//   never scans it.
const snapshot = [];
const ddcSnapshot = [];

for (const cal of calendars) {
  // v5.1: To Do is scanned for the DDC class only. The stray
  // class still never scans it — the gate below the DDC
  // routings keeps every unrouted To Do item out of the stray
  // path.
  const isToDo = SKIP_LISTS.includes(cal.title);

  let reminders;
  try {
    reminders = await Reminder.allIncomplete([cal]);
  } catch (e) {
    logLine(`Could not read list '${cal.title}': ${e}`);
    continue;
  }

  for (const r of reminders) {
    if (!r.dueDate) { leftAlone++; continue; }
    const d = r.dueDate;
    const isMidnight =
      d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0;
    if (!isMidnight) { leftAlone++; continue; }

    const notes = r.notes ? r.notes : "";

    // The adaptive system's own copies carry its stamps; they are born
    // inside Scriptable and are already date-only. The stray class
    // never rebuilds them — but the DDC pass (v4.9) reads exactly
    // these items, since a bridge due-date write is the one thing
    // that can infect them.
    if (notes.includes("Parent:") || notes.includes("#recurring")) {
      skippedSystem++;
      considerDDC(r, notes, cal);
      continue;
    }

    // A copy this script already rebuilt carries the stamp in its own
    // notes. It is already date-only — rebuilding it again would just
    // delete it and stack another copy in Recently Deleted. The DDC
    // pass reads these too: a re-infected one is S1/S2's exact prey,
    // and a plain-stamped one gets its DDC figure armed.
    if (notes.includes(STAMP)) {
      skippedClean++;
      considerDDC(r, notes, cal);
      continue;
    }

    // v5.1: an unrouted To Do item goes no further. The stray
    // class never scans To Do (v4.1) — a filed item is the
    // transfer engine's, and this pass leaves it exactly as
    // found, counted with the left-alone.
    if (isToDo) {
      leftAlone++;
      continue;
    }

    // Already carrying a heal marker (v5.0): work queued for the
    // heal step, whether an earlier open's chain or this run's own
    // DDC pass left it. Counted as carried over and left exactly
    // as found — never re-marked, so markers never stack.
    const strayMarker = markerInfo(notes);
    if (strayMarker.present) {
      carriedOver.push({ title: r.title, cal: cal.title, aged: strayMarker.markedKey !== null && strayMarker.markedKey !== dueKeyOf(new Date()) });
      continue;
    }

    // Already carrying a test marker (v5.2): the test block's
    // queue, left by an earlier open whose chain died before
    // the block ran. Counted and left exactly as found — the
    // test block's Find picks it up this open.
    if (testMarkerInfo(notes).present) {
      testCarried++;
      continue;
    }

    // Midnight and unstamped, but not recent: either genuinely
    // date-only or a stray outside the window — leave it. Scriptable
    // cannot tell the two apart, and marking the standing set every
    // run is worse than the stray.
    if (!r.creationDate || now - r.creationDate.getTime() > windowMs) {
      leftAlone++;
      continue;
    }

    snapshot.push({ title: r.title, cal, identifier: r.identifier, outcome: null });
  }
}

chainMark("ClearMidnightTimes", `SNAPSHOT n=${snapshot.length + ddcSnapshot.length}`);
flushRunLog(); // phase 1: header + snapshot context is durable from here

// MAIN LOOP — process the snapshot candidates, grouped by home list
// (the snapshot is already in calendar order). Each candidate is
// re-fetched by identifier first: what the snapshot saw may already
// have moved or vanished, and a stale object is never acted on.
// Every candidate leaves the loop with an outcome (v4.7 — there
// is no audit pass behind this one; see the header note).
//   v5.0: the loop's only write is the marker — one notes append
//   on the live item. Nothing is created, nothing is deleted,
//   and the identifier never changes; the Shortcuts heal step
//   later in this same open does the curing.
for (const c of snapshot) {
  let fresh = null;
  let fetchFailed = false;

  try {
    fresh = await findReminderByIdentifier(c.identifier, scopeFor(c.cal));
  } catch (e) {
    fetchFailed = true;
  }

  if (fetchFailed) {
    // No second pass reconciles this one (v4.7): it is logged and
    // left unmarked in its home list, where the next run's
    // snapshot finds it again — the next run is the next
    // Reminders open, minutes away.
    errors.push(`${c.title} (${c.cal.title}): re-fetch failed — left for the next run`);
    c.outcome = "unprocessed";
    continue;
  }

  if (!fresh) {
    c.outcome = "gone";
    continue;
  }

  if (fresh.calendar.title === "To Do") {
    // Already swept into To Do before its turn (only an
    // overlapping second Update To Do List execution can do that
    // now — the transfer inside THIS execution runs after the
    // script). To Do is out of scope: counted and left alone
    // (v4.7; see the header note).
    leftInToDo.push(`${c.title} (${c.cal.title})`);
    c.outcome = "in-todo";
    continue;
  }

  // Re-derive the stray's state from the fresh object before
  // writing: an overlapping execution may have marked it since
  // the snapshot, or it may have gained the system's stamps —
  // either way it is no longer this loop's to write.
  const strayNotes = fresh.notes ? fresh.notes : "";
  if (markerInfo(strayNotes).present || testMarkerInfo(strayNotes).present || strayNotes.includes("Parent:") || strayNotes.includes("#recurring") || strayNotes.includes(STAMP)) {
    c.outcome = "changed";
    continue;
  }

  const strayResult = await applyNotesWrite(fresh, withTestMarker(strayNotes, fresh.dueDate, new Date()), `${c.title} (${c.cal.title})`);
  if (strayResult === "written") {
    testMarked.push(`${c.title} (${c.cal.title}) — stray: recent, unstamped, due at midnight — test marker written`);
    c.outcome = "marked";
  } else {
    c.outcome = "failed";
  }
}

// DDC LOOP (v4.9 sensor, v5.0 verdicts) — the mark, sync and
// baseline candidates, worked the same way as the stray loop:
// each is re-fetched by identifier first and a stale object is
// never acted on. The verdict is RE-DERIVED from the fresh
// object — state may have moved since the snapshot (an item
// whose heal landed meanwhile reads carried, not mark).
//   mark:     append the test marker (frozen date = the live date).
//   sync:     set the stamp's DDC figure to the footer's.
//   baseline: record the stamp's DDC figure.
// Every write is notes-only, on the live item.
for (const c of ddcSnapshot) {
  let fresh = null;
  let fetchFailed = false;

  try {
    fresh = await findReminderByIdentifier(c.identifier, scopeFor(c.cal));
  } catch (e) {
    fetchFailed = true;
  }

  if (fetchFailed) {
    errors.push(`${c.title} (${c.cal.title}): DDC re-fetch failed — left for the next run`);
    c.outcome = "unprocessed";
    continue;
  }

  if (!fresh) {
    c.outcome = "gone";
    continue;
  }

  const here = fresh.calendar.title;
  if (here === "To Do" && c.cal.title !== "To Do") {
    // Swept into To Do before its turn (only an overlapping
    // Update To Do List execution does that): out of scope,
    // counted with the stray loop's escapees and left alone.
    // A candidate whose home IS To Do (v5.1) is not an
    // escapee — it is worked where it sits, below.
    leftInToDo.push(`${c.title} (${c.cal.title})`);
    c.outcome = "in-todo";
    continue;
  }

  if (here !== c.cal.title) {
    // Moved to a third list mid-run (only a hand move does
    // that): outside the pass's scope, counted and left alone.
    errors.push(`${c.title}: found in '${here}' at DDC time — left alone`);
    c.outcome = "moved-elsewhere";
    continue;
  }

  const freshNotes = fresh.notes ? fresh.notes : "";
  const dec = ddcDecide(fresh, freshNotes);

  if (dec.action === "quiet") {
    c.outcome = "became-quiet";
    continue;
  }

  if (dec.action === "deferred") {
    // v5.2: first encounter — no footer yet, so no witness
    // can ever have read this item. Write the test marker
    // (unless one already stands) so the test block later
    // in this same open reads the item's state directly.
    if (testMarkerInfo(freshNotes).present) {
      c.outcome = "test-carried";
      continue;
    }
    const defResult = await applyNotesWrite(fresh, withTestMarker(freshNotes, fresh.dueDate, new Date()), `${c.title} (${c.cal.title})`);
    if (defResult === "written") {
      testMarked.push(`${c.title} (${c.cal.title}) — first encounter (no footer): test marker written`);
      c.outcome = "test-marked";
    } else {
      c.outcome = "failed";
    }
    continue;
  }

  if (dec.action === "carried") {
    c.outcome = "became-carried";
    continue;
  }

  if (dec.action === "mark") {
    const markResult = await applyNotesWrite(fresh, withTestMarker(freshNotes, fresh.dueDate, new Date()), `${c.title} (${c.cal.title})`);
    if (markResult === "written") {
      testMarked.push(`${c.title} (${c.cal.title}) — S1: the live due date differs from the counter footer's Last Due Date — a due-date write landed since the Counter's last pass — test marker written`);
      c.outcome = "marked";
    } else {
      c.outcome = "failed";
    }
    continue;
  }

  if (dec.action === "sync") {
    const syncResult = await applyNotesWrite(fresh, withDDCStamp(freshNotes, dec.newDDC), `${c.title} (${c.cal.title})`);
    if (syncResult === "written") {
      synced.push(`${c.title} (${c.cal.title}) — stamp set to the footer's DDC=${dec.newDDC}`);
      c.outcome = "synced";
    } else {
      c.outcome = "failed";
    }
    continue;
  }

  // baseline (v5.2: the first stamp and the test marker
  // land in the same write — the baseline is the item's
  // first witnessed record, and the test verdict belongs
  // to the same encounter)
  let baseNotes = withDDCStamp(freshNotes, dec.newDDC);
  const baseTest = !testMarkerInfo(freshNotes).present;
  if (baseTest) baseNotes = withTestMarker(baseNotes, fresh.dueDate, new Date());
  const baseResult = await applyNotesWrite(fresh, baseNotes, `${c.title} (${c.cal.title})`);
  if (baseResult === "written") {
    baselined.push(`${c.title} (${c.cal.title}) — DDC=${dec.newDDC} recorded`);
    if (baseTest) testMarked.push(`${c.title} (${c.cal.title}) — baseline: test marker written with the first stamp`);
    c.outcome = "baselined";
  } else {
    c.outcome = "failed";
  }
}

logLine(`Main loop complete: ${snapshot.length} stray candidate(s), ${ddcSnapshot.length} DDC candidate(s) processed.`);
chainMark("ClearMidnightTimes", "LOOPDONE");
flushRunLog(); // phase 2: the main loop's outcomes are durable from here

// ACCOUNTING — every snapshot candidate ends in a known state:
// the outcome tallies below are derived from the loops' recorded
// outcomes, and any candidate without one is named here as
// unaccounted for (v4.7 — the audit's certainty, kept in cheap
// form; see the header note).
const markedCount = snapshot.filter(c => c.outcome === "marked").length;
const strayGoneCount = snapshot.filter(c => c.outcome === "gone").length;
const strayInToDoCount = snapshot.filter(c => c.outcome === "in-todo").length;
const strayChangedCount = snapshot.filter(c => c.outcome === "changed").length;
const strayFailedCount = snapshot.filter(c => c.outcome === "failed").length;
const strayUnprocessedCount = snapshot.filter(c => c.outcome === "unprocessed").length;
const unaccounted = snapshot.filter(c => !c.outcome);

if (unaccounted.length) {
  errors.push(`UNACCOUNTED candidate(s): ${unaccounted.map(c => c.title).join(", ")}`);
}

// The DDC class accounts separately, under the same discipline:
// every DDC candidate ends in a counted outcome or is named.
const ddcMarkedCount = ddcSnapshot.filter(c => c.outcome === "marked").length;
const ddcSyncedCount = ddcSnapshot.filter(c => c.outcome === "synced").length;
const ddcBaselinedCount = ddcSnapshot.filter(c => c.outcome === "baselined").length;
const ddcGoneCount = ddcSnapshot.filter(c => c.outcome === "gone").length;
const ddcInToDoCount = ddcSnapshot.filter(c => c.outcome === "in-todo").length;
const ddcMovedCount = ddcSnapshot.filter(c => c.outcome === "moved-elsewhere").length;
const ddcChangedCount = ddcSnapshot.filter(c => c.outcome === "became-quiet" || c.outcome === "became-carried" || c.outcome === "test-carried").length;
const ddcTestMarkedCount = ddcSnapshot.filter(c => c.outcome === "test-marked").length;
const ddcFailedCount = ddcSnapshot.filter(c => c.outcome === "failed").length;
const ddcUnprocessedCount = ddcSnapshot.filter(c => c.outcome === "unprocessed").length;
const ddcUnaccounted = ddcSnapshot.filter(c => !c.outcome);

if (ddcUnaccounted.length) {
  errors.push(`UNACCOUNTED DDC candidate(s): ${ddcUnaccounted.map(c => c.title).join(", ")}`);
}

if (synced.length) {
  logLine(`Figure-synced ${synced.length} reminder(s) (stamp DDC set to the counter footer's; no heal needed):`);
  synced.forEach(t => logLine(`  - ${t}`));
}
if (baselined.length) {
  logLine(`Baselined ${baselined.length} reminder(s) (DDC stamp recorded; no heal):`);
  baselined.forEach(t => logLine(`  - ${t}`));
}
if (testMarked.length) {
  logLine(`Test-marked ${testMarked.length} reminder(s) for the chain test block (DateTest marker written; the test runs later in this same open):`);
  testMarked.forEach(t => logLine(`  - ${t}`));
}
if (testCarried) {
  logLine(`DateTest markers carried over (left for the test block): ${testCarried}`);
}
if (testCarriedOver.length) {
  const agedTestCount = testCarriedOver.filter(c => c.aged).length;
  logLine(`DateTest markers carried over: ${testCarriedOver.length} (${agedTestCount} aged — marked on an earlier day):`);
  testCarriedOver.forEach(c => logLine(`  - ${c.title} (${c.cal})${c.aged ? " — AGED" : ""}`));
}
if (carriedOver.length) {
  const agedCount = carriedOver.filter(c => c.aged).length;
  logLine(`DateHeal markers carried over: ${carriedOver.length} (${agedCount} aged — marked on an earlier day):`);
  carriedOver.forEach(c => logLine(`  - ${c.title} (${c.cal})${c.aged ? " — AGED" : ""}`));
}
if (leftInToDo.length) {
  logLine(`Already in To Do (left alone) ${leftInToDo.length} reminder(s):`);
  leftInToDo.forEach(t => logLine(`  - ${t}`));
}
logLine(`Snapshot: ${snapshot.length} stray candidate(s) — marked ${markedCount}, gone during run ${strayGoneCount}, already in To Do ${strayInToDoCount}, changed before their turn ${strayChangedCount}, write failed ${strayFailedCount}, unprocessed ${strayUnprocessedCount}`);
logLine(`DDC snapshot: ${ddcSnapshot.length} candidate(s) — marked ${ddcMarkedCount}, figure-synced ${ddcSyncedCount}, baselined ${ddcBaselinedCount}, gone during run ${ddcGoneCount}, already in To Do ${ddcInToDoCount}, moved elsewhere ${ddcMovedCount}, changed before their turn ${ddcChangedCount}, write failed ${ddcFailedCount}, unprocessed ${ddcUnprocessedCount}, test-marked ${ddcTestMarkedCount}`);
logLine(`DDC quiet (stamped, counter in step): ${ddcQuiet}`);
logLine(`DDC deferred (no counter footer yet): ${ddcDeferred}`);
logLine(`Skipped (system-stamped): ${skippedSystem}`);
logLine(`Skipped (already stamped): ${skippedClean}`);
logLine(`Left alone: ${leftAlone}`);
if (errors.length) {
  logLine(`Errors (${errors.length}):`);
  errors.forEach(t => logLine(`  - ${t}`));
}
logLine("Cleanup complete.");
chainMark("ClearMidnightTimes", "END");
flushRunLog(); // final phase

Script.complete();
