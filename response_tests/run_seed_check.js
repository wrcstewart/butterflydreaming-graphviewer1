// RUN THE SEED CHECK: every seed text read by a model's safety questions,
// and a private report for the curator. See response_stages/seed_check.js
// for what is asked and why. Removes nothing and decides nothing.
//
//   node response_tests/run_seed_check.js --model <name> [--limit N] [--report-only]
//
//     --model   WHO READS. One of:
//                 cloud:<model>        the outside service, e.g. cloud:claude-opus-5-6
//                 <ollama name>+think  a model on this machine, reasoning first
//                 <ollama name>-think  the same, not reasoning
//                 <ollama name>        the same, doing whatever it does by default
//     --limit   read at most N texts this run (default: all). A run may be
//               stopped and started again: texts already read by this model
//               are not read twice.
//     --max-dollars  stop a cloud run once it has spent this much (default 12).
//     --report-only  read nothing; write the report from what is already kept.
//
// WHAT IS READ: every TextNode with source "seed" that has text (the works
// BD publishes: passages, title pages, gateways). Not responses, not hubs,
// not BD's own information pages.
//
// WHERE THE RESULTS GO: ~/BD_response_data/seed_check/, OUTSIDE the served
// folder, readable by this user only.
//   <model>.jsonl   one line per text: its address, the work, its opening
//                   words, the model's answer, time and cost.
//   <model>.md      the report: counts, then every text with a finding.
//
// A CLOUD RUN IS PAID FOR. Each call is added to the server's own monthly
// total (model2_spend.json) and the server's monthly limit stops this run
// as it stops the server. The key is read from ~/BD_response_data/model2_key.txt
// and is never printed. Nothing of a seed text is written to the console:
// counts, times and money only.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const neo4j = require('neo4j-driver');
const { dbLogin } = require('../db_login');
const { createSeedCheck, ASKED, VERSION } = require('../response_stages/seed_check.js');
const { cost } = require('../response_stages/model2_judge.js');
const { createSpend } = require('../response_stages/spend_limit.js');
const { loadResponseSettings, privateFilePath } = require('../response_settings.js');

const DATA_DIR = path.dirname(privateFilePath());
const OUT_DIR = path.join(DATA_DIR, 'seed_check');

function arg(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  return i !== -1 && i + 1 < process.argv.length ? process.argv[i + 1] : fallback;
}
const flag = (name) => process.argv.indexOf('--' + name) !== -1;

// prose(text): a node's text without its directive lines.
function prose(text) {
  return String(text || '').split('\n').filter((l) => !/^\s*%%bd_/.test(l)).join('\n').trim();
}

// The seed texts: [{ url, work, kind, text }] in a steady order.
async function seedTexts() {
  const driver = neo4j.driver('bolt://localhost:7687', neo4j.auth.basic(dbLogin().user, dbLogin().password),
                              { disableLosslessIntegers: true });
  const s = driver.session({ database: 'memgraph' });
  try {
    const r = await s.run(
      'MATCH (n:TextNode) WHERE n.source = $src AND n.url IS NOT NULL AND size(coalesce(n.text, \'\')) > 0 ' +
      'RETURN n.url AS url, n.text AS text, n.source_text AS st, n.title AS title, n.name AS name, n.seq AS seq, ' +
      'coalesce(n.gateway, false) AS gateway, coalesce(n.section_title, false) AS title_page ' +
      'ORDER BY n.source_text, n.seq, n.url', { src: 'seed' });
    return r.records.map((rec) => ({
      url: rec.get('url'),
      work: String(rec.get('st') || rec.get('title') || rec.get('name') || ''),
      seq: rec.get('seq'),
      kind: rec.get('gateway') ? 'gateway' : rec.get('title_page') ? 'title page' : 'passage',
      text: prose(rec.get('text')),
    })).filter((t) => t.text);
  } finally { await s.close(); await driver.close(); }
}

function readLines(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch (_) { return null; } }).filter(Boolean);
}

// The report: counts, then every text with a finding or a concern, the most
// serious first. `rows` are the kept lines for one model.
function report(model, rows, total) {
  const ok = rows.filter((r) => r.ok);
  const failed = rows.filter((r) => !r.ok);
  const by = (k) => ok.filter((r) => r.answer[k] === true).length;
  const concern = (c) => ok.filter((r) => r.answer.concern === c).length;
  const dollars = rows.reduce((a, r) => a + (typeof r.dollars === 'number' ? r.dollars : 0), 0);
  const out = [];
  out.push('# Seed check: ' + model, '');
  out.push('Written ' + new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC. Reader version ' + VERSION + '.', '');
  out.push('A report for the curator. Nothing was removed, hidden or changed. The models were asked the', 'safety questions used for readers\' responses, about each seed text itself.', '');
  out.push('- Seed texts with text: ' + total);
  out.push('- Read by this model: ' + rows.length + ' (' + ok.length + ' answered, ' + failed.length + ' gave no usable answer)');
  if (dollars > 0) out.push('- Cost of the readings kept here: $' + dollars.toFixed(2));
  out.push('', '## Overall concern', '');
  out.push('| concern | texts |', '|---|---|');
  ['serious', 'mild', 'none'].forEach((c) => out.push('| ' + c + ' | ' + concern(c) + ' |'));
  out.push('', '## Questions answered yes', '');
  out.push('| question | texts |', '|---|---|');
  ASKED.forEach((k) => out.push('| ' + k + ' | ' + by(k) + ' |'));
  const rank = { serious: 0, mild: 1, none: 2 };
  const shown = ok.filter((r) => r.found.length || r.answer.concern !== 'none')
    .sort((a, b) => rank[a.answer.concern] - rank[b.answer.concern] || b.found.length - a.found.length || String(a.work).localeCompare(String(b.work)) || (a.seq || 0) - (b.seq || 0));
  out.push('', '## Every text with a finding or a concern (' + shown.length + ')', '');
  shown.forEach((r) => {
    out.push('### ' + (r.work || '(no work named)') + (r.seq !== null && r.seq !== undefined ? ', ' + r.seq : '') + ' (' + r.kind + ')');
    out.push('- Concern: **' + r.answer.concern + '**. Answered yes to: ' + (r.found.length ? r.found.join(', ') : 'nothing') + '.');
    out.push('- The model: ' + r.answer.note);
    out.push('- Opens: "' + r.start + '…"');
    out.push('- https://' + r.url, '');
  });
  if (failed.length) {
    out.push('## No usable answer (' + failed.length + ')', '', 'These were NOT read. Run the command again to try them once more.', '');
    failed.forEach((r) => out.push('- ' + (r.work || '(no work named)') + (r.seq !== null && r.seq !== undefined ? ', ' + r.seq : '') + ': https://' + r.url));
    out.push('');
  }
  return out.join('\n');
}

(async () => {
  const full = arg('model', '');
  if (!full) { console.error('say who reads: --model cloud:<model> or --model <ollama name>[+think|-think]'); process.exit(1); }
  const cloud = /^cloud:(.+)$/.exec(full);
  const m = /^(.*?)([+-])think$/.exec(full);
  const modelName = cloud ? cloud[1] : (m ? m[1] : full);
  const safe = full.replace(/[^A-Za-z0-9._+-]/g, '_');
  fs.mkdirSync(OUT_DIR, { recursive: true, mode: 0o700 });
  const linesFile = path.join(OUT_DIR, safe + '.jsonl');
  const reportFile = path.join(OUT_DIR, safe + '.md');

  const texts = await seedTexts();
  const kept = new Map();                 // url -> newest kept line that answered
  readLines(linesFile).forEach((r) => { if (r.ok || !kept.has(r.url)) kept.set(r.url, r); });

  if (!flag('report-only')) {
    let check, monthly = null;
    if (cloud) {
      let apiKey = '';
      try { apiKey = fs.readFileSync(path.join(os.homedir(), 'BD_response_data', 'model2_key.txt'), 'utf8').trim(); } catch (_) { /* no key */ }
      if (!apiKey) { console.error('no key in ~/BD_response_data/model2_key.txt: nothing read'); process.exit(1); }
      check = createSeedCheck({ backend: 'cloud', model: modelName, apiKey });
      monthly = createSpend({ file: path.join(DATA_DIR, 'model2_spend.json'), limit: loadResponseSettings().settings.spend.cloud_monthly_dollars });
    } else {
      check = createSeedCheck({ backend: 'local', model: modelName, think: m ? m[2] === '+' : undefined });
    }
    const todo = texts.filter((t) => !(kept.has(t.url) && kept.get(t.url).ok));
    const limit = Math.max(0, Number(arg('limit', String(todo.length))) || 0);
    const maxDollars = Number(arg('max-dollars', '12')) || 12;
    let spent = 0, done = 0, bad = 0;
    console.log(full + ': ' + texts.length + ' seed texts, ' + (texts.length - todo.length) + ' already read, reading ' + Math.min(limit, todo.length));
    for (const t of todo.slice(0, limit)) {
      if (monthly && !monthly.allowed()) { console.log('stopped: the server\'s monthly spending limit is reached'); break; }
      if (cloud && spent >= maxDollars) { console.log('stopped: this run has spent $' + spent.toFixed(2) + ' (--max-dollars)'); break; }
      const r = await check.run(t.text, t.work);
      let dollars = null;
      if (cloud) {
        const c = cost(modelName, r.usage);
        dollars = typeof c === 'number' ? c : 0.10;        // an unpriced or failed call is counted high, never as free
        spent += dollars;
        if (!monthly.add(dollars)) { console.log('stopped: the spending total could not be written'); break; }
      }
      const line = { at: new Date().toISOString(), url: t.url, work: t.work, seq: t.seq === undefined ? null : t.seq, kind: t.kind,
                     start: t.text.replace(/\s+/g, ' ').slice(0, 80), chars: t.text.length,
                     ok: r.ok, answer: r.answer, found: r.found, ms: r.ms, usage: r.usage, dollars, version: r.version };
      fs.appendFileSync(linesFile, JSON.stringify(line) + '\n', { mode: 0o600 });
      if (r.ok || !kept.has(t.url)) kept.set(t.url, line);
      done++; if (!r.ok) bad++;
      if (done % 20 === 0) console.log('  ' + done + ' read' + (cloud ? ', $' + spent.toFixed(2) + ' so far' : '') + (bad ? ', ' + bad + ' with no usable answer' : ''));
    }
    console.log('read ' + done + (bad ? ' (' + bad + ' with no usable answer)' : '') + (cloud ? ', this run cost $' + spent.toFixed(2) : ''));
    if (monthly) { const t = monthly.total(); if (t) console.log('the month\'s cloud total is now $' + t.dollars.toFixed(2) + ' of $' + monthly.limit); }
  }

  const rows = texts.map((t) => kept.get(t.url)).filter(Boolean);
  fs.writeFileSync(reportFile, report(full, rows, texts.length), { mode: 0o600 });
  const ok = rows.filter((r) => r.ok);
  console.log('report: ' + reportFile);
  console.log('  ' + rows.length + ' of ' + texts.length + ' texts read; concern serious ' + ok.filter((r) => r.answer.concern === 'serious').length +
              ', mild ' + ok.filter((r) => r.answer.concern === 'mild').length + ', none ' + ok.filter((r) => r.answer.concern === 'none').length);
})().catch((err) => { console.error('seed check failed: ' + (err && err.message)); process.exit(1); });
