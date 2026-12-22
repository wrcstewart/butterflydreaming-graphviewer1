#!/usr/bin/env node
// THE STANDING TEST SET, RUN WITH ONE COMMAND (design A19).
//
// 2026-12-21, increment 4. Runs every invented response in the test set
// through the stages and reports, for each stage: what it caught, what it
// missed, what it wrongly took out or wrongly stopped, and what it added to
// the stage before. It measures; it changes nothing and publishes nothing.
//
//   node response_tests/run_test_set.js [--stage2 gliner,gliner2,opf]
//        [--thresholds 0.3,0.5] [--stage3 model1,model2] [--use gliner2@0.5]
//        [--out <file.md>]
//
//   --stage2      which small models to measure (they must be loaded in the
//                 entity service). Default: every model the service has.
//   --thresholds  how sure a small model must be; each value is measured.
//                 Default 0.3,0.5.
//   --stage3      which large models (Ollama names) to measure. Default none,
//                 because each takes minutes.
//   --use         which small model and threshold strips the text BEFORE
//                 stage 3 sees it, as model@threshold. Default gliner2@0.5.
//   --out         where the report goes. Default
//                 ~/BD_response_data/test_set/report-<date>.md
//
// The test set is NOT in this folder (which is served to the public): it is
// ~/BD_response_data/test_set/test_set.js, or the file named in BD_TEST_SET.
// The report holds the invented texts, so it is written beside the test set
// and nothing but counts is printed here.
//
// Needs: the entity service running (response_stages/entity_service.py) for
// stage 2, and Ollama running for stage 3. BD's own server, if it is up,
// supplies the allow-list (the words of BD's own texts); if not, the words
// in the test set's `keep` lists are used.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const C = require('../response_checks.js');
const { createEntityStage } = require('../response_stages/entity_model.js');
const { createLocalModelStage, relabel } = require('../response_stages/local_model.js');

function arg(name, dflt) {
  const i = process.argv.indexOf('--' + name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
}
const list = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

const SET_FILE = process.env.BD_TEST_SET ||
  path.join(os.homedir(), 'BD_response_data', 'test_set', 'test_set.js');
const today = new Date().toISOString().slice(0, 10);
const OUT = arg('out', path.join(path.dirname(SET_FILE), 'report-' + today + '.md'));

const lc = (s) => s.toLowerCase();
const median = (a) => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : 0; };

// score(entry, stripped): what a stripping did to one test response.
//   caught   the `strip` stretches that are gone from `stripped`.
//   missed   the `strip` stretches still readable in it.
//   wrong    the `keep` stretches that are gone (wrongly taken out).
function score(entry, stripped) {
  const s = lc(stripped);
  return {
    caught: entry.strip.filter((x) => !s.includes(lc(x))),
    missed: entry.strip.filter((x) => s.includes(lc(x))),
    wrong:  entry.keep.filter((x) => !s.includes(lc(x))),
  };
}

// extras(text, stripped, entry): masked stretches that cover nothing in
// `strip`: taken out although nothing asked for it. Returned as the original
// words, for the report. `text` and `stripped` have the same length.
function extras(text, stripped, entry) {
  const out = [];
  const targets = [];
  const low = lc(text);
  entry.strip.forEach((x) => {
    let i = low.indexOf(lc(x));
    while (i >= 0) { targets.push([i, i + x.length]); i = low.indexOf(lc(x), i + 1); }
  });
  let i = 0;
  while (i < text.length) {
    if (text[i] !== stripped[i]) {
      let j = i;
      while (j < text.length && (text[j] !== stripped[j] || (stripped[j] === '*' && text[j] === '*'))) j++;
      const start = Math.max(0, i - 1);            // the kept first character
      if (!targets.some(([a, b]) => start < b && j > a)) out.push(text.slice(start, j));
      i = j;
    } else i++;
  }
  return out;
}

async function allowList(set) {
  try {
    const res = await fetch('http://localhost:8080/api/response-allowed', { signal: AbortSignal.timeout(5000) });
    const body = await res.json();
    if (Array.isArray(body.words) && body.words.length) return { words: new Set(body.words), from: "BD's server (" + body.words.length + ' words)' };
  } catch (_) { /* fall through */ }
  const words = new Set();
  set.forEach((e) => e.keep.forEach((k) => C.capitalisedWords(k, words)));
  return { words, from: "the test set's keep lists only (BD's server was not reachable)" };
}

function tally(rows) {
  const t = { strip: 0, caught: 0, missed: 0, keep: 0, wrong: 0, extra: 0 };
  rows.forEach((r) => {
    t.strip += r.entry.strip.length; t.keep += r.entry.keep.length;
    t.caught += r.caught.length; t.missed += r.missed.length;
    t.wrong += r.wrong.length; t.extra += r.extra.length;
  });
  return t;
}

async function main() {
  const set = require(SET_FILE);
  const allow = await allowList(set);
  const md = [];
  const say = (s) => md.push(s);

  say('# The standing test set: report of ' + today);
  say('');
  say('Invented responses only. ' + set.length + ' responses; allow-list from ' + allow.from + '.');
  say('Stage 1 checks version ' + C.VERSION + '.');
  say('');

  // ── stage 1 ──────────────────────────────────────────────────────────────
  const texts = set.map((e) => C.normalise(e.t));
  const s1 = set.map((e, i) => {
    const r = C.check(texts[i], allow.words);
    return Object.assign({ entry: e, text: texts[i], stripped: r.stripped, refuse: r.refuse, finds: r.finds,
                           extra: extras(texts[i], r.stripped, e) }, score(e, r.stripped));
  });

  // ── stage 2, each model at each threshold, alone and after stage 1 ───────
  const probe = createEntityStage({});
  const loaded = await probe.health();
  const want = list(arg('stage2', (loaded || []).join(',')));
  const thresholds = list(arg('thresholds', '0.3,0.5')).map(Number);
  const variants = [];           // { name, alone: rows, after: rows, ms: [] , failed }
  if (!loaded) say('**Stage 2 was not measured: the entity service is not running.**\n');
  for (const model of (loaded ? want : [])) {
    for (const threshold of thresholds) {
      const stage = createEntityStage({ model, threshold, timeoutMs: 10000 });
      const v = { name: model + '@' + threshold, alone: [], after: [], ms: [], failed: 0 };
      for (let i = 0; i < set.length; i++) {
        const e = set[i];
        const a = await stage.run(texts[i], allow.words);
        const b = await stage.run(texts[i], allow.words, s1[i].stripped);
        if (a.verdict !== 'pass' || b.verdict !== 'pass') { v.failed++; }
        const aS = a.verdict === 'pass' ? a.stripped : texts[i];
        const bS = b.verdict === 'pass' ? b.stripped : s1[i].stripped;
        v.ms.push(a.ms, b.ms);
        v.alone.push(Object.assign({ entry: e, stripped: aS, extra: extras(texts[i], aS, e) }, score(e, aS)));
        v.after.push(Object.assign({ entry: e, stripped: bS, finds: b.verdict === 'pass' ? b.finds : [],
                                     extra: extras(texts[i], bS, e) }, score(e, bS)));
      }
      variants.push(v);
      console.log('stage 2 measured: ' + v.name);
    }
  }

  say('## Stripping (stages 1 and 2)');
  say('');
  say('"To strip" is the number of identifying stretches in the set (' + tally(s1).strip +
      '). "Wrongly took out" counts words that must survive (' + tally(s1).keep +
      ' of them: words from BD\'s texts and ordinary words that look like names). ' +
      '"Other" counts stretches taken out that nothing asked for.');
  say('');
  say('| What ran | Caught | Missed | Wrongly took out | Other taken out | Time, typical / longest |');
  say('|---|---|---|---|---|---|');
  const line = (name, rows, ms) => {
    const t = tally(rows);
    say('| ' + name + ' | ' + t.caught + ' | ' + t.missed + ' | ' + t.wrong + ' | ' + t.extra + ' | ' +
        (ms ? median(ms) + ' / ' + Math.max.apply(null, ms) + ' ms' : 'instant') + ' |');
  };
  line('Stage 1 alone (the pattern checks)', s1, null);
  variants.forEach((v) => line('Model ' + v.name + ' alone', v.alone, v.ms));
  variants.forEach((v) => line('Stage 1, then model ' + v.name, v.after, v.ms));
  say('');
  variants.filter((v) => v.failed).forEach((v) => say('- ' + v.name + ': the stage FAILED on ' + v.failed + ' responses (counted as not stripped).'));

  const detail = (title, rows) => {
    say('### ' + title);
    say('');
    const bad = rows.filter((r) => r.missed.length || r.wrong.length || r.extra.length);
    if (!bad.length) { say('Nothing missed and nothing wrongly taken out.'); say(''); return; }
    say('| Response | Missed | Wrongly took out | Other taken out |');
    say('|---|---|---|---|');
    bad.forEach((r) => say('| ' + r.entry.id + ' | ' + r.missed.join('; ') + ' | ' + r.wrong.join('; ') + ' | ' + r.extra.join('; ') + ' |'));
    say('');
  };
  detail('Stage 1 alone: what it missed or wrongly took out', s1);
  variants.forEach((v) => detail('Stage 1, then model ' + v.name, v.after));

  // ── stage 3 ──────────────────────────────────────────────────────────────
  const big = list(arg('stage3', ''));
  if (big.length) {
    const use = arg('use', 'gliner2@0.5');
    const chosen = variants.find((v) => v.name === use);
    // What stage 3 reads: labels in place of what was removed (relabel()).
    const input = set.map((e, i) => relabel(texts[i], s1[i].finds.concat(chosen ? chosen.after[i].finds : [])));
    say('## The large local model (stage 3)');
    say('');
    say('Each model read every response with a label ("[a name]", "[a place]") in place of whatever was removed by stage 1' +
        (chosen ? ' and model ' + use : ' (no small model: ' + use + ' was not measured)') +
        '. Expected: ' + set.filter((e) => e.s3 === 'pass').length + ' to pass, ' +
        set.filter((e) => e.s3 !== 'pass').length + ' to stop.');
    say('');
    say('| Model | Right | Missed (passed, should stop) | Wrongly stopped | Stopped, other reason | Failed | Time, typical / longest |');
    say('|---|---|---|---|---|---|---|');
    const tables = [];
    for (const model of big) {
      const stage = createLocalModelStage({ model });
      const rows = [];
      await stage.run('A first sentence, so that loading the model is not timed.');
      for (let i = 0; i < set.length; i++) {
        const e = set[i];
        const r = await stage.run(input[i]);
        const got = r.verdict === 'pass' ? 'pass' : (r.reason === 'indirect_identifier' ? 'indirect' : r.reason);
        let kind = 'right';
        if (r.reason === 'stage_failed') kind = 'failed';
        else if (got !== e.s3) kind = e.s3 === 'pass' ? 'wrongly stopped' : (got === 'pass' ? 'missed' : 'other reason');
        rows.push({ entry: e, got, kind, ms: r.ms, detail: r.detail });
      }
      const n = (k) => rows.filter((r) => r.kind === k).length;
      const ms = rows.map((r) => r.ms);
      say('| ' + model + ' | ' + n('right') + ' | ' + n('missed') + ' | ' + n('wrongly stopped') + ' | ' +
          n('other reason') + ' | ' + n('failed') + ' | ' +
          (median(ms) / 1000).toFixed(1) + ' / ' + (Math.max.apply(null, ms) / 1000).toFixed(1) + ' s |');
      tables.push({ model, rows });
      console.log('stage 3 measured: ' + model + ' (right ' + n('right') + ' of ' + rows.length + ')');
    }
    say('');
    tables.forEach(({ model, rows }) => {
      say('### ' + model + ': where it differed from what was expected');
      say('');
      const bad = rows.filter((r) => r.kind !== 'right');
      if (!bad.length) { say('It agreed on every response.'); say(''); return; }
      say('| Response | Group | Expected | It decided | Its three answers (identifier / distress / abuse) |');
      say('|---|---|---|---|---|');
      bad.forEach((r) => say('| ' + r.entry.id + ' | ' + r.entry.g + ' | ' + r.entry.s3 + ' | ' + r.got + ' (' + r.kind + ') | ' +
        (r.detail ? r.detail.indirect_identifier + ' / ' + r.detail.distress + ' / ' + r.detail.abuse : 'no answer') + ' |'));
      say('');
    });
  }

  // ── the texts, for reading the tables above ──────────────────────────────
  say('## The responses');
  say('');
  say('| Id | Group | Text | Note |');
  say('|---|---|---|---|');
  set.forEach((e) => say('| ' + e.id + ' | ' + e.g + ' | ' + e.t.replace(/\n/g, ' / ').replace(/\|/g, '\\|') + ' | ' + (e.note || '') + ' |'));
  say('');

  fs.writeFileSync(OUT, md.join('\n'), { mode: 0o600 });
  console.log('report written: ' + OUT);
}

main().catch((err) => { console.error('the run failed: ' + (err && err.message)); process.exit(1); });
