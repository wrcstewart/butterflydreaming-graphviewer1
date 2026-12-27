// HOW LONG WILL AN L-SYSTEM'S OUTPUT BE? Worked out by arithmetic, without
// building the string. One file for the modules (a classic script: it sets
// window.BDLsystem) and for the server (require).
//
// 2026-12-27, at the author's word: "please include a estimator of length of
// the L system outputs and cap the values suitably - that should happen in
// the modules not just at save time." Until this date only the DEPTH was
// capped. Nothing limited the axiom or a rule, and the output grows as
// (rule length) to the power of the depth: one long rule froze the page or
// ran it out of memory before any error could be shown.
//
// THE ARITHMETIC. A one-letter rule replaces every copy of its letter with
// the same string, wherever it stands. So the number of each symbol after a
// pass depends only on the number of each symbol before it: count the
// symbols in the axiom, then for each pass replace every count by the counts
// of what that symbol turns into. That is exact for the grammars these
// modules use, and costs a few hundred additions however long the output.
//
//   estimate(axiom, rules, depth, opts) -> { length, draws }
//     axiom   the starting string.
//     rules   { symbol: replacement }. A rule whose name is not one
//             character is never applied by the modules and is ignored here,
//             EXCEPT a context rule of the lindenmayer library ("A<B>C"),
//             which is counted as a rule for its middle symbol: an
//             over-estimate, which is the safe side.
//     depth   the number of rewriting passes (a whole number, 0 or more).
//     opts.draw        the symbols that draw (default 'F'): `draws` counts them.
//     opts.emptyKeeps  true (default): a rule with an empty replacement
//                      leaves its symbol as it is (the lindenmayer library);
//                      false: it deletes the symbol (the music modules).
//     length  symbols in the finished string. draws: how many of them draw.
//     Both are plain numbers and may be Infinity for an explosive grammar.
//
//   fitDepth(axiom, rules, depth, limits, opts)
//       -> { depth, length, draws, capped, asked, askedLength }
//     The deepest depth, not above the one asked for and not below
//     opts.minDepth (default 1), whose output is inside the limits.
//     limits  { length, draws }: the most symbols, and the most drawing
//             symbols (default LIMITS).
//     depth   what to use. 0 means even the shallowest allowed depth is over
//             the limits: the caller must refuse to draw.
//     capped  true when `depth` is less than `asked`.
//     askedLength  the length the depth asked for would have had.
//
// LIMITS: the default ceiling, chosen so that the fullest seed in BD (the
// eight-F rule, F+F-F-F+F+F+F-F, at depth 5: 524,287 symbols, 262,144 of them
// drawing) still passes at the top of its stepper, with a little room.
(function (root) {
  'use strict';

  const LIMITS = { length: 600000, draws: 300000 };

  function countsOf(str) {
    const c = Object.create(null);
    for (const ch of String(str || '')) c[ch] = (c[ch] || 0) + 1;
    return c;
  }

  // { symbol: counts of its replacement }, one entry per symbol that changes.
  function ruleCounts(rules, emptyKeeps) {
    const out = Object.create(null);
    for (const name of Object.keys(rules || {})) {
      let sym = name;
      if (/[<>]/.test(name)) {
        const m = /^(?:[^<>]*<)?([^<>])(?:>[^<>]*)?$/.exec(name);
        if (!m) continue;
        sym = m[1];
      }
      if (Array.from(sym).length !== 1) continue;
      const rep = String(rules[name] === undefined || rules[name] === null ? '' : rules[name]);
      if (rep === '' && emptyKeeps) continue;
      const c = countsOf(rep);
      // Two rules for one symbol (only possible with context rules): keep the
      // larger count of each symbol, so the estimate cannot fall short.
      if (out[sym]) { for (const k of Object.keys(c)) out[sym][k] = Math.max(out[sym][k] || 0, c[k]); }
      else out[sym] = c;
    }
    return out;
  }

  function total(counts) { let n = 0; for (const k in counts) n += counts[k]; return n; }
  function drawsIn(counts, draw) { let n = 0; for (const ch of draw) n += counts[ch] || 0; return n; }

  function pass(counts, rc) {
    const next = Object.create(null);
    for (const sym in counts) {
      const n = counts[sym];
      const into = rc[sym];
      if (!into) { next[sym] = (next[sym] || 0) + n; continue; }
      for (const k in into) next[k] = (next[k] || 0) + n * into[k];
    }
    return next;
  }

  function estimate(axiom, rules, depth, opts) {
    const o = opts || {};
    const draw = typeof o.draw === 'string' && o.draw ? o.draw : 'F';
    const rc = ruleCounts(rules, o.emptyKeeps !== false);
    let counts = countsOf(axiom);
    const d = Math.max(0, Math.floor(Number(depth) || 0));
    for (let i = 0; i < d; i++) {
      counts = pass(counts, rc);
      if (!Number.isFinite(total(counts))) return { length: Infinity, draws: Infinity };
    }
    return { length: total(counts), draws: drawsIn(counts, draw) };
  }

  function fitDepth(axiom, rules, depth, limits, opts) {
    const lim = limits || LIMITS;
    const o = opts || {};
    const minDepth = Number.isInteger(o.minDepth) ? o.minDepth : 1;
    const asked = Math.max(minDepth, Math.floor(Number(depth) || 0));
    const inside = (e) => e.length <= lim.length && e.draws <= lim.draws;
    const first = estimate(axiom, rules, asked, o);
    let d = asked, e = first;
    while (d > minDepth && !inside(e)) { d -= 1; e = estimate(axiom, rules, d, o); }
    if (!inside(e)) return { depth: 0, length: e.length, draws: e.draws, capped: true, asked, askedLength: first.length };
    return { depth: d, length: e.length, draws: e.draws, capped: d < asked, asked, askedLength: first.length };
  }

  // A long number for a status line: 491527 -> "491,527"; huge -> "more than a trillion".
  function say(n) {
    if (!Number.isFinite(n) || n > 1e12) return 'more than a trillion';
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  const api = { estimate, fitDepth, say, LIMITS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BDLsystem = api;
})(typeof window !== 'undefined' ? window : this);
