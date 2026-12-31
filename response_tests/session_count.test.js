// The day count of connection sessions: what is counted, what is left out, what is written.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { createSessionCount, _test } = require('../session_count');

function fresh(extra) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bd-sc-'));
  const o = Object.assign({ file: path.join(dir, 'c.csv'), ignoreFile: path.join(dir, 'ignore.txt'),
    now: () => new Date(2026, 11, 31, 12), lookupHome: async (f) => (f === 4 ? '203.0.113.7' : '2001:db8:1:2::99') }, extra || {});
  return { dir, o, sc: createSessionCount(o) };
}

test('a visitor is counted and the file holds a date and a number only', async () => {
  const { o, sc } = fresh(); await sc.refreshHome();
  assert.strictEqual(sc.count('198.51.100.4'), true);
  assert.strictEqual(sc.count('198.51.100.4'), true);
  assert.strictEqual(fs.readFileSync(o.file, 'utf8'), 'date,sessions\n2026-12-31,2\n');
});

test('this machine, the house network and the house address are left out', async () => {
  const { o, sc } = fresh(); await sc.refreshHome();
  for (const a of ['127.0.0.1', '::1', '::ffff:127.0.0.1', '192.168.1.20', '10.0.0.3', '172.20.1.1', 'fe80::1', '', 'unknown',
                   '203.0.113.7', '::ffff:203.0.113.7', '2001:db8:1:2:aaaa:bbbb:cccc:dddd', '2001:0db8:0001:0002::5']) {
    assert.strictEqual(sc.count(a), false, a);
  }
  assert.strictEqual(fs.existsSync(o.file), false);
  assert.strictEqual(sc.count('2001:db8:1:3::5'), true);          // a neighbouring network is a visitor
});

test('a listed address is left out, and the list is read again when it changes', async () => {
  const { o, sc } = fresh(); await sc.refreshHome();
  assert.strictEqual(sc.count('198.51.100.9'), true);
  fs.writeFileSync(o.ignoreFile, '# France\n198.51.100.9\n192.0.2.   # a range\n2001:db8:9:9::1\n');
  assert.strictEqual(sc.count('198.51.100.9'), false);
  assert.strictEqual(sc.count('192.0.2.44'), false);
  assert.strictEqual(sc.count('2001:db8:9:9:1:2:3:4'), false);
  assert.strictEqual(sc.today(), 1);
});

test('counts carry over a restart and each day has its own line', async () => {
  let day = new Date(2026, 11, 31, 23);
  const a = fresh({ now: () => day }); await a.sc.refreshHome();
  a.sc.count('198.51.100.4');
  day = new Date(2027, 0, 1, 1);
  a.sc.count('198.51.100.4'); a.sc.count('198.51.100.5');
  const b = createSessionCount(Object.assign({}, a.o));
  assert.strictEqual(b.today(), 2);
  b.count('198.51.100.6');
  assert.strictEqual(fs.readFileSync(a.o.file, 'utf8'), 'date,sessions\n2026-12-31,1\n2027-01-01,3\n');
});

test('the network part of an IPv6 address', () => {
  assert.strictEqual(_test.net6('2001:db8:1:2::99'), '2001:db8:1:2');
  assert.strictEqual(_test.net6('2001:0db8:0000:0002:1:2:3:4'), '2001:db8:0:2');
  assert.strictEqual(_test.net6('203.0.113.7'), '');
});
