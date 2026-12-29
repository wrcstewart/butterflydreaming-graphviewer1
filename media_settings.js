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
// THE MUSIC MODULES (2026-12-29). Fractal music and Drone carry their grammar
// as "%%bd_axiom" and "%%bd_rule X: ..." LINES, not a score block; the same
// symbol rules apply (F + - and the rewriting letters), and no depth is held
// here because both modules already stop a grammar that grows too long.
// Drone's `sample` takes only a name from BD's own list
// (M_DroneFrac/sources/manifest.json, read on the server). ABC carries a
// TUNE in its score block: see checkAbc.
//
// NOT HERE YET: collages. knows() says which modules are in.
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
 collage_shape:    'the collage does not have the same pieces, in the same order, as the node answered (pieces cannot be added or taken away yet)',
    abc_too_big:      'the tune is longer than is allowed',
    abc_header:       'a header line of the tune is not one we can accept',
    abc_symbol:       'the tune has something in it that is not music we recognise',
    abc_no_key:       'the tune has no key line (K:)',
    abc_too_long:     'the tune would play for more than ten minutes',
  };
  const SCRIPT_MAX = 6000;                 // characters of script the page may send
  const GRAMMAR = { axiomMax: 64, rulesMax: 6, ruleMax: 48 };

  // n(name, min, max, dp): a number. c(name, list): a choice.
  const n = (name, min, max, dp) => ({ name, kind: 'number', min, max, dp: dp || 0 });
  const c = (name, list) => ({ name, kind: 'choice', list });
  const b = (name) => ({ name, kind: 'choice', list: ['true', 'false'] });
  // The effects every music module shares.
  const EFFECTS = () => [n('reverb_wet', 0, 1, 2), n('reverb_decay', 0.1, 20, 1), n('vibrato_frequency', 0.5, 20, 1),
                         n('vibrato_depth', 0, 1, 2), n('chorus_wet', 0, 1, 2), n('chorus_depth', 0, 1, 2)];
  // BD's own list of Drone samples: the server reads it; a page has no list
  // and takes any plain name (the server decides).
  const SAMPLES = (() => {
    if (!(typeof module !== 'undefined' && module.exports)) return null;
    try {
      const m = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, 'M_DroneFrac', 'sources', 'manifest.json'), 'utf8'));
      const l = (m.samples || []).map((x) => String(x.id)).filter((x) => /^[a-z0-9_]{1,40}$/.test(x));
      return l.length ? l : null;
    } catch (_) { return null; }
  })();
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

  // The grammar of Fractal music and Drone: lines, not a block. No depth
  // setting is held: the modules stop a long grammar themselves.
  const LINE_GRAMMAR = { lines: true, turtle: 'F+-', letters: 'XYZAB', names: 'FXYZAB' };

  const MODULES = {
    bd_M_Fractal: {
      sound: true,
      settings: [
        n('iterations', 5, 20), n('start_at', 0, 200, 1), n('angle', 1, 359),
        c('scale', ['minor', 'major', 'min_pentatonic', 'blues']),
        { name: 'root', kind: 'pattern', re: /^(?:[A-G][#b]?(?:,{1,3}|'{1,3})?|\d|1[01])$/ },
        n('step_seconds', 0.1, 2, 1), n('vertical_time', 0, 2, 1),
      ].concat(EFFECTS(), [b('loop'), n('loop_gap', 0, 30), n('offset2', 0, 200), n('offset3', 0, 200)]),
      grammar: LINE_GRAMMAR,
    },
    bd_M_DroneFrac: {
      sound: true,
      settings: [
        { name: 'sample', kind: 'listed', list: SAMPLES },
        n('angle', 1, 359), n('iterations', 3, 8), n('start_at', 0, 200, 1), n('step_seconds', 0.05, 4, 2),
        n('detune_span', 0, 24), c('scale', ['minor', 'major', 'min_pentatonic', 'maj_pentatonic', 'blues']),
        n('grain_size', 0.02, 1, 2), n('grain_from_run', 0, 1, 2), n('offsetCH2', 0, 200),
        n('ch2_level', -60, 6), n('ch2_cents', 0, 2400), n('overlap', 0, 0.5, 2),
        n('playback_rate', 0.1, 2, 2), n('duration', 5, 300),
      ].concat(EFFECTS(), [b('loop'), n('volume', -40, 6, 1), n('bass', -12, 12, 1), n('treble', -12, 12, 1), n('balance', -1, 1, 2)]),
      grammar: LINE_GRAMMAR,
    },
    bd_M_ABC: {
      sound: true,
      settings: EFFECTS().concat([b('loop'), n('loop_gap', 0, 30)]),
      abc: true,
    },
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
    const out = { module: null, values: Object.create(null), score: null, axiom: null, rules: [] };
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
      if (name === 'axiom') { out.axiom = val; continue; }
      if (name === 'rule') { out.rules.push(val); continue; }
      out.values[name] = { raw: val, marked };
    }
    // Kolam 3D before 2026-10-19 wrote "step_pitch", a length; the module
    // now reads "stretch", and turns an old script into it by step_pitch /
    // step. The same is done here, so an old script (a collage seed has
    // one) is rebuilt to the figure it draws and not to the default.
    if (out.module === 'bd_V_Kolam3D' && !out.values.stretch && out.values.step_pitch && out.values.step) {
      const st = Number(out.values.step.raw), sp = Number(out.values.step_pitch.raw);
      if (Number.isFinite(st) && st > 0 && Number.isFinite(sp)) {
        out.values.stretch = { raw: String(Math.round(sp / st * 100) / 100), marked: out.values.step_pitch.marked };
      }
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
    if (setting.kind === 'pattern') {
      if (setting.re.test(s)) return s;
      return strict ? null : (/^[\w#,']{1,12}$/.test(s) ? s : null);
    }
    if (setting.kind === 'listed') {
      if (!/^[a-z0-9_]{1,40}$/.test(s)) return null;
      return (!strict || !setting.list || setting.list.indexOf(s) !== -1) ? s : null;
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
  // The grammar of a module that writes it as lines (LINE_GRAMMAR):
  // "%%bd_axiom X" and "%%bd_rule X: ...". null if the script has neither.
  function readLines(r) {
    if (r.axiom === null && !r.rules.length) return null;
    const g = { axiom: r.axiom, rules: [] };
    r.rules.forEach((val) => {
      const k = val.indexOf(':');
      if (k === -1) g.rules.push([val, null]); else g.rules.push([val.slice(0, k).trim(), val.slice(k + 1).trim()]);
    });
    // The last rule for a letter wins, as in the modules.
    const last = new Map();
    g.rules.forEach((x) => { if (x[1] !== null) last.set(x[0], x[1]); });
    const bad = g.rules.filter((x) => x[1] === null);
    g.rules = bad.concat(Array.from(last.entries()));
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
  // `score`: the body of the score block (a Kolam grammar as text, or an
  // ABC tune), or null. `gram`: a grammar written as lines, or null.
  function write(id, values, marks, score, gram) {
    const lines = ['%%bd_module ' + id];
    MODULES[id].settings.forEach((s) => {
      if (values[s.name] === undefined || values[s.name] === null) return;
      lines.push('%%bd_' + (marks[s.name] ? 'p_' : '') + s.name + ' ' + values[s.name]);
    });
    if (gram) {
      lines.push('%%bd_axiom ' + gram.axiom);
      gram.rules.forEach((x) => lines.push('%%bd_rule ' + x[0] + ': ' + x[1]));
    }
    if (score !== null && score !== undefined) lines.push('%%bd_score [', score, '%%bd_]');
    return lines.join('\n');
  }

  // ── THE ABC ADD-ON (the author, 2026-12-27: "for abc only valid
  // expressions"). A tune passes only if every piece of it is recognised.
  //   Header lines kept: X: (a number), M: (metre), L: (note length),
  //     Q: (tempo, 20 to 300), K: (key).
  //   Words inside the tune (T: title, C: composer, w: W: lyrics, % comment
  //     lines). A line the node answered already has is kept. A NEW or
  //     changed one is the reader's own words, and no table can pass words:
  //     checkAbc() hands such lines back in `words` and leaves them out of
  //     the tune. The server screens them (the author, 2026-12-27: "handed
  //     to the normal screening but still remain as comments") and calls
  //     again with `keep`: the lines that came through, which then go back
  //     in their places. A line too long, or one of too many, or one with
  //     a character a script may not hold, is left out and noted
  //     ('words_left_out').
  //   Dropped: "%%" lines, every other header letter.
  //   Body: notes, rests, accidentals, octave marks, lengths, bar lines and
  //     repeats, chords in square brackets, ties, slurs, tuplets, and chord
  //     names in quotes. No "<" or ">" (BD's own script form forbids them).
  //   One tune, at most ABC_MAX characters, at most ten minutes of playing.
  const ABC_MAX = 4000;
  const ABC_WORD_MAX = 120;      // characters in one line of words
  const ABC_WORDS_MAX = 24;      // new lines of words in one tune
  // wordsOk(text): may this be a line of words in a published script?
  const wordsOk = (t) => typeof t === 'string' && t.length > 0 && t.length <= ABC_WORD_MAX &&
                         !/[<>{}\n\r]/.test(t) && t.indexOf('%%') === -1 && t === t.trim();
  const ABC_BODY = /^(?:"[A-G][#b]?(?:m|maj|min|dim|aug|sus)?\d{0,2}(?:\/[A-G][#b]?)?"|\[\|?|\|\]|\|\||\|:|:\||::|\|[12]?|\[[12]|\]|\(\d|[()]|-|[=^_]{1,2}(?=[A-Ga-g])|[A-Ga-g][,']{0,4}|[zx]|\d{1,2}(?:\/\d{0,2})?|\/{1,3}\d{0,2}|[ \t])/;
  const tidyTune = (t) => String(t || '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim()).join('\n');
  // abcSeconds(lines): a rough playing time, repeats counted twice.
  function abcSeconds(lines) {
    let unit = 1 / 8, bpm = 120, beat = 1 / 4, total = 0;
    for (const line of lines) {
      let m;
      if ((m = /^L:\s*(\d+)\/(\d+)/.exec(line))) { unit = Number(m[1]) / Number(m[2]); continue; }
      if ((m = /^Q:\s*(?:(\d+)\/(\d+)\s*=\s*)?(\d+)/.exec(line))) { if (m[1]) beat = Number(m[1]) / Number(m[2]); bpm = Number(m[3]); continue; }
      if (/^[A-Za-z]:/.test(line) || line.charAt(0) === '%') continue;
      let inChord = false, body = line.replace(/"[^"]*"/g, '');
      const re = /(\[(?![|12]))|(\])|(?:[=^_]{0,2}[A-Ga-g][,']*|[zx])(\d*)(\/*)(\d*)/g;
      while ((m = re.exec(body))) {
        if (m[1]) { inChord = true; total += 1; continue; }        // a chord counts once, as one unit
        if (m[2]) { inChord = false; continue; }
        if (inChord) continue;
        let len = m[3] ? Number(m[3]) : 1;
        if (m[4]) len = len / (m[5] ? Number(m[5]) : Math.pow(2, m[4].length));
        total += len;
      }
    }
    const whole = total * unit;                                     // in whole notes
    return 2 * whole / beat * 60 / Math.max(1, bpm);
  }
  // checkAbc(tune, parentTune, keep)
  //   -> { ok: true, tune, notes, words } or { ok: false, reason }.
  //   words  the reader's NEW lines of words, in order: [{ head, text }],
  //          head one of 'T:' 'C:' 'w:' 'W:' '%'. They are NOT in `tune`
  //          unless `keep` put them there.
  //   keep   (optional) an array beside `words`: keep[i] is the text to put
  //          in place of words[i] (what the screening passed), or null to
  //          leave that line out. Without it every new line is left out.
  function checkAbc(tune, parentTune, keep) {
    const mine = tidyTune(tune), was = tidyTune(parentTune);
    if (mine === was) return { ok: true, tune: was, notes: [], words: [] };
    if (mine.length > ABC_MAX) return { ok: false, reason: 'abc_too_big' };
    const parentLines = new Set(was.split('\n'));
    const out = [], notes = [], words = [];
    const note = (n) => { if (notes.indexOf(n) === -1) notes.push(n); };
    let key = false, tunes = 0;
    for (const raw of mine.split('\n')) {
      const line = raw.trim();
      if (line.indexOf('%%') === 0) continue;
      if (line.charAt(0) === '%' || /^[TCwW]:/.test(line)) {
        if (parentLines.has(line)) { out.push(line); continue; }
        const head = line.charAt(0) === '%' ? '%' : line.slice(0, 2);
        const text = line.slice(head.length).trim();
        if (!text) continue;
        if (!wordsOk(text) || words.length >= ABC_WORDS_MAX) { note('words_left_out'); continue; }
        const i = words.length;
        words.push({ head, text });
        if (Array.isArray(keep)) {
          if (wordsOk(keep[i])) { out.push(head === '%' ? '% ' + keep[i] : head + keep[i]); note('words_kept'); }
          else note('words_left_out');
        }
        continue;
      }
      const h = /^([A-Za-z]):\s*(.*)$/.exec(line);
      if (h && !/^[A-Ga-g]:\|/.test(line)) {
        const v = h[2].trim();
        if (h[1] === 'X') { tunes += 1; if (tunes > 1) break; if (!/^\d{1,4}$/.test(v)) return { ok: false, reason: 'abc_header' }; out.push('X:' + v); continue; }
        if (h[1] === 'M') { if (!/^(?:C\||C|\d{1,2}\/\d{1,2})$/.test(v)) return { ok: false, reason: 'abc_header' }; out.push('M:' + v); continue; }
        if (h[1] === 'L') { if (!/^1\/(?:1|2|4|8|16|32)$/.test(v)) return { ok: false, reason: 'abc_header' }; out.push('L:' + v); continue; }
        if (h[1] === 'Q') {
          const q = /^(?:(1\/(?:1|2|4|8|16)|3\/8)\s*=\s*)?(\d{2,3})$/.exec(v);
          if (!q || Number(q[2]) < 20 || Number(q[2]) > 300) return { ok: false, reason: 'abc_header' };
          out.push('Q:' + (q[1] ? q[1] + '=' : '') + q[2]); continue;
        }
        if (h[1] === 'K') {
          if (!/^[A-G][#b]?\s?(?:m|min|maj|major|minor|mix|dor|phr|lyd|loc|mixolydian|dorian|phrygian|lydian|locrian)?$/i.test(v)) return { ok: false, reason: 'abc_header' };
          key = true; out.push('K:' + v); continue;
        }
        continue;                                                   // any other header letter: dropped
      }
      // A line of music: every piece must be recognised.
      let rest = line;
      while (rest.length) {
        const m = ABC_BODY.exec(rest);
        if (!m || !m[0].length) return { ok: false, reason: 'abc_symbol' };
        rest = rest.slice(m[0].length);
      }
      out.push(line);
    }
    // A title the reader changed is left out; the node's own title then
    // stays, so the player still has one to show.
    if (!out.some((l) => /^T:/.test(l))) {
      const own = was.split('\n').find((l) => /^T:/.test(l));
      if (own) { const at = out.findIndex((l) => /^X:/.test(l)); out.splice(at + 1, 0, own); }
    }
    if (!key) return { ok: false, reason: 'abc_no_key' };
    if (abcSeconds(out) > 600) return { ok: false, reason: 'abc_too_long' };
    return { ok: true, tune: out.join('\n'), notes, words };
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
    if (spec.abc) {
      const tune = r.score !== null ? tidyTune(r.score) : null;
      return { ok: true, id: r.module, values, marks, grammar: null, tune, script: write(r.module, values, marks, tune) };
    }
    const lines = !!(spec.grammar && spec.grammar.lines);
    const grammar = !spec.grammar ? null : lines ? readLines(r) : (r.score !== null ? readScore(r.score) : null);
    const has = !!(grammar && grammar.axiom);
    return { ok: true, id: r.module, values, marks, grammar: has ? grammar : null,
             script: write(r.module, values, marks, has && !lines ? scoreText(grammar) : null, has && lines ? grammar : null) };
  }
  function canon(script) {
    const p = canonParts(script);
    return p.ok ? { ok: true, script: p.script } : { ok: false, reason: p.reason };
  }

  // A collage (several modules in one script) must not be read as its first
  // module: several() tells one, and check() hands it to checkCollage().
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

  // check(script, parentScript, opts)
  //   opts.words  (optional) for an ABC tune: the `keep` of checkAbc.
  //   opts.texts  (optional) for a collage: see checkCollage.
  // The answer carries `words` (an ABC tune's new lines of words, [] for
  // every other module). While there are some and no opts.words came, the
  // script holds none of them and `same` is false: the caller has them
  // screened and calls again.
  function check(script, parentScript, opts) {
    const keep = (opts && Array.isArray(opts.words)) ? opts.words : null;
    if (typeof script !== 'string' || script.length > SCRIPT_MAX) return { ok: false, reason: 'too_big' };
    if (several(parentScript)) return checkCollage(script, parentScript, opts);
    if (several(script)) return { ok: false, reason: 'unknown_module' };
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

    let score = null, gram = null, words = [];
    if (spec.abc) {
      if (r.score !== null) {
        const a = checkAbc(r.score, parent.tune || '', keep || undefined);
        if (!a.ok) return { ok: false, reason: a.reason };
        score = a.tune; a.notes.forEach((x) => notes.push(x)); words = a.words;
      } else score = parent.tune;
      if ((score || '') !== (parent.tune || '')) changed.push('score');
    }
    if (spec.grammar) {
      const lines = !!spec.grammar.lines;
      const g = lines ? readLines(r) : (r.score !== null ? readScore(r.score) : null);
      const parentScore = parent.grammar ? scoreText(parent.grammar) : null;
      let use = parent.grammar;
      if (g && g.axiom !== null && scoreText({ axiom: g.axiom || '', rules: g.rules.map((x) => [x[0], x[1] === null ? '' : x[1]]) }) !== parentScore) {
        const bad = checkGrammar(g, spec.grammar);
        if (bad) return { ok: false, reason: bad };
        use = g;
      } else if (g && g.axiom === null && g.rules.length) {
        return { ok: false, reason: 'no_grammar' };
      }
      if (use && lines) gram = use;
      if (use && !lines) {
        score = scoreText(use);
        // The depth the module would really draw: held, as the module holds it.
        const dName = spec.grammar.depth;
        const asked = Number(values[dName] !== undefined ? values[dName] : spec.grammar.minDepth);
        const fit = LS.fitDepth(use.axiom, rulesObject(use), asked, LS.LIMITS, { minDepth: spec.grammar.minDepth });
        if (fit.depth < spec.grammar.minDepth) return { ok: false, reason: 'grammar_too_long' };
        if (fit.capped) { values[dName] = String(fit.depth); notes.push('depth_held'); }
      }
      if ((use ? scoreText(use) : null) !== parentScore) changed.push('score');
    }

    spec.settings.forEach((s) => { if (values[s.name] !== parent.values[s.name]) changed.push(s.name); });
    const out = write(parent.id, values, parent.marks, score, gram);
    return { ok: true, same: changed.length === 0 && !(words.length && !keep), script: out, changed, notes, words };
  }

  // ── COLLAGES (2026-12-29). A collage is "%%bd_collage 1", then one block
  // for each piece: "%%bd_module <id>" and that module's lines, or
  // "%%bd_module text" and a "%%bd_text [ ... %%bd_]" block of words.
  // WHAT A READER MAY CHANGE: the settings inside each module's block, each
  // held to that module's own table exactly as on a module node.
  // WHAT STAYS THE NODE'S OWN, whatever arrives:
  //   - which pieces there are, and their order (a different set is refused:
  //     'collage_shape');
  // A BLOCK OF WORDS THE READER CHANGED (the author, 2026-12-29: "Treat the
  // collage text exactly as the ordinary text ie reword it. If it has not
  // actually changed then do not reword it"; cap 1500 characters). No table
  // can pass words, so checkCollage() hands the changed words back in
  // `texts` and keeps the node's own in the script. The server sends them
  // through the whole chain, rewording included, and calls again with
  // opts.texts: what the rewording gave, which then stands in the block.
  // Words over the cap, or emptied, are not offered: the node's own stay
  // (noted 'text_kept'). Reworded words carry no pauses.
  // PAUSES (the author, 2026-12-29: a reader may put them in; "If words are
  // changed then it should be up to the reader to reinsert any desired
  // pauses"; one pause at most 300 seconds). A "%%bd_pause N" line is a
  // number, so it is checked here and no model reads it. They are taken
  // ONLY where the words are the node's own, unchanged: the reader's pause
  // lines, each from 0.1 to PAUSE_MAX seconds, at most PAUSES_MAX of them
  // and PAUSE_TOTAL seconds in all (one over a limit is left out, noted
  // 'pause_left_out'). With changed words every pause goes, and a reader
  // who wants them answers the new node and puts them in.
  //   - the collage's own timing lines: "loop" and "duration" above the first
  //     piece, and those in a block that its module's table does not own;
  //   - new lines of words inside an ABC tune in a collage are left out (they
  //     are screened only on an ABC node of its own).
  // The script is REBUILT: the parent's frame, and each module block written
  // from its table.
  // collageParts(text) -> { version, pre: [lines], blocks: [{ id, script }] }
  //   or null if `text` has no "%%bd_collage" line. Lines above that line
  //   (a node's prose) are not part of the collage and are skipped.
  const COLLAGE_MAX_BLOCKS = 12;
  const COLLAGE_TEXT_MAX = 1500;       // a reader's changed words, as sent
  const COLLAGE_TEXT_OUT_MAX = 3000;   // the reworded words, as published
  const PAUSE_MAX = 300;          // seconds in one pause (viewer.js PAUSE_MAX_MS)
  const PAUSES_MAX = 40;          // pauses in one block of words
  const PAUSE_TOTAL = 1800;       // seconds of pause in one block
  // textLines(block): what is inside the bracket, in order:
  //   [{ words: line }] and [{ pause: seconds }] (seconds null if the line
  //   is not an acceptable pause). Blank lines and other directives are left out.
  function textLines(block) {
    const out = [];
    let inside = false;
    for (const line of String(block || '').split('\n')) {
      if (!inside) { if (/^%%bd_text[ \t]+\[[ \t]*$/.test(line)) inside = true; continue; }
      if (line.trim() === '%%bd_]') break;
      const p = /^\s*%%bd_pause\b[ \t]*(.*?)\s*$/.exec(line);
      if (p) {
        const v = /^(\d{1,3})(\.\d{1,2})?$/.test(p[1]) ? Number(p[1]) : NaN;
        out.push({ pause: (v >= 0.1 && v <= PAUSE_MAX) ? v : null });
      } else if (!/^\s*%%bd_/.test(line) && line.trim()) out.push({ words: line.trim() });
    }
    return out;
  }
  // withPauses(parentBlock, readerBlock) -> { block, changed, left_out }:
  // the node's own words with the reader's pauses. `changed` false: the
  // pauses are the node's own too, and `block` is the node's, untouched.
  function withPauses(parentBlock, readerBlock) {
    let n = 0, total = 0, leftOut = false;
    const mine = [];
    textLines(readerBlock).forEach((x) => {
      if (x.words !== undefined) { mine.push(x.words); return; }
      if (x.pause === null || n >= PAUSES_MAX || total + x.pause > PAUSE_TOTAL) { leftOut = true; return; }
      n += 1; total += x.pause;
      mine.push('%%bd_pause ' + String(Math.round(x.pause * 100) / 100));
    });
    const own = textLines(parentBlock).filter((x) => x.words !== undefined || x.pause !== null)
                  .map((x) => (x.words !== undefined ? x.words : '%%bd_pause ' + String(Math.round(x.pause * 100) / 100)));
    if (mine.join('\n') === own.join('\n')) return { block: parentBlock, changed: false, left_out: leftOut };
    const put = withBody(parentBlock, mine.join('\n'));
    return put ? { block: put, changed: true, left_out: leftOut } : { block: parentBlock, changed: false, left_out: leftOut };
  }
  // textBody(block): the words of a "%%bd_text [ ... %%bd_]" block, a line
  // each, directive lines (pauses) left out.
  function textBody(block) {
    const out = [];
    let inside = false;
    for (const line of String(block || '').split('\n')) {
      if (inside) { if (line.trim() === '%%bd_]') break; if (!/^\s*%%bd_/.test(line) && line.trim()) out.push(line.trim()); continue; }
      if (/^%%bd_text[ \t]+\[[ \t]*$/.test(line)) inside = true;
    }
    return out.join('\n');
  }
  // withBody(block, text): the block with `text` as its words, or null if
  // the block has no bracket to hold them.
  function withBody(block, text) {
    const lines = String(block || '').split('\n');
    const a = lines.findIndex((l) => /^%%bd_text[ \t]+\[[ \t]*$/.test(l));
    const b = lines.findIndex((l, i) => i > a && l.trim() === '%%bd_]');
    if (a === -1 || b === -1) return null;
    return lines.slice(0, a + 1).concat(text.split('\n'), lines.slice(b)).join('\n');
  }
  const textOk = (t) => typeof t === 'string' && t.trim().length > 0 && t.length <= COLLAGE_TEXT_OUT_MAX &&
                        !/[<>{}\r]/.test(t) && t.indexOf('%%') === -1 && t === t.trim();
  const TIMING_LINE = /^%%bd_(loop (?:true|false)|duration \d{1,5}(?:\.\d{1,2})?)$/;
  function collageParts(text) {
    const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    const at = lines.findIndex((l) => /^%%bd_collage[ \t]+\d+[ \t]*$/.test(l));
    if (at === -1) return null;
    const out = { version: /(\d+)/.exec(lines[at])[1], pre: [], blocks: [] };
    let cur = null;
    for (let i = at + 1; i < lines.length; i++) {
      const mh = /^%%bd_module[ \t]+(\S+)/.exec(lines[i]);
      if (mh) { cur = { id: mh[1], lines: [lines[i]] }; out.blocks.push(cur); continue; }
      if (cur) cur.lines.push(lines[i]); else out.pre.push(lines[i]);
    }
    out.blocks = out.blocks.map((b) => ({ id: b.id, script: b.lines.join('\n').trim() }));
    return out;
  }
  // checkCollage(script, parentScript, opts)
  //   opts.texts  (optional) an array beside the answer's `texts`: the
  //               reworded words for texts[i], or null to keep the node's own.
  //   -> as check(), with `texts`: [{ text }], the changed blocks of words.
  function checkCollage(script, parentScript, opts) {
    const keep = (opts && Array.isArray(opts.texts)) ? opts.texts : null;
    const texts = [];
    const P = collageParts(parentScript), R = collageParts(script);
    if (!P || P.version !== '1') return { ok: false, reason: 'unknown_module' };
    if (!R || R.version !== '1') return { ok: false, reason: 'collage_shape' };
    if (P.blocks.length > COLLAGE_MAX_BLOCKS || R.blocks.length !== P.blocks.length ||
        R.blocks.some((b, i) => b.id !== P.blocks[i].id)) return { ok: false, reason: 'collage_shape' };
    const out = [], changed = [], notes = [];
    const note = (n) => { if (notes.indexOf(n) === -1) notes.push(n); };
    for (let i = 0; i < P.blocks.length; i++) {
      const pb = P.blocks[i], rb = R.blocks[i];
      if (pb.id === 'text') {
        const mine = textBody(rb.script);
        if (mine === textBody(pb.script)) {
          // The node's own words: the reader's pauses may stand among them.
          const wp = withPauses(pb.script, rb.script);
          if (wp.left_out) note('pause_left_out');
          if (wp.changed) changed.push('pauses');
          out.push(wp.block);
          continue;
        }
        if (!mine || mine.length > COLLAGE_TEXT_MAX) { note('text_kept'); out.push(pb.script); continue; }
        const k = texts.length;
        texts.push({ text: mine });
        const put = (keep && textOk(keep[k])) ? withBody(pb.script, keep[k]) : null;
        if (put) { out.push(put); changed.push('text'); note('text_reworded'); }
        else { if (keep) note('text_kept'); out.push(pb.script); }
        continue;
      }
      if (!knows(pb.id)) return { ok: false, reason: 'unknown_module' };
      const c = check(rb.script, pb.script, { words: [] });
      if (!c.ok) return { ok: false, reason: c.reason };
      // The collage's own timing lines in this block: the node's, kept.
      const owns = MODULES[pb.id].settings.map((x) => x.name);
      const timing = pb.script.split('\n').filter((l) => TIMING_LINE.test(l) && owns.indexOf(/^%%bd_([a-z]+)/.exec(l)[1]) === -1);
      // Which piece: its module, and its place among several of the same.
      const nth = P.blocks.slice(0, i).filter((b) => b.id === pb.id).length;
      const many = P.blocks.filter((b) => b.id === pb.id).length > 1;
      c.changed.forEach((n) => changed.push(pb.id + (many ? ' ' + (nth + 1) : '') + ': ' + n));
      c.notes.forEach(note);
      out.push(c.script + (timing.length ? '\n' + timing.join('\n') : ''));
    }
    const pre = P.pre.filter((l) => TIMING_LINE.test(l));
    const built = ['%%bd_collage 1'].concat(pre).join('\n') + '\n\n' + out.join('\n\n');
    if (built.length > SCRIPT_MAX) return { ok: false, reason: 'too_big' };
    return { ok: true, same: changed.length === 0 && !(texts.length && !keep), script: built, changed, notes, words: [], texts };
  }

  // pictures(script): true for a module that draws (Save image applies).
  function pictures(script) {
    if (several(script)) return false;
    const id = moduleOf(script);
    return !!id && knows(id) && !MODULES[id].sound;
  }

  const api = { knows, moduleOf, canon, check, read, several, drifts, pictures, checkAbc, checkCollage, collageParts, REASONS, MODULES, GRAMMAR, SCRIPT_MAX };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BDMediaSettings = api;
})(typeof window !== 'undefined' ? window : this);
