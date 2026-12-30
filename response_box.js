// THE RESPONSE BOX (increment 1, 2026-12-19).
//
// A reader writes a response to the text in front of them. This file is the
// box, its drafts, (increment 2) the notice shown when Send is pressed, and
// (increment 3, 2026-12-20) the sending itself: the cheap checks run here as
// the reader types and show what will be taken out, and agreeing to the
// notice sends the response to the server, which answers with a message code.
//
// HOW IT MEETS THE REST OF BD. It knows nothing of viewer.js's insides and
// viewer.js knows nothing of it. Four seams, all listed here:
//   bd:node-read   (document event, raised by viewer.js)  { uuid, name }
//                  the node now being read; uuid is null when there is none.
//   bd:open-node   (document event, raised HERE)          { uuid }
//                  ask viewer.js to open a node, for the drafts list.
//   window.BD_READER_SOCKET()   the live connection, or null.
//   window.BD_RESPONSE_MESSAGES every word shown (response_messages.js).
//   window.BD_SR                the cards' speech recognition engine, for the
//                               window's own microphone; bd:sr-state reports
//                               its state. The audio is transcribed in the
//                               browser and never leaves the device.
//   window.BD_TOP_CARD_TEXT()   the text of the card being looked at, for
//                               "Bring in from card".
//
// THE EXISTING EDITING TOOLS STAY WHERE THEY ARE (the author, 2026-12-19). A
// reader may compose in a card with New, the copy arrows and the microphone,
// or carry a passage over from another node, and then bring it in here. This
// window is only ever the place a response is sent FROM.
//
// WHERE THE BOX IS. A "Respond" button sits at the left of the Back row. It
// opens a sheet directly under the text pane, over the Back row and the top
// of the graph, so the text stays readable above while writing and a phone's
// keyboard covers the graph and not the box.
//
// WHAT THE SERVER IS TOLD. `node_opened` with the node's uuid (and the
// curation code when one is entered, for `curator_only`); the reply,
// `node_info`, says whether this node has a box at all. And, only when the
// reader has pressed Send and agreed to the notice, `response_send` with the
// node, the words and an empty list of settings; the reply, `response_result`,
// is a message code. NOTHING TYPED HERE LEAVES THE DEVICE BEFORE THAT.
//
//   window.BD_RESPONSE_CHECKS   the cheap checks (response_checks.js), the
//                               same file the server runs.
//   /api/response-allowed       the capitalised words in BD's own texts,
//                               which the checks leave in.
//
// NEVER LOG THE TEXT. The page's console is forwarded to the server's log, so
// no line in this file writes a draft, or any part of one, to the console.
// Lengths and node ids only.

const MSG = window.BD_RESPONSE_MESSAGES;
const CHECKS = window.BD_RESPONSE_CHECKS;

const DRAFT_PREFIX = 'bd_response_draft:';   // + the node's uuid
const SAVE_DELAY_MS = 400;                   // "a moment after each keystroke"
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_AT_END = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s*$/i;

// ── Drafts: this browser's own storage, one per node ───────────────────────
//
// A draft is { text, name, at }: the words, the node's name when it was
// written (for the list; the node may be renamed later), and the time saved.
// Every call is guarded: storage can be absent or refuse to write (some
// private windows, a full disk), and the box must still work for typing.

function storageOk() {
  try {
    const k = 'bd_response_probe';
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    return true;
  } catch (_) { return false; }
}

function readDraft(uuid) {
  try {
    const raw = localStorage.getItem(DRAFT_PREFIX + uuid);
    if (!raw) return null;
    const d = JSON.parse(raw);
    return (d && typeof d.text === 'string') ? d : null;
  } catch (_) { return null; }
}

// Returns true when the draft is stored (or, being empty, removed).
function writeDraft(uuid, text, name) {
  try {
    if (!text.trim()) { localStorage.removeItem(DRAFT_PREFIX + uuid); return true; }
    localStorage.setItem(DRAFT_PREFIX + uuid,
      JSON.stringify({ text, name: name || '', at: Date.now() }));
    return true;
  } catch (_) { return false; }
}

function deleteDraft(uuid) {
  try { localStorage.removeItem(DRAFT_PREFIX + uuid); } catch (_) {}
}

// Every draft on this device, newest first: [{ uuid, name, at, length }].
function listDrafts() {
  const out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(DRAFT_PREFIX)) continue;
      const uuid = k.slice(DRAFT_PREFIX.length);
      if (!UUID.test(uuid)) continue;
      const d = readDraft(uuid);
      if (d) out.push({ uuid, name: d.name || 'a text', at: d.at || 0, length: d.text.length });
    }
  } catch (_) { /* no list is not an error worth showing */ }
  return out.sort((a, b) => b.at - a.at);
}

// ── State ──────────────────────────────────────────────────────────────────

const state = {
  node:      null,     // { uuid, name } being read, or null
  info:      null,     // the server's node_info for state.node, or null
  open:      false,    // is the sheet showing
  canStore:  storageOk(),
  saveTimer: null,
  infoAt:    0,        // when the server first answered about state.node (ms)
  allow:     null,     // the allow-list, a Set, once fetched (empty if it failed)
  sending:   null,     // { node, timer } while a send awaits its answer
  sent:      null,     // uuid of the node a response was just RECEIVED for; the
                       // window then closed, and opens again onto that answer
                       // until another node is read or new words are typed
};

let els = null;        // the DOM, built once in build()

// ── The DOM ────────────────────────────────────────────────────────────────

function el(tag, attrs, text) {
  const e = document.createElement(tag);
  if (attrs) Object.keys(attrs).forEach((k) => e.setAttribute(k, attrs[k]));
  if (text != null) e.textContent = text;
  return e;
}

function build() {
  const btn = document.getElementById('respond-btn');
  if (!btn) return false;
  btn.textContent = MSG.LABELS.open_button;

  const sheet = el('div', { id: 'response-sheet', hidden: '' });

  const head = el('div', { class: 'rs-head' });
  const title = el('span', { class: 'rs-title' });
  const close = el('button', { type: 'button', class: 'rs-close' }, MSG.LABELS.close);
  head.append(title, close);

  const guidance = el('p', { class: 'rs-guidance' }, MSG.GUIDANCE);
  const terms = el('p', { class: 'rs-guidance rs-terms' }, MSG.GUIDANCE_TERMS);

  // A TEXTAREA, so a paste is plain text by nature: there is no rich content
  // for it to carry. 16px in the stylesheet, or iOS zooms the page on focus.
  const box = el('textarea', {
    id: 'response-text', rows: '4', spellcheck: 'true',
    autocomplete: 'off', autocapitalize: 'sentences',
    placeholder: MSG.LABELS.placeholder,
    'aria-label': MSG.LABELS.placeholder,
  });

  // The tools: speak into the box, or bring words in from a card.
  const tools = el('div', { class: 'rs-tools' });
  const mic = el('button', { type: 'button', class: 'rs-mic' });
  const bring = el('button', { type: 'button', class: 'rs-bring',
    title: MSG.LABELS.bring_title }, MSG.LABELS.bring);
  tools.append(mic, bring);

  const row = el('div', { class: 'rs-row' });
  const send = el('button', { type: 'button', class: 'rs-send' }, MSG.LABELS.send);
  const count = el('span', { class: 'rs-count' });
  row.append(send, count);
  // Why Send is inactive, while it is (the minimum time with the text).
  const wait = el('p', { class: 'rs-wait', hidden: '' });

  const status = el('p', { class: 'rs-status', 'aria-live': 'polite' });
  // What the checks found, and the response as it will be sent (increment 3).
  const finds = el('div', { class: 'rs-finds', hidden: '' });
  // The server's answer to a send.
  const result = el('div', { class: 'rs-result', hidden: '', 'aria-live': 'polite' });

  const drafts = el('details', { class: 'rs-drafts' });
  const draftsSum = el('summary');
  const draftsList = el('ul');
  drafts.append(draftsSum, draftsList);

  // Two faces of the one sheet: writing, and the notice shown on Send.
  const compose = el('div', { class: 'rs-compose' });
  compose.append(guidance, terms, tools, box, row, wait, status, result, finds, drafts);

  const notice = el('div', { class: 'rs-notice', hidden: '' });
  notice.appendChild(el('h3', null, MSG.NOTICE_HEADING));
  MSG.NOTICE.forEach((para) => notice.appendChild(el('p', null, para)));
  // After the conditions: how long it takes, and whether the picture goes too.
  notice.appendChild(el('p', { class: 'rs-notice-timing' }, MSG.SEND_TIMING));
  const noticeMedia = el('p', { class: 'rs-notice-media', hidden: '' });
  notice.appendChild(noticeMedia);
  // THE CURATOR ONLY (2026-12-29): his send goes the way a reader's does
  // and is published at once, unless this is ticked; ticked, it goes to the
  // trial page as it did before.
  const asReaderLabel = el('label', { class: 'rs-as-reader', hidden: '' });
  const asReader = el('input', { type: 'checkbox' });
  asReaderLabel.append(asReader, document.createTextNode(' ' + MSG.LABELS.to_trial));
  notice.appendChild(asReaderLabel);
  const noticeWait = el('p', { class: 'rs-notice-wait', 'aria-live': 'polite' });
  const noticeRow = el('div', { class: 'rs-row' });
  const confirm = el('button', { type: 'button', class: 'rs-send', disabled: '' },
    MSG.LABELS.notice_confirm);
  const back = el('button', { type: 'button' }, MSG.LABELS.notice_back);
  noticeRow.append(confirm, back);
  // AT THE END OF THE NOTICE, and not pinned in view (the author, 2026-12-19):
  // the button says "I am happy with the conditions above", so it belongs
  // below the conditions, where a reader arrives by reading down to it. Close,
  // at the top of the sheet, is the way out that needs no scrolling.
  const noticeFoot = el('div', { class: 'rs-notice-foot' });
  noticeFoot.append(noticeWait, noticeRow);
  notice.appendChild(noticeFoot);

  sheet.append(head, compose, notice);
  document.body.appendChild(sheet);

  els = { btn, sheet, title, close, box, send, count, status, drafts, draftsSum, draftsList,
          mic, bring, compose, notice, noticeWait, confirm, back, finds, result, wait,
          noticeMedia, asReader, asReaderLabel };
  return true;
}

// ── Painting ───────────────────────────────────────────────────────────────

// The sheet sits directly under the text pane and is as wide as it.
function place() {
  if (!state.open) return;
  const pane = document.getElementById('current-panel');
  if (!pane) return;
  const r = pane.getBoundingClientRect();
  const narrow = window.innerWidth < 700;
  els.sheet.style.top   = Math.round(r.bottom) + 'px';
  els.sheet.style.left  = (narrow ? 0 : Math.round(r.left)) + 'px';
  els.sheet.style.width = (narrow ? window.innerWidth : Math.round(r.width)) + 'px';
  els.sheet.style.maxHeight = Math.max(160, window.innerHeight - Math.round(r.bottom) - 4) + 'px';
}

function setStatus(text, strong) {
  els.status.textContent = text || '';
  els.status.classList.toggle('strong', !!strong);
}

// The counter says the length and, when it is out of range, which way. The
// words carry it; nothing depends on colour.
function paintCount() {
  const n = els.box.value.trim().length;
  let t = n + ' / ' + MSG.MAX_CHARS;
  if (n > 0 && n < MSG.MIN_CHARS) t += '  (at least ' + MSG.MIN_CHARS + ')';
  if (n > MSG.MAX_CHARS) t += '  (too long)';
  els.count.textContent = t;
  els.count.classList.toggle('out', (n > 0 && n < MSG.MIN_CHARS) || n > MSG.MAX_CHARS);
}

function paintDrafts() {
  const list = listDrafts();
  els.draftsSum.textContent = MSG.LABELS.drafts_heading + ' (' + list.length + ')';
  els.draftsList.replaceChildren();
  if (!list.length) {
    els.draftsList.appendChild(el('li', { class: 'rs-none' }, MSG.LABELS.drafts_none));
    return;
  }
  list.forEach((d) => {
    const li = el('li');
    const here = state.node && state.node.uuid === d.uuid;
    const name = el('span', { class: 'rs-draft-name' },
      d.name + (here ? '  (this text)' : '') + '  ·  ' + d.length + ' characters');
    li.appendChild(name);
    if (!here) {
      const open = el('button', { type: 'button' }, MSG.LABELS.draft_open);
      open.addEventListener('click', () => {
        document.dispatchEvent(new CustomEvent('bd:open-node', { detail: { uuid: d.uuid } }));
      });
      li.appendChild(open);
    }
    const del = el('button', { type: 'button' }, MSG.LABELS.draft_delete);
    del.addEventListener('click', () => {
      deleteDraft(d.uuid);
      if (here) { els.box.value = ''; paintCount(); setStatus(MSG.LABELS.draft_empty); }
      paintDrafts();
      paintButton();
    });
    li.appendChild(del);
    els.draftsList.appendChild(li);
  });
}

// The Respond button shows only where the server says there is a box, and
// says so when a draft is waiting here.
// 2026-12-30 (the author) — and only once the node has been open for the time
// the server asks: "It is the Response button that should not appear - the
// user should not be forced to wait once they are started on the process of
// responding". So the wait is spent reading, before RESPOND exists, and SEND
// is ready as soon as the box opens. A box already open is never closed by
// this (the wait only runs down).
let buttonTimer = null;
function paintButton() {
  clearTimeout(buttonTimer);
  const box = !!(state.node && state.info && state.info.box);
  const left = box ? waitLeft() : 0;
  if (box && left > 0) buttonTimer = setTimeout(paintButton, Math.ceil(left * 1000) + 50);
  const show = box && !(left > 0);
  els.btn.hidden = !show;
  document.body.classList.toggle('response-box-on', show);
  if (!show) { if (state.open) closeSheet(); return; }
  const has = !!readDraft(state.node.uuid);
  const sent = !has && state.sent === state.node.uuid;
  els.btn.textContent = MSG.LABELS.open_button + (has ? ' •' : sent ? ' ✓' : '');
  els.btn.title = has  ? 'You have a draft response to this text'
                : sent ? 'Your response was sent. Press to see the message.'
                       : 'Write a response to this text';
}

// ── Opening, closing, saving ───────────────────────────────────────────────

function loadDraftIntoBox() {
  const d = state.node ? readDraft(state.node.uuid) : null;
  els.box.value = d ? d.text : '';
  els.title.textContent = MSG.LABELS.heading + ' ' + (state.node ? state.node.name : '');
  paintCount();
  // A response just sent from this node: the window closed on it, and opens
  // again onto the server's answer.
  if (!(state.node && state.sent === state.node.uuid)) clearResult();
  paintFinds();
  paintSendReady();
  if (!state.canStore) setStatus(MSG.LABELS.draft_unsaved, true);
  else setStatus(d ? MSG.LABELS.draft_saved : MSG.LABELS.draft_empty);
}

function openSheet() {
  if (!state.node) return;
  state.open = true;
  loadAllow();
  loadDraftIntoBox();
  paintDrafts();
  els.sheet.hidden = false;
  paintMic();
  document.body.classList.add('response-open');
  place();
}

function closeSheet() {
  saveNow();
  hideNotice();
  state.open = false;
  els.sheet.hidden = true;
  document.body.classList.remove('response-open');
  paintButton();
}

function saveNow() {
  if (state.saveTimer) { clearTimeout(state.saveTimer); state.saveTimer = null; }
  if (!state.open || !state.node) return;
  const ok = state.canStore && writeDraft(state.node.uuid, els.box.value, state.node.name);
  if (!ok) { setStatus(MSG.LABELS.draft_unsaved, true); return; }
  setStatus(els.box.value.trim() ? MSG.LABELS.draft_saved : MSG.LABELS.draft_empty);
  paintDrafts();
}

function saveSoon() {
  if (state.saveTimer) clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(saveNow, SAVE_DELAY_MS);
}

// ── Talking to the server ──────────────────────────────────────────────────

const listening = new WeakSet();   // sockets that already have our listener

function socket() {
  try { return window.BD_READER_SOCKET ? window.BD_READER_SOCKET() : null; }
  catch (_) { return null; }
}

function curationCode() {
  const f = document.getElementById('dev-code');
  return f && f.value.trim() ? f.value.trim() : undefined;
}

function tellServer() {
  if (!state.node || !state.node.uuid) return;
  const ws = socket();
  if (!ws) return;
  if (!listening.has(ws)) {
    listening.add(ws);
    ws.on('msg', onServerMessage);
    // A reconnect is a new connection to the server, which has forgotten what
    // this page was reading.
    ws.on('connect', tellServer);
  }
  const m = { type: 'node_opened', node: state.node.uuid };
  const code = curationCode();
  if (code) m.code = code;
  try { ws.emit('msg', m); } catch (_) { /* no box is the safe result */ }
}

function onServerMessage(m) {
  if (!m) return;
  if (m.type === 'response_result') { onResult(m); return; }
  if (m.type !== 'node_info') return;
  // An answer about a node the reader has since left is not about this one.
  if (!state.node || m.node !== state.node.uuid) return;
  const num = (v, d) => (Number.isInteger(v) && v >= 0 ? v : d);
  state.info = { box: m.box === true, sending: m.sending === true, pause: m.pause,
                 wait: num(m.wait, 60), perVisit: num(m.per_visit, 3) };
  // The minimum time runs from the FIRST answer about this node: asking
  // again (the curation code changed, a reconnect) does not restart it, here
  // or on the server.
  if (!state.infoAt) state.infoAt = Date.now();
  paintButton();
  if (state.open) { paintSendReady(); paintFinds(); }
}

// ── A node was opened ──────────────────────────────────────────────────────

function onNodeRead(e) {
  const d = (e && e.detail) || {};
  const uuid = (typeof d.uuid === 'string' && UUID.test(d.uuid)) ? d.uuid.toLowerCase() : null;
  if (state.node && uuid === state.node.uuid) return;   // the same node again
  saveNow();                                            // the draft we are leaving
  state.node = uuid ? { uuid, name: String(d.name || '') } : null;
  state.sent = null;                                    // the answer was for the node we left
  state.info = null;                                    // unknown until the server answers
  state.infoAt = 0;
  if (state.sending) {                                  // its answer is no longer for this node
    clearTimeout(state.sending.timer);
    state.sending = null;
    els.confirm.textContent = MSG.LABELS.notice_confirm;
  }
  hideNotice();                                         // a notice is for one node
  if (state.open) {
    if (state.node) { loadDraftIntoBox(); paintDrafts(); }
    else closeSheet();
  }
  paintButton();
  tellServerSoon();
}

// Opening a node by a link records Root as a step first and then the node, a
// few milliseconds apart. Only the node the reader ends up on is worth asking
// about, so the question waits for the opens to settle.
let tellTimer = null;
function tellServerSoon() {
  clearTimeout(tellTimer);
  tellTimer = setTimeout(tellServer, 300);
}

// ── Putting words into the box ─────────────────────────────────────────────

// Words that arrive from a card or the clipboard may carry BD's own markup.
// A response is plain prose, so it is taken down to the words:
//   lines beginning %%bd_      directives and the node's header lines: dropped
//   {?words}                   a tentative mark from dictation: the words kept
//   <<name>>words<</>>         a highlight or a link to a node: the words kept
function plainWords(text) {
  return String(text || '')
    .replace(/^%%bd_(?:p_)?score[ \t]+\[[ \t]*\n[\s\S]*?^%%bd_\][ \t]*$/gm, '')   // a module's grammar or tune is not words (2026-12-28)
    .split('\n').filter((l) => !/^\s*%%bd_/.test(l)).join('\n')
    .replace(/\{\?([^{}]*)\}/g, '$1')
    .replace(/<<[a-z]+(?::[0-9a-fA-F-]{36})?>>([\s\S]*?)<<\/>>/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Put `words` in at the cursor (or over the selection), with a space on
// either side where it would otherwise run into its neighbours.
function insertAtCursor(words) {
  if (!words) return;
  const b = els.box;
  const start = b.selectionStart, end = b.selectionEnd;
  const before = b.value.slice(0, start), after = b.value.slice(end);
  const lead  = before && !/\s$/.test(before) ? ' ' : '';
  const trail = after  && !/^\s/.test(after)  ? ' ' : '';
  b.value = before + lead + words + trail + after;
  b.selectionStart = b.selectionEnd = (before + lead + words).length;
  if (state.sent) { state.sent = null; clearResult(); paintButton(); }   // as for typed words
  paintCount();
  saveSoon();
  paintFindsSoon();
}

// PASTING. A textarea pastes plain text by nature. The one thing done here is
// to drop BD's own header and directive lines when a copied node is pasted,
// so what goes in is the passage and not its machinery.
//
// (Until 2026-12-19 a paste headed for a DIFFERENT node was refused, "this
// draft was written for another text". The author wants a passage from one
// node carried into a response on another, so that rule is gone.)
function onPaste(e) {
  let text = '';
  try { text = (e.clipboardData || window.clipboardData).getData('text/plain') || ''; }
  catch (_) { return; }
  if (!/^\s*%%bd_/m.test(text)) return;          // an ordinary paste
  e.preventDefault();
  insertAtCursor(plainWords(text));
}

// BRING IN FROM CARD. The words the reader has selected in a card, when there
// is a selection in one; otherwise the whole of the card they are looking at.
// The selection is read on pointerdown, before the press can move the focus
// and lose it.
let pickedFromCard = '';
function readCardSelection() {
  pickedFromCard = '';
  try {
    const a = document.activeElement;
    if (a && a.tagName === 'TEXTAREA' && a !== els.box && a.closest('.card') &&
        a.selectionEnd > a.selectionStart) {
      pickedFromCard = a.value.slice(a.selectionStart, a.selectionEnd);
      return;
    }
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.anchorNode) {
      const host = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement;
      if (host && host.closest && host.closest('.card')) pickedFromCard = sel.toString();
    }
  } catch (_) { /* no selection: the whole card is used */ }
}
function onBring() {
  let words = plainWords(pickedFromCard);
  pickedFromCard = '';
  if (!words) {
    try { words = plainWords(window.BD_TOP_CARD_TEXT ? window.BD_TOP_CARD_TEXT() : ''); }
    catch (_) { words = ''; }
  }
  if (!words) { setStatus(MSG.LABELS.bring_nothing, true); return; }
  els.box.focus({ preventScroll: true });
  insertAtCursor(words);
  setStatus(MSG.LABELS.bring_done);
}

// THE MICROPHONE. Press and hold, as in the cards; the same engine. What is
// heard is turned into words in this browser and put in at the cursor. The
// button's own words say what state it is in.
function paintMic(st) {
  const L = MSG.LABELS;
  const sr = window.BD_SR;
  if (!sr) { els.mic.hidden = true; return; }
  const s = st || sr.state();
  els.mic.disabled = (s === 'processing');
  els.mic.classList.toggle('on', s === 'recording');
  els.mic.textContent =
    s === 'recording'  ? L.mic_recording  :
    s === 'processing' ? L.mic_processing :
    s === 'ready'      ? L.mic_ready      :
    s === 'error'      ? L.mic_error      : L.mic_allow;
}
function heard(text) {
  const words = String(text || '').trim();
  if (!words) return;
  els.box.focus({ preventScroll: true });
  insertAtCursor(words);
}

// ── What the checks find, as the reader types (increment 3) ───────────────
//
// The same file the server runs. Whatever it finds will be TAKEN OUT, not
// refused: the reader is shown what kind of thing was found and the response
// as it will be sent, each stripped stretch replaced by the same mark. The
// words go into the page and nowhere else; nothing here is logged.

// The capitalised words in BD's own texts, fetched once, the first time the
// sheet opens. If it cannot be fetched the checks run with no list, which
// only makes them stricter; the server decides in any case.
function loadAllow() {
  if (state.allow || loadAllow.asked) return;
  loadAllow.asked = true;
  fetch('/api/response-allowed')
    .then((r) => (r.ok ? r.json() : { words: [] }))
    .then((j) => { state.allow = new Set(Array.isArray(j.words) ? j.words : []); })
    .catch(() => { state.allow = new Set(); })
    .then(() => { if (state.open) paintFinds(); });
}

function checked() {
  if (!CHECKS || !state.allow) return null;
  return CHECKS.check(CHECKS.normalise(els.box.value), state.allow, {
    minChars: MSG.MIN_CHARS,
  });
}

function paintFinds() {
  const r = checked();
  els.finds.replaceChildren();
  if (!r || !r.finds.length) { els.finds.hidden = true; return; }
  els.finds.hidden = false;
  els.finds.appendChild(el('p', { class: 'rs-finds-head' }, MSG.FINDS_HEADING));
  const ul = el('ul');
  const seen = {};
  r.finds.forEach((f) => {
    if (seen[f.kind] || !MSG.FINDS[f.kind]) return;
    seen[f.kind] = true;
    ul.appendChild(el('li', null, MSG.FINDS[f.kind]));
  });
  els.finds.appendChild(ul);
  els.finds.appendChild(el('p', { class: 'rs-finds-note' }, MSG.FINDS_NOTE));
  els.finds.appendChild(el('p', { class: 'rs-finds-head' }, MSG.PREVIEW_HEADING));
  els.finds.appendChild(el('p', { class: 'rs-preview' }, r.stripped));
  if (r.refuse) els.finds.appendChild(el('p', { class: 'rs-status strong' }, MSG.message(r.refuse)));
}

let findsTimer = null;
function paintFindsSoon() {
  clearTimeout(findsTimer);
  findsTimer = setTimeout(paintFinds, 250);
}

// ── The minimum time with the text ────────────────────────────────────────
// The RESPOND button does not appear until the node has been open for the
// time the server asks (see paintButton), so Send is normally ready when the
// box opens. This stays as the net for a box that is open early all the same:
// Send inactive, with the reason beside it. The server keeps its own clock
// and decides.
let readyTimer = null;
function waitLeft() {
  if (!state.info || !state.infoAt) return 0;
  return Math.max(0, state.info.wait - (Date.now() - state.infoAt) / 1000);
}
function paintSendReady() {
  clearTimeout(readyTimer);
  const left = waitLeft();
  els.send.disabled = left > 0;
  els.wait.hidden = !(left > 0);
  els.wait.textContent = left > 0 ? MSG.LABELS.send_wait : '';
  if (left > 0) readyTimer = setTimeout(paintSendReady, Math.ceil(left * 1000) + 50);
}

// ── Sends left this visit ─────────────────────────────────────────────────
// A courtesy only: the server counts for itself. Kept with the tab, and tied
// to the visit's start, so that a new visit begins with a fresh count.
const SENDS_KEY = 'bd_response_sends';
function visitId() {
  try { return sessionStorage.getItem('bd_visit_started') || ''; } catch (_) { return ''; }
}
function sendsLeft() {
  try {
    const d = JSON.parse(sessionStorage.getItem(SENDS_KEY) || 'null');
    if (d && d.visit === visitId() && Number.isInteger(d.left)) return d.left;
  } catch (_) {}
  return null;                                  // not known: the server will say
}
function rememberSendsLeft(left) {
  try { sessionStorage.setItem(SENDS_KEY, JSON.stringify({ visit: visitId(), left })); } catch (_) {}
}

// ── Send ───────────────────────────────────────────────────────────────────
// Send shows the notice; agreeing to the notice is what sends.
function onSend() {
  saveNow();
  clearResult();
  const n = els.box.value.trim().length;
  if (n < MSG.MIN_CHARS) { setStatus(MSG.message('too_short'), true); return; }
  if (n > MSG.MAX_CHARS) { setStatus(MSG.message('too_long'), true); return; }
  if (waitLeft() > 0) { setStatus(MSG.message('too_soon'), true); return; }
  if (state.info && state.info.sending && sendsLeft() === 0) {
    setStatus(MSG.message('limit_session'), true); return;
  }
  const r = checked();
  if (r && r.refuse) { setStatus(MSG.message(r.refuse), true); return; }
  showNotice();
}

// ── The notice, and the reflective pause ───────────────────────────────────
//
// Send does not send. It shows the notice, whose own button, at its end, is
// the reader's agreement. There is no pause by default (the author removed
// the countdown on 2026-12-19). If the server's node_info sets one, the
// button is inactive for that many seconds and a plain line says to read the
// notice; no numbers are shown. Leaving the notice by any route, Go back,
// Close, or opening another node, cancels it.
let noticeTimer = null;

function pauseSeconds() {
  const p = state.info && state.info.pause;
  return (Number.isInteger(p) && p >= 0 && p <= 120) ? p : 0;
}

function showNotice() {
  hideNotice();
  let left = pauseSeconds();
  els.compose.hidden = true;
  els.notice.hidden = false;
  els.sheet.scrollTop = 0;
  // Whether the picture goes with the words: asked of the module now, and
  // asked again when Send is confirmed (what is on screen then is what goes).
  els.asReaderLabel.hidden = !curationCode();
  els.noticeMedia.hidden = true;
  settingsOnScreen().then((script) => {
    const onModule = document.body.classList.contains('module-node');
    let collage = false;
    try { collage = !!window.BDMediaSettings && window.BDMediaSettings.several(String(window.BD_TOP_CARD_TEXT() || '')); } catch (_) {}
    els.noticeMedia.textContent = script ? MSG.MEDIA.kept : (onModule || collage) ? MSG.MEDIA.words_only : '';
    els.noticeMedia.hidden = !els.noticeMedia.textContent;
  });
  const paint = () => {
    els.confirm.disabled = left > 0;
    els.noticeWait.textContent = left > 0 ? MSG.LABELS.notice_wait : '';
    els.noticeWait.hidden = !(left > 0);
  };
  paint();
  if (left > 0) {
    noticeTimer = setInterval(() => {
      left -= 1;
      paint();
      if (left <= 0) { clearInterval(noticeTimer); noticeTimer = null; }
    }, 1000);
  }
}

function hideNotice() {
  if (noticeTimer) { clearInterval(noticeTimer); noticeTimer = null; }
  if (!els) return;
  els.notice.hidden = true;
  els.compose.hidden = false;
  els.confirm.disabled = true;
}

// AGREED: the response is sent. The node, the words AS STRIPPED and an empty list of
// settings go to the server (and the curation code when one is entered). The
// answer is a message code; if none comes in fifteen seconds the reader is
// told it could not be sent. The draft stays where it is until the server
// says the response was received; then it is removed (see onResult).
function onConfirm() {
  if (els.confirm.disabled || state.sending) return;
  if (!state.node || !state.info || !state.info.sending) {
    hideNotice();
    setStatus(MSG.message('not_open'), true);
    return;
  }
  const ws = socket();
  if (!ws) { hideNotice(); setStatus(MSG.message('could_not_send'), true); return; }
  const node = state.node.uuid;
  // WHAT IS SENT IS THE STRIPPED TEXT (the author, 2026-12-22): the names,
  // numbers and addresses the checks found never leave this page. If the
  // checks cannot run here, nothing is sent.
  const r = checked();
  if (!r) { hideNotice(); setStatus(MSG.message('could_not_send'), true); return; }
  if (r.refuse) { hideNotice(); setStatus(MSG.message(r.refuse), true); return; }
  // `held`: the single words taken out that BD's own server may look at
  // again (held() in response_checks.js), as the trial page sends them.
  const m = { type: 'response_send', node, prose: r.stripped, settings: [],
              held: (CHECKS.held ? CHECKS.held(CHECKS.normalise(els.box.value), r.finds) : []) };
  const code = curationCode();
  if (code) m.code = code;
  els.confirm.disabled = true;
  els.confirm.textContent = MSG.LABELS.sending;
  const toServer = () => {
    state.sending = { node, timer: setTimeout(() => onResult({ node, code: 'could_not_send' }), 15000) };
    try { ws.emit('msg', m); }
    catch (_) { onResult({ node, code: 'could_not_send' }); }
  };
  // THE CURATOR ONLY: offer the words to the response trial page first, with
  // the settings on screen if a module is showing (settingsOnScreen).
  // THE SERVER, for a reader and for the curator alike: the settings on
  // screen go with the words (2026-12-29). The curator's tick sends it to
  // the trial page.
  settingsOnScreen().then((script) => {
    if (code && els.asReader.checked) { offerToTrial(node, els.box.value, toServer, script); return; }
    if (script) m.script = script;
    toServer();
  });
}

// MEDIA RESPONSES (2026-12-28; the author, 2026-12-27: "every media module
// must have ability to save settings ie directives as a new node"). When a
// response is sent from a module node, the box asks the module what it is
// showing NOW (window.BD_MODULE_ON_SCREEN in viewer.js): what counts is what
// is on screen, not which mode the reader is in. If the module has a
// settings table (media_settings.js) its script goes with the words. The
// box decides nothing: the server rebuilds the script from the table,
// compares it with the node's own, and calls the response a comment (same
// settings, no script kept) or a variation (the whole script kept).
//   settingsOnScreen() -> Promise of the script (a string) or null: no
//   module on screen, a module with no table yet, or too long.
function settingsOnScreen() {
  const MS = window.BDMediaSettings;
  if (!MS || typeof window.BD_MODULE_ON_SCREEN !== 'function') return Promise.resolve(null);
  // A COLLAGE NODE (2026-12-29): the module on screen is one piece of it, so
  // the collage is taken from the top card, which BD keeps in step with
  // every piece (window.BD_COLLAGE_ON_SCREEN in viewer.js: null unless the
  // collage is playing, as in Create). The server checks it piece by piece.
  try {
    if (typeof window.BD_TOP_CARD_TEXT === 'function' && MS.several(String(window.BD_TOP_CARD_TEXT() || ''))) {
      const c = (typeof window.BD_COLLAGE_ON_SCREEN === 'function') ? window.BD_COLLAGE_ON_SCREEN() : null;
      return Promise.resolve((typeof c === 'string' && c && c.length <= MS.SCRIPT_MAX && MS.several(c)) ? c : null);
    }
  } catch (_) { return Promise.resolve(null); }
  return window.BD_MODULE_ON_SCREEN().then((script) => {
    if (typeof script !== 'string' || !script || script.length > MS.SCRIPT_MAX) return null;
    if (MS.several(script) || !MS.knows(MS.moduleOf(script))) return null;
    return script;
  }).catch(() => null);
}

// THE CURATOR'S SEND GOES TO THE TRIAL PAGE (the author, 2026-12-23). He
// writes demonstration responses in this box, as a reader would, and studies
// what the checking does with each on the response trial page
// (/response-trial) before publishing from there. So, ONLY when a curation
// code is entered, a send is first offered to that page on a
// BroadcastChannel, which reaches only pages of this site open in this
// browser: the words as typed go to his own other window and nowhere else.
//   offerToTrial(node, text, otherwise, script)
//     node       uuid of the node answered.
//     text       the words as typed (the trial page strips them itself).
//     otherwise  called only if the words cannot be left for the trial
//                page either (see below): the send goes to the server.
//     script     the settings on screen (settingsOnScreen), or null. They go
//                with the words, on the channel and in the hand-over, and
//                the status line then says so.
// NO TRIAL PAGE ANSWERS WITHIN 400 ms (2026-12-26). Until today the send then
// went to the server "as before", where a test setting referred it, and the
// author found his response on the referrals page when he expected the trial
// page. Now the words are LEFT for the trial page in this browser's
// localStorage (key bd_trial_handover: { uuid, text, at }), the status line
// says so with a link that opens the page, and nothing goes to the server.
// The trial page takes them when it has its code and its list, and removes
// them. A link he presses, not window.open: a window opened after a timer is
// refused (a gesture does not survive the wait).
// The trial page answers { type: 'response_taken', id } or
// { type: 'response_not_taken', id, why }. Either way nothing is sent to the
// server and the words stay in the box, so he can change them and send again.
// A reader's page never comes here: it has no curation code.
function offerToTrial(node, text, otherwise, script) {
  const withSettings = () => { if (script) els.status.appendChild(document.createTextNode(' ' + MSG.LABELS.trial_settings)); };
  let channel = null, done = false;
  const finish = (label) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    try { channel.close(); } catch (_) {}
    if (!label) {
      try { localStorage.setItem('bd_trial_handover', JSON.stringify({ uuid: node, text, at: Date.now(), script: script || null })); }
      catch (_) { otherwise(); return; }
    }
    els.confirm.textContent = MSG.LABELS.notice_confirm;
    hideNotice();
    if (!label) {
      setStatus(MSG.LABELS.trial_open + ' ', true);
      const a = document.createElement('a');
      a.href = '/response-trial'; a.target = '_blank'; a.rel = 'noopener';
      a.textContent = MSG.LABELS.trial_open_link;
      els.status.appendChild(a);
      withSettings();
      return;
    }
    setStatus(MSG.LABELS[label] || MSG.LABELS.trial_busy, true);
    if (label === 'trial_taken') withSettings();
  };
  const timer = setTimeout(() => finish(null), 400);
  try {
    if (typeof BroadcastChannel !== 'function') { finish(null); return; }
    const id = String(Date.now()) + '-' + Math.random().toString(36).slice(2);
    channel = new BroadcastChannel('bd-response-trial');
    channel.onmessage = (e) => {
      const d = e.data;
      if (!d || d.id !== id) return;
      // The settings went, but the trial page does not say it has them: it
      // is a copy from before it learned to take them.
      if (d.type === 'response_taken') finish(script && d.script !== true ? 'trial_old' : 'trial_taken');
      else if (d.type === 'response_not_taken') finish('trial_' + d.why);
    };
    channel.postMessage({ type: 'response', id, uuid: node, text, script: script || null });
  } catch (_) { finish(null); }
}

// The server's answer. A code, some numbers and, for the curator only, the
// two debugging versions of the text.
function onResult(m) {
  if (!state.sending) return;                       // not waiting for one
  if (m.node && m.node !== state.sending.node) return;
  const sentNode = state.sending.node;
  clearTimeout(state.sending.timer);
  state.sending = null;
  els.confirm.textContent = MSG.LABELS.notice_confirm;
  hideNotice();
  const code = typeof m.code === 'string' ? m.code : 'could_not_send';
  if (Number.isInteger(m.left)) rememberSendsLeft(m.left);
  if (m.debug) askReferrals();                      // the curator's own send may have been referred

  els.result.replaceChildren();
  if (code === 'received') {
    // 2026-12-20 — the author: after a send "the send button remains the
    // same as does the response. I think it would be clearer if the window
    // just closed - it could always open again onto that last message if
    // still on the same node". So: the words are gone from the box and from
    // this device's drafts (they are sent), the window closes, the Respond
    // button carries a tick, and pressing it shows the answer below.
    state.sent = sentNode;
    els.box.value = '';
    deleteDraft(sentNode);
    paintCount();
    paintFinds();
    MSG.RECEIVED.forEach((para) => els.result.appendChild(el('p', null, para)));
    els.result.appendChild(el('p', null, MSG.SEND_TIMING + (m.settings_kept === true ? ' ' + MSG.MEDIA.was_kept : '')));
    if (Number.isInteger(m.left)) {
      els.result.appendChild(el('p', { class: 'rs-left' }, MSG.LABELS.sends_left + ' ' + m.left));
    }
    setStatus('');
  } else {
    setStatus(MSG.message(code), true);
    if (code === 'too_soon') paintSendReady();
  }
  // THE CURATOR'S DEBUGGING VIEW (the author, 2026-12-20): what the server
  // decided, the text as it is sent on, and the whole text with *** round
  // each stripped stretch. The server sends this only with the curation code.
  const d = m.debug;
  if (d && typeof d.stripped === 'string' && typeof d.composite === 'string') {
    const box = el('div', { class: 'rs-debug' });
    box.appendChild(el('p', { class: 'rs-finds-head' }, MSG.LABELS.debug_heading));
    box.appendChild(el('p', null, MSG.LABELS.debug_result + ' ' + code));
    box.appendChild(el('p', { class: 'rs-finds-head' }, MSG.LABELS.debug_stripped));
    box.appendChild(el('p', { class: 'rs-preview' }, d.stripped));
    box.appendChild(el('p', { class: 'rs-finds-head' }, MSG.LABELS.debug_composite));
    box.appendChild(el('p', { class: 'rs-preview' }, d.composite));
    // Increment 8: what became of it. Codes and a uuid, never wording.
    if (typeof d.outcome === 'string') {
      box.appendChild(el('p', null, MSG.LABELS.debug_outcome + ' ' + d.outcome +
        (d.reason ? ' (' + d.reason + ')' : '') + (d.placed ? ', ' + d.placed : '')));
    }
    if (typeof d.published === 'string' && /^[0-9a-f-]{36}$/.test(d.published)) {
      const p = el('p', null, MSG.LABELS.debug_published + ' ');
      const a = el('a', { href: '/n/' + d.published }, location.host + '/n/' + d.published);
      p.appendChild(a);
      box.appendChild(p);
    }
    els.result.appendChild(box);
  }
  els.result.hidden = !els.result.childNodes.length;
  if (code === 'received') { closeSheet(); paintDrafts(); return; }
  if (!els.result.hidden) els.result.scrollIntoView({ block: 'nearest' });
}

function clearResult() {
  if (!els) return;
  els.result.replaceChildren();
  els.result.hidden = true;
}

// ── Referrals waiting (increment 7) ────────────────────────────────────────
// FOR THE CURATOR ONLY. A small button, "Rf 2", beside Sv / Wr / Re, shown
// while responses are waiting on the referral page, so they are not
// forgotten. It asks the server for a NUMBER, with the curation code; without
// a valid code the server refuses and the button stays hidden. Asked at
// start, when the code changes, after a send, and every two minutes.
let refBtn = null;
function paintReferrals(n) {
  if (!refBtn) {
    const panel = document.getElementById('dev-panel');
    if (!panel) return;
    refBtn = el('button', { type: 'button', class: 'dev-btn', id: 'dev-referrals', hidden: '' });
    refBtn.addEventListener('click', () => window.open('/referrals', '_blank'));
    panel.insertBefore(refBtn, document.getElementById('dev-status'));
  }
  const show = Number.isInteger(n) && n > 0;
  refBtn.hidden = !show;
  if (show) {
    refBtn.textContent = 'Rf ' + n;
    refBtn.title = 'Responses waiting for your decision: ' + n + '. Opens the referral page.';
  }
}
async function askReferrals() {
  const code = curationCode();
  if (!code) return paintReferrals(0);
  try {
    const r = await fetch('/api/referrals/count', { cache: 'no-store', headers: { 'X-BD-Curation-Code': code } });
    if (!r.ok) return paintReferrals(0);
    const d = await r.json();
    paintReferrals(d && d.waiting);
  } catch (_) { /* leave it as it is */ }
}

// ── Start ──────────────────────────────────────────────────────────────────

function start() {
  if (!MSG) { console.warn('[responses] the wordings file did not load; no response box'); return; }
  if (!build()) { console.warn('[responses] no Respond button in the page; no response box'); return; }
  if (!CHECKS) console.warn('[responses] the checks file did not load; the server will still check');

  els.btn.addEventListener('click', () => (state.open ? closeSheet() : openSheet()));
  els.close.addEventListener('click', closeSheet);
  els.send.addEventListener('click', onSend);
  els.confirm.addEventListener('click', onConfirm);
  els.back.addEventListener('click', hideNotice);
  els.box.addEventListener('input', () => {
    // New words after a send: the last answer has been seen, so it goes.
    if (state.sent) { state.sent = null; clearResult(); paintButton(); }
    paintCount(); saveSoon(); paintFindsSoon();
  });
  els.box.addEventListener('paste', onPaste);

  els.bring.addEventListener('pointerdown', readCardSelection);
  els.bring.addEventListener('mousedown', (e) => e.preventDefault());   // keep the card's selection
  els.bring.addEventListener('click', onBring);

  // The cards' microphone works by press-and-hold; so does this one.
  els.mic.addEventListener('pointerdown', (e) => {
    if (window.BD_SR) window.BD_SR.press(e, heard);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) =>
    els.mic.addEventListener(t, () => { if (window.BD_SR) window.BD_SR.release(); }));
  document.addEventListener('bd:sr-state', (e) => paintMic(e.detail && e.detail.state));

  document.addEventListener('bd:node-read', onNodeRead);
  window.addEventListener('resize', place);
  // Browse, Create and a module coming up all change the text pane's height by
  // changing a class on <body>, with no resize. Follow the pane when they do.
  new MutationObserver(() => { if (state.open) requestAnimationFrame(place); })
    .observe(document.body, { attributes: true, attributeFilter: ['class'] });
  // A draft typed and the tab closed before the timer fired is still a draft.
  window.addEventListener('pagehide', saveNow);
  // The visit is closing at 90 minutes (viewer.js): keep what was being written.
  document.addEventListener('bd:visit-ending', saveNow);

  // The curation code decides whether a curator-only box shows, so ask again
  // when the field changes.
  const code = document.getElementById('dev-code');
  if (code) {
    let t = null;
    code.addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(() => { state.info = null; paintButton(); tellServer(); askReferrals(); }, 600);
    });
  }
  askReferrals();
  setInterval(askReferrals, 120000);
  // Coming back from the referral page (another tab): the number may have changed.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) askReferrals(); });
  console.log('[responses] response box ready (drafts ' +
              (state.canStore ? 'can' : 'cannot') + ' be saved in this window)');
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
