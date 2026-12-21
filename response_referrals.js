// THE REFERRAL FILE: responses set aside for a person to decide.
//
// 2026-12-21, increment 7. A referred response waits here, unpublished, until
// the curator publishes or declines it on the referral page. Nothing looks at
// how long it has waited. An entry is removed the moment it is decided.
//
// WHERE. One small file beside the settings file, outside the served folder,
// outside Memgraph (which is dumped to backups/ and to Dropbox) and readable
// only by the server's user. The caller gives the path.
//
// WHAT AN ENTRY HOLDS. The STRIPPED response (never the words as typed; the
// intake dropped those), the node it answers, why it was referred (a code),
// and the rewrite that is proposed for publishing. No network address, no
// connection, nothing about the sender's device.
//
//   createReferrals({ file, now, newId })
//     file   the path of the referral file.
//     now    a function returning the time in milliseconds. Optional.
//     newId  a function returning a fresh id. Optional (a random uuid).
//   returns { add, list, get, remove, count }
//
//   add({ node, text, reason, rewrite, scores })  returns the stored entry.
//     node     the uuid of the node answered.
//     text     the stripped response.
//     reason   a short code, why it was referred.
//     rewrite  { text, name, note }: what is proposed for publishing.
//     scores   an object of numbers from the stages. Optional.
//   list()        every waiting entry, oldest first.
//   get(id)       one entry, or null.
//   remove(id)    true when an entry was removed.
//   count()       how many are waiting.
//
// A FILE THAT CANNOT BE READ IS NOT REPLACED. If it exists and will not
// parse, every call throws: a referral must never be lost by being
// overwritten with an empty list. The caller treats that as "could not
// refer" and declines to go further.
//
// NEVER LOGGED. No line here writes an entry, or any part of one, to a log.
'use strict';

const fs     = require('fs');
const path   = require('path');
const crypto = require('crypto');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function createReferrals(opts) {
  const file  = opts.file;
  const now   = opts.now || (() => Date.now());
  const newId = opts.newId || (() => crypto.randomUUID());

  function read() {
    if (!fs.existsSync(file)) return [];
    const raw = fs.readFileSync(file, 'utf8');
    if (!raw.trim()) return [];
    const data = JSON.parse(raw);                 // throws on a damaged file
    if (!Array.isArray(data)) throw new Error('referral file: not a list');
    return data;
  }

  // Written whole to a new file and moved into place, so a crash half way
  // through leaves the old file and never a broken one.
  function write(list) {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(list, null, 1) + '\n', { mode: 0o600 });
    fs.renameSync(tmp, file);
  }

  function dateOf(ms) {
    const d = new Date(ms);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' +
           String(d.getDate()).padStart(2, '0');
  }

  function add(e) {
    if (!e || typeof e.node !== 'string' || !UUID.test(e.node)) throw new Error('referral: not a node uuid');
    if (typeof e.text !== 'string' || !e.text.trim()) throw new Error('referral: empty response');
    const rw = e.rewrite;
    if (!rw || typeof rw.text !== 'string' || !rw.text.trim() ||
        typeof rw.name !== 'string' || typeof rw.note !== 'string') {
      throw new Error('referral: no proposed rewrite');
    }
    const list = read();
    const entry = {
      id:      newId(),
      date:    dateOf(now()),                      // the date only, no time
      node:    e.node,
      text:    e.text,
      reason:  String(e.reason || 'referred'),
      rewrite: { text: rw.text, name: rw.name, note: rw.note },
      scores:  (e.scores && typeof e.scores === 'object') ? e.scores : {},
    };
    list.push(entry);
    write(list);
    return entry;
  }

  function list() { return read(); }
  function get(id) { return read().find((e) => e.id === id) || null; }
  function count() { return read().length; }

  function remove(id) {
    const all = read();
    const rest = all.filter((e) => e.id !== id);
    if (rest.length === all.length) return false;
    write(rest);
    return true;
  }

  return { add, list, get, remove, count };
}

module.exports = { createReferrals };
