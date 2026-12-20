// Run with:  node --test response_tests/responses.test.js
'use strict';
const test   = require('node:test');
const assert = require('node:assert');
const fs     = require('fs');
const os     = require('os');
const path   = require('path');

const { loadResponseSettings, ALL_OFF } = require('../response_settings');
const { standInRewrite } = require('../response_stages/stand_in_rewrite');

function withFile(body, fn) {
  const dir  = fs.mkdtempSync(path.join(os.tmpdir(), 'bd-settings-'));
  const file = path.join(dir, 'response_config.js');
  fs.writeFileSync(file, body);
  try { return fn(file); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('no file: everything off', () => {
  const r = loadResponseSettings(path.join(os.tmpdir(), 'bd-no-such-file.js'));
  assert.strictEqual(r.source, 'defaults');
  assert.deepStrictEqual(r.settings, ALL_OFF);
});

test('a good file is read', () => {
  withFile("module.exports = { responses: { box: true, sending: true }, rewrite: 'stand_in' };", (f) => {
    const r = loadResponseSettings(f);
    assert.strictEqual(r.source, 'file');
    assert.strictEqual(r.settings.responses.box, true);
    assert.strictEqual(r.settings.responses.sending, true);
    assert.strictEqual(r.settings.responses.publishing, false);
    assert.strictEqual(r.settings.rewrite, 'stand_in');
  });
});

test('a file that will not load: everything off', () => {
  withFile('module.exports = {', (f) => {
    const r = loadResponseSettings(f);
    assert.strictEqual(r.source, 'failed');
    assert.deepStrictEqual(r.settings, ALL_OFF);
  });
});

test('a wrong kind of value turns everything off, not just that switch', () => {
  withFile("module.exports = { responses: { box: true, sending: 'yes' } };", (f) => {
    const r = loadResponseSettings(f);
    assert.strictEqual(r.source, 'failed');
    assert.deepStrictEqual(r.settings, ALL_OFF);
  });
});

test('publishing without sending, or without a rewrite, is refused', () => {
  withFile("module.exports = { responses: { publishing: true }, rewrite: 'stand_in' };", (f) => {
    assert.deepStrictEqual(loadResponseSettings(f).settings, ALL_OFF);
  });
  withFile('module.exports = { responses: { sending: true, publishing: true } };', (f) => {
    assert.deepStrictEqual(loadResponseSettings(f).settings, ALL_OFF);
  });
});

test('an unknown name is reported by name and its value is not', () => {
  withFile("module.exports = { api_key: 'SECRET-VALUE', responses: { box: true } };", (f) => {
    const r = loadResponseSettings(f);
    assert.strictEqual(r.source, 'file');
    assert.ok(r.problems.some(p => p.includes('api_key')));
    assert.ok(!JSON.stringify(r).includes('SECRET-VALUE'));
  });
});

test('stand-in rewrite puts the fixed line and the node id in front', () => {
  const id = '8FF97087-9ba5-489f-b57d-1e096e41236e';
  const r = standInRewrite(id, '  The butterfly was already awake.  ');
  assert.strictEqual(r.text,
    'BD is able to add the following response to node 8ff97087-9ba5-489f-b57d-1e096e41236e:' +
    '\n\nThe butterfly was already awake.');
  assert.throws(() => standInRewrite('not-a-uuid', 'x'));
  assert.throws(() => standInRewrite(id, '   '));
});

// ── increment 1 ──────────────────────────────────────────────────────────
const { buildNodeInfo, isUuid } = require('../response_node_info');
const MSG = require('../response_messages');

const ID = '884a9847-b15a-4ff9-994d-80a1c303c5d1';
const settingsWith = (responses) => ({
  responses: Object.assign({}, ALL_OFF.responses, responses), rewrite: 'off',
  timing: ALL_OFF.timing });

test('curator_only is on unless the file says otherwise', () => {
  assert.strictEqual(ALL_OFF.responses.curator_only, true);
  withFile('module.exports = { responses: { box: true } };', (f) => {
    assert.strictEqual(loadResponseSettings(f).settings.responses.curator_only, true);
  });
});

test('node_info: everything off gives no box, with or without the code', () => {
  assert.strictEqual(buildNodeInfo(ALL_OFF, false, { isText: true, gateway: false }, ID).box, false);
  assert.strictEqual(buildNodeInfo(ALL_OFF, true,  { isText: true, gateway: false }, ID).box, false);
});

test('node_info: box on and curator_only shows the box only with the code', () => {
  const s = settingsWith({ box: true });
  assert.strictEqual(buildNodeInfo(s, false, { isText: true, gateway: false }, ID).box, false);
  assert.strictEqual(buildNodeInfo(s, true,  { isText: true, gateway: false }, ID).box, true);
});

test('node_info: curator_only false shows the box to everyone', () => {
  const s = settingsWith({ box: true, curator_only: false });
  assert.strictEqual(buildNodeInfo(s, false, { isText: true, gateway: false }, ID).box, true);
});

test('node_info: no box on a gateway or on an address the database does not hold', () => {
  const s = settingsWith({ box: true, curator_only: false });
  assert.strictEqual(buildNodeInfo(s, false, { isText: true, gateway: true }, ID).box, false);
  assert.strictEqual(buildNodeInfo(s, false, null, ID).box, false);
  assert.strictEqual(buildNodeInfo(s, false, null, ID).accepts, false);
});

test('node_info: no box on the title node at the head of a work', () => {
  const s = settingsWith({ box: true, curator_only: false });
  assert.strictEqual(buildNodeInfo(s, false, { isText: true, gateway: false, sectionTitle: true }, ID).box, false);
  assert.strictEqual(buildNodeInfo(s, false, { isText: true, gateway: false, sectionTitle: false }, ID).box, true);
});

test('the guidance no longer says to keep it short', () => {
  assert.ok(!/keep it short/i.test(MSG.GUIDANCE));
});

test('the window says safety and public domain', () => {
  assert.ok(/safety/.test(MSG.GUIDANCE_TERMS));
  assert.ok(/public domain/.test(MSG.GUIDANCE_TERMS));
  assert.ok(/your own work/.test(MSG.GUIDANCE_TERMS));
});

test('the length limit is 5,000 and the wording says so', () => {
  assert.strictEqual(MSG.MAX_CHARS, 5000);
  assert.ok(MSG.MESSAGES.too_long.includes('5,000'));
});

test('node_info carries switches only', () => {
  const info = buildNodeInfo(settingsWith({ box: true }), true, { isText: true, gateway: false }, ID);
  assert.deepStrictEqual(Object.keys(info).sort(), ['accepts', 'box', 'node', 'pause', 'sending', 'type']);
  assert.strictEqual(info.pause, 0);
});

test('isUuid', () => {
  assert.ok(isUuid(ID));
  assert.ok(!isUuid(ID + 'x'));
  assert.ok(!isUuid(null));
});

test('an unknown message code gives the generic wording', () => {
  assert.strictEqual(MSG.message('no_such_code'), MSG.MESSAGES.could_not_send);
  assert.strictEqual(MSG.message('not_open'), MSG.MESSAGES.not_open);
  assert.strictEqual(MSG.message('constructor'), MSG.MESSAGES.could_not_send);
});

test('node_info: a navigation node takes no response; an information page does', () => {
  const s = settingsWith({ box: true, curator_only: false });
  // Root, Settling, Paths, a Family, a Cluster: not a text, not under Information.
  assert.strictEqual(buildNodeInfo(s, false, { isText: false, underInformation: false, hasText: true }, ID).box, false);
  // Methods, Aims, Ethics and Law: descended from Information, holding text.
  assert.strictEqual(buildNodeInfo(s, false, { isText: false, underInformation: true, hasText: true }, ID).box, true);
  // A page under Information with no text yet (Public Domain, Free …) takes one too.
  assert.strictEqual(buildNodeInfo(s, false, { isText: false, underInformation: true, hasText: false }, ID).box, true);
});

// ── increment 2 ──────────────────────────────────────────────────────────
test('there is no pause unless the file sets one, and it is range-checked', () => {
  assert.strictEqual(ALL_OFF.timing.notice_pause_seconds, 0);
  withFile('module.exports = { timing: { notice_pause_seconds: 25 } };', (f) => {
    assert.strictEqual(loadResponseSettings(f).settings.timing.notice_pause_seconds, 25);
  });
  withFile('module.exports = { responses: { box: true }, timing: { notice_pause_seconds: 500 } };', (f) => {
    const r = loadResponseSettings(f);
    assert.strictEqual(r.source, 'failed');
    assert.deepStrictEqual(r.settings, ALL_OFF);
  });
  withFile("module.exports = { timing: { notice_pause_seconds: '10' } };", (f) => {
    assert.strictEqual(loadResponseSettings(f).source, 'failed');
  });
});

test('the notice has the brief\'s four paragraphs and the origin sentence', () => {
  assert.strictEqual(MSG.NOTICE.length, 4);
  assert.ok(MSG.NOTICE[0].includes('public domain (CC0)'));
  assert.ok(MSG.NOTICE[0].includes('must be your own work'));
  assert.ok(MSG.NOTICE[2].includes('outside AI service'));
  assert.ok(!/compl(y|ies|iant)|exempt/i.test(MSG.NOTICE.join(' ')));
});

test('the notice button states agreement and has no countdown wording', () => {
  assert.ok(/happy with the conditions above/.test(MSG.LABELS.notice_confirm));
  assert.ok(!/second/i.test(MSG.LABELS.notice_wait));
});
