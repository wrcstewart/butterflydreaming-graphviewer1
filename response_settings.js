// The response system's settings: every switch, read in ONE place.
//
// 2026-12-19 (groundwork). Nothing uses these yet; the response box, sending
// and publishing arrive in later steps, each behind its switch below.
//
// WHERE THE PRIVATE FILE LIVES, AND WHY NOT HERE. The server serves this whole
// folder to the public, and a deny list is all that hides config.js. The
// response system's file will hold the key to the outside AI service, so it is
// kept OUTSIDE the folder, where no mistake in that list can publish it:
//
//     ~/BD_response_data/response_config.js      (or $BD_RESPONSE_CONFIG)
//
// response_config.example.js, beside this file, shows the names.
//
// FAIL CLOSED. No file, a file that will not load, or a known name holding the
// wrong kind of value all give the same result: everything off. A name this
// file does not know is ignored and reported BY NAME ONLY. No value from the
// private file is ever written to the log, because one of them is a key.
'use strict';

const os   = require('os');
const path = require('path');
const fs   = require('fs');

// `rewrite` says what produces the text BD publishes:
//   'off'       nothing is rewritten, so nothing can be published.
//   'stand_in'  TEST ONLY: a fixed line in front of the sender's own words
//               (response_stages/stand_in_rewrite.js). It publishes what was
//               typed, so it is honoured only for a send that carries the
//               curation code. Never for a reader.
// The outside service and the local model are added to this list when built.
const REWRITE_MODES = ['off', 'stand_in'];

const ALL_OFF = Object.freeze({
  responses: Object.freeze({
    box:         false,   // the response box under a text
    sending:     false,   // the server accepts a Send
    publishing:  false,   // an accepted response becomes a node
    suggestions: false,   // the suggestion form (a pointer, not the work)
    // While true, every switch above applies ONLY to a connection that
    // presents the curation code. It is how the author tries a step on the
    // live site before any reader sees it. On unless the file says false.
    curator_only: true,
  }),
  rewrite: 'off',
  // Times, in whole seconds. These are not switches, so "all off" leaves them
  // at their ordinary values.
  timing: Object.freeze({
    // THE REFLECTIVE PAUSE: how long the notice is on screen before its
    // confirm button can be pressed. 0 to 120. It is 0, no pause, by the
    // author's decision of 2026-12-19: the button sits at the END of the
    // notice, so reaching it is the pause. The mechanism is kept in case a
    // solicitor asks for a timed one.
    notice_pause_seconds: 0,
  }),
});

// The allowed range of each time, [least, most].
const TIMING_RANGE = { notice_pause_seconds: [0, 120] };

function privateFilePath() {
  return process.env.BD_RESPONSE_CONFIG ||
         path.join(os.homedir(), 'BD_response_data', 'response_config.js');
}

// Returns { settings, source, problems }.
//   settings  frozen, shaped exactly like ALL_OFF.
//   source    'defaults' (no file), 'file', or 'failed' (file present, unusable).
//   problems  short strings naming what was wrong. Names only, never values.
function loadResponseSettings(filePath) {
  const file = filePath || privateFilePath();
  if (!fs.existsSync(file)) {
    return { settings: ALL_OFF, source: 'defaults', problems: [] };
  }

  let raw;
  try {
    delete require.cache[require.resolve(file)];
    raw = require(file);
  } catch (err) {
    return { settings: ALL_OFF, source: 'failed',
             problems: ['the file would not load (' + (err && err.name || 'error') + ')'] };
  }
  if (!raw || typeof raw !== 'object') {
    return { settings: ALL_OFF, source: 'failed', problems: ['the file exports no settings'] };
  }

  const problems = [];
  let bad = false;

  Object.keys(raw).forEach((k) => {
    if (!(k in ALL_OFF)) problems.push('unknown name ignored: ' + k);
  });

  const responses = Object.assign({}, ALL_OFF.responses);
  if ('responses' in raw) {
    if (!raw.responses || typeof raw.responses !== 'object') {
      bad = true; problems.push('responses must be a group of switches');
    } else {
      Object.keys(raw.responses).forEach((k) => {
        if (!(k in ALL_OFF.responses)) { problems.push('unknown name ignored: responses.' + k); return; }
        if (typeof raw.responses[k] !== 'boolean') {
          bad = true; problems.push('responses.' + k + ' must be true or false');
          return;
        }
        responses[k] = raw.responses[k];
      });
    }
  }

  let rewrite = ALL_OFF.rewrite;
  if ('rewrite' in raw) {
    if (REWRITE_MODES.indexOf(raw.rewrite) === -1) {
      bad = true; problems.push('rewrite must be one of: ' + REWRITE_MODES.join(', '));
    } else {
      rewrite = raw.rewrite;
    }
  }

  const timing = Object.assign({}, ALL_OFF.timing);
  if ('timing' in raw) {
    if (!raw.timing || typeof raw.timing !== 'object') {
      bad = true; problems.push('timing must be a group of times');
    } else {
      Object.keys(raw.timing).forEach((k) => {
        if (!(k in ALL_OFF.timing)) { problems.push('unknown name ignored: timing.' + k); return; }
        const v = raw.timing[k], range = TIMING_RANGE[k];
        if (!Number.isInteger(v) || v < range[0] || v > range[1]) {
          bad = true;
          problems.push('timing.' + k + ' must be a whole number from ' + range[0] + ' to ' + range[1]);
          return;
        }
        timing[k] = v;
      });
    }
  }

  // A SWITCH THAT NEEDS ANOTHER. Publishing with nothing to rewrite, or with
  // sending off, cannot mean anything, so it is treated as a mistake in the
  // file and not quietly accepted.
  if (!bad && responses.publishing && !responses.sending) {
    bad = true; problems.push('publishing is on but sending is off');
  }
  if (!bad && responses.publishing && rewrite === 'off') {
    bad = true; problems.push('publishing is on but rewrite is off');
  }

  if (bad) return { settings: ALL_OFF, source: 'failed', problems };
  return {
    settings: Object.freeze({ responses: Object.freeze(responses), rewrite,
                              timing: Object.freeze(timing) }),
    source: 'file',
    problems,
  };
}

// One line for the server log. Switches only.
function describeResponseSettings(loaded) {
  const s = loaded.settings;
  const r = s.responses;
  return 'box=' + r.box + ' sending=' + r.sending + ' publishing=' + r.publishing +
         ' suggestions=' + r.suggestions + ' curator_only=' + r.curator_only +
         ' rewrite=' + s.rewrite +
         ' pause=' + s.timing.notice_pause_seconds + 's' +
         ' (from ' + loaded.source + ')' +
         (loaded.problems.length ? ' PROBLEMS: ' + loaded.problems.join('; ') : '');
}

module.exports = { loadResponseSettings, describeResponseSettings, privateFilePath,
                   ALL_OFF, REWRITE_MODES };
