// THE SERVER'S INTAKE: what happens when a response is sent.
//
// 2026-12-20, increment 3. A send is tested against every limit, stripped by
// the cheap checks (response_checks.js, the same file the page runs), and, if
// it passes, counted and DROPPED. Nothing is published and nothing leaves
// this machine; the later stages are not built.
//
// Kept apart from server.js so the whole of it can be tested without a
// socket, a database or a clock.
//
//   createIntake({ settings, allow, record, now, minChars, maxChars })
//     settings  the frozen settings from response_settings.js.
//     allow     a function returning the allow-list (something with .has), or
//               null: the capitalised words BD's own texts contain.
//     record    a function given one decision record (a plain object holding
//               no words) to keep. Optional.
//     now       a function returning the time in milliseconds. Optional.
//     minChars, maxChars   the length limits (from response_messages.js).
//     process   (increment 8) a function given an accepted response,
//               process({ node, prose }, { curationOk }), returning a promise
//               of { outcome, reason, published, extra }: what became of it.
//               Called only while `responses.publishing` is on. Optional.
//     keep      (2026-12-21) a function given one KEPT RESPONSE: the decision
//               record with `text` added, the STRIPPED text of a response
//               that was accepted and then decided. Called only while
//               `keep.responses` is on, and for one not published only while
//               `keep.declined` is on. Never given the words as typed, a
//               response the sender replaced, or one refused before the
//               queue (the sender is told to change that one and send again;
//               it was not submitted). Optional.
//   returns { send, nodeOpened, pendingCount, waitSeconds }
//
//   intake.nodeOpened(conn, uuid, accepts)
//     Call when a connection opens a node. Starts the minimum-time clock for
//     that node on that connection. Opening the SAME node again (the page
//     re-asks when the curation code changes, or on a reconnect) does not
//     restart the clock.
//
//   intake.send(conn, msg, ctx) returns the `response_result` message.
//     conn  a plain object kept for the life of one connection
//           (socket.data.responses). This file keeps its own notes in it.
//     msg   what the page sent: { node, prose, settings }.
//     ctx   { curationOk, network }
//           curationOk  true when the message carried the right curation code.
//           network     the sender's network address as a string. It is
//                       scrambled at once with a key that changes daily, and
//                       is never stored, logged or attached to the response.
//
// THE RESULT carries a message CODE and numbers, never wording. For a send
// with the curation code it also carries `debug`: the stripped text and the
// whole text with *** round each stripped stretch (the author, 2026-12-20,
// "purpose help me debugging"). That is the one place the server returns a
// sender's words, and it returns them only to the sender who is the curator.
//
// NEVER LOGGED. No line here writes prose, or any part of it, to a log. The
// one place prose leaves this file other than to the later stages is `keep`,
// above: the stripped text, by the author's decision of 2026-12-21.
'use strict';

const crypto = require('crypto');
const checks = require('./response_checks');
const { isUuid, switchesFor } = require('./response_node_info');

// The least time between two sends on one connection, whatever else is true.
const MIN_GAP_MS = 2000;

function createIntake(opts) {
  const settings = opts.settings;
  const L        = settings.limits;
  const allow    = opts.allow || (() => null);
  const record   = opts.record || (() => {});
  const now      = opts.now || (() => Date.now());
  const minChars = opts.minChars, maxChars = opts.maxChars;
  const process  = opts.process || null;
  const keep     = opts.keep || null;

  // ── State, all of it in memory ───────────────────────────────────────────
  let day = '', dayKey = null;          // the date the counts below belong to
  let networkCounts = new Map();        // scrambled address -> sends today
  let systemDay = 0;
  let hour = '', systemHour = 0;
  let nextId = 1;
  const pending = [];                   // { id, node, prose, settings, received, dupKey, conn }

  // A new day: a new scrambling key and empty counts, so yesterday's
  // scrambled addresses mean nothing and cannot be matched with today's.
  function roll() {
    const d = new Date(now());
    const today = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' +
                  String(d.getDate()).padStart(2, '0');
    if (today !== day) {
      day = today; dayKey = crypto.randomBytes(32);
      networkCounts = new Map(); systemDay = 0;
    }
    const h = today + 'T' + d.getHours();
    if (h !== hour) { hour = h; systemHour = 0; }
    return today;
  }

  function scramble(network) {
    return crypto.createHmac('sha256', dayKey).update(String(network || 'unknown')).digest('hex');
  }

  // A fingerprint used only to spot the same response sent twice while the
  // first is still waiting. It goes when the waiting response goes.
  function dupKeyOf(node, prose) {
    const plain = prose.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    return crypto.createHash('sha256').update(node + '\n' + plain).digest('hex');
  }

  function pendingCount(node) {
    return pending.filter((p) => !node || p.node === node).length;
  }

  function drop(id, outcome, reason, extra) {
    const i = pending.findIndex((p) => p.id === id);
    if (i === -1) return;
    const p = pending[i];
    pending.splice(i, 1);
    if (!outcome) return;
    const rec = writeRecord(p.node, outcome, 'intake', reason, extra);
    // KEPT (2026-12-21): the stripped text, with the record of what was
    // decided and why. Not one the sender replaced with another.
    const K = settings.keep;
    if (keep && rec && K && K.responses && outcome !== 'replaced' &&
        (outcome === 'published' || K.declined)) {
      try { keep(Object.assign({}, rec, { text: p.prose })); }
      catch (_) { /* a copy that cannot be kept must not stop the reply */ }
    }
  }

  function writeRecord(node, outcome, decidedBy, reason, extra) {
    let rec = null;
    try {
      rec = Object.assign({
        date:        roll(),                            // the date only, no time
        outcome:     outcome,
        node_parent: 'butterflydreaming.org/n/' + node,
        decided_by:  decidedBy,
        reason:      reason,
        versions:    { checks: checks.VERSION },
      }, extra || {});
      record(rec);
    } catch (_) { /* a record that cannot be written must not stop the reply */ }
    return rec;
  }

  // How long a reader must have had the node open before Send works.
  function waitSeconds(curationOk) {
    return (L.curator_exempt && curationOk === true) ? 0 : L.min_seconds_on_node;
  }

  function nodeOpened(conn, uuid, accepts) {
    if (conn.opened && conn.opened.uuid === uuid) { conn.opened.accepts = accepts === true; return; }
    conn.opened = { uuid, at: now(), accepts: accepts === true };
  }

  function result(node, code, more) {
    return Object.assign({ type: 'response_result', node: node, code: code }, more || {});
  }

  function send(conn, msg, ctx) {
    const curationOk = !!(ctx && ctx.curationOk === true);
    const node = (msg && isUuid(msg.node)) ? msg.node.toLowerCase() : null;
    const t = now();
    roll();

    // 1. Is sending open at all (to this sender)?
    if (!switchesFor(settings, curationOk).sending) return result(node, 'not_open');

    // A flood guard, before anything is read.
    if (conn.lastSend && t - conn.lastSend < MIN_GAP_MS) return result(node, 'could_not_send');
    conn.lastSend = t;

    // 2. Well formed: a node this connection has open and that takes
    //    responses; prose that is text; settings that are a list.
    if (!node || !msg || typeof msg.prose !== 'string' || !Array.isArray(msg.settings)) {
      return result(node, 'could_not_send');
    }
    if (!conn.opened || conn.opened.uuid !== node) return result(node, 'too_soon', { wait: waitSeconds(curationOk) });
    if (!conn.opened.accepts) return result(node, 'could_not_send');
    // Settings responses are not built: only an empty list is accepted, so
    // nothing that has not been checked against a table can get in.
    if (msg.settings.length) return result(node, 'setting_not_permitted');
    // Far over the limit: not worth normalising.
    if (msg.prose.length > maxChars * 4) return result(node, 'too_long');

    const exempt = L.curator_exempt && curationOk;

    // 3. Minimum time on the node. The server's own clock decides.
    if (!exempt) {
      const waited = (t - conn.opened.at) / 1000;
      if (waited < L.min_seconds_on_node) {
        return result(node, 'too_soon', { wait: Math.ceil(L.min_seconds_on_node - waited) });
      }
    }

    // 4. Length.
    const prose = checks.normalise(msg.prose);
    if (prose.length < minChars) return result(node, 'too_short');
    if (prose.length > maxChars) return result(node, 'too_long');

    // 5, 6. Sends per network per day; the whole system per hour and per day.
    const who = scramble(ctx && ctx.network);
    if (!exempt) {
      if ((networkCounts.get(who) || 0) >= L.per_network_per_day) return result(node, 'limit_network');
      if (systemHour >= L.system_per_hour || systemDay >= L.system_per_day) return result(node, 'limit_system');
    }

    // 12. Sends per visit, as this connection counts them.
    conn.sends = conn.sends || 0;
    if (!exempt && conn.sends >= L.per_session) return result(node, 'limit_session', { left: 0 });

    // 11. The cheap checks, with stripping. (Run before the two limits that
    //     need the stripped text, and after every limit that does not, so a
    //     refused send costs as little as possible.)
    //     What arrives was stripped on the reader's page already (the
    //     author, 2026-12-22: personal details stay off this server), so it
    //     carries labels; `labels` keeps them. The check is run all the same,
    //     for a request made by hand and not by the page.
    const found = checks.check(prose, allow(), {
      minChars: minChars, labels: true });
    const kinds = checks.countKinds(found.finds, prose);
    const debug = curationOk
      ? { stripped: found.stripped, composite: found.composite, left: found.left } : undefined;
    const finds = found.finds;
    if (found.refuse) {
      writeRecord(node, 'stopped-before-queue', 'stage1', found.refuse, { stripped: kinds });
      return result(node, found.refuse, { finds, debug });
    }

    // 13. One waiting response per node per connection: a new send replaces it.
    const mine = pending.find((p) => p.node === node && p.conn === conn);

    // 8. Enough waiting on this node already.
    if (!mine && pendingCount(node) >= L.pending_per_node) return result(node, 'limit_node', { finds, debug });

    // 10. The same response as one already waiting on this node.
    const dupKey = dupKeyOf(node, found.stripped);
    if (pending.some((p) => p.dupKey === dupKey && p !== mine)) return result(node, 'duplicate', { finds, debug });

    // ACCEPTED. From here the send is counted.
    if (mine) drop(mine.id, 'replaced', 'replaced_by_sender');
    conn.sends += 1;
    if (!exempt) {
      networkCounts.set(who, (networkCounts.get(who) || 0) + 1);
      systemHour += 1; systemDay += 1;
    }
    // What waits is the STRIPPED text. The words as typed are not kept past
    // this line. No address and no connection id go with it; `conn` is held
    // only to tell "this sender's earlier response" from another's, and goes
    // when the response goes.
    // `script`: a media response's settings, ALREADY rebuilt from the module's
    // table by the caller (ctx.script), or null. `held`: the single words the
    // page took out and offers to the name reader (checked again there).
    const item = { id: nextId++, node, prose: found.stripped, settings: [],
                   script: (ctx && typeof ctx.script === 'string' && ctx.script) ? ctx.script : null,
                   held: Array.isArray(msg.held) ? msg.held.slice(0, 8) : [],
                   received: t, dupKey, conn };
    pending.push(item);

    const res = result(node, 'received', {
      finds, debug,
      left: exempt ? L.per_session : Math.max(0, L.per_session - conn.sends),
    });

    if (process && settings.responses.publishing) {
      // INCREMENT 8: the response goes on to the later stages. Whatever they
      // decide, the waiting copy is dropped and one record is written. The
      // reader's reply does not wait for this and does not change with it;
      // the caller may wait on `res.processing` (not sent to the page: it is
      // not an enumerable property) to tell a CURATOR what happened.
      const failed = { outcome: 'declined', reason: 'publish_failed' };
      const processing = Promise.resolve()
        .then(() => process({ node: item.node, prose: item.prose, script: item.script, held: item.held }, { curationOk }))
        .then((out) => (out && typeof out.outcome === 'string') ? out : failed, () => failed)
        .then((out) => {
          drop(item.id, out.outcome, out.reason, Object.assign({ stripped: kinds }, out.extra || {}));
          return out;
        });
      Object.defineProperty(res, 'processing', { value: processing, enumerable: false });
      return res;
    }

    // Publishing is off: nothing reads the queue. A waiting response is
    // dropped at once, or after `timing.queue_hold_seconds` (so that the
    // limits on what is waiting can be tried by hand), and its record says it
    // went no further.
    const hold = settings.timing.queue_hold_seconds;
    const finish = () => drop(item.id, 'received-not-processed', 'intake_only', { stripped: kinds });
    if (hold > 0) { const tm = setTimeout(finish, hold * 1000); if (tm.unref) tm.unref(); }
    else finish();

    return res;
  }

  return { send, nodeOpened, pendingCount, waitSeconds };
}

module.exports = { createIntake };
