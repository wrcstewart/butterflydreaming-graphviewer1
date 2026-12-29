// WHAT BECOMES OF A READER'S RESPONSE, decided from what the chain found.
//
// 2026-12-29. The chain (server.js responseChain) runs every part over one
// response and returns one object, the same one the trial page shows. This
// file reads that object and says what to do. Pure: no model, no database,
// no clock, so every rule here can be tested.
//
// FAIL CLOSED. A response is published only if EVERY part ran and passed:
// the safety check, both removers, a judge, and a rewording that came
// through its own checks. A part that is switched off, or that gave no
// usable answer, never counts as a pass.
//
//   decide(out) -> one of
//     { action: 'publish', reword }   reword: the entry of out.reword to
//                                     publish (a cloud model's first, else
//                                     the local one's)
//     { action: 'decline', reason }   it goes no further
//     { action: 'refer', reason }     it waits for the curator's decision
//     { action: 'hold', reason }      a part could not answer (a model not
//                                     running, the outside service not
//                                     reachable, the month's limit): it is
//                                     kept and tried again later
//   out  what responseChain returned: { media, stage1, safety, stage2,
//        stage3, model2: { local, cloud }, reword: [...] }.
'use strict';

function decide(out) {
  if (!out || typeof out !== 'object') return { action: 'hold', reason: 'no_result' };
  // Settings a table refused: the words may speak of a picture that would not be there.
  if (out.media && out.media.ok === false) return { action: 'decline', reason: 'settings_refused' };
  // Words a reader put inside an ABC tune (out.media.words; server.js
  // screenTuneWords). They must have been screened and passed, or the
  // response stops here: 'not_run' is only left standing when an earlier
  // part stopped the response, and that part's own answer is given below.
  // The same holds for a collage's changed words (out.media.text; server.js
  // rewordCollageText), which go through the whole chain themselves.
  const parts = [['tune_words', out.media && out.media.words], ['collage_text', out.media && out.media.text]].filter((x) => x[1]);
  for (const [name, t] of parts) {
    if (t.verdict === 'decline') return { action: 'decline', reason: name + '_' + (t.reason || 'declined') };
    if (t.verdict === 'refer') return { action: 'refer', reason: name + '_' + (t.reason || 'referred') };
    if (t.verdict === 'failed') return { action: 'hold', reason: name + '_failed' };
  }
  const unscreened = parts.find((x) => x[1].verdict !== 'pass');
  if (!out.stage1 || out.stage1.refuse) return { action: 'decline', reason: (out.stage1 && out.stage1.refuse) || 'checks' };
  if (!out.node_text) return { action: 'decline', reason: 'no_text' };

  // SERVER MODEL 1. Each part must have run and passed.
  const sc = out.safety;
  if (!sc) return { action: 'hold', reason: 'safety_not_run' };
  if (sc.verdict !== 'pass') {
    if (sc.reason === 'stage_failed') return { action: 'hold', reason: 'safety_failed' };
    return sc.tell_curator ? { action: 'refer', reason: 'safety_' + sc.reason } : { action: 'decline', reason: 'safety_' + sc.reason };
  }
  for (const [key, name] of [['stage2', 'small_remover'], ['stage3', 'large_remover']]) {
    const st = out[key];
    if (!st) return { action: 'hold', reason: name + '_not_run' };
    if (st.verdict !== 'pass') {
      return st.reason === 'stage_failed' ? { action: 'hold', reason: name + '_failed' }
                                          : { action: 'decline', reason: name + '_' + (st.reason || 'stop') };
    }
  }

  // MODEL 2, judging. The stricter answer wins when two judges ran.
  const m2 = out.model2 || {};
  const judged = [m2.local, m2.cloud].filter((j) => j && !j.not_run);
  if (!judged.length) return { action: 'hold', reason: 'judge_not_run' };
  const declined = judged.find((j) => j.outcome === 'decline');
  if (declined) return { action: 'decline', reason: 'judge_' + (declined.reason || 'declined') };
  const referred = judged.find((j) => j.outcome === 'refer' || j.tell_curator === true);
  if (referred) return { action: 'refer', reason: 'judge_' + (referred.reason || 'referred') };
  if (!judged.some((j) => j.outcome === 'pass')) return { action: 'hold', reason: 'judge_failed' };

  // MODEL 2, rewording. A cloud model's usable rewording first, else the local one's.
  const list = Array.isArray(out.reword) ? out.reword : [];
  const usable = list.filter((w) => w && w.outcome === 'reworded' && typeof w.text === 'string' && w.text.trim());
  const pick = usable.find((w) => w.where === 'cloud') || usable[0];
  if (pick && unscreened) return { action: 'hold', reason: unscreened[0] + '_not_screened' };
  if (pick) return { action: 'publish', reword: pick };
  // None usable. A model that answered and whose answer was turned down on
  // its content is a matter for the curator; one that did not answer is a
  // reason to try again later.
  const ran = list.filter((w) => w && !w.not_run);
  if (ran.some((w) => w.outcome === 'failed' && w.reason === 'nothing_left')) return { action: 'decline', reason: 'reword_nothing_left' };
  if (ran.some((w) => w.outcome === 'failed' && w.reason !== 'stage_failed' && w.reason !== 'check_failed')) {
    return { action: 'refer', reason: 'reword_' + ran.find((w) => w.reason !== 'stage_failed' && w.reason !== 'check_failed').reason };
  }
  return { action: 'hold', reason: ran.length ? 'reword_failed' : 'reword_not_run' };
}

module.exports = { decide };
