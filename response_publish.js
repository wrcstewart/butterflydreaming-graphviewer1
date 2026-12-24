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
//   The hub is navigation: it takes no response. Its label on the graph is
//   its count. Its text is one fixed sentence the server rewrites on every
//   publish and removal (hubText): what it is the hub for, how many
//   responses it holds, and the dates of the first and last. It has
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

function dateOf(ms) {
  const d = new Date(ms);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' +
         String(d.getDate()).padStart(2, '0');
}

// THE PROPERTIES OF A RESPONSE NODE. Pure: no database, no clock of its own.
//   o.uuid     the new node's uuid.
//   o.parent   { url, source, source_text, branch } as the database holds
//              them for the node being answered.
//   o.rewrite  { text, name, note }: what the rewrite stage returned.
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
  const props = {
    url:            url,
    name:           name,
    title:          name,
    text:           headerBlock({ name, url, date, note }) + '\n\n' + rw.text.trim(),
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

// THE HUB'S OWN TEXT: one fixed sentence, then the dates.
//   parentName  the name of the node the hub is for ('' if it has none).
//   count       how many responses the hub holds.
//   first, last the publishing dates (YYYY-MM-DD) of its oldest and newest
//               response; ignored when count is 0.
// Dates are written the UK way, dd/mm/yyyy (the author, 2026-12-24).
function ukDate(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  return m ? m[3] + '/' + m[2] + '/' + m[1] : '';
}
function hubText(parentName, count, first, last) {
  const name = oneLine(parentName, 120);
  let t = 'The responses hub for ' + (name ? '\u2018' + name + '\u2019' : 'this node') + ' holds ' +
          count + (count === 1 ? ' response.' : ' responses.');
  const a = ukDate(first), b = ukDate(last);
  if (a && (count === 1 || a === b)) t += ' Added ' + a + '.';   // one response, or all on one day
  else if (count > 1 && a && b) t += ' First added ' + a + '. Last added ' + b + '.';
  return t;
}
// The name a hub's text gives its parent: the node's name, or its title,
// with the part number its card heading carries (the author, 2026-12-24).
//   seq       the node's place in its work, or null.
//   titleSeq  the place of its section's title node (the section_title node
//             joined to it by PART_OF), or null.
// The part is seq - titleSeq when that is 1 or more: the same sum as
// textNodePartNumber in viewer.js. Not added twice.
function parentNameOf(name, title, sourceText, seq, titleSeq) {
  let n = oneLine(name || title || sourceText || '', 110);
  const part = (seq === null || seq === undefined || titleSeq === null || titleSeq === undefined) ? NaN : num(seq) - num(titleSeq);
  if (n && Number.isInteger(part) && part >= 1 && !/\(\s*part\b/i.test(n)) n += ' (part ' + part + ')';
  return n;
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

// Sets a hub's count to the number of responses under it, and rewrites its
// text (hubText) from that count, the dates of its oldest and newest
// response, and the name of the node it is the hub for. Returns the count.
async function recount(tx, hubUrl, now) {
  const r = await tx.run(
    'MATCH (h) WHERE h.url = $hub OPTIONAL MATCH (h)-[:CHILD]->(r) ' +
    'WITH h, count(r) AS c, min(r.published) AS first, max(r.published) AS last ' +
    'OPTIONAL MATCH (p) WHERE p.url = h.responds_to ' +
    // The section's title node, for the part number. PART_OF is matched in
    // either direction: its direction in this database is not reliable.
    'OPTIONAL MATCH (p)-[:PART_OF]-(t) WHERE t.section_title = true ' +
    'RETURN c, first, last, p.name AS name, p.title AS title, p.source_text AS st, ' +
    'CASE WHEN coalesce(p.section_title, false) OR coalesce(p.gateway, false) THEN null ELSE p.seq END AS seq, ' +
    't.seq AS tseq LIMIT 1',
    { hub: hubUrl });
  if (!r.records.length) return 0;
  const rec = r.records[0];
  const c = num(rec.get('c'));
  await tx.run('MATCH (h) WHERE h.url = $hub SET h.response_count = $c, h.text = $text, h.updated_at = $now',
    { hub: hubUrl, c, now,
      text: hubText(parentNameOf(rec.get('name'), rec.get('title'), rec.get('st'), rec.get('seq'), rec.get('tseq')),
                    c, rec.get('first'), rec.get('last')) });
  return c;
}

// TIDY THE HUBS (2026-12-24): bring an older graph to today's rule.
//   - every response still hanging DIRECTLY under what it answers is moved
//     under that node's hub (made if there is none; a full one is passed over);
//   - every hub's count and text are set again.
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

module.exports = { publish, unpublish, setNamesAllowed, buildNode, headerBlock, placement, stampedName, STAMP,
                   tidyHubs, hubText, ukDate, parentNameOf, HUB_MAX,
                   toUrl, SOURCE, HUB_SOURCE, HUB_KIND, HUB_NAME, PREFIX };
