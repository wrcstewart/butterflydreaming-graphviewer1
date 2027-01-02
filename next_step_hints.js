// WHAT TO DO NEXT: two quiet flashes on every node (2027-01-01).
//
// The author: the interface "may seem too technical for some". The first
// trial was a box of words under the Back row; the author, the same day:
// the hint boxes "don't really work very well. Please take them away.
// Instead let's try a slow flash of the border of the suggested next node
// or button". Tried on ButterflyDreaming -> Arriving, then, at the author's
// word, "on every node".
//
// WHAT IT IS, on every node a reader opens:
//   1. THE HEADING. The name in the card's heading dims and comes back, once
//      a second for three seconds: here is the reading. (The author: "just
//      dim the text that is there as then it remains the same colour as the
//      node title text on the graph".)
//   2. WHAT TO PRESS NEXT. Once the text has had time to be read, the ring
//      of the suggested next node swells and thins, once every five
//      seconds, until the reader moves on, presses VIEW or starts a
//      response. Where the suggestion is a control (VIEW), its edge does the
//      same. A node with nothing to suggest gets the heading only.
// No words. Each node's suggestion is made TIMES times per browser.
//
// WHAT IS SUGGESTED. viewer.js works it out (window.BD_FLASH_NEXT):
//   - the node NEXT names below, for the first path (the author's script);
//   - else the authored thick arrow leaving the node, if there is one;
//   - else by the sort of node: at a cluster, its Gateways; at a gateway,
//     the title nodes; at a title, the first section; at a section, where
//     the dotted arrow leads.
// CONTROLS below names the nodes whose suggestion is a control, not a node.
// Names are as the graph has them: a renamed node needs its line changed.
//
// ROOT AT ARRIVAL. BD makes Root ready when the page opens and reports it as
// read (`primed` in the event). Nothing is done for that: the reader has not
// pressed anything yet.
//
// HOW IT MEETS THE REST OF BD:
//   bd:node-read        (document event, raised by viewer.js)
//                       { uuid, name, primed, kind, words }
//   window.BD_FLASH_NEXT({ name, kind, arrow })   viewer.js: start the slow flash
//                           on what is suggested; true if there was something.
//   window.BD_FLASH_STOP()       viewer.js: stop it.
//   .hint-flash  (style.css)     the same slow swell on a control's edge.
//   ?hints=1 in the address   forget what this browser has been shown, so
//                             every suggestion is made again (for looking).

// FOR THE TIME BEING (the author, 2027-01-01): every time, so it can be
// looked at. 1 = once per browser, which is what readers are meant to get.
const TIMES   = Infinity;   // how many times each suggestion is made, per browser
// WHEN IT STARTS (the author, 2027-01-01): "delay the onset of the first
// flash by a very approx estimate of the time taken to read the text in the
// node". viewer.js gives the number of words (`words` in the event); a
// reader is taken to manage 300 a minute. Never sooner than DELAY_S
// (a node with little or no text), never later than DELAY_MAX_S.
const DELAY_S      = 5;      // seconds after the node is opened, at the least
const S_PER_WORD   = 0.2;    // 300 words a minute (200 at first; the author: be sure it starts before the reader finishes)
const DELAY_MAX_S  = 180;
// FOR TESTING (the author, 2027-01-02: "make it so it starts after 5 seconds
// for testing purposes"). While this is a number, every suggestion starts
// that many seconds after the node is opened, whatever the length of its
// text. Set it to null to go back to the reading-time wait above.
const TEST_WAIT_S  = 5;

// The author's script for the first path: node -> the node to press next.
const NEXT = {
  'ButterflyDreaming': 'Arriving',
  'Arriving':          'Settling',
  'Settling':          'Settling Meditation',
  'Information':       'Aims',
  'Aims':              'Methods',
  'Methods':           'Transpersonal Experience',
};
// ON TRIAL (the author, 2027-01-02): the ring of the suggested node works
// "less well" than the heading, and the two "do not work well together ...
// try flashing the actual arrow to it. Try on Arriving to start with". At
// the nodes listed here the ARROW to the suggested node swells, not that
// node's ring.
const ARROWS = {
  'ButterflyDreaming': true,
};
// Node -> the id of the CONTROL to press next.
const CONTROLS = {
  'Settling Meditation': 'jump-to-ext-btn',      // VIEW
};

const SEEN_PREFIX = 'bd_hint_seen:';     // + the node's name or sort -> times shown
const state = { id: '', timer: null, pending: null, wait: 0, control: null };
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
  if (state.control) { state.control.classList.remove('hint-flash'); state.control = null; }
  if (typeof window.BD_FLASH_STOP === 'function') window.BD_FLASH_STOP();
}

// 2. WHAT TO PRESS NEXT. `d` is the event's detail; `key` what it is counted under.
const RETRIES = 20;
const RETRY_S = 3;
function begin(d, key, tries = 0) {
  state.timer = null;
  const b = document.body.classList;
  if (b.contains('response-open') || b.contains('view-active')) return;
  const name = String(d.name || '');
  let made = false;
  if (Object.prototype.hasOwnProperty.call(CONTROLS, name)) {
    const c = document.getElementById(CONTROLS[name]);
    if (c && c.getBoundingClientRect().width > 0) { c.classList.add('hint-flash'); state.control = c; made = true; }
  } else if (typeof window.BD_FLASH_NEXT === 'function') {
    const named = Object.prototype.hasOwnProperty.call(NEXT, name) ? NEXT[name] : '';
    const arrow = Object.prototype.hasOwnProperty.call(ARROWS, name);
    made = window.BD_FLASH_NEXT({ name: named, kind: d.kind || '', arrow });
    // The script's node is not on the screen: fall back to the arrows and the sort.
    if (!made && named) made = window.BD_FLASH_NEXT({ kind: d.kind || '' });
  }
  if (made) { countShown(key); return; }       // counted only when something flashed
  // Nothing to flash YET: the next nodes come on screen only once a
  // first-visit notice has been answered. Look again shortly, a few times.
  if (tries < RETRIES) {
    state.pending = () => begin(d, key, tries + 1);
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
  // Counted by name on the first path, else by the sort of node, else by name.
  const name = String(d.name || '');
  const scripted = Object.prototype.hasOwnProperty.call(NEXT, name) || Object.prototype.hasOwnProperty.call(CONTROLS, name);
  const key = scripted ? name : (d.kind ? 'kind:' + d.kind : name);
  if (timesShown(key) >= TIMES) return;
  const wait = (TEST_WAIT_S != null) ? TEST_WAIT_S
    : Math.min(DELAY_MAX_S, Math.max(DELAY_S, (Number(d.words) || 0) * S_PER_WORD));
  state.wait = wait;
  state.pending = () => begin(d, key);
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
