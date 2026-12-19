// Run with:  node --test response_tests/groundwork.test.js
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
