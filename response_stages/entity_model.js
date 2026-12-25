// STAGE 2: THE SMALL ENTITY MODEL, the server's side.
//
// 2026-12-21, increment 4. Asks the small service on this machine
// (response_stages/entity_service.py) which stretches of a response are a
// person, a nickname, a place or an organisation, and takes them out.
//
// STRIP, DO NOT STOP (the author, 2026-12-19): what is found is taken out
// and the rest goes on, exactly as in stage 1, and with stage 1's labels:
// "[person]", "[place]" (render() and LABELS in response_checks.js).
//
// ORDINARY WORDS ARE LEFT ALONE (added the same day, after the first
// measurement). The models mark generic nouns as people and places:
// "funeral", "students", "villages", "sister", "kitchen". On the test set one
// model took out 78 such stretches against 32 real ones, and how sure it said
// it was did not tell the two apart. So a marked stretch counts only if at
// least one of its words is
//   (i)  not an ordinary English word (not in the dictionary: "dazza",
//        "siobhan", "todmorden"), or
//   (ii) written with a capital where no sentence begins ("my friend Rose",
//        "Big Tone"), or
//   (iii) a lone capital initial other than I or A ("J. P.").
// For an address or a contact detail a digit also counts ("14 Tanner Row").
// What this gives up: a name that is an ordinary word, typed without a
// capital ("will and grace both loved it", "the fox and grapes"). Stage 1's
// lists and the later stages are the nets for those.
// The dictionary is two lists read together: the `word-list` package
// (MIT licence, 274,000 English words with their plurals and British
// spellings, no proper names) and the one that comes with the Mac
// (/usr/share/dict/web2, Webster's Second, 1934, out of copyright; on its
// own it lacks "box" and "neighbour"). If neither can be read, nothing is
// left alone: the stage takes out more, not less.
//
// THE MODEL READS THE RESPONSE AS TYPED, NOT AS STAGE 1 LEFT IT (measured the
// same day). Given a surname already masked it no longer saw the first name
// beside it. So run() takes the text as typed, with stage 1's finds beside
// it, and adds what the model finds to what stage 1 found.
//
// FAIL CLOSED: if the service does not answer in time, answers with an
// error, or answers in a shape that is not understood, the verdict is "stop"
// with reason "stage_failed". Nothing goes on unread.
//
// This file never writes the text, or any part of it, to the console.
//
//   createEntityStage(opts) returns { run, health }
//     opts.url        where the service listens. Default http://127.0.0.1:8765
//     opts.model      which loaded model to ask: 'gliner', 'gliner2' or 'opf'.
//                     Left out: the service's first.
//     opts.threshold  how sure the model must be, between 0 and 1. Default 0.5.
//     opts.timeoutMs  how long to wait, in thousandths of a second. Default
//                     2000 (the design's limit for stages 1 and 2 together).
//     opts.fetch      a replacement for fetch, for tests.
//     opts.wordsFiles the dictionary files, one word to a line. Default: the
//                     two named above. Pass [] for none.
//     opts.ordinary   a ready Set of ordinary words in lower case, for tests
//                     (used in place of the file).
//     opts.wordReader the second opinion (word_reader.js), or left out. A
//                     single LOWER-CASE word the model marks as a person or
//                     nickname is put to it; a word it calls ordinary (a
//                     slip of spelling) is left in. The author, 2026-12-25.
//                     Without it, or when it gives no answer, the word goes.
//
//   run(text, allow, earlier) returns a promise of
//     { verdict, reason, finds, stripped, ms, ran_on, version }
//     text     the response as it reached stage 1 (after normalise(), with
//              nothing taken out: the model reads the text as typed).
//     earlier  stage 1's finds for the same text, [{ start, end, kind }], or
//              left out for none.
//     allow    the words BD's own texts contain, as something with
//              .has(word) and iteration (a Set), or null for none. A stretch
//              made only of those words is left alone, whatever its capitals,
//              so "zhuangzi" survives as well as "Zhuangzi".
//     verdict  'pass' (possibly with stretches taken out) or 'stop'.
//     reason   null, or 'stage_failed'.
//     finds    [{ start, end, kind, score }] in `text`, in order, not
//              overlapping: what the model found that stage 1 had not
//              already taken in full. kind is 'model_person', 'model_nickname',
//              'model_place', 'model_organisation', 'model_address',
//              'model_contact' or 'model_other'.
//     stripped `text` with every find, stage 1's and this stage's, replaced
//              by the mark. THIS is what goes on. Not the length of `text`.
//     ms       how long the model itself took.
//     ran_on   'local'.
//     version  this file's version and the model's name.
//     second   null, or the second opinion: { asked, left_in, ms, failed }
//              (how many words were put to the word reader and how many it
//              left in).
//
//   health() returns a promise of the list of loaded model names, or null if
//   the service cannot be reached.
'use strict';

const { render, ordinaryCap, firstName } = require('../response_checks.js');

const fs = require('fs');
const path = require('path');

const VERSION = '2026-12-25a';

// Ordinary words the 1934 dictionary does not have.
const MODERN = ['ok', 'okay', 'lol', 'online', 'internet', 'website', 'email', 'blog',
  'app', 'phone', 'mum', 'mom', 'dad', 'gran', 'nan', 'grandad', 'kids', 'guys', 'tv',
  'teenager', 'teenagers', 'insta', 'podcast', 'video', 'laptop', 'goalkeeper'];

const WORDS_FILES = [
  path.join(__dirname, '..', 'node_modules', 'word-list', 'words.txt'),
  '/usr/share/dict/web2',
];

// loadOrdinary(files): the LOWER-CASE entries of the dictionary files as one
// Set. Entries with a capital are proper names and are left out. Returns
// null if no file can be read.
function loadOrdinary(files) {
  const set = new Set(MODERN);
  let read = 0;
  files.forEach((file) => {
    let raw;
    try { raw = fs.readFileSync(file, 'utf8'); } catch (_) { return; }
    read++;
    raw.split('\n').forEach((w) => { w = w.trim(); if (w && w === w.toLowerCase()) set.add(w); });
  });
  return read ? set : null;
}

// isOrdinary(word, set): the word (lower case) or the word it is formed from
// is in the dictionary. The dictionary lists "village", not "villages".
function isOrdinary(w, set) {
  if (set.has(w)) return true;
  const tries = [];
  if (w.endsWith("'s")) tries.push(w.slice(0, -2));
  if (w.endsWith('ies')) tries.push(w.slice(0, -3) + 'y');
  if (w.endsWith('es')) tries.push(w.slice(0, -2));
  if (w.endsWith('s')) tries.push(w.slice(0, -1));
  if (w.endsWith('ed')) tries.push(w.slice(0, -2), w.slice(0, -1));
  if (w.endsWith('ing')) tries.push(w.slice(0, -3), w.slice(0, -3) + 'e');
  if (w.endsWith('ly')) tries.push(w.slice(0, -2));
  return tries.some((t) => t.length > 1 && set.has(t));
}

// startsSentence(text, at): nothing but spaces and quotation marks lies
// between position `at` and the start of the text, a line break, or a full
// stop, question mark, exclamation mark or colon.
function startsSentence(text, at) {
  let i = at - 1;
  while (i >= 0 && /[ \t"'\u2018\u2019\u201C\u201D(\-\u2013\u2014]/.test(text[i])) i--;
  return i < 0 || /[.!?:\n]/.test(text[i]);
}

// counts(text, start, end, label, ordinary): true when the marked stretch
// holds something that is not an ordinary word (rules i to iii above).
function counts(text, start, end, label, ordinary) {
  if (!ordinary) return true;
  const piece = text.slice(start, end);
  if ((label === 'address' || label === 'contact') && /\d/.test(piece)) return true;
  const re = /[A-Za-z\u00C0-\u024F]+(?:['\u2019][A-Za-z\u00C0-\u024F]+)*/g;
  let m;
  while ((m = re.exec(piece)) !== null) {
    const w = m[0].replace(/\u2019/g, "'");
    const low = w.toLowerCase();
    const capital = w[0] !== low[0];
    if (w.length === 1) { if (capital && w !== 'I' && w !== 'A') return true; continue; }
    if (!isOrdinary(low, ordinary)) return true;
    if (capital && !startsSentence(text, start + m.index)) return true;
  }
  return false;
}
const LABELS = ['person', 'nickname', 'place', 'organisation', 'address', 'contact', 'other'];

// The allow-list in lower case, built once for each Set it is given.
const LOWERED = new WeakMap();
function lowered(allow) {
  if (!allow || typeof allow !== 'object') return null;
  let low = LOWERED.get(allow);
  if (!low || low.size0 !== allow.size) {
    low = new Set();
    for (const w of allow) low.add(String(w).toLowerCase());
    low.size0 = allow.size;
    LOWERED.set(allow, low);
  }
  return low;
}

// The words of a stretch: runs of letters, apostrophes and hyphens inside.
function wordsOf(s) {
  return (s.match(/[A-Za-zÀ-ɏ]+(?:['’-][A-Za-zÀ-ɏ]+)*/g) || [])
    .map((w) => w.replace(/’/g, "'").replace(/'s$/i, '').toLowerCase());
}

// True when every word of the stretch is one of BD's own.
// Words the client screening always leaves in (its ORDINARY_CAPS: days,
// months, "Google") count as allowed here too, or this layer would take out
// what that one was told to keep.
function allAllowed(s, low) {
  const ws = wordsOf(s);
  return ws.length > 0 && ws.every((w) => (low && low.has(w)) || ordinaryCap(w));
}

function createEntityStage(opts) {
  const o = opts || {};
  const url = (o.url || 'http://127.0.0.1:8765').replace(/\/+$/, '');
  const timeoutMs = o.timeoutMs > 0 ? o.timeoutMs : 2000;
  const threshold = o.threshold > 0 && o.threshold < 1 ? o.threshold : 0.5;
  const doFetch = o.fetch || fetch;
  const version = VERSION + '/' + (o.model || 'default');
  const ordinary = o.ordinary || loadOrdinary(o.wordsFiles || WORDS_FILES);

  function failed() {
    return { verdict: 'stop', reason: 'stage_failed', finds: [], stripped: '',
             ms: 0, ran_on: 'local', version };
  }

  async function run(text, allow, earlier) {
    if (typeof text !== 'string' || !text) return failed();
    if (earlier !== undefined && earlier !== null && !Array.isArray(earlier)) return failed();
    const before = earlier || [];
    // Which characters stage 1 has already taken out.
    const taken = new Array(text.length).fill(false);
    for (const f of before) {
      if (!f || !Number.isInteger(f.start) || !Number.isInteger(f.end)) return failed();
      for (let i = Math.max(0, f.start); i < Math.min(text.length, f.end); i++) taken[i] = true;
    }
    let body;
    try {
      const res = await doFetch(url + '/spans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, model: o.model || undefined, threshold }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) return failed();
      body = await res.json();
    } catch (_) {
      return failed();
    }
    if (!body || !Array.isArray(body.spans)) return failed();

    const low = lowered(allow);
    const finds = [];
    let at = 0;
    for (const s of body.spans) {
      // The shape is checked span by span: one bad span fails the stage.
      if (!s || !Number.isInteger(s.start) || !Number.isInteger(s.end) ||
          s.start < at || s.end <= s.start || s.end > text.length ||
          !LABELS.includes(s.label)) return failed();
      at = s.end;
      const piece = text.slice(s.start, s.end);
      // Stage 1 already took all of it: no letter of it is still showing.
      let showing = false;
      for (let i = s.start; i < s.end; i++) if (!taken[i] && /[A-Za-z\u00C0-\u024F0-9]/.test(text[i])) { showing = true; break; }
      if (!showing) continue;
      if (allAllowed(piece, low)) continue;                                       // one of BD's own words
      if (!counts(text, s.start, s.end, s.label, ordinary)) continue;            // only ordinary words
      // A FIRST NAME ON ITS OWN STAYS, as in the client screening (the
      // author, 2026-12-22: only a name with a surname identifies). It goes
      // if a removed name stands right beside it ("Janet [name]").
      if ((s.label === 'person' || s.label === 'nickname') && /^[A-Za-z\u00C0-\u024F'\u2019]+$/.test(piece.trim()) &&
          firstName(piece.trim()) &&
          !/\[(?:name|person)\] $/.test(text.slice(0, s.start)) && !/^ \[(?:name|person)\]/.test(text.slice(s.end))) continue;
      finds.push({ start: s.start, end: s.end, kind: 'model_' + s.label,
                   score: typeof s.score === 'number' ? s.score : 0 });
    }

    // THE SECOND OPINION: a single lower-case word marked as a person or
    // nickname may be a slip of spelling. The word reader sees the response
    // with everything else already shown as labels.
    let second = null, kept = finds;
    const doubt = finds.filter((f) => (f.kind === 'model_person' || f.kind === 'model_nickname') &&
      /^[a-z\u00DF-\u00FF]{3,}$/.test(text.slice(f.start, f.end)));
    if (o.wordReader && doubt.length) {
      const others = before.concat(finds.filter((f) => !doubt.includes(f)));
      // Positions move when labels go in, so the reader is shown the text
      // with the others rendered and the doubted words standing as typed.
      const shown = render(text, others);
      let got;
      try { got = await o.wordReader.run(shown, doubt.map((f) => text.slice(f.start, f.end))); } catch (_) { got = null; }
      const okay = got && !got.failed && Array.isArray(got.ordinary) && got.ordinary.length === doubt.length;
      const leave = new Set(okay ? doubt.filter((_, i) => got.ordinary[i] === true) : []);
      kept = finds.filter((f) => !leave.has(f));
      second = { asked: doubt.length, left_in: leave.size, ms: (got && got.ms) || 0, failed: !okay };
    }

    // What goes on: every find so far, stage 1's and this stage's, as labels.
    const stripped = render(text, before.concat(kept));
    return { verdict: 'pass', reason: null, finds: kept, stripped,
             ms: Number.isInteger(body.ms) ? body.ms : 0, ran_on: 'local', version, second };
  }

  async function health() {
    try {
      const res = await doFetch(url + '/health', { signal: AbortSignal.timeout(timeoutMs) });
      const body = await res.json();
      return Array.isArray(body.models) ? body.models : null;
    } catch (_) {
      return null;
    }
  }

  return { run, health };
}

module.exports = { createEntityStage, counts, isOrdinary, startsSentence, lowered, allAllowed, VERSION };
