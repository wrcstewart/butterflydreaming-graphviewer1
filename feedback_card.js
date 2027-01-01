// THE FEEDBACK CARD (2027-01-01).
//
// The author: "it would be useful if there was a way for users to send me
// feedback or suggestions about the site ... the weakest point is the
// interface which is probably too forbidding ... I'd like to know if that's
// the case."
//
// WHAT IT IS. A small card that asks one question, ONCE per browser, after a
// reader has opened a few texts: "Finding your way around?" with three
// answers. One tap sends the answer. The card then offers a box for a line
// of words, which is optional. It can be closed at any point.
//
// FEEDBACK IS NOT A RESPONSE. A response is added to the work and is public.
// Feedback is a private note to the author: nothing is published. So it has
// its own card and its own name, and is never sent through RESPOND.
//
// ANONYMOUS. The answer is a number in a day's count on the server. Words
// are stripped of names and personal details HERE, by the same checks as a
// response (response_checks.js), before they leave the device, and again on
// the server by server model 1 before the author sees them.
//
// WHAT THE SERVER IS TOLD (see server.js, "HOW FAR A SESSION GOT"):
//   { type: 'used', what: 'view' | 'respond' }   VIEW or RESPOND was pressed
//   { type: 'feedback', ease }                   the answer tapped
//   { type: 'feedback', ease, text }             the words, stripped
// and the server answers the last with { type: 'feedback_result', code }.
//
// HOW IT MEETS THE REST OF BD. The same seams as response_box.js:
//   bd:node-read                (document event)  a text was opened
//   window.BD_READER_SOCKET()   the live connection, or null
//   window.BD_RESPONSE_CHECKS   the cheap checks
//   /api/response-allowed       BD's own capitalised words, left in
// It also adds a small FEEDBACK button to the bottom row of the screen,
// beside COPY LINK, which opens the card at any time (the author,
// 2027-01-01: RESPOND and feedback are kept apart). The response sheet
// carries one line pointing to that button, and no way in of its own.
//
//   window.BD_FEEDBACK_OPEN()   open the card now.
//   ?feedback=1 in the address  show the card at once, for looking at it.
//
// NEVER LOG THE WORDS: the page's console is forwarded to the server's log.

const CHECKS = window.BD_RESPONSE_CHECKS;

const DONE_KEY   = 'bd_feedback_done';   // this browser has answered or closed the card
const OPENS_TO_ASK = 4;                  // different texts opened before the card is offered
const ASK_DELAY_MS = 3500;               // after the text that made it four
const MAX_CHARS  = 500;

const TEXT = {
  kind:      'Anonymous feedback',
  question:  'Finding your way around?',
  easy:      'Easy',
  some:      'Some trouble',
  lost:      'Lost',
  thanks:    'Thank you.',
  more:      'Anything that would help?',
  optional:  'Optional',
  removed:   'Names and personal details are removed.',
  send:      'Send anonymous feedback',
  close:     'Close',
  sent:      'Sent. Thank you.',
  failed:    'It could not be sent. Try again later.',
  button:    'Feedback',
  button_title: 'Send anonymous feedback about the site',
  in_respond: 'For feedback about the site itself, use FEEDBACK at the foot of the screen.',
};

const state = { ease: null, allow: null, seen: new Set(), timer: null, used: {}, closeTimer: null };
let els = null;

function el(tag, attrs, text) {
  const e = document.createElement(tag);
  if (attrs) Object.keys(attrs).forEach((k) => e.setAttribute(k, attrs[k]));
  if (text != null) e.textContent = text;
  return e;
}

function socket() {
  try { return window.BD_READER_SOCKET ? window.BD_READER_SOCKET() : null; }
  catch (_) { return null; }
}
function tell(m) {
  const ws = socket();
  if (!ws) return false;
  try { ws.emit('msg', m); return true; } catch (_) { return false; }
}

function isDone() { try { return localStorage.getItem(DONE_KEY) === '1'; } catch (_) { return false; } }
function setDone() { try { localStorage.setItem(DONE_KEY, '1'); } catch (_) { /* asked again next visit */ } }

// The curator is not asked: the card is for readers.
function curating() {
  const f = document.getElementById('dev-code');
  return !!(f && f.value.trim());
}

function build() {
  const card = el('div', { id: 'feedback-card', hidden: '', role: 'dialog', 'aria-label': TEXT.kind });
  const head = el('div', { class: 'fc-head' });
  const kind = el('span', { class: 'fc-kind' }, TEXT.kind);
  const close = el('button', { type: 'button', class: 'fc-close' }, TEXT.close);
  head.append(kind, close);

  // First face: the question and its three answers.
  const ask = el('div', { class: 'fc-ask' });
  ask.appendChild(el('p', { class: 'fc-question' }, TEXT.question));
  const answers = el('div', { class: 'fc-answers' });
  const buttons = {};
  ['easy', 'some', 'lost'].forEach((k) => {
    buttons[k] = el('button', { type: 'button', class: 'fc-answer', 'data-ease': k }, TEXT[k]);
    answers.appendChild(buttons[k]);
  });
  ask.appendChild(answers);

  // Second face: a line of words, if the reader has any.
  const more = el('div', { class: 'fc-more', hidden: '' });
  const thanks = el('p', { class: 'fc-question' });
  const box = el('textarea', { id: 'feedback-text', rows: '3', maxlength: String(MAX_CHARS),
    spellcheck: 'true', autocomplete: 'off', autocapitalize: 'sentences',
    placeholder: TEXT.optional, 'aria-label': TEXT.more });
  const note = el('p', { class: 'fc-note' }, TEXT.removed);
  const send = el('button', { type: 'button', class: 'fc-send', disabled: '' }, TEXT.send);
  const status = el('p', { class: 'fc-status', 'aria-live': 'polite' });
  more.append(thanks, box, note, send, status);

  card.append(head, ask, more);
  document.body.appendChild(card);
  els = { card, close, ask, more, thanks, box, send, status, buttons };

  close.addEventListener('click', closeCard);
  Object.keys(buttons).forEach((k) => buttons[k].addEventListener('click', () => onAnswer(k)));
  box.addEventListener('input', () => { els.send.disabled = !box.value.trim(); els.status.textContent = ''; });
  send.addEventListener('click', onSend);
}

function openCard() {
  if (!els) return;
  clearTimeout(state.closeTimer);
  state.ease = null;
  els.ask.hidden = false;
  els.more.hidden = true;
  els.box.value = '';
  els.send.disabled = true;
  els.status.textContent = '';
  els.card.hidden = false;
  loadAllow();
}

function closeCard() {
  if (!els) return;
  clearTimeout(state.closeTimer);
  els.card.hidden = true;
  setDone();
}

function onAnswer(k) {
  state.ease = k;
  tell({ type: 'feedback', ease: k });
  setDone();
  els.ask.hidden = true;
  els.thanks.textContent = TEXT.thanks + ' ' + TEXT.more;
  els.more.hidden = false;
}

function loadAllow() {
  if (state.allow || loadAllow.asked) return;
  loadAllow.asked = true;
  fetch('/api/response-allowed')
    .then((r) => (r.ok ? r.json() : { words: [] }))
    .then((j) => { state.allow = new Set(Array.isArray(j.words) ? j.words : []); })
    .catch(() => { state.allow = new Set(); });
}

// The words as they may leave the device: names and personal details taken
// out by the checks. If the checks are missing or refuse the text outright,
// nothing is sent.
function strippedWords() {
  if (!CHECKS) return null;
  const r = CHECKS.check(CHECKS.normalise(els.box.value), state.allow || new Set(), { minChars: 0 });
  if (!r || r.refuse || typeof r.stripped !== 'string' || !r.stripped.trim()) return null;
  return r.stripped;
}

function onSend() {
  const words = strippedWords();
  if (!words || !tell({ type: 'feedback', ease: state.ease, text: words })) {
    els.status.textContent = TEXT.failed;
    return;
  }
  els.send.disabled = true;
  els.box.value = '';
  els.status.textContent = TEXT.sent;
  state.closeTimer = setTimeout(closeCard, 2500);
}

// ── When the card is offered ───────────────────────────────────────────────

function onNodeRead(e) {
  const uuid = e && e.detail && e.detail.uuid;
  if (typeof uuid !== 'string' || !uuid) return;
  state.seen.add(uuid.toLowerCase());
  if (state.seen.size < OPENS_TO_ASK || state.timer || isDone() || curating()) return;
  state.timer = setTimeout(offer, ASK_DELAY_MS);
}

// Not over a response being written, and not over VIEW: try at the next text.
function offer() {
  state.timer = null;
  if (isDone() || curating() || !els.card.hidden) return;
  // A hint about what to press next comes first (next_step_hints.js).
  if (typeof window.BD_HINT_BUSY === 'function' && window.BD_HINT_BUSY()) return;
  const b = document.body.classList;
  if (b.contains('response-open') || b.contains('view-active')) return;
  openCard();
}

// ── VIEW and RESPOND pressed: a number in the day's count ──────────────────

function watchButton(id, what) {
  const b = document.getElementById(id);
  if (!b) return;
  b.addEventListener('click', () => {
    if (state.used[what]) return;
    if (tell({ type: 'used', what })) state.used[what] = true;
  });
}

// ── The FEEDBACK button in the bottom row, and the line in the response sheet ──

function addButton() {
  if (document.getElementById('feedback-btn')) return;
  const b = el('button', { type: 'button', id: 'feedback-btn', title: TEXT.button_title }, TEXT.button);
  b.addEventListener('click', () => (els.card.hidden ? openCard() : closeCard()));
  document.body.appendChild(b);
}

function addRespondLine() {
  const compose = document.querySelector('#response-sheet .rs-compose');
  if (!compose || compose.querySelector('.rs-feedback-note')) return;
  compose.appendChild(el('p', { class: 'rs-feedback-note' }, TEXT.in_respond));
}

function start() {
  build();
  window.BD_FEEDBACK_OPEN = openCard;
  document.addEventListener('bd:node-read', onNodeRead);
  watchButton('jump-to-ext-btn', 'view');
  watchButton('respond-btn', 'respond');
  addButton();
  addRespondLine();
  if (/[?&]feedback=1\b/.test(location.search)) openCard();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
