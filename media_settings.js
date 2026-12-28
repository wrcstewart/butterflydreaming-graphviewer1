// MEDIA RESPONSES: THE SETTINGS TABLES AND THE CHECK, in one file for the page
// and the server (as response_checks.js is), so the two cannot drift apart.
//
// 2026-12-27. The author's rule: "from now on every media module must have
// ability to save settings ie directives as a new node." A reader who has
// changed a module's settings may send them with a response; the response is
// published as a module node of its own, the words first and the script
// after them.
//
// THE SCRIPT IS REBUILT, NEVER COPIED. check() reads the values out of what
// the reader's page sent and writes a FRESH script from the table below, in
// the table's order. So nothing that is not in the table can survive: no
// unknown line, no stray prose, no odd spacing. This is the whole of the
// screening for settings; they are not reworded and no model reads them.
//
// WHAT A READER MAY CHANGE
//   - a number: a plain number inside its range, rounded to its decimals.
//   - a choice: one of the listed words, exactly.
//   - a colour: #rrggbb, or the words the module itself uses.
//   - a grammar (the L-system): ANY grammar made from the module's fixed set
//     of symbols (the author: "the freedom to invent new grammars (from a
//     fixed set of symbols) is important"), inside the size limits, and
//     short enough when grown (lib/lsystem_estimate.js; a grammar too long
//     at the depth asked for has its depth held, as the module itself does).
// A value that is out of range or malformed can only come from a page that
// has been tampered with; that ONE setting falls back to the parent's value.
// A grammar that breaks the rules is different: the reader wrote it, so the
// settings are refused with a reason and the reader is told.
//
// THE PARENT IS TRUSTED. The node being answered was published by BD (a seed)
// or passed this check (a variation), so its script is read without the
// range checks, and a grammar the same as the parent's is always accepted.
// The module must be the parent's: a variation cannot change what a node is.
//
// WHICH STEPPERS SHOW (the p_ mark on a line) is copied from the parent. A
// reader changes values, not the layout of the controls.
//
//   moduleOf(script)           -> the module id, or null.
//   drifts(script)             -> true if the module's own clock is moving a
//                                 setting (a rate in the table's `clock` map
//                                 is not 0): BD then offers Pause.
//   several(script)            -> true for a collage (more than one module):
//                                 no table yet, so check() turns it away.
//   knows(moduleId)            -> true if there is a table for it.
//   canon(script)              -> { ok, script } the parent's script rebuilt
//                                 in the table's form, unchecked (trusted).
//   check(script, parentScript)
//       -> { ok: true, same, script, changed: [names], notes: [codes] }
//          same     true when nothing differs from the parent once both are
//                   rebuilt: the response is a COMMENT and carries no script.
//          script   the rebuilt script (the parent's own, rebuilt, if same).
//          changed  the settings that differ ('score' for the grammar).
//          notes    'fell_back:<name>' (a bad value took the parent's),
//                   'depth_held' (the grammar was too long at that depth).
//       -> { ok: false, reason } with reason one of REASONS.
//
// NOT HERE YET: the tables for Fractal music, Drone and ABC, and collages.
// knows() says which are in (the Kolams 2026-12-27; Lorenz and Shan Shui
// 2026-12-28).
(function (root) {
  'use strict';

  const LS = (typeof module !== 'undefined' && module.exports)
    ? require('./lib/lsystem_estimate.js') : root.BDLsystem;

  const REASONS = {
    no_module:        'the settings do not name a module',
    parent_no_script: 'the node answered has no settings of its own to compare with',
    unknown_module:   'this module cannot save settings yet',
    wrong_module:     'the settings are for a different module than the node answered',
    too_big:          'the settings are too long',
    no_grammar:       'the grammar has no axiom',
    grammar_symbol:   'the grammar uses a symbol that is not allowed',
    grammar_rule:     'a rule is not one allowed letter, a colon and its replacement',
    grammar_repeat:   'two rules are given for one letter',
    grammar_size:     'the grammar is longer than is allowed',
    grammar_brackets: 'the square brackets in the grammar do not pair up',
    grammar_too_long: 'the grammar grows too long to draw even at its shallowest',
  };
  const SCRIPT_MAX = 6000;                 // characters of script the page may send
  const GRAMMAR = { axiomMax: 64, rulesMax: 6, ruleMax: 48 };

  // n(name, min, max, dp): a number. c(name, list): a choice.
  const n = (name, min, max, dp) => ({ name, kind: 'number', min, max, dp: dp || 0 });
  const c = (name, list) => ({ name, kind: 'choice', list });
  const POW2 = (from, to) => { const a = []; for (let e = from; e <= to; e++) a.push(String(Math.pow(2, e))); return a; };

  // WHAT THE MODULE'S OWN CLOCK MOVES (2026-12-28). A drifting module moves
  // some of its own settings: with angle_drift above 0 the angle on screen is
  // never the stored one. Each table names those settings and the rate that
  // drives each:   clock: { <setting>: <its rate setting> }
  // It is used ONLY by drifts(), which tells BD whether to offer Pause.
  // (For a few hours on 2026-12-28 a response whose only differences were
  // clock-driven was called a comment. The author: "The angle variants are
  // true variations because they can produce very different images"; what
  // is wanted is the reader's commitment to one picture, so BD pauses the
  // module when Respond is pressed and whatever is then on screen in Create
  // is saved. That rule is gone.)

  // The L-system grammar of the two Kolam modules: a %%bd_score block.
  //   turtle   symbols the turtle acts on.   letters  rewriting letters only.
  //   Rule names may be F, f or a rewriting letter.
  const KOLAM_GRAMMAR = { turtle: 'Ff+-[]|', letters: 'XYZAB', names: 'FfXYZAB', depth: 'depth', minDepth: 1 };

  const MODULES = {
    bd_V_Kolam: {
      settings: [
        n('symmetry', 1, 16), n('depth', 1, 5), n('step', 10, 9900, 2), n('angle', 0, 359),
        n('angle_minutes', 0, 59), n('angle_drift', 0, 100),
        c('colour_speed', POW2(-2, 4)), n('weight', 0.5, 5, 1),
        { name: 'stroke', kind: 'colour', words: ['angle'] },
        n('saturation', 0, 100), n('lightness', 0, 100), n('opacity', 0, 1, 2),
        { name: 'background', kind: 'colour', words: ['transparent'] },
      ],
      grammar: KOLAM_GRAMMAR,
      clock: { angle: 'angle_drift', angle_minutes: 'angle_drift' },
    },
    bd_V_Kolam3D: {
      settings: [
        n('symmetry', 1, 16), n('depth', 1, 5), n('step', 0.01, 200, 3), n('stretch', 0, 4, 2),
        n('angle', 0, 359), n('pitch', 0, 359), n('angle_minutes', 0, 59), n('pitch_minutes', 0, 59),
        n('angle_drift', 0, 100), n('pitch_drift', 0, 100),
        n('cam_azimuth', 0, 359), n('cam_elevation', -180, 179),
        n('cam_azimuth_minutes', 0, 59), n('cam_elevation_minutes', 0, 59),
        n('cam_elevation_speed', 0, 60), n('cam_roll', 0, 359), n('cam_roll_speed', -60, 60),
        n('cam_axis', 0, 16), n('cam_distance', 0.02, 2000, 2), n('cam_distance_speed', -5, 5, 2),
        c('colour_speed', POW2(-10, 10)),
        n('saturation', 0, 100), n('lightness', 0, 100), n('opacity', 0, 1, 2),
        { name: 'background', kind: 'colour', words: ['transparent'] },
      ],
      grammar: KOLAM_GRAMMAR,
      clock: { angle: 'angle_drift', angle_minutes: 'angle_drift', pitch: 'pitch_drift', pitch_minutes: 'pitch_drift',
               cam_elevation: 'cam_elevation_speed', cam_elevation_minutes: 'cam_elevation_speed',
               cam_roll: 'cam_roll_speed', cam_distance: 'cam_distance_speed' },
    },
    // LORENZ (2026-12-28). The module's own CONTROLS table, V_Lorenz/visual_module.html.
    // What moves by itself: the TRACE (it grows while speed is above 0; no
    // setting changes, so it is named 'trace' here only to say so) and the
    // azimuth while spin is not 0. A rate left out of a script runs at the
    // module's default (rateDefault), so drifts() must know those.
    // NOTE for a variation: the script holds the constants and the starting
    // point, not how far the trace had got, so a published variation draws
    // the same figure from its start, not the held picture.
    bd_V_LorenzV1: {
      settings: [
        n('sigma', 0.5, 30, 1), n('rho', 0.5, 100, 1), n('beta', 0.1, 8, 3),
        n('x0', -30, 30, 2), n('y0', -30, 30, 2), n('z0', -10, 50, 2),
        n('speed', 0, 30), n('trail', 500, 60000), n('opacity', 0.02, 1, 2),
        c('projection', ['none', 'xy', 'xz', 'both']),
        n('azimuth', 0, 359), n('elevation', -89, 89), n('distance', 20, 250), n('spin', -30, 30),
        n('time_step', 0.001, 0.02, 3), n('axes', 0, 1),
      ],
      clock: { trace: 'speed', azimuth: 'spin' },
      rateDefault: { speed: 6, spin: 0 },
    },
    // SHAN SHUI (2026-12-28). The module's own CONTROLS table, V_ShanShui/visual_module.html.
    // What moves by itself: the place (travel_speed; not a setting, named
    // 'place' here only to say so) and the hour, the moon and the date while
    // minutes_per_second is above 0.
    // NOTE for a variation: the script does not hold how far the traveller
    // had gone, so a published variation starts from the world's beginning.
    bd_V_ShanShuiV1: {
      settings: [
        n('travel_speed', 0, 4, 1), n('smoothing', 0.1, 0.95, 2), n('detail', 2, 9), n('relief', 0.1, 1, 2),
        n('widest_mountain', 1, 12, 1), n('shadow_softness', 1, 8, 1), n('fov', 25, 100), n('look_up', 0, 70),
        n('opacity', 0.05, 1, 2), n('mist', 0, 3, 2), n('time_of_day', 0, 23.95, 2), n('minutes_per_second', 0, 20, 1),
        n('stars', 0, 2.5, 1), c('palette', ['ink', 'inkInv', 'blue', 'blueInv']), n('world_seed', 1, 100),
        n('moon_phase', 0, 29.25, 2), n('direction_of_travel', 0, 359), n('date', 1, 365), n('latitude', -60, 70),
        n('sun_size', 0.3, 3, 1), n('moon_size', 0.3, 3, 1), n('star_size', 0.3, 3, 1),
      ],
      clock: { place: 'travel_speed', time_of_day: 'minutes_per_second', moon_phase: 'minutes_per_second', date: 'minutes_per_second' },
      rateDefault: { travel_speed: 0.2, minutes_per_second: 0 },
    },
  };

  function knows(id) { return Object.prototype.hasOwnProperty.call(MODULES, String(id)); }

  // read(script) -> { module, values: { name: { raw, marked } }, score: string|null }
  // Only directive lines are read. A block ("name [" ... "%%bd_]") is kept
  // whole under its name. The last line of a name wins, as in the modules.
  function read(script) {
    const out = { module: null, values: Object.create(null), score: null };
    const lines = String(script || '').replace(/\r\n?/g, '\n').split('\n');
    for (let i = 0; i < lines.length; i++) {
      const m = /^%%bd_(p_)?([A-Za-z_0-9]+)[ \t]+(.*)$/.exec(lines[i]);
      if (!m) continue;
      const marked = !!m[1], name = m[2], val = m[3].trim();
      if (val === '[') {
        const body = [];
        i += 1;
        while (i < lines.length && lines[i].trim() !== '%%bd_]') { body.push(lines[i]); i += 1; }
        if (name === 'score') out.score = body.join('\n');
        continue;
      }
      if (name === 'module') { if (!out.module) out.module = val.split(/\s+/)[0]; continue; }
      out.values[name] = { raw: val, marked };
    }
    return out;
  }
  function moduleOf(script) { return read(script).module; }

  // A value in the table's form, or null if it is not acceptable.
  //   strict  true: the range and the list are enforced (a reader's value).
  //           false: a well-formed value is taken as it stands (the parent's).
  function norm(setting, raw, strict) {
    const s = String(raw === undefined || raw === null ? '' : raw).trim();
    if (setting.kind === 'number') {
      if (!/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
      const v = Number(s);
      if (!Number.isFinite(v)) return null;
      if (strict && (v < setting.min || v > setting.max)) return null;
      const f = Math.pow(10, setting.dp);
      const r = Math.round(v * f) / f;
      return String(Object.is(r, -0) ? 0 : r);
    }
    if (setting.kind === 'choice') {
      if (/^-?(\d+\.?\d*|\.\d+)$/.test(s)) {              // "4.0" is the choice "4"
        const as = String(Number(s));
        if (setting.list.indexOf(as) !== -1) return as;
      }
      if (setting.list.indexOf(s) !== -1) return s;
      return strict ? null : (s && /^[\w.#-]{1,40}$/.test(s) ? s : null);
    }
    if (setting.kind === 'colour') {
      const low = s.toLowerCase();
      if (/^#[0-9a-f]{6}$/.test(low)) return low;
      if (low === 'none' && setting.words.indexOf('transparent') !== -1) return 'transparent';
      if (setting.words.indexOf(low) !== -1) return low;
      return strict ? null : (/^[#\w(),.% -]{1,40}$/.test(s) ? s : null);
    }
    return null;
  }

  // The grammar of a %%bd_score block, as the Kolam modules read it:
  //   "axiom: ..." and "X: ..." lines; blank lines and # lines skipped.
  // -> { axiom, rules: [[name, replacement]] }, in the order written.
  function readScore(text) {
    const g = { axiom: null, rules: [] };
    for (const line of String(text || '').split('\n')) {
      const t = line.trim();
      if (!t || t.charAt(0) === '#') continue;
      if (t.indexOf('axiom:') === 0) { g.axiom = t.slice(6).trim(); continue; }
      const k = t.indexOf(':');
      if (k === -1) { g.rules.push([t, null]); continue; }      // not a rule: caught by checkGrammar
      g.rules.push([t.slice(0, k).trim(), t.slice(k + 1).trim()]);
    }
    return g;
  }
  function scoreText(g) {
    return ['axiom: ' + g.axiom].concat(g.rules.map((r) => r[0] + ': ' + r[1])).join('\n');
  }
  function balanced(s) {
    let d = 0;
    for (const ch of s) { if (ch === '[') d += 1; else if (ch === ']') { d -= 1; if (d < 0) return false; } }
    return d === 0;
  }
  // null if the grammar keeps the rules, or a REASONS code.
  function checkGrammar(g, spec) {
    const allowed = spec.turtle + spec.letters;
    const only = (s) => { for (const ch of s) if (allowed.indexOf(ch) === -1) return false; return true; };
    if (!g.axiom) return 'no_grammar';
    if (g.rules.length > GRAMMAR.rulesMax || g.axiom.length > GRAMMAR.axiomMax) return 'grammar_size';
    if (!only(g.axiom)) return 'grammar_symbol';
    if (!balanced(g.axiom)) return 'grammar_brackets';
    const seen = Object.create(null);
    for (const [name, rep] of g.rules) {
      if (rep === null || name.length !== 1) return 'grammar_rule';
      if (spec.names.indexOf(name) === -1) return allowed.indexOf(name) === -1 ? 'grammar_symbol' : 'grammar_rule';
      if (seen[name]) return 'grammar_repeat';
      seen[name] = true;
      if (rep.length > GRAMMAR.ruleMax) return 'grammar_size';
      if (!only(rep)) return 'grammar_symbol';
      if (!balanced(rep)) return 'grammar_brackets';
    }
    return null;
  }
  function rulesObject(g) { const o = {}; g.rules.forEach((r) => { if (r[1] !== null) o[r[0]] = r[1]; }); return o; }

  // Write a script from the table. values: { name: value }, marks: { name: bool }.
  function write(id, values, marks, score) {
    const lines = ['%%bd_module ' + id];
    MODULES[id].settings.forEach((s) => {
      if (values[s.name] === undefined || values[s.name] === null) return;
      lines.push('%%bd_' + (marks[s.name] ? 'p_' : '') + s.name + ' ' + values[s.name]);
    });
    if (score !== null && score !== undefined) lines.push('%%bd_score [', score, '%%bd_]');
    return lines.join('\n');
  }

  // The parent's script in the table's form: { ok, id, values, marks, grammar, script }.
  function canonParts(script) {
    const r = read(script);
    if (!r.module) return { ok: false, reason: 'no_module' };
    if (!knows(r.module)) return { ok: false, reason: 'unknown_module' };
    const spec = MODULES[r.module];
    const values = {}, marks = {};
    spec.settings.forEach((s) => {
      const got = r.values[s.name];
      if (!got) return;
      const v = norm(s, got.raw, false);
      if (v === null) return;
      values[s.name] = v; marks[s.name] = got.marked;
    });
    const grammar = (spec.grammar && r.score !== null) ? readScore(r.score) : null;
    const score = grammar && grammar.axiom ? scoreText(grammar) : null;
    return { ok: true, id: r.module, values, marks, grammar: score === null ? null : grammar,
             script: write(r.module, values, marks, score) };
  }
  function canon(script) {
    const p = canonParts(script);
    return p.ok ? { ok: true, script: p.script } : { ok: false, reason: p.reason };
  }

  // A collage (several modules in one script) has no table yet. It must not
  // be read as its first module, so it is turned away by name.
  function several(script) {
    const s = String(script || '');
    return /^%%bd_(p_)?collage\b/m.test(s) || (s.match(/^%%bd_(p_)?module[ \t]/gm) || []).length > 1;
  }

  function drifts(script) {
    if (several(script)) return false;
    const r = read(script);
    if (!r.module || !knows(r.module)) return false;
    const clock = MODULES[r.module].clock || {};
    const dflt = MODULES[r.module].rateDefault || {};
    return Object.keys(clock).some((k) => {
      const rate = r.values[clock[k]];
      const v = rate ? Number(rate.raw) : Number(dflt[clock[k]] || 0);   // left out: the module's default
      return Number.isFinite(v) && v !== 0;
    });
  }

  function check(script, parentScript) {
    if (typeof script !== 'string' || script.length > SCRIPT_MAX) return { ok: false, reason: 'too_big' };
    if (several(script) || several(parentScript)) return { ok: false, reason: 'unknown_module' };
    const parent = canonParts(parentScript);
    if (!parent.ok) return { ok: false, reason: parent.reason };
    const r = read(script);
    if (!r.module) return { ok: false, reason: 'no_module' };
    if (r.module !== parent.id) return { ok: false, reason: 'wrong_module' };
    const spec = MODULES[parent.id];
    const values = {}, notes = [], changed = [];

    spec.settings.forEach((s) => {
      const got = r.values[s.name];
      const was = parent.values[s.name];
      if (!got) { if (was !== undefined) values[s.name] = was; return; }
      // The same as the parent's (once both are in the table's form) is always taken.
      const loose = norm(s, got.raw, false);
      if (was !== undefined && loose === was) { values[s.name] = was; return; }
      const v = norm(s, got.raw, true);
      if (v === null) {
        notes.push('fell_back:' + s.name);
        if (was !== undefined) values[s.name] = was;
        return;
      }
      values[s.name] = v;
    });

    let score = null;
    if (spec.grammar) {
      const g = r.score !== null ? readScore(r.score) : null;
      const parentScore = parent.grammar ? scoreText(parent.grammar) : null;
      let use = parent.grammar;
      if (g && g.axiom !== null && scoreText({ axiom: g.axiom || '', rules: g.rules.map((x) => [x[0], x[1] === null ? '' : x[1]]) }) !== parentScore) {
        const bad = checkGrammar(g, spec.grammar);
        if (bad) return { ok: false, reason: bad };
        use = g;
      } else if (g && g.axiom === null && g.rules.length) {
        return { ok: false, reason: 'no_grammar' };
      }
      if (use) {
        score = scoreText(use);
        // The depth the module would really draw: held, as the module holds it.
        const dName = spec.grammar.depth;
        const asked = Number(values[dName] !== undefined ? values[dName] : spec.grammar.minDepth);
        const fit = LS.fitDepth(use.axiom, rulesObject(use), asked, LS.LIMITS, { minDepth: spec.grammar.minDepth });
        if (fit.depth < spec.grammar.minDepth) return { ok: false, reason: 'grammar_too_long' };
        if (fit.capped) { values[dName] = String(fit.depth); notes.push('depth_held'); }
      }
      if (score !== parentScore) changed.push('score');
    }

    spec.settings.forEach((s) => { if (values[s.name] !== parent.values[s.name]) changed.push(s.name); });
    const out = write(parent.id, values, parent.marks, score);
    return { ok: true, same: changed.length === 0, script: out, changed, notes };
  }

  const api = { knows, moduleOf, canon, check, read, several, drifts, REASONS, MODULES, GRAMMAR, SCRIPT_MAX };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BDMediaSettings = api;
})(typeof window !== 'undefined' ? window : this);
