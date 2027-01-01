// server.js — ButterflyDreaming Graph Viewer server

const crypto  = require('crypto');
const fs      = require('fs');
const path    = require('path');
const express = require('express');
const { Server: SocketIOServer } = require('socket.io');
const neo4j = require('neo4j-driver');
const { dbLogin } = require('./db_login');   // the login lives in config.js, not here

// Scan project directory for eligible media files (D_ = default, A_ = alternate).
// Restart server to pick up new files.
const mediaFiles = fs.readdirSync('.')
  .filter(f => /^[DA]_.*\.mp3$/i.test(f))
  .sort((a, b) => (a.startsWith('D_') ? 0 : 1) - (b.startsWith('D_') ? 0 : 1) || a.localeCompare(b))
  .map(f => ({ name: f, size: fs.statSync(f).size }));
console.log('[BD] Media files:', mediaFiles);

// Load curation code from gitignored config — absent = curation disabled, app still works.
let CURATION_CODE = null;
// (2026-12-10 — the separate PAIR_CODE went with pairing; config.js may still
// hold one, and it is simply not read.)
try {
  const cfg = require('./config');
  CURATION_CODE = cfg.CURATION_CODE || null;
} catch { /* no config — curation disabled */ }

// THE RESPONSE SYSTEM'S SWITCHES (2026-12-19, groundwork). Read once at start,
// from a private file OUTSIDE this folder; absent or unusable means everything
// off. Nothing reads RESPONSE_SETTINGS yet. See response_settings.js.
const { loadResponseSettings, describeResponseSettings, privateFilePath } = require('./response_settings');
const responseNodeInfo = require('./response_node_info');
// The "Information" node, by its permanent address and not its name, so a
// rename does not change which pages take responses. The Entry nodes that come
// off it as parent or grandparent (Aims, Methods, Ethics and Law …) do.
const INFORMATION_NODE_URL = 'butterflydreaming.org/n/69217cc2-2bb8-4098-a8b2-4ec16c3dbba9';
const RESPONSE_SETTINGS_LOADED = loadResponseSettings();
const RESPONSE_SETTINGS = RESPONSE_SETTINGS_LOADED.settings;
console.log('[responses] ' + describeResponseSettings(RESPONSE_SETTINGS_LOADED));

// ── Increment 3 (2026-12-20): the server's intake ─────────────────────────
// A sent response is tested against the limits, stripped by the cheap checks
// and, in this increment, counted and dropped. See response_intake.js.
const responseChecks   = require('./response_checks');
const responseMessages = require('./response_messages');
const { createIntake } = require('./response_intake');

// DECISION RECORDS: one line per response, holding NO WORDS, in the private
// folder beside the settings file and outside the served folder.
const RESPONSE_DATA_DIR = path.dirname(privateFilePath());
function writeDecisionRecord(rec) {
  try {
    fs.mkdirSync(RESPONSE_DATA_DIR, { recursive: true, mode: 0o700 });
    fs.appendFileSync(path.join(RESPONSE_DATA_DIR, 'decisions.jsonl'),
                      JSON.stringify(rec) + '\n', { mode: 0o600 });
  } catch (err) {
    console.warn('[responses] a decision record could not be written (' + (err && err.code || 'error') + ')');
  }
}

// KEPT RESPONSES (the author, 2026-12-21): the STRIPPED text of each response
// that was accepted and decided, with its decision record, one line each, in
// a file of its own beside the decision records. Outside the served folder,
// outside Memgraph (which is dumped to backups/ and Dropbox) and readable
// only by this user. Written only while `keep.responses` is on. A plain file
// for now; a disc database "can be considered later" (the author).
const KEPT_FILE = path.join(RESPONSE_DATA_DIR, 'kept_responses.jsonl');
function writeKeptResponse(entry) {
  try {
    fs.mkdirSync(RESPONSE_DATA_DIR, { recursive: true, mode: 0o700 });
    fs.appendFileSync(KEPT_FILE, JSON.stringify(entry) + '\n', { mode: 0o600 });
  } catch (err) {
    console.warn('[responses] a response could not be kept (' + (err && err.code || 'error') + ')');
  }
}
// `keep.days`: a kept response older than that many days is deleted. Run at
// start and once a day. Each line carries its date (the date only).
function pruneKeptResponses() {
  const days = RESPONSE_SETTINGS.keep.days;
  if (!days || !fs.existsSync(KEPT_FILE)) return;
  try {
    const cut = new Date(Date.now() - days * 86400000);
    const cutDay = cut.getFullYear() + '-' + String(cut.getMonth() + 1).padStart(2, '0') + '-' +
                   String(cut.getDate()).padStart(2, '0');
    const lines = fs.readFileSync(KEPT_FILE, 'utf8').split('\n').filter(Boolean);
    const kept = lines.filter((l) => { try { return String(JSON.parse(l).date) >= cutDay; } catch (_) { return false; } });
    if (kept.length !== lines.length) {
      fs.writeFileSync(KEPT_FILE, kept.map((l) => l + '\n').join(''), { mode: 0o600 });
      console.log('[responses] kept responses past ' + days + ' days deleted: ' + (lines.length - kept.length));
    }
  } catch (err) {
    console.warn('[responses] kept responses could not be pruned (' + (err && err.code || 'error') + ')');
  }
}

// THE ALLOW-LIST: every capitalised word in BD's own texts and node names. A
// word on it is never stripped from a response, so a reader can write about
// Hardy, Orpheus or Zhuangzi. A PUBLISHED RESPONSE does not add to it unless
// the curator has set names_allowed on that node (2026-12-20; the rule is
// countsForNames in response_node_info.js). Built from the database on first use and again
// when it is more than ten minutes old; the page fetches the same list from
// /api/response-allowed so its checks agree with the server's.
let RESPONSE_ALLOW = { words: new Set(), at: 0, building: null };
async function buildResponseAllow() {
  const s = driver.session({ database: 'memgraph' });
  try {
    const r = await s.run(
      'MATCH (n) WHERE n.url IS NOT NULL ' +
      'RETURN n.text AS text, n.name AS name, n.title AS title, n.display_name AS dn, n.source_text AS st, ' +
      '       n.source AS source, n.names_allowed AS na');
    const set = new Set();
    let left_out = 0;
    r.records.forEach((rec) => {
      if (!responseNodeInfo.countsForNames({ source: rec.get('source'), names_allowed: rec.get('na') })) {
        left_out += 1; return;
      }
      ['text', 'name', 'title', 'dn', 'st'].forEach((k) => {
        const v = rec.get(k);
        if (typeof v === 'string' && v) responseChecks.capitalisedWords(v, set);
      });
    });
    // Single names always left in (KNOWN_NAMES in response_checks.js).
    responseChecks.KNOWN_NAMES.forEach((w) => set.add(w));
    RESPONSE_ALLOW = { words: set, at: Date.now(), building: null };
    console.log('[responses] allow-list built: ' + set.size + ' capitalised words from BD\'s texts' +
                ' (' + left_out + ' response nodes left out)');
  } catch (err) {
    // Fail closed: with no list, every capitalised word is stripped.
    RESPONSE_ALLOW.building = null;
    console.warn('[responses] the allow-list could not be built: ' + (err && err.message));
  } finally { await s.close(); }
}
function refreshResponseAllow() {
  if (RESPONSE_ALLOW.building) return RESPONSE_ALLOW.building;
  if (RESPONSE_ALLOW.at && Date.now() - RESPONSE_ALLOW.at < 10 * 60 * 1000) return Promise.resolve();
  RESPONSE_ALLOW.building = buildResponseAllow();
  return RESPONSE_ALLOW.building;
}

// ── Increment 8 (2026-12-20): what becomes of an accepted response ────────
// Called by the intake only while `responses.publishing` is on. The real
// stages (screen, rewrite, final screen, similarity) are not built. Until
// they are there is one path to a published node, THE STAND-IN REWRITE, and
// it publishes the sender's own words: so it is taken ONLY for a send that
// carried the curation code. A reader's response is never published by it,
// whatever the settings say; it is recorded as going no further.
//   item  { node (the uuid answered), prose (already stripped) }
//   ctx   { curationOk }
// Returns { outcome, reason, published (the new uuid), extra (for the record) }.
const responsePublish    = require('./response_publish');
const mediaSettings      = require('./media_settings');
const responseDecide     = require('./response_decide');
const { standInRewrite } = require('./response_stages/stand_in_rewrite');
const { createReferrals } = require('./response_referrals');
const { createMailer }    = require('./response_mail');
const { createEntityStage }     = require('./response_stages/entity_model');
const { createLocalModelStage } = require('./response_stages/local_model');
const { createSafetyCheck }     = require('./response_stages/safety_check');
const { createJudge, cost: judgeCost } = require('./response_stages/model2_judge');
const { createSpend }           = require('./response_stages/spend_limit');
const { createNameJudge }       = require('./response_stages/name_judge');
const { createWordReader }      = require('./response_stages/word_reader');
const { createRewriter, FIXED: FIXED_SENTENCES, FIXED_DAYS } = require('./response_stages/model2_reword');

// ── LIVE UPDATE (2026-12-20) ──────────────────────────────────────────────
// The author: a new node not showing until the page is reloaded "is serious".
// So the server TELLS every open page when the graph gains or loses a
// response, over the connection each page already holds. The message is
// `corpus_updated` and carries ADDRESSES ONLY, never text: each page then
// fetches those nodes itself (two read queries, see READ_QUERY_ALLOW) and
// adds, updates or removes them.
//
//   urls  the addresses a page should look at again: the new or removed
//         node, the node it answers, and its hub if it has one.
//
// A page that was asleep or disconnected misses the message. It catches up
// by asking `corpus_since` (when it reconnects, and every few minutes): the
// answer is the same message, built from what the database says has changed
// since then, plus the removals remembered here. Removals are remembered for
// a day and are lost when the server restarts; a page reload always shows
// the truth.
const CORPUS_URL = /^butterflydreaming\.org\/n\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const corpusRemovals = [];                 // { urls: [...], at: ms }
function cleanCorpusUrls(list) {
  const out = [];
  (Array.isArray(list) ? list : []).forEach((u) => {
    if (typeof u === 'string' && CORPUS_URL.test(u) && out.indexOf(u) === -1 && out.length < 200) out.push(u);
  });
  return out;
}
function announceCorpus(urls, isRemoval) {
  const list = cleanCorpusUrls(urls);
  if (!list.length) return;
  const at = Date.now();
  if (isRemoval) {
    corpusRemovals.push({ urls: list, at });
    while (corpusRemovals.length && at - corpusRemovals[0].at > 24 * 3600 * 1000) corpusRemovals.shift();
  }
  // The pages fetch the changed nodes as soon as they are told, so the
  // scripts shown on comments are worked out again FIRST (refreshInherited).
  refreshInherited().finally(() => {
    try { io.emit('msg', { type: 'corpus_updated', urls: list, at }); }
    catch (err) { console.warn('[responses] corpus_updated could not be sent: ' + (err && err.message)); }
  });
}

// A COMMENT ON A MODULE NODE IS SHOWN WITH THE SCRIPT ABOVE IT (2026-12-28).
// The author, 2026-12-27: a response with no script of its own gets "a link
// to the first media module node of that type going back up the tree that
// carries a script". A comment's text in the DATABASE stays words only (a
// published node's text is fixed). When a node is SENT to a page
// (serializeEntity) the nearest script above it is put after its words, and
// `script_from` (not in the database) names the node it came from. So the
// page sees a module node and needs no rule of its own: in Create the picture
// commented on is on screen, and a response to the comment can vary it.
//   inheritedScripts: response address -> { script, from }
// Worked out again at start, every ten minutes, and before every
// corpus_updated (a publish, an unpublish, bd_tool's poke).
const inheritedScripts = new Map();
const SCRIPT_START = /^%%bd_(?:p_)?(?:collage|module)\b/m;
// The script part of a node's text: from its first module (or collage) line
// to the end. '' if it has none.
function scriptPart(text) {
  const t = typeof text === 'string' ? text : '';
  const m = SCRIPT_START.exec(t);
  return m ? t.slice(m.index).trim() : '';
}
async function refreshInherited() {
  const s = driver.session({ database: 'memgraph' });
  try {
    const r = await s.run('MATCH (n:TextNode) WHERE n.source = $src RETURN n.url AS url, n.text AS text, n.responds_to AS up',
                          { src: responsePublish.SOURCE });
    const nodes = new Map();
    r.records.forEach((rec) => nodes.set(rec.get('url'), { script: scriptPart(rec.get('text')), up: rec.get('up') }));
    const outside = Array.from(new Set(Array.from(nodes.values()).map((n) => n.up).filter((u) => u && !nodes.has(u))));
    if (outside.length) {
      const p = await s.run('MATCH (n) WHERE n.url IN $urls RETURN n.url AS url, n.text AS text', { urls: outside });
      p.records.forEach((rec) => nodes.set(rec.get('url'), { script: scriptPart(rec.get('text')), up: null }));
    }
    const next = new Map();
    for (const [url, n] of nodes) {
      if (n.script || !n.up) continue;                  // has its own, or is not a response
      let at = n.up, found = null;
      for (let i = 0; i < 12 && at && !found; i++) {
        const a = nodes.get(at);
        if (!a) break;
        if (a.script) found = { script: a.script, from: at }; else at = a.up;
      }
      if (found) next.set(url, found);
    }
    inheritedScripts.clear();
    next.forEach((v, k) => inheritedScripts.set(k, v));
  } catch (err) {
    console.warn('[responses] the scripts shown on comments could not be worked out (' + (err && err.name || 'error') + ')');
  } finally { await s.close(); }
}
setTimeout(() => { refreshInherited(); }, 3000).unref();
setInterval(() => { refreshInherited(); }, 10 * 60 * 1000).unref();
// What has changed since `since` (ms): every response or hub written since
// then, the node each answers, and anything removed since then.
async function corpusSince(since) {
  const urls = [];
  const s = driver.session({ database: 'memgraph' });
  try {
    const r = await s.run(
      'MATCH (n:TextNode) WHERE n.updated_at > $since AND n.source IN $src ' +
      'RETURN n.url AS url, n.responds_to AS rt LIMIT 100',
      { since, src: [responsePublish.SOURCE, responsePublish.HUB_SOURCE] });
    r.records.forEach((rec) => { urls.push(rec.get('url')); urls.push(rec.get('rt')); });
  } finally { await s.close(); }
  corpusRemovals.forEach((x) => { if (x.at > since) x.urls.forEach((u) => urls.push(u)); });
  return cleanCorpusUrls(urls);
}
function nextStandInNumber() {
  const file = path.join(RESPONSE_DATA_DIR, 'stand_in_count');
  let n = 0;
  try { n = parseInt(fs.readFileSync(file, 'utf8'), 10) || 0; } catch (_) { /* first one */ }
  n += 1;
  try { fs.writeFileSync(file, String(n), { mode: 0o600 }); } catch (_) { /* the number still serves this once */ }
  return n;
}
// THE REFERRAL FILE and THE EMAIL (increment 7, 2026-12-21). A referred
// response waits in the file, unpublished, until the curator decides on the
// referral page. The email says one is waiting and holds no response text.
const responseReferrals = createReferrals({ file: path.join(RESPONSE_DATA_DIR, 'referrals.json') });
const responseMailer = createMailer(RESPONSE_SETTINGS.mail);
function referralCount() { try { return responseReferrals.count(); } catch (_) { return -1; } }

// THE LOCAL LAYERS (increment 4, 2026-12-21). Made only when their switch is
// 'trial'; null otherwise. In trial they answer the trial page and decide
// nothing about any response: processResponse does not call them.
// The word reader (2026-12-25): a second opinion, from the name reader's
// local model, on a lower-case word the small remover takes for a name. See
// response_stages/word_reader.js. 45 s at most, as for the name reader.
const responseWordReader = RESPONSE_SETTINGS.stages.name_judge === 'trial' && RESPONSE_SETTINGS.stages.name_judge_name
  ? createWordReader({ model: RESPONSE_SETTINGS.stages.name_judge_name, think: RESPONSE_SETTINGS.stages.name_judge_think,
                       timeoutMs: 45000 })
  : null;
const responseEntityStage = RESPONSE_SETTINGS.stages.entity_model === 'trial'
  ? createEntityStage({ model: RESPONSE_SETTINGS.stages.entity_name,
                        threshold: RESPONSE_SETTINGS.stages.entity_threshold,
                        wordReader: responseWordReader })
  : null;
const responseLocalStage = RESPONSE_SETTINGS.stages.local_model === 'trial'
  ? createLocalModelStage({ model: RESPONSE_SETTINGS.stages.local_name })
  : null;

// THE SAFETY CHECK AND MODEL 2 (increment 5, 2026-12-23), in trial like the
// layers above: they answer the trial page and decide nothing about any
// response. The author's names: the safety check is part of SERVER MODEL 1
// and reads before the removers; MODEL 2 is the editing model, on this
// machine or on the outside service, and here only its judging step exists.
// The name reader (2026-12-23): see response_stages/name_judge.js. 45 s at
// most: when it does not answer, nothing is put back and the rest goes on.
const responseNameJudge = RESPONSE_SETTINGS.stages.name_judge === 'trial'
  ? createNameJudge({ model: RESPONSE_SETTINGS.stages.name_judge_name, think: RESPONSE_SETTINGS.stages.name_judge_think,
                      timeoutMs: 45000 })
  : null;
const responseSafetyCheck = RESPONSE_SETTINGS.stages.safety_check === 'trial'
  ? createSafetyCheck({ model: RESPONSE_SETTINGS.stages.safety_name, think: RESPONSE_SETTINGS.stages.safety_think })
  : null;
const responseJudgeLocal = RESPONSE_SETTINGS.stages.model2_local === 'trial'
  ? createJudge({ backend: 'local', model: RESPONSE_SETTINGS.stages.model2_local_name,
                  think: RESPONSE_SETTINGS.stages.model2_local_think })
  : null;
// The outside service. Its key is a file of its own in the private data
// folder, holding the key and nothing else. It is read here, handed to the
// judge, and never logged or sent to a page. No key: no cloud judge.
// The server's own monthly limit is in response_stages/spend_limit.js.
const responseSpend = createSpend({ file: path.join(RESPONSE_DATA_DIR, 'model2_spend.json'),
                                    limit: RESPONSE_SETTINGS.spend.cloud_monthly_dollars });
const responseJudgeCloud = (() => {
  if (RESPONSE_SETTINGS.stages.model2_cloud !== 'trial') return null;
  let apiKey = '';
  try { apiKey = fs.readFileSync(path.join(RESPONSE_DATA_DIR, 'model2_key.txt'), 'utf8').trim(); } catch (_) {}
  if (!apiKey) { console.warn('[responses] model2_cloud is in trial but there is no key file: the cloud model is not available'); return null; }
  return createJudge({ backend: 'cloud', model: RESPONSE_SETTINGS.stages.model2_cloud_name, apiKey });
})();
// withinLimit(model, call): one call to the outside service, inside the
// monthly limit.
//   model  the service's name for the model (for the price).
//   call   () => a promise of a step's result, which carries `usage`.
// Returns that result with `dollars` (what the call cost) added, or
// { not_run: 'spend_limit' } when the limit does not allow a call. What a
// call cost is added to the month's total whether or not its answer was
// usable. A cost that cannot be worked out is counted as one cent for a
// judging call and ten for a rewording, well over the real figures, so the
// total can only err upward.
async function withinLimit(model, call, unknownCost) {
  if (!responseSpend.allowed()) return { not_run: 'spend_limit' };
  const r = await call();
  let dollars = 0;
  if (r.usage) {
    const c = judgeCost(model, r.usage);
    dollars = (typeof c === 'number') ? c : unknownCost;
    if (!responseSpend.add(dollars)) console.warn('[responses] the spending total could not be written: the cloud model is stopped until a restart');
  }
  return Object.assign({}, r, { dollars });
}
function askCloudJudge(text, nodeText) {
  return withinLimit(RESPONSE_SETTINGS.stages.model2_cloud_name, () => responseJudgeCloud.run(text, nodeText), 0.01);
}
// MODEL 2'S REWORDING STEP (increment 6, 2026-12-23), in trial: up to three
// rewriters side by side, each { where: 'local'|'cloud', model, step }.
// `step` is null for a cloud model when there is no key.
const responseRewriters = (() => {
  const st = RESPONSE_SETTINGS.stages;
  if (st.reword !== 'trial') return [];
  const list = [];
  if (st.reword_local_name) {
    list.push({ where: 'local', model: st.reword_local_name,
                step: createRewriter({ backend: 'local', model: st.reword_local_name, think: st.reword_local_think, keep: true,
                                       check: { backend: 'local', model: st.reword_local_name, think: st.reword_local_think } }) });
  }
  let apiKey = '';
  try { apiKey = fs.readFileSync(path.join(RESPONSE_DATA_DIR, 'model2_key.txt'), 'utf8').trim(); } catch (_) {}
  [st.reword_cloud_a, st.reword_cloud_b, st.reword_cloud_gold].filter((m, i, a) => m && a.indexOf(m) === i).forEach((model) => {
    // `gold`: the gold standard, asked only when the trial page's box is ticked.
    list.push({ where: 'cloud', model, gold: model === st.reword_cloud_gold,
                checkModel: st.reword_check_name || st.model2_cloud_name || model,
                step: apiKey ? createRewriter({ backend: 'cloud', model, apiKey, keep: true,
                                                check: { backend: 'cloud', model: st.reword_check_name || st.model2_cloud_name || model, apiKey } }) : null });
  });
  return list;
})();

// A READER'S RESPONSE GOES THROUGH THE CHAIN (rewrite: 'chain', 2026-12-29).
// The author's decisions that day: no final screen for now; a response that
// passes every part is PUBLISHED AT ONCE and he is told by email, with a link
// and the command that removes it; one that a part could not read is HELD
// and tried again; the chain runs one response at a time (inTurn).
//
// HOLDING. A held response is the STRIPPED text (what the page sent, nothing
// typed), the node, and its checked settings, in held_responses.json in the
// private data folder. It is tried again every HOLD_RETRY_MINUTES. After
// HOLD_HOURS it is referred to the curator, who is told by email. The file
// is read again when the server starts, so a restart loses nothing. The
// words the page offered to the name reader are NOT kept: on a later try
// those names stay as labels.
const HOLD_FILE = path.join(RESPONSE_DATA_DIR, 'held_responses.json');
const HOLD_RETRY_MINUTES = 5;
const HOLD_HOURS = 24;
const HOLD_MAX = 200;
function readHeld() {
  try { const l = JSON.parse(fs.readFileSync(HOLD_FILE, 'utf8')); return Array.isArray(l) ? l : []; } catch (_) { return []; }
}
function writeHeld(list) {
  fs.mkdirSync(RESPONSE_DATA_DIR, { recursive: true, mode: 0o700 });
  const tmp = HOLD_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(list), { mode: 0o600 });
  fs.renameSync(tmp, HOLD_FILE);
}
// textForEmail(out, prose): the response as it may be shown in an email to
// the curator (the author, 2026-12-29: "i need to be able to see the actual
// message"). ONLY what server model 1 has finished stripping: the text both
// removers passed. If the chain stopped before them (the safety check
// declined it, say), the removers are run here for this purpose alone. If
// they cannot finish, null: the email then says the text is left out.
// Never logged, never put in a decision record.
async function textForEmail(out, prose) {
  try {
    if (out && out.stage3 && out.stage3.verdict === 'pass' && typeof out.stage3.stripped === 'string') return out.stage3.stripped;
    if (!responseEntityStage || !responseLocalStage) return null;
    const text = responseChecks.normalise(prose);
    const one = responseChecks.check(text, RESPONSE_ALLOW.words, { labels: true });
    if (one.refuse) return null;
    return await inTurn(async () => {
      const two = await responseEntityStage.run(text, RESPONSE_ALLOW.words, one.finds);
      if (two.verdict !== 'pass') return null;
      const three = await responseLocalStage.run(text, one.finds.concat(two.finds), RESPONSE_ALLOW.words);
      return (three.verdict === 'pass' && typeof three.stripped === 'string') ? three.stripped : null;
    });
  } catch (_) { return null; }
}
// ── ANONYMOUS FEEDBACK ABOUT THE SITE (2027-01-01) ───────────────────────
//
// markOnce(socket, step): add one to a step of today's progress line, once
// per session and only for a session the day count counted (so the house is
// left out of these numbers too). See session_count.js STEPS.
function markOnce(socket, step) {
  if (!socket || !socket.data || !socket.data.counted) return;
  const done = socket.data.marks = socket.data.marks || {};
  if (done[step]) return;
  done[step] = true;
  sessionCount.mark(step);
}
// keepFeedback(ease, words): a reader's words from the feedback card.
//   ease   'easy', 'some', 'lost' or null.
//   words  what they typed (the page has stripped it once already).
// The words are stripped by server model 1 (both removers), exactly as a
// response is before an email may carry it. If the removers cannot finish,
// the words are NOT kept and the email says so: fail closed. What is kept:
// one line in feedback.jsonl in the private folder (the day, the answer,
// the stripped words) and an email to the author. No address, no node.
// At most FEEDBACK_EMAILS_PER_DAY emails a day; the file is still written.
const FEEDBACK_MAX_CHARS = 600;
const FEEDBACK_EMAILS_PER_DAY = 30;
const FEEDBACK_FILE = path.join(RESPONSE_DATA_DIR, 'feedback.jsonl');
const feedbackMail = { day: '', sent: 0 };
async function feedbackStripped(words) {
  try {
    if (!responseEntityStage || !responseLocalStage) return null;
    const text = responseChecks.normalise(words).slice(0, FEEDBACK_MAX_CHARS);
    const one = responseChecks.check(text, RESPONSE_ALLOW.words, { labels: true, minChars: 0 });
    if (one.refuse) return null;
    return await inTurn(async () => {
      const two = await responseEntityStage.run(text, RESPONSE_ALLOW.words, one.finds);
      if (two.verdict !== 'pass') return null;
      const three = await responseLocalStage.run(text, one.finds.concat(two.finds), RESPONSE_ALLOW.words);
      return (three.verdict === 'pass' && typeof three.stripped === 'string') ? three.stripped : null;
    });
  } catch (_) { return null; }
}
async function keepFeedback(ease, words) {
  try {
    await refreshResponseAllow();
    const text = await feedbackStripped(words);
    const d = new Date();
    const day = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    fs.mkdirSync(RESPONSE_DATA_DIR, { recursive: true, mode: 0o700 });
    fs.appendFileSync(FEEDBACK_FILE, JSON.stringify({ day, ease: ease || null, text }) + '\n', { mode: 0o600 });
    console.log('[feedback] a feedback note was received (words kept: ' + (text === null ? 'no' : 'yes') + ')');
    if (feedbackMail.day !== day) { feedbackMail.day = day; feedbackMail.sent = 0; }
    if (feedbackMail.sent >= FEEDBACK_EMAILS_PER_DAY) return;
    feedbackMail.sent += 1;
    responseMailer.feedback({ ease, text });
  } catch (err) {
    console.warn('[feedback] a feedback note could not be kept (' + (err && err.name || 'error') + ')');
  }
}
function referToCurator(item, reason, seen) {
  try {
    responseReferrals.add({ node: item.node, text: item.prose, reason,
                            rewrite: { text: item.prose, name: responsePublish.nameFor(item.prose, 'An edited response'), note: 'Referred: ' + reason } });
  } catch (err) {
    console.warn('[responses] a referral could not be stored (' + (err && err.name || 'error') + ')');
    return { outcome: 'declined', reason: 'refer_failed', extra: { decided_by: 'refer' } };
  }
  console.log('[responses] a response was referred (' + reason + '); waiting: ' + referralCount());
  responseMailer.notify(referralCount(), seen || null);   // not awaited: the file already has it
  return { outcome: 'referred', reason, extra: { decided_by: 'chain' } };
}
// chainOnce(item): one run of the chain over one response, and what it leads
// to. Returns the intake's { outcome, reason, published, placed, extra }, with
// outcome 'hold' (never recorded as such: the callers decide what a hold means).
async function chainOnce(item) {
  let out;
  try {
    out = await inTurn(() => responseChain({ typed: item.prose, node: item.node, held: item.held || [],
                                             script: item.script || undefined, askCloud: true, askGold: false, trial: false }));
  } catch (err) {
    console.warn('[responses] the chain broke on a response (' + (err && err.name || 'error') + ')');
    return { outcome: 'hold', reason: 'chain_error' };
  }
  const d = responseDecide.decide(out);
  const ms = (x) => (x && Number.isFinite(x.ms) ? x.ms : null);
  const extra = { decided_by: 'chain',
                  ms: { safety: ms(out.safety), small: ms(out.stage2), large: ms(out.stage3), judge: ms(out.model2 && out.model2.local) } };
  // `seen` rides on the answer for the emails only; no record takes it.
  const seen = await textForEmail(out, item.prose);
  if (d.action === 'hold') return { outcome: 'hold', reason: d.reason, seen };
  if (d.action === 'decline') {
    tellCuratorNot('declined', item.node, d.reason, seen);   // not awaited
    return { outcome: 'declined', reason: d.reason, extra };
  }
  if (d.action === 'refer') return referToCurator(item, d.reason, seen);
  const w = d.reword;
  const fixed = (w.invitation && w.invitation !== 'none')
    ? { kind: w.invitation, until: Date.now() + FIXED_DAYS * 24 * 3600 * 1000 } : null;
  const script = (out.media && out.media.ok && !out.media.same) ? out.media.script : null;
  const pub = await publishRewrite(item.node, { text: w.text, name: responsePublish.nameFor(item.prose, w.name), note: '', fixed, script }, 'chain',
    Object.assign(extra, { ran_on: { rewrite: w.where, model: w.model, mode: w.mode }, variation: !!script,
                           dollars: typeof w.dollars === 'number' ? w.dollars : null }), true);
  if (pub.outcome === 'published') tellCuratorPublished(pub.published, item.node, !!script, w.text, seen);   // not awaited
  return pub;
}
// The email about a response that was declined or is held: where and why.
async function tellCuratorNot(what, parent, reason, text) {
  let under = '(a text with no name)';
  const s = driver.session({ database: 'memgraph' });
  try {
    const r = await s.run('MATCH (n) WHERE n.url = $url RETURN n.name AS name, n.title AS title', { url: responsePublish.toUrl(parent) });
    if (r.records.length) under = String(r.records[0].get('name') || r.records[0].get('title') || under);
  } catch (_) { /* the email still goes */ } finally { await s.close(); }
  return responseMailer.notPublished({ what, under, reason, text: text || null });
}
// The email about a published response: its name, what it is under, a link.
async function tellCuratorPublished(uuid, parent, variation, text, sent) {
  let name = 'An edited response', under = '(a text with no name)';
  const s = driver.session({ database: 'memgraph' });
  try {
    const r = await s.run('MATCH (n) WHERE n.url IN $urls RETURN n.url AS url, n.name AS name, n.title AS title',
                          { urls: [responsePublish.toUrl(uuid), responsePublish.toUrl(parent)] });
    r.records.forEach((x) => {
      const label = String(x.get('name') || x.get('title') || '');
      if (x.get('url') === responsePublish.toUrl(uuid)) { if (label) name = label; } else if (label) under = label;
    });
  } catch (_) { /* the email still goes, with the plain names */ } finally { await s.close(); }
  return responseMailer.published({ name, under, uuid, url: 'https://butterflydreaming.net/n/' + uuid, variation, text, sent });
}
async function processByChain(item) {
  const r = await chainOnce(item);
  if (r.outcome !== 'hold') return r;
  // HELD: kept on disk and tried again by retryHeld.
  try {
    const list = readHeld();
    if (list.length >= HOLD_MAX) return { outcome: 'declined', reason: 'hold_full', extra: { decided_by: 'chain' } };
    list.push({ id: crypto.randomUUID(), node: item.node, prose: item.prose, script: item.script || null,
                first: Date.now(), tries: 1, why: r.reason });
    writeHeld(list);
  } catch (err) {
    console.warn('[responses] a response could not be held (' + (err && err.name || 'error') + ')');
    return { outcome: 'declined', reason: 'hold_failed', extra: { decided_by: 'chain' } };
  }
  console.log('[responses] a response is held (' + r.reason + '); it will be tried again');
  tellCuratorNot('held', item.node, r.reason, r.seen);  // not awaited
  return { outcome: 'held', reason: r.reason, extra: { decided_by: 'chain' } };
}
let retryingHeld = false;
async function retryHeld() {
  if (retryingHeld || RESPONSE_SETTINGS.rewrite !== 'chain') return;
  retryingHeld = true;
  try {
    for (const h of readHeld()) {
      const item = { node: h.node, prose: h.prose, script: h.script || null, held: [] };
      const old = Date.now() - h.first > HOLD_HOURS * 3600 * 1000;
      let r = await chainOnce(item);
      if (r.outcome === 'hold') {
        if (!old) {                                    // still waiting: count the try
          const l = readHeld(); const e = l.find((x) => x.id === h.id);
          if (e) { e.tries = (e.tries || 0) + 1; e.why = r.reason; writeHeld(l); }
          continue;
        }
        r = referToCurator(item, 'held_too_long', r.seen);
      }
      writeHeld(readHeld().filter((x) => x.id !== h.id));
      const rec = { date: new Date().toISOString().slice(0, 10), outcome: r.outcome, node_parent: responsePublish.toUrl(h.node),
                    reason: r.reason || null, after_hold: true, tries: (h.tries || 0) + 1,
                    versions: { checks: responseChecks.VERSION } };
      writeDecisionRecord(Object.assign(rec, r.extra || {}));
      console.log('[responses] a held response was decided: ' + r.outcome + (r.reason ? ' (' + r.reason + ')' : ''));
    }
  } catch (err) {
    console.warn('[responses] trying the held responses again failed (' + (err && err.name || 'error') + ')');
  } finally { retryingHeld = false; }
}
setTimeout(retryHeld, 90 * 1000).unref();
setInterval(retryHeld, HOLD_RETRY_MINUTES * 60 * 1000).unref();

async function processResponse(item, ctx) {
  if (RESPONSE_SETTINGS.rewrite === 'chain') return processByChain(item);
  if (RESPONSE_SETTINGS.rewrite !== 'stand_in' || !ctx || ctx.curationOk !== true) {
    return { outcome: 'received-not-processed', reason: 'no_rewrite' };
  }
  const rewrite = standInRewrite(item.node, item.prose);
  // TEMPORARY (the author, 2026-12-20): every test node was called "Test
  // response" and they could not be told apart. Each now carries a running
  // number, "Test response (7)". The count is kept in a small file beside
  // the settings so it survives a restart and is never reused after an
  // unpublish. It goes when the real rewrite, which names its own nodes,
  // replaces the stand-in.
  rewrite.name = rewrite.name + ' (' + nextStandInNumber() + ')';
  // TEST ONLY (`refer.curator_sends`): the curator's send is REFERRED and not
  // published, so the referral page can be tried before the stages that
  // would refer a response exist. If it cannot be put in the file it goes no
  // further: declined, never published.
  if (RESPONSE_SETTINGS.refer.curator_sends) {
    try {
      responseReferrals.add({ node: item.node, text: item.prose, reason: 'test_refer', rewrite });
    } catch (err) {
      console.warn('[responses] a referral could not be stored (' + (err && err.name || 'error') + ')');
      return { outcome: 'declined', reason: 'refer_failed', extra: { decided_by: 'refer' } };
    }
    console.log('[responses] a response was referred (test setting); waiting: ' + referralCount());
    responseMailer.notify(referralCount());            // not awaited: the file already has it
    return { outcome: 'referred', reason: 'test_refer', extra: { decided_by: 'refer' } };
  }
  return publishRewrite(item.node, rewrite, 'stand_in',
                        { decided_by: 'publish', ran_on: { rewrite: 'stand_in' } });
}

// Publish one rewrite under the node it answers, and tell every open page.
//   node     the uuid of the node answered.
//   rewrite  { text, name, note }.
//   reason   the reason code for the record.
//   extra    more for the decision record.
//   stampName  true: the publishing time is added to the name
//              (response_publish.js stampedName).
// Returns what the intake's `process` returns.
async function publishRewrite(node, rewrite, reason, extra, stampName) {
  const item = { node };
  const s = driver.session({ database: 'memgraph' });
  try {
    const out = await responsePublish.publish(s, {
      parentUrl:       item.node,
      rewrite:         rewrite,
      stampName:       stampName === true,
      hubMax:          RESPONSE_SETTINGS.limits.hub_max,
      perBranchPerDay: RESPONSE_SETTINGS.limits.per_branch_per_day,
    });
    if (!out.ok) return { outcome: 'declined', reason: out.reason, extra: { decided_by: 'publish' } };
    console.log('[responses] published a node (' + reason + '), placed ' + out.placed);
    announceCorpus([out.url, responsePublish.toUrl(item.node), out.hub]);
    return { outcome: 'published', reason: reason, published: out.uuid, placed: out.placed,
             extra: Object.assign({ node_published: out.url }, extra || {}) };
  } finally { await s.close(); }
}

// THE FIXED SENTENCE GOES AFTER FIXED_DAYS (the author, 2026-12-24: "Leave it
// for 7 days. Yes if nothing left remove"). Looked at when the server starts
// and every hour: each response node whose time is up loses BD's sentence
// about meetings or contact, and a node that was nothing else is removed.
// Open pages are told, as for any publish or removal. Counts are logged,
// never text.
async function sweepFixedSentences() {
  const s = driver.session({ database: 'memgraph' });
  try {
    const out = await responsePublish.expireFixed(s, { sentences: [FIXED_SENTENCES.meeting, FIXED_SENTENCES.contact] });
    if (out.changed.length) announceCorpus(out.changed);
    out.removed.forEach((r) => announceCorpus([r.url, r.parent, r.hung_from], true));
    if (out.changed.length || out.removed.length) {
      console.log('[responses] fixed sentences taken out of ' + out.changed.length + ' node(s); ' + out.removed.length + ' node(s) that held nothing else removed');
    }
  } catch (err) {
    console.warn('[responses] the fixed-sentence sweep failed (' + (err && err.name || 'error') + ')');
  } finally { await s.close(); }
}
setTimeout(sweepFixedSentences, 60 * 1000).unref();
setInterval(sweepFixedSentences, 3600 * 1000).unref();

const responseIntake = createIntake({
  settings: RESPONSE_SETTINGS,
  allow:    () => RESPONSE_ALLOW.words,
  record:   writeDecisionRecord,
  process:  processResponse,
  keep:     writeKeptResponse,
  minChars: responseMessages.MIN_CHARS,
  maxChars: responseMessages.MAX_CHARS,
});
pruneKeptResponses();
setInterval(pruneKeptResponses, 24 * 3600 * 1000).unref();

// The sender's network address, for the daily cap only. Behind the tunnel the
// real address is in a header; the socket's own address is the tunnel. It is
// handed straight to the intake, which scrambles it; it is never logged.
function networkOf(socket) {
  const h = (socket.handshake && socket.handshake.headers) || {};
  const fwd = h['cf-connecting-ip'] || String(h['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || (socket.handshake && socket.handshake.address) || 'unknown';
}

// The day's count of connection sessions (2026-12-31): a date and a number in
// the private data folder, nothing else. The house and any listed address are
// left out. See session_count.js.
const sessionCount = require('./session_count').createSessionCount({
  file:       path.join(path.dirname(privateFilePath()), 'session_counts.csv'),
  ignoreFile: path.join(path.dirname(privateFilePath()), 'session_count_ignore.txt'),
  progressFile: path.join(path.dirname(privateFilePath()), 'session_progress.csv'),
  log:        (m) => console.log('[BD] ' + m),
});


// The CURATION code — write access to the corpus.
//
// 2026-09-15 — made a function because it was not one. The check lived inline
// at each call site, and so did the decision to perform it at all: write_hints
// and edit_node_text verified the code, while edit_save, edit_delete and
// edit_clone_cluster checked only that a code was CONFIGURED and then wrote.
// With cors.origin '*' that left three corpus-mutating handlers reachable by
// any page on the internet. Duplicating a security check is how half of them
// come to be missing, so there is now exactly one to find.
//
// Byte length, not string length: timingSafeEqual THROWS on unequal buffers,
// and a multi-byte character makes String.length disagree with Buffer.length.
function curationCodeOk(code) {
  if (!CURATION_CODE) return false;                   // curation disabled
  if (typeof code !== 'string' || !code) return false;
  const got  = Buffer.from(code);
  const want = Buffer.from(CURATION_CODE);
  if (got.length !== want.length) return false;
  return crypto.timingSafeEqual(got, want);
}

// 2026-12-19 — the HTTP twin of the socket handlers' code check. The four
// curator.html write routes (create-cluster, create-subfamily and the two
// save-*-parents) had NO check at all: any caller on the internet could create
// nodes and add or DETACH DELETE parent edges. The code comes in a header so
// it stays out of URLs and access logs.
function requireCuration(req, res, next) {
  if (curationCodeOk(req.get('x-bd-curation-code'))) return next();
  console.warn('[BD] REFUSED ' + req.method + ' ' + req.path + ' — no valid curation code');
  res.status(403).json({ error: 'curation code required' });
}

// ── Node timestamps (blue_node_spec.md §7.1) ──────────────────────────────
// Integer ms UTC, from the SERVER's clock — every write goes through here, so
// clients never contribute a time. `updated_at` is the one the delta keys on:
// an EDITED node is stale for an early-loading client just as much as a missing
// one. `created_at` is set once and is informational.
// NOT an identifier: nodes already have a durable UUID (`url`). Nothing may
// depend on these being unique.
const nowMs = () => Date.now();

const app = express();
app.use(express.json());

// HTML must never be cached — otherwise the browser keeps requesting old
// ?v= numbers and never picks up new CSS/JS. CSS/JS themselves are cache-
// busted via the ?v= query so they CAN be cached aggressively.
// 2026-09-03 — cross-origin isolation, opt-in per request (?iso=1).
//
// Every bench run so far reports crossOriginIsolated:NO, so onnxruntime is on a
// SINGLE thread — on an iPhone 14 Pro Max, which has six cores. That is the
// largest untested lever left: multi-threaded WASM needs SharedArrayBuffer,
// which needs these two headers, and it is typically worth 3-4x. RTF 1.98 would
// become roughly 0.5-0.7, i.e. the difference between not viable and viable.
//
// COEP credentialless rather than require-corp: the model and the libraries come
// from huggingface.co and esm.sh, and require-corp would need THEM to send
// Cross-Origin-Resource-Policy. credentialless drops credentials instead, which
// costs nothing for public CDN assets.
//
// Opt-in by query so the working configuration is still reachable for
// comparison — if isolation breaks a subresource, the page fails entirely, and
// losing the only run that works would be a bad trade for an experiment.
// 2026-09-03, corrected — ?iso=1 is require-corp, NOT credentialless.
//
// credentialless was chosen to avoid needing CORP headers from huggingface.co
// and esm.sh. It is also the one COEP value SAFARI DOES NOT IMPLEMENT, so on the
// only platform this measurement is for, the header was ignored and
// crossOriginIsolated stayed false. The headers were being delivered correctly
// the whole time; the value was wrong.
//
// require-corp is what WebKit supports. Cross-origin subresources must then be
// allowed by CORP *or* by being fetched in CORS mode with valid CORS headers —
// and ES module imports are always CORS-mode, with esm.sh sending
// access-control-allow-origin: *. So this may simply work; if a model fetch is
// refused, the page fails loudly and that is its own answer.
//
// ?iso=2 keeps credentialless for a Chrome/Firefox comparison.
app.use((req, res, next) => {
  const iso = req.query.iso;
  if (iso === '1' || iso === '2') {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', iso === '2' ? 'credentialless' : 'require-corp');
  }
  next();
});

// ── /x — THE HEADSET CHECK, AT THE SHORTEST PATH THERE IS (2026-10-15) ────
// `x.html` is reachable as /x.html already; this route exists so the path can
// be ONE character. That is not tidiness: on a headset the URL is typed by gaze
// and pinch, and a demo unit in a shop offers no other way in — Vision Pro has
// no native QR scanning, the Quest browser has none, and Handoff, iCloud tabs
// and AirDrop all need the user's own Apple ID. Every character of the path is
// paid for by hand.
//
// An explicit route rather than express.static's `extensions: ['html']`, which
// would change how EVERY extensionless path resolves for the sake of one file.
app.get('/x', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.sendFile(require('path').join(__dirname, 'x.html'));
});

// /alive — the one-word answer the .org landing page asks for (2027-01-01).
// That page is served by GitHub, not by this Mac, so it can tell a visitor
// when BD is unreachable: its script fetches this and, on failure, shows
// "Short maintenance disconnection". The CORS header is what makes the test
// honest: when this server or the tunnel is down, Cloudflare answers with its
// own error page, which carries no such header, so the page's fetch FAILS
// instead of mistaking an error page for BD. Nothing is read or written here.
app.get('/alive', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.type('text/plain').send('ok');
});

// /qr — a QR code for any BD URL, defaulting to the headset check. Opened on a
// Mac or a phone and LOOKED AT through a headset's passthrough, which on a
// Quest is the quickest way to get a page open. See qr.html for why that is
// true of a Quest and not of a Vision Pro demo unit.
app.get('/qr', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.sendFile(require('path').join(__dirname, 'qr.html'));
});

// /plate — "The Plate and the Plan": the coordinate frames a headset
// introduces, drawn in 2-D with live arithmetic. The monospace figure in
// ThreeJS_and_VR_2026-09-28.md §5k says the same thing and says it worse.
//
// Served from here rather than as a hosted artifact because an artifact is
// private to the account that published it, and that need not be the account
// the reader's browser is signed in to. A page explaining a diagram should not
// have a sign-in between it and the diagram.
app.get('/plate', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.sendFile(require('path').join(__dirname, 'plate.html'));
});

// /n/<uuid> — THE PERMANENT PUBLIC URL OF A NODE.
//
// Every node has carried `url: 'butterflydreaming.org/n/<uuid>'` since the MM1
// migration — see URL_PREFIX in bd_tool.js, the create-cluster/create-subfamily
// handlers below, and migrate_mm1.js. That is the project's durable identity,
// deliberately NOT the DB's elementId, which regenerates on reimport.
//
// Until now nothing SERVED that shape. The id was an identity without an
// address: every link BD could produce was a state blob (?data= / #data= / ?j=)
// carrying a script, which names a reading of a node rather than the node. This
// route is the whole of the server side — hand back the single-page app and
// leave the uuid in the address bar for viewer.js to resolve against cy.
//
// THE STEM IS COSMETIC; THE PATH IS NOT. Stored urls say .org, the tunnel
// serves graph.virtualfictions.uk and now butterflydreaming.net, and all three
// name the same node. So this matches on the PATH ONLY and never on the host,
// and nothing rewrites the stored `url` values — those are identity, and a
// migration that "corrected" the stem would break every link already in the
// wild to fix a cosmetic mismatch.
//
// A malformed id is a 404 here rather than a blank app. Once the SPA has
// booted it cannot distinguish "no such node" from "not a node link at all",
// and a mistyped link should fail where saying so is cheap.
app.get('/n/:uuid', (req, res) => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!UUID.test(req.params.uuid)) {
    res.status(404).type('text/plain').send('Not a node id.\n');
    return;
  }
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.sendFile(require('path').join(__dirname, 'index.html'));
});

// ── NOT EVERYTHING IN THE REPO ROOT IS PUBLIC (2026-10-28) ────────────────
//
// `express.static('.')` below serves the WHOLE CHECKOUT, and the checkout holds
// things that must never leave this machine. Found by looking, after the author
// asked about naming a voice: `https://butterflydreaming.net/config.js`
// returned **200**, and that file holds CURATION_CODE, NEO4J_PASSWORD and
// PAIR_CODE. Its `.bak` copies did too. So did `backups/` (database dumps) and
// every raw recording under `voice_sessions/` — and `/api/voice-sessions`
// ENUMERATED the directory names, so nothing even had to be guessed.
//
// Gitignoring protects the REPOSITORY, not the SERVER. Every path here is in
// .gitignore and every one was being handed to anyone who asked. The two lists
// are unrelated and must be maintained separately.
//
// A DENY LIST, not an allow list, because an allow list that misses an asset
// breaks the site silently while a deny list that misses a file only fails to
// protect it — and this had to go in immediately. Reviewing it is cheap:
// anything added to .gitignore should be considered for this list too.
//
// voices/ is DELIBERATELY NOT HERE. The reader's browser does the synthesis, so
// the model must reach the client; see session_notes_2026-10-28.md.
const PRIVATE_PATHS = [
  /^\/config\.js(\.bak[-\w.]*)?$/i,   // secrets, and its timestamped backups
  /^\/backups(\/|$)/i,                // database dumps + .md copies
  /^\/voice_sessions(\/|$)/i,          // a real person's recordings and transcripts
  /^\/voice_dataset[^\/]*(\/|$)/i,    // the pre-2026-10-28 layout, same content
  /^\/voice_models(\/|$)/i,            // trained weights ARE someone's voice
  /^\/bd_voices_private(\/|$)/i,
  /^\/speech_cache(\/|$)/i,
  /^\/\.claude(\/|$)/i,               // agent settings and hooks
  /^\/\.git(\/|$)/i,
  /^\/node_modules(\/|$)/i,
  /^\/MEMORY_SNAPSHOT\.md$/i,         // the mirrored agent memory
  /\.(bak|ckpt|pem|key|env)$/i,
  // 2026-12-19 — NO DOCUMENT IS SERVED. express.static('.') below serves the
  // whole project folder, tracked or not, so every working note, brief and
  // status document in it answered at <site>/<file name>. Nothing a reader's
  // browser loads is a .md, and database dumps have no business here either.
  /\.(md|cypher)$/i,
];

app.use((req, res, next) => {
  let p;
  try { p = decodeURIComponent(req.path); } catch (_) { p = req.path; }
  if (PRIVATE_PATHS.some(re => re.test(p))) {
    // 2026-12-19 — NO NETWORK ADDRESS IN THE LOG. This line used to end with
    // the caller's address, the one place a plain one was written down. The
    // response system's rule is that none ever is.
    console.warn('[BD] refused private path: ' + p);
    res.status(404).type('text/plain').send('Not found.\n');
    return;
  }
  next();
});

app.use(express.static('.', {
  setHeaders: (res, filePath) => {
    // 2026-09-04 — .js too. The bench imports piper_direct.js as a module.
    // max-age=0 already forces revalidation so this was probably never the
    // cause of a stale module, but a dev bench should not leave the question
    // open at all.
    if (filePath.endsWith('.html') || filePath.endsWith('.js')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
  }
}));

// A42 §42.2 — expose the V_Kolam visual module bundle. Path was /visual1/
// originally; renamed to /bd_V_Kolam/ 2026-07-05 (MM1 amendment full URL
// rename). On-disk directory stays as V_Kolam/ — only the served path
// changes. Same no-cache treatment for HTML as the root static, otherwise
// iframe edits get browser-cached and never surface.
app.use('/bd_V_Kolam', express.static('./V_Kolam', {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
  }
}));

// bd_V_Kolam3D — the three-dimensional kolam (2026-09-27). A SIBLING of
// V_Kolam, not a variant of it: same %%bd_ script, different renderer, its own
// Cluster off Graphics. Served path /bd_V_Kolam3D/ maps to on-disk V_Kolam3D/,
// the same served-path / on-disk-dir split as every other module here.
//
// The no-cache on HTML matters more for this one than for most: it pulls
// three.js from a CDN, and a browser-cached wrapper against a fresh module (or
// the reverse) is the kind of mismatch that reads as a library failure.
app.use('/bd_V_Kolam3D', express.static('./V_Kolam3D', {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
  }
}));

// bd_V_ShanShuiV1 — the endless shan shui landscape (2026-11-12). Served path
// /bd_V_ShanShuiV1/ maps to on-disk V_ShanShui/. No-cache on HTML for the same
// reason as Kolam3D: it pulls three.js from a CDN.
app.use('/bd_V_ShanShuiV1', express.static('./V_ShanShui', {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
  }
}));

// bd_V_LorenzV1 — Lorenz's attractor in 3D (2026-11-15). Served path
// /bd_V_LorenzV1/ maps to on-disk V_Lorenz/, as for the other modules. It ran
// from /V_Lorenz/ via the root route for its first day, before this alias
// existed. No-cache on HTML: it pulls three.js from a CDN.
app.use('/bd_V_LorenzV1', express.static('./V_Lorenz', {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
  }
}));

// bd_M_ABC music module bundle. Served path /bd_M_ABC/ maps to on-disk
// M_Music/ directory, matching the V_Kolam served-path / on-disk-dir split.
app.use('/bd_M_ABC', express.static('./M_Music', {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
  }
}));

// bd_M_Fractal L-system music module bundle. On-disk M_Fractal/ mirrors the
// standalone at github.com/wrcstewart/bd_M_Fractal (two-copy convention).
// 2026-10-01 — the granular drone. Served path /bd_M_DroneFrac/, on-disk M_DroneFrac/,
// the same split the other modules use. Its sources/ subdirectory rides along,
// which is how the sample manifest and the .mp3s are reachable.
app.use('/bd_M_DroneFrac', express.static('./M_DroneFrac', {
  setHeaders: (res, filePath) => {
    // .json AND the audio too, not only .html. A rebuilt sample served from
    // cache while the page is demonstrably current is the most misleading
    // failure available: the canary says new, the sound says old. The module
    // also versions its sample URLs by content hash, which is what protects
    // the published copy behind a CDN; this covers local iteration.
    if (/\.(html|json|mp3|m4a|wav)$/.test(filePath)) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
  }
}));

app.use('/bd_M_Fractal', express.static('./M_Fractal', {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
  }
}));

const driver = neo4j.driver(
  'bolt://localhost:7687',
  neo4j.auth.basic(dbLogin().user, dbLogin().password)
);

// ── The socket query route runs these and NOTHING else (2026-12-10) ─────────
//
// The viewer loads the graph by sending Cypher text over the socket
// (queryWS in viewer.js). Until today the server ran whatever text arrived,
// so anyone with a browser console could write to or wipe the database.
// Now the text must match one of the viewer's own READ queries exactly
// (whitespace collapsed). Values travel as $params, never in the text, so an
// exact match leaves nothing to inject.
//
// ADDING A QUERY TO viewer.js MEANS ADDING IT HERE. If you forget, the server
// log says "REFUSED query" with the text, and the viewer gets
// error 'query_not_allowed'. Curation writes do not come this way: they have
// their own handlers, gated by curationCodeOk.
const READ_QUERY_ALLOW = new Set([
  'MATCH (n) RETURN n',
  'MATCH (n)-[r]->(m) RETURN r, n.url AS sUrl, n.name AS sName, toString(id(n)) AS sEid, ' +
    'm.url AS tUrl, m.name AS tName, toString(id(m)) AS tEid',
  'MATCH (c:Cluster)-[r]-(f:Family) RETURN c, r, f',
  'MATCH (sf:Family)-[r:DESCENDS_FROM]->(f:Family) RETURN sf, r, f',
  'MATCH (n {url: $url}) OPTIONAL MATCH (n)-[r]-(m) RETURN n, r, m',
  'MATCH (n:TextNode {source_text: $work, gateway: false})-[r]->(c:Cluster {name: $clusterName}) RETURN n, r',
  // 2026-12-20 — LIVE UPDATE. A page told that nodes have changed
  // (`corpus_updated`) fetches just those nodes and every edge touching them,
  // in the same two shapes the graph load uses. See syncCorpus in viewer.js.
  'MATCH (n) WHERE n.url IN $urls RETURN n',
  'MATCH (n)-[r]->(m) WHERE n.url IN $urls OR m.url IN $urls RETURN r, n.url AS sUrl, n.name AS sName, ' +
    'toString(id(n)) AS sEid, m.url AS tUrl, m.name AS tName, toString(id(m)) AS tEid',
]);
// fetchNodesSince sends one query per label; the label is spliced into the
// text, so it is checked against the viewer's SYNC_LABELS list.
const READ_SINCE_LABELS = ['TextNode', 'Cluster', 'Family', 'SubFamily', 'Entry', 'Root'];
for (const label of READ_SINCE_LABELS) {
  READ_QUERY_ALLOW.add(`MATCH (n:${label}) WHERE n.updated_at > $since OPTIONAL MATCH (n)-[r]-(m) RETURN n, r, m`);
}
function readQueryAllowed(q) {
  if (typeof q !== 'string') return false;
  return READ_QUERY_ALLOW.has(q.replace(/\s+/g, ' ').trim());
}

// MM2 (2026-07-11) — HTTP endpoints for the External Viewer's default-node
// and prev/next sibling navigation. Uses the `hasModuleScript` property
// (set by migrate_mm2.js) plus a min/max-seq boundary check. All numeric
// values returned as plain JS numbers.

const toNum = (v) => (v && typeof v.toNumber === 'function' ? v.toNumber() : v);

function serializeNode(props) {
  return {
    script:      props.text        || '',
    node_url:    props.url         || null,
    source_text: props.source_text || null,
    title:       props.title       || null,
    name:        props.name        || null,
    seq:         toNum(props.seq   ?? null)
  };
}

// GET /api/module-default?module=<id>
// Returns the first content node (min seq) tagged hasModuleScript=<id>,
// plus isFirst (always true) + isLast (true iff module has exactly one node).
app.get('/api/module-default', async (req, res) => {
  const module = req.query.module;
  if (!module || typeof module !== 'string') {
    return res.status(400).json({ error: 'missing module param' });
  }
  const session = driver.session({ database: 'memgraph' });
  try {
    const firstResult = await session.run(
      `MATCH (n:TextNode)
       WHERE n.hasModuleScript = $module
         AND (n.gateway IS NULL OR n.gateway = false)
       RETURN n ORDER BY n.seq ASC LIMIT 1`,
      { module }
    );
    if (firstResult.records.length === 0) {
      return res.status(404).json({ error: 'no default node found' });
    }
    const countResult = await session.run(
      `MATCH (n:TextNode)
       WHERE n.hasModuleScript = $module
         AND (n.gateway IS NULL OR n.gateway = false)
       RETURN count(n) AS c`,
      { module }
    );
    const count = toNum(countResult.records[0].get('c'));
    const props = firstResult.records[0].get('n').properties || {};
    res.set('Cache-Control', 'no-store');
    res.json({
      ...serializeNode(props),
      isFirst: true,
      isLast: count === 1
    });
  } catch (err) {
    console.error('[BD] /api/module-default error:', err.message);
    res.status(500).json({ error: err.message });
  } finally {
    await session.close();
  }
});

// GET /api/module-sibling?node_url=<url>&direction=next|prev
// Returns the adjacent sibling under the same hasModuleScript module.
// LIMIT 2 trick: 0 rows → { node_url: null } (edge). 1 row → sibling +
// boundary flag. 2 rows → sibling + more beyond.
app.get('/api/module-sibling', async (req, res) => {
  const nodeUrl   = req.query.node_url;
  const direction = req.query.direction;
  if (!nodeUrl || typeof nodeUrl !== 'string') {
    return res.status(400).json({ error: 'missing node_url param' });
  }
  if (direction !== 'next' && direction !== 'prev') {
    return res.status(400).json({ error: 'direction must be next or prev' });
  }
  const dirOp    = direction === 'next' ? '>'   : '<';
  const dirOrder = direction === 'next' ? 'ASC' : 'DESC';

  const session = driver.session({ database: 'memgraph' });
  try {
    const currResult = await session.run(
      `MATCH (n:TextNode {url: $url})
       RETURN n.seq AS seq, n.hasModuleScript AS mod`,
      { url: nodeUrl }
    );
    if (currResult.records.length === 0) {
      return res.status(404).json({ error: 'current node not found' });
    }
    const currSeq = toNum(currResult.records[0].get('seq'));
    const module  = currResult.records[0].get('mod');
    if (!module) {
      return res.status(400).json({ error: 'current node has no hasModuleScript' });
    }
    // Fetch up to 2 in the requested direction; presence of the 2nd tells us
    // whether the sibling is on the boundary of the module in that direction.
    const sibResult = await session.run(
      `MATCH (n:TextNode)
       WHERE n.hasModuleScript = $module
         AND n.seq ${dirOp} $currSeq
         AND (n.gateway IS NULL OR n.gateway = false)
       RETURN n ORDER BY n.seq ${dirOrder} LIMIT 2`,
      { module, currSeq }
    );
    res.set('Cache-Control', 'no-store');
    if (sibResult.records.length === 0) {
      return res.json({ node_url: null });
    }
    const hasMoreInDir = sibResult.records.length === 2;
    const props = sibResult.records[0].get('n').properties || {};
    return res.json({
      ...serializeNode(props),
      // If we arrived via NEXT, we came from something with a smaller seq,
      // so there IS a prev — isFirst false. Symmetric for PREV.
      isFirst: direction === 'prev' ? !hasMoreInDir : false,
      isLast:  direction === 'next' ? !hasMoreInDir : false
    });
  } catch (err) {
    console.error('[BD] /api/module-sibling error:', err.message);
    res.status(500).json({ error: err.message });
  } finally {
    await session.close();
  }
});

// GET /api/nav-structure
// Returns the whole nav DAG in one JSON blob so the curator page (curator.html)
// can build its Family / SubFamily / Cluster columns + parent-list panel
// client-side. Read-only endpoint — phase 1 of the browser-based nav editor.
//
// Shape:
//   { families: [...], subFamilies: [...], clusters: [...], edges: [...] }
// Node objects: { url, name, text }
// Edge objects: { from_url, from_name, to_url, to_name, weight }
//   (from = parent, to = child; DESCENDS_FROM direction is Parent → Child)
// ---------------------------------------------------------------------------
// 2026-09-02 — SPEECH, stage 0. **SCAFFOLDING, NOT THE SHIPPING PATH.**
//
// 2026-09-03 — BD derives every high-data presentation on the CLIENT; the only
// exception is one-off .mp3s for the HTML player. Serving synthesised audio from
// here would put ~1 MB per node of CENTRALISED bandwidth through one machine,
// which fails at the thousands-of-users scale BD is designed for — caching fixes
// the CPU cost, not the transfer. **If it cannot be done in the browser it is not
// viable**, so this endpoint exists only to exercise the toggle, the serialiser,
// the interrupt/queue behaviour and the iOS gesture before an in-browser engine
// is chosen. Do not build on it. See speech_plan.md.
//
// Deliberately macOS `say`. The voice is a placeholder and will be replaced by a
// fine-tuned one; everything AROUND it — the serialiser that strips the render
// directives, generation at first request, the cache, the lazy per-node fetch,
// the playback gesture — is the part that has to be right, and none of it cares
// whose voice comes out. Proving that with a voice already on the machine costs
// nothing and finds the plumbing faults before anyone spends an hour recording.
//
// Swapping in Piper or a fine-tune later is this one exec call.
const SPEECH_DIR   = './speech_cache';
const SPEECH_VOICE = process.env.BD_SPEECH_VOICE || 'Daniel';   // en_GB
const SPEECH_MAX   = 8000;   // characters; a guard, not a policy
if (!fs.existsSync(SPEECH_DIR)) fs.mkdirSync(SPEECH_DIR, { recursive: true });

// 2026-09-03 — bench results into the server log. speech_bench.html is
// standalone and has none of viewer.js's console forwarding, so without this the
// only way to see a phone's numbers is to read them off the screen and retype
// them. Scaffolding, like /api/speak.
// 2026-09-03 — hand the bench a real section of the corpus instead of a pasted
// paragraph. Reads the reading spine (CHILD) forward from a section-title node
// and returns the passages in seq order, joined.
//
// This is the first time the speech work meets actual authored text at length:
// six passages, ~3.6 kB, the Peng Bird opening of the Zhuangzi. Short test
// sentences flatter a synthesiser — long-form prose is where prosody, breath and
// the transliterated names either hold up or do not.
app.get('/api/section', async (req, res) => {
  const url = String(req.query.url || '');
  const max = Math.min(parseInt(req.query.max, 10) || 12, 40);
  if (!url) return res.status(400).json({ error: 'no url' });
  const s = driver.session({ database: 'memgraph' });
  try {
    const r = await s.run(
      'MATCH (t:TextNode {url: $url})-[:CHILD*0..' + max + ']->(p:TextNode) ' +
      'RETURN p.seq AS seq, p.text AS text ORDER BY p.seq',
      { url });
    let parts = r.records
      .map(x => ({ seq: toNum(x.get('seq')), text: x.get('text') || '' }))
      .filter(x => x.seq !== null && x.seq > 0 && x.text);

    // The CHILD spine runs through the WHOLE work, so it overshoots the first
    // section. The passages name their own section — "... - The Peng Bird
    // (part 3). ..." - so the label is the boundary; take passages up to the
    // first change of it. Pass ?all=1 for the entire spine.
    const label = s2 => {
      const m = String(s2).match(/[-\u2014]\s*([^.]+?)\s*\(part\s*\d+\)/i);
      return m ? m[1].trim() : null;
    };
    let section = null;
    if (req.query.all !== '1' && parts.length) {
      const first = label(parts[0].text);
      if (first) {
        section = first;
        const end = parts.findIndex(x => label(x.text) !== first);
        if (end > 0) parts = parts.slice(0, end);
      }
    }
    res.json({ count: parts.length, section, text: parts.map(x => x.text).join('\n\n') });
  } catch (err) {
    console.error('[BD] /api/section failed:', err.message);
    res.status(500).json({ error: err.message });
  } finally { await s.close(); }
});

// ---------------------------------------------------------------------------
// 2026-09-05 — VOICE RECORDING. Authoring infrastructure, not runtime.
//
// BD derives every high-data presentation on the client, but that rule governs
// what is served to thousands of users. This is a capture rig for one person on
// one machine, in the same family as bd_tool.js: it writes to local disk and has
// no place in the deployed system.
//
// LJSpeech layout, which is what piper's preprocessing expects:
//   voice_sessions/<session>/wav/0001.wav   one file PER PROMPT
//   voice_sessions/<session>/metadata.csv   0001|exact transcript
//
// One file per prompt rather than one long take: training pairs each clip with
// its text, so recording prompt-by-prompt buys the alignment for free instead of
// requiring it to be recovered by hand afterwards.
//
// 2026-10-28 — ONE DIRECTORY PER SPEAKER. This was a single hardcoded
// `voice_dataset/`, which meant the next person to sit at the rig recorded ON
// TOP of the last person's set: same prompts, same ids, same filenames,
// silently replaced. The author asked for this before his wife's session, for
// exactly that reason. A clip can no longer be written without naming a
// session, and the rig refuses to record until one is chosen.
//
// A SESSION IS A SPEAKER'S SET, NOT A SITTING. It is created once, carries the
// date and time it was created, and is resumed across as many sittings as the
// set takes. That distinction is load-bearing: resume works by finding the
// first prompt WITHOUT audio, so splitting one speaker across two directories
// would make both of them restart from the beginning.
// ── THE VOICE RIG IS AUTHORING, AND AUTHORING MUST BE GATED (2026-10-28) ──
//
// These endpoints WRITE TO DISK. Proved rather than supposed: a single
// unauthenticated POST from the public internet to
// `https://butterflydreaming.net/api/voice-session?label=anonproof` created
// `voice_sessions/2026-10-28_1804_anonproof` on this machine. With
// /api/voice-clip accepting 80 MB per request, that is an open write primitive,
// and /api/voice-sessions enumerated the directory names besides.
//
// `curationCodeOk()` is this project's ONE check and is timing-safe. It is used
// here rather than any IP test, because **cloudflared makes every visitor
// 127.0.0.1** — a loopback check grants the whole internet.
//
// The rig and voice_compare.html ask for the code once and keep it in
// localStorage. A 403 tells them to ask again.
function voiceGate(req, res, next) {
  if (curationCodeOk(String(req.query.code || ''))) return next();
  console.warn('[BD] voice API refused (no/bad code): ' + req.path);
  res.status(403).json({ error: 'code required', needsCode: true });
}

const VOICE_ROOT = './voice_sessions';

// THE PROMPT SETS ON OFFER. Two texts with different purposes, so the reader
// picks one when the session opens rather than taking whatever happens to be
// the default:
//
//   basic — 63 plain modern sentences, written to dodge espeak traps and cover
//           the phonemes evenly. Trains a plain, neutral reading.
//   tao   — Tao Te Ching chapters 1-19, 125 utterances. Same coverage, but the
//           text is unhurried, and a fine-tune learns DELIVERY most stubbornly
//           of all. Complete at utterance 73; the rest is margin.
//
// A SESSION IS BOUND TO ITS SET and the choice cannot be changed afterwards,
// because a prompt id is a POSITION: `0042` is a different sentence in each.
// Mixing them inside one directory would give a set that looks complete and is
// half one text and half another.
const PROMPT_SETS = {
  basic: { label: 'Basic',        file: './voice_prompts_basic.json' },
  tao:   { label: 'Tao Te Ching', file: './voice_prompts_tao.json'   },
  // 2026-11-01 — the set for the second recording of the author's wife. The
  // first gave a "fluid meditative" voice, which he judged short of punch for
  // the Grimm stories and the poetry: *"we need a new training set so that her
  // voice all suits the grimms stuff and the poetry"*. Drawn from BD's OWN
  // corpus, so the licence is the project's own public-domain text and the
  // register is the register the voice will actually have to read.
  mixed: { label: 'Mixed registers', file: './voice_prompts_mixed.json' },
};
const DEFAULT_PROMPT_SET = 'tao';

function readPromptSet(id) {
  const entry = PROMPT_SETS[id];
  if (!entry) return null;
  try {
    const p = JSON.parse(fs.readFileSync(entry.file, 'utf8'));
    return { id, label: entry.label, version: p.version || 0,
             count: (p.prompts || []).length, complete_at: p.complete_at || null,
             reading_notes: p.reading_notes || [], prompts: p.prompts || [] };
  } catch (_) { return null; }
}

// 2026-10-28 — which fine-tuned voices are actually on disk.
//
// `local/<name>` in piper_direct.js resolves to voices/<name>.onnx plus
// voices/<name>.onnx.json, and BOTH must be present: the config carries
// phoneme_id_map and the inference scales, so a model without its config
// cannot be spoken at all. So this lists PAIRS, never a lone .onnx — a
// half-installed voice offered in a dropdown fails at synthesis with nothing
// on screen to say why.
app.get('/api/local-voices', voiceGate, (req, res) => {
  try {
    const dir = './voices';
    const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
    const out = [];
    for (const f of files) {
      if (!f.endsWith('.onnx')) continue;
      const name = f.slice(0, -5);
      if (!files.includes(f + '.json')) continue;      // no config, not speakable
      let bytes = 0, mtime = null;
      try { const st = fs.statSync(`${dir}/${f}`); bytes = st.size; mtime = st.mtime; } catch (_) {}
      out.push({ id: 'local/' + name, name, bytes, mtime });
    }
    out.sort((a, b) => String(b.mtime).localeCompare(String(a.mtime)));
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json({ voices: out });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// What the rig needs to build the dropdown: every set, without the prompts.
app.get('/api/prompt-sets', voiceGate, (req, res) => {
  const out = [];
  for (const id of Object.keys(PROMPT_SETS)) {
    const p = readPromptSet(id);
    if (p) { const { prompts, ...meta } = p; out.push(meta); }
  }
  res.json({ sets: out, default: DEFAULT_PROMPT_SET });
});

// One set in full. The rig asks for the set its SESSION is bound to, so a
// resumed session always gets the text its ids were recorded against.
app.get('/api/prompts', voiceGate, (req, res) => {
  const p = readPromptSet(String(req.query.set || ''));
  if (!p) return res.status(404).json({ error: 'no such prompt set' });
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.json(p);
});

// Whole-string match with no dots and no separators, so a name arriving in a
// query string cannot climb out of VOICE_ROOT however it is spelled.
const VOICE_SESSION_RE = /^\d{4}-\d{2}-\d{2}_\d{4}_[a-z0-9-]{1,24}$/;

const voiceSessionDir = (raw) =>
  VOICE_SESSION_RE.test(String(raw || '')) ? `${VOICE_ROOT}/${raw}` : null;

// What is actually on disk for one session. Counting the WAVS rather than the
// manifest rows is deliberate: audio is the thing that cannot be regenerated,
// and the rig resumes on what it can hear, not on what a csv claims.
function voiceSessionStat(name) {
  const wav = `${VOICE_ROOT}/${name}/wav`;
  let ids = [], bytes = 0;
  try {
    ids = fs.readdirSync(wav).filter(f => f.endsWith('.wav')).map(f => f.slice(0, -4)).sort();
    for (const id of ids) { try { bytes += fs.statSync(`${wav}/${id}.wav`).size; } catch (_) {} }
  } catch (_) {}
  // WHICH PROMPT SET THESE CLIPS BELONG TO. The prompt ids are positions in
  // voice_prompts.json, so they only mean anything alongside the set that
  // produced them: `0042` in the v2 narrative set and `0042` in the v3 Tao set
  // are different sentences. Without this, resuming an older session shows the
  // new text under the old numbers and the mismatch is invisible — the audio
  // and its metadata.csv stay correct, but the reader is handed the wrong line.
  let promptSet = null;
  try { promptSet = normaliseStamp(JSON.parse(
          fs.readFileSync(`${VOICE_ROOT}/${name}/prompt_set.json`, 'utf8'))); }
  catch (_) {}
  return { session: name, recorded: ids, bytes, promptSet };
}

// A session stamped before the sets were named has no `id`. Everything written
// before 2026-10-28 was the basic set, verified row by row at the time.
function normaliseStamp(st) {
  if (!st) return null;
  if (st.id) return st;
  return { ...st, id: st.version === 3 ? 'tao' : 'basic', inferred: true };
}

// Every session on disk, newest first, so a set can be resumed by picking it
// rather than by remembering what it was called.
app.get('/api/voice-sessions', voiceGate, (req, res) => {
  try {
    const names = fs.existsSync(VOICE_ROOT)
      ? fs.readdirSync(VOICE_ROOT).filter(n => VOICE_SESSION_RE.test(n)).sort().reverse()
      : [];
    res.json({
      sessions: names.map(n => {
        const s = voiceSessionStat(n);
        return { session: n, recorded: s.recorded.length, bytes: s.bytes };
      })
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Open a session. The label is whose voice it is; the timestamp makes it unique
// and tells you later which set came from which evening.
app.post('/api/voice-session', voiceGate, (req, res) => {
  const label = String(req.query.label || '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);
  if (!label) return res.status(400).json({ error: 'a session needs a name - whose voice is this?' });
  const setId = String(req.query.set || DEFAULT_PROMPT_SET);
  const set = readPromptSet(setId);
  if (!set) return res.status(400).json({ error: 'no such prompt set: ' + setId });
  const d = new Date(), pad = n => String(n).padStart(2, '0');
  const name = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
               `_${pad(d.getHours())}${pad(d.getMinutes())}_${label}`;
  const dir = voiceSessionDir(name);
  if (!dir) return res.status(400).json({ error: 'cannot build a valid session name from that label' });
  try {
    fs.mkdirSync(`${dir}/wav`, { recursive: true });
    if (!fs.existsSync(`${dir}/prompt_set.json`)) {
      fs.writeFileSync(`${dir}/prompt_set.json`, JSON.stringify(
        { id: set.id, label: set.label, version: set.version, count: set.count }) + '\n');
    }
    // Report what is THERE, not zero. Two sessions opened in the same minute
    // under the same label are the same directory, and the rig should show the
    // real count rather than claim an empty set over existing clips.
    const stat = voiceSessionStat(name);
    console.log(`[BD] voice session open: ${name} (${stat.recorded.length} clip(s) present)`);
    res.json({ ok: true, ...stat });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/voice-clip', voiceGate, express.raw({ type: 'audio/wav', limit: '80mb' }),
  (req, res) => {
    const id   = String(req.query.id   || '').replace(/[^0-9A-Za-z_-]/g, '');
    const text = String(req.query.text || '');
    // A clip with no session has nowhere safe to go. Refusing is the whole
    // point of the change: the old unscoped write is how one speaker's set
    // would land on top of another's.
    const dir  = voiceSessionDir(req.query.session);
    if (!dir)  return res.status(400).json({ error: 'no session - open one before recording' });
    if (!id)   return res.status(400).json({ error: 'no id' });
    if (!text) return res.status(400).json({ error: 'no text' });
    if (!req.body || !req.body.length) return res.status(400).json({ error: 'no audio' });
    try {
      const wavDir = `${dir}/wav`;
      fs.mkdirSync(wavDir, { recursive: true });

      // ── AN OVERWRITE MUST BE ASKED FOR (2026-11-01) ──────────────────────
      //
      // On 2026-10-31 a completed session was reopened, the page aimed itself
      // at prompt 0001 with Keep armed, and her first clip was replaced by a
      // room-tone recording. It was recovered only because a staged copy
      // happened to exist. The client bug is fixed too, but THE GUARANTEE
      // BELONGS HERE: a recording is the one artefact in this project that
      // cannot be regenerated, and the server must not destroy one because a
      // page got its index wrong.
      //
      // So replacing an existing clip requires `overwrite=1`, which the page
      // sends only after the reader has confirmed a dialog naming the prompt.
      // Without it this refuses with 409 and says what is already there, which
      // a caller can show. Refusing loudly beats succeeding quietly.
      const wavPath = `${wavDir}/${id}.wav`;
      const already = fs.existsSync(wavPath);
      if (already && req.query.overwrite !== '1') {
        const st = fs.statSync(wavPath);
        console.warn(`[BD] voice-clip ${id} REFUSED: ${req.query.session} already has ` +
                     `that clip (${(st.size / 1024).toFixed(0)} kB, ${st.mtime.toISOString()})`);
        return res.status(409).json({
          error: `prompt ${id} already has a clip in this session ` +
                 `(${(st.size / 1024).toFixed(0)} kB, recorded ${st.mtime.toISOString()}). ` +
                 `Nothing was written. Re-send with overwrite=1 to replace it.`,
          existing: { id, bytes: st.size, recorded: st.mtime.toISOString() },
        });
      }
      fs.writeFileSync(wavPath, req.body);
      if (already) console.warn(`[BD] voice clip ${id} REPLACED in ${req.query.session}`);

      // Rewrite the whole manifest rather than appending: a re-take must REPLACE
      // its line, and appending would leave two rows for one clip — which
      // preprocessing would read as two examples, one of them pointing at audio
      // that no longer matches.
      const csv = `${dir}/metadata.csv`;
      const rows = new Map();
      if (fs.existsSync(csv)) {
        for (const line of fs.readFileSync(csv, 'utf8').split('\n')) {
          const i = line.indexOf('|');
          if (i > 0) rows.set(line.slice(0, i), line.slice(i + 1));
        }
      }
      rows.set(id, text);
      const out = [...rows.entries()].sort((a, b) => a[0].localeCompare(b[0]))
        .map(([k, v]) => `${k}|${v}`).join('\n');
      fs.writeFileSync(csv, out + '\n');

      console.log(`[BD] voice clip ${id} -> ${req.query.session} ` +
                  `(${(req.body.length / 1024).toFixed(0)} kB), ${rows.size} recorded`);
      res.json({ ok: true, id, session: String(req.query.session), recorded: rows.size,
                 bytes: req.body.length, replaced: already });
    } catch (err) {
      console.error('[BD] voice-clip failed:', err.message);
      res.status(500).json({ error: err.message });
    }
  });

// 2026-09-05 — check an edited prompt before it is recorded.
//
// The reader may reword a sentence so it flows better, which is welcome — a
// sentence that fights the reader gives a worse take than a duller one. But an
// added word espeak MISPRONOUNCES would teach the model that those phonemes
// sound like something else, and they recur throughout ordinary English. So the
// edit is checked at the moment it is made, using the same local espeak the
// training pipeline will use.
//
// The ratio test: a word espeak spells out produces far more phonemes than it
// has letters.
app.get('/api/check-prompt', voiceGate, (req, res) => {
  const text = String(req.query.text || '');
  if (!text.trim()) return res.json({ suspect: [] });
  const { execFileSync } = require('child_process');
  const suspect = [];
  try {
    for (const w of text.match(/[A-Za-z][A-Za-z']*/g) || []) {
      if (w.length < 3) continue;
      const ipa = execFileSync('espeak-ng', ['-v', 'en-gb-x-rp', '--ipa', '-q', w],
                               { encoding: 'utf8', timeout: 4000 }).trim();
      const syms = [...ipa].filter(c => !' \u02c8\u02cc.,;:!?\''.includes(c)).length;
      if (syms / w.length > 1.9) suspect.push({ word: w, ipa });
    }
    res.json({ suspect });
  } catch (err) {
    // espeak absent is not a reason to block recording — report and carry on.
    res.json({ suspect: [], note: 'check unavailable: ' + err.message });
  }
});

// Which prompts already have audio — so the page can resume rather than
// restart, and so a session can be done in more than one sitting.
app.get('/api/voice-status', voiceGate, (req, res) => {
  const name = String(req.query.session || '');
  if (!voiceSessionDir(name)) return res.status(400).json({ error: 'no session' });
  try {
    res.json(voiceSessionStat(name));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// THE ALLOW-LIST FOR THE PAGE'S OWN CHECKS (increment 3). Capitalised words
// from BD's published texts: nothing here that is not already public.
app.get('/api/response-allowed', async (req, res) => {
  if (!RESPONSE_SETTINGS.responses.box) return res.status(404).json({ error: 'not found' });
  try { await refreshResponseAllow(); } catch (_) {}
  res.set('Cache-Control', 'public, max-age=600');
  res.json({ version: responseChecks.VERSION, words: Array.from(RESPONSE_ALLOW.words) });
});

// 2026-12-20 — CURATION CODE REQUIRED. This wrote up to 8,000 characters from
// any caller on the internet into the server log. The two bench pages that
// use it (speech_bench.html, terrain3d_bench.html) ask for the code once and
// send it in the header; without it their results stay on the screen.
app.post('/api/bench-log', requireCuration, (req, res) => {
  const body = (req.body && typeof req.body.log === 'string') ? req.body.log : '';
  const tag  = (req.body && typeof req.body.tag === 'string') ? req.body.tag : 'bench';
  console.log('\n===== SPEECH BENCH [' + tag + '] =====\n' + body.slice(0, 8000) + '\n===== end =====\n');
  res.json({ ok: true });
});

// 2026-12-19 — CURATION CODE REQUIRED. The reader's browser has done its own
// synthesis since 2026-09-04 and nothing on the site calls this, yet any caller
// could make the server speak 8,000 characters and write the file to disk.
app.post('/api/speak', requireCuration, async (req, res) => {
  const text = (req.body && typeof req.body.text === 'string') ? req.body.text.trim() : '';
  if (!text) return res.status(400).json({ error: 'no text' });
  if (text.length > SPEECH_MAX) return res.status(413).json({ error: 'too long' });

  // Keyed on the TEXT, not the node: a node whose text has not changed is never
  // re-spoken, an edited node regenerates by itself, and two nodes that happen
  // to share a line share the file. The voice is in the key too, so changing it
  // does not serve stale audio from the previous one.
  const key  = crypto.createHash('sha1').update(SPEECH_VOICE + '\u0000' + text).digest('hex');
  const file = `${SPEECH_DIR}/${key}.m4a`;

  const send = () => res.sendFile(file, { root: __dirname }, err => {
    if (err) { console.error('[BD] speak send failed:', err.message); }
  });

  if (fs.existsSync(file)) return send();

  // `say` takes the text on stdin, so nothing about it is shell-interpolated —
  // node text is curator-authored and can hold anything.
  const { execFile } = require('child_process');
  const child = execFile('say', ['-v', SPEECH_VOICE, '-o', file, '--data-format=aac'],
    { timeout: 60000 }, (err) => {
      if (err) {
        console.error('[BD] say failed:', err.message);
        try { fs.unlinkSync(file); } catch (_) {}
        if (!res.headersSent) res.status(500).json({ error: 'synthesis failed' });
        return;
      }
      console.log(`[BD] spoke ${text.length} chars -> ${key}.m4a (${SPEECH_VOICE})`);
      send();
    });
  child.stdin.end(text);
});

app.get('/api/nav-structure', async (req, res) => {
  const session = driver.session({ database: 'memgraph' });
  try {
    const nodesResult = await session.run(
      `MATCH (n)
       WHERE n:Family OR n:Cluster
       RETURN
         CASE
           WHEN n:SubFamily THEN 'SubFamily'
           WHEN n:Family    THEN 'Family'
           WHEN n:Cluster   THEN 'Cluster'
         END AS kind,
         n.url  AS url,
         n.name AS name,
         n.text AS text
       ORDER BY kind, name`
    );
    const families    = [];
    const subFamilies = [];
    const clusters    = [];
    for (const rec of nodesResult.records) {
      const node = {
        url:  rec.get('url'),
        name: rec.get('name'),
        text: rec.get('text') || '',
      };
      const kind = rec.get('kind');
      if      (kind === 'Family')    families.push(node);
      else if (kind === 'SubFamily') subFamilies.push(node);
      else if (kind === 'Cluster')   clusters.push(node);
    }

    const edgesResult = await session.run(
      `MATCH (p)-[r:DESCENDS_FROM]->(c)
       WHERE (p:Family OR p:Cluster) AND (c:Family OR c:Cluster)
       RETURN p.url  AS from_url,
              p.name AS from_name,
              c.url  AS to_url,
              c.name AS to_name,
              coalesce(r.weight, 0) AS weight`
    );
    const edges = edgesResult.records.map(rec => ({
      from_url:  rec.get('from_url'),
      from_name: rec.get('from_name'),
      to_url:    rec.get('to_url'),
      to_name:   rec.get('to_name'),
      weight:    toNum(rec.get('weight')),
    }));

    res.set('Cache-Control', 'no-store');
    res.json({ families, subFamilies, clusters, edges });
  } catch (err) {
    console.error('[BD] /api/nav-structure error:', err.message);
    res.status(500).json({ error: err.message });
  } finally {
    await session.close();
  }
});

// POST /api/save-cluster-parents
// Body: { cluster_url: string, weights: { <subFamilyUrl>: number, ... } }
//
// Semantics (idempotent, complete-truth-per-Cluster):
//   1. DELETE every (f:Family AND NOT :SubFamily)-[:DESCENDS_FROM]->(c) —
//      the direct top-Family parents vanish; a Cluster must attach via a
//      SubFamily under the new model.
//   2. DELETE every (sf:SubFamily)-[:DESCENDS_FROM]->(c) whose url is NOT
//      in the incoming weights map — i.e. SubFamily parents the curator
//      has zero'd out.
//   3. MERGE (sf:SubFamily {url})-[:DESCENDS_FROM]->(c) SET weight for each
//      entry in the map — creates missing edges, updates existing ones.
//
// Weights that come in as 0 (or missing) → that SubFamily is treated as
// NOT a parent. The client is expected to omit zero entries; the server
// only writes edges for weight > 0.
app.post('/api/save-cluster-parents', requireCuration, async (req, res) => {
  const { cluster_url, weights } = req.body || {};
  if (!cluster_url || typeof cluster_url !== 'string') {
    return res.status(400).json({ error: 'cluster_url required' });
  }
  if (!weights || typeof weights !== 'object') {
    return res.status(400).json({ error: 'weights object required' });
  }
  // Filter to strictly positive numeric weights.
  const entries = Object.entries(weights).filter(([, w]) =>
    typeof w === 'number' && isFinite(w) && w > 0
  );
  const keep_urls = entries.map(([url]) => url);

  const session = driver.session({ database: 'memgraph' });
  try {
    // Verify cluster exists first, so an unrelated cypher error later doesn't
    // mask a bad url.
    const check = await session.run(
      'MATCH (c:Cluster {url: $url}) RETURN c.name AS name',
      { url: cluster_url }
    );
    if (check.records.length === 0) {
      return res.status(404).json({ error: 'cluster not found' });
    }
    const clusterName = check.records[0].get('name');

    // Zero-weights case → delete the Cluster IF no gateway TextNodes point
    // at it (CONTAINS_CLUSTER incoming edges). Symmetric to the SubFamily
    // delete rule. If gateways exist, refuse and let the curator resolve
    // manually — the "reassign gateways" case is out of scope for now.
    if (entries.length === 0) {
      const gwCheck = await session.run(
        `MATCH (gw:TextNode)-[:CONTAINS_CLUSTER]->(c:Cluster {url: $url})
         RETURN count(gw) AS n`,
        { url: cluster_url }
      );
      const gatewayCount = toNum(gwCheck.records[0].get('n'));
      if (gatewayCount > 0) {
        return res.status(400).json({
          error: `Cannot delete "${clusterName}": has ${gatewayCount} gateway TextNode child(ren). Detach or reassign those first.`
        });
      }
      await session.run(
        `MATCH (c:Cluster {url: $url}) DETACH DELETE c`,
        { url: cluster_url }
      );
      res.set('Cache-Control', 'no-store');
      return res.json({
        cluster: clusterName,
        cluster_url,
        deleted: true,
      });
    }

    // Step 1 — drop direct top-Family parents.
    const rm1 = await session.run(
      `MATCH (f:Family)-[r:DESCENDS_FROM]->(c:Cluster {url: $url})
       WHERE NOT f:SubFamily
       DELETE r
       RETURN count(r) AS removed`,
      { url: cluster_url }
    );
    const removedFamilyEdges = toNum(rm1.records[0].get('removed'));

    // Step 2 — drop SubFamily parents the curator zero'd out.
    const rm2 = await session.run(
      `MATCH (sf:SubFamily)-[r:DESCENDS_FROM]->(c:Cluster {url: $url})
       WHERE NOT sf.url IN $keep_urls
       DELETE r
       RETURN count(r) AS removed`,
      { url: cluster_url, keep_urls }
    );
    const removedSubFamilyEdges = toNum(rm2.records[0].get('removed'));

    // Step 3 — MERGE each kept SubFamily edge with its new weight.
    let mergedEdges = 0;
    for (const [sfUrl, weight] of entries) {
      const r = await session.run(
        `MATCH (sf:SubFamily {url: $sf_url})
         MATCH (c:Cluster {url: $cluster_url})
         MERGE (sf)-[e:DESCENDS_FROM]->(c)
         SET e.weight = $weight,
             sf.updated_at = $now, c.updated_at = $now
         RETURN count(e) AS n`,
        { sf_url: sfUrl, cluster_url, weight, now: nowMs() }
      );
      mergedEdges += toNum(r.records[0].get('n'));
    }

    res.set('Cache-Control', 'no-store');
    res.json({
      cluster: clusterName,
      cluster_url,
      removedFamilyEdges,
      removedSubFamilyEdges,
      mergedEdges,
    });
  } catch (err) {
    console.error('[BD] /api/save-cluster-parents error:', err.message);
    res.status(500).json({ error: err.message });
  } finally {
    await session.close();
  }
});

// POST /api/create-cluster
// Body: { name: string }
// Creates a new :Cluster node with empty text and a fresh URL. Name
// uniqueness enforced across Family/SubFamily/Cluster (409 on collision).
// Parents get attached in a follow-up via /api/save-cluster-parents.
app.post('/api/create-cluster', requireCuration, async (req, res) => {
  const { name } = req.body || {};
  if (!name || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'name required' });
  }
  const trimmed = name.trim();
  const session = driver.session({ database: 'memgraph' });
  try {
    const exists = await session.run(
      `MATCH (n)
       WHERE (n:Family OR n:Cluster)
         AND n.name = $name
       RETURN labels(n) AS labels LIMIT 1`,
      { name: trimmed }
    );
    if (exists.records.length > 0) {
      const kinds = exists.records[0].get('labels');
      return res.status(409).json({
        error: `A ${kinds.join('+')} node named "${trimmed}" already exists.`
      });
    }
    const url = 'butterflydreaming.org/n/' + crypto.randomUUID();
    await session.run(
      `CREATE (n:Cluster { name: $name, url: $url, text: '',
                           created_at: $now, updated_at: $now })`,
      { name: trimmed, url, now: nowMs() }
    );
    res.set('Cache-Control', 'no-store');
    res.json({ url, name: trimmed });
  } catch (err) {
    console.error('[BD] /api/create-cluster error:', err.message);
    res.status(500).json({ error: err.message });
  } finally {
    await session.close();
  }
});

// POST /api/corpus-poke   (curation code needed)
// Body: { urls: [addresses], removed: true|false }
// bd_tool.js is a separate program: when it removes a response (unpublish)
// it calls this so that every open page drops the node at once. See
// announceCorpus.
app.post('/api/corpus-poke', requireCuration, (req, res) => {
  const urls = cleanCorpusUrls(req.body && req.body.urls);
  if (!urls.length) return res.status(400).json({ error: 'no addresses' });
  announceCorpus(urls, !!(req.body && req.body.removed));
  res.json({ ok: true, told: urls.length });
});

// ── THE REFERRAL PAGE (increment 7, 2026-12-21) ───────────────────────────
// A page for the curator only. The page itself holds nothing private; every
// request it makes carries the curation code and is refused without it.
//
// THE RULE THAT KEEPS A REFERRAL UNPUBLISHED: a referred response is in the
// referral file and nowhere else, and the only code that publishes from that
// file is the `publish` route below, behind requireCuration.
app.get('/referrals', (req, res) => {
  res.sendFile(require('path').join(__dirname, 'referrals.html'));
});

// GET /api/referrals/count   → { waiting }
app.get('/api/referrals/count', requireCuration, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ waiting: Math.max(0, referralCount()) });
});

// GET /api/referrals   → { referrals: [ { id, date, reason, text, rewrite,
//   scores, parent: { uuid, name, text } } ] }, oldest first.
app.get('/api/referrals', requireCuration, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  let list;
  try { list = responseReferrals.list(); }
  catch (err) { return res.status(500).json({ error: 'referral_file_unreadable' }); }
  const s = driver.session({ database: 'memgraph' });
  try {
    const urls = Array.from(new Set(list.map((e) => responsePublish.toUrl(e.node))));
    const r = urls.length
      ? await s.run('MATCH (n) WHERE n.url IN $urls RETURN n.url AS url, n.name AS name, n.title AS title, ' +
                    'n.seq AS seq, n.source_text AS st, n.text AS text', { urls })
      : { records: [] };
    // A text is named as the graph labels it: its name, else "seq: title",
    // else its title or source.
    const nameOf = (x) => {
      const name = x.get('name'), title = x.get('title'), seq = x.get('seq');
      if (name) return String(name);
      if (title) return (seq !== null && seq !== undefined ? String(seq) + ': ' : '') + String(title);
      return String(x.get('st') || '(a text with no name)');
    };
    const byUrl = new Map(r.records.map((x) => [x.get('url'), { name: nameOf(x), text: x.get('text') }]));
    res.json({ referrals: list.map((e) => {
      const p = byUrl.get(responsePublish.toUrl(e.node));
      return { id: e.id, date: e.date, reason: e.reason, text: e.text, rewrite: e.rewrite,
               scores: e.scores || {},
               parent: { uuid: e.node, name: p ? String(p.name || '') : null,
                         text: p ? String(p.text || '') : null } };
    }) });
  } catch (err) {
    console.warn('[responses] the referral list failed (' + (err && err.name || 'error') + ')');
    res.status(500).json({ error: 'failed' });
  } finally { await s.close(); }
});

// POST /api/referrals/:id/publish   Body: { text, name, note }
// What is published is what the body holds: the proposed rewrite, or the
// curator's edit of it. AN EDITED TEXT IS CHECKED AGAIN by the same checks a
// reader's send gets; if they find anything, nothing is published and the
// curator is shown what was found. (Only stage 1 exists; the later stages
// join this when they are built.) The entry leaves the file only once the
// node is published.
app.post('/api/referrals/:id/publish', requireCuration, async (req, res) => {
  let entry;
  try { entry = responseReferrals.get(String(req.params.id)); }
  catch (_) { return res.status(500).json({ error: 'referral_file_unreadable' }); }
  if (!entry) return res.status(404).json({ error: 'not_waiting' });
  const b = req.body || {};
  const oneLine = (v, max) => (typeof v === 'string' && v.trim() && v.length <= max && !/[\r\n]/.test(v)) ? v.trim() : null;
  const name = oneLine(b.name, 120), note = oneLine(b.note, 300);
  const text = (typeof b.text === 'string') ? responseChecks.normalise(b.text) : '';
  if (!name || !note || !text || text.length > responseMessages.MAX_CHARS * 2) {
    return res.status(400).json({ error: 'bad_fields' });
  }
  const edited = text !== responseChecks.normalise(entry.rewrite.text);
  if (edited) {
    try { await refreshResponseAllow(); } catch (_) {}
    const found = responseChecks.check(text, RESPONSE_ALLOW.words, {
      minChars: responseMessages.MIN_CHARS, labels: true });
    found.finds = found.finds.filter((f) => f.kind !== 'label');   // a label already there is not a fault
    if (found.refuse || found.finds.length) {
      return res.status(422).json({ error: 'checks', refuse: found.refuse || null,
                                    kinds: responseChecks.countKinds(found.finds),
                                    composite: found.composite });
    }
  }
  try {
    const out = await publishRewrite(entry.node, { text, name, note }, 'referral',
                                     { decided_by: 'editor', edited: edited });
    if (out.outcome !== 'published') return res.status(409).json({ error: out.reason || 'not_published' });
    responseReferrals.remove(entry.id);
    writeDecisionRecord(Object.assign({
      date: entry.date, outcome: 'published_by_editor',
      node_parent: responsePublish.toUrl(entry.node), reason: entry.reason,
      versions: { checks: responseChecks.VERSION } }, out.extra));
    res.json({ ok: true, published: out.published, placed: out.placed, waiting: Math.max(0, referralCount()) });
  } catch (err) {
    console.warn('[responses] publishing a referral failed (' + (err && err.name || 'error') + ')');
    res.status(500).json({ error: 'failed' });
  }
});

// POST /api/referrals/:id/decline
app.post('/api/referrals/:id/decline', requireCuration, (req, res) => {
  try {
    const entry = responseReferrals.get(String(req.params.id));
    if (!entry) return res.status(404).json({ error: 'not_waiting' });
    responseReferrals.remove(entry.id);
    writeDecisionRecord({ date: entry.date, outcome: 'declined_by_editor',
      node_parent: responsePublish.toUrl(entry.node), decided_by: 'editor', reason: entry.reason,
      versions: { checks: responseChecks.VERSION } });
    res.json({ ok: true, waiting: Math.max(0, referralCount()) });
  } catch (_) { res.status(500).json({ error: 'referral_file_unreadable' }); }
});

// THE TRIAL PAGE (increment 4, 2026-12-21). For the curator only: type an
// INVENTED sentence and see what each stage would do with it. Nothing is
// stored, nothing is published and NOTHING IS LOGGED: the text, the stripped
// text and the model's answers go back to the page and nowhere else. This is
// the curator's debugging view, the one place the server returns free text.
// (A trial is kept only if the curator then sends a comment on it: see
// /api/response-trial-comment below.)
//
// POST /api/response-trial   body { text, node, carry_on, cloud, held, script }
//   text      what the trial page's own client screening left: stripped,
//             with labels. At most 2000 characters.
//   node      the address (uuid) of the BD text the sentence answers. The
//             safety check and model 2 read that text beside the response.
//             Without it, or if it has no text, neither is run.
//   carry_on  true: if the safety check stops the sentence, run the later
//             parts all the same, to see what they would have said. In real
//             use a stop is a stop.
//   cloud     false: do not ask the outside service this time.
//   gold      false: do not ask the gold-standard rewording model this time.
//   held      the capitalised words the page took out that a local model
//             may look at again: [{ at, word }], from held() in
//             response_checks.js. Checked here (checkedHeld); anything out
//             of order and none is looked at. Never logged, never kept.
//   script    optional, a MEDIA RESPONSE (2026-12-28): the script the module
//             was showing when the response was sent (BD's box asks the
//             module). Checked against the script of the node answered by
//             media_settings.check(), which REBUILDS it from the module's
//             table: nothing of what arrives is copied. No model reads it.
//   -> { media: null (no script came) |
//               { ok: true, same, script, changed, notes }   same true: a
//                 COMMENT (the settings are the node's own; no script is
//                 published); otherwise a VARIATION and `script` is what
//                 would be published after the words |
//               { ok: false, reason, says }   the settings are refused, and
//                 then NOTHING of this response can be published,
//        stage1: { refuse, kinds, stripped },   (the server backstop)
//        names: null | { words: [{ word, kept }], text, ms, version, failed },
//          (server model 1's name reader: `text` is the response with the
//          kept words put back; every later part reads that)
//        safety: null | { verdict, reason, reasons, tell_curator, answer, ms, version },
//        stage2: null | { verdict, reason, kinds, stripped, ms, version },
//        stage3: null | { read, verdict, reason, taken, stripped, ms, version },
//        model2: { read, local, cloud },
//        reword: [ { where, model, not_run } | { where, model, outcome, reason,
//                    text, model_text, name, invitation, copied, found, ms,
//                    version, dollars } ],
//          (model 2's rewording step, one entry for each model it is tried
//          on. It is run only when a judge passed the response on; not_run
//          is then 'not_passed'. `text` is what would be published.)
//        node_text: the start of the BD text that was read, or null,
//        spend: { dollars, calls, limit } | null,   (this month, the outside service)
//        switches: { ... } }
//   stage2 and stage3 are server model 1's small and large removers.
//   stage3.read is what the large remover was given; stage3.taken the
//   stretches it took out, as typed.
//   model2.read is the text model 2 was given. model2.local and model2.cloud
//   are each { not_run: why } or { outcome, reason, reasons, answer,
//   rude_words, invites_contact, contact_left, tell_curator, ms, version }
//   (cloud also `dollars`). not_run is one of: 'off', 'no_key', 'no_text',
//   'stopped_earlier', 'not_asked', 'removers_off', 'spend_limit'.
//   A part is null when its switch is off or an earlier part stopped the
//   text (a later part never reads what an earlier one stopped, except the
//   safety check's stop with carry_on).
//   THE OUTSIDE SERVICE is sent only text that BOTH removers have been over
//   and passed: nothing that has not been through server model 1 leaves
//   this machine.
//
// GET /api/response-trial-texts   (curation code required)
//   -> { texts: [ { node, start } ] }: BD texts the trial page offers to
//   answer. `start` is the first 70 characters.
const TRIAL_TEXTS = [
  'bbd64bf8-fcb0-41e0-9180-70642ceef1f8',     // Tao Te Ching, chapter 8 (water)
  '85e4efc7-1f68-4bed-b334-28f3b249f4e7',     // Zhuangzi, the butterfly dream
  '70cf8525-c5c1-4799-a7c3-7bdbebea71ef',     // Hardy, The Voice
];
// trialNodeText(uuid): what a response to this node is read beside. The prose
// of the node (directive lines dropped, at most 6000 characters); or, for a
// node with no prose (a sub-family, a cluster, an information page not yet
// written: all take a response since 2026-12-24), one sentence giving its
// name, so that the safety check and model 2 have something to hold the
// response against. '' if the node is not there or cannot be read.
function headingText(name) {
  const n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  return n ? 'This is a heading in the anthology, with no text of its own. Its name is: ' + n + '.' : '';
}
// A module node with no words of its own yet (2026-12-28): the checks are told
// what kind of thing it is, so that a response about how it looks or sounds
// is not judged to have "nothing to do with the text".
function moduleText(name) {
  const n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  return 'This is a media piece in the anthology: a picture or a sound made by a program from a few settings, with no words of its own.' +
         (n ? ' Its name is: ' + n + '.' : '') +
         ' A response to it may speak of how it looks, sounds or moves, of what it brings to mind, or of its settings.';
}
async function trialNodeText(uuid) {
  if (!responseNodeInfo.isUuid(uuid)) return '';
  const s = driver.session({ database: 'memgraph' });
  try {
    const r = await s.run('MATCH (n) WHERE n.url = $url RETURN n.text AS text, coalesce(n.name, n.title, n.source_text) AS name LIMIT 1',
                          { url: 'butterflydreaming.org/n/' + String(uuid).toLowerCase() });
    if (!r.records.length) return '';
    const t = r.records[0].get('text');
    const prose = typeof t === 'string' ? responsePublish.proseOf(t).slice(0, 6000) : '';
    if (!prose && typeof t === 'string' && /^%%bd_(p_)?module[ \t]/m.test(t)) return moduleText(r.records[0].get('name'));
    return prose || headingText(r.records[0].get('name'));
  } catch (_) { return ''; } finally { await s.close(); }
}
// scriptAbove(uuid): the script a media response to this node is compared
// with (2026-12-28). The node's own text if it carries a module script;
// otherwise the nearest above it, following what each response answers (a
// COMMENT on a module node carries no script of its own: the author's "link
// to the first media module node going back up the tree that carries a
// script"). '' if there is none within 12 steps or the node cannot be read.
// A published node's text is fixed, so this is the same on every reading.
async function scriptAbove(uuid) {
  if (!responseNodeInfo.isUuid(uuid)) return '';
  const s = driver.session({ database: 'memgraph' });
  try {
    let url = 'butterflydreaming.org/n/' + String(uuid).toLowerCase();
    for (let i = 0; i < 12 && url; i++) {
      const r = await s.run('MATCH (n) WHERE n.url = $url RETURN n.text AS text, n.responds_to AS up LIMIT 1', { url });
      if (!r.records.length) return '';
      const t = r.records[0].get('text');
      if (typeof t === 'string' && /^%%bd_(p_)?module[ \t]/m.test(t)) return t;
      url = r.records[0].get('up');
    }
    return '';
  } catch (_) { return ''; } finally { await s.close(); }
}
app.get('/response-trial', (req, res) => {
  res.sendFile(require('path').join(__dirname, 'response_trial.html'));
});

// Every node a response could answer, by the same rule as the response box
// (response_node_info.js): since 2026-12-24 that is every node below the top
// layers. So: every text (passages, gateways, title pages), the families,
// sub-families and clusters, and the information pages. Left out: Root; an
// Entry that is not an information page; hubs and support texts. `start` is
// the opening of the node's prose, or for a node with none its name and what
// it is. The three texts of the test set come first; the rest in the order
// of their opening words.
// A PUBLISHED RESPONSE IS OFFERED TOO (2026-12-26). The box in BD has taken
// a response to a response since 2026-12-24, but this list still left them
// out, so the author's send from the box found no such node here. Its
// `start` begins with the NODE'S NAME as BD shows it ("An edited response,
// 26 Dec 2026, 18:01 UTC"), then its opening words: the accounts all open
// "The reader ...", so the name is what tells one from another.
app.get('/api/response-trial-texts', requireCuration, async (req, res) => {
  const s = driver.session({ database: 'memgraph' });
  try {
    const r = await s.run(
      'MATCH (n) WHERE n.url IS NOT NULL AND NOT n:Root ' +
      '  AND n.hub_kind IS NULL AND (n.source IS NULL OR NOT n.source IN $closed) ' +
      'OPTIONAL MATCH (i:Entry)-[:CONTAINS*1..8]->(n) WHERE i.url = $info ' +
      'WITH n, count(i) AS under WHERE NOT n:Entry OR under > 0 ' +
      'RETURN n.url AS url, n.text AS text, labels(n) AS labels, n.source AS source, coalesce(n.name, n.title, n.source_text) AS name',
      { closed: ['support', responsePublish.HUB_SOURCE], info: INFORMATION_NODE_URL });
    const first = [], rest = [];
    r.records.forEach((rec) => {
      const m = /([0-9a-f-]{36})$/i.exec(String(rec.get('url') || ''));
      if (!m) return;
      const t = responsePublish.proseOf(rec.get('text')).replace(/\s+/g, ' ').trim();
      const labels = rec.get('labels') || [];
      const what = labels.indexOf('Cluster') !== -1 ? 'cluster' : labels.indexOf('SubFamily') !== -1 ? 'sub-family'
                 : labels.indexOf('Family') !== -1 ? 'family' : labels.indexOf('Entry') !== -1 ? 'information page' : 'node';
      const name = String(rec.get('name') || '').replace(/\s+/g, ' ').trim();
      const start = (rec.get('source') === responsePublish.SOURCE && name) ? (name + ': ' + t).slice(0, 110)
                  : t ? t.slice(0, 90) : (name ? name + ' (' + what + ', no text)' : '');
      if (!start) return;
      const entry = { node: m[1].toLowerCase(), start };
      (TRIAL_TEXTS.indexOf(entry.node) !== -1 ? first : rest).push(entry);
    });
    first.sort((a, b) => TRIAL_TEXTS.indexOf(a.node) - TRIAL_TEXTS.indexOf(b.node));
    rest.sort((a, b) => a.start.localeCompare(b.start));
    res.json({ texts: first.concat(rest) });
  } catch (_) {
    res.status(500).json({ error: 'texts_failed' });
  } finally { await s.close(); }
});

// GET /api/response-trial-text?node=<uuid>   (curation code required)
//   -> { text }: the whole prose of one BD text (directive lines dropped, at
//   most 6000 characters), for the trial page to show beside the response
//   box. '' if the node has no text. (2026-12-23: the trial page follows BD.)
app.get('/api/response-trial-text', requireCuration, async (req, res) => {
  res.json({ text: await trialNodeText(String(req.query.node || '')) });
});

// WHAT THE CURATOR MAY PUBLISH FROM THE TRIAL PAGE (2026-12-23). Each
// rewording a trial produces is remembered here, in memory only, under a
// random id that goes to the page with it. The publish route takes the ID,
// never text: what is published is exactly what the model wrote and the
// checks passed (the author: no altering; to redo it, send again).
//   id -> { group, node, text, name, model, where, gold, read, at }
//     group  one per trial: its rewordings are versions of ONE response, so
//            publishing one forgets the others.
//     node   uuid of the text answered.   read  what model 2 was given.
// Forgotten after two hours, on a restart, and beyond the newest 80.
const trialPublishable = new Map();
const TRIAL_PUBLISH_MS = 2 * 3600 * 1000;
// THE CURATOR'S RATINGS OF THE REWORDINGS (2026-12-23), for statistics later.
// cleanRatings(list): what the trial page sent, made safe to keep:
//   [ { model, where, gold, rating } ]   rating = a whole number 0 to 10, or
//   null for "not rated". At most 10 entries. Anything malformed -> null.
function cleanRatings(list) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list) || list.length > 10) return null;
  const out = [];
  for (const r of list) {
    if (!r || typeof r.model !== 'string' || !r.model || r.model.length > 80) return null;
    if (r.rating !== null && !(Number.isInteger(r.rating) && r.rating >= 0 && r.rating <= 10)) return null;
    out.push({ model: r.model, where: r.where === 'local' ? 'local' : 'cloud', gold: r.gold === true, rating: r.rating });
  }
  return out;
}
function rememberPublishable(entry) {
  const now = Date.now();
  for (const [k, v] of trialPublishable) if (now - v.at > TRIAL_PUBLISH_MS) trialPublishable.delete(k);
  while (trialPublishable.size >= 80) trialPublishable.delete(trialPublishable.keys().next().value);
  const id = crypto.randomUUID();
  trialPublishable.set(id, Object.assign({ at: now }, entry));
  return id;
}

app.post('/api/response-trial', requireCuration, async (req, res) => {
  const typed = req.body && req.body.text;
  if (typeof typed !== 'string' || !typed.trim() || typed.length > 5000) {
    return res.status(400).json({ error: 'bad_text' });
  }
  try {
    res.json(await inTurn(() => responseChain({
      typed, node: req.body.node, held: req.body.held, script: req.body.script, trial: true,
      carryOn: req.body.carry_on === true, askCloud: req.body.cloud !== false, askGold: req.body.gold !== false })));
  } catch (_) {
    res.status(500).json({ error: 'trial_failed' });
  }
});

// ONE RESPONSE AT A TIME (the author, 2026-12-29: "You can implement the
// queue"). The local models share one Mac: two responses read at once would
// each take longer than both in turn, and could run it out of memory. Every
// run of the chain, a reader's or a trial, waits its turn here.
//   inTurn(fn) -> a promise of fn()'s answer, started when everything asked
//   before it has finished (whether it succeeded or not).
let chainTail = Promise.resolve();
let chainWaiting = 0;
function inTurn(fn) {
  chainWaiting += 1;
  const run = chainTail.then(fn, fn);
  chainTail = run.then(() => { chainWaiting -= 1; }, () => { chainWaiting -= 1; });
  return run;
}

// WORDS INSIDE AN ABC TUNE (2026-12-29; the author's decisions of
// 2026-12-27: a title, composer, lyric or comment line a reader puts in
// their own version of a tune is "handed to the normal screening but still
// remain as comments"; screened but NOT put into the editor's voice; a line
// the removers take anything from goes out whole; and if the screening
// declines them the whole response is declined).
// screenTuneWords(words, nodeText)
//   words     [{ head, text }] from media_settings.check(): the new lines.
//   nodeText  what trialNodeText() gave for the node answered.
//   -> { verdict, reason, keep, asked, kept, ms }
//      verdict  'pass'    `keep` says which lines stay
//               'decline' the safety check or the judge turned them down
//               'refer'   as decline, and the curator is to be told
//               'failed'  a part could not answer: try again later
//      keep     beside `words`: the line's text as screened, or null (left
//               out). Only meaningful on 'pass'.
// The lines are read together, one to a line, by the same parts as a
// response: the checks of the page, the name reader, the safety check, both
// removers and the local judge. No outside service reads them and nothing
// rewords them. Fail closed: a part that is off is 'failed'.
const TUNE_WORDS_ABOUT =
  'This is a tune in the anthology, held as written music. A reader has made their own version of it, and has put ' +
  'a few short lines of words inside the music: a title for their version, a composer\'s name, words to be sung, or ' +
  'a note about the tune. Those lines, one to a line, are the response to be read here. They are not sentences ' +
  'about the tune: a bare title or a line of a song is the usual thing, and it belongs with this tune.';
async function screenTuneWords(words, nodeText) {
  const t0 = Date.now();
  const done = (verdict, reason, keep) => ({ verdict, reason: reason || null, keep: keep || words.map(() => null),
                                             asked: words.length, kept: (keep || []).filter((k) => k !== null).length,
                                             ms: Date.now() - t0 });
  if (!responseSafetyCheck || !responseEntityStage || !responseLocalStage || !responseJudgeLocal ||
      RESPONSE_SETTINGS.stages.model2_local !== 'trial') return done('failed', 'part_off');
  // One line each: a line break inside a line cannot be (they were split on them).
  const lines = words.map((w) => responseChecks.normalise(w.text).replace(/\n/g, ' '));
  const text = lines.join('\n');
  const about = TUNE_WORDS_ABOUT + (nodeText ? '\n\nThe tune as the anthology has it: ' + nodeText.slice(0, 600) : '');
  const one = responseChecks.check(text, RESPONSE_ALLOW.words, { labels: true, minChars: 0 });
  if (one.refuse === 'not_english' || one.refuse === 'hidden_text') return done('decline', one.refuse);
  let work = text, allow = RESPONSE_ALLOW.words, finds = one.finds;
  if (responseNameJudge) {
    const list = responseChecks.held(text, one.finds);
    if (list.length) {
      const stripped = responseChecks.render(text, one.finds);
      const checked = responseChecks.checkedHeld(stripped, list);
      const nj = await responseNameJudge.run(stripped, checked);
      if (nj.words.length) {
        allow = new Set(RESPONSE_ALLOW.words);
        nj.words.forEach((w) => allow.add(w));
        work = nj.text;
        finds = responseChecks.check(work, allow, { labels: true, minChars: 0 }).finds;
      }
    }
  }
  const firstFinds = finds;
  const sc = await responseSafetyCheck.run(responseChecks.render(work, finds), about);
  if (sc.verdict !== 'pass') {
    if (sc.reason === 'stage_failed') return done('failed', 'safety_failed');
    return done(sc.tell_curator ? 'refer' : 'decline', 'safety_' + sc.reason);
  }
  const two = await responseEntityStage.run(work, allow, firstFinds);
  if (two.verdict !== 'pass') return done(two.reason === 'stage_failed' ? 'failed' : 'decline', 'small_remover_' + (two.reason || 'stop'));
  finds = finds.concat(two.finds);
  const three = await responseLocalStage.run(work, finds, allow);
  if (three.verdict !== 'pass') return done(three.reason === 'stage_failed' ? 'failed' : 'decline', 'large_remover_' + (three.reason || 'stop'));
  finds = finds.concat(three.finds);
  // A line anything was taken from goes out whole. `work` has one line for
  // each of `words` unless something went wrong with the line breaks, and
  // then nothing is kept.
  const got = work.split('\n');
  if (got.length !== words.length) return done('pass', null, words.map(() => null));
  const keep = [];
  let at = 0;
  got.forEach((line) => {
    const from = at, to = at + line.length;
    at = to + 1;
    const touched = finds.some((f) => f.start < to + 1 && f.end > from - 1) ||
                    responseChecks.LABELS.some((l) => line.indexOf(l) !== -1);
    keep.push((!touched && line.trim()) ? line.trim() : null);
  });
  const left = keep.filter((k) => k !== null);
  if (!left.length) return done('pass', null, keep);
  // The judge reads only what would be published.
  const j = await responseJudgeLocal.run(left.join('\n'), about);
  if (j.not_run) return done('failed', 'judge_' + j.not_run);
  if (j.outcome === 'pass') return done('pass', null, keep);
  if (j.outcome === 'decline') return done(j.tell_curator ? 'refer' : 'decline', 'judge_' + (j.reason || 'declined'));
  if (j.outcome === 'refer') return done('refer', 'judge_' + (j.reason || 'referred'));
  return done('failed', 'judge_failed');
}

// A COLLAGE'S WORDS, CHANGED BY THE READER (the author, 2026-12-29: "Treat
// the collage text exactly as the ordinary text ie reword it. If it has not
// actually changed then do not reword it"). The changed words go through
// the whole chain as a response to the same node would, rewording included,
// and what the rewording gives stands in the collage.
// rewordCollageText(body, node, askCloud) -> { verdict, reason, text }
//   verdict  'pass' (`text` is the reworded words), 'decline', 'refer', or
//            'failed' (a part could not answer: try again later).
// A fixed sentence the rewording added for an invitation is taken off: in a
// collage it could never be taken out again when its time is up.
async function rewordCollageText(body, node, askCloud) {
  const text = responseChecks.normalise(body);
  const one = responseChecks.check(text, RESPONSE_ALLOW.words, { labels: true });
  const inner = await responseChain({ typed: one.stripped, node, held: responseChecks.held(text, one.finds),
                                      askCloud, askGold: false, trial: false });
  const d = responseDecide.decide(inner);
  if (d.action === 'decline') return { verdict: 'decline', reason: d.reason, text: null };
  if (d.action === 'refer') return { verdict: 'refer', reason: d.reason, text: null };
  if (d.action !== 'publish') return { verdict: 'failed', reason: d.reason, text: null };
  let got = String(d.reword.text || '').trim(), again = true;
  while (again) {
    again = false;
    for (const f of [FIXED_SENTENCES.meeting, FIXED_SENTENCES.contact]) {
      if (f && got.endsWith(f)) { got = got.slice(0, got.length - f.length).trim(); again = true; }
    }
  }
  if (!got) return { verdict: 'decline', reason: 'reword_nothing_left', text: null };
  return { verdict: 'pass', reason: null, text: got };
}

// THE CHAIN: every part, over one response, in order. Used by the trial
// page (which shows all of it) and by a reader's send (processByChain, which
// decides from it with response_decide.js).
//   a.typed    the response, already stripped on the sender's page.
//   a.node     the uuid of the node answered.
//   a.held     the words the page took out and offers to the name reader.
//   a.script   a media response's settings, or nothing.
//   a.trial    true: usable rewordings are remembered for the trial page's
//              Publish button. A reader's response never is.
//   a.carryOn, a.askCloud, a.askGold   the trial page's tick boxes.
// Returns the object the trial page shows. Throws if something breaks.
async function responseChain(a) {
  const carryOn = a.carryOn === true, askCloud = a.askCloud !== false, askGold = a.askGold === true;
  try { await refreshResponseAllow(); } catch (_) {}
  const text = responseChecks.normalise(a.typed);
  const nodeText = await trialNodeText(a.node);
  // The trial page strips before it sends, as the reader's page does, so
  // this is the server's second pass over text that carries labels.
  const one = responseChecks.check(text, RESPONSE_ALLOW.words, { labels: true });
  const st = RESPONSE_SETTINGS.stages;
  // A MEDIA RESPONSE: the settings, checked before any model is asked.
  // `tuneWords`: an ABC tune's new lines of words. They are not in
  // media.script until screenTuneWords() has passed them (below, once a
  // judge has passed the response itself on).
  let media = null, tuneWords = null, collageTexts = null, parentScript = '';
  const mediaOf = (m) => ({ ok: true, same: m.same, script: m.same ? null : m.script, changed: m.changed, notes: m.notes });
  if (typeof a.script === 'string' && a.script.trim()) {
    parentScript = await scriptAbove(a.node);
    const m = parentScript ? mediaSettings.check(a.script, parentScript) : { ok: false, reason: 'parent_no_script' };
    media = m.ok ? mediaOf(m)
                 : { ok: false, reason: m.reason, says: mediaSettings.REASONS[m.reason] || m.reason };
    if (m.ok && m.words && m.words.length) {
      tuneWords = m.words;
      media.words = { asked: m.words.length, kept: 0, verdict: 'not_run', reason: null, ms: null };
    }
    // A collage's changed words: the node's own stand in media.script until
    // rewordCollageText() has been over them (below).
    if (m.ok && m.texts && m.texts.length) {
      collageTexts = m.texts;
      media.text = { asked: m.texts.length, kept: 0, verdict: 'not_run', reason: null, ms: null };
    }
  }
  const out = { media,
                stage1: { refuse: one.refuse, kinds: responseChecks.countKinds(one.finds, text), stripped: one.stripped },
                names: null, safety: null, stage2: null, stage3: null,
                model2: { read: null, local: { not_run: 'off' }, cloud: { not_run: 'off' } },
                node_text: nodeText ? nodeText.slice(0, 300) : null,
                reword: [], spend: null,
                switches: { entity_model: st.entity_model, local_model: st.local_model,
                            name_judge: st.name_judge, safety_check: st.safety_check, model2_local: st.model2_local,
                            model2_cloud: st.model2_cloud } };
  let finds = one.finds;               // every find so far
  let stopped = !!one.refuse;
  // SERVER MODEL 1, the name reader. `work` is the response every later
  // part reads: as it arrived, with the names of public knowledge put
  // back. Those words join the allowed words for this response, so the
  // removers leave them in. The checks are run again on `work`: a word
  // put back is still held to every other rule.
  let work = text, allow = RESPONSE_ALLOW.words;
  if (!stopped && responseNameJudge) {
    const list = responseChecks.checkedHeld(text, a.held);
    const nj = await responseNameJudge.run(text, list);
    out.names = { words: list.map((h, i) => ({ word: h.word, kept: nj.keep[i] === true })), text: nj.text,
                  ms: nj.ms, version: nj.version, failed: nj.failed };
    if (nj.words.length) {
      allow = new Set(RESPONSE_ALLOW.words);
      nj.words.forEach((w) => allow.add(w));
      const again = responseChecks.check(nj.text, allow, { labels: true });
      work = nj.text; finds = again.finds;
      out.names.text = again.stripped;
      if (again.refuse) stopped = true;
    }
  }
  const firstFinds = finds;
  // SERVER MODEL 1, the safety check: reads the response as it arrived,
  // before the removers take anything more out.
  if (!stopped && responseSafetyCheck && nodeText) {
    const sc = await responseSafetyCheck.run(responseChecks.render(work, finds), nodeText);
    out.safety = { verdict: sc.verdict, reason: sc.reason, reasons: sc.reasons, tell_curator: sc.tell_curator,
                   answer: sc.answer, ms: sc.ms, version: sc.version };
    if (sc.verdict !== 'pass' && !(carryOn && sc.reason !== 'stage_failed')) stopped = true;
  }
  let passedSmall = false, passedLarge = false, read = responseChecks.render(work, finds);
  if (!stopped && responseEntityStage) {
    const two = await responseEntityStage.run(work, allow, firstFinds);
    out.stage2 = { verdict: two.verdict, reason: two.reason, kinds: responseChecks.countKinds(two.finds),
                   stripped: two.stripped, ms: two.ms, version: two.version, second: two.second || null };
    if (two.verdict === 'pass') { finds = finds.concat(two.finds); passedSmall = true; read = two.stripped; } else stopped = true;
  }
  if (!stopped && responseLocalStage) {
    // The model reads the labelled text, as it goes on from stage 2: see local_model.js.
    const three = await responseLocalStage.run(work, finds, allow);
    out.stage3 = { read: three.read, verdict: three.verdict, reason: three.reason,
                   taken: three.finds.map((f) => work.slice(f.start, f.end)),
                   stripped: three.stripped, ms: three.ms, version: three.version };
    if (three.verdict === 'pass') { passedLarge = true; read = three.stripped; } else stopped = true;
  }
  // MODEL 2, the judging step. Local and cloud are asked at the same time.
  const shape = (r) => (r.not_run ? { not_run: r.not_run } : {
    outcome: r.outcome, reason: r.reason, reasons: r.reasons, answer: r.answer, rude_words: r.rude_words,
    invites_contact: r.invites_contact, contact_left: r.contact_left, tell_curator: r.tell_curator,
    ms: r.ms, version: r.version, dollars: r.dollars });
  const why = stopped ? 'stopped_earlier' : (!nodeText ? 'no_text' : null);
  out.model2.read = why ? null : read;
  const local = st.model2_local !== 'trial' ? { not_run: 'off' }
    : why ? { not_run: why }
    : responseJudgeLocal.run(read, nodeText);
  const cloud = st.model2_cloud !== 'trial' ? { not_run: 'off' }
    : !responseJudgeCloud ? { not_run: 'no_key' }
    : why ? { not_run: why }
    : !askCloud ? { not_run: 'not_asked' }
    : !(passedSmall && passedLarge) ? { not_run: 'removers_off' }
    : askCloudJudge(read, nodeText);
  out.model2.local = shape(await local);
  out.model2.cloud = shape(await cloud);
  // MODEL 2, the rewording step: only for a response a judge passed on.
  // It is told what that judge noted (the cloud's notes, if it ran).
  const judged = [out.model2.cloud, out.model2.local].filter((j) => !j.not_run);
  const passedOn = judged.find((j) => j.outcome === 'pass');
  // WORDS INSIDE THE TUNE: screened only for a response a judge passed on.
  // What comes through goes back into the script; until then, and if they
  // do not pass, the script holds none of them.
  if (tuneWords && passedOn && !why) {
    const tw = await screenTuneWords(tuneWords, nodeText);
    if (tw.verdict === 'pass') {
      const m = mediaSettings.check(a.script, parentScript, { words: tw.keep });
      if (m.ok) Object.assign(media, mediaOf(m));
      else Object.assign(media, { ok: false, reason: m.reason, says: mediaSettings.REASONS[m.reason] || m.reason });
    }
    media.words = { asked: tw.asked, kept: tw.verdict === 'pass' ? tw.kept : 0, verdict: tw.verdict, reason: tw.reason, ms: tw.ms };
  }
  if (collageTexts && passedOn && !why) {
    const t0 = Date.now(), keep = [];
    let verdict = 'pass', reason = null;
    for (const t of collageTexts) {
      const r = await rewordCollageText(t.text, a.node, askCloud);
      if (r.verdict !== 'pass') { verdict = r.verdict; reason = r.reason; break; }
      keep.push(r.text);
    }
    if (verdict === 'pass') {
      const m = mediaSettings.check(a.script, parentScript, { texts: keep });
      if (m.ok) Object.assign(media, mediaOf(m));
      else Object.assign(media, { ok: false, reason: m.reason, says: mediaSettings.REASONS[m.reason] || m.reason });
    }
    media.text = { asked: collageTexts.length, kept: verdict === 'pass' ? keep.length : 0, verdict, reason, ms: Date.now() - t0 };
  }
  const wordsStop = !!(media && ((media.words && media.words.verdict !== 'pass') || (media.text && media.text.verdict !== 'pass')));
  const group = crypto.randomUUID();
  const answered = responseNodeInfo.isUuid(a.node) ? String(a.node).toLowerCase() : null;
  const rewordOne = async (w) => {
    const head = { where: w.where, model: w.model, gold: w.gold === true };
    const no = (reason) => Object.assign({ not_run: reason }, head);
    if (why) return no(why);
    if (!passedOn) return no(judged.length ? 'not_passed' : 'no_judge');
    if (wordsStop) return no('tune_words');
    const go = () => w.step.run(read, nodeText, passedOn, allow);
    let r;
    if (w.where === 'cloud') {
      if (!w.step) return no('no_key');
      if (!askCloud) return no('not_asked');
      if (w.gold && !askGold) return no('gold_not_asked');
      if (!(passedSmall && passedLarge)) return no('removers_off');
      r = await withinLimit(w.model, go, w.gold ? 0.50 : 0.10);
      if (r.not_run) return no(r.not_run);
      // The second reading is another model's call: its cost is added.
      if (r.check_usage) {
        const c = judgeCost(w.checkModel, r.check_usage);
        const more = (typeof c === 'number') ? c : 0.01;
        responseSpend.add(more);
        r.dollars = (r.dollars || 0) + more;
      }
    } else {
      r = await go();
    }
    // A usable rewording may be published by the curator: see trialPublishable.
    // Refused settings: nothing of the response is publishable (its words
    // may speak of settings that would not be there).
    if (a.trial === true && r.outcome === 'reworded' && answered && RESPONSE_SETTINGS.responses.publishing && !(media && !media.ok)) {
      // `result`: the whole of this trial's answer (every part's result),
      // kept with the record if this version is published.
      head.publish_id = rememberPublishable({ group, node: answered, text: r.text, name: responsePublish.nameFor(a.typed, r.name), invitation: r.invitation,
                                              model: w.model, where: w.where, gold: w.gold === true, mode: r.mode || 'full', read, result: out,
                                              script: (media && media.ok && !media.same) ? media.script : null });
    }
    return Object.assign(head, { outcome: r.outcome, reason: r.reason, text: r.text, model_text: r.model_text, name: r.name,
                                 invitation: r.invitation, copied: r.copied, found: r.found, ms: r.ms, version: r.version,
                                 dollars: r.dollars, mode: r.mode || 'full', why_full: r.why_full || null,
                                 kept_text: r.kept_text || '', check: r.check || null, check_full: r.check_full || null });
  };
  // THE LOCAL MODEL AS FALLBACK (stages.reword_local_fallback, the author
  // 2026-12-29): the cloud models go first, and the local one rewords only
  // if none of them gave a usable rewording. Otherwise all run together.
  if (st.reword_local_fallback === true && responseRewriters.some((w) => w.where === 'cloud')) {
    const first = await Promise.all(responseRewriters.map((w) => (w.where === 'cloud' ? rewordOne(w) : null)));
    const usable = first.some((r) => r && r.outcome === 'reworded');
    out.reword = await Promise.all(responseRewriters.map((w, i) => (first[i] ? first[i]
      : usable ? { not_run: 'not_needed', where: w.where, model: w.model, gold: false } : rewordOne(w))));
  } else {
    out.reword = await Promise.all(responseRewriters.map(rewordOne));
  }
  if (st.model2_cloud === 'trial' || responseRewriters.some((w) => w.where === 'cloud')) {
    const t = responseSpend.total();
    out.spend = t ? { dollars: t.dollars, calls: t.calls, limit: responseSpend.limit } : { dollars: null, calls: null, limit: responseSpend.limit };
  }
  return out;
}

// POST /api/response-trial-publish   (curation code required)
// 2026-12-23. The curator publishes ONE rewording from a trial as a node
// under the text it answers: a DEMONSTRATION response, written by the author
// to show the kind of response BD hopes for. He is the final screen for
// these (his decision); no reader's response can come this way, because the
// route needs the curation code and an id only a trial hands out.
//   body  { id, ratings }
//     id       the `publish_id` the trial gave with that rewording.
//     ratings  optional: the curator's ratings of the rewordings (cleanRatings).
//   -> { published: <uuid>, placed, recorded, variation }
//      `variation` true: the trial carried changed settings, and the node is
//      a module node (the words, then the rebuilt script).
//      `recorded` false: the node is published but the private record of it
//      could not be written.
//   -> 410 { error: 'gone' }      the id is unknown, used, or over two hours old
//   -> 409 { error: <reason> }    the publishing code declined (limit_branch, parent_gone, ...)
// The node is published by the same code as every response, so every open
// page is told (`corpus_updated`) and shows it without a reload.
// THE PRIVATE RECORD: one line in demonstrations.jsonl in the private data
// folder: which node it is, which text it answers, which model's version was
// chosen and which were offered, his ratings, what model 2 read, what was
// published, and `result`: what every part of the trial answered (the same
// shape /api/response-trial returns), for analysis later.
// It is how these nodes can be told from readers' responses (nothing public
// marks them: his decision) and how the rewording models are compared.
const DEMONSTRATIONS_FILE = path.join(RESPONSE_DATA_DIR, 'demonstrations.jsonl');
app.post('/api/response-trial-publish', requireCuration, async (req, res) => {
  const id = String((req.body && req.body.id) || '');
  const e = trialPublishable.get(id);
  if (!e || Date.now() - e.at > TRIAL_PUBLISH_MS) return res.status(410).json({ error: 'gone' });
  if (!RESPONSE_SETTINGS.responses.publishing) return res.status(409).json({ error: 'publishing_off' });
  const ratings = cleanRatings(req.body.ratings) || [];
  // Taken out before publishing, so a second press cannot publish it twice.
  const versions = [];
  for (const [k, v] of trialPublishable) if (v.group === e.group) { versions.push([k, v]); trialPublishable.delete(k); }
  const putBack = () => versions.forEach(([k, v]) => trialPublishable.set(k, v));
  try {
    // An invitation was taken out and BD's fixed sentence put in: the node
    // records it, and when the sentence is to go (sweepFixedSentences).
    const fixed = (e.invitation && e.invitation !== 'none')
      ? { kind: e.invitation, until: Date.now() + FIXED_DAYS * 24 * 3600 * 1000 } : null;
    const out = await publishRewrite(e.node, { text: e.text, name: e.name, note: '', fixed, script: e.script || null }, 'demonstration', null, true);
    if (out.outcome !== 'published') { putBack(); return res.status(409).json({ error: out.reason || 'not_published' }); }
    let recorded = false;
    try {
      fs.mkdirSync(RESPONSE_DATA_DIR, { recursive: true, mode: 0o700 });
      fs.appendFileSync(DEMONSTRATIONS_FILE, JSON.stringify({
        at: new Date().toISOString(), published: responsePublish.toUrl(out.published), answers: responsePublish.toUrl(e.node),
        model: e.model, where: e.where, gold: e.gold, offered: versions.map(([, v]) => v.model),
        ratings, read: e.read, text: e.text, result: e.result,
      }) + '\n', { mode: 0o600 });
      recorded = true;
    } catch (_) { console.warn('[responses] a demonstration was published but its private record could not be written'); }
    res.json({ published: out.published, placed: out.placed, recorded, variation: !!e.script });
  } catch (err) {
    putBack();
    console.warn('[responses] a demonstration could not be published (' + (err && err.name || 'error') + ')');
    res.status(500).json({ error: 'publish_failed' });
  }
});

// POST /api/response-trial-comment   (curation code required)
// 2026-12-22. The curator's comment on one trial, for tuning the stages. THE
// ONE PLACE a trial is kept: the invented sentence, what each stage did with
// it and the comment go, as one line, into trial_comments.jsonl in the private
// data folder (outside the served folder, readable by this user only).
// Nothing is logged. A trial with no comment sent is still kept nowhere.
//   body  { text, comment, ratings, result }
//     text     the invented sentence as typed, at most 5000 characters.
//     comment  the curator's words, at most 2000 characters. May be empty
//              if at least one rewording is rated.
//     ratings  optional: his ratings of the rewordings (cleanRatings).
//     result   what /api/response-trial answered for that sentence (the page
//              sends back what it was shown), at most 80000 characters as JSON.
//   -> { saved: true }, or 400 { error: 'bad_comment' }, or 500 { error: 'not_saved' }
const TRIAL_COMMENTS_FILE = path.join(RESPONSE_DATA_DIR, 'trial_comments.jsonl');
app.post('/api/response-trial-comment', requireCuration, (req, res) => {
  const b = req.body || {};
  let result = null;
  try { result = JSON.stringify(b.result === undefined ? null : b.result); } catch (_) {}
  const ratings = cleanRatings(b.ratings);
  const rated = !!ratings && ratings.some((r) => r.rating !== null);
  if (typeof b.text !== 'string' || !b.text.trim() || b.text.length > 5000 ||
      typeof b.comment !== 'string' || b.comment.length > 2000 || (!b.comment.trim() && !rated) ||
      ratings === null || result === null || result.length > 80000) {
    return res.status(400).json({ error: 'bad_comment' });
  }
  try {
    fs.mkdirSync(RESPONSE_DATA_DIR, { recursive: true, mode: 0o700 });
    fs.appendFileSync(TRIAL_COMMENTS_FILE, JSON.stringify({
      at: new Date().toISOString(), text: b.text, comment: b.comment.trim(), ratings, result: JSON.parse(result),
    }) + '\n', { mode: 0o600 });
    res.json({ saved: true });
  } catch (_) {
    res.status(500).json({ error: 'not_saved' });
  }
});

// POST /api/create-subfamily
// Body: { name: string }
// Creates a new node with labels :Family:SubFamily, an empty text field,
// and a fresh URL. Rejects if a Family/SubFamily/Cluster with the same
// name already exists (surface as 409 for the client to show).
app.post('/api/create-subfamily', requireCuration, async (req, res) => {
  const { name } = req.body || {};
  if (!name || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'name required' });
  }
  const trimmed = name.trim();
  const session = driver.session({ database: 'memgraph' });
  try {
    const exists = await session.run(
      `MATCH (n)
       WHERE (n:Family OR n:Cluster)
         AND n.name = $name
       RETURN labels(n) AS labels LIMIT 1`,
      { name: trimmed }
    );
    if (exists.records.length > 0) {
      const kinds = exists.records[0].get('labels');
      return res.status(409).json({
        error: `A ${kinds.join('+')} node named "${trimmed}" already exists.`
      });
    }
    const url = 'butterflydreaming.org/n/' + crypto.randomUUID();
    await session.run(
      `CREATE (n:Family:SubFamily { name: $name, url: $url, text: '',
                                   created_at: $now, updated_at: $now })`,
      { name: trimmed, url, now: nowMs() }
    );
    res.set('Cache-Control', 'no-store');
    res.json({ url, name: trimmed });
  } catch (err) {
    console.error('[BD] /api/create-subfamily error:', err.message);
    res.status(500).json({ error: err.message });
  } finally {
    await session.close();
  }
});

// POST /api/save-subfamily-parents
// Body: { subfamily_url, weights: { <familyUrl>: number } }
//
// Symmetric to /api/save-cluster-parents but for the SubFamily→Family tier:
//   - Zero-sum special case: if the SubFamily has NO Cluster children, the
//     SubFamily itself is deleted (matches the user's "abort creation" rule).
//     If it has Cluster children, delete is refused (would orphan them).
//   - Otherwise: drop Family parents not in the map, MERGE the rest with
//     their new weights.
app.post('/api/save-subfamily-parents', requireCuration, async (req, res) => {
  const { subfamily_url, weights } = req.body || {};
  if (!subfamily_url || typeof subfamily_url !== 'string') {
    return res.status(400).json({ error: 'subfamily_url required' });
  }
  if (!weights || typeof weights !== 'object') {
    return res.status(400).json({ error: 'weights object required' });
  }
  const entries = Object.entries(weights).filter(([, w]) =>
    typeof w === 'number' && isFinite(w) && w > 0
  );
  const keep_urls = entries.map(([url]) => url);

  const session = driver.session({ database: 'memgraph' });
  try {
    const check = await session.run(
      'MATCH (sf:SubFamily {url: $url}) RETURN sf.name AS name',
      { url: subfamily_url }
    );
    if (check.records.length === 0) {
      return res.status(404).json({ error: 'SubFamily not found' });
    }
    const subFamilyName = check.records[0].get('name');

    // Zero-weights case: delete the SubFamily, reassigning Cluster children:
    //   • For each Cluster child C:
    //       - if OTHER SubFamily parents exist → remove our edge to C, then
    //         renormalize the remaining SubFamily→C weights so they sum to 1.0
    //       - if we are C's sole SubFamily parent → remove our edge, then
    //         attach C directly to our most-weighted Family parent with
    //         weight 1.0 (temporarily orphaned; user re-parents in a later pass)
    //   • Then DETACH DELETE the SubFamily.
    if (entries.length === 0) {
      const childResult = await session.run(
        `MATCH (sf:SubFamily {url: $url})-[:DESCENDS_FROM]->(c:Cluster)
         RETURN c.url AS url, c.name AS name`,
        { url: subfamily_url }
      );
      const clusterChildren = childResult.records.map(r => ({
        url:  r.get('url'),
        name: r.get('name'),
      }));

      // Look up our most-weighted Family parent for the sole-parent fallback.
      // Only relevant if we have Cluster children to reassign.
      let bestFamilyUrl  = null;
      let bestFamilyName = null;
      if (clusterChildren.length > 0) {
        const famResult = await session.run(
          `MATCH (f:Family)-[r:DESCENDS_FROM]->(sf:SubFamily {url: $url})
           WHERE NOT f:SubFamily
           RETURN f.url AS url, f.name AS name, coalesce(r.weight, 0) AS weight
           ORDER BY weight DESC LIMIT 1`,
          { url: subfamily_url }
        );
        if (famResult.records.length === 0) {
          return res.status(400).json({
            error: `Cannot delete "${subFamilyName}": has ${clusterChildren.length} Cluster child(ren) but no Family parent to hand them to. Assign a Family parent first, or reparent the Clusters manually.`
          });
        }
        bestFamilyUrl  = famResult.records[0].get('url');
        bestFamilyName = famResult.records[0].get('name');
      }

      let renormalizedClusters = 0;
      let reassignedToFamily   = 0;

      for (const c of clusterChildren) {
        const otherResult = await session.run(
          `MATCH (sf:SubFamily)-[r:DESCENDS_FROM]->(c:Cluster {url: $c_url})
           WHERE sf.url <> $our_url
           RETURN sf.url AS url, coalesce(r.weight, 0) AS weight`,
          { c_url: c.url, our_url: subfamily_url }
        );
        const others = otherResult.records.map(r => ({
          url:    r.get('url'),
          weight: toNum(r.get('weight')),
        }));

        // Always drop our edge first — one query for either branch.
        await session.run(
          `MATCH (sf:SubFamily {url: $sf_url})-[r:DESCENDS_FROM]->(c:Cluster {url: $c_url})
           DELETE r`,
          { sf_url: subfamily_url, c_url: c.url }
        );

        if (others.length > 0) {
          const total = others.reduce((s, o) => s + o.weight, 0);
          if (total > 0) {
            for (const o of others) {
              await session.run(
                `MATCH (sf:SubFamily {url: $sf_url})-[r:DESCENDS_FROM]->(c:Cluster {url: $c_url})
                 SET r.weight = $w`,
                { sf_url: o.url, c_url: c.url, w: o.weight / total }
              );
            }
          }
          renormalizedClusters++;
        } else {
          // Sole SubFamily parent — attach to our primary Family with weight 1
          await session.run(
            `MATCH (f:Family {url: $f_url})
             MATCH (c:Cluster {url: $c_url})
             MERGE (f)-[e:DESCENDS_FROM]->(c)
             SET e.weight = 1.0,
                 f.updated_at = $now, c.updated_at = $now`,
            { f_url: bestFamilyUrl, c_url: c.url, now: nowMs() }
          );
          reassignedToFamily++;
        }
      }

      // Finally, drop the SubFamily itself (DETACH cleans up Family parent edges)
      await session.run(
        `MATCH (sf:SubFamily {url: $url}) DETACH DELETE sf`,
        { url: subfamily_url }
      );

      res.set('Cache-Control', 'no-store');
      return res.json({
        subFamily: subFamilyName,
        subfamily_url,
        deleted: true,
        clusterChildren:      clusterChildren.length,
        renormalizedClusters,
        reassignedToFamily,
        bestFamilyName,
      });
    }

    // Normal path — sync Family parent edges to the incoming weights.
    const rm = await session.run(
      `MATCH (f:Family)-[r:DESCENDS_FROM]->(sf:SubFamily {url: $url})
       WHERE NOT f.url IN $keep_urls
       DELETE r
       RETURN count(r) AS removed`,
      { url: subfamily_url, keep_urls }
    );
    const removed = toNum(rm.records[0].get('removed'));

    let merged = 0;
    for (const [famUrl, weight] of entries) {
      const r = await session.run(
        `MATCH (f:Family {url: $f_url})
         MATCH (sf:SubFamily {url: $sf_url})
         MERGE (f)-[e:DESCENDS_FROM]->(sf)
         SET e.weight = $weight,
             f.updated_at = $now, sf.updated_at = $now
         RETURN count(e) AS n`,
        { f_url: famUrl, sf_url: subfamily_url, weight, now: nowMs() }
      );
      merged += toNum(r.records[0].get('n'));
    }

    res.set('Cache-Control', 'no-store');
    res.json({
      subFamily: subFamilyName,
      subfamily_url,
      removedFamilyEdges: removed,
      mergedEdges: merged,
    });
  } catch (err) {
    console.error('[BD] /api/save-subfamily-parents error:', err.message);
    res.status(500).json({ error: err.message });
  } finally {
    await session.close();
  }
});

const server = app.listen(8080, () =>
  console.log('ButterflyDreaming viewer running at http://localhost:8080')
);

// Warm up Memgraph on startup and then keep it warm every 5 minutes,
// independent of any client sessions, so navigations never hit a cold start.
async function pingMemgraph() {
  try {
    const s = driver.session({ database: 'memgraph' });
    await s.run('RETURN 1');
    await s.close();
  } catch (err) {
    console.error('[BD] Memgraph keepalive error:', err.message);
  }
}
pingMemgraph()
  .then(() => console.log('[BD] Memgraph connection warmed up'));
setInterval(pingMemgraph, 5 * 60 * 1000);


// Socket.IO server (2026-07-13) — replaces raw `ws` WebSocketServer.
// connectionStateRecovery gives us the mobile-friendly resilience that the
// bare ws was missing: on a client reconnect within the disconnection
// window (60 s), Socket.IO restores the session (rooms, ID, buffered
// events) transparently. iOS Safari tab-suspension → screen-off →
// screen-on → reconnect within 60 s: session and pair survive.
// skipMiddlewares means the auth/etc. path (we don't have one yet) isn't
// re-run on recovery.
// 2026-09-14 — cross-origin module clients.
//
// Socket.IO does NOT start with a WebSocket: it opens with HTTP long-polling
// and upgrades. That first XHR IS CORS-gated, so without this a module served
// from anywhere but BD's own origin fails at the handshake. (A raw WebSocket
// would not be — the browser sends Origin and the server decides — but forcing
// transports:['websocket'] to exploit that loses the polling fallback that gets
// through restrictive networks, which is worth keeping.)
//
// An explicit ALLOWLIST, not '*': a module socket carries session authority, so
// the set of origins that may even attempt a handshake stays small and named.
// Adding a third-party module means adding its origin here.
//
// BD's own client is unaffected — it calls io() with no args, same origin, and
// never reaches this check.
const MODULE_ORIGINS = [
  'https://wrcstewart.github.io',        // the frozen standalones
  'http://localhost:8080',               // BD itself, for completeness
  'http://localhost:5173',               // a module under development
  'http://127.0.0.1:5173',
];

const io = new SocketIOServer(server, {
  connectionStateRecovery: {
    maxDisconnectionDuration: 60 * 1000,
    skipMiddlewares: true,
  },
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  }
});

// --- Sessions: one entry per connected browser (the relay, the idle reaper and
// the corpus broadcasts use it) ---

const sessions    = new Map();  // userId → socket (Socket.IO Socket)

// --- Idle session reaper (2026-08-22) ---
//
// The client ends its own session after 60 min without a tap, and now
// disconnects when it does. This is the backstop for when that never runs:
// a laptop asleep, a background tab whose timers the browser throttled, a
// client on a cached older build. Those sockets stay open and healthy —
// Socket.IO's ping/pong only reaps genuinely DEAD connections, not live ones
// nobody is using — so without this they sit in `sessions` indefinitely and
// inflate the connected count.
//
// 65 min, deliberately past the client's 60: the client should normally end
// its own session, and this should only ever catch the cases where it could
// not. Both use the same notion of idle (no user interaction), so the two
// policies agree rather than compete.
const IDLE_REAP_MS   = 65 * 60 * 1000;
const IDLE_REAP_EVERY =  5 * 60 * 1000;
setInterval(() => {
  const now = Date.now();
  // Snapshot: disconnect() fires the 'disconnect' handler, which deletes from
  // `sessions` — do not mutate the map while iterating it.
  for (const [userId, s] of [...sessions]) {
    const last = (s.data && s.data.lastActiveAt) || 0;
    if (!last || now - last < IDLE_REAP_MS) continue;
    console.log(`[BD] Idle reap: ${userId} — ${Math.round((now - last) / 60000)} min without activity`);
    try { s.disconnect(true); } catch (err) {
      console.error('[BD] idle reap failed for', userId, err.message);
    }
  }
}, IDLE_REAP_EVERY);
// 2026-07-23 boot-helper sequencing → RETIRED 2026-07-25 as part of the
// chunked-UX consolidation. Root's own text (%%bd_chunk directives) now
// handles onboarding directly. Helpers are still loaded from Memgraph
// and sendable via sendHelperByName (used for pairing status messages
// etc.); only the "sequential onboarding queue" layer is gone.



// --- Module Session Tokens (MST) — 2026-09-14 -----------------------------
//
// A module may be hosted anywhere (see the cors setting above), so it cannot
// read BD's localStorage and cannot share a cookie. BD therefore MINTS a token,
// hands it over in the module's URL (?t=...), and the module presents it in the
// Socket.IO handshake as auth.token.
//
// SHORT-LIVED and SINGLE-USE. The token exists only to bootstrap one socket; it
// is consumed on first successful use. A token in a URL is visible in history,
// in Referer headers and over a shoulder, so the window in which a leaked one is
// worth anything is kept small.
//
// Not built here, deliberately: any notion of WRITE permission. A module socket
// is identified, not privileged. Pair-and-save is gated on the curation code and
// stays that way.
// ── The relay lives in bd_relay.js, and is SHIPPABLE ────────────────────────
//
// Everything BD needs in order to drive a viewer on another device — token
// mint and consume, the handshake, and the six message types — was extracted
// on 2026-09-19 into a module that carries no trace of BD: no Memgraph, no
// corpus, no graph, no pairing, no curation.
//
// A module rather than a copy, and that is the point. A third party building
// their own controller and viewer needs a rendezvous, because two browsers on
// different devices cannot reach each other. We can hand them one — but this
// repository has watched two copies of music_module.html diverge, and the
// frozen Kolam standalone has drifted four ways from the live renderer. So
// there is ONE implementation with two entry points: this server calls into
// it, and a ten-line rx.js runs it standalone. What we publish is what we run.
const bdRelay = require('./bd_relay');
const MODULE_TOKEN_TTL_MS = bdRelay.MODULE_TOKEN_TTL_MS;
const relay = bdRelay.createRelay();
const relayLog = (line) => console.log('[BD] ' + line);



// MM3 (2026-07-12, revised) — anti-self-pair. Cookie parse in the
// connection handler stamps socket.data.deviceId, and ready_to_pair
// refuses to pair two sockets with the same deviceId. Rationale: an
// earlier connect-time kick attempt broke dyad continuity when a user
// returned from EV via Jump-in — their original paired BD tab got
// kicked, tearing down their pair with the remote partner. The
// pair-time check preserves the paired session and only refuses at the
// specific gaming moment (same-device self-pair).


// --- A43 chat-channel helpers ---

// Helper messages (:HelperMessage nodes, helper_messages.md, sendHelperByName)
// are all gone: none was shown after 2026-07-25, and the last two were
// deleted 2026-12-10 (letters mode). See tag dyad-final for the old code.








function broadcastCorpusUpdate(msg) {
  for (const s of sessions.values()) {
    if (s.connected) s.emit('msg', msg);
  }
}




// --- Serialisation ---
// neo4j-driver returns typed objects (Integer, DateTime, Node, Relationship).
// These must be converted to plain JS before JSON.stringify.

function serializeValue(val) {
  if (val === null || val === undefined) return val;
  if (typeof val === 'object' && typeof val.toNumber === 'function') return val.toNumber();
  if (typeof val === 'object' && val.constructor &&
      ['DateTime','LocalDateTime','Date','Time','LocalTime','Duration']
        .includes(val.constructor.name)) return val.toString();
  if (Array.isArray(val)) return val.map(serializeValue);
  if (typeof val === 'object') {
    const out = {};
    for (const k of Object.keys(val)) out[k] = serializeValue(val[k]);
    return out;
  }
  return val;
}

function serializeProps(props) {
  if (!props) return {};
  const out = {};
  for (const k of Object.keys(props)) out[k] = serializeValue(props[k]);
  return out;
}

function serializeEntity(entity) {
  if (!entity || typeof entity !== 'object') return entity;
  if (Array.isArray(entity.labels)) {
    const properties = serializeProps(entity.properties);
    // A comment on a module node goes out with the script above it: see
    // inheritedScripts. The database is not touched.
    const inh = properties.source === responsePublish.SOURCE && typeof properties.url === 'string' && inheritedScripts.get(properties.url);
    if (inh && typeof properties.text === 'string' && !SCRIPT_START.test(properties.text)) {
      properties.text = properties.text.replace(/\s+$/, '') + '\n\n' + inh.script + '\n';
      properties.script_from = inh.from;
    }
    return {
      labels: entity.labels,
      properties,
      elementId: entity.elementId ?? entity.identity.toString(),
    };
  }
  if (typeof entity.type === 'string' && entity.properties !== undefined) {
    return {
      type: entity.type,
      properties: serializeProps(entity.properties),
      elementId: entity.elementId ?? entity.identity.toString(),
    };
  }
  return serializeValue(entity);
}

function serializeRecord(rec) {
  const obj = {};
  for (const key of rec.keys) obj[key] = serializeEntity(rec.get(key));
  return obj;
}

// MST handshake check (2026-09-14).
//
// A token is OPTIONAL. Absence means an ordinary BD client, which is every
// existing client and must keep working untouched. Presence means "I claim to
// be a module launched by this BD session" — and a token that is absent from
// the store, or expired, is REFUSED rather than quietly downgraded, so a module
// developer sees the failure instead of a socket that silently does nothing.
//
// connectionStateRecovery has skipMiddlewares: true, so a RECOVERED socket does
// not pass through here — which is what lets a single-use token survive a
// dropped connection inside the recovery window without being reissued.
// ── THE COUNT OF READERS ONLINE (restored 2026-12-19, author's decision) ────
//
// Removed with pairing on 2026-12-10 (17c2378) and kept after all: a bare
// number, sent to everyone when it changes. It is the count of CONNECTIONS,
// so one person with two tabs counts twice. Nothing else about anyone is
// sent, and nothing that depended on pairing came back with it.
function broadcastReaderCount() {
  const payload = { type: 'user_count', count: sessions.size };
  for (const s of sessions.values()) {
    if (s.connected) s.emit('msg', payload);
  }
}

// ── THE DEVICE RELAY IS SWITCHED OFF (2026-12-19, author's decision) ────────
//
// After the pairing removal this was the one path by which the server passed
// one browser's message to another: a "Device" viewer stays linked to the
// session that minted its token, the pushed payload was forwarded UNCHECKED,
// and nothing tied the two devices to one room. Off until it can be limited
// (same network, and validated directive lines only). While false: a socket
// presenting a token is refused, and every relay message type is dropped
// before any handler sees it. bd_relay.js itself is untouched.
const DEVICE_RELAY_ENABLED = false;
const RELAY_TYPES = new Set(['mint_module_token', 'av_push', 'av_pull', 'av_spare_token',
                             'av_hello', 'av_state_report', 'av_return']);
let relayOffLogged = false;

io.use((socket, next) => {
  if (!DEVICE_RELAY_ENABLED) {
    const auth = socket.handshake && socket.handshake.auth;
    if (auth && auth.token) return next(new Error('device_relay_disabled'));
    return next();
  }
  const verdict = bdRelay.handshake(relay, socket, relayLog);
  if (verdict === 'refused') return next(new Error('module_token_invalid'));
  next();                                        // 'client' or 'viewer'
});

// --- Socket.IO connection handler (2026-07-13 migration from raw ws) ---

io.on('connection', async (socket) => {
  socket.data.lastActiveAt = Date.now();   // activity clock for the idle reaper
  if (socket.recovered) {
    // Reconnection within the 60 s recovery window. socket.data.userId is
    // preserved across recovery, so we can re-register the socket without
    // creating a new Memgraph User node. Any pending purge is cancelled —
    // the buddy never sees a buddy_disconnected.
    const userId = socket.data.userId;
    if (userId) {
      sessions.set(userId, socket);
      broadcastReaderCount();
      console.log(`[BD] Recovered: ${userId}`);
    }
  } else {
    // Fresh connection — generate ephemeral viewer_id purely in memory.
    // 2026-07-16 — retired the previous :User-node-in-Memgraph pattern
    // (was `CREATE (u:User …) SET u.viewer_id = 'N_' + toString(id(u))`
    // and relying on Memgraph's `id()` for uniqueness). The DB node was
    // a means-to-an-end to inherit an id, and leaked across every
    // server restart that killed a purge timer mid-flight — ~42 stale
    // User nodes had accumulated. Now: no DB write on connect; the
    // viewer_id is derived from crypto.randomUUID (globally unique,
    // no id() footgun to worry about). Prefix 'N_' preserved for log
    // grep continuity with older logs. Session state remains purely
    // in-memory (sessions / pairedWith / inChat), as it always was.
    const viewer_id = 'N_' + crypto.randomUUID().split('-')[0];
    socket.data.userId = viewer_id;
    sessions.set(viewer_id, socket);
    broadcastReaderCount();
    console.log(`[BD] User created: ${viewer_id}`);
    // One more session for today, unless it is the house or a listed address.
    // A viewer tab (role 'module') belongs to a session already counted.
    // `counted` is remembered so that the session's steps (how far it got)
    // are marked only for a session that was counted.
    if (!(socket.data && socket.data.role === 'module')) socket.data.counted = sessionCount.count(networkOf(socket));
  }

  // Socket.IO handles heartbeat/keepalive at the protocol layer — no need
  // for the old setInterval ws.ping() loop.

  socket.on('disconnect', (reason) => {
    // A VIEWER leaving is worth a line of its own. Its token is single-use, so
    // if it cannot recover inside connectionStateRecovery's 60s window it will
    // retry for ever and be refused every time — and it goes on DRAWING while
    // cut off, because after the opening frames it animates from its own timer.
    // This is the only place that sees the moment it happens.
    if (socket.data && socket.data.role === 'module') {
      console.log(`[BD] viewer disconnected (${socket.data.moduleType || 'untyped'}) ` +
                  `for ${socket.data.moduleFor}: ${reason} — 60s to recover before ` +
                  `its spent token is re-checked and refused`);
    }
    const userId = socket.data.userId;
    if (!userId) return;
    // Remove from sessions immediately. (2026-12-10 — the grace period that held a
    // PAIR open across a reconnect went with pairing.)
    if (sessions.get(userId) === socket) sessions.delete(userId);
    broadcastReaderCount();
    console.log(`[BD] Disconnected: ${userId} (reason: ${reason})`);
  });

  socket.on('msg', async (msg) => {
    let type;
    try {
      type = msg && msg.type;

      // Activity clock for the idle reaper. client_log is deliberately
      // excluded: a tab forwarding console noise is not a user doing
      // anything, and counting it would keep an abandoned tab alive forever
      // — the exact failure being fixed.
      if (type !== 'client_log') socket.data.lastActiveAt = Date.now();
      // `curating` exists only to refresh the line above. A client with the
      // curation code entered sends one a minute so the 65-minute idle reaper
      // does not take the socket out from under someone writing node text
      // (2026-11-02, at the author's request). It carries nothing and is
      // deliberately NOT `client_log`, which is excluded from the clock.
      if (type === 'curating') return;
      // ── HOW FAR A SESSION GOT, and ANONYMOUS FEEDBACK (2027-01-01) ────────
      // `used`: the page says VIEW or RESPOND was pressed. A number in the
      // day's progress line, once per session; nothing about which node.
      if (type === 'used') {
        if (msg.what === 'view' || msg.what === 'respond') markOnce(socket, 'used_' + msg.what);
        return;
      }
      // `feedback`: the feedback card. A tap on EASY / SOME TROUBLE / LOST
      // arrives with no text and is a number in the day's progress line.
      // Words, if the reader adds any, are a PRIVATE NOTE to the author:
      // stripped by server model 1, kept in the private folder and emailed.
      // Never published, never logged. The reply is a fixed code.
      if (type === 'feedback') {
        const fb = socket.data.feedback = socket.data.feedback || { n: 0, last: 0 };
        const t = Date.now();
        if (fb.n >= 6 || t - fb.last < 1500) return;          // a flood guard
        fb.n += 1; fb.last = t;
        const ease = (msg.ease === 'easy' || msg.ease === 'some' || msg.ease === 'lost') ? msg.ease : null;
        const words = (typeof msg.text === 'string') ? msg.text.trim() : '';
        if (!words) { if (ease) markOnce(socket, 'way_' + ease); return; }
        if (words.length > FEEDBACK_MAX_CHARS * 2) {
          socket.emit('msg', { type: 'feedback_result', code: 'could_not_send' });
          return;
        }
        keepFeedback(ease, words);                            // not awaited: the models take a while
        socket.emit('msg', { type: 'feedback_result', code: 'received' });
        return;
      }
      // Client → server log forwarding. Every client's console.log /
      // .info / .warn / .error, plus its uncaught errors and unhandled
      // promise rejections, arrive as these records. Print them here so
      // the operator can watch a mobile client's runtime from the same
      // terminal that shows the server logs, no cable to DevTools
      // required.
      // ── The relay's own messages, handled by bd_relay.js ─────────────────
      //
      // The viewer allowlist, the token mint and all six av_* types live in
      // that module now — the same file rx.js runs standalone. It returns true
      // once it has dealt with a message, so everything BD-specific below is
      // reached only when this was not a relay message.
      //
      // BD passes its OWN sessions map, which it already keeps for pairing. A
      // standalone relay uses the one it makes for itself, and that map is the
      // only thing the relay borrows from its host.
      if (!DEVICE_RELAY_ENABLED) {
        if (msg && RELAY_TYPES.has(msg.type)) {
          // Logged ONCE per boot: av_push arrives on every stepper press.
          if (!relayOffLogged) { relayOffLogged = true; console.log('[BD] device relay is off — relay messages are dropped'); }
          return;
        }
      } else if (bdRelay.handleMessage(relay, io, sessions, socket, msg, relayLog)) return;

      if (msg.type === 'client_log') {
        // ── TIMESTAMPED (2026-10-08) ──────────────────────────────────────
        // Added after a question that should have been answerable from this
        // log and was not: "is speech slower since the voice changed?" The
        // log held every timing and no way to date any of them, so two
        // regimes 2.2x apart could not be attributed to the voice change, to
        // the 10% speech slowdown of 2026-10-02, or to anything else. Several
        // rounds of inference followed, all of it unnecessary.
        //
        // HH:MM:SS local, not an ISO stamp: this file is read by eye beside a
        // session that just happened, and the date is already implied by the
        // server's own start-up line. Short enough not to crowd the message.
        const uid = socket.data.userId || '???';
        const lvl = (msg.level || 'log').toUpperCase();
        const t   = new Date().toTimeString().slice(0, 8);
        console.log(`[${t}][client:${uid}][${lvl}] ${msg.line}`);
        return;
      }
      if (msg.type === 'get_user_count') {
        socket.emit('msg', { type: 'user_count', count: sessions.size });
        return;
      }
      if (msg.type === 'get_media_files') {
        socket.emit('msg', { type: 'media_files', files: mediaFiles });
        return;
      }
      // ── RESPONSES, increment 1: a node was opened ─────────────────────────
      //
      // The page says which node it is showing; the server remembers that and
      // when (the minimum reading time is measured from it, in a later step)
      // and answers with switches only: is there a response box here. See
      // response_node_info.js. The curation code, when the page has one, rides
      // along so that `curator_only` can be honoured; it is never logged.
      if (msg.type === 'node_opened') {
        const uuid = responseNodeInfo.isUuid(msg.node) ? msg.node.toLowerCase() : null;
        if (!uuid) return;                       // not an address: say nothing
        // How far this session has got: how many DIFFERENT texts it has
        // opened (the one it arrived at included). Held in memory for the
        // connection, and only the day's numbers are written.
        if (socket.data.counted) {
          const seen = socket.data.seenNodes = socket.data.seenNodes || new Set();
          if (seen.size < 12) seen.add(uuid);
          if (seen.size >= 2)  markOnce(socket, 'went_on');
          if (seen.size >= 5)  markOnce(socket, 'opened_5');
          if (seen.size >= 10) markOnce(socket, 'opened_10');
        }
        // At most one lookup every 150 ms per connection. The page waits 300 ms
        // for a reader's opens to settle before asking, so anything faster
        // than this is not a reader.
        const nowMs = Date.now();
        if (socket.data._lastNodeOpened && nowMs - socket.data._lastNodeOpened < 150) return;
        socket.data._lastNodeOpened = nowMs;
        let node = null;
        const s = driver.session({ database: 'memgraph' });
        try {
          const r = await s.run(
            // What kind of node is at this address, and does it descend from
            // the Information node (at any depth; 8 links is far more than
            // the graph has). The rule that uses these is in
            // response_node_info.js.
            'MATCH (n) WHERE n.url = $url ' +
            'OPTIONAL MATCH (i:Entry)-[:CONTAINS*1..8]->(n) WHERE i.url = $info ' +
            'RETURN labels(n) AS labels, n.gateway AS gateway, n.section_title AS st, ' +
            '       n.hub_kind AS hub, n.source AS source, ' +
            '       size(coalesce(n.text, \'\')) AS len, count(i) AS under',
            { url: 'butterflydreaming.org/n/' + uuid, info: INFORMATION_NODE_URL });
          if (r.records.length) {
            const rec = r.records[0];
            const num = (v) => (v && typeof v.toNumber === 'function') ? v.toNumber() : Number(v);
            node = {
              isText:           (rec.get('labels') || []).indexOf('TextNode') !== -1,
              gateway:          rec.get('gateway') === true,
              sectionTitle:     rec.get('st') === true,
              underInformation: num(rec.get('under')) > 0,
              hasText:          num(rec.get('len')) > 0,
              // A TOP LAYER (2026-12-24): Root, or an Entry that is not an
              // information page. Information itself counts 0 under itself.
              top:              (rec.get('labels') || []).indexOf('Root') !== -1 ||
                                ((rec.get('labels') || []).indexOf('Entry') !== -1 && num(rec.get('under')) === 0),
              // A "Responses" hub, or a support text: no response to these.
              closed:           !!rec.get('hub') || rec.get('source') === 'support' ||
                                rec.get('source') === responsePublish.HUB_SOURCE,
            };
          }
        } catch (err) {
          console.warn('[responses] node_opened lookup failed: ' + (err && err.message));
          return;                                // fail closed: no box
        } finally { await s.close(); }
        const info = responseNodeInfo.buildNodeInfo(
          RESPONSE_SETTINGS, curationCodeOk(msg.code), node, uuid);
        // Start this connection's minimum-time clock for the node (the same
        // node asked about again does not restart it).
        socket.data.responses = socket.data.responses || {};
        responseIntake.nodeOpened(socket.data.responses, uuid, info.accepts);
        if (info.box) refreshResponseAllow();     // have the list ready before a Send
        socket.emit('msg', info);
        return;
      }
      // LIVE UPDATE: a page asks what has changed since it last heard (on
      // reconnecting, and every few minutes). The answer is addresses only.
      // At most one every 10 s per connection.
      if (msg.type === 'corpus_since') {
        const t = Date.now();
        if (socket.data._lastCorpusSince && t - socket.data._lastCorpusSince < 10000) return;
        socket.data._lastCorpusSince = t;
        const since = Number(msg.since);
        if (!Number.isFinite(since) || since < 0) return;
        try {
          socket.emit('msg', { type: 'corpus_updated', urls: await corpusSince(since), at: t });
        } catch (err) {
          console.warn('[responses] corpus_since failed: ' + (err && err.message));
        }
        return;
      }
      // A RESPONSE IS SENT (increment 3). Everything is decided in
      // response_intake.js; the reply is a message code and numbers. The
      // prose is never logged, here or there.
      if (msg.type === 'response_send') {
        socket.data.responses = socket.data.responses || {};
        try {
          await refreshResponseAllow();
          const curationOk = curationCodeOk(msg.code);
          // A MEDIA RESPONSE (2026-12-29): the settings showing in the module
          // came with the words. No model reads them: they are rebuilt from
          // the module's table here, before anything else, and the sender is
          // told at once if they are refused. Settings the same as the
          // node's own are dropped (a comment).
          let script = null;
          if (typeof msg.script === 'string' && msg.script.trim()) {
            if (msg.script.length > mediaSettings.SCRIPT_MAX || !responseNodeInfo.isUuid(msg.node)) {
              socket.emit('msg', { type: 'response_result', node: null, code: 'setting_not_permitted' });
              return;
            }
            const parentScript = await scriptAbove(msg.node);
            // A COLLAGE (2026-12-29): checked piece by piece by
            // media_settings.checkCollage(). A page that sent one module's
            // script for a collage node (an old copy of the page) sends its
            // words alone.
            if (parentScript && mediaSettings.several(parentScript) && !mediaSettings.several(msg.script)) {
              msg.script = undefined;
            } else {
              const m = parentScript ? mediaSettings.check(msg.script, parentScript) : { ok: false };
              if (!m.ok) {
                socket.emit('msg', { type: 'response_result', node: String(msg.node).toLowerCase(), code: 'setting_not_permitted' });
                return;
              }
              // An ABC tune with new lines of words, or a collage with
              // changed words, is never "the same":
              // what arrived is passed on, and the chain screens the words.
              script = m.same ? null : (((m.words && m.words.length) || (m.texts && m.texts.length)) ? msg.script : m.script);
            }
          }
          const res = responseIntake.send(socket.data.responses, msg, {
            curationOk: curationOk,
            network:    networkOf(socket),
            script:     script,
          });
          // The page shows "your picture was saved with it" only when it was.
          if (res.code === 'received') res.settings_kept = !!script;
          // Increment 8. A CURATOR is told what became of the response (was
          // it published, and where). A reader's reply never waits for that
          // and never carries it: "received" promises nothing.
          // Not in 'chain' mode: the chain takes longer than the page waits
          // for its answer, and the curator is told by email as for any reader.
          if (res.processing && curationOk && res.debug && RESPONSE_SETTINGS.rewrite !== 'chain') {
            const out = await res.processing;
            res.debug.outcome   = out.outcome;
            res.debug.reason    = out.reason || null;
            res.debug.published = out.published || null;
            res.debug.placed    = out.placed || null;
          }
          socket.emit('msg', res);
        } catch (err) {
          console.warn('[responses] response_send failed: ' + (err && err.name || 'error'));
          socket.emit('msg', { type: 'response_result', node: null, code: 'could_not_send' });
        }
        return;
      }
      // The reader's page is ready: answer, and the client opens Root's reading
      // (handleReadingReady -> primeRootReading). 2026-12-10 — was enter_chat /
      // chat_ready, which also put the reader in the chat-pairing bookkeeping.
      if (msg.type === 'reader_ready') {
        socket.emit('msg', { type: 'reading_ready' });
        return;
      }
      if (msg.type === 'write_hints') {
        if (!CURATION_CODE) {
          socket.emit('msg', { type: 'write_hints', error: 'curation_disabled' });
          return;
        }
        // 500 ms guard against accidental double-clicks. Was 8000 ms, which
        // blocked the natural arrange → Write → arrange → Write curator cadence.
        const now = Date.now();
        if (socket.data._lastHintWrite && now - socket.data._lastHintWrite < 500) {
          socket.emit('msg', { type: 'write_hints', error: 'rate_limited' });
          return;
        }
        if (!curationCodeOk(msg.code)) {
          socket.emit('msg', { type: 'write_hints', error: 'bad_code' });
          return;
        }
        socket.data._lastHintWrite = now;
        const s = driver.session({ database: 'memgraph' });
        try {
          // 2026-07-23 — view-scoped hint properties. Client sends each
          // hint as { relId, props } where props is a pre-built map with
          // keys like `hint_x_<parentUuid>` / `hint_y_<parentUuid>` /
          // `hint_scale_<parentUuid>`. Same underlying edge can carry
          // multiple hint sets (one per view it participates in), so
          // arranging one view no longer overwrites hints written from
          // another. `SET r += h.props` merges without disturbing other
          // keys on the edge (weight, legacy bare hint_x, other views' hints).
          //
          // Backward compat: if the client sends the old flat shape
          // (h.hint_x etc), we still honour it — writes to bare hint_x/y/
          // scale. Old edges without view-scoped keys keep working via the
          // reader's fallback path.
          // 2026-09-01 — report what MATCHED, not what was sent.
          //
          // This replied `count: msg.hints.length` — the size of the request. A
          // relId that matches nothing makes `SET r += h.props` a silent no-op,
          // so a write that stored NOTHING still answered "saved 8" and the
          // curator only found out on the next reload, with no way to tell a
          // failed write from a layout that declined to restore.
          //
          // The match is directed now for the same reason. `()-[r]-()` returns
          // every relationship TWICE, once per orientation — verified against
          // this DB — so an honest count taken from it would have read double.
          // Every relationship has a direction, so `->` finds them all exactly
          // once. The doubled SET was harmless (idempotent), which is precisely
          // why it survived unnoticed.
          const usingProps = msg.hints.length > 0 && msg.hints[0].props;
          const query = usingProps
            ? 'UNWIND $hints AS h ' +
              'MATCH ()-[r]->() WHERE id(r) = toInteger(h.relId) ' +
              'SET r += h.props RETURN count(r) AS n'
            : 'UNWIND $hints AS h ' +
              'MATCH ()-[r]->() WHERE id(r) = toInteger(h.relId) ' +
              'SET r.hint_x = h.hint_x, r.hint_y = h.hint_y, r.hint_scale = h.hint_scale RETURN count(r) AS n';
          const res = await s.run(query, { hints: msg.hints });
          const rawN = res.records.length ? res.records[0].get('n') : 0;
          const matched = (rawN && typeof rawN.toNumber === 'function') ? rawN.toNumber() : Number(rawN || 0);
          socket.emit('msg', { type: 'write_hints', ok: true, count: matched, sent: msg.hints.length });
          console.log(`[BD] Hints written: ${matched}/${msg.hints.length} edges by ${socket.data.userId} (${usingProps ? 'view-scoped' : 'legacy'})`);
        } catch (err) {
          console.error('[BD] write_hints error:', err.message);
          socket.emit('msg', { type: 'write_hints', error: err.message });
        } finally {
          await s.close();
        }
        return;
      }
      if (msg.type === 'edit_save' || msg.type === 'edit_delete') {
        if (!CURATION_CODE) {
          socket.emit('msg', { type: msg.type, error: 'curation_disabled' });
          return;
        }
        // 2026-09-15 — this check was MISSING. The handler asked only whether
        // curation was configured, then wrote. Its only real protection was
        // that BD hides the editor UI unless a code is typed, which is no
        // protection at all against a socket opened by hand.
        if (!curationCodeOk(msg.code)) {
          socket.emit('msg', { type: msg.type, error: 'bad_code' });
          return;
        }
        const { textNodeUrl, clusterName, work, props } = msg;
        const s = driver.session({ database: 'memgraph' });
        try {
          const tx = s.beginTransaction();
          try {
            // Delete existing CLUSTER_REL (idempotent — fine if it doesn't exist)
            await tx.run(
              'MATCH (n:TextNode {url: $url})-[r:CLUSTER_REL]->(c:Cluster {name: $clusterName}) DELETE r',
              { url: textNodeUrl, clusterName }
            );
            if (msg.type === 'edit_save') {
              await tx.run(
                'MATCH (n:TextNode {url: $url}), (c:Cluster {name: $clusterName}) ' +
                'CREATE (n)-[r:CLUSTER_REL]->(c) SET r += $props',
                { url: textNodeUrl, clusterName, props: props || {} }
              );
            }
            // Refresh n_r — OPTIONAL MATCH + WHERE with null-guard handles the zero-count case
            // (a plain MATCH would return no rows when all edges are gone, leaving n_r stale)
            const nrResult = await tx.run(
              'MATCH (c:Cluster {name: $name}) ' +
              'OPTIONAL MATCH (n:TextNode)-[:CLUSTER_REL]->(c) ' +
              'WITH c, n WHERE n IS NULL OR (n.gateway = false AND n.section_title IS NULL) ' +
              'WITH c, count(n) AS total SET c.n_r = total RETURN total',
              { name: clusterName }
            );
            const n_r = nrResult.records[0]?.get('total').toNumber() ?? 0;
            // Refresh CONTAINS_CLUSTER count — MERGE creates the edge on first association
            const ccResult = await tx.run(
              'MATCH (gw:TextNode {gateway: true, source_text: $work}), (c:Cluster {name: $name}) ' +
              'MERGE (gw)-[r:CONTAINS_CLUSTER]->(c) ' +
              'WITH r ' +
              'OPTIONAL MATCH (n:TextNode {source_text: $work})-[:CLUSTER_REL]->(c) ' +
              'WITH r, n WHERE n IS NULL OR (n.gateway = false AND n.section_title IS NULL) ' +
              'WITH r, count(n) AS total SET r.count = total RETURN total AS cc_count',
              { name: clusterName, work }
            );
            const cc_count = ccResult.records[0]?.get('cc_count').toNumber() ?? 0;
            // blue_node_spec.md §7.2 — bump the ENDPOINTS of every edge this
            // transaction touched. That is what lets the delta be a NODE query
            // only: an edge added or removed between two nodes a client already
            // has still surfaces, because both ends were marked. Without this a
            // CLUSTER_REL change would be invisible to an early-loading client
            // unless edges carried their own timestamps and index — the part
            // that would not have scaled.
            const stamp = nowMs();
            await tx.run(
              'MATCH (n:TextNode {url: $url}), (c:Cluster {name: $clusterName}) ' +
              'SET n.updated_at = $now, c.updated_at = $now',
              { url: textNodeUrl, clusterName, now: stamp }
            );
            // The gateway is the other end of the CONTAINS_CLUSTER edge whose
            // count was just refreshed. Separate statement so a missing gateway
            // is a no-op rather than a null SET.
            await tx.run(
              'MATCH (gw:TextNode {gateway: true, source_text: $work}) ' +
              'SET gw.updated_at = $now',
              { work, now: stamp }
            );
            await tx.commit();
            const eventType = msg.type === 'edit_save' ? 'cluster_rel_saved' : 'cluster_rel_deleted';
            socket.emit('msg', { type: msg.type, ok: true });
            broadcastCorpusUpdate({ type: eventType, textNodeUrl, clusterName, work, props: props || {}, n_r, cc_count });
            console.log(`[BD] ${eventType}: ${textNodeUrl} → ${clusterName} (n_r=${n_r}, cc_count=${cc_count})`);
          } catch (err) {
            await tx.rollback();
            throw err;
          }
        } catch (err) {
          console.error(`[BD] ${msg.type} error:`, err.message);
          socket.emit('msg', { type: msg.type, error: err.message });
        } finally {
          await s.close();
        }
        return;
      }
      if (msg.type === 'edit_clone_cluster') {
        if (!CURATION_CODE) {
          socket.emit('msg', { type: 'edit_clone_cluster', error: 'curation_disabled' });
          return;
        }
        // 2026-09-15 — was missing, same as edit_save above.
        if (!curationCodeOk(msg.code)) {
          socket.emit('msg', { type: 'edit_clone_cluster', error: 'bad_code' });
          return;
        }
        const { sourceName, newName } = msg;
        if (!sourceName || !newName) {
          socket.emit('msg', { type: 'edit_clone_cluster', error: 'missing_params' });
          return;
        }
        const s = driver.session({ database: 'memgraph' });
        try {
          const checkResult = await s.run(
            'MATCH (c:Cluster {name: $newName}) RETURN c LIMIT 1',
            { newName }
          );
          if (checkResult.records.length > 0) {
            socket.emit('msg', { type: 'edit_clone_cluster', error: 'name_exists' });
            return;
          }
          await s.run(
            'MATCH (src:Cluster {name: $sourceName}) ' +
            'CREATE (c:Cluster { name: $newName, display_name: $newName, label: $newName, n_r: 0, ' +
            'created_at: $now, updated_at: $now })',
            { sourceName, newName, now: nowMs() }
          );
          // Copy all DESCENDS_FROM edges from the source cluster. No label constraint
          // on the parent so sub-families (also :Family in Memgraph) are included.
          await s.run(
            'MATCH (parent)-[r:DESCENDS_FROM]-(src:Cluster {name: $sourceName}) ' +
            'WHERE NOT parent:Cluster ' +
            'MATCH (c:Cluster {name: $newName}) ' +
            'CREATE (parent)-[:DESCENDS_FROM {weight: r.weight}]->(c)',
            { sourceName, newName }
          );
          // §7.2 endpoint bump. The new cluster already carries updated_at from
          // its CREATE; the PARENTS gained an edge and would otherwise look
          // unchanged to a delta, so the clone would be invisible to an
          // early-loading client until it happened to reload.
          await s.run(
            'MATCH (parent)-[:DESCENDS_FROM]->(c:Cluster {name: $newName}) ' +
            'SET parent.updated_at = $now',
            { newName, now: nowMs() }
          );
          const result = await s.run(
            'MATCH (c:Cluster {name: $newName}) RETURN c',
            { newName }
          );
          const node = result.records[0].get('c');
          const newCluster = {
            id: node.elementId ?? node.identity.toString(),
            ...serializeProps(node.properties),
          };
          // Return parent family names+weights so client can add edges to Cytoscape
          const parentsResult = await s.run(
            'MATCH (parent)-[r:DESCENDS_FROM]-(c:Cluster {name: $newName}) ' +
            'WHERE NOT parent:Cluster ' +
            'RETURN parent.name AS fname, r.weight AS weight',
            { newName }
          );
          const parents = parentsResult.records.map(rec => ({
            fname:  rec.get('fname'),
            weight: serializeValue(rec.get('weight')),
          }));
          socket.emit('msg', { type: 'edit_clone_cluster', ok: true });
          broadcastCorpusUpdate({ type: 'cluster_cloned', newCluster, sourceName, parents });
          console.log(`[BD] cluster_cloned: ${newName} from ${sourceName} (${parents.length} parent(s): ${parents.map(p => p.fname).join(', ') || 'none'})`);
        } catch (err) {
          console.error('[BD] edit_clone_cluster error:', err.message);
          socket.emit('msg', { type: 'edit_clone_cluster', error: err.message });
        } finally {
          await s.close();
        }
        return;
      }
      if (msg.type === 'edit_node_text') {
        if (!CURATION_CODE) {
          socket.emit('msg', { type: 'edit_node_text', error: 'curation_disabled' });
          return;
        }
        if (!curationCodeOk(msg.code)) {
          socket.emit('msg', { type: 'edit_node_text', error: 'bad_code' });
          return;
        }
        // TextNode since 2026-12-29 (the author: "even with curation code
        // present i cannot edit a text node - its better if i can"). Names
        // of text nodes are not unique, so a TextNode is found by its
        // permanent address (msg.url) and by nothing else.
        const allowed = ['Root', 'Entry', 'Family', 'Cluster', 'TextNode'];
        if (!allowed.includes(msg.label)) {
          socket.emit('msg', { type: 'edit_node_text', error: 'invalid_label' });
          return;
        }
        const byUrl = msg.label === 'TextNode';
        if (byUrl && (typeof msg.url !== 'string' || !/^butterflydreaming\.org\/n\/[0-9a-f-]{36}$/.test(msg.url))) {
          socket.emit('msg', { type: 'edit_node_text', error: 'missing_url' });
          return;
        }
        // Most text nodes have no name: one is found by its address alone.
        if (!byUrl && (typeof msg.name !== 'string' || !msg.name.length)) {
          socket.emit('msg', { type: 'edit_node_text', error: 'missing_name' });
          return;
        }
        if (typeof msg.text !== 'string') {
          socket.emit('msg', { type: 'edit_node_text', error: 'missing_text' });
          return;
        }
        const s = driver.session({ database: 'memgraph' });
        try {
          // ── AN EMPTY SAVE IS A LOST SAVE (2026-11-02) ────────────────────
          //
          // The author lost a passage he had written under Methods. Four saves
          // reached here, each reported `ok: true`, and each wrote the EMPTY
          // STRING: the node had no text, so BD built a placeholder card, and
          // Sv read back a card reference that no longer pointed at what was on
          // screen. The words never left the browser. His own account: *"I
          // received messages it was being saved okay (several saves in fact)
          // - but ... the text is not there"*.
          //
          // `typeof msg.text !== 'string'` let '' straight through, and the
          // handler then reported success for destroying the content.
          //
          // Nobody deliberately saves an empty passage, and if they ever do,
          // saying so costs one flag. REFUSING AN EMPTY SAVE IS FREE; a
          // successful one is unrecoverable, because the previous value exists
          // nowhere else -- not in the WAL, not in a snapshot, not in a backup
          // taken minutes earlier. Refuse, name the node, and make the caller
          // say `allow_empty` if it really means it.
          if (!msg.text.trim() && msg.allow_empty !== true) {
            console.warn(`[BD] edit_node_text REFUSED: empty text for ${msg.label} ` +
                         `"${msg.name}" from ${socket.data.userId} — nothing written`);
            socket.emit('msg', { type: 'edit_node_text', error: 'empty_text',
              detail: `The text came through EMPTY, so nothing was written to "${msg.name}". ` +
                      `Whatever you typed did not reach the save. Check the card still ` +
                      `shows your words before trying again.` });
            return;
          }
          // THE TEXT BEFORE THE SAVE IS KEPT (2026-12-29): one line in a
          // private file outside this folder, so an edit that turns out
          // wrong can be put back by hand. Before this the old text
          // existed nowhere once it was overwritten. If it cannot be
          // kept, a TextNode is not saved.
          const where = byUrl ? '$label IN labels(n) AND n.url = $url' : '$label IN labels(n) AND n.name = $name';
          const args = { label: msg.label, name: msg.name, url: byUrl ? msg.url : null };
          const before = await s.run('MATCH (n) WHERE ' + where + ' RETURN n.text AS text, n.url AS url, n.name AS name', args);
          if (byUrl && before.records.length !== 1) {
            socket.emit('msg', { type: 'edit_node_text', error: 'node_not_found' });
            return;
          }
          try {
            fs.mkdirSync(RESPONSE_DATA_DIR, { recursive: true, mode: 0o700 });
            before.records.forEach((r) => {
              fs.appendFileSync(path.join(RESPONSE_DATA_DIR, 'text_before_edit.jsonl'),
                JSON.stringify({ at: new Date().toISOString(), label: msg.label, url: r.get('url'), name: r.get('name'), text: r.get('text') }) + '\n',
                { mode: 0o600 });
            });
          } catch (err) {
            console.warn('[BD] edit_node_text: the text before the save could not be kept (' + (err && err.name || 'error') + ')');
            if (byUrl) { socket.emit('msg', { type: 'edit_node_text', error: 'could_not_keep_old_text' }); return; }
          }
          const result = await s.run(
            'MATCH (n) WHERE ' + where + ' ' +
            'SET n.text = $text, n.updated_at = $now RETURN count(n) AS c',
            Object.assign({ text: msg.text, now: nowMs() }, args)
          );
          const rec   = result.records[0];
          const count = rec ? (rec.get('c').toNumber ? rec.get('c').toNumber() : rec.get('c')) : 0;
          if (!count) {
            socket.emit('msg', { type: 'edit_node_text', error: 'node_not_found' });
          } else {
            socket.emit('msg', { type: 'edit_node_text', ok: true, count });
            console.log(`[BD] edit_node_text: ${msg.label} "${byUrl ? msg.url : msg.name}" updated by ${socket.data.userId}`);
          }
        } catch (err) {
          console.error('[BD] edit_node_text error:', err.message);
          socket.emit('msg', { type: 'edit_node_text', error: err.message });
        } finally {
          await s.close();
        }
        return;
      }
      if (!msg.query) return;  // ignore keepalive pings and other non-query messages
      // 2026-12-10 — ONLY the viewer's own read queries are run. Before this,
      // any browser could send any Cypher here, writes and deletes included,
      // with no code. See READ_QUERY_ALLOW above. A refusal is logged loudly,
      // so a new viewer query that was not added there shows up at once.
      if (!readQueryAllowed(msg.query)) {
        console.warn(`[BD] REFUSED query (not on the read allowlist) type=${type} ` +
          `from ${socket.data.userId}: ${String(msg.query).slice(0, 200)}`);
        socket.emit('msg', { type, error: 'query_not_allowed' });
        return;
      }
      const session = driver.session({ database: 'memgraph' });
      try {
        const result = await session.run(msg.query, msg.params || {});
        socket.emit('msg', { type, records: result.records.map(serializeRecord) });
      } finally {
        await session.close();
      }
    } catch (err) {
      console.error('Query error:', err.message);
      socket.emit('msg', { type, error: err.message });
    }
  });
});
