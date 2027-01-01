// session_count.js — how many connection sessions BD had on each day (2026-12-31).
//
// WHAT IS KEPT: one line per day, `date,sessions`, in the private data folder.
// Nothing else: no address, no time of day, no node, no browser.
//
// WHAT COUNTS AS A SESSION: one fresh connection from a reader's page. A page
// that reconnects inside the server's recovery window is the same session and
// is not counted again. A reload, or a phone waking after a long sleep, is a
// new session: the figure is sessions, not people.
//
// WHAT IS LEFT OUT:
//   - this machine and the house's own network (a private address, or none);
//   - the house's public address. BD runs in the house, so it asks Cloudflare
//     what address the house is seen at, and asks again every half hour, so a
//     change of address by the provider needs no one to notice it;
//   - any address listed in the private ignore file, one to a line (for a
//     stay elsewhere). The file is read again whenever it changes: no restart.
//
// A visitor's address is compared in memory and dropped. It is never written
// and never logged. The house's own address is held in memory only.
//
//   createSessionCount({ file, ignoreFile, now, lookupHome, log })
//     file        where the day counts are kept
//     ignoreFile  the private list of addresses to leave out (may be absent)
//     now         a function returning a Date. Optional.
//     lookupHome  a function(family) returning a promise of the house's public
//                 address for family 4 or 6, or '' when unknown. Optional: the
//                 built-in one asks Cloudflare. Pass a stub in tests.
//     log         a function given a short fixed message. Optional.
//     progressFile  where the "how far did they get" counts are kept. Optional.
//   returns { count(address) -> true if counted, today() -> number, refreshHome(),
//             mark(step) -> true if a known step was added to today's line }
//
// HOW FAR THEY GOT (2027-01-01). A second file, one line per day, of numbers
// only: how many of the day's counted sessions reached each step in STEPS.
// The caller marks a step at most once per session, and only for a session
// that count() counted. No address, node or time is kept here either.
//   went_on       opened a second text (one beyond the text it arrived at)
//   opened_5      opened five different texts
//   opened_10     opened ten
//   used_view     pressed VIEW
//   used_respond  pressed RESPOND
//   way_easy / way_some / way_lost   the answer tapped on the feedback card

const fs = require('fs');
const https = require('https');

const HOME_REFRESH_MS = 30 * 60 * 1000;
const TRACE_URL = 'https://butterflydreaming.net/cdn-cgi/trace';

function clean(address) {
  let a = String(address || '').trim().toLowerCase();
  if (a.startsWith('::ffff:') && a.includes('.')) a = a.slice(7);   // an IPv4 address in IPv6 dress
  return a;
}

function isPrivate(a) {
  if (!a || a === 'unknown' || a === '::1' || a === 'localhost') return true;
  if (/^127\.|^10\.|^192\.168\.|^169\.254\./.test(a)) return true;
  const m = /^172\.(\d+)\./.exec(a);
  if (m && +m[1] >= 16 && +m[1] <= 31) return true;
  if (/^f[cd][0-9a-f]{2}:|^fe[89ab][0-9a-f]:/.test(a)) return true;  // IPv6 private and link-local
  return false;
}

// The network part of an IPv6 address: its first four groups. Every device in
// one house shares these and differs in the rest. '' if it is not IPv6.
function net6(a) {
  if (!a.includes(':')) return '';
  const halves = a.split('::');
  if (halves.length > 2) return '';
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = halves.length === 2 ? Math.max(0, 8 - head.length - tail.length) : 0;
  const groups = head.concat(new Array(fill).fill('0'), tail);
  if (groups.length !== 8) return '';
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':');
}

// Does a visitor's address fall under one listed entry? An entry is an IPv4
// address, the start of one ending in a dot ("86.12."), or an IPv6 address
// (matched on its network part).
function sameNetwork(a, entry) {
  if (!a || !entry) return false;
  if (a === entry) return true;
  if (entry.endsWith('.') && !entry.includes(':')) return a.startsWith(entry);
  const n = net6(entry);
  return !!n && n === net6(a);
}

function askCloudflare(family) {
  return new Promise((resolve) => {
    const req = https.get(TRACE_URL, { family, timeout: 8000 }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { if (body.length < 4000) body += d; });
      res.on('end', () => { const m = /^ip=(\S+)$/m.exec(body); resolve(m ? clean(m[1]) : ''); });
    });
    req.on('timeout', () => { req.destroy(); resolve(''); });
    req.on('error', () => resolve(''));
  });
}

const STEPS = ['went_on', 'opened_5', 'opened_10', 'used_view', 'used_respond', 'way_easy', 'way_some', 'way_lost'];

function dayOf(d) {
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

function createSessionCount(opts) {
  const file = opts.file;
  const ignoreFile = opts.ignoreFile || '';
  const now = opts.now || (() => new Date());
  const lookupHome = opts.lookupHome || askCloudflare;
  const log = opts.log || (() => {});

  const days = new Map();              // 'YYYY-MM-DD' -> count
  try {
    fs.readFileSync(file, 'utf8').split('\n').forEach((line) => {
      const m = /^(\d{4}-\d{2}-\d{2}),(\d+)$/.exec(line.trim());
      if (m) days.set(m[1], +m[2]);
    });
  } catch (_) { /* no file yet */ }

  const home = { 4: '', 6: '' };       // the house's public address, in memory only
  let ignore = [];
  let ignoreStamp = -1;

  function readIgnore() {
    if (!ignoreFile) return;
    let stamp = 0;
    try { stamp = fs.statSync(ignoreFile).mtimeMs; } catch (_) { stamp = 0; }
    if (stamp === ignoreStamp) return;
    ignoreStamp = stamp;
    ignore = [];
    if (!stamp) return;
    try {
      ignore = fs.readFileSync(ignoreFile, 'utf8').split('\n')
        .map((l) => clean(l.replace(/#.*$/, ''))).filter(Boolean);
    } catch (_) { ignore = []; }
  }

  function save() {
    try {
      const lines = Array.from(days.keys()).sort().map((d) => d + ',' + days.get(d));
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, 'date,sessions\n' + lines.join('\n') + '\n', { mode: 0o600 });
      fs.renameSync(tmp, file);
    } catch (_) { log('session count: could not write the file'); }
  }

  async function refreshHome() {
    for (const family of [4, 6]) {
      try { const a = clean(await lookupHome(family)); if (a) home[family] = a; } catch (_) { /* keep the last one */ }
    }
    return !!(home[4] || home[6]);
  }

  function count(address) {
    try {
      const a = clean(address);
      if (isPrivate(a)) return false;
      if (sameNetwork(a, home[4]) || sameNetwork(a, home[6])) return false;
      readIgnore();
      if (ignore.some((e) => sameNetwork(a, e))) return false;
      const d = dayOf(now());
      days.set(d, (days.get(d) || 0) + 1);
      save();
      return true;
    } catch (_) { return false; }
  }

  // ── How far they got ──
  const progressFile = opts.progressFile || '';
  const progress = new Map();          // 'YYYY-MM-DD' -> { step: count }
  if (progressFile) {
    try {
      const rows = fs.readFileSync(progressFile, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);
      const head = (rows.shift() || '').split(',');
      rows.forEach((row) => {
        const cells = row.split(',');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(cells[0])) return;
        const o = {};
        head.forEach((name, i) => { if (i && STEPS.includes(name) && /^\d+$/.test(cells[i] || '')) o[name] = +cells[i]; });
        progress.set(cells[0], o);
      });
    } catch (_) { /* no file yet */ }
  }

  function mark(step) {
    try {
      if (!progressFile || !STEPS.includes(step)) return false;
      const d = dayOf(now());
      const o = progress.get(d) || {};
      o[step] = (o[step] || 0) + 1;
      progress.set(d, o);
      const lines = Array.from(progress.keys()).sort()
        .map((k) => k + ',' + STEPS.map((st) => progress.get(k)[st] || 0).join(','));
      const tmp = progressFile + '.tmp';
      fs.writeFileSync(tmp, 'date,' + STEPS.join(',') + '\n' + lines.join('\n') + '\n', { mode: 0o600 });
      fs.renameSync(tmp, progressFile);
      return true;
    } catch (_) { log('session count: could not write the progress file'); return false; }
  }

  if (!opts.lookupHome) {
    refreshHome().then((ok) => log(ok ? 'session count: the house address is known' : 'session count: the house address is NOT known yet'));
    setInterval(refreshHome, HOME_REFRESH_MS).unref();
  }

  return { count, today: () => days.get(dayOf(now())) || 0, refreshHome, mark };
}

module.exports = { createSessionCount, STEPS, _test: { clean, isPrivate, net6, sameNetwork, dayOf } };
