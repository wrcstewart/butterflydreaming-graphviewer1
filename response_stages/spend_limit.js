// THE SERVER'S OWN SPENDING LIMIT on the outside AI service (2026-12-23).
//
// The service has a limit of its own, set on its website. This is BD's: the
// server keeps a running total of what its calls have cost this calendar
// month, worked out from what the service says each call used, and stops
// calling when the total reaches the limit. The author set it at $95 a
// month (2026-12-22), under the $100 of credit his account is given.
//
// The total is kept in a small file in the private data folder, so it
// survives a restart. It holds a month, a sum and a count: no text.
//
// FAIL CLOSED. No limit, a limit of 0, or a file that is there but cannot be
// read or understood: no call is allowed. A call is also refused when less
// than RESERVE is left, so one call cannot carry the total past the limit.
//
// createSpend({ file, limit, now })
//   file    path of the total's file.
//   limit   US dollars a calendar month. 0 or less: nothing is allowed.
//   now     optional, () => Date, for tests.
// -> { allowed(), add(dollars), total(), limit }
//   allowed()     true if a call may be made now.
//   add(dollars)  add one call's cost. Returns false if it could not be
//                 written; from then on nothing is allowed until a restart.
//   total()       { month: 'YYYY-MM', dollars, calls }, or null if the file
//                 cannot be read.
'use strict';

const fs   = require('fs');
const path = require('path');

// More than any one judging call can cost (about $0.002 at most).
const RESERVE = 0.01;

function createSpend(opts) {
  const o = opts || {};
  const file = o.file;
  const limit = (typeof o.limit === 'number' && o.limit > 0) ? o.limit : 0;
  const now = o.now || (() => new Date());
  let broken = false;                    // a write failed: the total is no longer known

  function month() { return now().toISOString().slice(0, 7); }

  function total() {
    if (broken || !file) return null;
    const m = month();
    let raw;
    try { raw = fs.readFileSync(file, 'utf8'); }
    catch (err) { return (err && err.code === 'ENOENT') ? { month: m, dollars: 0, calls: 0 } : null; }
    let t;
    try { t = JSON.parse(raw); } catch (_) { return null; }
    if (!t || typeof t.month !== 'string' || typeof t.dollars !== 'number' || !(t.dollars >= 0) ||
        !Number.isInteger(t.calls) || t.calls < 0) return null;
    if (t.month !== m) return { month: m, dollars: 0, calls: 0 };   // a new month starts at nothing
    return { month: t.month, dollars: t.dollars, calls: t.calls };
  }

  function allowed() {
    if (!limit) return false;
    const t = total();
    return !!t && t.dollars + RESERVE <= limit;
  }

  function add(dollars) {
    const t = total();
    if (!t || typeof dollars !== 'number' || !(dollars >= 0)) { broken = true; return false; }
    t.dollars += dollars; t.calls += 1;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(t) + '\n', { mode: 0o600 });
      fs.renameSync(tmp, file);
      return true;
    } catch (_) { broken = true; return false; }
  }

  return { allowed, add, total, limit };
}

module.exports = { createSpend, RESERVE };
