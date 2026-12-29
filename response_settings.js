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
//   'chain'     the whole chain decides (2026-12-29): server model 1, model 2's
//               judging and rewording, as chosen in `stages`. A response
//               that passes every part is published at once.
const REWRITE_MODES = ['off', 'stand_in', 'chain'];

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
    // INCREMENT 3 ONLY: how long an accepted response waits before it is
    // dropped. Nothing reads the queue yet, so at 0 it is dropped at once.
    // Raise it to try by hand the limits on what is waiting (five per text,
    // no duplicates). 0 to 600.
    queue_hold_seconds: 0,
  }),
  // THE LIMITS ON SENDING (design A4). Numbers, not switches, so "all off"
  // leaves them at the brief's values. The length limits are not here: they
  // are in response_messages.js, beside the words that state them.
  limits: Object.freeze({
    min_seconds_on_node:  60,    // a text must be open this long before a Send is taken
    per_session:          3,     // sends per visit (per connection, on the server)
    per_network_per_day:  6,     // sends from one network address in a day
    system_per_hour:      60,    // sends from everyone, in an hour
    system_per_day:       500,   // and in a day
    pending_per_node:     5,     // responses waiting on one text
    // PUBLISHING (increment 8).
    per_branch_per_day:   10,    // new nodes on one branch (a text and all that answers it) in a day
    // The most responses one hub holds (2026-12-24; it was `hub_threshold`,
    // the most hanging directly, before every response hung under a hub).
    // 99 is two digits on the hub's label. A full hub gets a second beside it.
    hub_max:              99,
    // true: a send with the curation code skips the minimum time and the
    // three counting limits above, so the author can try the stripping over
    // and over. false: the author is limited like any reader.
    curator_exempt:       false,
  }),
  // WHAT IS KEPT OF A RESPONSE (the author, 2026-12-21). This replaces the
  // brief's "BD does not keep a reader's original words". His reasoning: a
  // response as accepted has had identifying details stripped and is released
  // as CC0, so BD may keep it, privately; and what was declined, with what
  // decided it, is "potentially very valuable information".
  //   - Only the STRIPPED text is ever kept. The words as typed are not.
  //   - It goes to a file of its own beside the decision records, outside
  //     the served folder, the database and the backups (server.js).
  //   - Off unless the private file says so, like every switch here.
  keep: Object.freeze({
    responses: false,   // keep the stripped text of a response once it is decided
    declined:  true,    // ... including one that was not published (needs `responses`)
    days:      0,       // delete a kept response after this many days; 0 = no limit
  }),
  // REFERRALS (increment 7, 2026-12-21).
  refer: Object.freeze({
    // TEST ONLY: every send that carries the curation code is REFERRED to
    // the referral page and not published, so the page can be tried before
    // the stages that would refer a response exist. Never applies to a
    // reader. It goes when those stages are built.
    curator_sends: false,
  }),
  // EMAIL TO THE CURATOR when a response is referred (response_mail.js). The
  // message holds no response text. `pass` is an app password from the mail
  // provider: it is a secret and is never logged; neither are the addresses.
  mail: Object.freeze({
    enabled: false,
    host:    '',        // the provider's sending server, e.g. smtp.mail.yahoo.com
    port:    465,
    user:    '',        // the account that sends
    pass:    '',        // its app password
    to:      '',        // where the notice goes
  }),
  // THE LOCAL LAYERS (increment 4, 2026-12-21). Each stage has its own
  // switch: 'off', or 'trial'. In trial a stage can be tried on the trial
  // page (/response-trial, curator only) and decides nothing about any
  // response. There is no 'on' yet: nothing that acts on a real response
  // has been built, so the word is refused here.
  stages: Object.freeze({
    entity_model:     'off',     // stage 2, the small entity model
    entity_name:      'gliner',  // which one the entity service is asked for
    entity_threshold: 0.5,       // how sure it must be, above 0 and below 1
    local_model:      'off',     // stage 3, the large local model
    local_name:       '',        // its Ollama name, e.g. gpt-oss-safeguard:20b
    // 2026-12-23. The author's names: SERVER MODEL 1 is the safety check and
    // the two removers above; MODEL 2 is the editing model, on this machine
    // or on the outside service. Both of model 2's can be in trial at once,
    // so the trial page can show them side by side.
    name_judge:         'off',   // server model 1's name reader: puts back names of public knowledge
    name_judge_name:    '',      // its Ollama name
    name_judge_think:   true,
    safety_check:       'off',   // server model 1's safety check, read before the removers
    safety_name:        '',      // its Ollama name, e.g. qwen4:35b-a3b
    safety_think:       true,    // true: the model reasons before it answers
    model2_local:       'off',   // model 2's judging step on a local model
    model2_local_name:  '',      // its Ollama name
    model2_local_think: true,
    model2_cloud:       'off',   // model 2's judging step on the outside service
    model2_cloud_name:  '',      // the service's name for the model, e.g. claude-haiku-5-5
    // MODEL 2'S REWORDING STEP (increment 6). In trial it can be tried on up
    // to three models side by side: one local, two of the outside service's.
    // A name left empty is not tried.
    reword:             'off',
    reword_local_name:  '',      // an Ollama name
    reword_local_think: true,
    // true: the local model is the FALLBACK. It rewords only when no cloud
    // model gave a usable rewording (not asked, no key, the month's limit
    // reached, or its answer failed). false: it always runs beside them.
    reword_local_fallback: false,
    reword_cloud_a:     '',      // e.g. claude-sonnet-5-5
    reword_cloud_b:     '',      // e.g. claude-opus-5-5
    // THE GOLD STANDARD: the service's most capable model, to compare the
    // others against. Asked only when the trial page's box is ticked.
    reword_cloud_gold:  '',      // e.g. claude-fable-5-2
    // THE SECOND READER of every cloud rewording (the reading that looks
    // for anything out of place in an account). One model for all of them,
    // so each rewording is judged by the same reader. Empty: the cloud
    // judge's model (model2_cloud_name), as before 2026-12-28.
    reword_check_name:  '',      // e.g. claude-sonnet-5-6
  }),
  // WHAT THE OUTSIDE SERVICE MAY COST (response_stages/spend_limit.js). The
  // server stops calling it when this many US dollars have been spent in a
  // calendar month. 0: it is never called.
  spend: Object.freeze({
    cloud_monthly_dollars: 0,
  }),
});

const STAGE_MODES = ['off', 'trial'];
// Which of the stage settings are a switch, a true-or-false, or a model's
// name. Each switch needs the name beside it.
const STAGE_SWITCHES = { entity_model: null, local_model: 'local_name', safety_check: 'safety_name',
                         name_judge: 'name_judge_name',
                         model2_local: 'model2_local_name', model2_cloud: 'model2_cloud_name', reword: null };
const STAGE_BOOLEANS = ['safety_think', 'model2_local_think', 'name_judge_think', 'reword_local_think', 'reword_local_fallback'];
const SPEND_RANGE = [0, 1000];
// The outside service's models the server knows the price of. One it cannot
// price it cannot count the cost of, so it is refused.
const CLOUD_NAMES = Object.keys(require('./response_stages/model2_judge').PRICES);
const ENTITY_NAMES = ['gliner', 'gliner2', 'opf'];

// The allowed range of each number, [least, most].
const TIMING_RANGE = { notice_pause_seconds: [0, 120], queue_hold_seconds: [0, 600] };
const KEEP_DAYS_RANGE = [0, 36500];
const LIMITS_RANGE = {
  min_seconds_on_node: [0, 3600], per_session: [1, 100], per_network_per_day: [1, 1000],
  system_per_hour: [1, 100000], system_per_day: [1, 1000000], pending_per_node: [1, 1000],
  per_branch_per_day: [1, 10000], hub_max: [1, 99],
};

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

  // The limits: whole numbers in range, and one true-or-false.
  const limits = Object.assign({}, ALL_OFF.limits);
  if ('limits' in raw) {
    if (!raw.limits || typeof raw.limits !== 'object') {
      bad = true; problems.push('limits must be a group of numbers');
    } else {
      Object.keys(raw.limits).forEach((k) => {
        if (!(k in ALL_OFF.limits)) { problems.push('unknown name ignored: limits.' + k); return; }
        const v = raw.limits[k];
        if (k === 'curator_exempt') {
          if (typeof v !== 'boolean') { bad = true; problems.push('limits.' + k + ' must be true or false'); return; }
          limits[k] = v; return;
        }
        const range = LIMITS_RANGE[k];
        if (!Number.isInteger(v) || v < range[0] || v > range[1]) {
          bad = true;
          problems.push('limits.' + k + ' must be a whole number from ' + range[0] + ' to ' + range[1]);
          return;
        }
        limits[k] = v;
      });
    }
  }

  // The group `strip` (first letter or not) went on 2026-12-22, when a
  // stripped stretch became one fixed mark. A file that still has it is not
  // an error: it is named and ignored.
  if ('strip' in raw) problems.push('unknown name ignored: strip (a stripped stretch is always the same mark now)');

  const keep = Object.assign({}, ALL_OFF.keep);
  if ('keep' in raw) {
    if (!raw.keep || typeof raw.keep !== 'object') {
      bad = true; problems.push('keep must be a group of settings');
    } else {
      Object.keys(raw.keep).forEach((k) => {
        if (!(k in ALL_OFF.keep)) { problems.push('unknown name ignored: keep.' + k); return; }
        const v = raw.keep[k];
        if (k === 'days') {
          if (!Number.isInteger(v) || v < KEEP_DAYS_RANGE[0] || v > KEEP_DAYS_RANGE[1]) {
            bad = true;
            problems.push('keep.days must be a whole number from ' + KEEP_DAYS_RANGE[0] + ' to ' + KEEP_DAYS_RANGE[1]);
            return;
          }
          keep[k] = v; return;
        }
        if (typeof v !== 'boolean') { bad = true; problems.push('keep.' + k + ' must be true or false'); return; }
        keep[k] = v;
      });
    }
  }

  const refer = Object.assign({}, ALL_OFF.refer);
  if ('refer' in raw) {
    if (!raw.refer || typeof raw.refer !== 'object') {
      bad = true; problems.push('refer must be a group of switches');
    } else {
      Object.keys(raw.refer).forEach((k) => {
        if (!(k in ALL_OFF.refer)) { problems.push('unknown name ignored: refer.' + k); return; }
        if (typeof raw.refer[k] !== 'boolean') { bad = true; problems.push('refer.' + k + ' must be true or false'); return; }
        refer[k] = raw.refer[k];
      });
    }
  }

  // Names only in any problem: `pass` is a secret and the rest are addresses.
  const mail = Object.assign({}, ALL_OFF.mail);
  if ('mail' in raw) {
    if (!raw.mail || typeof raw.mail !== 'object') {
      bad = true; problems.push('mail must be a group of settings');
    } else {
      Object.keys(raw.mail).forEach((k) => {
        if (!(k in ALL_OFF.mail)) { problems.push('unknown name ignored: mail.' + k); return; }
        const v = raw.mail[k];
        if (k === 'enabled') {
          if (typeof v !== 'boolean') { bad = true; problems.push('mail.enabled must be true or false'); return; }
        } else if (k === 'port') {
          if (!Number.isInteger(v) || v < 1 || v > 65535) { bad = true; problems.push('mail.port must be a port number'); return; }
        } else if (typeof v !== 'string' || v.length > 300 || /[\r\n]/.test(v)) {
          bad = true; problems.push('mail.' + k + ' must be one line of text'); return;
        }
        mail[k] = v;
      });
      if (!bad && mail.enabled && !(mail.host && mail.user && mail.pass && mail.to)) {
        bad = true; problems.push('mail is on but host, user, pass or to is empty');
      }
    }
  }

  const stages = Object.assign({}, ALL_OFF.stages);
  if ('stages' in raw) {
    if (!raw.stages || typeof raw.stages !== 'object') {
      bad = true; problems.push('stages must be a group of settings');
    } else {
      Object.keys(raw.stages).forEach((k) => {
        if (!(k in ALL_OFF.stages)) { problems.push('unknown name ignored: stages.' + k); return; }
        const v = raw.stages[k];
        if (k in STAGE_SWITCHES) {
          if (STAGE_MODES.indexOf(v) === -1) { bad = true; problems.push('stages.' + k + ' must be one of: ' + STAGE_MODES.join(', ')); return; }
        } else if (k === 'entity_name') {
          if (ENTITY_NAMES.indexOf(v) === -1) { bad = true; problems.push('stages.entity_name must be one of: ' + ENTITY_NAMES.join(', ')); return; }
        } else if (k === 'entity_threshold') {
          if (typeof v !== 'number' || !(v > 0 && v < 1)) { bad = true; problems.push('stages.entity_threshold must be a number above 0 and below 1'); return; }
        } else if (STAGE_BOOLEANS.indexOf(k) !== -1) {
          if (typeof v !== 'boolean') { bad = true; problems.push('stages.' + k + ' must be true or false'); return; }
        } else if (typeof v !== 'string' || v.length > 100 || !/^[A-Za-z0-9._:\/-]*$/.test(v)) {
          bad = true; problems.push('stages.' + k + ' must be a model name'); return;
        }
        stages[k] = v;
      });
      Object.keys(STAGE_SWITCHES).forEach((k) => {
        const name = STAGE_SWITCHES[k];
        if (!bad && name && stages[k] !== 'off' && !stages[name]) {
          bad = true; problems.push('stages.' + k + ' is not off but stages.' + name + ' is empty');
        }
      });
      if (!bad && stages.model2_cloud !== 'off' && CLOUD_NAMES.indexOf(stages.model2_cloud_name) === -1) {
        bad = true; problems.push('stages.model2_cloud_name must be one of: ' + CLOUD_NAMES.join(', '));
      }
      ['reword_cloud_a', 'reword_cloud_b', 'reword_cloud_gold', 'reword_check_name'].forEach((k) => {
        if (!bad && stages[k] && CLOUD_NAMES.indexOf(stages[k]) === -1) {
          bad = true; problems.push('stages.' + k + ' must be empty or one of: ' + CLOUD_NAMES.join(', '));
        }
      });
      if (!bad && stages.reword !== 'off' && !(stages.reword_local_name || stages.reword_cloud_a || stages.reword_cloud_b || stages.reword_cloud_gold)) {
        bad = true; problems.push('stages.reword is not off but no model is named for it');
      }
    }
  }

  const spend = Object.assign({}, ALL_OFF.spend);
  if ('spend' in raw) {
    if (!raw.spend || typeof raw.spend !== 'object') {
      bad = true; problems.push('spend must be a group of settings');
    } else {
      Object.keys(raw.spend).forEach((k) => {
        if (!(k in ALL_OFF.spend)) { problems.push('unknown name ignored: spend.' + k); return; }
        const v = raw.spend[k];
        if (typeof v !== 'number' || !(v >= SPEND_RANGE[0] && v <= SPEND_RANGE[1])) {
          bad = true; problems.push('spend.' + k + ' must be a number from ' + SPEND_RANGE[0] + ' to ' + SPEND_RANGE[1]);
          return;
        }
        spend[k] = v;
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
                              timing: Object.freeze(timing),
                              limits: Object.freeze(limits),
                              keep:   Object.freeze(keep),
                              refer:  Object.freeze(refer),
                              mail:   Object.freeze(mail),
                              stages: Object.freeze(stages),
                              spend:  Object.freeze(spend) }),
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
         ' min_on_node=' + s.limits.min_seconds_on_node + 's' +
         ' curator_exempt=' + s.limits.curator_exempt +
         ' hub_max=' + s.limits.hub_max +
         ' keep=' + (s.keep.responses ? (s.keep.declined ? 'all' : 'published') +
                     (s.keep.days ? '/' + s.keep.days + 'd' : '') : 'no') +
         ' refer_curator_sends=' + s.refer.curator_sends +
         ' mail=' + (s.mail.enabled ? 'on' : 'off') +
         ' entity_model=' + s.stages.entity_model +
         (s.stages.entity_model !== 'off' ? '(' + s.stages.entity_name + '@' + s.stages.entity_threshold + ')' : '') +
         ' local_model=' + s.stages.local_model +
         (s.stages.local_model !== 'off' ? '(' + s.stages.local_name + ')' : '') +
         ' name_judge=' + s.stages.name_judge +
         (s.stages.name_judge !== 'off' ? '(' + s.stages.name_judge_name + (s.stages.name_judge_think ? '+think' : '') + ')' : '') +
         ' safety_check=' + s.stages.safety_check +
         (s.stages.safety_check !== 'off' ? '(' + s.stages.safety_name + (s.stages.safety_think ? '+think' : '') + ')' : '') +
         ' model2_local=' + s.stages.model2_local +
         (s.stages.model2_local !== 'off' ? '(' + s.stages.model2_local_name + (s.stages.model2_local_think ? '+think' : '') + ')' : '') +
         ' model2_cloud=' + s.stages.model2_cloud +
         (s.stages.model2_cloud !== 'off' ? '(' + s.stages.model2_cloud_name + ')' : '') +
         ' reword=' + s.stages.reword +
         (s.stages.reword !== 'off' ? '(' + [s.stages.reword_local_name, s.stages.reword_cloud_a, s.stages.reword_cloud_b, s.stages.reword_cloud_gold].filter(Boolean).join(',') + ')' : '') +
         ' cloud_monthly_dollars=' + s.spend.cloud_monthly_dollars +
         ' (from ' + loaded.source + ')' +
         (loaded.problems.length ? ' PROBLEMS: ' + loaded.problems.join('; ') : '');
}

module.exports = { loadResponseSettings, describeResponseSettings, privateFilePath,
                   ALL_OFF, REWRITE_MODES, STAGE_MODES, ENTITY_NAMES, CLOUD_NAMES };
