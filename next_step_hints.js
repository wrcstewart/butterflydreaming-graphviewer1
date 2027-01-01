// WHAT TO DO NEXT: the hand-holding hints (2027-01-01).
//
// The author: the interface "may seem too technical for some"; so "the first
// n times (default 1) and after t seconds (default 5) a user clicks a node a
// box pops up telling them what sort of thing to do next".
//
// WHAT IT IS. A small box at the foot of the screen, shown a few seconds
// after a reader opens one of the nodes listed in HINTS, saying what to press
// next. Under it, in smaller type on every box: the two places help is to be
// found (Information, How do I?), which open when pressed, and a small GO
// BACK button. Each node's hint is shown TIMES times per browser and then no
// more. It goes when the reader moves on, presses VIEW, or closes it.
//
// THE SCRIPT IS THE TABLE BELOW: a node's name, and the line shown for it.
// Names of controls are in CAPITALS; names of nodes are as the graph has
// them. A node that is not in the table has no hint. An entry may be a
// line alone, or { line, also, where }: `also` replaces the usual two
// places named in the smaller type, and `where` is a few words after them.
//
// WHERE THE BOX IS. Directly under the Back row, over the top edge of the
// graph. Not at the foot of the screen: there it covered the very nodes a
// hint names (measured on a phone in the Methods view, 2027-01-01).
//
// ROOT AT ARRIVAL. BD makes Root ready when the page opens and reports it as
// read (`primed` in the event). Nothing is shown for that: the reader has
// not pressed anything yet, and Arriving is not on the screen.
//
// HOW IT MEETS THE REST OF BD:
//   bd:node-read        (document event, raised by viewer.js) { uuid, name }
//   bd:open-node-named  (document event, raised HERE)         { name }
//                       ask viewer.js to open the node of that name.
//   #back-btn           GO BACK presses BD's own BACK.
//   window.BD_HINT_BUSY()   true while a hint is showing or about to: the
//                           feedback card waits for it (feedback_card.js).
//   ?hints=1 in the address   forget what this browser has been shown, so
//                             every hint shows again (for looking at them).

const TIMES   = 1;      // how many times each node's hint is shown, per browser
const DELAY_S = 5;      // seconds after the node is opened

const HINTS = {
  'ButterflyDreaming':   'Press Arriving to continue.',
  'Arriving':            'Press either Settling or Paths.',
  'Settling':            'Press Settling Meditation.',
  'Settling Meditation': 'Press VIEW.',
  'Information':         'Press Aims or one of the other round nodes.',
  'Aims':                'After reading the Aims, press Methods.',
  'Methods':             { line: 'Press Transpersonal Experience, or any other Method that takes your interest.',
                           also: ['Aims', 'Information'] },
};
// BY SORT OF NODE (the author, 2027-01-01): "once the user has selected a
// path they can probably manage until they click a Cluster - at that point
// they need help". These go by what the node IS (viewer.js says, as `kind`
// in the event), since there are hundreds of them. Each is shown TIMES times
// per browser for the sort, not for each node. In the table they are keyed
// 'kind:...', which no node's name can be.
HINTS['kind:cluster'] = 'Press a Gateway to seek a text.';
HINTS['kind:gateway'] = 'Press a title node. These are the octagons with the title of a work.';
HINTS['kind:title']   = 'Press a section number to begin reading.';
HINTS['kind:section'] = 'Read the text, then follow the dotted arrow and press the next number.';
const lineOf = (name) => (typeof HINTS[name] === 'string' ? HINTS[name] : (HINTS[name] || {}).line);
// The table's key for a node: its own name if the script has a line for it,
// else its sort.
function keyFor(detail) {
  const name = String((detail && detail.name) || '');
  if (name && name.indexOf('kind:') !== 0 && lineOf(name)) return name;
  const kind = String((detail && detail.kind) || '');
  return (kind && lineOf('kind:' + kind)) ? 'kind:' + kind : name;
}
// On every box, in smaller type: where help is. Pressing one opens it.
const ALSO = ['Information', 'How do I?'];
const TEXT = { or: 'Or:', back: 'Go back', close: 'Close' };

const SEEN_PREFIX = 'bd_hint_seen:';     // + the node's name -> times shown
const state = { name: null, id: '', timer: null };
let els = null;

function el(tag, attrs, text) {
  const e = document.createElement(tag);
  if (attrs) Object.keys(attrs).forEach((k) => e.setAttribute(k, attrs[k]));
  if (text != null) e.textContent = text;
  return e;
}

function timesShown(name) {
  try { return parseInt(localStorage.getItem(SEEN_PREFIX + name), 10) || 0; } catch (_) { return 0; }
}
function countShown(name) {
  try { localStorage.setItem(SEEN_PREFIX + name, String(timesShown(name) + 1)); } catch (_) { /* shown again next time */ }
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

function build() {
  const box = el('div', { id: 'next-hint', hidden: '', role: 'status', 'aria-live': 'polite' });
  const line = el('p', { class: 'nh-line' });
  const close = el('button', { type: 'button', class: 'nh-close', 'aria-label': TEXT.close }, '×');
  const foot = el('div', { class: 'nh-foot' });
  const also = el('span', { class: 'nh-also' });
  const back = el('button', { type: 'button', class: 'nh-back' }, TEXT.back);
  foot.append(also, back);
  box.append(close, line, foot);
  document.body.appendChild(box);
  els = { box, line, also, back };

  close.addEventListener('click', hide);
  back.addEventListener('click', () => {
    hide();
    const b = document.getElementById('back-btn');
    if (b) b.click();
  });
}

function hide() {
  clearTimeout(state.timer);
  state.timer = null;
  if (els) els.box.hidden = true;
}

function show(name) {
  state.timer = null;
  if (state.name !== name || !lineOf(name)) return;
  const b = document.body.classList;
  // Not over a response being written, VIEW, or the feedback card.
  if (b.contains('response-open') || b.contains('view-active')) return;
  const card = document.getElementById('feedback-card');
  if (card && !card.hidden) return;

  const own = (typeof HINTS[name] === 'object') ? HINTS[name] : {};
  els.line.textContent = lineOf(name);
  els.also.replaceChildren(document.createTextNode(TEXT.or + ' '));
  (own.also || ALSO).filter((n) => n !== name).forEach((n, i) => {   // (a sort's key is never one of these)
    if (i) els.also.appendChild(document.createTextNode(' · '));
    const a = el('button', { type: 'button', class: 'nh-link' }, n);
    a.addEventListener('click', () => {
      hide();
      document.dispatchEvent(new CustomEvent('bd:open-node-named', { detail: { name: n } }));
    });
    els.also.appendChild(a);
  });
  if (own.where) els.also.appendChild(document.createTextNode(', ' + own.where));
  // GO BACK only where BD's own BACK can be pressed.
  const bk = document.getElementById('back-btn');
  // BD dims BACK (opacity 0.2) when there is nowhere to go back to.
  els.back.hidden = !bk || bk.disabled || bk.hidden || bk.offsetParent === null ||
                    parseFloat(getComputedStyle(bk).opacity) < 0.5;
  els.box.hidden = false;
  place();
  countShown(name);
}

// Directly under the Back row.
function place() {
  if (!els || els.box.hidden) return;
  const bk = document.getElementById('back-btn');
  const row = bk && bk.parentElement;
  if (!row) return;
  els.box.style.top = Math.round(row.getBoundingClientRect().bottom + 6) + 'px';
}

function onNodeRead(e) {
  if (e && e.detail && e.detail.primed) return;             // Root made ready at arrival
  const name = keyFor(e && e.detail);
  // The same NODE again (by address: two sections share one key, and moving
  // from one to the next is moving on).
  const id = String((e && e.detail && e.detail.uuid) || '');
  if (id && id === state.id && (state.timer || (els && !els.box.hidden))) return;
  hide();
  state.id = id;
  state.name = name || null;
  if (!name || !lineOf(name) || timesShown(name) >= TIMES) return;
  state.timer = setTimeout(() => show(name), DELAY_S * 1000);
}

function start() {
  if (/[?&]hints=1\b/.test(location.search)) forgetAll();
  build();
  window.BD_HINT_BUSY = () => !!state.timer || !els.box.hidden;
  document.addEventListener('bd:node-read', onNodeRead);
  window.addEventListener('resize', place);
  // VIEW pressed: the hint has done its work.
  const view = document.getElementById('jump-to-ext-btn');
  if (view) view.addEventListener('click', hide);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
