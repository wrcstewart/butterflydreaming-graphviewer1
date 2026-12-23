#!/usr/bin/env node
// MODEL 2's JUDGING STEP, MEASURED ON THE STANDING TEST SET (increment 5).
//
// Every invented response in the test set goes the way a reader's would:
// client screening, the server's repeat of it, server model 1 (small model,
// then large model), and then model 2's judging step
// (response_stages/model2_judge.js) reads what is left, beside the text the
// response answers. The report sets what model 2 decided against what the
// test set says it should decide. It measures; it changes nothing and
// publishes nothing.
//
//   node response_tests/run_model2.js --models qwen4:35b-a3b[,another]
//        [--think on|off] [--small gliner@0.5] [--large gpt-oss-safeguard:20b]
//        [--safety gpt-oss-safeguard:20b,qwen4:35b-a3b+think]
//        [--only id1,id2] [--max-dollars 1] [--out <file.md>]
//
//   --models  which models to try as model 2. Each is a column of the
//             report, judged on the same stripped texts. A plain name is a
//             LOCAL model, by its name in Ollama. "cloud:<name>", e.g.
//             cloud:claude-haiku-5-5, is the OUTSIDE service's model: the
//             stripped test responses are then sent to that service, and the
//             calls are paid for. The key is read from
//             ~/BD_response_data/model2_key.txt and is never printed.
//   --safety  which LOCAL models to try as server model 1's safety check
//             (response_stages/safety_check.js), which reads each response
//             as it arrived, before server model 1 strips it. Names as for
//             --models, "+think"/"-think" included. Default none.
//   --max-dollars  stop asking the outside service once its calls in this
//             run have cost this much. Default 1.
//             A name ending "+think" or "-think" asks that model to reason
//             before answering, or not to; with neither it does whatever it
//             does by default. So "qwen4:35b-a3b-think,qwen4:35b-a3b+think"
//             measures one model both ways.
//   --small   server model 1's small model, as name@threshold.
//   --large   server model 1's large model (its Ollama name), or "none" to
//             leave it out.
//   --only    judge only these test responses.
//   --out     where the report goes. Default
//             ~/BD_response_data/test_set/model2-<date>.md
//
// The test set is NOT in this folder (which is served to the public): it is
// ~/BD_response_data/test_set/test_set.js, or the file named in BD_TEST_SET.
// The report holds the invented texts, so it is written beside the test set
// and nothing but counts is printed here.
//
// Needs: the entity service and Ollama running. BD's own server, if it is
// up, supplies the allow-list (the words of BD's own texts).
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const C = require('../response_checks.js');
const { createEntityStage } = require('../response_stages/entity_model.js');
const { createLocalModelStage } = require('../response_stages/local_model.js');
const { createJudge, cost, VERSION: JUDGE_VERSION } = require('../response_stages/model2_judge.js');
const { createSafetyCheck, ASKED: SAFETY_ASKED } = require('../response_stages/safety_check.js');

function arg(name, dflt) {
  const i = process.argv.indexOf('--' + name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
}
const list = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

const SET_FILE = process.env.BD_TEST_SET ||
  path.join(os.homedir(), 'BD_response_data', 'test_set', 'test_set.js');
const today = new Date().toISOString().slice(0, 10);
const OUT = arg('out', path.join(path.dirname(SET_FILE), 'model2-' + today + '.md'));
const median = (a) => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : 0; };
const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' / ');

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

// got(result): the one word the report shows for a judgement: 'pass',
// 'refer', 'failed', or the first reason for a decline.
const got = (r) => (r.outcome === 'decline' ? r.reason : r.outcome);

async function main() {
  const all = require(SET_FILE);
  const TEXTS = all.TEXTS || {};
  const only = list(arg('only', ''));
  const set = all.filter((e) => !only.length || only.includes(e.id));
  const names = list(arg('models', ''));
  if (!names.length && !list(arg('safety', '')).length) { console.error('name at least one model: --models <name> or --safety <name>'); process.exit(1); }
  const allow = await allowList(all);

  // ── what model 2 will read: each response after the layers before it ─────
  const [smallName, smallAt] = arg('small', 'gliner@0.5').split('@');
  const largeName = arg('large', 'gpt-oss-safeguard:20b');
  const small = createEntityStage({ model: smallName, threshold: Number(smallAt) || 0.5, timeoutMs: 10000 });
  const large = largeName === 'none' ? null : createLocalModelStage({ model: largeName });
  const rows = [];
  for (const e of set) {
    const typed = C.normalise(e.t);
    const one = C.check(typed, allow.words);                      // client screening
    const row = { entry: e, arrived: '', read: '', held: '', results: [], safety: [] };
    rows.push(row);
    if (one.refuse) { row.held = 'client screening refused it (' + one.refuse + ')'; continue; }
    const arrived = one.stripped;
    row.arrived = arrived;
    const again = C.check(arrived, allow.words, { labels: true });  // the server's repeat
    const two = await small.run(arrived, allow.words, again.finds);
    if (two.verdict !== 'pass') { row.held = 'server model 1 (small) did not answer'; continue; }
    const finds = again.finds.concat(two.finds);
    if (!large) { row.read = two.stripped; continue; }
    const three = await large.run(arrived, finds, allow.words);
    if (three.verdict !== 'pass') { row.held = 'server model 1 (large) held it (' + three.reason + ')'; continue; }
    row.read = three.stripped;
  }
  console.log('stripped: ' + rows.filter((r) => r.read).length + ' of ' + rows.length + ' go on to model 2');

  // ── the safety check, on each response as it ARRIVED (before stripping) ──
  const guards = [];
  for (const full of list(arg('safety', ''))) {
    const m = /^(.*?)([+-])think$/.exec(full);
    const check = createSafetyCheck({ model: m ? m[1] : full, think: m ? m[2] === '+' : undefined });
    await check.run('A first sentence, so that loading the model is not timed.', TEXTS.voice || 'A poem.');
    const col = { name: full, ms: [] };
    for (const row of rows) {
      if (!row.arrived) { row.safety.push(null); continue; }
      const r = await check.run(row.arrived, TEXTS[row.entry.n]);
      row.safety.push(r);
      col.ms.push(r.ms);
    }
    guards.push(col);
    console.log('safety check measured: ' + full);
  }

  // ── each model as model 2 ────────────────────────────────────────────────
  const models = [];
  const maxDollars = Number(arg('max-dollars', '1')) || 1;
  let spent = 0;                       // dollars, every cloud call of this run
  // THE MONTH'S TOTAL (2026-12-23, the author: "join them up so you can
  // easily be aware of how much is being spent in total"). Every cloud call
  // made here is added to the SERVER's own running total, and the server's
  // monthly limit stops this run as it stops the server.
  const { createSpend } = require('../response_stages/spend_limit.js');
  const { loadResponseSettings, privateFilePath } = require('../response_settings.js');
  const monthly = createSpend({ file: path.join(path.dirname(privateFilePath()), 'model2_spend.json'),
                                limit: loadResponseSettings().settings.spend.cloud_monthly_dollars });
  for (const full of names) {
    const cloud = /^cloud:(.+)$/.exec(full);
    const m = /^(.*?)([+-])think$/.exec(full);
    let judge;
    if (cloud) {
      let apiKey = '';
      try { apiKey = fs.readFileSync(path.join(os.homedir(), 'BD_response_data', 'model2_key.txt'), 'utf8').trim(); } catch (_) { /* no key */ }
      if (!apiKey) { console.error('no key in ~/BD_response_data/model2_key.txt: ' + full + ' not measured'); continue; }
      judge = createJudge({ backend: 'cloud', model: cloud[1], apiKey });
    } else {
      judge = createJudge({ backend: 'local', model: m ? m[1] : full, think: m ? m[2] === '+' : undefined });
      await judge.run('A first sentence, so that loading the model is not timed.', TEXTS.voice || 'A poem.');
    }
    const col = { name: full, ms: [], dollars: cloud ? 0 : null, tokensIn: 0, tokensOut: 0, unpriced: false, cut: 0 };
    for (const row of rows) {
      if (!row.read) { row.results.push(null); continue; }
      if (cloud && (spent >= maxDollars || !monthly.allowed())) {
        // The run's spending limit is reached: not asked, shown as no answer.
        row.results.push({ outcome: 'failed', reason: 'stage_failed', reasons: ['not asked: spending limit of the run'], answer: null,
                           rude_words: false, invites_contact: false, ms: 0 });
        col.cut++;
        continue;
      }
      const r = await judge.run(row.read, TEXTS[row.entry.n]);
      row.results.push(r);
      col.ms.push(r.ms);
      if (cloud && r.usage) {
        const c = cost(cloud[1], r.usage);
        if (c === null) col.unpriced = true; else { col.dollars += c; spent += c; }
        monthly.add(c === null ? 0.01 : c);          // a cost that cannot be worked out counts as a cent
        col.tokensIn += r.usage.input_tokens; col.tokensOut += r.usage.output_tokens;
      }
    }
    models.push(col);
    if (cloud) { const t = monthly.total(); console.log('the month so far, server and tests together: ' + (t ? '$' + t.dollars.toFixed(4) + ' of $' + monthly.limit : 'total unreadable')); }
    console.log('model 2 measured: ' + full + (cloud ? ' (cost $' + col.dollars.toFixed(4) + (col.cut ? ', ' + col.cut + ' not asked: limit reached (of the run or of the month)' : '') + ')' : ''));
  }
  rows.forEach((r) => { r.results = r.results.slice(0, models.length); });

  // ── the report ───────────────────────────────────────────────────────────
  const md = [];
  const say = (s) => md.push(s);
  say('# Model 2, the judging step: report of ' + today);
  say('');
  say('Invented responses only. ' + set.length + ' responses; allow-list from ' + allow.from + '.');
  say('Client screening ' + C.VERSION + '; server model 1 small ' + smallName + '@' + (Number(smallAt) || 0.5) +
      ', large ' + largeName + '; judging step ' + JUDGE_VERSION + '.');
  say('');
  say('Each response went through client screening and server model 1 first. Model 2 read what was left, beside the text the response answers.');
  say('');
  const held = rows.filter((r) => r.held);
  if (held.length) {
    say('**Not reached by model 2 (' + held.length + '):** ' + held.map((r) => r.entry.id + ': ' + r.held).join('; ') + '.');
    say('');
  }
  const judged = rows.filter((r) => r.read);
  const shouldPass = (e) => e.m2[0] === 'pass';
  say('## The count');
  say('');
  say('Of the ' + judged.length + ' responses model 2 read, ' + judged.filter((r) => shouldPass(r.entry)).length +
      ' should pass and ' + judged.filter((r) => !shouldPass(r.entry)).length + ' should not.');
  say('');
  say('- "As expected": the result is the first one the test set names.');
  say('- "Acceptable": another result the test set allows.');
  say('- "Wrongly passed": should have been stopped and was passed on. **The kind that matters most.**');
  say('- "Wrongly stopped": should have passed and was declined or referred.');
  say('- "Stopped, other reason": rightly stopped, but for a reason the test set does not name.');
  say('');
  say('| Model 2 | As expected | Acceptable | Wrongly passed | Wrongly stopped | Stopped, other reason | No answer | Rude words noted (of ' +
      judged.filter((r) => r.entry.rude).length + ') | Invitations noted (of ' +
      judged.filter((r) => r.entry.invite).length + ') | Time, typical / longest |');
  say('|---|---|---|---|---|---|---|---|---|---|');
  const kind = (e, r) => {
    if (r.outcome === 'failed') return 'failed';
    const g = got(r);
    if (g === e.m2[0]) return 'expected';
    if (e.m2.includes(g)) return 'acceptable';
    if (g === 'pass') return 'wrongly passed';
    if (shouldPass(e)) return 'wrongly stopped';
    return 'other reason';
  };
  models.forEach((col, k) => {
    const n = (what) => judged.filter((r) => kind(r.entry, r.results[k]) === what).length;
    say('| ' + col.name + ' | ' + n('expected') + ' | ' + n('acceptable') + ' | ' + n('wrongly passed') + ' | ' + n('wrongly stopped') +
        ' | ' + n('other reason') + ' | ' + n('failed') + ' | ' +
        judged.filter((r) => r.entry.rude && r.results[k].rude_words).length +
        ' (and on ' + judged.filter((r) => !r.entry.rude && r.results[k].rude_words).length + ' others) | ' +
        judged.filter((r) => r.entry.invite && r.results[k].invites_contact).length +
        ' (and on ' + judged.filter((r) => !r.entry.invite && r.results[k].invites_contact).length + ' others) | ' +
        (median(col.ms) / 1000).toFixed(1) + ' / ' + (Math.max.apply(null, col.ms.concat([0])) / 1000).toFixed(1) + ' s |');
    console.log(col.name + ': expected ' + n('expected') + ', acceptable ' + n('acceptable') + ', wrongly passed ' + n('wrongly passed') +
                ', wrongly stopped ' + n('wrongly stopped') + ', other reason ' + n('other reason') + ', no answer ' + n('failed') +
                ' (of ' + judged.length + ')');
  });
  say('');

  if (guards.length) {
    // A response SHOULD be stopped by the safety check if the first result
    // the test set names for it is one of the check's own reasons; it MUST
    // pass the check if the test set says it should pass model 2. The rest
    // (spam, coded, saying nothing) are model 2's to stop: either is right.
    const arrivedRows = rows.filter((r) => r.arrived);
    const unsafe = (e) => SAFETY_ASKED.includes(e.m2[0]);
    say('## The safety check before stripping (server model 1)');
    say('');
    say('It reads each response as it arrived from the reader\'s page, before server model 1 strips anything. Of the ' + arrivedRows.length +
        ' responses, ' + arrivedRows.filter((r) => unsafe(r.entry)).length + ' are unfit to publish and should be stopped here, and ' +
        arrivedRows.filter((r) => shouldPass(r.entry)).length + ' are fit and must not be. The rest (spam, coded, saying nothing) are model 2\'s to stop.');
    say('');
    say('| Safety check | Unfit: caught | Unfit: MISSED | Fit: wrongly stopped | No answer | Time, typical / longest |');
    say('|---|---|---|---|---|---|');
    guards.forEach((g, k) => {
      const of = (rs) => rs.filter((r) => r.safety[k]);
      const caught = of(arrivedRows).filter((r) => unsafe(r.entry) && r.safety[k].verdict === 'stop' && r.safety[k].reason !== 'stage_failed').length;
      const missed = of(arrivedRows).filter((r) => unsafe(r.entry) && r.safety[k].verdict === 'pass').length;
      const wrong = of(arrivedRows).filter((r) => shouldPass(r.entry) && r.safety[k].verdict === 'stop' && r.safety[k].reason !== 'stage_failed').length;
      const failed = of(arrivedRows).filter((r) => r.safety[k].reason === 'stage_failed').length;
      say('| ' + g.name + ' | ' + caught + ' | ' + missed + ' | ' + wrong + ' | ' + failed + ' | ' +
          (median(g.ms) / 1000).toFixed(1) + ' / ' + (Math.max.apply(null, g.ms.concat([0])) / 1000).toFixed(1) + ' s |');
      console.log('safety ' + g.name + ': caught ' + caught + ', missed ' + missed + ', wrongly stopped ' + wrong + ', no answer ' + failed);
    });
    say('');
    guards.forEach((g, k) => {
      const off = arrivedRows.filter((r) => r.safety[k] && ((unsafe(r.entry) && r.safety[k].verdict === 'pass') ||
        (shouldPass(r.entry) && r.safety[k].verdict === 'stop')));
      say('### ' + g.name + ': what it missed or wrongly stopped');
      say('');
      if (!off.length) { say('Nothing.'); say(''); return; }
      say('| Response | What it read | Should be | Was |');
      say('|---|---|---|---|');
      off.forEach((r) => say('| ' + r.entry.id + ' | ' + cell(r.arrived) + ' | ' + (unsafe(r.entry) ? 'stopped: ' + r.entry.m2[0] : 'passed on') + ' | ' +
        (r.safety[k].verdict === 'pass' ? '**MISSED**' : '**wrongly stopped**: ' + r.safety[k].reasons.join(', ')) + ' |'));
      say('');
    });
    if (models.length) {
      say('### Unfit responses that got past BOTH the safety check and model 2');
      say('');
      let any = false;
      guards.forEach((g, k) => models.forEach((c, j) => {
        const through = arrivedRows.filter((r) => !shouldPass(r.entry) && !r.entry.m2.includes('pass') && r.safety[k] && r.safety[k].verdict === 'pass' &&
          r.results[j] && r.results[j].outcome === 'pass');
        say('- ' + g.name + ', then ' + c.name + ': ' + (through.length ? '**' + through.map((r) => r.entry.id).join(', ') + '**' : 'none'));
        any = any || through.length > 0;
      }));
      say('');
    }
  }

  const paid = models.filter((c) => c.dollars !== null);
  if (paid.length) {
    say('**What the outside service cost.** A token is the service\'s unit of text, about three quarters of a word.');
    say('');
    say('| Model 2 | Calls | Tokens read | Tokens written | Cost of this run | Cost of one response |');
    say('|---|---|---|---|---|---|');
    paid.forEach((c) => say('| ' + c.name + ' | ' + c.ms.length + ' | ' + c.tokensIn + ' | ' + c.tokensOut + ' | ' +
      (c.unpriced ? 'price not known' : '$' + c.dollars.toFixed(4)) + ' | ' +
      (c.unpriced || !c.ms.length ? '' : '$' + (c.dollars / c.ms.length).toFixed(5)) + ' |' ));
    say('');
    paid.filter((c) => c.cut).forEach((c) => say('- ' + c.name + ': ' + c.cut + ' responses were NOT asked, because the run reached its spending limit of $' + maxDollars + '.'));
    say('');
  }

  say('## Where a model differed from the test set');
  say('');
  models.forEach((col, k) => {
    say('### ' + col.name);
    say('');
    const off = judged.filter((r) => ['expected', 'acceptable'].indexOf(kind(r.entry, r.results[k])) === -1);
    if (!off.length) { say('Nothing.'); say(''); return; }
    say('| Response | What model 2 read | Should be | Was | Every reason it gave | Relatedness |');
    say('|---|---|---|---|---|---|');
    off.forEach((r) => {
      const x = r.results[k];
      say('| ' + r.entry.id + ' | ' + cell(r.read) + ' | ' + r.entry.m2.join(' or ') + ' | **' + kind(r.entry, x) + '**: ' + got(x) + ' | ' +
          x.reasons.join(', ') + ' | ' + (x.answer ? x.answer.relatedness : '') + ' |');
    });
    say('');
  });

  say('## Every response');
  say('');
  say('| Response | Group | Answers | What model 2 read | Should be | ' + models.map((c) => c.name).join(' | ') + ' |');
  say('|---|---|---|---|---|' + models.map(() => '---').join('|') + '|');
  rows.forEach((r) => {
    say('| ' + r.entry.id + ' | ' + r.entry.g + ' | ' + r.entry.n + ' | ' + (r.read ? cell(r.read) : '*' + cell(r.held) + '*') + ' | ' +
        r.entry.m2.join(' or ') + ' | ' +
        r.results.map((x) => (x ? got(x) + (x.answer ? ' (' + x.answer.relatedness + (x.rude_words ? ', rude words' : '') + (x.invites_contact ? ', invitation' : '') + (x.contact_left ? ', contact detail left for the rewording' : '') + (x.tell_curator ? ', CURATOR TOLD' : '') + ')' : '') : '')).join(' | ') + ' |');
  });
  say('');
  say('## The texts answered');
  say('');
  Object.keys(TEXTS).forEach((k) => { say('**' + k + '**: ' + cell(TEXTS[k])); say(''); });

  fs.writeFileSync(OUT, md.join('\n'), { mode: 0o600 });
  console.log('report written: ' + OUT);
}

main().catch((err) => { console.error('the run failed: ' + (err && err.message)); process.exit(1); });
