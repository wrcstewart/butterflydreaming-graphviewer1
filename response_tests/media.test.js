// Media responses: the length estimator and the settings check.
//   node --test response_tests/media.test.js
const test = require('node:test');
const assert = require('node:assert');
const LS = require('../lib/lsystem_estimate.js');
const MS = require('../media_settings.js');

const SEED = [
  '%%bd_module bd_V_Kolam', '%%bd_p_symmetry 8', '%%bd_p_depth 2', '%%bd_p_step 299', '%%bd_p_angle 90',
  '%%bd_p_angle_minutes 26', '%%bd_p_angle_drift 4', '%%bd_p_colour_speed 4', '%%bd_p_weight 0.5',
  '%%bd_stroke angle', '%%bd_p_saturation 100', '%%bd_p_lightness 65', '%%bd_p_opacity 0.76',
  '%%bd_background #0a0a0f', '%%bd_score [', 'axiom: F+F+F+F+F+F+F+F', 'F: F+F-F-F+F+F+F-F', '%%bd_]',
].join('\n');
const set = (script, name, value) => script.replace(new RegExp('^(%%bd_(?:p_)?' + name + ') .*$', 'm'), '$1 ' + value);
const grammar = (script, lines) => script.replace(/%%bd_score \[[\s\S]*%%bd_\]/, '%%bd_score [\n' + lines.join('\n') + '\n%%bd_]');

test('estimator: the same lengths as growing the string', () => {
  const grow = (ax, rules, d) => { let s = ax; for (let i = 0; i < d; i++) s = Array.from(s).map((ch) => (rules[ch] !== undefined && rules[ch] !== '' ? rules[ch] : ch)).join(''); return s; };
  const cases = [['F+F+F+F+F+F+F+F', { F: 'F+F-F-F+F+F+F-F' }], ['X', { X: 'FYFX+F+YFXFY-F-XFYFX', Y: 'FXFY-F-XFYFX+F+YFXFY' }], ['F[+F]F', { F: 'F[+F][-F]f' }], ['A', { A: 'AB', B: '' }]];
  for (const [ax, rules] of cases) for (let d = 0; d <= 4; d++) {
    const s = grow(ax, rules, d), e = LS.estimate(ax, rules, d);
    assert.strictEqual(e.length, s.length);
    assert.strictEqual(e.draws, s.split('F').length - 1);
  }
});

test('estimator: a depth over the ceiling is held; an axiom over it is refused', () => {
  assert.deepStrictEqual([LS.fitDepth('F+F+F+F+F+F+F+F', { F: 'F+F-F-F+F+F+F-F' }, 5).depth, LS.fitDepth('F+F+F+F+F+F+F+F', { F: 'F+F-F-F+F+F+F-F' }, 5).capped], [5, false]);
  const big = LS.fitDepth('F', { F: 'F'.repeat(1000) }, 5);
  assert.strictEqual(big.depth, 1); assert.strictEqual(big.capped, true); assert.strictEqual(big.askedLength, 1e15);
  assert.strictEqual(LS.fitDepth('F'.repeat(700000), {}, 3).depth, 0);
  assert.strictEqual(LS.estimate('F', { F: 'F'.repeat(48) }, 400).length, Infinity);
});

test('settings: the unchanged script is a comment, whatever its spacing or order', () => {
  const r = MS.check(SEED, SEED);
  assert.strictEqual(r.ok, true); assert.strictEqual(r.same, true); assert.deepStrictEqual(r.changed, []);
  const shuffled = SEED.split('\n').slice(0, 1).concat(SEED.split('\n').slice(1, 14).reverse(), SEED.split('\n').slice(14)).join('\n').replace('%%bd_p_weight 0.5', '%%bd_weight   0.50');
  assert.strictEqual(MS.check(shuffled, SEED).same, true);
  assert.strictEqual(MS.check(shuffled, SEED).script, MS.canon(SEED).script);
});

test('settings: a changed value is a variation; the script is rebuilt and the marks are the parent\'s', () => {
  const r = MS.check(set(SEED, 'lightness', '68').replace('%%bd_p_weight', '%%bd_weight') + '\nMeet me at noon.\n%%bd_note hello\n%%bd_evil 1', SEED);
  assert.strictEqual(r.ok, true); assert.strictEqual(r.same, false); assert.deepStrictEqual(r.changed, ['lightness']);
  assert.match(r.script, /^%%bd_p_lightness 68$/m);
  assert.match(r.script, /^%%bd_p_weight 0\.5$/m);
  assert.doesNotMatch(r.script, /noon|note|evil/);
  assert.strictEqual(r.script.split('\n')[0], '%%bd_module bd_V_Kolam');
});

test('settings: a value out of range or malformed falls back to the parent\'s', () => {
  for (const [name, bad] of [['symmetry', '100000000'], ['depth', '9'], ['angle', '12abc'], ['opacity', '-1'], ['colour_speed', '3'], ['background', 'url(http://x)'], ['stroke', 'red; x']]) {
    const r = MS.check(set(SEED, name, bad), SEED);
    assert.strictEqual(r.ok, true, name); assert.strictEqual(r.same, true, name);
    assert.deepStrictEqual(r.notes, ['fell_back:' + name]);
  }
  const ok = MS.check(set(set(SEED, 'background', 'TRANSPARENT'), 'stroke', '#AABBCC'), SEED);
  assert.deepStrictEqual(ok.changed, ['stroke', 'background']);
  assert.match(ok.script, /^%%bd_stroke #aabbcc$/m); assert.match(ok.script, /^%%bd_background transparent$/m);
});

test('settings: any grammar from the fixed symbols is allowed; anything else is refused with a reason', () => {
  const good = MS.check(grammar(SEED, ['axiom: X', 'X: F[+X]F[-X]+Y', 'Y: fF|A', 'A: B', 'B: FF']), SEED);
  assert.strictEqual(good.ok, true); assert.deepStrictEqual(good.changed, ['score']);
  assert.match(good.script, /axiom: X\nX: F\[\+X\]F\[-X\]\+Y\nY: fF\|A\nA: B\nB: FF\n%%bd_\]$/);
  const bad = (lines) => MS.check(grammar(SEED, lines), SEED);
  assert.strictEqual(bad(['axiom: HELLO', 'F: FF']).reason, 'grammar_symbol');
  assert.strictEqual(bad(['axiom: F', 'F: F MEET F']).reason, 'grammar_symbol');
  assert.strictEqual(bad(['axiom: F', 'Q: FF']).reason, 'grammar_symbol');
  assert.strictEqual(bad(['axiom: F', '+: FF']).reason, 'grammar_rule');
  assert.strictEqual(bad(['axiom: F', 'A<F>B: FF']).reason, 'grammar_rule');
  assert.strictEqual(bad(['axiom: F', 'just some words']).reason, 'grammar_rule');
  assert.strictEqual(bad(['axiom: F', 'F: FF', 'F: F+F']).reason, 'grammar_repeat');
  assert.strictEqual(bad(['axiom: F[', 'F: FF']).reason, 'grammar_brackets');
  assert.strictEqual(bad(['axiom: F', 'F: ' + 'F'.repeat(49)]).reason, 'grammar_size');
  assert.strictEqual(bad(['axiom: ' + 'F'.repeat(65)]).reason, 'grammar_size');
  assert.strictEqual(bad(['F: FF']).reason, 'no_grammar');
});

test('settings: a grammar too long at the depth asked has its depth held, as the module does', () => {
  const r = MS.check(set(grammar(SEED, ['axiom: F', 'F: ' + 'F'.repeat(48)]), 'depth', '5'), SEED);
  assert.strictEqual(r.ok, true); assert.ok(r.notes.indexOf('depth_held') !== -1);
  assert.match(r.script, /^%%bd_p_depth 3$/m);                 // 48^3 = 110,592 fits; 48^4 does not
});

test('settings: the module must be the parent\'s, and must be one with a table', () => {
  assert.strictEqual(MS.check(SEED.replace('bd_V_Kolam', 'bd_V_Kolam3D'), SEED).reason, 'wrong_module');
  assert.strictEqual(MS.check(SEED.replace('%%bd_module bd_V_Kolam\n', ''), SEED).reason, 'no_module');
  const other = '%%bd_module bd_M_Something\n%%bd_p_loop true';
  assert.strictEqual(MS.check(other, other).reason, 'unknown_module');
  assert.strictEqual(MS.check('x'.repeat(7000), SEED).reason, 'too_big');
  assert.strictEqual(MS.knows('bd_V_Kolam3D'), true); assert.strictEqual(MS.knows('constructor'), false);
});

test('settings: a trusted parent keeps values a reader could not send', () => {
  const parent = set(SEED, 'background', 'black').replace('axiom: F+F+F+F+F+F+F+F', 'axiom: QQF');
  const r = MS.check(set(parent, 'lightness', '45'), parent);
  assert.strictEqual(r.ok, true); assert.deepStrictEqual(r.changed, ['lightness']);
  assert.match(r.script, /^%%bd_background black$/m); assert.match(r.script, /axiom: QQF/);
});

// ── 2026-12-28: a collage is turned away; a variation is published as a module node ──
const RP = require('../response_publish');

test('settings: a collage is not read as its first module', () => {
  const collage = '%%bd_collage 1\n' + SEED + '\n%%bd_module text\n%%bd_text [\nhello\n%%bd_]';
  assert.strictEqual(MS.several(collage), true); assert.strictEqual(MS.several(SEED), false);
  assert.strictEqual(MS.check(collage, SEED).reason, 'unknown_module');
  assert.strictEqual(MS.check(SEED, collage).reason, 'collage_shape');      // one module's script for a collage node
  assert.strictEqual(MS.check(SEED + '\n%%bd_module bd_V_Kolam3D', SEED).reason, 'unknown_module');
});

test('publishing: a variation is the header, the words, then the rebuilt script', () => {
  const v = MS.check(set(SEED, 'symmetry', '6'), SEED);
  const base = { uuid: '11111111-2222-4333-8444-555555555555', now: Date.UTC(2026, 11, 28, 12),
                 parent: { url: RP.PREFIX + '80429777-bfe6-4375-a676-24c08567d6f1', source: 'seed' } };
  const node = RP.buildNode(Object.assign({ rewrite: { text: 'The reader prefers six arms.', name: 'An edited response', script: v.script } }, base));
  assert.strictEqual(node.variation, 'bd_V_Kolam');
  assert.match(node.text, /^%%bd_node_name An edited response\n%%bd_node_url .*\n%%bd_published 2026-12-28\n\nThe reader prefers six arms\.\n\nClick View or Create to see the reader's adjustments to the media\.\n\n%%bd_module bd_V_Kolam\n/);
  // BD's own line is there once, and only on a response that carries settings.
  assert.strictEqual(node.text.split(RP.MEDIA_NOTE).length, 2);
  assert.ok(node.text.endsWith('%%bd_]\n'));
  assert.strictEqual(RP.proseOf(node.text), 'The reader prefers six arms.');
  // The node is itself a parent a reader can vary again, and compares as unchanged with itself.
  const again = MS.check(node.text, node.text);
  assert.strictEqual(again.ok, true); assert.strictEqual(again.same, true);
  assert.deepStrictEqual(MS.check(set(node.text, 'symmetry', '8'), node.text).changed, ['symmetry']);
  // A comment: no script, no mark.
  const plain = RP.buildNode(Object.assign({ rewrite: { text: 'Words.', name: 'An edited response' } }, base));
  assert.strictEqual(plain.variation, undefined); assert.ok(plain.text.endsWith('Words.'));
  assert.ok(plain.text.indexOf(RP.MEDIA_NOTE) === -1);
});

test('publishing: only a script of the rebuilt shape can be appended to a node', () => {
  const v = MS.check(set(SEED, 'symmetry', '6'), SEED).script;
  assert.strictEqual(RP.scriptModule(v), 'bd_V_Kolam');
  const bad = [v + '\nSome words after', 'Words first\n' + v, v + '\n%%bd_node_name Mine', v + '\n%%bd_module bd_V_Kolam3D',
               v.replace('axiom: ', 'axiom: <<link>>'), v.replace('%%bd_]', ''), v + '\n%%bd_note https://example.com/x', ''];
  bad.forEach((s) => assert.strictEqual(RP.scriptModule(s), null, JSON.stringify(s.slice(-40))));
  const base = { uuid: '11111111-2222-4333-8444-555555555555', now: 1,
                 parent: { url: RP.PREFIX + '80429777-bfe6-4375-a676-24c08567d6f1', source: 'seed' } };
  assert.throws(() => RP.buildNode(Object.assign({ rewrite: { text: 'W.', name: 'N', script: v + '\nwords' } }, base)), /not a script/);
});

test('publishing: the fixed sentence comes off the words and the script stays', () => {
  const v = MS.check(set(SEED, 'symmetry', '6'), SEED).script;
  const text = '%%bd_node_name N\n%%bd_published 2026-12-28\n\nWords here. FIXED\n\n' + v + '\n';
  const out = RP.stripFixed(text, ['FIXED']);
  assert.strictEqual(out.changed, true); assert.strictEqual(out.empty, false);
  assert.strictEqual(out.text, '%%bd_node_name N\n%%bd_published 2026-12-28\n\nWords here.\n\n' + v + '\n');
  assert.strictEqual(RP.stripFixed('%%bd_node_name N\n\nFIXED\n\n' + v, ['FIXED']).empty, true);
  // BD's line about the settings stays where it was, between the words and the script.
  const noted = RP.stripFixed('%%bd_node_name N\n\nWords here. FIXED\n\n' + RP.MEDIA_NOTE + '\n\n' + v + '\n', ['FIXED']);
  assert.strictEqual(noted.changed, true);
  assert.strictEqual(noted.text, '%%bd_node_name N\n\nWords here.\n\n' + RP.MEDIA_NOTE + '\n\n' + v + '\n');
  assert.strictEqual(RP.stripFixed('%%bd_node_name N\n\nFIXED\n\n' + RP.MEDIA_NOTE + '\n\n' + v, ['FIXED']).empty, true);
  // A text response is as before.
  assert.strictEqual(RP.stripFixed('%%bd_node_name N\n\nWords. FIXED', ['FIXED']).text, '%%bd_node_name N\n\nWords.');
});

test('settings: a drifted angle is a variation (the picture on screen is what is saved); drifts() says when Pause is offered', () => {
  // The author, 2026-12-28: "The angle variants are true variations because they can produce very different images".
  const drifted = set(set(SEED, 'angle', '97'), 'angle_minutes', '3');
  const r = MS.check(drifted, SEED);
  assert.strictEqual(r.same, false); assert.deepStrictEqual(r.changed, ['angle', 'angle_minutes']);
  assert.match(r.script, /^%%bd_p_angle 97$/m); assert.match(r.script, /^%%bd_p_angle_drift 4$/m);
  assert.strictEqual(MS.drifts(SEED), true);
  assert.strictEqual(MS.drifts(set(SEED, 'angle_drift', '0')), false);
  assert.strictEqual(MS.drifts(SEED.replace('%%bd_p_angle_drift 4\n', '')), false);
  assert.strictEqual(MS.drifts('%%bd_module bd_M_ABC\n%%bd_angle_drift 4'), false);
  const k3 = '%%bd_module bd_V_Kolam3D\n%%bd_angle_drift 0\n%%bd_pitch_drift 0\n%%bd_cam_roll_speed -3';
  assert.strictEqual(MS.drifts(k3), true); assert.strictEqual(MS.drifts(k3.replace('-3', '0')), false);
});

test('settings: Lorenz and Shan Shui have tables; a rate left out runs at the module\'s default', () => {
  const lz = '%%bd_module bd_V_LorenzV1\n%%bd_p_sigma 10\n%%bd_p_rho 28\n%%bd_p_beta 2.667\n%%bd_p_speed 6\n%%bd_p_azimuth 40\n%%bd_p_spin 0\n%%bd_projection none';
  assert.strictEqual(MS.knows('bd_V_LorenzV1'), true); assert.strictEqual(MS.knows('bd_V_ShanShuiV1'), true);
  assert.strictEqual(MS.check(lz, lz).same, true);
  const v = MS.check(set(set(lz, 'rho', '99.5'), 'projection', 'xz') + '\nwords', lz);
  assert.deepStrictEqual(v.changed.sort(), ['projection', 'rho']); assert.doesNotMatch(v.script, /words/);
  assert.deepStrictEqual(MS.check(set(lz, 'rho', '500'), lz).notes, ['fell_back:rho']);
  assert.deepStrictEqual(MS.check(set(lz, 'projection', 'sideways'), lz).notes, ['fell_back:projection']);
  assert.strictEqual(MS.drifts(lz), true);                                   // the trace is being drawn
  assert.strictEqual(MS.drifts(set(lz, 'speed', '0')), false);
  assert.strictEqual(MS.drifts(set(set(lz, 'speed', '0'), 'spin', '-3')), true);
  assert.strictEqual(MS.drifts('%%bd_module bd_V_LorenzV1\n%%bd_p_sigma 10'), true);   // speed left out: 6
  const ss = '%%bd_module bd_V_ShanShuiV1\n%%bd_p_travel_speed 0\n%%bd_p_time_of_day 6.5\n%%bd_p_minutes_per_second 0\n%%bd_palette ink';
  assert.strictEqual(MS.drifts(ss), false);
  assert.strictEqual(MS.drifts(set(ss, 'minutes_per_second', '2')), true);
  assert.strictEqual(MS.drifts('%%bd_module bd_V_ShanShuiV1\n%%bd_palette ink'), true); // travel_speed left out: 0.2
  assert.deepStrictEqual(MS.check(set(ss, 'palette', 'blueInv'), ss).changed, ['palette']);
});

// ── What becomes of a reader's response (response_decide.js, 2026-12-29) ──
const { decide } = require('../response_decide');
const GOOD = () => ({
  media: null, stage1: { refuse: null }, node_text: 'A text.',
  safety: { verdict: 'pass', reason: null, tell_curator: false },
  stage2: { verdict: 'pass' }, stage3: { verdict: 'pass' },
  model2: { local: { outcome: 'pass' }, cloud: { not_run: 'off' } },
  reword: [{ where: 'local', model: 'l', not_run: 'not_needed' },
           { where: 'cloud', model: 'c', outcome: 'reworded', text: 'The reader says so.', name: 'An edited response', invitation: 'none' }],
});
test('deciding: a response every part passed is published, the cloud rewording first', () => {
  const d = decide(GOOD());
  assert.strictEqual(d.action, 'publish'); assert.strictEqual(d.reword.model, 'c');
  const both = GOOD(); both.reword[0] = { where: 'local', model: 'l', outcome: 'reworded', text: 'Local.', name: 'N' };
  assert.strictEqual(decide(both).reword.model, 'c');
  const fallback = GOOD(); fallback.reword = [{ where: 'local', model: 'l', outcome: 'reworded', text: 'Local.', name: 'N' }, { where: 'cloud', model: 'c', not_run: 'limit' }];
  assert.strictEqual(decide(fallback).reword.model, 'l');
});
test('deciding: nothing is published unless every part ran and passed (fail closed)', () => {
  const cases = [
    [(o) => { o.safety = null; }, 'hold'], [(o) => { o.stage2 = null; }, 'hold'], [(o) => { o.stage3 = null; }, 'hold'],
    [(o) => { o.safety = { verdict: 'stop', reason: 'stage_failed' }; }, 'hold'],
    [(o) => { o.stage3 = { verdict: 'stop', reason: 'stage_failed' }; }, 'hold'],
    [(o) => { o.model2.local = { not_run: 'off' }; }, 'hold'],
    [(o) => { o.model2.local = { outcome: 'failed', reason: 'stage_failed' }; }, 'hold'],
    [(o) => { o.reword = []; }, 'hold'],
    [(o) => { o.reword = [{ where: 'cloud', outcome: 'failed', reason: 'stage_failed' }]; }, 'hold'],
    [(o) => { o.reword = [{ where: 'cloud', not_run: 'limit' }, { where: 'local', outcome: 'failed', reason: 'stage_failed' }]; }, 'hold'],
    [(o) => { o.safety = { verdict: 'stop', reason: 'hate', tell_curator: false }; }, 'decline'],
    [(o) => { o.safety = { verdict: 'stop', reason: 'distress', tell_curator: true }; }, 'refer'],
    [(o) => { o.stage2 = { verdict: 'stop', reason: 'too_much' }; }, 'decline'],
    [(o) => { o.model2.local = { outcome: 'decline', reason: 'spam' }; }, 'decline'],
    [(o) => { o.model2.cloud = { outcome: 'decline', reason: 'spam' }; }, 'decline'],      // the stricter judge wins
    [(o) => { o.model2.local = { outcome: 'refer', reason: 'referred_by_screen' }; }, 'refer'],
    [(o) => { o.reword = [{ where: 'cloud', outcome: 'failed', reason: 'out_of_place' }, { where: 'local', outcome: 'failed', reason: 'not_clean' }]; }, 'refer'],
    [(o) => { o.reword = [{ where: 'cloud', outcome: 'failed', reason: 'nothing_left' }]; }, 'decline'],
    [(o) => { o.media = { ok: false, reason: 'grammar_symbol' }; }, 'decline'],
    [(o) => { o.stage1.refuse = 'not_english'; }, 'decline'],
    [(o) => { o.node_text = null; }, 'decline'],
  ];
  cases.forEach(([change, want], i) => { const o = GOOD(); change(o); assert.strictEqual(decide(o).action, want, 'case ' + i); });
  assert.strictEqual(decide(null).action, 'hold');
});
test('the published email says what and where, and shows a response only when it was stripped', async () => {
  const { createMailer } = require('../response_mail');
  let sent = null;
  const m = createMailer({ enabled: true, host: 'h', port: 465, user: 'u', pass: 'p', to: 't' }, { transport: { sendMail: async (x) => { sent = x; } } });
  assert.strictEqual(await m.published({ name: 'An edited response, 29 Dec 2026, 10:00 UTC', under: 'Kolam_001', uuid: '11111111-2222-4333-8444-555555555555',
                                         url: 'https://butterflydreaming.net/n/11111111-2222-4333-8444-555555555555', variation: true }), true);
  assert.match(sent.text, /Where: under "Kolam_001"/); assert.match(sent.text, /with module settings/);
  assert.match(sent.text, /butterflydreaming\.net\/n\/11111111/); assert.match(sent.text, /bd_tool\.js unpublish 11111111/);
  assert.match(sent.subject, /has been published/);
  assert.match(sent.text, /not shown: its identifying details could not be removed/);      // no stripped text was given
  await m.published({ name: 'N', under: 'U', uuid: 'x', url: 'u', text: 'The reader says so.', sent: 'I say so.' });
  assert.match(sent.text, /What was published:\n\nThe reader says so\./); assert.match(sent.text, /identifying details removed:\n\nI say so\./);
  await m.notPublished({ what: 'declined', under: 'U', reason: 'judge_spam', text: 'Buy things.' });
  assert.match(sent.text, /Why: judge_spam/); assert.match(sent.text, /Buy things\./);
  await m.notPublished({ what: 'held', under: 'U', reason: 'safety_failed', text: null });
  assert.match(sent.text, /not shown/); assert.match(sent.subject, /being held/);
});

// ── The music modules (2026-12-29): Fractal music, Drone, ABC ──
const FRACTAL = '%%bd_module bd_M_Fractal\n%%bd_axiom X\n%%bd_rule X: FYFX+F+YFXFY-F-XFYFX\n%%bd_rule Y: FXFY-F-XFYFX+F+YFXFY\n%%bd_p_iterations 5\n%%bd_p_start_at 0.0\n%%bd_angle 90\n%%bd_p_scale min_pentatonic\n%%bd_root C,\n%%bd_p_step_seconds 0.2\n%%bd_p_reverb_wet 0.35\n%%bd_p_loop false\n%%bd_offset2 30';
const DRONE = '%%bd_module bd_M_DroneFrac\n%%bd_p_sample synth_pad_a2\n%%bd_axiom X\n%%bd_rule X: FYFX+F+YFXFY-F-XFYFX\n%%bd_rule Y: FXFY-F-XFYFX+F+YFXFY\n%%bd_angle 90\n%%bd_p_iterations 6\n%%bd_p_offsetCH2 100\n%%bd_p_ch2_cents 1700\n%%bd_p_loop true\n%%bd_p_volume 0.00';
const ABC = '%%bd_module bd_M_ABC\n%%bd_p_reverb_wet 0.35\n%%bd_p_chorus_wet 0.3\n%%bd_p_loop true\n%%bd_p_loop_gap 6\n%%bd_score [\nX:1\nT:Dream Fragment\nM:4/4\nL:1/8\nQ:1/4=60\nK:Amin\n|A2 B2 [CEA]4 d2|e4 [EAc]4|\n|A2 c2 e2 c2|A4 E4|\n%%bd_]';
test('music: each seed is unchanged by its own table, and a rebuilt script can be published', () => {
  for (const s of [FRACTAL, DRONE, ABC]) {
    const r = MS.check(s, s);
    assert.strictEqual(r.ok, true); assert.strictEqual(r.same, true);
    assert.strictEqual(r.script.split('\n').length, s.split('\n').length);
    assert.strictEqual(RP.scriptModule(r.script), MS.moduleOf(s));
    assert.strictEqual(MS.drifts(s), false); assert.strictEqual(MS.pictures(s), false);
  }
  assert.strictEqual(MS.pictures(SEED), true);
});
test('music: Fractal and Drone take numbers, choices and any grammar from F + - X Y Z A B', () => {
  assert.deepStrictEqual(MS.check(set(FRACTAL, 'reverb_wet', '0.6'), FRACTAL).changed, ['reverb_wet']);
  const g = MS.check(FRACTAL.replace('rule X: FYFX+F+YFXFY-F-XFYFX', 'rule X: F+X-F'), FRACTAL);
  assert.deepStrictEqual(g.changed, ['score']); assert.match(g.script, /^%%bd_rule X: F\+X-F$/m); assert.match(g.script, /^%%bd_axiom X$/m);
  assert.strictEqual(RP.scriptModule(g.script), 'bd_M_Fractal');
  assert.strictEqual(MS.check(FRACTAL.replace('rule X: FYFX+F+YFXFY-F-XFYFX', 'rule X: HELLO'), FRACTAL).reason, 'grammar_symbol');
  assert.strictEqual(MS.check(FRACTAL.replace('rule X: FYFX+F+YFXFY-F-XFYFX', 'rule X: F[+F]'), FRACTAL).reason, 'grammar_symbol');   // no brackets in music
  assert.strictEqual(MS.check(FRACTAL.replace('rule Y: ', 'rule Q: '), FRACTAL).reason, 'grammar_symbol');
  assert.deepStrictEqual(MS.check(FRACTAL.replace('root C,', "root D#''"), FRACTAL).changed, ['root']);
  for (const [name, bad] of [['root', 'http'], ['iterations', '99'], ['scale', 'whole_tone'], ['angle', '0']]) {
    const r = MS.check(set(FRACTAL, name, bad), FRACTAL);
    assert.strictEqual(r.same, true, name); assert.deepStrictEqual(r.notes, ['fell_back:' + name]);
  }
  const d = MS.check(set(set(DRONE, 'offsetCH2', '150'), 'volume', '-6'), DRONE);
  assert.deepStrictEqual(d.changed, ['offsetCH2', 'volume']); assert.strictEqual(RP.scriptModule(d.script), 'bd_M_DroneFrac');
});
test('music: a Drone sample is a name on BD\'s own list and nothing else', () => {
  const list = MS.MODULES.bd_M_DroneFrac.settings.find((s) => s.name === 'sample').list;
  assert.ok(Array.isArray(list) && list.length >= 10 && list.indexOf('synth_pad_a2') !== -1);
  const other = list.find((x) => x !== 'synth_pad_a2');
  assert.deepStrictEqual(MS.check(set(DRONE, 'sample', other), DRONE).changed, ['sample']);
  for (const bad of ['not_on_the_list', 'https://example.com/a.mp3', '../../config', 'A B']) {
    const r = MS.check(set(DRONE, 'sample', bad), DRONE);
    assert.strictEqual(r.same, true, bad); assert.match(r.script, /^%%bd_p_sample synth_pad_a2$/m);
  }
});
test('music: an ABC tune passes only if every piece is recognised; new words are handed back', () => {
  const tune = (from, to) => ABC.replace(from, to);
  const more = MS.check(tune('|A2 c2 e2 c2|A4 E4|', '|A2 c2 e2 c2|A4 E4|\n|"Am"G2 ^F2 (3efg z2|[CEG]8|]'), ABC);
  assert.deepStrictEqual(more.changed, ['score']); assert.match(more.script, /\|"Am"G2 \^F2 \(3efg z2\|\[CEG\]8\|\]/);
  assert.strictEqual(RP.scriptModule(more.script), 'bd_M_ABC');
  assert.match(more.script, /^T:Dream Fragment$/m);                    // the node's own title stays
  // New words are handed back, not put in the script, and the tune is then never "the same".
  const title = MS.check(tune('T:Dream Fragment', 'T:Meet me at nine'), ABC);
  assert.deepStrictEqual(title.words, [{ head: 'T:', text: 'Meet me at nine' }]); assert.ok(!/Meet me/.test(title.script));
  assert.match(title.script, /^X:1\nT:Dream Fragment$/m); assert.strictEqual(title.same, false);     // the node's own title stays
  const lyric = MS.check(tune('K:Amin', 'K:Amin\nw: call me on this number\n% a note to a friend\n%%MIDI program 1\nN: see x.y/z'), ABC);
  assert.ok(!/call me|friend|MIDI|x\.y/.test(lyric.script)); assert.strictEqual(lyric.words.length, 2);
  // With nothing kept by the screening, the tune is the node's own again.
  const none = MS.check(tune('T:Dream Fragment', 'T:Meet me at nine'), ABC, { words: [null] });
  assert.strictEqual(none.same, true); assert.deepStrictEqual(none.notes, ['words_left_out']);
  for (const [from, to, why] of [
    ['|A2 c2 e2 c2|A4 E4|', '|A2 c2 hello there|', 'abc_symbol'], ['|A2 c2 e2 c2|A4 E4|', '|A2 "see my site" c2|', 'abc_symbol'],
    ['|A2 c2 e2 c2|A4 E4|', '|A2>c2|', 'abc_symbol'], ['Q:1/4=60', 'Q:1/4=900', 'abc_header'], ['M:4/4', 'M:lots', 'abc_header'],
    ['K:Amin', 'K:Hmin', 'abc_header'], ['K:Amin\n', '', 'abc_no_key']]) {
    assert.strictEqual(MS.check(tune(from, to), ABC).reason, why, to);
  }
  assert.strictEqual(MS.check(tune('|A2 c2 e2 c2|A4 E4|', '|A2 c2 e2 c2|A4 E4|\n' + '|A8 B8 c8 d8|\n'.repeat(400)), ABC).reason, 'abc_too_big');
  assert.strictEqual(MS.check(tune('Q:1/4=60', 'Q:1/4=20').replace('|A2 c2 e2 c2|A4 E4|', '|A8 B8 c8 d8|\n'.repeat(60)), ABC).reason, 'abc_too_long');
  // Effects alone: a variation with the tune untouched.
  assert.deepStrictEqual(MS.check(set(ABC, 'chorus_wet', '0.8'), ABC).changed, ['chorus_wet']);
});

test('music: words inside an ABC tune go back in their places only as the screening passed them', () => {
  const tune = (from, to) => ABC.replace(from, to);
  const mine = tune('T:Dream Fragment', 'T:Evening Reel\nC: A Reader').replace('K:Amin', 'K:Amin\n% played slowly\nw: la la la');
  const first = MS.check(mine, ABC);
  assert.deepStrictEqual(first.words.map((w) => w.head), ['T:', 'C:', '%', 'w:']);
  assert.ok(!/Evening|Reader|slowly|la la/.test(first.script));
  const kept = MS.check(mine, ABC, { words: ['Evening Reel', null, 'played slowly', 'la la la'] });
  assert.strictEqual(kept.same, false); assert.deepStrictEqual(kept.changed, ['score']);
  assert.match(kept.script, /^T:Evening Reel$/m); assert.match(kept.script, /^% played slowly$/m); assert.match(kept.script, /^w:la la la$/m);
  assert.ok(!/Reader|Dream Fragment/.test(kept.script));                // the reader's title took the node's place
  assert.ok(kept.notes.indexOf('words_kept') !== -1 && kept.notes.indexOf('words_left_out') !== -1);
  assert.strictEqual(RP.scriptModule(kept.script), 'bd_M_ABC');
  // A published tune answered again: its own lines are the node's now, and are simply kept.
  assert.strictEqual(MS.check(kept.script, kept.script).same, true);
  // What the screening hands back is held to the same shape as what was offered.
  for (const bad of ['<b>x</b>', 'a {b}', 'two\nlines', '%%bd_] x', 'x'.repeat(121), ' padded ', '']) {
    const r = MS.check(mine, ABC, { words: [bad, null, null, null] });
    assert.ok(r.script.indexOf(bad || 'T:\n') === -1 || bad === '', bad); assert.match(r.script, /^T:Dream Fragment$/m);
    const s = RP.scriptModule(r.script); assert.strictEqual(s, 'bd_M_ABC');
  }
  // A line that could not be a line of a script is never offered.
  const odd = MS.check(tune('T:Dream Fragment', 'T:<i>Reel</i>\nC:' + 'y'.repeat(130)), ABC);
  assert.deepStrictEqual(odd.words, []); assert.deepStrictEqual(odd.notes, ['words_left_out']);
  // At most 24 new lines are offered.
  const many = MS.check(ABC.replace('K:Amin', 'K:Amin\n' + Array.from({ length: 30 }, (_, i) => '% note ' + i).join('\n')), ABC);
  assert.strictEqual(many.words.length, 24);
});
test('deciding: words inside a tune must have been screened and passed', () => {
  const w = (verdict, reason) => { const o = GOOD(); o.media = { ok: true, same: false, script: 'x', words: { asked: 2, kept: 1, verdict, reason: reason || null } }; return o; };
  assert.strictEqual(decide(w('pass')).action, 'publish');
  assert.deepStrictEqual(decide(w('decline', 'judge_spam')), { action: 'decline', reason: 'tune_words_judge_spam' });
  assert.deepStrictEqual(decide(w('refer', 'safety_sexual_child')), { action: 'refer', reason: 'tune_words_safety_sexual_child' });
  assert.deepStrictEqual(decide(w('failed', 'safety_failed')), { action: 'hold', reason: 'tune_words_failed' });
  assert.deepStrictEqual(decide(w('not_run')), { action: 'hold', reason: 'tune_words_not_screened' });
  // Not screened because the response itself was declined: that part's answer stands.
  const stopped = w('not_run'); stopped.model2.local = { outcome: 'decline', reason: 'spam' };
  assert.deepStrictEqual(decide(stopped), { action: 'decline', reason: 'judge_spam' });
});

// ── 2026-12-29: a collage's settings, piece by piece ──
const COLLAGE = ['%%bd_collage 1', '%%bd_loop true', '', SEED.trim(), '%%bd_duration 30', '', '%%bd_module text', '%%bd_text [',
                 'Settle where you are.', '%%bd_pause 4', "It's only a screen.", '%%bd_]', '', DRONE.trim()].join('\n');
test('collage: each piece is held to its own table; the frame and the words stay the node\'s own', () => {
  const own = MS.check(COLLAGE, 'Some prose first.\n\n' + COLLAGE);
  assert.strictEqual(own.ok, true); assert.strictEqual(own.same, true);
  assert.strictEqual(RP.scriptCollage(own.script), 'collage'); assert.strictEqual(RP.scriptModule(own.script), null);
  assert.match(own.script, /^%%bd_collage 1\n%%bd_loop true\n\n%%bd_module /);
  assert.match(own.script, /^%%bd_duration 30$/m); assert.match(own.script, /^%%bd_pause 4$/m);
  assert.strictEqual(MS.check(own.script, own.script).same, true);
  const other = MS.MODULES.bd_M_DroneFrac.settings.find((x) => x.name === 'sample').list.find((x) => x !== 'synth_pad_a2');
  const mine = COLLAGE.replace('%%bd_p_sample synth_pad_a2', '%%bd_p_sample ' + other).replace('Settle where you are.', 'Ring me tonight.')
                      .replace('%%bd_loop true', '%%bd_loop false').replace('%%bd_duration 30', '%%bd_duration 9999');
  const v = MS.check(mine, COLLAGE);
  assert.strictEqual(v.same, false); assert.deepStrictEqual(v.changed, ['bd_M_DroneFrac: sample']); assert.deepStrictEqual(v.notes, []);
  assert.deepStrictEqual(v.texts, [{ text: "Ring me tonight.\nIt's only a screen." }]);       // handed back, not in the script
  assert.ok(!/Ring me|9999|loop false/.test(v.script)); assert.match(v.script, /^Settle where you are\.$/m);
  assert.strictEqual(RP.scriptCollage(v.script), 'collage');
  // A value no table takes falls back, as on a module node; a bad grammar refuses the whole.
  assert.strictEqual(MS.check(COLLAGE.replace('%%bd_p_sample synth_pad_a2', '%%bd_p_sample ../../x'), COLLAGE).same, true);
  assert.strictEqual(MS.check(COLLAGE.replace(/^%%bd_rule X: .*$/m, '%%bd_rule X: hello'), COLLAGE).ok, false);
});
test('collage: pieces cannot be added, taken away, reordered or swapped', () => {
  const blocks = COLLAGE.split('\n\n');
  for (const bad of [blocks.slice(0, 2).join('\n\n'), blocks.concat([DRONE.trim()]).join('\n\n'),
                     [blocks[0], blocks[3], blocks[2], blocks[1]].join('\n\n'), COLLAGE.replace('%%bd_module bd_M_DroneFrac', '%%bd_module bd_M_Fractal'),
                     COLLAGE.replace('%%bd_collage 1', '%%bd_collage 2'), DRONE]) {
    assert.strictEqual(MS.check(bad, COLLAGE).reason, 'collage_shape');
  }
});
test('collage: the publish guard takes the rebuilt form and nothing looser', () => {
  const ok = MS.check(COLLAGE, COLLAGE).script;
  for (const bad of [ok.replace('Settle where', '<b>Settle</b> where'), ok.replace('%%bd_pause 4', '%%bd_published 2020-01-01'),
                     ok.replace('%%bd_pause 4', '%%bd_module text'), ok + '\n%%bd_note hello', ok.replace('%%bd_collage 1', '%%bd_collage 1\n%%bd_score [\nx\n%%bd_]'),
                     '%%bd_collage 1', ok.replace(/%%bd_\]\n\n%%bd_module bd_M_DroneFrac[\s\S]*$/, '')]) {
    assert.strictEqual(RP.scriptCollage(bad), null, bad.slice(0, 60));
  }
  // A published collage response: the words, BD's line, the collage; the fixed sentence comes off the words only.
  const node = RP.buildNode({ uuid: '11111111-1111-4111-8111-111111111111', now: Date.UTC(2026, 11, 29),
    parent: { url: RP.PREFIX + '22222222-2222-4222-8222-222222222222', source: 'seed' },
    rewrite: { text: 'The reader slowed it down.', name: 'An edited response', note: '', script: ok } });
  assert.strictEqual(node.variation, 'collage'); assert.ok(node.text.endsWith(ok + '\n'));
  assert.strictEqual(MS.check(ok, node.text).same, true);                 // answered in its turn: found below the words
  const st = RP.stripFixed(node.text.replace('slowed it down.', 'slowed it down. FIXED.'), ['FIXED.']);
  assert.strictEqual(st.changed, true); assert.ok(st.text.endsWith(ok + '\n')); assert.ok(!/FIXED/.test(st.text));
});
test('Kolam 3D: an old script\'s step_pitch is carried as stretch, as the module reads it', () => {
  const old = '%%bd_module bd_V_Kolam3D\n%%bd_p_step 50\n%%bd_p_step_pitch 25\n%%bd_score [\naxiom: F+F\nF: F+F-F\n%%bd_]';
  const r = MS.check(old, old);
  assert.strictEqual(r.same, true); assert.match(r.script, /^%%bd_p_stretch 0\.5$/m); assert.ok(!/step_pitch/.test(r.script));
});

test('collage: changed words are handed back, and stand only as the rewording gave them', () => {
  const mine = COLLAGE.replace('Settle where you are.', 'Sit down where you like.');
  const first = MS.check(mine, COLLAGE);
  assert.strictEqual(first.same, false); assert.deepStrictEqual(first.changed, []); assert.strictEqual(first.texts.length, 1);
  assert.ok(!/Sit down/.test(first.script)); assert.match(first.script, /^Settle where you are\.$/m);
  const done = MS.check(mine, COLLAGE, { texts: ['The reader suggests sitting wherever is comfortable.\nA second line.'] });
  assert.deepStrictEqual(done.changed, ['text']); assert.deepStrictEqual(done.notes, ['text_reworded']);
  assert.match(done.script, /%%bd_text \[\nThe reader suggests sitting wherever is comfortable\.\nA second line\.\n%%bd_\]/);
  assert.ok(!/Settle|Sit down|bd_pause/.test(done.script)); assert.strictEqual(RP.scriptCollage(done.script), 'collage');
  assert.strictEqual(MS.check(done.script, done.script).same, true);
  // Not kept by the chain, or not fit for a script: the node's own words stand.
  for (const bad of [null, '', '<b>x</b>', 'a {b}', '%%bd_] x', 'x'.repeat(3001), ' padded ']) {
    const r = MS.check(mine, COLLAGE, { texts: [bad] });
    assert.strictEqual(r.same, true); assert.deepStrictEqual(r.notes, ['text_kept']); assert.match(r.script, /^Settle where you are\.$/m);
  }
  // Unchanged words are not offered; nor is a change to the pauses alone; nor words over the cap, nor none.
  assert.deepStrictEqual(MS.check(COLLAGE, COLLAGE).texts, []);
  assert.deepStrictEqual(MS.check(COLLAGE.replace('%%bd_pause 4', '%%bd_pause 9'), COLLAGE).texts, []);
  const long = MS.check(COLLAGE.replace('Settle where you are.', 'y'.repeat(1501)), COLLAGE);
  assert.deepStrictEqual(long.texts, []); assert.deepStrictEqual(long.notes, ['text_kept']); assert.strictEqual(long.same, true);
  assert.strictEqual(MS.check(COLLAGE.replace('Settle where you are.', 'y'.repeat(1400)), COLLAGE).texts.length, 1);
  const none = MS.check(COLLAGE.replace('Settle where you are.\n', '').replace("It's only a screen.\n", ''), COLLAGE);
  assert.deepStrictEqual(none.texts, []); assert.deepStrictEqual(none.notes, ['text_kept']);
});
test('deciding: a collage\'s changed words must have come through the chain', () => {
  const w = (verdict, reason) => { const o = GOOD(); o.media = { ok: true, same: false, script: 'x', text: { asked: 1, kept: 0, verdict, reason: reason || null } }; return o; };
  assert.strictEqual(decide(w('pass')).action, 'publish');
  assert.deepStrictEqual(decide(w('decline', 'judge_spam')), { action: 'decline', reason: 'collage_text_judge_spam' });
  assert.deepStrictEqual(decide(w('refer', 'safety_distress')), { action: 'refer', reason: 'collage_text_safety_distress' });
  assert.deepStrictEqual(decide(w('failed', 'reword_failed')), { action: 'hold', reason: 'collage_text_failed' });
  assert.deepStrictEqual(decide(w('not_run')), { action: 'hold', reason: 'collage_text_not_screened' });
});

test('collage: a reader may set the pauses among the node\'s own words, and only there', () => {
  const p = MS.check(COLLAGE.replace('%%bd_pause 4', '%%bd_pause 300').replace("It's only a screen.", "It's only a screen.\n%%bd_pause 2.5"), COLLAGE);
  assert.strictEqual(p.same, false); assert.deepStrictEqual(p.changed, ['pauses']); assert.deepStrictEqual(p.texts, []);
  assert.match(p.script, /Settle where you are\.\n%%bd_pause 300\nIt's only a screen\.\n%%bd_pause 2\.5\n%%bd_\]/);
  assert.strictEqual(RP.scriptCollage(p.script), 'collage'); assert.strictEqual(MS.check(p.script, p.script).same, true);
  // The same pauses, written differently or with blank lines: nothing has changed.
  assert.strictEqual(MS.check(COLLAGE.replace('%%bd_pause 4', '\n  %%bd_pause 4.0  \n'), COLLAGE).same, true);
  // A pause that is not acceptable is left out; the rest stands.
  for (const bad of ['301', '0', '-3', 'lots', '1e2', '4 %%bd_module x', '12.345']) {
    const r = MS.check(COLLAGE.replace('%%bd_pause 4', '%%bd_pause ' + bad), COLLAGE);
    assert.deepStrictEqual(r.notes, ['pause_left_out'], bad); assert.ok(!/bd_pause/.test(r.script), bad);
    assert.strictEqual(RP.scriptCollage(r.script), 'collage');
  }
  // At most 40 pauses, and 30 minutes in all.
  const many = MS.check(COLLAGE.replace('%%bd_pause 4', Array(45).fill('%%bd_pause 1').join('\n')), COLLAGE);
  assert.strictEqual((many.script.match(/^%%bd_pause /gm) || []).length, 40); assert.deepStrictEqual(many.notes, ['pause_left_out']);
  const longs = MS.check(COLLAGE.replace('%%bd_pause 4', Array(8).fill('%%bd_pause 300').join('\n')), COLLAGE);
  assert.strictEqual((longs.script.match(/^%%bd_pause /gm) || []).length, 6);
  // With changed words the pauses go: the reworded words stand alone.
  const both = MS.check(COLLAGE.replace('Settle where you are.', 'Sit down.').replace('%%bd_pause 4', '%%bd_pause 20'), COLLAGE, { texts: ['The reader says to sit.'] });
  assert.deepStrictEqual(both.changed, ['text']); assert.ok(!/bd_pause/.test(both.script));
});
