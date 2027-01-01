// WHAT TO DO NEXT: the suggested next node flashes slowly (2027-01-01).
//
// The author: the interface "may seem too technical for some". The first
// trial was a box of words under the Back row; the author, the same day:
// the hint boxes "don't really work very well. Please take them away.
// Instead let's try a slow flash of the border of the suggested next node
// or button". The boxes are gone; this is the flash.
//
// WHAT IT IS. Once a reader has had time to read a node listed in NEXT, the
// ring of the node suggested for it swells and thins slowly, until the
// reader moves on (or presses VIEW, or starts a response). No words. Each
// suggestion is made TIMES times per browser and then no more.
//
// THE SCRIPT IS THE TABLE BELOW: a node's name, and the name of the node to
// press next, both as the graph has them. A node that is not in the table
// has no suggestion. ON TRIAL: only the first step, at the author's word
// ("you could try on the Arriving node from ButterflyDreaming first").
//
// ROOT AT ARRIVAL. BD makes Root ready when the page opens and reports it as
// read (`primed` in the event). Nothing is suggested for that: the reader
// has not pressed anything yet, and Arriving is not on the screen.
//
// HOW IT MEETS THE REST OF BD:
//   bd:node-read        (document event, raised by viewer.js)
//                       { uuid, name, primed, kind, words }
//   window.BD_FLASH_NODE(name)   viewer.js: start the slow flash on the
//                           visible node of that name; true if it found one.
//   window.BD_FLASH_STOP()       viewer.js: stop it.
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

const NEXT = {
  'ButterflyDreaming': 'Arriving',
};

const SEEN_PREFIX = 'bd_hint_seen:';     // + the node's name -> times shown
const state = { id: '', timer: null, wait: 0 };
window.BD_HINT_WAIT_S = () => state.wait;      // for looking: the wait last chosen, in seconds

function timesShown(name) {
  try { return parseInt(localStorage.getItem(SEEN_PREFIX + name), 10) || 0; } catch (_) { return 0; }
}
function countShown(name) {
  try { localStorage.setItem(SEEN_PREFIX + name, String(timesShown(name) + 1)); } catch (_) { /* made again next time */ }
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

// THE HEADING FIRST (the author, 2027-01-01: "to further guide the reader
// ... flash the headings in the Script Panels ... once per second for 5
// seconds"; then "3 seconds will do ... just dim the text that is there as
// then it remains the same colour as the node title text on the graph").
// When a node in the table is opened, the NAME in its card's heading dims and
// comes back (style.css, .head-flash), showing where the reading is; the ring
// of the next node follows once the text has had time to be read.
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

function begin(name) {
  state.timer = null;
  const b = document.body.classList;
  if (b.contains('response-open') || b.contains('view-active')) return;
  if (typeof window.BD_FLASH_NODE !== 'function') return;
  // Counted only when the node was there to flash.
  if (window.BD_FLASH_NODE(NEXT[name])) countShown(name);
}

function onNodeRead(e) {
  const d = (e && e.detail) || {};
  if (d.primed) return;                                   // Root made ready at arrival
  const id = String(d.uuid || '');
  if (id && id === state.id) return;                      // the same node again
  stop();
  state.id = id;
  const name = String(d.name || '');
  if (!Object.prototype.hasOwnProperty.call(NEXT, name) || timesShown(name) >= TIMES) return;
  setTimeout(flashHeading, 400);                          // once the card is up
  const wait = Math.min(DELAY_MAX_S, Math.max(DELAY_S, (Number(d.words) || 0) * S_PER_WORD));
  state.wait = wait;
  state.timer = setTimeout(() => begin(name), wait * 1000);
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
