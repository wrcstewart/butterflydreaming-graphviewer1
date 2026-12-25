// THE CURATOR'S RATINGS, COUNTED: how each rewording model has done so far,
// from the trials the curator rated, commented on or published.
//
//   node response_tests/rating_stats.js
//
// 2026-12-24. The author's plan: he writes more demonstration responses,
// "we then analyse the stats on the models - then choose ones as the default
// processors for putting in the system but for the time being keep the
// others as working as well". This is the analysing.
//
// WHAT IT READS (both private, in ~/BD_response_data/, written by the trial
// page; see /api/response-trial-comment and /api/response-trial-publish):
//   trial_comments.jsonl   a trial he commented on or rated
//   demonstrations.jsonl   a rewording he published
// Each line holds `ratings` ([{ model, where, gold, rating|null }]) and
// `result`, what every part of the chain answered for that response.
// A trial he both rated and published is in both files: it is counted ONCE
// (by what model 2 read and the rewording code's version), taking the later
// record.
//
// 2026-12-25: since the reader's own words are kept, a model's answer is one
// of two KINDS, and they are counted apart: 'words kept' (the editor's
// account in the reader's words) and 'full rewording' (the fallback, and
// everything before 25 December).
//
// WHAT IT PRINTS: numbers only. No response text, no comment, no name.
//   per rewording model: trials it took part in; how many it reworded and
//     how many of its answers were not usable; ratings (how many, mean,
//     median, lowest, highest); how often its version was the one published;
//     mean time; mean cost; mean share of the reader's wording it kept.
//   per judge (local, cloud): how many passed, declined, referred, failed;
//     and how often the two agreed.
//   the earlier parts: how many trials each stopped.
'use strict';

const fs = require('fs');
const path = require('path');
const { privateFilePath } = require('../response_settings.js');

const DATA_DIR = path.dirname(privateFilePath());

function lines(file) {
  const p = path.join(DATA_DIR, file);
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, 'utf8').split('\n').filter(Boolean)
    .map((l) => { try { return JSON.parse(l); } catch (_) { return null; } }).filter(Boolean);
}
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
function median(a) {
  if (!a.length) return null;
  const s = a.slice().sort((x, y) => x - y), m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const show = (v, digits) => (v === null || v === undefined ? '-' : v.toFixed(digits));
function table(head, rows) {
  const all = [head].concat(rows).map((r) => r.map(String));
  const w = head.map((_, i) => Math.max.apply(null, all.map((r) => r[i].length)));
  all.forEach((r, n) => {
    console.log(r.map((c, i) => (i === 0 ? c.padEnd(w[i]) : c.padStart(w[i]))).join('  '));
    if (n === 0) console.log(w.map((x) => '-'.repeat(x)).join('  '));
  });
}

// One entry per trial: { at, result, ratings, published } where `published`
// is the model whose version was published, or null.
function trials() {
  const byRead = new Map();
  const put = (rec, published) => {
    const result = rec.result || {};
    const read = (result.model2 && result.model2.read) || rec.read || null;
    // The same words sent again under changed rewording code are another
    // trial (2026-12-25: a resend had replaced the record of a failure).
    const ver = ((result.reword || []).find((w) => w && w.version) || {}).version || '';
    const key = read ? read + '\u0000' + ver.split('/')[0] : ('no-read:' + rec.at);
    const was = byRead.get(key);
    const entry = { at: rec.at, result, ratings: Array.isArray(rec.ratings) ? rec.ratings : [], published: published || (was && was.published) || null };
    // Keep the later record's ratings, unless it has none and the earlier had some.
    if (was && !entry.ratings.some((r) => r.rating !== null) && was.ratings.some((r) => r.rating !== null)) entry.ratings = was.ratings;
    if (!was || String(rec.at) >= String(was.at)) byRead.set(key, entry); else if (published) was.published = published;
  };
  lines('trial_comments.jsonl').forEach((r) => put(r, null));
  lines('demonstrations.jsonl').forEach((r) => put(r, r.model));
  return Array.from(byRead.values());
}

const all = trials();
const withReword = all.filter((t) => Array.isArray(t.result.reword) && t.result.reword.length);
console.log('Trials kept: ' + all.length + ' (' + withReword.length + ' reached the rewording; ' +
            all.filter((t) => t.ratings.some((r) => r.rating !== null)).length + ' have a rating; ' +
            all.filter((t) => t.published).length + ' were published).');
console.log('');

// ── the rewording models ────────────────────────────────────────────────
const models = new Map();
const kindOf = (w) => (w && w.mode === 'kept' ? 'words kept' : 'full rewording');
const of = (name) => { if (!models.has(name)) models.set(name, { ran: 0, reworded: 0, unusable: 0, ratings: [], chosen: 0, ms: [], dollars: [], copied: [] }); return models.get(name); };
all.forEach((t) => {
  (t.result.reword || []).forEach((w) => {
    if (!w || w.not_run) return;
    const m = of(w.model + '  ' + kindOf(w));
    m.ran++;
    if (w.why_full) m.fellBack = (m.fellBack || 0) + 1;
    if (w.outcome === 'reworded') { m.reworded++; if (typeof w.copied === 'number') m.copied.push(w.copied); } else m.unusable++;
    if (typeof w.ms === 'number') m.ms.push(w.ms);
    if (typeof w.dollars === 'number') m.dollars.push(w.dollars);
  });
  const entryOf = (model) => (t.result.reword || []).find((w) => w && w.model === model && !w.not_run);
  t.ratings.forEach((r) => { if (r && r.rating !== null && typeof r.rating === 'number') of(r.model + '  ' + kindOf(entryOf(r.model))).ratings.push(r.rating); });
  if (t.published) of(t.published + '  ' + kindOf(entryOf(t.published))).chosen++;
});
console.log('REWORDING MODELS');
if (!models.size) console.log('  nothing yet.');
else {
  table(['model and kind', 'ran', 'usable', 'unusable', 'rated', 'mean', 'median', 'low', 'high', 'published', 'secs', 'cost $', 'kept %'],
    Array.from(models.entries()).sort((a, b) => (mean(b[1].ratings) || -1) - (mean(a[1].ratings) || -1)).map(([name, m]) => [
      name, m.ran, m.reworded, m.unusable, m.ratings.length, show(mean(m.ratings), 1), show(median(m.ratings), 1),
      m.ratings.length ? Math.min.apply(null, m.ratings) : '-', m.ratings.length ? Math.max.apply(null, m.ratings) : '-',
      m.chosen, show(mean(m.ms) === null ? null : mean(m.ms) / 1000, 1), show(mean(m.dollars), 4),
      show(mean(m.copied) === null ? null : mean(m.copied) * 100, 0)]));
  console.log('');
  console.log('  words kept = the editor\'s account in the reader\'s own words; full rewording = the fallback, and every trial before 25 Dec.');
  console.log('  ran = took part in a trial; unusable = its answer failed the checks; rated/mean/median/low/high = your marks (0-10);');
  console.log('  published = times its version was the one you published; kept % = share of the reader\'s three-word runs kept.');
  const few = Array.from(models.values()).some((m) => m.ratings.length < 20);
  if (few) console.log('  NOTE: with fewer than about 20 ratings a model, a difference of a point or so between means is not yet evidence.');
}
console.log('');

// ── the judges ──────────────────────────────────────────────────────────
console.log('MODEL 2, JUDGING');
const judge = { local: {}, cloud: {} };
let both = 0, agree = 0;
all.forEach((t) => {
  const m2 = t.result.model2 || {};
  ['local', 'cloud'].forEach((k) => { const j = m2[k]; if (j && !j.not_run && j.outcome) judge[k][j.outcome] = (judge[k][j.outcome] || 0) + 1; });
  const l = m2.local, c = m2.cloud;
  if (l && c && !l.not_run && !c.not_run && l.outcome && c.outcome) { both++; if (l.outcome === c.outcome) agree++; }
});
table(['judge', 'passed', 'declined', 'referred', 'no answer'],
  ['local', 'cloud'].map((k) => [k, judge[k].pass || 0, judge[k].decline || 0, judge[k].refer || 0, judge[k].failed || 0]));
console.log('  Both judged ' + both + ' trials and gave the same outcome on ' + agree + '.');
console.log('');

// ── the earlier parts ───────────────────────────────────────────────────
console.log('EARLIER PARTS (trials each stopped)');
const stops = { 'client screening': 0, 'safety check': 0, 'small remover': 0, 'large remover': 0 };
all.forEach((t) => {
  const r = t.result;
  if ((r.stage1_on_page && r.stage1_on_page.refuse) || (r.stage1 && r.stage1.refuse)) stops['client screening']++;
  if (r.safety && r.safety.verdict && r.safety.verdict !== 'pass') stops['safety check']++;
  if (r.stage2 && r.stage2.verdict && r.stage2.verdict !== 'pass') stops['small remover']++;
  if (r.stage3 && r.stage3.verdict && r.stage3.verdict !== 'pass') stops['large remover']++;
});
table(['part', 'stopped'], Object.keys(stops).map((k) => [k, stops[k]]));
