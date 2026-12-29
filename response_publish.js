// PUBLISHING A RESPONSE: the one place a response becomes a node.
//
// 2026-12-20, increment 8. Used by the server (a response that has passed
// every stage) and by bd_tool.js (unpublish, names-allowed), so the rules are
// written once.
//
// WHAT IT WRITES
//   A response node is a TextNode with source "response". ALWAYS: the names
//   rule (countsForNames in response_node_info.js) relies on it, and
//   buildNode is the only place the properties are made.
//
//   Every response records what it answers in `responds_to` (the parent's
//   address). That is the lasting truth. Where it HANGS:
//     THE HUB (the author, 2026-12-24). A response never hangs directly
//     under what it answers. From the FIRST response, a hub node stands
//     between: (parent)-[:CHILD]->(hub)-[:CHILD]->(response). This holds
//     under a text and under a response that is itself answered, so the hubs
//     are "a device for exposing siblings" and a node's own neighbours are
//     never crowded by its responses. A hub holds at most `hubMax` responses
//     (99: two digits on its label); a full hub is left as it is and a
//     second is made beside it.
//   The hub is navigation: it takes no response and has NO TEXT, so opening
//   it puts nothing in the reader's panel and the parent's text stays in
//   view. Its label on the graph is its count. It has
//   hub_kind "all"; other kinds (hubs that divide the responses by
//   direction) are planned and are why the property is a word and not a
//   switch. Until 2026-12-24 the first six responses hung directly and the
//   seventh made the hub; `tidyHubs` moved those.
//   IDEA ONLY, NOT BUILT: the hub shows the parent's text and a
//   model-written summary of every response beneath ("book club mode").
//
//   `branch` is the address of the node at the top of the tree of responses
//   (the seed text or information page). The daily cap on new nodes is
//   counted per branch.
//
// NEVER LOGGED. Nothing here writes a response's words anywhere but the
// database.
//
// THE SESSION. Every function takes `session`: a neo4j-driver session on the
// database. Each runs in ONE transaction, so a failure part-way leaves the
// graph as it was.
'use strict';

const crypto = require('crypto');

const PREFIX     = 'butterflydreaming.org/n/';
const SOURCE     = 'response';        // on every published response
const HUB_SOURCE = 'response_hub';    // on a hub
const HUB_KIND   = 'all';
const HUB_NAME   = 'Responses';
const HUB_MAX    = 99;                // the most responses one hub holds: two digits on its label
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A full address from a uuid or an address in any of its forms
// (butterflydreaming.org/n/<uuid>, https://.../n/<uuid>). Returns null if
// there is no uuid in it.
function toUrl(s) {
  const m = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s*$/i.exec(String(s || ''));
  return m ? PREFIX + m[1].toLowerCase() : null;
}

// One line, with nothing that could start a directive or break the header.
function oneLine(s, max) {
  return String(s || '').replace(/[\r\n\t]+/g, ' ').replace(/%%/g, '').replace(/\s+/g, ' ')
    .trim().slice(0, max);
}

// THE HEADER BLOCK: the lines at the top of a response node's text.
//   name  the node's name.        url   its address (butterflydreaming.org/n/<uuid>).
//   date  YYYY-MM-DD.             note  one sentence about the node, or ''.
// Four lines with a note, three without: a reworded response has no note
// (the author, 2026-12-23), and an empty note line is not written.
function headerBlock(h) {
  const lines = [
    '%%bd_node_name ' + oneLine(h.name, 120),
    '%%bd_node_url https://' + h.url,
    '%%bd_published ' + h.date,
  ];
  const note = oneLine(h.note, 300);
  if (note) lines.push('%%bd_note ' + note);
  return lines.join('\n');
}

// THE TIME IN A RESPONSE'S NAME (the author, 2026-12-23). Every reworded
// response has the same name, so the time it was published is added to tell
// them apart: "An edited response, 23 Dec 2026, 16:42 UTC". Always UTC, to
// the minute (his decision). viewer.js breaks the graph label at the first
// comma, so the date and time sit on a line of their own.
//   stampedName(name, ms)   name = the bare name; ms = the publishing time.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const STAMP = /^(.*), (\d{1,2} [A-Z][a-z]{2} \d{4}, \d\d:\d\d UTC)$/;
function stampedName(name, ms) {
  const d = new Date(ms);
  return oneLine(name, 90) + ', ' + d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear() + ', ' +
         String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0') + ' UTC';
}

// A TEST RESPONSE IS NAMED "Test" (the author, 2026-12-29). When the first
// word of what was sent is "test", in any capitals, the node is named "Test"
// in place of the usual name, so with the time added it reads "Test, 29 Dec
// 2026, 16:42 UTC" and he can see which responses were only tests.
//   nameFor(sent, name)   sent = the response as it reached the server;
//                         name = the name it would otherwise have.
const TEST_NAME = 'Test';
function nameFor(sent, name) {
  return /^\s*test(?![A-Za-z0-9_])/i.test(String(sent || '')) ? TEST_NAME : name;
}

// THE PROSE OF A NODE'S TEXT, for the checks to read beside a response: every
// directive line dropped, and the BODY of a score block too ("%%bd_score ["
// ... "%%bd_]": the axiom and rules of a module node, or a tune, are not
// prose). The body of any OTHER block stays, as it did before 2026-12-28: a
// collage's "%%bd_text [" block holds the words a reader sees.
function proseOf(text) {
  const out = [];
  // MEDIA_NOTE is BD's own line on a media response, not the reader's words.
  let inBlock = false;
  for (const line of String(text || '').split('\n')) {
    if (inBlock) { if (/^%%bd_\][ \t]*$/.test(line)) inBlock = false; continue; }
    if (/^%%bd_(?:p_)?score[ \t]+\[[ \t]*$/.test(line)) { inBlock = true; continue; }
    if (/^\s*%%bd_/.test(line)) continue;
    if (line.trim() === MEDIA_NOTE) continue;
    out.push(line);
  }
  return out.join('\n').trim();
}

// A MEDIA RESPONSE'S SCRIPT (2026-12-28). A reader who changed a module's
// settings sends them with the words; the node published is then a module
// node: header, words, a blank line, the script. The script MUST be the one
// media_settings.check() rebuilt from its table (the caller's duty); here it
// is only held to the shape that function writes, so nothing else can be
// appended to a node by this door: a first line "%%bd_module <id>", then
// directive lines, with free lines only inside a block.
//   scriptModule(script) -> the module id, or null if the shape is wrong.
const SCRIPT_MAX = 8000;
// THE LINE BD ADDS TO A MEDIA RESPONSE (the author's words, 2026-12-28): put
// after the reader's words and before the script, only when the response
// carries settings, so a reader of the text knows there is a picture to see.
// proseOf() leaves it out and stripFixed() steps over it.
const MEDIA_NOTE = "Click View or Create to see the reader's adjustments to the media.";
function scriptModule(script) {
  if (typeof script !== 'string' || !script || script.length > SCRIPT_MAX) return null;
  const lines = script.split('\n');
  const m = /^%%bd_module ([A-Za-z0-9_]{1,40})$/.exec(lines[0]);
  if (!m) return null;
  let inBlock = false;
  for (let i = 1; i < lines.length; i++) {
    const l = lines[i];
    if (inBlock) { if (l === '%%bd_]') inBlock = false; else if (/^%%bd_/.test(l) || /[<>{}]/.test(l)) return null; continue; }
    if (/^%%bd_(p_)?[a-z_0-9]+ \[$/.test(l)) { inBlock = true; continue; }
    // 2026-12-29: capitals in a name (Drone's offsetCH2), and ":" "+" "'" in a
    // value (a "%%bd_rule X: F+F" line, a root note with octave marks). Still
    // no "/" and no "<" ">", so no address and no markup can be a value.
    if (!/^%%bd_(p_)?[A-Za-z_0-9]+ [#\w.,() %:+'-]{1,60}$/.test(l) || /^%%bd_(p_)?(module|collage|node_|published|note)/.test(l)) return null;
  }
  return inBlock ? null : m[1];
}

// A COLLAGE'S SCRIPT (2026-12-29), as media_settings.checkCollage() rebuilds
// it: "%%bd_collage 1", then blocks, a blank line between. Each block opens
// "%%bd_module <id>" ("text" for a block of words). Every line is held to
// the rules of scriptModule; inside a "%%bd_text [" block a "%%bd_pause N"
// line may stand among the words. Returns 'collage', or null.
function scriptCollage(script) {
  if (typeof script !== 'string' || !script || script.length > SCRIPT_MAX) return null;
  const lines = script.split('\n');
  if (lines[0] !== '%%bd_collage 1') return null;
  let inBlock = null, blocks = 0;
  for (let i = 1; i < lines.length; i++) {
    const l = lines[i];
    if (inBlock) {
      if (l === '%%bd_]') inBlock = null;
      else if (/[<>{}]/.test(l)) return null;
      else if (/^%%bd_/.test(l) && !(inBlock === 'text' && /^%%bd_pause \d{1,3}(\.\d{1,2})?$/.test(l))) return null;
      continue;
    }
    if (l === '') continue;
    if (/^%%bd_module [A-Za-z0-9_]{1,40}$/.test(l)) { blocks += 1; continue; }
    const b = /^%%bd_(?:p_)?([a-z_0-9]+) \[$/.exec(l);
    if (b) { if (!blocks) return null; inBlock = b[1]; continue; }
    if (!/^%%bd_(p_)?[A-Za-z_0-9]+ [#\w.,() %:+'-]{1,60}$/.test(l) || /^%%bd_(p_)?(module|collage|node_|published|note)/.test(l)) return null;
  }
  return (inBlock || !blocks) ? null : 'collage';
}

function dateOf(ms) {
  const d = new Date(ms);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' +
         String(d.getDate()).padStart(2, '0');
}

// THE PROPERTIES OF A RESPONSE NODE. Pure: no database, no clock of its own.
//   o.uuid     the new node's uuid.
//   o.parent   { url, source, source_text, branch } as the database holds
//              them for the node being answered.
//   o.rewrite  { text, name, note, fixed, script }: what the rewrite stage returned.
//              `script` (optional): a media response's settings, as rebuilt
//              by media_settings.check(). Put after the words; the node then
//              carries `variation` = the module's id. See scriptModule.
//              `fixed` (optional) says the text ends with one of BD's fixed
//              sentences, put in place of an invitation, and when it is to
//              be taken out: { kind: 'meeting'|'contact'|'both', until: ms }.
//              Kept on the node as fixed_sentence and fixed_until.
//   o.now      the time in milliseconds.
// Returns the property map. Throws on anything malformed, so a mistake in
// the caller cannot publish a broken node.
function buildNode(o) {
  if (!o || !UUID.test(String(o.uuid || ''))) throw new Error('publish: not a uuid');
  const p = o.parent || {};
  if (typeof p.url !== 'string' || p.url.indexOf(PREFIX) !== 0) throw new Error('publish: no parent address');
  const rw = o.rewrite || {};
  if (typeof rw.text !== 'string' || !rw.text.trim()) throw new Error('publish: empty text');
  const name = oneLine(rw.name, 120);
  if (!name) throw new Error('publish: no name');
  if (!Number.isFinite(o.now)) throw new Error('publish: no time');
  const url  = PREFIX + o.uuid.toLowerCase();
  const date = dateOf(o.now);
  const note = oneLine(rw.note, 300);
  let script = '', variation = null;
  if (rw.script !== undefined && rw.script !== null && rw.script !== '') {
    variation = scriptModule(String(rw.script).trim()) || scriptCollage(String(rw.script).trim());
    if (!variation) throw new Error('publish: not a script');
    script = String(rw.script).trim();
  }
  const props = {
    url:            url,
    name:           name,
    title:          name,
    text:           headerBlock({ name, url, date, note }) + '\n\n' + rw.text.trim() + (script ? '\n\n' + MEDIA_NOTE + '\n\n' + script + '\n' : ''),
    source:         SOURCE,
    note:           note,
    published:      date,
    created_at:     o.now,
    updated_at:     o.now,
    responds_to:    p.url,
    // The top of the tree: the parent's own branch if the parent is itself a
    // response, otherwise the parent.
    branch:         (p.source === SOURCE && typeof p.branch === 'string' && p.branch) ? p.branch : p.url,
    names_allowed:  false,
    gateway:        false,
    n_r:            0,
    tagging_status: SOURCE,
  };
  // Kept with its parent's work, when the parent belongs to one.
  if (typeof p.source_text === 'string' && p.source_text) props.source_text = p.source_text;
  if (variation) props.variation = variation;
  const fx = rw.fixed;
  if (fx && ['meeting', 'contact', 'both'].indexOf(fx.kind) !== -1 && Number.isFinite(fx.until)) {
    props.fixed_sentence = fx.kind;
    props.fixed_until = fx.until;
  }
  return props;
}

// Where a new response hangs.
//   lastCount  how many responses the parent's NEWEST hub holds, or null if
//              the parent has no hub.
//   max        the most one hub holds.
// Returns 'hub' (under that hub) or 'new_hub' (make one).
function placement(lastCount, max) {
  if (lastCount === null || lastCount === undefined) return 'new_hub';
  return lastCount >= max ? 'new_hub' : 'hub';
}

function num(v) { return (v && typeof v.toNumber === 'function') ? v.toNumber() : Number(v); }

async function inTx(session, fn) {
  const tx = session.beginTransaction();
  try {
    const out = await fn(tx);
    if (out && out.ok === false) { await tx.rollback(); return out; }
    await tx.commit();
    return out;
  } catch (err) {
    try { await tx.rollback(); } catch (_) { /* already closed */ }
    throw err;
  }
}

// PUBLISH.
//   o.parentUrl        the address of the node answered.
//   o.rewrite          { text, name, note }.
//   o.hubMax           the most responses one hub holds (HUB_MAX if not given).
//   o.perBranchPerDay  the most new nodes on one branch in a day.
//   o.now              milliseconds (optional).
//   o.uuid             the new uuid (optional; for tests).
// Returns { ok: true, url, uuid, placed, hub } or { ok: false, reason } with
// reason one of: parent_gone, parent_not_allowed, limit_branch.
async function publish(session, o) {
  const now  = Number.isFinite(o.now) ? o.now : Date.now();
  const uuid = o.uuid || crypto.randomUUID();
  const purl = toUrl(o.parentUrl);
  if (!purl) return { ok: false, reason: 'parent_gone' };

  return inTx(session, async (tx) => {
    const pr = await tx.run(
      'MATCH (p) WHERE p.url = $url RETURN p.source AS source, p.source_text AS st, ' +
      'p.branch AS branch, p.hub_kind AS hub LIMIT 1', { url: purl });
    if (!pr.records.length) return { ok: false, reason: 'parent_gone' };
    const rec = pr.records[0];
    const parent = { url: purl, source: rec.get('source'), source_text: rec.get('st'),
                     branch: rec.get('branch') };
    // A hub and a support text take no response.
    if (rec.get('hub') || parent.source === 'support' || parent.source === HUB_SOURCE) {
      return { ok: false, reason: 'parent_not_allowed' };
    }

    // o.stampName: the publishing time is added to the name (stampedName).
    const rewrite = o.stampName ? Object.assign({}, o.rewrite, { name: stampedName(o.rewrite && o.rewrite.name, now) }) : o.rewrite;
    const props = buildNode({ uuid, parent, rewrite, now });

    // The daily cap on new nodes for this branch.
    const cr = await tx.run(
      'MATCH (n:TextNode) WHERE n.source = $src AND n.branch = $branch AND n.published = $date ' +
      'RETURN count(n) AS c', { src: SOURCE, branch: props.branch, date: props.published });
    if (num(cr.records[0].get('c')) >= o.perBranchPerDay) return { ok: false, reason: 'limit_branch' };

    // The parent's newest hub, and how full it is.
    const last = await newestHub(tx, purl);
    const max = Number.isInteger(o.hubMax) && o.hubMax > 0 ? o.hubMax : HUB_MAX;
    const placed = placement(last ? last.count : null, max);
    let hubUrl = last ? last.url : null;

    await tx.run('CREATE (n:TextNode) SET n = $props', { props });

    if (placed === 'new_hub') hubUrl = await makeHub(tx, parent, props.branch, now);

    await tx.run(
      'MATCH (a), (n) WHERE a.url = $from AND n.url = $new ' +
      'CREATE (a)-[:CHILD {source: $src, weight: 1.0, created_at: $now}]->(n)',
      { from: hubUrl, new: props.url, src: SOURCE, now });

    await recount(tx, hubUrl, now);

    // Proof, inside the transaction, that the node is there and hangs where
    // it should. A publish that cannot show this is rolled back.
    const vr = await tx.run(
      'MATCH (a)-[:CHILD]->(n) WHERE n.url = $new RETURN n.source AS source, count(a) AS c',
      { new: props.url });
    if (!vr.records.length || vr.records[0].get('source') !== SOURCE || num(vr.records[0].get('c')) !== 1) {
      throw new Error('publish: the new node did not attach');
    }
    return { ok: true, url: props.url, uuid: uuid.toLowerCase(), placed, hub: hubUrl };
  });
}

// newestHub(tx, parentUrl): the newest hub under a node, { url, count }, or
// null if it has none. `count` is the responses hanging under that hub.
async function newestHub(tx, parentUrl) {
  const r = await tx.run(
    'MATCH (p)-[:CHILD]->(h) WHERE p.url = $url AND h.hub_kind = $kind ' +
    'OPTIONAL MATCH (h)-[:CHILD]->(r) WITH h, count(r) AS c ' +
    'RETURN h.url AS url, c ORDER BY h.created_at DESC, h.url DESC LIMIT 1',
    { url: parentUrl, kind: HUB_KIND });
  return r.records.length ? { url: r.records[0].get('url'), count: num(r.records[0].get('c')) } : null;
}

// makeHub(tx, parent, branch, now): a new, empty hub under a node.
//   parent  { url, source_text } of the node the hub is for.
//   branch  the address of the top of the tree of responses.
// Returns the hub's address. Its count and text are set by recount.
async function makeHub(tx, parent, branch, now) {
  const hubUrl = PREFIX + crypto.randomUUID();
  const hub = {
    url: hubUrl, name: HUB_NAME, title: HUB_NAME, text: '',
    source: HUB_SOURCE, hub_kind: HUB_KIND, responds_to: parent.url, branch,
    gateway: false, n_r: 0, tagging_status: HUB_SOURCE,
    created_at: now, updated_at: now, response_count: 0,
  };
  if (parent.source_text) hub.source_text = parent.source_text;
  await tx.run('CREATE (h:TextNode) SET h = $hub', { hub });
  await tx.run(
    'MATCH (p), (h) WHERE p.url = $url AND h.url = $hub ' +
    'CREATE (p)-[:CHILD {source: $src, weight: 1.0, created_at: $now}]->(h)',
    { url: parent.url, hub: hubUrl, src: HUB_SOURCE, now });
  return hubUrl;
}

// Sets a hub's count to the number of responses under it. Returns the
// count. The hub's TEXT IS KEPT EMPTY (the author, 2026-12-24: a hub that
// showed a text of its own pushed the parent's text out of the reader's
// panel, and all it said can be worked out from its children). For one
// build the text was a sentence with the count and dates; this clears it.
async function recount(tx, hubUrl, now) {
  const r = await tx.run(
    'MATCH (h) WHERE h.url = $hub OPTIONAL MATCH (h)-[:CHILD]->(r) ' +
    'WITH h, count(r) AS c SET h.response_count = c, h.text = $empty, h.updated_at = $now RETURN c',
    { hub: hubUrl, now, empty: '' });
  return r.records.length ? num(r.records[0].get('c')) : 0;
}

// TIDY THE HUBS (2026-12-24): bring an older graph to today's rule.
//   - every response still hanging DIRECTLY under what it answers is moved
//     under that node's hub (made if there is none; a full one is passed over);
//   - every hub's count is set again and its text emptied.
// One transaction. Safe to run twice: the second run moves nothing.
//   o.hubMax  the most one hub holds (HUB_MAX if not given).   o.now  ms.
// Returns { ok: true, moved, hubsMade, hubs, urls }: `urls` are the
// addresses open pages should look at again.
async function tidyHubs(session, o) {
  const now = (o && Number.isFinite(o.now)) ? o.now : Date.now();
  const max = (o && Number.isInteger(o.hubMax) && o.hubMax > 0) ? o.hubMax : HUB_MAX;
  return inTx(session, async (tx) => {
    const dr = await tx.run(
      'MATCH (p)-[:CHILD]->(r) WHERE r.source = $src AND p.hub_kind IS NULL ' +
      'RETURN p.url AS purl, p.source AS psource, p.source_text AS st, p.branch AS pbranch, r.url AS rurl ' +
      'ORDER BY r.created_at ASC', { src: SOURCE });
    const urls = new Set();
    let moved = 0, hubsMade = 0;
    for (const rec of dr.records) {
      const purl = rec.get('purl'), rurl = rec.get('rurl');
      let hub = await newestHub(tx, purl);
      if (!hub || hub.count >= max) {
        const branch = (rec.get('psource') === SOURCE && rec.get('pbranch')) ? rec.get('pbranch') : purl;
        hub = { url: await makeHub(tx, { url: purl, source_text: rec.get('st') }, branch, now), count: 0 };
        hubsMade++;
      }
      await tx.run(
        'MATCH (p)-[e:CHILD]->(r) WHERE p.url = $purl AND r.url = $rurl MATCH (h) WHERE h.url = $hub ' +
        'CREATE (h)-[:CHILD {source: $src, weight: 1.0, created_at: $now}]->(r) SET r.updated_at = $now DELETE e',
        { purl, rurl, hub: hub.url, src: SOURCE, now });
      moved++;
      urls.add(purl); urls.add(rurl); urls.add(hub.url);
    }
    const hr = await tx.run('MATCH (h) WHERE h.hub_kind IS NOT NULL RETURN h.url AS url');
    for (const rec of hr.records) { await recount(tx, rec.get('url'), now); urls.add(rec.get('url')); }
    const left = await tx.run(
      'MATCH (p)-[:CHILD]->(r) WHERE r.source = $src AND p.hub_kind IS NULL RETURN count(r) AS c', { src: SOURCE });
    if (num(left.records[0].get('c')) !== 0) throw new Error('tidyHubs: a response still hangs directly');
    return { ok: true, moved, hubsMade, hubs: hr.records.length, urls: Array.from(urls) };
  });
}

// UNPUBLISH: remove a response node. Whatever hung under it is re-attached
// to what it hung from, so nothing is orphaned. A hub left empty is removed.
//   url  the node's address or uuid.
// Returns { ok: true, url, parent, hung_from, reattached, hubRemoved } or
// { ok: false, reason } with reason not_found or not_a_response.
async function unpublish(session, url, o) {
  const now  = (o && Number.isFinite(o.now)) ? o.now : Date.now();
  const nurl = toUrl(url);
  if (!nurl) return { ok: false, reason: 'not_found' };

  return inTx(session, async (tx) => {
    const nr = await tx.run(
      'MATCH (n) WHERE n.url = $url OPTIONAL MATCH (up)-[:CHILD]->(n) ' +
      'RETURN n.source AS source, n.responds_to AS rt, up.url AS up, up.hub_kind AS upHub LIMIT 1',
      { url: nurl });
    if (!nr.records.length) return { ok: false, reason: 'not_found' };
    const rec = nr.records[0];
    if (rec.get('source') !== SOURCE) return { ok: false, reason: 'not_a_response' };
    const up = rec.get('up'), rt = rec.get('rt');

    let reattached = 0;
    if (up) {
      // A hub of its own is dissolved: its responses go up with the rest.
      await tx.run(
        'MATCH (n)-[:CHILD]->(h)-[e:CHILD]->(c) WHERE n.url = $url AND h.hub_kind IS NOT NULL ' +
        'MATCH (u) WHERE u.url = $up ' +
        'CREATE (u)-[:CHILD {source: e.source, weight: e.weight, created_at: $now}]->(c) ' +
        'SET c.updated_at = $now, c.responds_to = $rt DELETE e',
        { url: nurl, up, now, rt: rt || up });
      await tx.run(
        'MATCH (n)-[:CHILD]->(h) WHERE n.url = $url AND h.hub_kind IS NOT NULL DETACH DELETE h',
        { url: nurl });
      const mr = await tx.run(
        'MATCH (n)-[e:CHILD]->(c) WHERE n.url = $url ' +
        'MATCH (u) WHERE u.url = $up ' +
        'CREATE (u)-[:CHILD {source: e.source, weight: e.weight, created_at: $now}]->(c) ' +
        'SET c.updated_at = $now, c.responds_to = $rt DELETE e RETURN count(c) AS c',
        { url: nurl, up, now, rt: rt || up });
      reattached = mr.records.length ? num(mr.records[0].get('c')) : 0;
    }
    await tx.run('MATCH (n) WHERE n.url = $url DETACH DELETE n', { url: nurl });

    let hubRemoved = false;
    if (up && rec.get('upHub')) {
      if (await recount(tx, up, now) === 0) {
        await tx.run('MATCH (h) WHERE h.url = $up DETACH DELETE h', { up });
        hubRemoved = true;
      }
    }
    const gone = await tx.run('MATCH (n) WHERE n.url = $url RETURN count(n) AS c', { url: nurl });
    if (num(gone.records[0].get('c')) !== 0) throw new Error('unpublish: the node is still there');
    return { ok: true, url: nurl, parent: rt || null, hung_from: up || null, reattached, hubRemoved };
  });
}

// THE FIXED SENTENCE IS TEMPORARY (the author, 2026-12-23 and 2026-12-24).
// stripFixed(text, sentences): a response node's stored text with BD's fixed
// sentence(s) taken off the end of its prose. Pure.
//   text       the node's text: its header lines, a blank line, the prose
//              (and, for a media response, a blank line and its script).
//   sentences  the fixed sentences, exactly as they were added.
// Returns { text, empty, changed }: the new text; whether no prose is left;
// whether anything was taken off.
function stripFixed(text, sentences) {
  const lines = String(text || '').split('\n');
  let n = 0;
  while (n < lines.length && /^%%bd_/.test(lines[n])) n++;
  const header = lines.slice(0, n).join('\n');
  // A media response ends with its script: kept whole, after the prose.
  let end = lines.length;
  for (let i = n; i < lines.length; i++) if (/^%%bd_(module|collage)[ \t]/.test(lines[i])) { end = i; break; }
  const script = lines.slice(end).join('\n').trim();
  let prose = lines.slice(n, end).join('\n').trim();
  // BD's own line about the settings sits between the prose and the script.
  let noted = false;
  if (script && prose.endsWith(MEDIA_NOTE)) { prose = prose.slice(0, prose.length - MEDIA_NOTE.length).trim(); noted = true; }
  const tail = script ? '\n\n' + (noted ? MEDIA_NOTE + '\n\n' : '') + script + '\n' : '';
  const was = prose;
  let again = true;
  while (again) {
    again = false;
    for (const s of (sentences || [])) {
      if (s && prose.endsWith(s)) { prose = prose.slice(0, prose.length - s.length).trim(); again = true; }
    }
  }
  return { text: (prose ? header + '\n\n' + prose : header) + (prose ? tail : ''), empty: !prose, changed: prose !== was };
}

// expireFixed(session, o): take the fixed sentence out of every response
// node whose time is up, and remove a node that held nothing else.
//   o.sentences  the fixed sentences (FIXED in model2_reword.js).
//   o.now        ms (optional).
// Returns { changed: [url], removed: [{ url, parent, hung_from }] }: what
// open pages must be told of. A node whose sentence cannot be found (its
// text was edited by hand) keeps its text and loses only the marker.
async function expireFixed(session, o) {
  const now = (o && Number.isFinite(o.now)) ? o.now : Date.now();
  const due = await inTx(session, async (tx) => {
    const r = await tx.run(
      'MATCH (n:TextNode) WHERE n.source = $src AND n.fixed_until IS NOT NULL AND n.fixed_until <= $now ' +
      'RETURN n.url AS url, n.text AS text', { src: SOURCE, now });
    return r.records.map((rec) => ({ url: rec.get('url'), text: rec.get('text') }));
  });
  const changed = [], removed = [];
  for (const d of due) {
    const out = stripFixed(d.text, o && o.sentences);
    if (out.empty) {
      const gone = await unpublish(session, d.url, { now });
      if (gone.ok) removed.push({ url: gone.url, parent: gone.parent, hung_from: gone.hung_from });
      continue;
    }
    await inTx(session, async (tx) => {
      await tx.run('MATCH (n) WHERE n.url = $url SET n.text = $text, n.fixed_sentence = null, n.fixed_until = null, n.updated_at = $now',
        { url: d.url, text: out.text, now });
      return { ok: true };
    });
    if (out.changed) changed.push(d.url);
  }
  return { changed, removed };
}

// ADMIT (or stop admitting) A RESPONSE NODE'S NAMES to the list of words the
// checks leave in. Only a response node carries the switch.
// Returns { ok: true, url, names_allowed } or { ok: false, reason }.
async function setNamesAllowed(session, url, on, o) {
  const now  = (o && Number.isFinite(o.now)) ? o.now : Date.now();
  const nurl = toUrl(url);
  if (!nurl) return { ok: false, reason: 'not_found' };
  return inTx(session, async (tx) => {
    const r = await tx.run('MATCH (n) WHERE n.url = $url RETURN n.source AS source LIMIT 1', { url: nurl });
    if (!r.records.length) return { ok: false, reason: 'not_found' };
    if (r.records[0].get('source') !== SOURCE) return { ok: false, reason: 'not_a_response' };
    await tx.run('MATCH (n) WHERE n.url = $url SET n.names_allowed = $on, n.updated_at = $now',
      { url: nurl, on: on === true, now });
    return { ok: true, url: nurl, names_allowed: on === true };
  });
}

module.exports = { publish, unpublish, setNamesAllowed, buildNode, headerBlock, placement, stampedName, nameFor, STAMP,
                   tidyHubs, HUB_MAX, stripFixed, expireFixed, proseOf, scriptModule, scriptCollage, MEDIA_NOTE,
                   toUrl, SOURCE, HUB_SOURCE, HUB_KIND, HUB_NAME, PREFIX };
