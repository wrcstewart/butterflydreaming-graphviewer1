// WHAT TO DO NEXT: two quiet flashes (2027-01-01, 02).
//
// The author: the interface "may seem too technical for some". The first
// trial was a box of words under the Back row ("don't really work very
// well. Please take them away"). Then the ring of the suggested node
// swelling: "less well" than the heading, and the two did "not work well
// together". Then the ARROW to the suggested node: "much better so remove
// all flashing borders and put in the flashing suggestion arrow on the
// earlier nodes ie up as far as Paths where there are too many choices to
// make an arrow sensible".
//
// WHAT IT IS:
//   1. THE HEADING, on every node a reader opens. The name in the card's
//      heading dims and comes back, once a second for three seconds: here
//      is the reading. (The author: "just dim the text that is there as
//      then it remains the same colour as the node title text on the
//      graph".)
//   2. THE ARROW, on the nodes of the first path only (the table NEXT).
//      Once the text has had time to be read, the arrow to the suggested
//      next node swells and thins, once every five seconds, until the
//      reader moves on, presses VIEW or starts a response.
// No words, and nothing flashes round a node or a control. Each arrow's
// suggestion is made TIMES times per browser.
//
// THE SCRIPT IS THE TABLE NEXT: a node's name, and the name of the node its
// arrow should point out, both as the graph has them. A renamed node needs
// its line changed. A node that is not in the table gets the heading only:
// from Paths on "there are too many choices to make an arrow sensible".
//
// ROOT AT ARRIVAL. BD makes Root ready when the page opens and reports it as
// read (`primed` in the event). Nothing is done for that: the reader has not
// pressed anything yet.
//
// HOW IT MEETS THE REST OF BD:
//   bd:node-read        (document event, raised by viewer.js)
//                       { uuid, name, primed, kind, words }
//   window.BD_FLASH_NEXT({ name })   viewer.js: start the slow flash of the
//                           arrow from the node being read to the node of
//                           that name; true if the arrow was there.
//   window.BD_FLASH_STOP()       viewer.js: stop it.
//   ?hints=1 in the address   forget what this browser has been shown, so
//                             every suggestion is made again (for looking).

// FOR THE TIME BEING (the author, 2027-01-01): every time, so it can be
// looked at. 1 = once per browser, which is what readers are meant to get.
const TIMES   = Infinity;   // how many times each suggestion is made, per browser
// WHEN THE ARROW STARTS (the author, 2027-01-01): "delay the onset of the
// first flash by a very approx estimate of the time taken to read the text
// in the node". viewer.js gives the number of words (`words` in the event);
// a reader is taken to manage 300 a minute. Never sooner than DELAY_S
// (a node with little or no text), never later than DELAY_MAX_S.
const DELAY_S      = 5;      // seconds after the node is opened, at the least
const S_PER_WORD   = 0.2;    // 300 words a minute (200 at first; the author: be sure it starts before the reader finishes)
const DELAY_MAX_S  = 180;
// FOR TESTING: a number here makes every arrow start that many seconds after
// the node is opened, whatever the length of its text (the author had it at
// 5 on 2027-01-02, then "revert the timing to the read estimate"). null =
// the reading-time wait above.
const TEST_WAIT_S  = null;

// The author's script: node -> the node its arrow points out.
const NEXT = {
  'ButterflyDreaming':   'Arriving',
  'Arriving':            'Settling',
  'Settling':            'Settling Meditation',
  'Settling Meditation': 'Paths',
  'Information':         'Aims',
  'Aims':                'Methods',
  'Methods':             'Transpersonal Experience',
};

const SEEN_PREFIX = 'bd_hint_seen:';     // + the node's name -> times shown
const state = { id: '', timer: null, pending: null, wait: 0 };
window.BD_HINT_WAIT_S = () => state.wait;      // for looking: the wait last chosen, in seconds
// For looking: make the suggestion that is waiting now, without the wait.
window.BD_HINT_NOW = () => { if (state.timer && state.pending) { clearTimeout(state.timer); state.pending(); } };

function timesShown(key) {
  try { return parseInt(localStorage.getItem(SEEN_PREFIX + key), 10) || 0; } catch (_) { return 0; }
}
function countShown(key) {
  try { localStorage.setItem(SEEN_PREFIX + key, String(timesShown(key) + 1)); } catch (_) { /* made again next time */ }
}
function forgetAll() {
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.indexOf(SEEN_PREFIX) === 0) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch (_) { /* nothing to forget */ }
}

// 1. THE HEADING.
const HEAD_FLASH_MS = 3000;      // three flashes of one second (the CSS says the same)
function flashHeading() {
  const head = document.querySelector('#current-stack .card .card-head');
  if (!head) return;
  head.classList.remove('head-flash');
  void head.offsetWidth;                       // so a second flash starts afresh
  head.classList.add('head-flash');
  setTimeout(() => head.classList.remove('head-flash'), HEAD_FLASH_MS + 200);
}

function stop() {
  clearTimeout(state.timer);
  state.timer = null;
  if (typeof window.BD_FLASH_STOP === 'function') window.BD_FLASH_STOP();
}

// 2. THE ARROW. `name` is the node being read.
const RETRIES = 20;
const RETRY_S = 3;
function begin(name, tries = 0) {
  state.timer = null;
  const b = document.body.classList;
  if (b.contains('response-open') || b.contains('view-active')) return;
  if (typeof window.BD_FLASH_NEXT !== 'function') return;
  if (window.BD_FLASH_NEXT({ name: NEXT[name] })) { countShown(name); return; }   // counted only when it flashed
  // No arrow YET: the next nodes come on screen only once a first-visit
  // notice has been answered. Look again shortly, a few times.
  if (tries < RETRIES) {
    state.pending = () => begin(name, tries + 1);
    state.timer = setTimeout(state.pending, RETRY_S * 1000);
  }
}

function onNodeRead(e) {
  const d = (e && e.detail) || {};
  if (d.primed) return;                                   // Root made ready at arrival
  const id = String(d.uuid || '');
  if (!id) { stop(); state.id = ''; return; }             // no node is being read
  if (id === state.id) return;                            // the same node again
  stop();
  state.id = id;
  setTimeout(flashHeading, 400);                          // once the card is up
  const name = String(d.name || '');
  if (!Object.prototype.hasOwnProperty.call(NEXT, name) || timesShown(name) >= TIMES) return;
  const wait = (TEST_WAIT_S != null) ? TEST_WAIT_S
    : Math.min(DELAY_MAX_S, Math.max(DELAY_S, (Number(d.words) || 0) * S_PER_WORD));
  state.wait = wait;
  state.pending = () => begin(name);
  state.timer = setTimeout(state.pending, wait * 1000);
}

function start() {
  if (/[?&]hints=1\b/.test(location.search)) forgetAll();
  document.addEventListener('bd:node-read', onNodeRead);
  // VIEW pressed or a response begun: the suggestion has had its turn.
  const view = document.getElementById('jump-to-ext-btn');
  if (view) view.addEventListener('click', stop);
  const respond = document.getElementById('respond-btn');
  if (respond) respond.addEventListener('click', stop);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
