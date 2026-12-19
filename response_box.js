// THE RESPONSE BOX (increment 1, 2026-12-19).
//
// A reader writes a response to the text in front of them. This file is the
// box, its drafts, and (increment 2) the notice shown when Send is pressed,
// with its reflective pause. SENDING IS NOT BUILT YET: confirming the notice
// says so.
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
// WHAT THE SERVER IS TOLD. Only `node_opened` with the node's uuid (and the
// curation code when one is entered, for `curator_only`). The reply,
// `node_info`, says whether this node has a box at all. NOTHING TYPED HERE
// LEAVES THE DEVICE in this increment.
//
// NEVER LOG THE TEXT. The page's console is forwarded to the server's log, so
// no line in this file writes a draft, or any part of one, to the console.
// Lengths and node ids only.

const MSG = window.BD_RESPONSE_MESSAGES;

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

  const status = el('p', { class: 'rs-status', 'aria-live': 'polite' });

  const drafts = el('details', { class: 'rs-drafts' });
  const draftsSum = el('summary');
  const draftsList = el('ul');
  drafts.append(draftsSum, draftsList);

  // Two faces of the one sheet: writing, and the notice shown on Send.
  const compose = el('div', { class: 'rs-compose' });
  compose.append(guidance, terms, tools, box, row, status, drafts);

  const notice = el('div', { class: 'rs-notice', hidden: '' });
  notice.appendChild(el('h3', null, MSG.NOTICE_HEADING));
  MSG.NOTICE.forEach((para) => notice.appendChild(el('p', null, para)));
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
          mic, bring, compose, notice, noticeWait, confirm, back };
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
function paintButton() {
  const show = !!(state.node && state.info && state.info.box);
  els.btn.hidden = !show;
  document.body.classList.toggle('response-box-on', show);
  if (!show) { if (state.open) closeSheet(); return; }
  const has = !!readDraft(state.node.uuid);
  els.btn.textContent = MSG.LABELS.open_button + (has ? ' •' : '');
  els.btn.title = has ? 'You have a draft response to this text'
                      : 'Write a response to this text';
}

// ── Opening, closing, saving ───────────────────────────────────────────────

function loadDraftIntoBox() {
  const d = state.node ? readDraft(state.node.uuid) : null;
  els.box.value = d ? d.text : '';
  els.title.textContent = MSG.LABELS.heading + ' ' + (state.node ? state.node.name : '');
  paintCount();
  if (!state.canStore) setStatus(MSG.LABELS.draft_unsaved, true);
  else setStatus(d ? MSG.LABELS.draft_saved : MSG.LABELS.draft_empty);
}

function openSheet() {
  if (!state.node) return;
  state.open = true;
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
  if (!m || m.type !== 'node_info') return;
  // An answer about a node the reader has since left is not about this one.
  if (!state.node || m.node !== state.node.uuid) return;
  state.info = { box: m.box === true, sending: m.sending === true, pause: m.pause };
  paintButton();
}

// ── A node was opened ──────────────────────────────────────────────────────

function onNodeRead(e) {
  const d = (e && e.detail) || {};
  const uuid = (typeof d.uuid === 'string' && UUID.test(d.uuid)) ? d.uuid.toLowerCase() : null;
  if (state.node && uuid === state.node.uuid) return;   // the same node again
  saveNow();                                            // the draft we are leaving
  state.node = uuid ? { uuid, name: String(d.name || '') } : null;
  state.info = null;                                    // unknown until the server answers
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
  paintCount();
  saveSoon();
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

// ── Send (not built yet) ───────────────────────────────────────────────────
function onSend() {
  saveNow();
  const n = els.box.value.trim().length;
  if (n < MSG.MIN_CHARS) { setStatus(MSG.message('too_short'), true); return; }
  if (n > MSG.MAX_CHARS) { setStatus(MSG.message('too_long'), true); return; }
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

// Confirmed. Sending arrives in increment 3; until then, say so.
function onConfirm() {
  if (els.confirm.disabled) return;
  hideNotice();
  setStatus(MSG.message('not_open'), true);
}

// ── Start ──────────────────────────────────────────────────────────────────

function start() {
  if (!MSG) { console.warn('[responses] the wordings file did not load; no response box'); return; }
  if (!build()) { console.warn('[responses] no Respond button in the page; no response box'); return; }

  els.btn.addEventListener('click', () => (state.open ? closeSheet() : openSheet()));
  els.close.addEventListener('click', closeSheet);
  els.send.addEventListener('click', onSend);
  els.confirm.addEventListener('click', onConfirm);
  els.back.addEventListener('click', hideNotice);
  els.box.addEventListener('input', () => { paintCount(); saveSoon(); });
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
      t = setTimeout(() => { state.info = null; paintButton(); tellServer(); }, 600);
    });
  }
  console.log('[responses] response box ready (drafts ' +
              (state.canStore ? 'can' : 'cannot') + ' be saved in this window)');
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
