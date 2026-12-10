// viewer.js — ButterflyDreaming Graph Viewer

// 2026-08-15 — Speech-recognition module (Whisper + AudioWorklet + biasing).
// Ported from sr_editor.html; used in Edit mode. See sr_module.js.
import {
  createEngine       as createSREngine,
  buildBiasPrompt    as srBuildBiasPrompt,
  stripDirectiveBlocks as srStripDirectives,
  tokenise             as srTokenise,
  alignLocal           as srAlignLocal,
  extendBoundaries     as srExtendBoundaries,
  applySubstitutions   as srApplySubstitutions,
  stripTentativeMarkers as srStripTentative,
} from './sr_module.js';

// 2026-10-28 — pace, gaps and sentence-breaking, shared with voice_compare.html
// so a fine-tuned voice can be judged as BD will actually deliver it.
import {
  lengthScaleFor,
  looksLikeVerse,
  SPEAK_LENGTH_SCALE,
  SPEAK_GAP_MS,
  SPEAK_LINE_GAP_MS,
  splitUtterances,
} from './speech_timing.js';

// ── Client → server log forwarding (2026-07-12) ──────────────────────
// Copy every console.log/info/warn/error and uncaught error / unhandled
// promise rejection to the server terminal via Socket.IO, so we don't
// need to cable an iPhone to a Mac to open Web Inspector during dyad
// testing. DevTools still receives everything as normal — the wrapper
// calls the original console method first, then forwards.
let __clientLogSocket = null;
const __clientLogBuffer = [];
function __serialiseLogArg(a) {
  if (a instanceof Error) return `${a.name}: ${a.message}` + (a.stack ? '\n' + a.stack : '');
  if (typeof a === 'string') return a;
  try { return JSON.stringify(a); } catch { return String(a); }
}
function __forwardClientLog(level, args) {
  const line = args.map(__serialiseLogArg).join(' ');
  const rec = { type: 'client_log', level, line };
  if (__clientLogSocket && __clientLogSocket.connected) {
    try { __clientLogSocket.emit('msg', rec); } catch {}
  } else {
    __clientLogBuffer.push(rec);
    if (__clientLogBuffer.length > 500) __clientLogBuffer.shift();
  }
}
function attachClientLogSocket(ws) {
  __clientLogSocket = ws;
  while (__clientLogBuffer.length) {
    try { ws.emit('msg', __clientLogBuffer.shift()); } catch { break; }
  }
}
for (const level of ['log', 'info', 'warn', 'error']) {
  const orig = console[level].bind(console);
  console[level] = (...args) => {
    orig(...args);
    try { __forwardClientLog(level, args); } catch {}
  };
}
// ── Say it ON THE PAGE, not only down the socket (2026-09-23) ─────────────
//
// __forwardClientLog BUFFERS until a socket attaches. That is right for
// ordinary logging and useless for the failure that matters most: a throw
// before the socket is created leaves the buffer unflushed and the server log
// silent, so the page is broken and nothing anywhere says why. Exactly that
// happened today — "no root node, just the system message", and not one line
// in the log to work from.
//
// A banner costs nothing when there is no error and is the only diagnostic
// available when there is.
function __showFatal(text) {
  try {
    let el = document.getElementById('bd-fatal');
    if (!el) {
      el = document.createElement('div');
      el.id = 'bd-fatal';
      el.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:99999;' +
        'background:#3a0d0d;color:#ffd7d7;font:12px/1.4 ui-monospace,monospace;' +
        'padding:8px 10px;white-space:pre-wrap;max-height:40vh;overflow:auto;' +
        'border-bottom:2px solid #c0392b';
      (document.body || document.documentElement).appendChild(el);
    }
    el.textContent = String(text).slice(0, 1200);
  } catch (_) {}
}
window.addEventListener('error', ev => {
  const msg = `Uncaught ${(ev.error && ev.error.stack) || ev.message}`;
  __forwardClientLog('error', [msg]);
  __showFatal(msg);
});
window.addEventListener('unhandledrejection', ev => {
  const r = ev.reason;
  const msg = `Unhandled rejection: ${(r && r.stack) || r}`;
  __forwardClientLog('error', [msg]);
  __showFatal(msg);
});

const DWELL_MS   = 200;   // ms before tooltip displays
const DWELL_FIRE = 300;   // ms before DWELL_MS to fire prefetch query

// Vertical top of main graph canvas — tooltips must not appear above this line
const BARS_BOTTOM = 80;  // title(~21) + bc-spacer(50) + a few px — breadcrumbs moved to bottom in A51; cy.top is now set dynamically and is the real ceiling for tooltips

const isTouchDevice = navigator.maxTouchPoints > 0;
let mediaFilesList = [];  // disk files from server, populated via WebSocket on connect
// Session-scoped audio tracks produced by media modules (e.g. bd_M_ABC bake-to-mp3).
// Each entry: { name, url (blob URL), sizeBytes }. Capped to last 5 — oldest URL
// revoked when a 6th arrives so memory doesn't grow unbounded across a long session.
let sessionTracksList = [];
const SESSION_TRACK_CAP = 5;
const helpText = isTouchDevice
  ? 'Tap to read — double tap to navigate.'
  : 'Click to read — double click to navigate.';

// 2026-08-27 — saturation CAPPED at 32 per cent; hue and lightness untouched.
//
// Designer feedback: the scheme reads as overbearing. These six are the root of
// it — every Cluster and TextNode colour is blended down from them by
// computeBlendedColours — so calming them calms the whole graph from one place.
//
// A CAP rather than a multiplier, because the six were never equally saturated.
// Symbolic sat at 54 and was doing most of the shouting; Spirit was already 19
// and a uniform cut would have pushed it toward grey. Capping takes the loud
// ones down and leaves the quiet ones alone — which also EVENS the palette, and
// that unevenness was probably part of what read as overbearing.
//
// Was: Nature #4A8C4F 31 · Emotion #C0504D 48 · Reason #4A7BC0 48
//      Spirit #9B6B9B 19 · Symbolic #C09A3A 54 · Arts #C47A5A 47
const FAMILY_COLOURS = {
  Nature:   '#4A8C4F',   /* 31, unchanged */
  Emotion:  '#AD6260',   /* was 48 */
  Reason:   '#5E7EAC',   /* was 48 */
  Spirit:   '#9B6B9B',   /* 19, unchanged */
  Symbolic: '#A58E55',   /* was 54 */
  Arts:     '#B3816B',   /* was 47 */
};

// 2026-08-25 — the local mark colour lives at MODULE scope because buildStyle
// needs it too: the reading-spine arrow and the successor's outline are the
// same signal as the selection ring and must not drift from it.
// 2026-08-27 — brightened from #8d7900 so the CURRENT node separates clearly
// from the PREVIOUS one, now that both are amber. Hue preserved exactly (51.5°)
// — the pair differ in luminance alone, which is the channel to rely on.
// 2026-08-29 — PALE amber, not the old dark gold #b79d00.
//
// The muddiness was compositing, not the colour. A halo at 0.5 opacity over a
// near-black canvas averages HALFWAY TO BLACK, so a dark gold arrived as
// #615408 — a 2.6:1 olive-brown, which is what read as depressing. The same
// opacity on a pale amber lands at #85724C, 4.2:1: still clearly amber, and
// bright enough to look deliberate.
//
// So the fix is a LIGHTER base, not a higher opacity — the low opacity is doing
// wanted work, keeping the local channel quiet enough for blue to sit beside it.
//
//   composited over the canvas   @0.85     @0.5      @0.3
//   old  #b79d00                 #9D8702   #615408   #3F370A
//   new  #FFD98A                 #DABA78   #85724C   #544934
//
// Paler still (#FFE7B0, #FFF0CC) lifts luminance further but drains the hue —
// at 0.3 they arrive as warm greys. This keeps the amber.
// 2026-08-30 — UNMISTAKABLY YELLOW. #FFD26E was reading as GREEN to the user,
// which defeats the whole scheme, and two things were causing it:
//
//   hue 41   — orange-leaning, so it sat between yellow and the greens
//   light 72 — and lightness bleeds the colour out: chroma only 145 of 255
//
// A washed yellow is exactly what drifts toward green for a reading that does
// not separate those hues well. So this moves to the Helper header's hue, 51,
// squarely yellow, and drops the lightness to where the colour is strongest:
//
//   #FFD26E   hue 41   light 72%   chroma 145   <- read as green
//   #FFD400   hue 50   light 50%   chroma 255
//
// Hue distance is now 84 from the green and 124 from the turquoise.
//
// THIS CONTRADICTS the user's own preference for subtler colour, and they said
// so while asking for it. Legibility is a constraint and subtlety is a taste;
// where they conflict the constraint wins, and the right place to spend the
// subtlety is elsewhere — the thin 1.5px width is already doing that work.
const MARK_LOCAL     = '#FFD400';   // the node you have selected NOW
// The node you were on BEFORE this one. Same hue, well below MARK_LOCAL, so the
// pair reads as one signal at two depths rather than as two colours.
//
// Colour carries HISTORY and identity here (local / previous / remote / agreed);
// arrows and edges carry constructed relationships. Keeping those two channels
// apart is why the successor's amber border was removed.
const MARK_PREV      = '#6a5b00';

// 2026-08-29 — THE LOCAL HALO. Every node in your own view wears a bright-amber
// outline, and the OPACITY says how it stands to where you are: the node you are
// on, the one you came from, and the rest of your view.
//
// This is the amber third of the amber / blue / green state vocabulary the
// remote-graph work needs — "mine" as a property of the whole VIEW rather than
// of one node. It only becomes readable once the bodies are black, which is why
// the colour scheme had to come first.
//
// outline-* rather than border-*: an outline is stroked entirely OUTSIDE the
// shape, so it never eats into a tight label the way a border does, and it
// leaves border-* free for the ring vocabulary the marks already use.
//
// Extent and the three opacities are the whole tuning surface.
// 2026-08-29 — 5 -> 3. Every node in the view carries one of these, so the
// extent is paid on the whole screen rather than on a handful of marks, and the
// blue remote channel still has to fit beside it. Cheaper to be thin now than to
// discover the ceiling once two channels are drawing.
// 2026-08-30 — WIDTH now carries the distinction, and colour is near-constant.
//
// Previously the resting halos were thick and faint, which is the combination
// that reads as drab: a wide band of a washed-out colour. Thin and vivid is the
// better trade — the colour arrives properly, and being 1.5px instead of 4px is
// what says "not the one you are on".
//
// So these two are no longer derived from one another: the relationship is a
// ratio now, not an increment.
// FAT and THIN, the user's terms. Fat = the node you are on, or the node they
// are on. Thin = everything else on screen.
// 2026-08-31 — 1.5 -> 1. With the outer ring at twice this, the pair came to
// 4.5px of band around every node on screen, which was reading as fat. At 1 and 2
// they still separate — the ratio is what does that, not the absolute size — and
// the graph gets its air back.
// 2026-08-31 — 1 -> 0.5. Hairline throughout: the whole assembly came to 2px of
// band around every node, and at these opacities it did not need the weight.
// Both rings follow this, so the pair stays in proportion.
// 2026-09-01 — 0.5 -> 0.8. At 0.5 the resting ring was under one device pixel
// once the view zoomed out at all, so the renderer dithered it and the outline
// broke up rather than reading as a line.
//
// The floor cannot be raised on its own: the four widths are one LADDER built
// off this number — resting 1x, their centre 2x, snap 3x, your centre 4x — so
// lifting the bottom to where their centre sits would merge two states. Moving
// the unit moves all four and keeps the spacing, which is the whole reason it
// is expressed as multipliers. At 0.8 the ladder reads 0.8 / 1.6 / 2.4 / 3.2.
//
// 1.0 is the pre-2026-08-31 weight, judged too heavy then; 0.8 is the step
// between. Change THIS, never the four multipliers, unless the intent really is
// to alter the spacing between states.
let bootPriming = false;   // true only while primeRootReading runs
// 2026-09-05 — the boot card carries its OWN message, not Root's text.
//
// It used to show the whole welcome and then show it again after the tap. That
// forced the tap instruction to live inside the node's body so it would appear
// on the opening card — where it was right — and it was then SPOKEN after the
// tap, where it describes something already done. One sentence cannot serve both
// positions once one of them is heard rather than read.
//
// So the opening screen is a greeting and a prompt, and nothing else. The
// welcome proper arrives on the tap, written and optionally spoken, and never
// mentions tapping Root because by then it has happened.
const ROOT_BOOT_MESSAGE =
  'Welcome to ButterflyDreaming. Click the node below for orientation.';

// 2026-09-12 — the same card, for a visitor who did NOT start at the opening
// screen. Boot runs before the deep-link arrival handler, so this card is built
// either way; on an arrival the standard message is wrong twice over — they did
// not begin here, and there is no node below to click. They are looking at
// someone else's link, so what they need is the way in.
//
// Names the control AND what it does. The button is #back-btn, labelled
// "Local: <where you are>" since 2026-08-31 — it names your position, not its
// destination — so on an arrival it reads "Local: Chapter 1" and a reader told
// only to "use the Local button" has nothing that announces itself as a way
// back. Saying it steps back to Root closes that gap.
//
// No colon after "Local": conversations_colon_2026-09-04.md retired that form
// deliberately, and the same wording should not reintroduce it.
//
// Once they follow it they are at Root, where the standard opening card —
// "click or tap the node below" — is correct again, and they begin exactly as
// a visitor arriving on the landing page does. So nothing else needs changing.
const ROOT_ARRIVAL_MESSAGE =
  'Press the Local button to step back to Root, where ButterflyDreaming begins.';

// Read at load, because the boot card is built before the arrival handler runs:
// by the time that handler knows this is an arrival, the card already exists.
// 2026-09-13 — "this visitor has not yet had Root's opening".
//
// Set on a deep-link arrival and cleared only when that opening actually runs.
// Deliberately NOT cleared by navigation: someone who jumps in, reads three
// nodes and then goes to Root is in exactly the same position as someone who
// pressed Local straight away — they still have not been told this is a
// development version, and still have not been offered speech. Tying that to
// which route they took was arbitrary.
//
// Honoured wherever Root is reached: a direct tap already runs the opening via
// advanceOrNavigate; restoreState (ordinary Back) did not, which was the gap.
let rootIntroPending = false;
// ── ONCE PER SESSION, NOT ONCE PER VISIT (2026-10-26) ────────────────────────
//
// Reported by the author: Arriving "reissues the dialog" when selected again
// after visiting Information, or Settling. True, and it is an intent that
// stopped fitting rather than an oversight. The notices fired on EVERY fresh
// open, which was deliberate while they lived on ROOT — a place you start from,
// visited once or twice — and the comment above showSpeechIntro defends it:
// declining is not persisted, so the offer returns next time rather than being
// lost for ever.
//
// Arriving is a JUNCTION. Settling and Information both hang off it, so a
// reader passes back through it repeatedly and "every visit" becomes nagging.
//
// So: once per SESSION. Nothing is written to storage, which keeps the original
// principle intact — a refusal is still not remembered across visits, and a new
// session asks again — while a single reader is asked once.
let introShownThisSession = false;

// --- Ancillary Viewer (AV) — 2026-09-14 -------------------------------------
//
// An AV is a PRESENTATION SURFACE: more screen, fewer controls, nothing sent
// back. BD holds the state and drives it; the viewer renders. It supersedes the
// "AT / ancillary tab" wording used in earlier notes — same idea, settled name.
//
// Why a socket rather than the URL or postMessage:
//   - the URL cannot carry live changes, only an opening state, and is capped
//     (659 chars once a person has to paste it — see DeepLinking.md);
//   - postMessage WOULD work and is far faster (<1 ms against ~30 ms through
//     Cloudflare), but only reaches a window THIS page opened, on THIS machine.
// The socket is the only route that also serves a viewer hosted by somebody
// else, which is the point: a third party can build an AV without anything of
// theirs living here. `AV/kolam.html` is the reference implementation.
//
// We hold the window handle only to avoid opening a second viewer on a second
// press, and to focus the existing one instead. All DATA goes over the socket —
// the handle is never used to postMessage, precisely so the same code path
// works for a viewer we did not open and could not reach directly.
// One viewer per MODULE TYPE, not one viewer (2026-09-16).
//
// A viewer follows BD from node to node while the module type is the same —
// Kolam to Kolam — because it can render those. A node of a different type
// needs its own window, since a Kolam viewer cannot show a tune. So the handle
// is a registry keyed by module id, and "View again focuses the open one"
// becomes "focuses the open one OF THIS TYPE".
const avWindows = new Map();   // moduleId -> window handle

// Mirror BD's current script to any open AV. Called wherever BD pushes a script
// into its OWN renderer, so a viewer follows every change by the same route,
// whatever caused it — a slider, a node tap, a pulled-down module script.
//
// Silent and cheap when no viewer is open: the server delivers to zero sockets
// and says nothing. That matters because this sits on a path that runs during
// slider drags.
// A viewer that has just connected asks for the current state (av_hello, which
// the server turns into this). Answering on request rather than guessing with a
// timer is what removes the seconds of DEFAULT figure a viewer used to show on
// every trip — it knows when it is ready, and nobody else does.
function answerAVStateRequest() {
  // Answer with THE SCRIPT — the last thing actually pushed — not with the
  // module's live announcement.
  //
  // 2026-09-18. This preferred avLastState (the module's freshest frame) from
  // 09-16, so that a viewer joining mid-drift started in phase. That reasoning
  // predates the script becoming the source of truth, and under the new
  // arrangement it is a hole straight through it: with `auto` UNTICKED nothing
  // else pushes, so this was the ONLY route left — and it was feeding the
  // viewer the steppers.
  //
  // It showed up on iOS and not on a desktop, which is the giveaway. The shim
  // re-sends av_hello on visibilitychange, and on a phone the viewer is a TAB
  // the user switches to constantly; beside BD on a desktop it hardly ever
  // goes hidden. So the same wrong answer was being given all along and only
  // the phone asked the question often enough to show it.
  //
  // avLastState survives only as the answer of last resort, for a viewer that
  // connects before anything has ever been pushed.
  // The script for every parameter, BD's LIVE angle for the angle.
  //
  // This is a RESYNC — pressing View with a viewer already open, or a viewer
  // reconnecting after a drop — and its whole purpose is to make the viewer
  // agree with BD as it is now. avLastPushed is the right answer for every
  // parameter and the wrong one for the angle: angle-only drift changes are
  // suppressed on the way out, so its angle is from the last change that was
  // not the angle, which during a long drift is minutes old. Sending it made
  // the viewer jump a long way back, which is what a second press of View was
  // doing.
  //
  // Now that both clocks run on wall time the two angles are close, so this
  // correction should be small — and it is still a correction rather than a
  // guess, because it is BD's own figure.
  const script  = avLastPushed || avLastState;
  const current = avLastState ? avWithClockDrivenFrom(script, avLastState) : script;
  if (typeof current === 'string' && current) {
    pushToAV(current);
    return;
  }
  // Nothing pushed yet this session: ask the module what it is showing. Its
  // bd_av_state reply arrives through the ordinary mirror below.
  try {
    const f = document.getElementById('visual-iframe');
    if (f && f.contentWindow) f.contentWindow.postMessage({ type: 'bd_script_request' }, '*');
  } catch (_) {}
}

// The renderer announces its live script on every render (bd_av_state). That is
// the ONLY signal BD gets when the user moves a stepper inside the module, so it
// is what keeps a viewer following. Deduplicated: during drift this fires about
// five to ten times a second and most frames are identical in text.
let avLastPushed = null;
let avLastState  = null;   // freshest announcement, pushed or not

// Which module a script says it is for, or null. The mark is tolerated
// because %%bd_module is not a control and has no business carrying one, but
// nothing stops a script marking it and a matcher that missed one would
// quietly stop guarding.
//
// 2026-09-23 — this exists because avLastState is module-BLIND. It holds the
// freshest announcement from whatever module last spoke, and Fractal only
// speaks on a stepper press, so after editing a Fractal script it still held
// KOLAM's. Anything writing it somewhere has to ask whether it belongs there.
function bdModuleOf(text) {
  const s = String(text || '');
  // ── A COLLAGE NAMES SEVERAL MODULES, SO THE FIRST LINE IS NOT THE ANSWER.
  // This read the first `%%bd_module` line, which is right for every ordinary
  // script and wrong for a collage the moment the picture is not the first
  // block. Reversing the blocks to put the figure ON TOP made the first line
  // `%%bd_module text`, so bdSameModule compared 'text' against the module's
  // own 'bd_V_Kolam3D', refused the match, and the exploration recorder
  // dropped every announcement — while the identical collage in the other
  // order worked. Reported as "002 does not start with the current slider
  // settings; 001 was working correctly in that regard".
  //
  // What callers mean by "which module is this script about" is the module
  // LOADED IN THE IFRAME, which for a collage is its visual slot — not
  // whichever block the author happened to write first. Order is the stacking
  // order and must not also be an identity.
  const c = parseCollage(s);
  if (c) {
    const vis = collageSlot(c, 'visual');
    return vis ? vis.moduleId : null;   // text-only collage: honestly unknown
  }
  const m = /^%%bd_(?:p_)?module[ \t]+(\S+)/m.exec(s);
  return m ? m[1] : null;
}
// Two scripts may be exchanged only if they do not name DIFFERENT modules.
// Unknown on either side is permitted: a card may legitimately hold text with
// no module line at all, and refusing those would break the ordinary case.
function bdSameModule(a, b) {
  const x = bdModuleOf(a), y = bdModuleOf(b);
  if (!x || !y || x === y) return true;
  // ── A COLLAGE NAMES SEVERAL MODULES (2026-10-11) ─────────────────────────
  // bdModuleOf reports a collage's VISUAL slot, which was right for the module
  // in #visual-iframe and silently wrong for every other slot: a MUSIC slot's
  // announcement looked like it came from a different module, so the
  // exploration recorder dropped it and the card writer skipped it. Reported as
  // "the fractal steppers are not syncing with the script".
  //
  // An announcement from ANY of a collage's slots is about that collage. Asked
  // of both sides, because this is called with the arguments either way round
  // at different sites.
  const ca = parseCollage(a), cb = parseCollage(b);
  if (cb && cb.blocks.some((bl) => bl.moduleId === x)) return true;
  if (ca && ca.blocks.some((bl) => bl.moduleId === y)) return true;
  return false;
}
// What the last token was minted for. Needed because a viewer announcing
// itself does not say which module it is — the relay's av_request_state
// carries no id — and a spare must be minted for the same kind of viewer.
let avLastModuleId = null;

// ── The exploration survives wandering off (2026-09-16) ─────────────────────
//
// Opening a module node calls loadModuleForNode, which posts the node's SAVED
// text to the module and pushes that same saved text to any viewer. So walking
// away to read something and coming back destroyed whatever you had explored
// with the steppers — in BOTH places at once, and on desktop, where nothing
// was ever suspended and BD had the explored state the whole time. It was
// arriving in bd_av_state on every render and being thrown away.
//
// So keep it. Keyed by node, because wandering between two Kolam nodes must
// not cross their states over.
//
// Deliberately IN MEMORY ONLY. An exploration is not an edit: the node's text
// stays the authored record, the Down button still loads it, and nothing here
// ever reaches the database.
const explorationByNode = new Map();   // nodeId -> latest live script
// Why the last exploration record was refused, and how many times running —
// so the log says it on change and every 50th rather than once or never.
let bdExpRejectWhy = null;
let bdExpRejects   = 0;
const savedByNode       = new Map();   // nodeId -> the node's authored text
let   avNodeId = null;                 // node whose script the module is showing

// Only the VALUES move. The saved text supplies the structure — the score
// block, the %%bd_module line, anything the author wrote — and a directive is
// restored only if the saved text already has that directive, so an
// exploration can never introduce a line the node does not have. That is the
// "state for the steppers, not for the script" rule, enforced here rather than
// trusted to the sender.
//
// Single-line directives only. A bracket block (%%bd_score [ … %%bd_]) is
// structure, not a stepper, and must come from the node.
// ── Seeing through the _p_ mark (2026-09-22) ────────────────────────────────
//
// A directive may be written %%bd_p_<name> to say "give this one a user
// control". The mark is PRESENTATION: it never changes what the directive
// means, and a directive whose control is hidden must still be read and
// applied. So every place that matches a directive BY NAME has to see through
// it, and every place that rebuilds a line has to put back the form it found.
//
// Introduced BEFORE any script carries a mark, deliberately. The alternative —
// marking scripts first and fixing the matchers afterwards — breaks things
// that fail silently, AV_CLOCK_LINES worst of all: it names the clock-driven
// directives literally, and if one of them stopped matching, every drift frame
// carrying it would read as a human change and be pushed to the viewer.
// (2026-09-27: that is no longer hypothetical — see the note on AV_CLOCK_LINES.
// Adding a clock to a module means adding its directive THERE.) That is last week's iOS smoothness
// work undone, with no error to notice.
//
// Groups: 1 = the mark ('p_' or undefined), 2 = the bare name, 3 = the value.
const BD_DIRECTIVE_RE = /^%%bd_(p_)?([A-Za-z_]+)[ \t]+(.*)$/;

// One named directive, marked or not. Callers that REPLACE with it must keep
// the matched line's own prefix — see avWithClockDrivenFrom.
function bdNameRe(name, flags) {
  return new RegExp('^%%bd_(?:p_)?' + name + '[ \t]+.*$', flags || 'm');
}

function mergeExploredValues(savedText, exploredText) {
  if (typeof savedText !== 'string' || typeof exploredText !== 'string') return savedText;
  const values = new Map();
  const exploredMarks = new Map();
  exploredText.split('\n').forEach((line) => {
    const m = BD_DIRECTIVE_RE.exec(line);
    if (!m) return;
    // Keyed by the BARE name: the two scripts may mark the same directive
    // differently, and a value is a value either way.
    const name = m[2], value = m[3];
    if (name === 'module' || value.trim() === '[' || name === ']') return;
    values.set(name, value);
    exploredMarks.set(name, m[1] || '');
  });
  let changed = 0;
  const out = savedText.split('\n').map((line) => {
    const m = BD_DIRECTIVE_RE.exec(line);
    if (!m) return line;
    const mark = m[1] || '', name = m[2];
    if (name === 'module' || m[3].trim() === '[') return line;
    if (!values.has(name)) return line;
    const next = values.get(name);
    // A MARK CHANGE IS A CHANGE. This compared values alone, so adding a p_
    // without touching the number — which is exactly how anyone turns a
    // control on — was skipped as "nothing to do" and the mark was lost on
    // every merge.
    const wasMark = m[1] || '';
    const nowMark = exploredMarks.get(name) || '';
    if (next === m[3] && nowMark === wasMark) return line;
    changed += 1;
    // The EXPLORED line's mark wins — reversed 2026-09-23, having shipped the
    // other way round that morning.
    //
    // The first rule said the saved line's mark wins, reasoning that an
    // exploration carries values and should not restyle the controls. True of
    // a viewer, and wrong about where authoring happens: the script IS the
    // source of truth and it lives in the card, while savedText is whatever
    // Memgraph last stored. So hand-editing %%bd_symmetry to %%bd_p_symmetry
    // reached the module, came back through here, and was silently reverted —
    // 304 chars in, 302 out, on every merge. A mark could never be authored at
    // all without first saving the node.
    //
    // The cost, stated: a viewer's reported script can now change which
    // controls the host shows. It still cannot introduce a directive — only
    // lines already present are rewritten — so the blast radius is which
    // steppers appear, not what the script contains.
    // Outright, not `saved || explored`: with the fallback the wrong way round
    // a SAVED mark would survive the user REMOVING it, and removing a mark to
    // shed a control is the whole point of the feature.
    const keepMark = nowMark;
    return '%%bd_' + keepMark + name + ' ' + next;
  }).join('\n');
  return changed ? out : savedText;
}

// ── While drift runs, the ANGLE belongs to the viewer ────────────────────────
//
// 2026-09-16, fixing "on iOS the AV jumps backwards about every 5 seconds".
//
// Angle drift is animated by the RENDERER, on its own timer. The viewer runs
// the same renderer from the same script, so it is already advancing the angle
// itself, correctly, without being told. Pushing our angle at it 5-10 times a
// second therefore carries no information — it can only ever overwrite the
// viewer's own smoothly advancing value with ours.
//
// On a desktop that is invisible: both windows are foreground, both timers run
// at full speed, so the two angles agree and the overwrite lands on the value
// already there. On iOS window.open gives a TAB, not a window, so BD is a
// BACKGROUND tab — and Safari throttles or suspends background timers. BD's
// angle then stops advancing while the viewer's keeps going. Every time iOS
// lets BD run, it pushes an angle from several seconds ago and the viewer
// SNAPS BACK to it. Hence a backward jump, hence only on iOS, hence roughly
// every 5 seconds: that is the wake-up interval, not anything in our code.
//
// So: while drift is running, suppress a push whose ONLY difference is the
// angle triple. Everything else — symmetry, colour, step, the drift rate
// itself, and the angle when drift is OFF — still goes straight through.
//
// A pleasant side effect: it removes 5-10 socket messages a second through
// Cloudflare for as long as drift runs, which on a phone is radio wake-ups
// and battery spent to make the picture worse.
// Every directive a RECEIVER advances from its OWN clock, given the same script.
// A drift frame that differs only in these is the sender's clock talking, and
// pushing it makes the viewer jump backwards to a value up to a second stale.
//
// 2026-09-27 — this was AV_ANGLE_LINES and named the angle triple alone. It was
// right when angle drift was the only automatic movement in BD, and the comment
// above it even said the failure mode out loud: "if it stopped matching, every
// drift frame would read as a human change and be pushed to the viewer". That is
// exactly what then happened, twice over, when the 3D module arrived with two
// more clocks — reported as "the AV viewer makes small jerks of elevation every
// one or two seconds". The log showed 10,200 drift frames correctly declined and
// an av_push going out beside every card write anyway: the camera elevation
// differed, so the comparison said "a person did this".
//
// The angle case hid it. Angle drift is slow, so a one-second-stale angle lands
// almost where the viewer already was. A camera turning at 20 degrees a second
// is 20 degrees out, and you can see it.
//
// pitch is here for the same reason and was leaking too, unnoticed only because
// the stored node ships pitch_drift at 0.
//
// THE SPEEDS AND RATES ARE NOT HERE, deliberately — angle_drift, pitch_drift and
// cam_elevation_speed are human controls, and changing one MUST reach the
// viewer or it would keep turning at the old rate for ever. The regex relies on
// that distinction being structural: `cam_elevation` is followed by whitespace
// here, so `cam_elevation_speed` cannot match it, and `pitch` likewise cannot
// match `pitch_drift` or `step_pitch`.
const AV_CLOCK_LINES =
  /^%%bd_(?:p_)?(?:angle(?:_minutes|_seconds)?|pitch(?:_minutes|_seconds)?|cam_elevation)[ \t]+.*$/gm;
function avWithoutClockDriven(text) {
  return text.replace(AV_CLOCK_LINES, '');
}

// Take `base` — the script, which is the source of truth for every parameter —
// and put BD's CURRENT angle into it. Only where base already has that
// directive, so this can never introduce one.
//
// 2026-09-18. Needed because the two are deliberately maintained at different
// freshnesses: the script is what a viewer is sent, but its angle is
// intentionally stale, since angle-only drift changes are suppressed and the
// viewer computes its own. That is right for the running stream and wrong for
// a RESYNC, where the whole point is "make the viewer agree with BD now".
function avWithClockDrivenFrom(base, source) {
  if (typeof base !== 'string' || typeof source !== 'string') return base;
  let out = base;
  // The same list as AV_CLOCK_LINES, minus the seconds accumulators, which are
  // module-internal and never appear in a script. A resync exists to make the
  // viewer agree with BD NOW, so every deliberately-stale value has to travel —
  // and if one were left out of this list it would be the single parameter a
  // resync could not fix, which is the worst possible thing for it to be.
  ['angle', 'angle_minutes', 'pitch', 'pitch_minutes', 'cam_elevation'].forEach((name) => {
    const re = bdNameRe(name);
    const mine = re.exec(source);
    if (!mine) return;
    const here = re.exec(out);
    if (!here) return;
    // Take the VALUE from source and keep the FORM found here. Copying the
    // whole matched line across would carry source's mark with it, so a
    // resync could silently add or remove a control — a presentation change
    // smuggled in by a value update.
    const value = mine[0].replace(/^%%bd_(?:p_)?[A-Za-z_]+[ \t]+/, '');
    out = out.replace(re, here[0].replace(/[ \t]+.*$/, ' ' + value));
  });
  return out;
}
// (avDriftRunning lived here until 2026-09-18. It read the drift rate out of a
// script so this listener could INFER whether a frame came from the timer. The
// renderer labels frames now, and the push moved to pushScriptToAV, so nothing
// asked any more — removed rather than left lying about looking useful.)
let avSuppressed = 0;

// ── How fast does BD run when it is NOT on screen? (2026-09-16) ─────────────
//
// On a phone you can see BD or the viewer, never both, so opening the viewer
// BACKGROUNDS BD — and a backgrounded tab is throttled or suspended by the OS.
// That is what made the viewer jump backwards before the drift fix: BD's angle
// had stopped advancing while the viewer's kept going.
//
// The jump is gone, so the symptom that revealed the rate is gone with it.
// This measures the rate directly instead, and it costs nothing when the tab
// is visible.
//
// Two counters over the hidden period:
//   timers  — how many of our own 1-second intervals actually fired. The gap
//             between this and the wall clock IS the throttling.
//   frames  — how many times the renderer announced a new script. At depth
//             1-3 the drift timer renders ~10/s when BD is in front, so this
//             says what the module managed while out of sight.
//
// Reported on RETURN TO VISIBLE, never while hidden. A log line emitted by a
// suspended tab may never reach the socket at all — measuring a suspension by
// asking the suspended thing to phone home is how you measure nothing.
let bgHiddenAt   = null;
let bgTimerTicks = 0;
let bgFrames     = 0;
let bgTimer      = null;

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      bgHiddenAt = Date.now();
      bgTimerTicks = 0;
      bgFrames = 0;
      if (bgTimer) clearInterval(bgTimer);
      bgTimer = setInterval(() => { bgTimerTicks += 1; }, 1000);
    } else {
      if (bgTimer) { clearInterval(bgTimer); bgTimer = null; }
      // BD is back in front. If a viewer has been running while BD was
      // throttled or suspended, it is holding drift BD never performed — ask
      // for it before anything else pushes a staler picture at it.
      try { requestAVState(); } catch (_) {}
      if (bgHiddenAt) {
        const secs = (Date.now() - bgHiddenAt) / 1000;
        const expected = Math.floor(secs);
        const pct = expected ? Math.round((bgTimerTicks / expected) * 100) : 100;
        console.log(
          '[bg] BD hidden ' + secs.toFixed(1) + 's — ' +
          'timers ' + bgTimerTicks + '/' + expected + ' (' + pct + '% of real time), ' +
          'renderer frames ' + bgFrames + ' (' + (secs ? (bgFrames / secs).toFixed(2) : '0') +
          '/s; ~10/s at depth<=3 when in front)'
        );
        bgHiddenAt = null;
      }
    }
  });
}

if (typeof window !== 'undefined') {
  window.addEventListener('message', (e) => {
    const d = e && e.data;
    if (!d || d.type !== 'bd_av_state') return;
    const text = d.text;
    if (typeof text !== 'string') return;
    // The module's live announcement. Recorded, never pushed.
    //
    // 2026-09-18 phase 2 — the module no longer pushes to a viewer directly.
    // THE SCRIPT DOES: what reaches a viewer is what the card holds, so what
    // you see there is what you would share, save or collage. The push happens
    // in the auto-echo block, right after the card is written.
    //
    // This listener therefore only RECORDS. It must not touch avLastPushed —
    // that name means "the last script actually sent to a viewer", and it is
    // what answerAVStateRequest replies with. Writing the module's figure into
    // it made the two variables hold the same kind of thing, so pressing View
    // a second time re-sent the MODULE's state to an already-open viewer:
    // "on desktop subsequent presses of View produce weird effects, very much
    // the wrong values". Only pushToAV sets it now.
    avLastState = text;
    // Recorded only if it is about the module this node is showing. A stale
    // frame from the PREVIOUS module arriving after avNodeId has moved on
    // would otherwise be stored as this node's exploration, and pushed back
    // into the module the next time the node opened.
    if (avNodeId && bdSameModule(text, savedByNode.get(avNodeId))) {
      // ── A COLLAGE'S EXPLORATION IS THE SUM OF ITS SLOTS' ──────────────
      // explorationByNode holds ONE live script per node, which is exactly
      // right for a module node and not enough for a collage: storing the
      // music module's announcement would discard everything the visual
      // module's steppers had done, and the next announcement from the other
      // one would discard this.
      //
      // So for a collage the announcement is MERGED INTO what is already
      // there, keeping a collage-shaped record of every slot at once.
      // mergeExploredValues replaces values by bare name and leaves every
      // other line untouched, which is precisely the operation needed — the
      // same inverse that keeps the card intact.
      const prev = explorationByNode.get(avNodeId) || savedByNode.get(avNodeId);
      explorationByNode.set(avNodeId,
        parseCollage(prev) ? collageMergeBySlot(prev, text) : text);
    } else if (avNodeId) {
      // ── SAY SO (2026-10-08) ────────────────────────────────────────────
      // This guard had no voice, and its silence is exactly what hid a
      // collage's exploration never being recorded: the module played, the
      // steppers worked, the panel updated, and View quietly showed the saved
      // script. "Changes nothing I can see" again.
      //
      // Logged on CHANGE and then every 50th, per the once-only-log lesson: a
      // module announcing on drift would otherwise bury the console, and a
      // log that fires once reads as "this never happened again".
      const why = bdModuleOf(text) + ' vs ' + bdModuleOf(savedByNode.get(avNodeId));
      // Every 250th, not every 50th. Standing on a MUSIC node with a collage
      // on the card is now an ordinary thing to do, and the visual slot goes
      // on drifting behind it — so this correct refusal fires about ten times a
      // second and buried two minutes of log in 1,300 identical lines. The
      // refusal is right (the Kolam drift is not this node's exploration; the
      // card is what carries it), so what needed changing was the volume.
      bdExpRejects = (bdExpRejectWhy === why) ? bdExpRejects + 1 : 1;
      if (bdExpRejectWhy !== why || bdExpRejects % 250 === 0) {
        console.log('[AV] exploration NOT recorded for ' + avNodeId +
                    ' — module mismatch ' + why +
                    (bdExpRejects > 1 ? ' (x' + bdExpRejects + ')' : ''));
      }
      bdExpRejectWhy = why;
    }
    if (document.hidden && bgHiddenAt) bgFrames += 1;      // background-rate probe

    // Drift frames are counted only. The suppression that used to matter here
    // now lives in pushScriptToAV, where the push is; this is left because the
    // count is a useful thing to see in the log.
    if (d.fromDrift) {
      avSuppressed += 1;
      if (avSuppressed % 200 === 0) {
        console.log('[AV] drift frames left to the viewer: ' + avSuppressed);
      }
    }
  });
}

// ── Asking the viewer where things got to (2026-09-16) ──────────────────────
//
// The cache above covers everything BD could see for itself. This covers the
// one case it cannot: on a phone, looking at the viewer BACKGROUNDS BD, and
// the OS throttles or suspends it. The viewer drifts on; BD does not. Coming
// back, the viewer holds the only record of where the exploration actually
// reached.
//
// Asked on return to the foreground rather than on opening a node, because
// that is the moment BD knows it has been asleep — waiting for a re-tap would
// show stale steppers until the user happened to provide one.
//
// The answer is merged the same way a cached exploration is: values only, onto
// the node's saved text. So a viewer cannot introduce a directive, cannot
// touch the score block, and cannot reach the card — the Down button still
// loads what the author wrote. A read-only viewer stays read-only even when
// BD is listening to it.
let avPullPending = null;   // { nodeId, timer } — cleared on answer or timeout

function requestAVState(moduleId) {
  const ws = window.__bdWsRef && window.__bdWsRef.current;
  if (!ws || !ws.connected) return;
  if (!avNodeId) return;                       // nothing to reconcile against
  if (avPullPending) return;                   // one in flight is enough
  // A viewer window can be closed without BD ever hearing about it, so an
  // unanswered ask must expire rather than leave BD waiting on a ghost.
  avPullPending = {
    nodeId: avNodeId,
    timer: setTimeout(() => {
      if (avPullPending) console.log('[AV] no answer from a viewer — carrying on with what BD has');
      avPullPending = null;
    }, 1200)
  };
  try { ws.emit('msg', { type: 'av_pull', moduleId: moduleId || undefined }); } catch (_) {}
}
window.bdRequestAVState = requestAVState;

function applyAVStateReport(msg) {
  const pending = avPullPending;
  if (!pending) return;                        // unsolicited: ignore
  clearTimeout(pending.timer);
  avPullPending = null;
  if (!msg || typeof msg.script !== 'string' || !msg.script) return;
  // Verify it is about the node we asked about. The viewer echoes the id BD
  // gave it at launch; if it names a different node, it is showing something
  // else and its state is not ours to adopt.
  if (msg.nodeId && msg.nodeId !== pending.nodeId) {
    console.log('[AV] viewer is showing ' + msg.nodeId + ', not ' + pending.nodeId + ' — ignored');
    return;
  }
  explorationByNode.set(pending.nodeId, msg.script);
  // Apply it only if the module is still showing that node.
  if (avNodeId !== pending.nodeId) return;
  const savedText = savedByNode.get(pending.nodeId);
  if (!savedText) return;
  const merged = mergeExploredValues(savedText, msg.script);
  const frame = document.getElementById('visual-iframe');
  if (!frame || !frame.contentWindow) return;
  try {
    frame.contentWindow.postMessage({ type: 'bd_script_update', script: merged }, '*');
    console.log('[AV] adopted the viewer\'s state for ' + pending.nodeId);
  } catch (_) {}
}

// ── Re-issuing a token to a viewer whose own has been spent (2026-09-17) ────
//
// An MST is single-use, so a viewer that drops for longer than the server's
// 60-second recovery window can never reconnect: every retry re-runs the
// handshake against a token that no longer exists. Observed as a viewer and a
// BD both drawing happily, out of sync, silently out of contact, after 45
// minutes.
//
// The viewer asks us for another. Only BD can mint one, which is unchanged —
// this is a request, not the viewer helping itself.
//
// Three things narrow it, and all three matter:
//   · SAME ORIGIN only. A viewer we served is same-origin; a third-party
//     viewer is not and will not be answered — for those the honest answer is
//     still "press View again", and the message says so.
//   · Only a window WE OPENED. avWindows holds the handles, so a same-origin
//     page that merely guessed the message shape gets nothing.
//   · The reply is aimed at our own origin, so it is not readable elsewhere.
//
// The token itself is minted by the server exactly as the first one was, with
// the same TTL and the same single use. Nothing is loosened; the viewer simply
// gets a new one instead of being stranded with a dead one.
if (typeof window !== 'undefined') {
  window.addEventListener('message', async (e) => {
    if (e.origin !== window.location.origin) return;
    const d = e && e.data;
    if (!d || d.type !== 'bd_av_token_request') return;

    let known = false;
    try {
      for (const w of avWindows.values()) if (w === e.source) { known = true; break; }
    } catch (_) {}
    if (!known) {
      console.warn('[AV] token asked for by a window BD did not open — refused');
      return;
    }

    const moduleId = typeof d.moduleId === 'string' ? d.moduleId : null;
    if (!window.bdRequestModuleToken) return;
    const token = await window.bdRequestModuleToken(moduleId);
    if (!token) { console.warn('[AV] could not mint a replacement token'); return; }
    try {
      e.source.postMessage({ type: 'bd_av_token', token }, window.location.origin);
      console.log('[AV] re-issued a token to the ' + (moduleId || 'untyped') + ' viewer');
    } catch (err) {
      console.warn('[AV] could not hand the replacement token over', err);
    }
  });
}

function pushToAV(script, moduleId) {
  try {
    if (typeof script !== 'string' || !script) return;
    avLastPushed = script;          // so a viewer that asks later can be answered
    const ws = window.__bdWsRef && window.__bdWsRef.current;
    if (!ws || !ws.connected) return;
    // moduleId names the kind of viewer this is for; the server declines to
    // deliver it to a viewer of another type. Derived from the script itself
    // when the caller does not say, so no call site can forget to label one.
    const forType = moduleId || (typeof parseModuleId === 'function' ? parseModuleId(script) : null);
    // nodeId travels with EVERY push — 2026-09-17.
    //
    // The viewer FOLLOWS BD from node to node, so the id handed over in the
    // launch URL goes stale the moment it follows. It would then report the
    // node it was launched from while showing a different one, BD would see a
    // mismatch and refuse to adopt, and the resync would quietly stop working
    // after the first change of node. Safe, but silently useless — the worst
    // kind of wrong. So the viewer is told which node each script belongs to,
    // and echoes back whichever it last received.
    ws.emit('msg', {
      type: 'av_push',
      moduleId: forType || undefined,
      payload: { script, nodeId: avNodeId || null }
    });
  } catch (_) { /* a viewer is an extra, never a reason to break the main path */ }
}


// ── THE PERMANENT NODE URL — /n/<uuid> ───────────────────────────────────────
//
// Every node has carried `url: 'butterflydreaming.org/n/<uuid>'` since MM1
// (bd_tool.js URL_PREFIX), and until 2026-10-23 nothing resolved it. BD's own
// deep links are STATE BLOBS — ?data= / #data= / ?j= carry a script, naming a
// reading of a node rather than the node — so the project had a durable
// identity with no address. server.js now serves the SPA for this path and
// leaves the uuid in the bar; these three functions read and write it.
//
// MATCHED ON THE PATH, NEVER THE HOST. The stored stem says .org, the tunnel
// serves graph.virtualfictions.uk and butterflydreaming.net, and all three name
// the same node. Nothing rewrites the stored `url` — that is identity, and
// "correcting" the stem would break every link already in the wild.
// ONE definition of the uuid shape. It is wanted in three places here — the
// path on arrival, the uuid inside a stored url, and the link builder — and a
// pattern written three times is a pattern that gets corrected once. server.js
// holds a fourth copy for its route guard and cannot share this one; each
// comment names the other.
const UUID_SRC     = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const UUID_IN_PATH = new RegExp('^/n/(' + UUID_SRC + ')$', 'i');
const UUID_AT_END  = new RegExp('(' + UUID_SRC + ')\\s*$', 'i');

const NODE_URL_UUID = (() => {
  try {
    const m = String(location.pathname || '').match(UUID_IN_PATH);
    return m ? m[1].toLowerCase() : null;
  } catch (_) { return null; }
})();

// ?view=1, READ AT LOAD — and it has to be, for the same reason
// ARRIVED_VIA_LINK is: by the time the arrival handler acts, the flag is gone.
// syncAddressBar replaces the URL with the bare /n/<uuid> during the open, so a
// handler reading location.search afterwards finds nothing and View never
// fires. Symptom: a ?view=1 link lands on the text with the flag stripped from
// the bar — one cause, looking like two faults.
//
// The bar is left bare deliberately. A flag in the address bar would have to
// track View being toggled afterwards, which happens in a scope the arrival
// cannot reach, so it would soon be telling the opposite of the truth. Copy
// Link supplies the flag instead, from the live view-active class.
const NODE_URL_VIEW = (() => {
  try { return new URLSearchParams(location.search).get('view') === '1'; }
  catch (_) { return false; }
})();

// ?mode=create — ARRIVE IN CREATE (the author's request, 2026-11-13). The
// second bounded flag, read here AT LOAD for the same reason as ?view=1 above:
// syncAddressBar rewrites the bar during the open. A bare link stays Browse.
// It grants nothing: Create shows the whole script, but SAVING still needs the
// curation code, which the server checks.
const NODE_URL_CREATE = (() => {
  try { return new URLSearchParams(location.search).get('mode') === 'create'; }
  catch (_) { return false; }
})();

// The flags a node link carries, from the LIVE state: ?mode=create while the
// radio says Create, ?view=1 while View is open — BOTH when View was entered
// from Create, so the recipient sees the graphic first and Back lands them in
// Create (agreed 2026-11-13). Order is fixed so the same state is always the
// same link. 21 characters at most, far under the 659 ceiling.
function nodeLinkQuery(view, create) {
  const q = [];
  if (create) q.push('mode=create');
  if (view)   q.push('view=1');
  return q.length ? '?' + q.join('&') : '';
}

// The uuid out of a node's stored url — the LAST path segment, for the
// host-independence reason above.
function nodeUuid(node) {
  try {
    const u = node && node.data && node.data('url');
    if (typeof u !== 'string') return null;
    const m = u.match(UUID_AT_END);
    return m ? m[1].toLowerCase() : null;
  } catch (_) { return null; }
}

// The permanent URL of a node built from a STORED url STRING rather than a cy
// node — the shape the card and payload builders already have to hand.
//
// `view` appends the one flag a public link may carry: ?view=1 arrives with the
// graphic showing, and without it a module node shows its prose in Browse (the
// author's rule, 2026-10-23). That is state in a URL, which BD has just
// retired — but BOUNDED state. What made the old links unreliable was an
// UNBOUNDED payload crossing Apple's 659-character data-detector ceiling, which
// the median BD state link did at 1,042 chars. Six characters leaves this one
// nine times under it.
function canonicalUrlFromStored(storedUrl, opts) {
  if (typeof storedUrl !== 'string') return null;
  const m = storedUrl.match(UUID_AT_END);
  if (!m) return null;
  return window.location.origin + '/n/' + m[1].toLowerCase() +
         nodeLinkQuery(!!(opts && opts.view), !!(opts && opts.create));
}

// The link a reader can copy, in the host they are ACTUALLY using — built from
// location.origin, so .net and graph.virtualfictions.uk each hand out their own
// name and neither is hardcoded here.
function canonicalNodeUrl(node) {
  const id = nodeUuid(node);
  if (!id) return null;
  // THE BAR IS A LINK, NOT A STATUS DISPLAY — the author's correction,
  // 2026-10-23. The first cut stripped ?view=1 on arrival, reasoning that a
  // flag in the bar would contradict the screen once View was closed. But
  // "this link opens the graphic" stays TRUE after you press Back, and leaving
  // the flag in the bar is what lets someone copy-paste the graphic to another
  // person — the whole point of a permanent URL. So the bar carries the flag
  // while View is open and drops it on the way out.
  const view = document.body.classList.contains('view-active');
  return window.location.origin + '/n/' + id +
         nodeLinkQuery(view, bdViewMode === 'create');
}

// ── IS WHAT YOU ARE LOOKING AT STILL THE SAVED NODE? ────────────────────────
//
// A node URL names the node AS STORED. Someone who has worked the steppers is
// looking at their own exploration, so a button saying "copy link" is lying by
// omission — technically accurate, and useless to the person who shares it.
// The author's catch, 2026-10-23.
//
// Compared rather than assumed: the payload's script is the CURRENT card text,
// and its own tier-3 fallback is the node's `text`, so a node with no card text
// compares equal and raises nothing. Normalised per line, because trailing
// space and blank lines are not changes a reader made.
function scriptsDiffer(a, b) {
  const norm = (t) => String(t || '')
    .split('\n').map(l => l.trim()).filter(Boolean).join('\n');
  const na = norm(a), nb = norm(b);
  if (!na || !nb) return false;     // nothing to compare is not a divergence
  return na !== nb;
}

// The notice itself — shown ONLY when something has actually diverged, so it is
// never noise. Deliberately NOT a blocking alert: View is where someone sits
// and watches the figure move, and a modal demanding OK interrupts exactly the
// state the module exists to produce. withUpdatePrompt was removed from this
// button hours earlier for being friction; an unconditional dialog would be
// walking straight back.
function showCopyScopeNotice(opts) {
  const isModule = !!(opts && opts.isModule);
  const inView   = !!(opts && opts.inView);
  try {
    document.getElementById('copy-scope-notice')?.remove();

    // THE THIRD SENTENCE ADVERTISES A DIRECTION, NOT A FEATURE — the author's
    // decision, 2026-10-24: *"although pairing in order to save a new node is
    // not currently onstream i think it is useful for current visitors to see
    // what the system is moving towards."*
    //
    // What does NOT exist, checked against the code and recorded so a later
    // session does not promote this to an instruction:
    //
    //   · `edit_clone_cluster` matches `(c:Cluster {name: $newName})` and the
    //     client sends `sourceCluster` — Cluster-only. A module node, or any
    //     content node, cannot be cloned into one of your own.
    //   · Sv writes over THIS node's text — the opposite of what an explorer
    //     wants, and not "your own node" either.
    //   · Pairing is not a write credential: every write handler checks
    //     curationCodeOk, a different code from pairCodePresent(). Pairing
    //     shares a position with another reader.
    //
    // So it is worded as PLANNED. The author's draft said "consider saving new
    // work as a node", which reads as an instruction — a paired reader would go
    // looking for a control that is not there, and a notice whose whole purpose
    // is to correct a false expectation must not create a second one.
    //
    // Shown to EVERYONE and not gated, deliberately: the point is to show where
    // the system is going, and a public visitor is exactly the reader that is
    // meant for. Gating it on pairing would also be the third different gate
    // tried on one sentence — see [the two above] — and the sentence is
    // self-conditional anyway. When the capability lands, this becomes an
    // instruction and gains a real gate: the availability of that path.

    const box = document.createElement('div');
    box.id = 'copy-scope-notice';

    const head = document.createElement('p');
    head.className = 'csn-head';
    head.textContent = 'Copied — this link points to the saved node, not to your changes.';

    // "SWITCH TO CREATE" IS REDUNDANT — the author's point, and it follows from
    // this notice's own trigger. The steppers and the card are only reachable in
    // Create, so anyone whose script has diverged from the node was ALREADY in
    // Create; pressing Back from View returns them there. Telling someone to go
    // where they are standing reads as not knowing where they are.
    //
    // The rest is context-sensitive for the same reason: from View there is a
    // Back to press, and from the graph side there is not.
    const body = document.createElement('p');
    body.textContent = (isModule
      ? 'Your stepper settings live only in this browser. '
      : 'Your edits live only in this browser. ') +
      (inView ? 'To keep them, press Back and copy the script from the card.'
              : 'To keep them, copy the script from the card itself.') +
      ' Planned: readers working in a pair will be able to save new work as a node of its own.';

    const ok = document.createElement('button');
    ok.type = 'button';
    ok.textContent = 'Got it';
    ok.addEventListener('click', () => box.remove());

    box.appendChild(head);
    box.appendChild(body);
    box.appendChild(ok);
    document.body.appendChild(box);
  } catch (err) {
    // A notice is an extra. Never let it cost the copy that just succeeded.
    console.warn('[copy-scope] could not show the notice', err);
  }
}

// A NOTICE MUST NOT OUTLIVE THE STATE IT DESCRIBES. Reported by the author: it
// was still sitting there after Back from View, over the Create preview, where
// its own words ("press Back") had stopped being true. So it is dismissed on
// every View toggle and on opening another node — the three ways out of the
// situation it is talking about.
function dismissCopyScopeNotice() {
  try { document.getElementById('copy-scope-notice')?.remove(); } catch (_) {}
}

// Keep the address bar on the node being read, so the browser's own URL IS the
// permanent link and copying it needs no button.
//
// replaceState, NOT pushState. BD has its own Back button and its own
// breadcrumb stack; a history entry per node would put the browser's Back in
// competition with them, walking a second invisible trail. This changes what
// the bar SAYS without touching what Back DOES.
//
// Silent on a node with no url — the corpus holds 84 label-less orphan edge
// endpoints with none. Leaving the previous canonical URL in the bar beats
// replacing it with something that resolves to nothing.
function syncAddressBar(node) {
  try {
    // NOT AT BOOT. primeRootReading opens Root without the user asking, and
    // Root HAS a url (butterflydreaming.org/n/8ff97087-…), so without this the
    // bar rewrote itself from `butterflydreaming.net` to a uuid during load,
    // before the visitor had touched anything. Typing the plain domain must
    // leave the plain domain in the bar: it is the canonical way in, and the
    // address bar should name DELIBERATE navigation, not a boot step.
    if (bootPriming) return;
    const url = canonicalNodeUrl(node);
    if (!url || window.location.href === url) return;
    history.replaceState({}, '', url);
  } catch (_) { /* a tidy address bar is never a reason to break navigation */ }
}

// A /n/<uuid> arrival counts as a deep link: see the ROOT_ARRIVAL_MESSAGE note
// above — this visitor has not had Root's opening either.
const ARRIVED_VIA_LINK = (() => {
  try {
    const p = new URLSearchParams(location.search);
    return !!(p.get('j') || p.get('data')) ||
           String(location.hash || '').startsWith('#data=') ||
           NODE_URL_UUID !== null;
  } catch (_) { return NODE_URL_UUID !== null; }
})();
const HALO_THIN = 0.8;   // px — the base ring width; selected states step off it (SEL_WIDTH_MUL)
const HALO_FAT  = 4;     // px
// 2026-08-29 — TWO TIERS, not three. The predecessor is no longer signalled at
// all: with amber and blue both carrying a scale, three levels in two colours
// was six things to tell apart, and the middle one earned the least. What is
// left answers one question — is this the node you are on, or not.
//
// The rest rises 0.2 -> 0.5 as a consequence: it no longer has to leave room
// beneath a middle tier, so it can simply be visible.
// 2026-08-30 — FULL opacity on the two centres. At 0.85 they were washed out:
// the centre is the one thing that should read as its actual colour rather than
// as a version of it, and the resting tier at 0.7 no longer leaves it much room
// to be brighter THAN. The extra pixel of width carries the rest of the
// distinction.
const LOCAL_HALO_CURRENT = 1.0;    // the node you are on
// Near the centre's own strength. The tiers barely differ in opacity now,
// deliberately: they differ in WIDTH, which is the channel that does not cost
// the colour anything.
const LOCAL_HALO_REST    = 0.9;    // everything else in your view

// 2026-08-29 — the REMOTE resting tier is separately settable, and quieter.
// The overlap covers a lot of nodes at once — every node you and your partner
// both happen to be looking at — so at the local value it reads as a second
// full-strength scheme competing with your own rather than as an annotation on
// it. Their CURRENT node keeps the same prominence as yours; it is the one
// piece of remote information worth as much as a local one.
const REMOTE_HALO_CURRENT = LOCAL_HALO_CURRENT;
const REMOTE_HALO_REST    = 0.9;

// 2026-08-30 — the route arrow is a LIGHTER blue than the remote halo, and its
// own constant rather than a shade of MARK_BLUE.
//
// They say different things. The halo means "your partner is here"; the arrow
// means "go this way to reach them". Sharing one colour read as one signal at
// two weights — and now the arrow is the boldest thing on screen, at the halo's
// own blue it looked like a halo that had stretched.
//
// Only the edge and its head take this. Every node halo keeps MARK_BLUE.
const MARK_ROUTE = '#9FD0FF';

// 2026-08-31 — STATE IS ACHROMATIC. The rings are white; only their OPACITY,
// WIDTH and POSITION carry meaning.
//
// The user's judgement, and it is the sharpest simplification yet: colour was
// doing two unrelated jobs at once — the labels use it for CONTENT (which family
// a node belongs to) and the rings were using it for STATE (whose view it is in).
// Two vocabularies in one channel is confusing however well it is explained, and
// the explanation is itself the tell.
//
// So content keeps colour and state gives it up. One white, and:
//
//   inner ring, opaque          this is in YOUR view
//   outer ring, 0.5             your partner can see it too
//   outer ring, 0.75            your partner is ON it
//   outer ring, opaque, x1.5    you are both on it — the target
//
// Position separates the two rings (inner is the border, outer the outline), so
// a node can say both things at once without either needing a hue.
// 2026-08-31 — INVERTED. Yours is the QUIET ring now and theirs the strong one,
// which puts the weight where the information is: you already know where you
// are, so the ring with something to tell you should be the louder.
//
//   inner, 0.5, 1px            in YOUR view          (reads as grey)
//   outer, 0.8, 1px            they can see it too
//   outer, 0.8, 2px            they are ON it        — WIDTH, not opacity
//   inner 0.5 + outer 1.0, 2px  you are both on it   — the target
//
// Their centre differs from their ordinary presence in ONE property, width.
// Two states that differ in one property read as a scale; differing in two read
// as two unrelated marks.
const MARK_RING       = '#ffffff';
const RING_LOCAL      = 0.5;    // inner: it is in your view
const RING_REMOTE     = 0.8;    // outer: they can see it
const RING_SNAP       = 1.0;    // outer: you are both on it
// The route's shadow: faint at the node you are leaving, brightening by an even
// step at each hop until it reaches the ordinary remote strength at the far end.
// Distance becomes something you can see rather than count.
const RING_ROUTE_MIN  = 0.2;

// Module scope because applySeqSignals and runLayout live out here while the
// route state lives inside setupInteractions. Set in exactly two places —
// showRouteToPartner and exitRouteView — so it cannot drift from routeActive.
let ROUTE_VIEW_ACTIVE = false;

// The FILTERING CLUSTER's id, mirrored out here because applySeqSignals is module
// scope while lastClusterNode lives inside setupInteractions. Same arrangement,
// and the same reason, as ROUTE_VIEW_ACTIVE.
let FILTER_CLUSTER_ID = null;
const SEL_WIDTH_MUL   = 2;      // their centre widens the OUTER ring
// 2026-08-31 — yours widens the INNER ring by FOUR, not two. The two rings are
// not at the same opacity — 0.5 inside against 0.8 outside — so equal multipliers
// do not buy equal visibility, and at 2x the inner step was 0.5px to 1px, which
// the user could barely see. Compensating for the opacity is the principled
// thing here, not a break in the symmetry.
const SEL_MUL_IN      = 4;
// 2026-08-31 — the snap gets 50% more again, so the rare state is not merely one
// step up from a common one. Derived from SEL_WIDTH_MUL rather than written as 3:
// the snap should stay proportionally louder than their centre whatever that is
// set to, and a bare literal would silently lose that the next time either moves.
const SNAP_WIDTH_MUL  = SEL_WIDTH_MUL * 1.5;

const EDGE_COLOURS = {
  CHILD:         '#4A8C4F',
  CONTAINS:      '#444444',
  DESCENDS_FROM: '#444444',
};

// ── Modes: three become two (2026-09-29) ──────────────────────────────────
//
// The RADIO is now browse | create. The module layout is NOT a mode: it is
// decided by the NODE and rides underneath whichever mode is selected. So you
// never "leave Player" — you navigate away from a module node, which is the
// whole point (CollagePlanStarted_2026-09-22.md §3). The 09-22 card overwrite
// happened because leaving Player hid the module without unloading it and the
// echo did not know which mode it was in; with no leaving, there is nothing to
// be wrong about.
//
// edit-active is ORTHOGONAL to player-active now. It has to be: Player and Edit
// had opposite layouts and were mutually exclusive, so merging them without
// this would leave a module node with no route to the compose controls — the
// Edit radio was the only one.
//
// AT MODULE SCOPE, DELIBERATELY. The state and these two setters are read by
// updateSendBtn, which is NOT inside init() — the existing comment on the
// bd:force-nodes-mode listener says so in as many words, and that listener
// exists only to bridge the two scopes. Declaring them in init() would have
// been a ReferenceError from updateSendBtn and a TDZ error from anything in
// init() running before the declaration. applyView stays in init(), because it
// touches cyEl / visualIframe / positionCyEl / loadModuleForNode, and is
// reached through one event.
let bdViewMode     = 'browse';   // the radio
let bdModuleLayout = false;      // is the module iframe showing
let bdNodeHasModule = false;     // does the node in play carry a module script
// ...and does that module actually HAVE steppers? `%%bd_module text` carries no
// controls, so the two questions are different — see where this is computed.
let bdNodeHasSteppers = false;
let bdModeBeforeView = null;     // the mode View was pressed from — see av_return

function moduleLayoutActive() { return bdModuleLayout; }

function requestViewApply() {
  document.dispatchEvent(new CustomEvent('bd:view-apply'));
}

function setModuleLayout(on) {
  const next = !!on;
  if (next === bdModuleLayout) return;     // updateSendBtn calls this often
  bdModuleLayout = next;
  requestViewApply();
}

// Legacy names still arrive from deep links and half a dozen call sites.
// MAPPED rather than renamed at every site, so this change cannot break a path
// by missing one.
function setViewMode(mode) {
  if      (mode === 'nodes')  { bdViewMode = 'browse'; bdModuleLayout = false; }
  else if (mode === 'edit')   { bdViewMode = 'create'; bdModuleLayout = false; }
  // 'player' now means BOTH — the module surface is Create's, so the alias
  // matches what the auto-transition does. Leaving the mode alone here would
  // recreate browse + module, the state Browse is defined not to have.
  else if (mode === 'player') { bdViewMode = 'create'; bdModuleLayout = true; }
  // 2026-09-29, revised the same day after testing. Browse is the GRAPH,
  // always — selecting it clears the module layout.
  //
  // The first cut kept the mode and the layout fully independent, which read
  // well on paper and left a hole in practice: on a module node, Browse kept
  // the module on screen, so the radio stopped being the way back to the graph
  // that it has always been, and the only escape was #back-btn. That is step 3
  // of the plan arriving uninvited.
  //
  // It is also the honest label. Until Browse can show a module BARE (step 2,
  // `hideControls`), a module on screen means the module's own steppers are on
  // screen — which is Create's surface. So a module node belongs in Create for
  // now, and the auto-transition says so by switching the mode.
  //
  // At step 2 this inverts: Browse gains the bare module, the radio stops being
  // an escape, and the back button becomes the way out. That is exactly why
  // step 3 is scheduled after step 2 and not before.
  else if (mode === 'browse') { bdViewMode = 'browse'; bdModuleLayout = false; }
  // Pressing Create while standing on a module node brings the module up. The
  // node decides the layout; the mode decides whether the layout is offered.
  else if (mode === 'create') { bdViewMode = 'create'; bdModuleLayout = bdNodeHasModule; }
  else return;
  // Keep the radio showing the truth, so no caller has to set .checked too.
  const r = document.querySelector('#view-mode-toggle input[value="' + bdViewMode + '"]');
  if (r && !r.checked) r.checked = true;
  requestViewApply();
}

let editModeUnlocked      = false;
let editModeActive        = false;
let editSelectedClusterId  = null;
let editSelectedTextNodeId = null;
let chipGridParams         = null;
let chatModeActive         = true;   // 2026-07-15 — always on; chat panel is a permanent communication window. Kept as a variable for existing gates (routeNodeText, positionCyEl fallback, etc.); no longer toggled.

// 2026-07-23 — boot-helper sequence gate. RETIRED 2026-07-25 as part of
// the chunked-UX consolidation. Root's own text (via %%bd_chunk directives)
// now handles onboarding directly. The server-side queue is still in place
// but its call from enter_chat is commented out; this client flag was
// referenced by routeNodeText's Root-tap override and by the buddy_card
// receiver. Both branches now dead-simple since the flag is always false.
// See CHANGELOG 2026-07-25 for the retirement rationale.
// let bootHelperMoreAvailable = false;   // removed

// 2026-07-24 — one-gesture UX. Node text is split into chunks on lines that
// contain exactly `%%bd_chunk`; each single tap on the main canvas reveals
// the next chunk. Switching to a different node resets the sequence. Past
// the last chunk, the tap navigates into the node (or reshows the last
// chunk if the node has no descendants). Double-tap is retired.
//
// readingState = { nodeId, chunkIndex, chunks, hasDescendants } while a
// node's chunk sequence is being read. Cleared when the sequence completes
// (navigate) or when a different node is tapped (fresh sequence starts).
let readingState = null;

// 2026-08-16 — Unified Focus Model (see unified_focus_spec.md). When on, ONE
// tap on a non-Root node reveals its text card AND expands its neighbourhood
// together, instead of the tap-through-chunks-then-navigate rhythm. Root is
// always excluded — it runs the staged boot (message 0 → message 1 + Settling)
// regardless of this flag.
//
// Migration step 7 (2026-08-16) — now ON by default for everyone. Unified
// one-tap is behaviourally the same outputs the old two-tap flow produced
// (fresh tap's text card + past-last tap's navigateInto), collapsed into one
// tap with a single breadcrumb. Escape hatch: append ?uf=0 to fall back to
// the legacy tap-through-chunks-then-navigate behaviour if anything misbehaves.
const UNIFIED_FOCUS = (() => {
  try { return new URLSearchParams(location.search).get('uf') !== '0'; }
  catch (_) { return true; }
})();

// 2026-08-20 — Cluster-assign (the grey snake-section tap → cluster chips →
// editor bar flow) behind an internal flag, because this kind of curation work
// is moving out of BD into the curator tool.
//
// Default OFF. Only the author knows the curation code, so nobody else can
// reach the flow anyway, and with the code entered in several windows for
// pairing tests a grey-node tap would otherwise keep opening the assign
// layout. `?ca=1` turns it back on per window when the flow IS wanted —
// inverted from the `?uf=0` precedent because the default is inverted too.
//
// The machinery below it (applyEditTextSelection, the chip grid, the editor
// bar, the clone panel) is untouched and inert — this hides the entry, which
// keeps the flag cheap to reverse. Deleting it properly is a bigger job than
// removing the two `CLUSTER_ASSIGN` guards.
const CLUSTER_ASSIGN = (() => {
  try { return new URLSearchParams(location.search).get('ca') === '1'; }
  catch (_) { return false; }
})();

// The cluster-assign FLAVOUR of edit mode. Guarding the two tap handlers was
// not enough: handleTitlePageTap also branches on editModeActive to lay the
// snake tableau out dense-and-tiny with CLUSTER_REL highlighting — the "cluster
// tableau" that kept appearing on a grey title-node tap with the flag off.
// Everything else the Edit radio does (compose posture, Send/New, the mic) is
// untouched and still keys off editModeActive directly.
function clusterEditActive() { return CLUSTER_ASSIGN && editModeActive; }

const CHUNK_HINT_MORE     = 'Tap for next message from me.';
const CHUNK_HINT_NAVIGATE = 'Tap once more to see connected nodes.';
const CHUNK_HINT_NO_MORE  = 'There are not yet further descendants.';

// ── Browse shows the PROSE; Create shows the whole script (2026-09-29) ──
//
// Everything outside the %%bd_ directives is the node's prose, and that is what
// Browse displays — for EVERY node, not just module ones. Which is what makes
// "BD is pure text in Browse" true by construction rather than by special-casing
// modules, and it quietly settles §4 of the collage plan: it stops mattering
// where a directive lives, because Browse never shows one.
//
// Chosen over GENERATING a description from the script. Authored prose can say
// what a piece is rather than enumerate its parameters, and it needs no
// describer kept in step with the directives — which would have been a second
// vocabulary for the same facts.
//
// THIS STRIP HAS NO INVERSE. You cannot rebuild %%bd_score from prose. So
// nothing may ever write a Browse card back to a node: that is the Sv bug
// exactly ("Sv round-tripped the RENDERED card back to the DB and destroyed
// %%bd_center markup: a renderer needs its INVERSE beside it"), and the Down
// button repeated it by flattening a built card with textContent. The two live
// write paths are guarded — autoWrite's redraw already requires player-active,
// and dev-save now refuses outside Create — but any NEW writer must check.
const BD_BLOCK_OPEN_RE = /^%%bd_(?:p_)?[A-Za-z_]+[ \t]+\[[ \t]*$/;
const BD_BLOCK_CLOSE_RE = /^%%bd_\][ \t]*$/;
const BD_LINE_RE        = /^%%bd_/;

function nodeProse(text) {
  if (!text || typeof text !== 'string') return '';
  const out = [];
  let inBlock = false;
  for (const line of text.split('\n')) {
    if (inBlock) { if (BD_BLOCK_CLOSE_RE.test(line)) inBlock = false; continue; }
    // The block form first: its opener is also a plain directive line, and
    // leaving the body behind would put the axiom and rules on screen.
    if (BD_BLOCK_OPEN_RE.test(line)) { inBlock = true; continue; }
    if (BD_LINE_RE.test(line)) continue;
    out.push(line);
  }
  return out.join('\n').trim();
}

function splitNodeChunks(text) {
  if (!text || typeof text !== 'string') return [];
  // Split on lines that are EXACTLY the marker (optional trailing whitespace).
  // Multiline flag needed; escape carefully. Empty chunks (marker at start/end
  // or double-marker) are filtered out.
  const parts = text.split(/^%%bd_chunk[ \t]*$/m).map(s => s.trim()).filter(s => s.length > 0);
  // 2026-09-25 — %%bd_hint retired. The shape {body} is kept because every
  // caller reads .body; what has gone is the .hint half.
  return parts.map(s => ({ body: s }));
}

// %%bd_hint RETIRED 2026-09-25. extractChunkHint lived here.
//
// It did two jobs distinguished only by whether a body followed the word:
// override the automatic hint, or (bare) suppress it. The suppression half had
// never worked — extractChunkHint returned '' for it and both call sites read
// `chunk.hint || getChunkHint(...)`, where '' is falsy and falls straight
// through to the hint it was asking to silence. Invisible only because
// UNIFIED_FOCUS makes most automatic hints empty anyway; it showed on the one
// dead-end node, where CHUNK_HINT_NO_MORE is returned unconditionally — a poem
// stanza, which is exactly the case the comment said it was written for.
//
// Of the six nodes using it, four were bare suppressions doing nothing, one
// duplicated a sentence already in Root's prose, and the last held an
// instruction that now reads better as the end of Settling's paragraph.
//
// The AUTOMATIC hints are a separate mechanism and remain: getChunkHint below.
// Does tapping through this node's last chunk lead to a meaningful expand?
//   Cluster        → has any CONTAINS_CLUSTER connection (gateway TextNode)
//   TextNode       → has any CHILD connection (further verses)
//   Root/Entry/Fam → has any DESCENDS_FROM or CONTAINS connection
// If false, the last chunk's hint says "no further descendants" and taps
// past it are silent no-ops.
//
// Direction-agnostic (`connectedEdges`, not `outgoers`) because the CF/SF
// replacement loops in the graph load path force edge source/target to a
// canonical side regardless of DB storage direction. E.g. for a SubFamily,
// ALL its DESCENDS_FROM edges come out as incoming (Cluster→SubFamily via
// CF, top-Family→SubFamily via SF) — `outgoers` would report zero and
// wrongly fire "no further descendants".
// 2026-08-27 — whether a tap should NAVIGATE, which is not the same question as
// whether the node has descendants.
//
// A Cluster with no gateways has no descendants, so the tap used to insert its
// text card and stop. That left it as the one node kind you could read without
// visiting: no expand, so no saveState, so no history entry, so nothing in the
// back stack and nothing on the PN control — the panel showed text that Back
// could not get you back to. The user found it precisely because the new corner
// control made the gap visible.
//
// Navigating is already the right thing and already implemented: expandToCluster
// shows the cluster's FAMILY PARENTS (and any gateways), so a childless cluster
// gets a view of what contains it. Upward instead of downward, which is the only
// direction left.
// 2026-08-27 — BREADCRUMB BARS RETIRED (corner_controls_plan.md §6).
//
// The user chose to sacrifice the bars' PARALLEL view of the trail — "Nature →
// Emotion → Loss" at a glance — for simplicity, and to reclaim the ~53px the two
// strips cost at the bottom of every screen. The three corner controls carry the
// same information one entry at a time, and they carry LABELS, which the chips
// could not fit.
//
// The code is KEPT WHOLE and merely not called, so the parallel view can come
// back by flipping this one constant if it turns out to be missed. Every entry
// point is gated at its top rather than at its call sites, because the call
// sites are many and scattered and a missed one would half-build a bar nobody
// can see.
//
// KNOWN LOSS, recorded in the plan: the remote strip's chips NAVIGATE, so it was
// the only route to a position your partner has already left. With it gone the
// BN is a live pointer with no history behind it anywhere. If that bites, the
// honest fix is to reconsider the BN stack, not to restore the strip.
const BREADCRUMB_BARS = false;

// 2026-09-01 — the Pair button waits for the Local button.
//
// Both live in the top row, and Pair was there from boot: the user could be
// offered a REMOTE before they had any LOCAL position of their own to share,
// which is the wrong way round and reads as such. It now unlocks on the first
// node tap, the same moment Local appears.
//
// A LATCH, not a mirror. updateBackBtn's `show` can fall back to false — a
// route view, or a swapped cy instance — and a Pair button that vanished
// mid-session, possibly mid-pair, would be a worse fault than one that arrived
// too early. Once up, it stays up.
let pairUnlocked = false;

// The control panel's depth, and the canvas's distance from the bottom of the
// window. 46 is what the two retired strips occupied (23 + 23); 37 is where the
// local strip's bottom edge was, which is as far down as the canvas can go
// without touching #media-bar. Both are mirrored in style.css as fallbacks.
const TOP_PANEL_H = 50;
const CY_BOTTOM   = 37;

function navigatesOnTap(node, hasDesc) {
  return hasDesc || node.data('type') === 'Cluster';
}

function hasNavDescendants(node) {
  const type = node.data('type');
  if (type === 'Cluster') {
    return node.connectedEdges('[type="CONTAINS_CLUSTER"]').length > 0;
  }
  if (type === 'TextNode') {
    return node.connectedEdges('[type="CHILD"]').length > 0;
  }
  return node.connectedEdges('[type="DESCENDS_FROM"], edge[type="CONTAINS"]').length > 0;
}

// Inline colour-marker parser (2026-07-28). Curators can wrap short spans
// in `<<yellow>>…<</>>` or `<<bread>>…<</>>` inside node text to paint
// them the same colour as the UI element they refer to (Back button, local
// breadcrumb strip). Renders as safe span elements — no innerHTML — so
// arbitrary curator text can never inject markup.
//
// Extend by adding more names to HIGHLIGHT_ALLOWED + a CSS `.hi-<name>`
// rule. Unknown names are left as literal text so a typo is visible, not
// silently stripped.
const HIGHLIGHT_ALLOWED = new Set(['yellow', 'bread']);
const HIGHLIGHT_RE = /<<([a-z]+)>>([\s\S]*?)<<\/>>/g;
function renderTextWithHighlights(container, text) {
  if (!text) return;
  HIGHLIGHT_RE.lastIndex = 0;
  let cursor = 0;
  let m;
  while ((m = HIGHLIGHT_RE.exec(text)) !== null) {
    if (m.index > cursor) {
      container.appendChild(document.createTextNode(text.slice(cursor, m.index)));
    }
    const name = m[1];
    const inner = m[2];
    if (HIGHLIGHT_ALLOWED.has(name)) {
      const span = document.createElement('span');
      span.className = 'hi-' + name;
      span.textContent = inner;
      container.appendChild(span);
    } else {
      // Unknown colour name — surface it literally so the curator notices.
      container.appendChild(document.createTextNode(m[0]));
    }
    cursor = m.index + m[0].length;
  }
  if (cursor < text.length) {
    container.appendChild(document.createTextNode(text.slice(cursor)));
  }
}

// 2026-09-01 — the INVERSE of the two renderers above, for reading a card back
// as SOURCE rather than as rendered text.
//
// Sv used `querySelector('.chunk-text')` and `.textContent`, and both halves of
// that were lossy. `%%bd_center` renders a SECOND .chunk-text div, so the
// singular query silently dropped everything after the directive; and
// `<<yellow>>…<</>>` renders as a span, so textContent dropped the markup. A
// curator pressing Sv on a node using either feature destroyed it without a
// word — which is exactly what happened to the Conversations retrace line.
//
// If a renderer is ever added here, its inverse belongs beside it.
function serialiseHighlights(el) {
  let out = '';
  el.childNodes.forEach(n => {
    if (n.nodeType === 3) { out += n.nodeValue; return; }   // 3 = TEXT_NODE
    const cls = n.classList && Array.from(n.classList).find(c => c.indexOf('hi-') === 0);
    out += cls ? `<<${cls.slice(3)}>>${n.textContent}<</>>` : n.textContent;
  });
  return out;
}

// 2026-09-04 — WebKit polyfill, and it must run BEFORE the phonemiser is
// imported. Piper's phonemiser decompresses an espeak dataset at MODULE
// EVALUATION with `for await (const c of readableStream)`, and WebKit has never
// implemented ReadableStream[Symbol.asyncIterator]. Without this the module dies
// on load with "undefined is not a function" and speech simply never starts on
// any iPhone or iPad.
if (typeof ReadableStream !== 'undefined' && !ReadableStream.prototype[Symbol.asyncIterator]) {
  ReadableStream.prototype[Symbol.asyncIterator] = function () {
    const reader = this.getReader();
    return {
      next: () => reader.read(),
      return: async (value) => { await reader.cancel(); return { done: true, value }; },
      throw: async (err) => { await reader.cancel(); throw err; },
      [Symbol.asyncIterator]() { return this; },
    };
  };
}

// --- Speech (2026-09-02, stage 0) -----------------------------------------
//
// A THIRD representation of node text, after the renderer and the Sv inverse.
// Same lesson as the Sv bug: every representation needs its own deliberate
// conversion, and the failure mode of skipping one is silent.
//
// Directives are not words. `%%bd_center` is layout and `<<yellow>>…<</>>` is
// a colour — read aloud they are noise. (`%%bd_hint` was here too until it was
// retired on 2026-09-25; the catch-all below never named them individually
// anyway, which is why nothing had to change when it went.) `%%bd_module` is
// worse: everything after it is a SCRIPT, so it is a hard stop rather than a
// line filter. Reading a Kolam program aloud would be alarming, not merely
// useless.
function speechTextFrom(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const mod = raw.search(/^%%bd_module\b/m);
  let t = mod === -1 ? raw : raw.slice(0, mod);
  // BEFORE the blanket strip below, which would otherwise delete it. Seconds,
  // not milliseconds: a meditation is written in breaths. Fractions allowed, so
  // `%%bd_pause 2.5` works.
  t = t.replace(/^[ \t]*%%bd_pause[ \t]+([\d.]+)[ \t]*$/gm,
                (_m, secs) => PAUSE_MARK + Math.round(parseFloat(secs) * 1000) + PAUSE_MARK);
  t = t.replace(/^%%bd_\w*.*$/gm, '');
  // 2026-11-12 — an underscore joining two word characters is spoken as a
  // space: `ShanShui_001` → `ShanShui 001`. The lexicon matches WHOLE words and
  // `_` counts as a word character, so `ShanShui_001` was one unknown word and
  // the entry for ShanShui never applied. AFTER the directive strip above, which
  // still needs the `%%bd_` lines intact to find them. "001" is left as the
  // voice reads it — the author's choice.
  t = t.replace(/([A-Za-z0-9])_(?=[A-Za-z0-9])/g, '$1 ');
  t = t.replace(/<<([a-z]+)>>([\s\S]*?)<<\/>>/g, '$2');
  // 2026-09-04 — a SPACED dash is a pause; a word-internal hyphen is not.
  //
  // Measured against the phonemiser: " — " already becomes a semicolon, which is
  // the "comma but a bit longer" the author intended. " - " becomes NOTHING —
  // the pause is silently lost, and the corpus has 70 of them. Normalising the
  // spaced forms to the em-dash reuses behaviour that already works rather than
  // inventing a rule.
  //
  // Whitespace on BOTH sides is required, and that is the whole safety of it:
  // the corpus also holds 223 word-internal hyphens — Kung-ni, Snow-white,
  // Dze-yu — which must stay joined, and a looser pattern would break every one.
  // 2026-09-30 — HORIZONTAL whitespace only. `\s` includes `\n`, so a line
  // ending in a spaced dash matched " —\n" and was replaced with " — ",
  // DESTROYING THE LINE BREAK. Four lines in Du Fu did exactly that, and they
  // lost their line-end pause because the break was gone before splitUtterances
  // ever saw it.
  //
  // MEASURED: the old pattern matched 111 times across the corpus, the new one
  // 107 — the difference being precisely those four, every one of which is
  // ALREADY an em-dash and so needed no conversion. Nothing is lost; a hyphen
  // at a line end would be, but the corpus holds none.
  t = t.replace(/[^\S\n]+[-–—][^\S\n]+/g, ' — ');
  return t.replace(/\n{3,}/g, '\n\n').trim();
}

// The voice is a placeholder — macOS `say`, server-side, cached on the text's
// hash. What matters here is everything around it, which a fine-tuned voice
// will inherit unchanged.
let speakEnabled = false;
// ── WHAT IS CURRENTLY THERE TO BE READ (2026-10-23) ─────────────────────
// The last passage the reading path put on screen, whether or not it was
// spoken. Kept so that TICKING Speak can read what is already there instead
// of waiting for the next node — the author: "it does not speak till the next
// node."
//
// A plain variable rather than a DOM read, because the card's text is not the
// passage: insertNodeChunkAsCard normalises bot blocks, strips or unwraps them
// by curator view, and prepends a head label. `chunkBody` is what the speech
// path itself uses, so this cannot drift from what a tap would have said.
let speakCurrentText = '';
let speakBusy    = false;
let speakGen     = 0;          // bumped by an interrupt; a fetch from an older
const speakQueue = [];         // generation lands after and must be discarded

// 2026-09-04 — DUCK the media bar while speech plays.
//
// Text now has a second representation as sound, so the music and the reading
// voice compete for the same ear. Pausing the music outright is heavy-handed —
// the user can already do that — so the default is to push it into the
// background at 30% and bring it back afterwards.
//
// Three details that matter more than the level itself:
//
//   * Remember the USER'S volume, not 1.0. Restoring to full would be a bug for
//     anyone who had deliberately set it low.
//   * RAMP rather than step. A sudden drop reads as a glitch; a 250ms slide
//     reads as intentional, which is the whole point of ducking.
//   * Re-query the element every time. The media bar rebuilds its <audio> via
//     innerHTML when the track changes, so a cached reference goes stale.
// 2026-09-04 — 0.30 -> 0.24 -> 0.10. The music was still louder than the voice
// at a quarter, which makes sense: a track is mastered loud and a TTS voice is
// not, so "background" needs a far bigger gap than the numbers suggest.
// 2026-09-05 — the music's own baseline, below the duck.
//
// The complaint was the dynamic RANGE, not the duck depth: unducked music sat
// far louder than the voice, so returning to full after a sentence was a jump.
// Lowering the baseline narrows that gap — the opposite move to deepening the
// duck, which would have widened it.
//
// 0.7 is about -3 dB. Applied through the same GainNode as the duck, because
// element.volume is read-only on iOS and would silently do nothing there.
const MEDIA_BASE_GAIN = 0.7;
const DUCK_LEVEL = 0.10;
// 2026-09-26 — 250 -> 750 -> 2000, and 2000 KEPT, chosen by ear. It went in
// as a test value, long enough to hear the ramp working, and sounded right.
//
// What it means, and it is a change of behaviour rather than of degree: two
// seconds is nearly four times SPEAK_GAP_MS (504), so the music CANNOT return
// to baseline between sentences. It sinks once at the start of a passage,
// stays there, and rises at the end. The dip-and-recover on every sentence is
// gone — which was the thing that sounded wrong, and is why deepening the
// duck never fixed it: the complaint was movement, not level.
//
// So SPEAK_GAP_MS no longer affects the music at all. Anything under about
// two seconds is swallowed by the ramp; changing it now alters only the
// reading rhythm, which is a cleaner separation than the two had before.
//
// The ramp governs BOTH ends:
// the slide down when a sentence starts and the return when speech stops, so a
// longer figure makes the music breathe rather than step.
//
// It does NOT govern the two special cases, which keep their own numbers: the
// 30ms fast duck for music starting DURING speech (a slide from full would put
// a burst of it over the sentence) and the 60ms applyMediaBase.
//
// Worth knowing if this wants tuning again: at 750 the ramp is longer than
// SPEAK_GAP_MS (504), so between two sentences the music no longer has time to
// return to baseline before it is ducked again — it hovers instead of pumping.
// That may be the improvement or may be too soft; the two constants now
// interact, where at 250 they did not.
const DUCK_MS    = 2000;
let duckSaved = null;      // the user's own volume, while we are holding it down
let duckTimer = null;

function mediaAudioEl() {
  return document.querySelector('#media-bar audio');
}

// 2026-09-04 — ducking has to go through a GainNode, not element.volume.
//
// Reported as having no effect, and the cause is a platform rule I should have
// known: **on iOS, HTMLMediaElement.volume is READ-ONLY.** Assigning to it is
// silently ignored — no error, no warning, no change. So the whole first
// implementation was a no-op on exactly the device it was written for, and
// lowering DUCK_LEVEL would not have helped at any value.
//
// Web Audio gain IS settable there. The element is routed through a GainNode
// once, and the gain is ramped instead.
//
// Two constraints that shape this. createMediaElementSource may be called only
// ONCE per element, and the media bar rebuilds its <audio> via innerHTML on
// every track change — so the wiring is keyed to the element and redone when it
// changes. And once routed, audio reaches the speakers only through the graph,
// so a failure here would silence the music entirely: hence the try/catch and
// the fall back to element.volume, which still works on desktop.
let duckCtx = null, duckGain = null, duckWiredEl = null;

function duckGainFor(el) {
  if (!el) return null;
  if (duckWiredEl === el && duckGain) return duckGain;
  try {
    duckCtx = duckCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (duckCtx.state === 'suspended') duckCtx.resume().catch(() => {});
    const src = duckCtx.createMediaElementSource(el);
    duckGain = duckCtx.createGain();
    src.connect(duckGain);
    duckGain.connect(duckCtx.destination);
    duckWiredEl = el;
    console.log('[BD] duck: gain node wired to media element');
    return duckGain;
  } catch (err) {
    console.warn('[BD] duck: gain routing failed, falling back to volume —', err && err.message);
    duckGain = null; duckWiredEl = null;
    return null;
  }
}

function applyDuck(el, to, ms) {
  const g = duckGainFor(el);
  if (g) {
    const now = duckCtx.currentTime;
    g.gain.cancelScheduledValues(now);
    g.gain.setValueAtTime(g.gain.value, now);
    g.gain.linearRampToValueAtTime(Math.max(0, Math.min(1, to)), now + ms / 1000);
    return;
  }
  // Desktop fallback. On iOS this line does nothing at all, which is the bug
  // this function exists to route around.
  clearInterval(duckTimer);
  const from = el.volume, steps = Math.max(1, Math.round(ms / 25));
  let i = 0;
  duckTimer = setInterval(() => {
    i++;
    el.volume = Math.max(0, Math.min(1, from + (to - from) * (i / steps)));
    if (i >= steps) clearInterval(duckTimer);
  }, 25);
}

// Is the voice running right now? Used by the media player at start-up, which
// has to know whether to come in quietly.
function speechActive() {
  return speakBusy || speakQueue.length > 0;
}

// View's Speak button reads "Stop" while speech is running (the author,
// 2026-11-13). Set FROM THE SPEECH STATE, at the three places it changes —
// speak() queues, playNextSpeech starts or finds the queue empty, stopSpeech —
// rather than by the button's own press, because View also reads aloud on its
// own (auto-read when Speak is ticked, a collage's text as it appears) and the
// word must be right then too.
//
// THE WORD IS SET HERE, NOT IN CSS. The first cut put both words in the button
// and let the stylesheet hide one; style.css is the most cacheable file BD has
// (Cloudflare keeps it for hours), and a stale copy showed "SpeakStop" — read
// by the author as speech running when it was not. viewer.js is no-store, so
// what it writes is always current. The width is pinned to the "Speak" width
// the first time the button is laid out, so the view bar does not shift.
function syncViewSpeakBtn() {
  try {
    const b = document.getElementById('bd-view-speak');
    if (!b) return;
    const on = speechActive();
    b.classList.toggle('speaking', on);
    if (!b.style.minWidth && !on && b.offsetWidth > 0) {
      b.textContent = 'Speak';
      b.style.minWidth = b.offsetWidth + 'px';
    }
    const word = on ? 'Stop' : 'Speak';
    if (b.textContent !== word) b.textContent = word;
  } catch (_) { /* a label is never a reason to break speech */ }
}

// `fast` starts the track already low instead of sliding down from full. A
// 250ms slide is right when the music is playing and the voice arrives; it is
// wrong when the music arrives during speech, because the first quarter-second
// is a burst of full-volume music over a sentence.
// Put the track at its baseline as soon as it plays, so the level is set before
// any ducking rather than being discovered on the first sentence.
function applyMediaBase() {
  const el = mediaAudioEl();
  if (!el) return;
  if (duckSaved !== null) return;   // ducked: leave it alone
  applyDuck(el, MEDIA_BASE_GAIN, 60);
}

function duckMedia(fast) {
  const el = mediaAudioEl();
  if (!el || el.paused) return;
  // Already ducked — do NOT re-save, or the held-down value becomes "the
  // user's volume" and the music never comes back up.
  if (duckSaved !== null) return;
  duckSaved = duckGainFor(el) ? MEDIA_BASE_GAIN : el.volume;
  console.log('[BD] duck: down to ' + (duckSaved * DUCK_LEVEL).toFixed(2) + (fast ? ' (fast)' : ''));
  applyDuck(el, duckSaved * DUCK_LEVEL, fast ? 30 : DUCK_MS);
}

function unduckMedia() {
  const el = mediaAudioEl();
  if (duckSaved === null) return;
  const back = duckSaved;
  duckSaved = null;
  if (el) applyDuck(el, back, DUCK_MS);
}

// 2026-09-04 — synthesis is CLIENT-SIDE now. The /api/speak scaffold and its
// macOS `say` voice are gone from this path; BD derives every high-data
// presentation on the client, and audio is the most expensive of them.
// 2026-09-05 — ?voice= overrides, so a locally-trained voice can be heard in BD
// without editing code. `?voice=local/william` loads voices/william.onnx and its
// .onnx.json from BD itself. It is also how the quantised builds were compared:
// ?voice=en_GB-alba-medium for the 60 MB original against the local default.
const SPEAK_VOICE = (() => {
  try {
    const v = new URLSearchParams(location.search).get('voice');
    if (v) return v;
  } catch (_) {}
  // 2026-09-05 — alba (Scottish) preferred over jenny_dioco (Irish) by ear.
  //
  // 2026-10-07 — now a QUANTISED build of that same voice, 19.4 MB against
  // 60.3 MB, and chosen by ear after an A/B against the original. The author's
  // verdict on the three builds: the full-precision one is "slightly more
  // musical in intonation", the 17.9 MB one loses that, and this one — which
  // spares the DURATION PREDICTOR from quantisation — brings it back. That is
  // consistent rather than lucky: intonation is prosody and prosody is what the
  // duration predictor decides, so it was the one part worth paying 1.5 MB to
  // keep in full precision.
  //
  // Measured: int8 everywhere shifts the utterance 163 ms; sparing `dp` shifts
  // it 58 ms. The spectral measure said the two were identical, which was no
  // evidence either way — a long-term average spectrum is structurally blind to
  // intonation, so the ear was the only instrument that could decide this.
  //
  // Why it is served from voices/ rather than HuggingFace: it is a BUILD, not a
  // published voice. ./make_quantised_voice.py makes it, voices/ is gitignored,
  // and piper_direct falls back to the public original if the build is absent.
  // So a fresh checkout still speaks, one size larger, and says why.
  // ── 2026-11-02 — BD NOW SPEAKS IN THE AUTHOR'S WIFE'S VOICE ───────────
  //
  // *"i m thinking just to substitute as the BD default and we will substitute
  // again after the next recording - i wanted various folks to hear it in BD"*.
  // So this is deliberately the voice as it stands, not a finished one: the
  // second recording (prompt set v4, mixed registers) will replace it.
  //
  // THE FULL BUILD, not the quantised one, and that is a measured choice rather
  // than caution. `ringlet_int8dp` exists at 20.1 MB against 60.6 MB by exactly
  // the recipe that gave alba 19.4 MB — int8 except the duration predictor —
  // but the utterance shift came out at **+209 ms where alba's was -58 ms**:
  // three times the size, and the other way. Same recipe, different voice, so
  // transparency on alba is no evidence of transparency here, and his ear has
  // not yet judged it. A heavier first load is recoverable; an audition in a
  // subtly wrong voice is not. Flip this line once he has listened.
  //
  // alba remains reachable as `?voice=local/alba_int8dp` for comparison.
  return 'local/ringlet';
})();
// SPEAK_LENGTH_SCALE, SPEAK_GAP_MS, SPEAK_LINE_GAP_MS — moved to
// speech_timing.js (2026-10-28) so voice_compare.html delivers a voice the
// way BD does. Every number there was tuned by ear against the others, and
// a second copy would be adjusted once and then disagree.

// ── %%bd_pause N — A WRITTEN SILENCE (2026-10-26) ────────────────────────────
//
// The author, for the Settling Meditation: *"it is important to have pauses in a
// meditation."* And a meditation's silences are not decoration — they are half
// of its content, so they belong in the TEXT where they can be written and
// edited, not in a recording.
//
// It needed almost no machinery, because three pieces were already in place.
// `nodeProse` drops every `%%bd_*` line, so the directive is invisible in an
// ordinary card for free. Each queue item ALREADY carries its own `gap`, honoured
// as `setTimeout(playNextSpeech, next.gap)` — verse lines and sentence ends
// already use it. And `collageTextBody` strips nothing, so the directive
// survives a collage's text block intact.
//
// So a pause is not a new kind of thing: it is a longer value for a number the
// player already waits on.
//
// THE MARKER EXISTS BECAUSE OF AN ORDERING PROBLEM. `speechTextFrom` deletes
// every `%%bd_*` line on its way to the phonemiser, and it has to — a directive
// read aloud would be absurd. So the pause is converted to a marker BEFORE that
// strip, in a private-use character no corpus text contains, and split out
// afterwards.
const PAUSE_MARK   = '\uE000';
const PAUSE_MAX_MS = 60000;   // a typo'd "%%bd_pause 600" must not freeze a reading

// Splits marked text into segments, each carrying the silence that FOLLOWS it.
//
// The gap rides on the PRECEDING utterance rather than becoming an utterance of
// its own, which matters: an empty utterance would be handed to the synthesiser
// and to the prefetch, and neither has any use for one.
function splitPauseSegments(text) {
  const re = new RegExp(PAUSE_MARK + '(\\d+)' + PAUSE_MARK, 'g');
  const out = [];
  let last = 0, m;
  while ((m = re.exec(text)) !== null) {
    out.push({ text: text.slice(last, m.index), gapMs: Math.min(PAUSE_MAX_MS, parseInt(m[1], 10)) });
    last = m.index + m[0].length;
  }
  out.push({ text: text.slice(last), gapMs: null });
  return out;
}
// Verse is read more slowly than prose. 8% on top of the existing scale —
// 15% first, reduced by ear on 2026-09-30.
// SPEAK_VERSE_SCALE — moved to speech_timing.js, imported above.

// looksLikeVerse — moved to speech_timing.js (2026-10-29), imported above.
// ── WHAT A FIRST USE ACTUALLY DOWNLOADS (corrected 2026-10-09) ──────────
// This was SPEAK_MODEL_MB = 60 and was wrong in both directions. It named the
// MODEL, so nobody updated it when the voice became a 19.4 MB quantised build
// this morning — and it never counted the RUNTIME at all, which is the larger
// surprise on a metered connection. Measured:
//
//   voices/alba_int8dp.onnx     19.4 MB   the voice
//   ort-wasm-simd.wasm          10.1 MB   onnxruntime-web
//   ort.min.js                   0.5 MB
//   piper_phonemize.wasm         0.6 MB   espeak-ng, for the phonemes
//   piper_phonemize.js           0.1 MB
//                               ───────
//                               30.7 MB
//
// So the old figure understated the true cost before today and overstates it
// now. RENAMED because the name is what let it drift: a constant called
// _MODEL_ was never going to be checked when the runtime changed, and the
// number a person needs is the one their connection will actually pay.
const SPEAK_DOWNLOAD_MB = 31;
let speakLexicon = null;        // word -> IPA, fetched once
let speakSynth   = null;        // piper_direct's synthesise(), imported once
let speakLoadVoice = null;      // piper_direct's loadVoice()
let speakAhead   = null;        // { text, promise } — one utterance in advance
// ── THE PREFETCH LOG RECORDS ONLY MISSES, SO COUNT BOTH (2026-10-08) ─────
// The line below fires on a miss, or on a hit that still waited >150 ms. A
// clean hit logs NOTHING — which is right for a diagnostic aimed at a pause
// someone noticed, and makes the hit RATE unknowable from the log.
//
// That gap is not theoretical: reading this log I counted 35 "NOT prefetched"
// against 1 "prefetched" and reported a 97% miss rate. It was 35 misses across
// weeks of sessions with every success invisible, and the author's "it's
// reading perfectly" was the better evidence. Counting only failures and
// quoting a ratio is the same error as a once-only log hiding a repeating bug,
// turned inside out.
//
// So both are counted, and the tally rides along on the miss line. No new log
// lines, no noise on the common path, and any single miss now says what the
// rate is.
let speakHits = 0, speakMisses = 0;

// VITS synthesises an utterance in ONE pass, so a whole passage means one
// enormous tensor and a frozen tab. Split on sentences, and break anything
// over the cap at clause punctuation — an over-long single sentence would
// otherwise reproduce the problem inside one utterance. No lookbehind: WebKit
// only gained it recently.
// 2026-09-04 — the cap is 400, and clause splitting KEEPS its punctuation.
//
// Two faults found in the Settling node, where a colon produced a very long
// pause. The sentence is 351 characters, so it exceeded the old 300 cap and was
// clause-split — and `split(/(?:;|:|,)\s+/)` CONSUMES the delimiter. The colon
// was destroyed and an utterance boundary put in its place, so espeak read the
// remainder as a fresh sentence with full sentence-initial intonation. The
// capital after the colon made that worse, but was not the cause.
//
// The rejoin path was lossy too: fragments were glued back with ", ", so any
// colon or semicolon that did NOT trigger a split silently became a comma.
//
// Now each part keeps its own trailing punctuation, and the cap is high enough
// that this sentence is not split at all. The cap exists only to keep VITS from
// being handed one enormous tensor — 3.6 kB froze a tab, 400 is nowhere near it.
// 2026-09-30 — returns { text, gap } now, not a bare string, and splits VERSE
// at line ends as well as sentence ends.
//
// The gap follows the punctuation the fragment ENDS with, which is the whole
// rule: a fragment closing on . ! ? gets the full SPEAK_GAP_MS, anything else —
// a comma, a colon, or a verse line with no punctuation at all — gets the
// shorter SPEAK_LINE_GAP_MS. That improves prose too: an over-long sentence
// broken at the 400-char cap used to take a full stop's pause mid-clause.
// splitUtterances — moved to speech_timing.js (2026-10-28), imported above.

async function speakReady() {
  if (!speakSynth) {
    // ?v= BUMPED WITH EVERY CHANGE TO THAT FILE. It is a cache-buster, and a
    // stale module is the one kind of fault the BD canary cannot see — the
    // canary certifies viewer.js and style.css, not an ES module imported by
    // URL. 794: the shared in-flight voice load.
    const mod = await import('./piper_direct.js?v=794');
    speakSynth = mod.synthesise;
    speakLoadVoice = mod.loadVoice;
  }
  if (!speakLexicon) {
    try {
      const r = await fetch('/speech_lexicon.json');
      speakLexicon = r.ok ? await r.json() : {};
    } catch (_) { speakLexicon = {}; }
  }
  // 2026-09-05 — load the VOICE here too, not lazily on the first utterance.
  //
  // This function is called before the progress note is cleared, and it used to
  // do only the cheap half: import the module and fetch the lexicon. The 60 MB
  // model was fetched later, inside synthesise(), so the note flashed and
  // vanished and the real wait happened in silence. It now does what its name
  // says, and the note stays up for the part that actually takes time.
  if (speakLoadVoice) await speakLoadVoice(SPEAK_VOICE);
  return speakSynth;
}

function synthOne(text, scale) {
  return speakReady().then(fn =>
    fn({ voiceId: SPEAK_VOICE, text, lexicon: speakLexicon || {},
         lengthScale: scale != null ? scale : SPEAK_LENGTH_SCALE }));
}

// 2026-09-04 — ONE audio element, and the clip is loaded only when wanted.
//
// A previous revision kept two elements and pre-loaded the next clip into the
// idle one while the other played. That was to hide join latency — but iOS
// restricts CONCURRENT MEDIA, and calling .load() on a second element while the
// first is playing can stall the one that is playing. The symptom was a sentence
// dropping out in the middle and resuming a few words later, with no error
// thrown anywhere, which is what made it so hard to place.
//
// The explicit SPEAK_GAP_MS pause now covers the load anyway, so the two
// optimisations were redundant and one of them was harmful. Synthesis still runs
// one utterance AHEAD — that is the expensive part and it never touches an audio
// element.
let speakEls = null;
// ── THE VOICE: CONSENT, UNLOCK, WARM-UP (factored out 2026-11-13) ──────────
// Shared by the Speak tick box and View's Speak button, which are now
// INDEPENDENT (the author: pressing Speak in View was ticking the box in BD).
// Returns false if the download is declined. Must run INSIDE the user's
// gesture: the confirm and the silent play() that unlocks iOS audio both need
// it, and the gesture does not survive an await — so nothing here awaits.
//
// The ~31 MB first-use download must NOT begin because a control was pressed
// out of curiosity. Asked once, then remembered (bd_speak_dl). A browser
// confirm() is blunt, and deliberately so: unambiguous, works on every device,
// and cannot be dismissed by accident.
const SILENT_WAV_URI = 'data:audio/wav;base64,UklGRmQGAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YUAGAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
function prepareVoice() {
  let agreed = false;
  try { agreed = localStorage.getItem('bd_speak_dl') === '1'; } catch (_) {}
  if (!agreed) {
    const ok = window.confirm(
      'Read node text aloud?\n\n' +
      'This downloads about ' + SPEAK_DOWNLOAD_MB + ' MB to your device the first ' +
      'time, then works offline. Best on wi-fi.');
    if (!ok) return false;
    try { localStorage.setItem('bd_speak_dl', '1'); } catch (_) {}
  }
  audioUnlocked = true;   // pressing or ticking is itself a gesture
  // Unlock a reusable element now, before any model download. One element,
  // matching speakElement(), and a clip with REAL silence in it — a
  // zero-length WAV is one WebKit may fail to load, and an element that never
  // loaded is not an element that got unlocked.
  try {
    const el = speakElement();
    el.src = SILENT_WAV_URI;
    el.play().catch(() => {});
  } catch (_) {}
  // Warm the model now, so the wait lands on this press rather than later.
  speakReady().catch(err => console.warn('[BD] voice load failed', err));
  return true;
}

function speakElement() {
  if (!speakEls) speakEls = [new Audio()];
  return speakEls[0];
}

// Synthesise ahead; do NOT touch an audio element until the clip is wanted.
// ── ONE SYNTHESIS AT A TIME, AND STALE WORK IS NEVER STARTED (2026-10-14) ─
// The fault this fixes, and the log named it without ambiguity:
//
//   slow synth 14622ms … 10963 … 15332 … 23092 … 24348 … 29446 … 29315
//
// Monotonically climbing, on short lines. That is a BACKLOG, not slow text.
// `stopSpeech` (which every `speak(…, {interrupt:true})` calls) empties the
// queue — but it cannot cancel a synthesis already dispatched into the WASM
// worker. So each interrupt left its predecessor's one or two calls still
// running, and a handful of View entries and step advances piled up ten pieces
// of obsolete work on a runtime that can only do one at a time. The symptom:
// "takes ages to get going in View, then missing most of the next sentences".
//
// The remedy is not to try to cancel — nothing in onnxruntime-web offers that
// — but to stop DISPATCHING. Every request now goes through one chain, and
// checks its generation at the moment it would start. Work that an interrupt
// has already made obsolete is therefore never begun, and at most ONE orphan
// can be in flight: the one that was already running when the interrupt came.
//
// It also removes a second-order unfairness: with everything serialised, the
// utterance the listener is waiting for is never behind three that nobody will
// ever hear.
let synthChain = Promise.resolve();
let synthDepth = 0;            // requests dispatched and not yet finished

function prepareUtterance(text, scale) {
  // 2026-09-04 — one sentence failing and then recovering is the signature of
  // the catch path below: the error is swallowed and playNextSpeech moves on.
  // Without naming the utterance, an intermittent failure is unattributable.
  const synthT0 = performance.now();
  const gen = speakGen;
  const run = () => {
    if (gen !== speakGen) {
      const err = new Error('stale');
      err.bdStale = true;
      throw err;
    }
    return synthOne(text, scale);
  };
  // `.then(run, run)` so a rejection in the chain does not stop the next
  // request — the chain is a queue, not a dependency.
  // QUEUE DEPTH IN THE LOG. The backlog was only diagnosable from the SHAPE of
  // the slow-synth numbers across many lines; one number per request that says
  // how many were already waiting makes it a single line instead of a pattern.
  synthDepth += 1;
  const depthAtCall = synthDepth;
  const p = synthChain.then(run, run);
  synthChain = p.catch(() => {}).finally(() => { synthDepth -= 1; });
  return p.then(res => {
    const ms = Math.round(performance.now() - synthT0);
    if (ms > 900) console.log('[BD] slow synth ' + ms + 'ms, queue depth ' + depthAtCall +
                              ' — ' + JSON.stringify(text.slice(0, 46)));
    return res;
  }).catch(err => {
    // A stale request is not a failure: it is work correctly abandoned, and
    // saying FAILED of it would train the eye to ignore the line that matters.
    if (!(err && err.bdStale)) {
      console.warn('[BD] synth FAILED on: ' + JSON.stringify(text.slice(0, 60)) +
                   ' — ' + (err && err.message ? err.message : err));
    }
    throw err;
  }).then(res => ({ blob: res.blob }));
}

function playNextSpeech() {
  if (speakBusy) return;
  const next = speakQueue.shift();
  // Nothing left to say — let the music back up.
  if (!next) { unduckMedia(); syncViewSpeakBtn(); return; }
  speakBusy = true;
  syncViewSpeakBtn();
  duckMedia();
  const gen = speakGen;

  // Use the utterance prepared in advance if it is the one we want.
  // 2026-09-04 — report whether the prefetch HIT, and how long the wait was.
  // A pause before one particular sentence has three possible causes — the
  // prefetch missing, inference being slow for that text, or the gap simply
  // feeling long — and they are indistinguishable by ear.
  const prefetched = !!(speakAhead && speakAhead.text === next.text);
  const waitT0 = performance.now();
  const p = prefetched ? speakAhead.promise : prepareUtterance(next.text, next.scale);
  speakAhead = null;

  p.then(({ blob }) => {
    const waited = Math.round(performance.now() - waitT0);
    if (prefetched) speakHits++; else speakMisses++;
    if (!prefetched || waited > 150) {
      const total = speakHits + speakMisses;
      console.log('[BD] speak: ' + (prefetched ? 'prefetched' : 'NOT prefetched') +
                  ', waited ' + waited + 'ms' +
                  ' [hit ' + speakHits + '/' + total +
                  ' = ' + Math.round(100 * speakHits / total) + '%]' +
                  ' — ' + JSON.stringify(next.text.slice(0, 46)));
    }
    const el = speakElement();
    const url = URL.createObjectURL(blob);
    el.src = url;
    // Interrupted while this was in flight — do not start it now.
    //
    // AND DO NOT TOUCH speakBusy. It belongs to whatever generation is current,
    // which by here is a later one that has already set it for its own
    // utterance; clearing it from a stale callback would let a second
    // playNextSpeech run concurrently, two utterances writing `src` to the same
    // element, and one of them lost without a word in the log. stopSpeech has
    // already cleared the flag for the generation this callback belonged to.
    if (gen !== speakGen) { URL.revokeObjectURL(url); return; }
    // Prepare the FOLLOWING utterance while this one plays — synthesised AND
    // loaded into the other element. One ahead, not more: synthesis runs ~5x
    // faster than speech, and each call grows the Emscripten heap, which never
    // shrinks, so running further ahead is paid for in memory never returned.
    // Start the prefetch once THIS clip is actually playing, not before. Even
    // in a worker there is main-thread work at each end of a run, and doing it
    // between el.play() and playback actually starting is the worst possible
    // moment for it.
    el.onplaying = () => {
      el.onplaying = null;
      if (speakQueue.length) {
        const pre = prepareUtterance(speakQueue[0].text, speakQueue[0].scale);
        // ── A PREFETCH MAY NEVER BE CONSUMED (2026-10-14) ───────────────
        // `Unhandled rejection: run@viewer.js:1993` — reported by the author
        // from a collage View, and this is it. The prefetch promise is parked
        // in `speakAhead`, and an interrupt nulls that reference without ever
        // attaching a handler, so its rejection reaches the window.
        //
        // It did not happen before the stale check existed, because a rejection
        // then meant a genuine synthesis failure and was rare. Making stale
        // work reject ROUTINELY turned a rare dangling rejection into one on
        // every interrupt — the cost of the fix, paid in a place the fix never
        // looked at.
        //
        // A no-op catch marks it handled. The original promise is still what is
        // stored and still resolves for its consumer: a promise may carry more
        // than one handler, so this neither consumes nor duplicates the work.
        pre.catch(() => {});
        speakAhead = { text: speakQueue[0].text, promise: pre };
      }
    };
    const done = (ev) => {
      if (ev && ev.type === 'error') {
        console.warn('[BD] playback error on: ' + JSON.stringify(next.text.slice(0, 60)) +
                     ' — ' + (el.error ? 'code ' + el.error.code : 'unknown'));
      }
      URL.revokeObjectURL(url);
      speakBusy = false;
      // Safe against a tap during the gap: speak() calls playNextSpeech
      // immediately, and when this timer fires speakBusy is true again so it
      // returns without starting a second utterance.
      // The gap this fragment asked for — a line end is shorter than a full stop.
      setTimeout(playNextSpeech, next.gap != null ? next.gap : SPEAK_GAP_MS);
    };
    el.onended = done;
    el.onerror = done;
    el.onstalled = () => console.warn('[BD] audio STALLED on: ' + JSON.stringify(next.text.slice(0, 60)));
    el.onwaiting = () => console.warn('[BD] audio WAITING on: ' + JSON.stringify(next.text.slice(0, 60)));
    return el.play();
  })
    .catch(err => {
      // Stale: an interrupt overtook this request before it started. The queue
      // it belonged to is gone, so there is nothing to move on to — and moving
      // on would mean this generation's chain driving the NEXT generation's
      // queue.
      if (err && err.bdStale) return;
      console.warn('[BD] speak failed on ' + JSON.stringify(next.text.slice(0, 60)) +
                   ' — ' + (err && err.message ? err.message : err));
      if (gen !== speakGen) return;
      speakBusy = false;
      playNextSpeech();
    });
  // playNextSpeech un-ducks when the queue drains, so every exit path — ended,
  // errored, or interrupted — arrives back there and restores the volume.
}

// interrupt: a node tap means you have MOVED ON, so the previous node's text
// should stop. An arriving card queues instead — cutting off a partner's
// message to start another would lose it.
// 2026-09-05 — the speech introduction.
//
// It fires on the FIRST CLICK ON ROOT, not on the checkbox. That matters: a
// dialog raised by ticking the box arrives too late to tell anyone the box
// exists. Root is the only thing on the first screen, so this is the first
// interaction anyone has, and it is the one moment where the offer reaches
// everybody.
//
// The dialog takes responsibility for the whole thing — it ticks the box,
// starts the download and speaks. Having asked the user to click Root, asking
// them to click again would be a poor return on the interruption.
//
// The pointerdown that opened it has already unlocked audio (see
// bindFirstGestureUnlock), so playback is permitted by the time it resolves.
// 2026-09-06 — ASKED EVERY VISIT. The answer is not remembered at all.
//
// It used to be remembered, and declining once removed the offer permanently:
// the only route back was noticing the small Speak box, which is the discovery
// problem this dialog exists to solve. That was a symptom of the wrong model,
// not a missing escape hatch.
//
// Whether you want sound depends on WHERE YOU ARE — a train, an office, someone
// asleep next door, no headphones to hand. That is a property of the occasion,
// not of the person, so storing it treats a situational answer as a standing
// one. BD is opened deliberately and occasionally; one tap per visit is a fair
// price for a question whose answer genuinely changes between visits.
//
// What IS remembered is only what cannot change with the occasion:
//
// The dialog is IDENTICAL every time — no short form for returning readers, no
// state deciding which paragraphs appear. A first draft varied it, and the
// variation bought nothing worth the two extra flags, the branch in the
// builder, the `.si-short` spacing rule and the question of which flag the
// download note should key on. One dialog, always the same, is simpler to
// reason about and simpler to meet.
//
// So NOTHING is remembered about the offer. `bd_speak` is gone, and nothing
// seeds the checkbox at boot — which is what makes "it began speaking while I
// was reading the dialog" impossible rather than merely unlikely.
//
// (`bd_speak_dl` still exists, but belongs to the CHECKBOX path: it stops the
// download confirm() re-firing every time the box is ticked. It has no say in
// what this dialog shows.)

// 2026-09-08 — the development notice, shown on the first click on Root and
// BEFORE the speech offer.
//
// It exists to explain an absence. Pairing now sits behind the curation code
// (there is no content screening yet), so a visitor finds a button missing and
// no account of why. An explained restriction reads as care; an unexplained one
// reads as a broken site.
//
// Shown every visit, like the speech dialog and for the same reason: no state,
// nothing to get out of step, and while BD is in development the notice is
// worth repeating. It should be deleted outright when it stops being true —
// not quietly left to rot behind a flag.
const DEV_CONTACT_EMAIL = 'wrcstewart@yahoo.co.uk';

function showDevNotice() {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.id = 'dev-notice';
    const box = document.createElement('div');
    box.className = 'si-box';

    const h = document.createElement('h2');
    h.textContent = 'This is a development version';

    const p1 = document.createElement('p');
    p1.textContent = 'You are very welcome to explore. All of the writing is here to be read, '
                   + 'and everything you need for that works normally.';

    const p2 = document.createElement('p');
    p2.textContent = 'What is not open yet is pairing — browsing together with another reader. '
                     + 'It sits behind a short code while the content checks that will accompany '
                     + 'it are still being built.';

    // The code field lives HERE rather than on the main screen: the notice is
    // already explaining why pairing is closed, so the place to open it is the
    // same breath — and it costs no permanent screen space on a phone.
    const codeRow = document.createElement('label');
    codeRow.className = 'dn-code';
    const codeLab = document.createElement('span');
    codeLab.textContent = 'Have a code? Enter it here:';
    const codeIn = document.createElement('input');
    codeIn.type = 'text';
    codeIn.maxLength = PAIR_CODE_LEN;
    codeIn.inputMode = 'numeric';
    codeIn.autocomplete = 'off';
    codeIn.placeholder = '••••';
    codeIn.value = storedPairCode();          // so a returning reader sees it is already held
    codeRow.append(codeLab, codeIn);

    const p3 = document.createElement('p');
    p3.className = 'si-fine';
    p3.textContent = 'If you do not have one, you are welcome to ask for it by email:';

    const a = document.createElement('a');
    a.className = 'dn-mail';
    a.href = 'mailto:' + DEV_CONTACT_EMAIL + '?subject=' +
             encodeURIComponent('ButterflyDreaming — request for the pairing code');
    a.textContent = DEV_CONTACT_EMAIL;

    const row = document.createElement('div');
    row.className = 'si-row';
    const ok = document.createElement('button');
    ok.className = 'si-yes';
    ok.textContent = 'Continue';
    row.append(ok);

    box.append(h, p1, p2, codeRow, p3, a, row);
    wrap.append(box);
    document.body.appendChild(wrap);

    const done = () => {
      const typed = codeIn.value.trim();
      // A complete code is stored; an emptied field REVOKES the stored one, so
      // clearing it is how a reader hands the code back.
      if (typed.length >= PAIR_CODE_LEN) rememberPairCode(typed);
      else if (!typed) forgetPairCode();
      wrap.remove();
      resolve();
    };
    ok.addEventListener('click', done);
    // Enter submits, since the field is the only thing to fill in.
    codeIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); done(); } });
  });
}

function showSpeechIntro() {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.id = 'speech-intro';
    const box = document.createElement('div');
    box.className = 'si-box';

    const h = document.createElement('h2');
    h.textContent = 'Would you like the text read aloud?';
    const p1 = document.createElement('p');
    p1.textContent = 'ButterflyDreaming can speak each node as you open it, in a voice that runs '
                   + 'entirely on your device — nothing is sent anywhere.';
    const p2 = document.createElement('p');
    p2.textContent = 'There is a music player at the foot of the screen. Music drops to the '
                   + 'background while text is being read.';
    const p3 = document.createElement('p');
    p3.className = 'si-fine';
    p3.textContent = 'About ' + SPEAK_DOWNLOAD_MB + ' MB downloads once, then works offline. Best on wi-fi.';

    const row = document.createElement('div');
    row.className = 'si-row';
    const yes = document.createElement('button');
    yes.className = 'si-yes';
    yes.textContent = 'Read aloud';
    const no = document.createElement('button');
    no.textContent = 'Not now';
    row.append(yes, no);

    box.append(h, p1, p2, p3, row);
    wrap.append(box);
    document.body.appendChild(wrap);

    const done = (accepted) => {
      wrap.remove();
      // Nothing recorded: the offer is made afresh on the next visit.
      resolve(accepted);
    };
    yes.addEventListener('click', () => done(true));
    no.addEventListener('click', () => done(false));
  });
}

// Progress goes where the Pair button will later sit — NOT in the reading
// panel, which the user is still reading when the download starts.
// What View's bar is naming, so progress messages can borrow it and give it
// back. Top-level because speechProgress is, and View's own code is in init().
// Updated in the SAME COMMIT as the border in style.css — see the self-check
// in init(). Green, 2026-10-09i.
// ── THE BUILD HALF OF THIS WAS STALE FOR FOURTEEN ROTATIONS (fixed 2026-10-11)
// It said `2026-10-11b` while style.css said `q`. Every canary edit since was a
// `str.replace()` with NO ASSERT, so once the target string stopped matching,
// each one silently did nothing while style.css advanced normally.
//
// AND THE SELF-CHECK PRINTED IT ON EVERY BOOT — "css build 2026-10-11q, viewer
// expects 2026-10-11b" — and still said "MATCH, both files current", because
// `ok` is computed from the COLOUR alone. So a readout that was telling the
// truth was contradicting itself in the same line, and I read the half that
// agreed with me. `ok` now takes the build into account too.
const BD_CANARY_EXPECTED = { hex: '#c0392b', rgb: 'rgb(192, 57, 43)', build: '2026-12-10a' };

let bdViewTitleText = '';

function speechProgress(msg) {
  const el = document.getElementById('pair-status');
  if (el) el.textContent = msg || '';
  // ── AND IN VIEW (2026-10-09) ──────────────────────────────────────────
  // #pair-status is one of the things View's blanket hide conceals, so a
  // first-use download — about 31 MB — would otherwise run with NO feedback:
  // press Speak, and nothing happens for several seconds with nothing saying
  // why. The view bar is the only thing on screen, so it says it there too,
  // and hands the title back when the message clears.
  if (document.body.classList.contains('view-active')) {
    const vt = document.getElementById('bd-view-title');
    if (vt) vt.textContent = msg || bdViewTitleText;
  }
}

async function enableSpeechFromIntro() {
  const box = document.getElementById('speak-toggle');
  if (box) box.checked = true;
  speakEnabled = true;
  audioUnlocked = true;
  // bd_speak is NOT written: this visit's answer lives in speakEnabled and the
  // checkbox, and dies with the page. Only the download consent persists.
  try { localStorage.setItem('bd_speak_dl', '1'); } catch (_) {}
  speechProgress('Downloading voice (about ' + SPEAK_DOWNLOAD_MB + ' MB)…');
  try {
    await speakReady();
    speechProgress('');
  } catch (err) {
    console.warn('[BD] voice load failed', err);
    speechProgress('Voice unavailable');
    setTimeout(() => speechProgress(''), 4000);
  }
}

// 2026-09-05 — has the user actually interacted yet?
//
// Root's card is primed at BOOT by handleChatReady, long before any gesture. It
// used to be spoken too, and every play() was rejected with NotAllowedError —
// whereupon the catch moved to the next utterance and burned through the whole
// queue failing. Two visible consequences: nothing spoke when Root was then
// clicked, because readingState already pointed at it; and if audio happened to
// unlock while that queue was draining, playback began from the MIDDLE of the
// text. Both reported, both this.
//
// Set by any gesture, not only the Speak tick — the checkbox is remembered in
// localStorage, so a returning user never ticks it and would otherwise never
// unlock.
let audioUnlocked = false;

// 2026-09-05 — hard mute while the introduction is on screen.
//
// insertNodeChunkAsCard speaks unconditionally, and it runs BEFORE the intro
// check further down the same function. So a user whose Speak box was already
// ticked from a previous visit heard Root start reading underneath the dialog
// asking whether they wanted it read. Set around the card insertion, cleared
// immediately after; the accepted branch then speaks deliberately.
let speechSuppressed = false;

function speak(raw, { interrupt = false, force = false } = {}) {
  // `force`: View's Speak button, a direct request to hear THIS text, which
  // the author wants independent of the Speak box (2026-11-13). Everything
  // else — node taps, arriving cards, auto-read — still follows the box.
  if (!speakEnabled && !force) return;
  // Queue nothing until audio can actually play. Dropping it is right: this is
  // text the user has not asked for yet, and it will be spoken properly on the
  // tap that follows.
  if (!audioUnlocked) return;
  if (speechSuppressed) return;
  const text = speechTextFrom(raw);
  if (!text) return;
  if (interrupt) stopSpeech();
  // Queue utterances, not the whole passage: reading starts on the first
  // sentence instead of after the last, and memory stays flat however long the
  // text is.
  // Verse is decided ONCE for the passage, from the text as a whole — a single
  // line carries no evidence either way, so deciding per utterance could not
  // work. The scale rides with each item because a second passage may be queued
  // behind this one and must keep its own pace.
  const verse = looksLikeVerse(text);
  // Per voice as of 2026-10-30: a fine-tune carries its own pace, so the global
  // scale is a multiplier on it and alba needs a different one from ringlet.
  const scale = lengthScaleFor(SPEAK_VOICE, verse);
  if (verse) console.log('[speak] verse: line gaps ' + SPEAK_LINE_GAP_MS +
                         'ms, scale ' + scale.toFixed(2));
  // A written pause lands on the LAST utterance of the segment before it, so
  // the reading says its line and then waits. `pendingGap` carries a pause that
  // had nothing before it — two in a row, or one at the very start — forward
  // onto whatever is queued next, instead of losing it.
  //
  // A LEADING pause is the one case a gap cannot express, and it must not be
  // fudged. Gaps sit BETWEEN utterances, so carrying a leading pause onto the
  // first line would put the silence AFTER the words instead of before them —
  // caught by unit-testing the six shapes, and silently moving a meditation's
  // silence is worse than ignoring it. It becomes a delay on the first play
  // instead, which is what it actually means.
  let leadGapMs = 0;
  for (const seg of splitPauseSegments(text)) {
    const us = splitUtterances(seg.text, { verse });
    us.forEach((u, i) => {
      const isLastOfSeg = (i === us.length - 1);
      speakQueue.push({
        text: u.text,
        gap: (isLastOfSeg && seg.gapMs != null) ? seg.gapMs : u.gap,
        scale,
      });
    });
    if (!us.length && seg.gapMs != null) {
      if (speakQueue.length) {
        // Two pauses in a row, or one after the last words: ADD, so
        // `%%bd_pause 3` then `%%bd_pause 5` is eight seconds rather than five.
        const tail = speakQueue[speakQueue.length - 1];
        tail.gap = (tail.gap || 0) + seg.gapMs;
      } else {
        leadGapMs += seg.gapMs;   // still before any words
      }
    }
  }

  syncViewSpeakBtn();      // queued counts as speaking — the label must not lag a lead gap
  if (leadGapMs > 0 && speakQueue.length) {
    // Generation-checked, like prepareUtterance: an interrupt during the lead
    // silence must not be followed by this timer starting the reading it
    // cancelled.
    const gen = speakGen;
    console.log('[speak] leading pause ' + leadGapMs + 'ms before the first line');
    setTimeout(() => { if (gen === speakGen) playNextSpeech(); },
               Math.min(PAUSE_MAX_MS, leadGapMs));
  } else {
    playNextSpeech();
  }
}

function stopSpeech() {
  speakGen++;
  unduckMedia();          // un-ticking Speak must not leave the music quiet
  speakAhead = null;      // the pre-synthesised utterance is for a queue that no longer exists
  speakQueue.length = 0;
  if (speakEls) for (const el of speakEls) { try { el.pause(); el.currentTime = 0; } catch (_) {} }
  speakBusy = false;
  syncViewSpeakBtn();
}

// Reassemble one card body into chunk source, restoring the %%bd_center split.
// 2026-09-30 — factored out of the chunk-card builder so it sits beside its
// INVERSE, readChunkBody below. That pairing is the whole point: this file has
// twice destroyed a script by reading back a card that was BUILT — Sv flattening
// %%bd_center, and the Down button welding the hint onto %%bd_]. A renderer
// whose inverse is somewhere else is how that happens.
//
// It moved because refreshCardsForViewMode needed it too: rewriting a chunk card
// with plain text would replace the .chunk-text divs readChunkBody looks for,
// and the two would silently stop agreeing.
function renderChunkBody(body, text, hint) {
  body.textContent = '';
  // %%bd_center on its own line splits the chunk: everything before is
  // left-aligned (default), everything after is centre-aligned. Simple
  // author-controlled layout knob for call-to-action tails without
  // needing a whole new chunk. Directive line is stripped.
  if (text) {
    const centerRE = /^%%bd_center[ \t]*$/m;
    const cm = text.match(centerRE);
    const preText  = cm ? text.slice(0, cm.index).replace(/\s+$/, '') : text;
    const postText = cm ? text.slice(cm.index + cm[0].length).replace(/^\s+/, '') : '';
    if (preText) {
      const el = document.createElement('div');
      el.className = 'chunk-text';
      renderTextWithHighlights(el, preText);
      body.appendChild(el);
    }
    if (postText) {
      const el = document.createElement('div');
      el.className = 'chunk-text chunk-text--center';
      renderTextWithHighlights(el, postText);
      body.appendChild(el);
    }
  }
  if (hint) {
    const hintEl = document.createElement('div');
    hintEl.className = 'chunk-hint';
    renderTextWithHighlights(hintEl, hint);
    body.appendChild(hintEl);
  }
}

function readChunkBody(bodyEl) {
  const parts = bodyEl.querySelectorAll('.chunk-text');
  const pieces = [];
  parts.forEach(p => {
    const s = serialiseHighlights(p).trim();
    if (!s) return;
    pieces.push(p.classList.contains('chunk-text--center') ? '%%bd_center\n' + s : s);
  });
  return pieces.join('\n\n');
}

// 2026-09-01 — the tap-again hints are suppressed under UNIFIED_FOCUS.
//
// A non-Root node now expands its neighbourhood on the SAME tap that opens its
// text, and advanceOrNavigate returns immediately on any further tap. So every
// "tap once more" hint named a gesture that no longer does anything: the
// connected nodes are already on screen, and chunks past the first are
// unreachable. Suppressed rather than reworded — there is no second gesture to
// describe, so any wording would be wrong.
//
// Two exceptions keep the original strings, because in both the extra tap is
// still real: Root, whose staged boot advances message by message, and ?uf=0,
// which restores the old rhythm wholesale.
function getChunkHint(isLast, hasDescendants, node, isRoot) {
  const oneTap = UNIFIED_FOCUS && !isRoot;
  if (!isLast) return oneTap ? '' : CHUNK_HINT_MORE;
  if (hasDescendants) {
    // bd_V* TextNodes (visual-module preview nodes like bd_V_Kolam_1) get
    // a nudge toward the Player toggle since that's the whole point of
    // arriving here — the one hint here that was never about tapping the node.
    if (node && node.data) {
      const type = node.data('type');
      const name = node.data('name') || '';
      if (type === 'TextNode' && name.startsWith('bd_V')) {
        return oneTap
          ? 'Try the Player, below right.'
          : 'Try the Player (below right) or tap once more to see connected nodes.';
      }
    }
    // Not on Root either (2026-11-14, author: "not needed"): Root's last
    // message already reveals its children by itself — the
    // `(isRoot || isArriving) && isLast && hasNavDescendants` block in
    // advanceOrNavigate — so "tap once more" asked for a tap that does nothing
    // new. Root's "Tap for next message" (CHUNK_HINT_MORE) is unaffected.
    return (oneTap || isRoot) ? '' : CHUNK_HINT_NAVIGATE;
  }
  // A dead end is a fact about the graph rather than an instruction to tap, so
  // this one survives the change unaltered.
  return CHUNK_HINT_NO_MORE;
}
let chatStackEl            = null;    // #chat-stack — History panel (older cards)
let currentStackEl         = null;    // #current-stack — Current panel (single newest card); 2026-08-14 split

// 2026-08-14 — initial-root zoom-down factor. cy.fit on a single 76 px root
// in an ~800 px canvas zooms in aggressively (~5×) so root ends up filling
// half the viewport. We halve-plus-a-bit so root reads as a comfortable
// medium-sized node, not the visual focus of the whole page. Applied at both
// the initial (pre-boot-settled) fit and the authoritative post-rAF re-fit.
// Only affects the one-node initial view; multi-node fits (nav, back-button)
// land at a natural comfortable zoom without needing this clamp.
const ROOT_INITIAL_ZOOM_FACTOR = 0.7;
let cards                  = [];      // ordered bottom-up; cards[length-1] is the top
let nextCardSerial         = 1;     // unique id counter across all kinds
let nextLocalSerial        = 1;     // "Local (k)" label counter — only locals consume it
let defaultStackEl         = null;    // #default-stack — central system-message hub

// 2026-08-14 — promote whatever card is currently in #current-stack down to
// the top of #chat-stack (History). Called from createCard() before inserting
// a fresh card, and from enterNode() so a pure node-tap navigation also clears
// Current even when no new card follows. No-op if Current is empty.
function promoteCurrentToHistory() {
  if (!currentStackEl || !chatStackEl) return;
  const top = currentStackEl.firstElementChild;
  if (!top) return;
  chatStackEl.prepend(top);              // moves the DOM node atomically; keeps cards[] intact (cards[] tracks logical state, not DOM parent)
  chatStackEl.scrollTop = 0;             // freshly-arrived history card is what the eye expects to see
}

function createSystemCardEl(label) {
  const el = document.createElement('div');
  el.className = 'card system';
  const head = document.createElement('div');
  head.className = 'card-head';
  head.textContent = label || 'System';
  const body = document.createElement('div');
  body.className = 'card-body';
  body.contentEditable = 'false';
  el.append(head, body);
  return el;
}

// cy.fit() takes absolute pixel padding, which eats a much larger viewport
// fraction on phones than on desktop. Compute padding as a fraction of the
// smaller canvas dimension, with a floor (so things don't touch the edge) and
// a cap (so desktop doesn't waste space). Caller passes the original "ideal"
// padding as the cap.
// 2026-09-13 — fit the visible graph once the layout has actually settled.
//
// Layouts here run with animate:true and animationDuration 400-450ms. A fit
// fired on a fixed short delay lands MID-ANIMATION and is then overridden when
// the animation completes, so the graph keeps whatever framing it had. That is
// what made a deep-link arrival draw its neighbourhood at roughly twice the
// canvas height: measured 704x458 inside 243px, at the zoom held from boot.
//
// So wait for `layoutstop` rather than guessing, with a timeout as the fallback
// for the case where no layout runs at all. Whichever arrives first wins; the
// other is a no-op.
//
// setTimeout, never requestAnimationFrame: rAF does not fire in a tab that is
// not being painted, and a deep link very often opens in a background tab.
function fitVisibleWhenSettled(cyInst, tag) {
  if (!cyInst) return;
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    try {
      cyInst.resize();
      const visible = cyInst.elements(':visible');
      if (!visible.length) return;
      const before = cyInst.zoom();
      cyInst.fit(visible.not('.parked-mark, .imported-mark'), fitPadding(cyInst, 120));
      console.log('[BD] ' + tag + ' fit: ' + visible.length + ' elements, zoom ' +
                  before.toFixed(3) + ' -> ' + cyInst.zoom().toFixed(3));
    } catch (err) { console.warn('[BD] ' + tag + ' fit failed', err); }
  };
  try { cyInst.one('layoutstop', run); } catch (_) {}
  setTimeout(run, 900);   // fallback: no layout ran, or layoutstop never fired
}

function fitPadding(cy, maxPad) {
  // 2026-08-23 — fraction cut 0.08 -> 0.03, floor 20 -> 10.
  //
  // At 0.08 the padding was 14% of the width and 16% of the height on a phone,
  // which is the "about 15% of the area unused, horizontally AND vertically"
  // that was reported. Symmetric unused margin can only be padding: a correct
  // fit pegs one dimension at 100%, so slack on BOTH means the fit was never
  // given the room. Tightening the content cannot touch it.
  //
  // Now ~5% of width and ~6% of height on a phone, ~4/6% on desktop.
  //
  // Note `maxPad` is effectively dead and has been for some time — the
  // computed value is always smaller than the 40-120 callers pass, so it never
  // binds. Left in place rather than removed, because it is the only record of
  // what each caller INTENDED, and a future change to the fraction could make
  // it live again.
  const dim = Math.min(cy.width(), cy.height());
  return Math.max(10, Math.min(maxPad, dim * 0.03));
}

// ── Bot-context (bd_ai_read) helpers ─────────────────────────────────────────
// Curators author bot-only context in square brackets [ … ] inside nav-node
// text. On Save the bracket form is normalised to %%bd_ai_read [ … %%bd_] for
// storage (one-canonical-form, parseable). On render the inverse applies:
// curator view (#dev-code non-empty) un-normalises back to [ … ]; ordinary
// user view strips the directive entirely. bdbot reads the raw stored text
// straight from memgraph and bypasses this layer.
//
// Round-trip contract: content between [ and ] is placed VERBATIM between
// %%bd_ai_read [ and %%bd_]. No whitespace added or stripped. Known limitation
// — bracket content containing the literal substrings "[", "]", or "%%bd_]"
// is not supported.
// 2026-09-25 — the block is written on THREE LINES, like every other one.
//
// It used to be inline: `%%bd_ai_read [content%%bd_]`, all on one line, with
// the closer following the content directly. The TOKEN was right — `%%bd_]`
// is what closes a %%bd_score block too, and it carries the `%%bd_` prefix
// because every directive line starts with one, so a closer can never be
// confused with prose that happens to begin with `]`.
//
// The SHAPE was the anomaly. A score block puts `%%bd_]` on its own line and
// every module parser closes only on a line whose trim is exactly that. Hand
// an inline block to one of those and it reads the opener as an ordinary
// single-line directive — the value is `[content` rather than `[` — so the
// NOTE is truncated to its first line and the remainder dropped in silence.
//
// (Measured, having first guessed otherwise: what survives is the score. I
// expected the parser to enter bracket state and swallow everything after,
// and it does not, because the value is not exactly `[`. The damage is to the
// curator's note, not to the module's content — smaller than I said, and
// still worth removing.)
//
// Nothing uses it yet (zero nodes), which makes now the only cheap moment.
// Merge is what would have exposed it: that is the operation which puts a text
// node's curator notes into the same script as a module's directives, and then
// a line-based parser meets a shape it cannot read.
//
// The READERS accept both, so a block hand-written inline still works and
// anything already stored keeps loading.
const BOT_BLOCK_RE = /%%bd_ai_read[ \t]*\[[ \t]*\n?([\s\S]*?)\n?[ \t]*%%bd_\]/g;

// What the curator TYPES: [[ … ]], doubled deliberately.
//
// 2026-09-25 — single brackets were the original convention and could not be
// made safe. ABC notation writes a chord as [CEA], so a score saved through
// this path had its chords rewritten as bot blocks; the score was destroyed
// in silence. Anchoring a note to whole lines would have dodged that, but it
// makes the rule POSITIONAL — a note is a note because of where it sits — and
// forbids an inline aside. Doubling makes it explicit instead: a note is a
// note because you typed two brackets. [CEA] can never be mistaken for one.
//
// The DOUBLING IS FOR AUTHORING ONLY. What gets stored is the ordinary
// single-bracket block, %%bd_ai_read [ … %%bd_], because the ambiguity being
// solved exists in prose sitting next to notation and not in stored text,
// which already carries the %%bd_ai_read prefix. A %%bd_]] closer would also
// break every module parser — they close a bracket block only on a line whose
// trim is exactly %%bd_], so a doubled closer would never close and the parser
// would swallow the rest of the script.
//
// Known limitation, as before: note content containing "]]" is not supported.
const BOT_AUTHOR_RE = /\[\[([\s\S]*?)\]\]/g;

function normalizeBotBlocks(text) {
  if (typeof text !== 'string') return text;
  // A match containing a directive is NOT a curator note — leave it alone.
  //
  // 2026-09-25, and this is older than the line-shape change above. The
  // pattern `[ … ]` happily spans a whole score block, because `%%bd_]` ends
  // in `]`: given
  //
  //     %%bd_score [
  //     axiom: F+F
  //     %%bd_]
  //
  // it matched from the `[` on the first line to the `]` on the last and
  // rewrote the lot as a bot block — "%%bd_score %%bd_ai_read [" with a
  // severed closer below it. The score was destroyed on save, in silence.
  //
  // Latent so far only because this path is the nav-node panel and module
  // scripts have not travelled through it. Merge is precisely what would
  // have introduced them to each other.
  //
  // Conservative on purpose: a note that genuinely mentions "%%bd_" is left
  // unconverted, which loses a marking, where the other way round loses a
  // score. Found by a test written to check something else.
  return text.replace(BOT_AUTHOR_RE, (m, inner) =>
    /%%bd_/.test(inner) ? m : '%%bd_ai_read [\n' + inner.trim() + '\n%%bd_]');
}
function unnormalizeBotBlocks(text) {
  if (typeof text !== 'string') return text;
  // Back into the doubled form the curator types, closing the round trip.
  return text.replace(BOT_BLOCK_RE, (m, inner) => '[[' + inner + ']]');
}
function stripBotBlocks(text) {
  if (typeof text !== 'string') return text;
  return text.replace(BOT_BLOCK_RE, '');
}

function setSystemText(content, meta) {
  if (!defaultStackEl) return;
  let topEl = defaultStackEl.firstElementChild;
  if (!topEl) {
    topEl = createSystemCardEl();
    defaultStackEl.prepend(topEl);
  }
  const body = topEl.querySelector('.card-body');
  if (!body) return;

  // meta = { label, name } marks the card as a save-target for a navigation
  // node. The whole body is replaced (not appended) and becomes editable so
  // the user can rewrite the text before pressing Save.
  if (meta) {
    body.textContent = '';
    body.contentEditable = 'true';
    topEl.dataset.bdLabel = meta.label;
    topEl.dataset.bdName  = meta.name;
    // bot-context display fork (see bot_context.md §4.1): curator view
    // un-normalises %%bd_ai_read blocks back to [ … ]; ordinary user view
    // strips them entirely. Render-time evaluation against #dev-code per §4.3.
    const devCodeEl = document.getElementById('dev-code');
    const curatorView = !!(devCodeEl && devCodeEl.value.trim());
    const displayContent = curatorView
      ? unnormalizeBotBlocks(content)
      : stripBotBlocks(content);
    const block = document.createElement('div');
    block.className = 'system-insert';
    block.textContent = displayContent;
    body.appendChild(block);
    requestAnimationFrame(() => {
      body.scrollTop = 0;
      defaultStackEl.scrollTop = 0;
    });
    updateSaveButtonState();
    return;
  }

  // No meta — non-editable append (buddy chip tooltips, TextNode details, …).
  body.contentEditable = 'false';
  delete topEl.dataset.bdLabel;
  delete topEl.dataset.bdName;

  // Remove any prior trailing spacer before measuring / appending.
  const oldSpacer = body.querySelector('.system-spacer');
  if (oldSpacer) oldSpacer.remove();

  // Wrap each insert in a block <div> so its offsetTop / offsetHeight are
  // unambiguous (inline span.offsetTop returns the line box top, which can
  // be misleading) and so each insert starts on its own line.
  const block = document.createElement('div');
  block.className = 'system-insert';
  block.textContent = content;
  body.appendChild(block);

  // Trail with a spacer the FULL visible height so scrollHeight - clientHeight
  // is always >= block.offsetTop with slack to spare. With a "just enough"
  // spacer (= visibleH - insertHeight) the desired scrollTop lands exactly at
  // max and any sub-pixel rounding clamps it down, leaving short inserts at
  // the bottom of the panel.
  const spacer = document.createElement('div');
  spacer.className = 'system-spacer';
  spacer.style.height = body.clientHeight + 'px';
  body.appendChild(spacer);

  // Defer one frame so the spacer is fully laid out before we read offsetTop
  // and assign scrollTop — otherwise the assignment may use a stale, pre-
  // spacer scrollHeight and be clamped.
  requestAnimationFrame(() => {
    body.scrollTop = block.offsetTop;
    defaultStackEl.scrollTop = 0;
  });
  updateSaveButtonState();
}

// Forward declared — assigned inside setupInteractions once the dev-code
// element and save button are wired. Safe to call before assignment.
let updateSaveButtonState = () => {};

function hslDistance(hsl1, hsl2) {
  let dh = Math.abs(hsl1.h - hsl2.h);
  if (dh > 180) dh = 360 - dh;
  return (dh / 180) * 0.6 + Math.abs(hsl1.s - hsl2.s) * 0.2 + Math.abs(hsl1.l - hsl2.l) * 0.2;
}

function sortClustersByColour(clusters) {
  if (!clusters.length) return clusters;
  const byId = new Map(clusters.map(c => [c.id(), c]));
  const unvisited = new Set(clusters.map(c => c.id()));
  const result = [];
  let current = clusters[0];
  unvisited.delete(current.id());
  result.push(current);
  while (unvisited.size > 0) {
    let nearest = null, minDist = Infinity;
    for (const id of unvisited) {
      const dist = hslDistance(hexToHsl(current.data('colour')), hexToHsl(byId.get(id).data('colour')));
      if (dist < minDist) { minDist = dist; nearest = byId.get(id); }
    }
    unvisited.delete(nearest.id());
    result.push(nearest);
    current = nearest;
  }
  return result;
}

// --- RGB nearest-neighbour sort (alternative to HSL above) ---
// Cosine similarity: dot product of unit-length RGB vectors (range 0–1, higher = more similar).
// Normalising removes the effect of brightness so only the direction (hue/saturation ratio)
// determines the score. Black (magnitude 0) returns 0 against everything.

function rgbDotProduct(hex1, hex2) {
  function toRgb(h) {
    h = h.replace('#', '');
    return { r: parseInt(h.slice(0,2),16)/255, g: parseInt(h.slice(2,4),16)/255, b: parseInt(h.slice(4,6),16)/255 };
  }
  const a = toRgb(hex1), b = toRgb(hex2);
  const magA = Math.sqrt(a.r*a.r + a.g*a.g + a.b*a.b);
  const magB = Math.sqrt(b.r*b.r + b.g*b.g + b.b*b.b);
  if (magA === 0 || magB === 0) return 0;
  return (a.r*b.r + a.g*b.g + a.b*b.b) / (magA * magB);
}

function sortClustersByRgb(clusters, startCluster) {
  if (!clusters.length) return clusters;
  const byId = new Map(clusters.map(c => [c.id(), c]));

  function greedyChain(start) {
    const unvisited = new Set(clusters.map(c => c.id()));
    const chain = [];
    let cur = start;
    unvisited.delete(cur.id());
    chain.push(cur);
    while (unvisited.size > 0) {
      let nearest = null, maxDot = -Infinity;
      for (const id of unvisited) {
        const dot = rgbDotProduct(cur.data('colour'), byId.get(id).data('colour'));
        if (dot > maxDot) { maxDot = dot; nearest = byId.get(id); }
      }
      unvisited.delete(nearest.id());
      chain.push(nearest);
      cur = nearest;
    }
    return chain;
  }

  function chainScore(chain) {
    let s = 0;
    for (let i = 0; i < chain.length - 1; i++)
      s += rgbDotProduct(chain[i].data('colour'), chain[i+1].data('colour'));
    // Close the loop so we score a cycle, not a path
    s += rgbDotProduct(chain[chain.length-1].data('colour'), chain[0].data('colour'));
    return s;
  }

  // Try every starting cluster, keep the highest-scoring chain
  let best = null, bestScore = -Infinity;
  for (const c of clusters) {
    const chain = greedyChain(c);
    const score = chainScore(chain);
    if (score > bestScore) { bestScore = score; best = chain; }
  }

  // Rotate so startCluster appears first
  if (startCluster && byId.has(startCluster.id())) {
    const idx = best.findIndex(c => c.id() === startCluster.id());
    if (idx > 0) best = [...best.slice(idx), ...best.slice(0, idx)];
  }

  return best;
}

// --- Helpers ---

function desaturate(hex, amount) {
  amount = (amount !== undefined) ? amount : 0.45;
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let s = 0, h = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  const ns = s * (1 - amount);
  function hue2rgb(p, q, t) {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  }
  let nr, ng, nb;
  if (ns === 0) {
    nr = ng = nb = l;
  } else {
    const q = l < 0.5 ? l * (1 + ns) : l + ns - l * ns;
    const p = 2 * l - q;
    nr = hue2rgb(p, q, h + 1 / 3);
    ng = hue2rgb(p, q, h);
    nb = hue2rgb(p, q, h - 1 / 3);
  }
  const toHex = x => Math.round(x * 255).toString(16).padStart(2, '0');
  return '#' + toHex(nr) + toHex(ng) + toHex(nb);
}

function hexToHsl(hex) {
  const r = parseInt(hex.slice(1,3), 16) / 255;
  const g = parseInt(hex.slice(3,5), 16) / 255;
  const b = parseInt(hex.slice(5,7), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return { h: h * 360, s, l };
}

function hslToHex(h, s, l) {
  if (s === 0) {
    const v = Math.round(l * 255).toString(16).padStart(2, '0');
    return `#${v}${v}${v}`;
  }
  function hue2rgb(p, q, t) {
    if (t < 0) t += 1; if (t > 1) t -= 1;
    if (t < 1/6) return p + (q - p) * 6 * t;
    if (t < 1/2) return q;
    if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
    return p;
  }
  h /= 360;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const toHex = x => Math.round(x * 255).toString(16).padStart(2, '0');
  return '#' + toHex(hue2rgb(p, q, h + 1/3)) + toHex(hue2rgb(p, q, h)) + toHex(hue2rgb(p, q, h - 1/3));
}

function blendColours(parents) {
  // parents: [{ hex, weight }] — weights normalised to sum 1.0
  // Hue: weighted circular mean via sin/cos vectors
  // Saturation scaled by vector magnitude — opposing hues reduce toward grey
  // rather than tipping randomly to one side of the colour wheel
  let sinSum = 0, cosSum = 0, sSum = 0, lSum = 0;
  parents.forEach(p => {
    const hsl = hexToHsl(p.hex);
    const hRad = hsl.h * Math.PI / 180;
    sinSum += p.weight * Math.sin(hRad);
    cosSum += p.weight * Math.cos(hRad);
    sSum   += p.weight * hsl.s;
    lSum   += p.weight * hsl.l;
  });
  const magnitude = Math.sqrt(sinSum * sinSum + cosSum * cosSum);
  let h = Math.atan2(sinSum, cosSum) * 180 / Math.PI;
  if (h < 0) h += 360;
  return hslToHex(h, sSum * magnitude, lSum);
}

function computeBlendedColours(cy) {
  // SubFamily nodes: Family nodes whose name is NOT in the top-level FAMILY_COLOURS palette.
  // Top-level Family nodes are identified by FAMILY_COLOURS[name] — they are never blended,
  // regardless of what DESCENDS_FROM edges exist (DB direction for SubFamily edges may vary).
  cy.nodes('[type="Family"]').forEach(node => {
    if (FAMILY_COLOURS[node.data('name')]) return; // top-level Family — preserve its colour

    // Use direction-agnostic connected-edge lookup so DB edge direction doesn't matter
    const descEdges = node.connectedEdges('[type="DESCENDS_FROM"]');
    const parents = descEdges.connectedNodes().filter(p =>
      p.data('type') === 'Family' && FAMILY_COLOURS[p.data('name')]
    );
    if (parents.length === 0) return;

    node.addClass('subfamily');

    const rawInputs = parents.map(p => {
      const edge = descEdges.filter(e =>
        e.source().id() === p.id() || e.target().id() === p.id()
      ).first();
      return { hex: p.data('colour'), weight: edge.data('weight') || 1 };
    });
    const total = rawInputs.reduce((s, p) => s + p.weight, 0);
    const blendInputs = rawInputs.map(p => ({ ...p, weight: p.weight / total }));
    const colour = blendColours(blendInputs);
    node.data('colour', colour);
    node.data('blendedColour', colour);
    // 2026-08-29 — how much single-family identity survives the blend. Recorded
    // HERE because this is the only place that knows the parentage; a colour on
    // its own cannot tell a six-way blend from a family that happens to be
    // muted, which is exactly the mistake that made Spirit dim.
    // 1/sqrt(n): two parents keep most of their identity, six keep little.
    node.data('inkPurity', 1 / Math.sqrt(parents.length));
  });

  // Bud/Cluster nodes — direction-agnostic lookup for parent Family nodes
  cy.nodes('[type="Cluster"]').forEach(node => {
    const descEdges = node.connectedEdges('[type="DESCENDS_FROM"]');
    const parents = descEdges.connectedNodes().filter(p => p.data('type') === 'Family');
    if (parents.length === 0) return;

    const rawInputs = parents.map(p => {
      const edge = descEdges.filter(e =>
        e.source().id() === p.id() || e.target().id() === p.id()
      ).first();
      return { hex: p.data('colour'), weight: edge.data('weight') || 1 };
    });
    const total = rawInputs.reduce((s, p) => s + p.weight, 0);
    const blendInputs = rawInputs.map(p => ({ ...p, weight: p.weight / total }));
    const colour = blendColours(blendInputs);
    node.data('colour', colour);
    node.data('blendedColour', colour);
    // Purity CASCADES: a cluster hanging off one sub-family is no purer than
    // that sub-family. Seasons/Cycles has a single parent, Living World, which
    // is itself a four-way blend — which is why it read as a strong colour.
    const pp = parents.map(p => (typeof p.data('inkPurity') === 'number' ? p.data('inkPurity') : 1));
    node.data('inkPurity', (pp.reduce((s, x) => s + x, 0) / pp.length) / Math.sqrt(parents.length));
  });

  // Colour DESCENDS_FROM edges — find the top-level Family endpoint (direction-agnostic)
  cy.edges('[type="DESCENDS_FROM"]').forEach(edge => {
    const src = edge.source(), tgt = edge.target();
    const topFamily = FAMILY_COLOURS[src.data('name')] ? src
                    : FAMILY_COLOURS[tgt.data('name')] ? tgt
                    : (src.data('type') === 'Family' ? src : tgt);
    // 2026-11-14 — Conversations -> Gateways resolves to Gateways' own WHITE,
    // which at the families' 2.5px read as the thick line. A grey of about the
    // families' luminance (relative luminance ~0.25) makes all seven read equal.
    const parentColour = topFamily.data('name') === 'Gateways' ? '#8c8c8c'
                       : (topFamily.data('colour') || '#444444');
    edge.style('line-color', parentColour);
    // Recorded so a stylesheet arrowhead can match: this inline line-color is a
    // bypass, which a stylesheet mapper cannot read back (see edge.jh-target / jh-source).
    edge.data('lineColour', parentColour);
  });

  // Colour CLUSTER_REL edges from their target Cluster's blended colour
  cy.edges('[type="CLUSTER_REL"]').forEach(edge => {
    const cluster = edge.target();
    const colour = cluster.data('blendedColour') || cluster.data('colour') || '#666666';
    edge.data('colour', colour);
  });

}

function toPlain(val) {
  if (val === null || val === undefined) return val;
  if (typeof val === 'object' && typeof val.toNumber === 'function') return val.toNumber();
  if (typeof val === 'object' && val.constructor &&
      ['DateTime', 'LocalDateTime', 'Date', 'Time', 'LocalTime', 'Duration'].includes(val.constructor.name)) {
    return val.toString();
  }
  return val;
}

function getElementId(entity) {
  return (entity.elementId !== undefined) ? entity.elementId : entity.identity.toString();
}

// stable_id_spec.md — the cytoscape id for a NODE is its durable `url`, a UUID
// property written once at creation and identical in every client, forever.
//
// getElementId() is Memgraph's own handle: not stored, and documented in this
// file as returning DIFFERENT values for the same Cluster or Family in
// different query contexts. That instability is what forced the name-based
// dedup (now deleted) and what let a partner's crumb point at nothing.
//
// The rule for this pass: no site may mint a NODE id from getElementId. It
// remains correct for EDGES, whose ids never cross clients.
// The fallback is defensive only — every labelled node has a url (verified:
// 393 of 393, all distinct).
function nodeId(entity) {
  const url = entity && entity.properties && entity.properties.url;
  return (typeof url === 'string' && url) ? url : getElementId(entity);
}

function flattenProps(props) {
  const out = {};
  for (const k in props) out[k] = toPlain(props[k]);
  return out;
}

// --- MM1.6 (2026-07-05) Media-module registry ---
// Maps the `%%bd_module <id>` identifier to the iframe URL. Identifier and
// URL are decoupled deliberately — the identifier is the user-facing name
// (bd_V_Kolam), the URL is an implementation detail (/bd_V_Kolam/index.html
// after the 2026-07-05 full URL rename — path was /visual1/ before).
// Module registry (2026-08-05 v16) — consolidated from separate
// MODULE_REGISTRY + hardcoded standaloneBaseUrl into one object with both
// URLs per module. Keys match the `%%bd_module <id>` directive. Values:
//   embedded   — served under BD (iframe src for Player mode)
//   standalone — external stand-alone player (target for "Copy Link to")
// Extendable in-place; when this grows past ~5 modules consider promoting
// to a JSON manifest served from /api/modules.
// THREE fields, and the first thing to get straight is that `standalone` and
// `page` are NOT two names for the same thing (2026-09-30):
//
//   embedded    BD's own iframe wrapper, same origin.
//
//   standalone  A DEEP-LINK TARGET. buildExternalWebsiteUrl appends
//               `?data=<base64>` or a JSP form, and the page at the other end
//               DECODES it and renders the script it was sent. Only the three
//               older repos can do this, and they are still live and still
//               working — which is why they are still named here.
//
//   page        THE MODULE'S HOME: one of the four 2026-09-30
//               `ButterflyDreaming-Standalone-*` repos. A place to play with
//               the module, read its README and copy a script OUT of it.
//               These read NOTHING from the URL — deep linking was dropped on
//               purpose, the apparatus being the reason the old ones froze.
//
// So do NOT "tidy" this by pointing `standalone` at a `page`. The link would
// still open, the module would still draw, and the script the user was trying
// to send would be silently replaced by the page's default — which is the
// worst failure available here, because nothing anywhere would report it.
const MODULES = {
  // ── `kind` (2026-10-08) — WHERE the module's output goes ──────────────
  // View, and later the collage, must place a module's Output: a visual one
  // fills the space, a musical one is a shallow strip at the foot. That is a
  // property of the module and belongs here.
  //
  // NOT inferred from the `bd_V_` / `bd_M_` prefix, though it could be today.
  // A naming convention used as logic is the enumerating-matcher fault: it
  // works until someone writes a module whose name does not fit, and then it
  // fails silently by placing the output in the wrong band. One declared field
  // cannot drift from the thing it describes.
  'bd_V_Kolam': {
    kind:       'visual',
    embedded:   '/bd_V_Kolam/index.html',
    standalone: 'https://wrcstewart.github.io/bd_V_Kolam/preview.html',
    page:       'https://wrcstewart.github.io/ButterflyDreaming-Standalone-Kolam/',
  },
  // Still no `standalone`, and still deliberately: no page exists that can
  // receive a 3D script by URL. getStandaloneUrl returns null, which is the
  // honest answer and is what drives the warning in buildExternalWebsiteUrl.
  // It does now have a `page` — see the note there.
  'bd_V_Kolam3D': {
    kind:       'visual',
    embedded:   '/bd_V_Kolam3D/index.html',
    page:       'https://wrcstewart.github.io/ButterflyDreaming-Standalone-Kolam3D/',
  },
  // 2026-11-12 — the endless shan shui landscape. No `standalone` (nothing
  // receives a script by URL) and no `page` yet: `Shan Shui Endless.html` is
  // an exploration page served by BD, not a published Standalone repo.
  'bd_V_ShanShuiV1': {
    kind:       'visual',
    embedded:   '/bd_V_ShanShuiV1/index.html',
  },
  // 2026-11-15 — Lorenz's attractor in 3D (V_Lorenz/, from the Workbench).
  // No `standalone` and no `page` yet, as for Shan Shui.
  'bd_V_LorenzV1': {
    kind:       'visual',
    embedded:   '/bd_V_LorenzV1/index.html',
  },
  'bd_M_ABC': {
    kind:       'music',
    embedded:   '/bd_M_ABC/index.html',
    standalone: 'https://wrcstewart.github.io/bd_M_ABC/preview.html',
    page:       'https://wrcstewart.github.io/ButterflyDreaming-Standalone-ABC/',
  },
  'bd_M_Fractal': {
    kind:       'music',
    embedded:   '/bd_M_Fractal/index.html',
    standalone: 'https://wrcstewart.github.io/bd_M_Fractal/preview.html',
    page:       'https://wrcstewart.github.io/ButterflyDreaming-Standalone-Fractal/',
  },
  // 2026-10-01 — the granular drone. No `standalone` and no `page` yet: it has
  // neither a deep-link target nor a published repo, and naming one that does
  // not exist is worse than naming none.
  'bd_M_DroneFrac': {
    kind:       'music',
    embedded:   '/bd_M_DroneFrac/index.html',
    // 2026-10-08 — the standalone exists and is live now, so it can be named.
    page:       'https://wrcstewart.github.io/ButterflyDreaming-Standalone-DroneFrac/',
  },
};

// THE MODULE'S SQUARE — the picture BD lays its arrows and Extension strip
// round. Kolam and Kolam3D are found by their id, which predates this; a newer
// module marks its canvas `data-bd-square` instead of borrowing a name that
// would say "kolam" (2026-11-12, bd_V_ShanShuiV1). A MARKER, not a list of
// module ids, so the next visual module needs no change here.
function moduleSquareIn(doc) {
  return (doc && (doc.getElementById('kolam-canvas') || doc.querySelector('[data-bd-square]'))) || null;
}

function getModuleUrl(moduleId) {
  return (MODULES[moduleId] && MODULES[moduleId].embedded) || null;
}

// 'visual' | 'music' | null. Null for an unknown module, which View treats as
// visual — filling the space is the safer guess for something that may draw.
function getModuleKind(moduleId) {
  return (MODULES[moduleId] && MODULES[moduleId].kind) || null;
}

function getStandaloneUrl(moduleId) {
  return (MODULES[moduleId] && MODULES[moduleId].standalone) || null;
}

// The module's own page. Carries no script — see the note on MODULES.
function getModulePageUrl(moduleId) {
  return (MODULES[moduleId] && MODULES[moduleId].page) || null;
}

// Extract the module identifier from a node's text: first line matching
// `%%bd_module <id>` wins. Returns null when no such line is present
// (i.e., not a media node) or on non-string input.
function parseModuleId(text) {
  if (typeof text !== 'string') return null;
  const match = text.match(/^%%bd_module\s+(\S+)/m);
  return match ? match[1] : null;
}

// ══ COLLAGE v1 (2026-10-08) ══════════════════════════════════════════════
// A collage is a NODE whose script opens `%%bd_collage 1`, followed by one
// `%%bd_module <id>` block per slot. Blocks are IMPLICITLY delimited — the next
// `%%bd_module` or the end of the text — and `%%bd_]` closes a CONTENT block
// only. One bracket level, never two.
//
// Placement is NOT a directive in v1, and that is deliberate. It is derived
// from the module's declared `kind`: a visual block is the picture, a `text`
// block is the overlay, a music block is the strip at the foot. A `%%bd_slot`
// directive would be a control that decides nothing while there is exactly one
// slot per kind — and the rule this plan runs on is that a control earns its
// place only when the value cannot be chosen without perceiving the outcome.
// When two visual blocks become possible, that is when placement needs saying.
//
// `text` is a PSEUDO-MODULE: there is no iframe, no registry entry and no URL.
// It is spelled as a module header because that is what makes Merge uniform —
// every slot arrives the same way, and a text node needs no special case on the
// way in.
const BD_COLLAGE_RE = /^%%bd_collage[ \t]+(\d+)/m;

// The body of the one `%%bd_text [ … %%bd_]` block in a slot script. Only
// `%%bd_text` is harvested: `%%bd_score` and its relatives belong to the module
// and must travel through `script` untouched, which is why this does not simply
// take the first bracket block it meets.
function collageTextBody(script) {
  const out = [];
  let inside = false;
  for (const line of String(script).split('\n')) {
    if (inside) {
      if (BD_BLOCK_CLOSE_RE.test(line)) break;
      out.push(line);
      continue;
    }
    if (/^%%bd_text[ \t]+\[[ \t]*$/.test(line)) inside = true;
  }
  return out.join('\n').trim();
}

// Returns null for any node that is not a collage, so every caller can use it
// as the discriminator and no second idea of "is this a collage" can appear.
function parseCollage(text) {
  if (typeof text !== 'string') return null;
  const vm = text.match(BD_COLLAGE_RE);
  if (!vm) return null;

  const blocks = [];
  let cur = null;
  for (const line of text.split('\n')) {
    // THE HEADER IS TESTED FIRST, ON EVERY LINE. That is not an ordering
    // detail — it IS the "a module header implicitly closes an open content
    // block" rule, enforced by construction rather than by a flag that could
    // be left set. Without it an unterminated `%%bd_text [` swallows every
    // later slot, which is the one failure this format can suffer silently.
    const mh = line.match(/^%%bd_module[ \t]+(\S+)/);
    if (mh) {
      // The header travels WITH the block, so a slot script is a valid module
      // script on its own. That is what lets it be posted to the module
      // unchanged, and what lets Merge be its own inverse.
      cur = { moduleId: mh[1], lines: [line] };
      blocks.push(cur);
      continue;
    }
    if (cur) cur.lines.push(line);
    // Lines before the first header are the collage's own preamble
    // (`%%bd_collage`, and whatever arrangement directives come later).
  }

  blocks.forEach((b, i) => { b.index = i; });
  for (const b of blocks) {
    b.script = b.lines.join('\n').trim();
    delete b.lines;
    b.kind = (b.moduleId === 'text') ? 'text' : (getModuleKind(b.moduleId) || 'visual');
    b.body = (b.kind === 'text') ? collageTextBody(b.script) : '';
  }
  return { version: Number(vm[1]), blocks };
}

// ── COLLAGE PREVIEW STATE, AT MODULE SCOPE ON PURPOSE ──────────────────────
// These were `let`s inside init(), declared further down the file than the two
// functions that use them. `let` is hoisted into a TEMPORAL DEAD ZONE, so that
// is safe only for as long as neither function is called before init() reaches
// the declaration — a condition nothing enforces and nobody would think to
// check. Module scope removes the question rather than relying on an ordering.
// Same family as the TDZ destructure note in this file's history.
let collageLastCanvas = null;   // the last good square, measured not computed
let collageTextOnTop  = false;  // from the SCRIPT's block order, not from CSS
let collageLastProbe  = '';     // so the probe logs on change, not every frame
let collageTextProbe  = '';     // the same, for the text layer
// Once per playbar load, and re-armed on the way out of View: the square
// has to be re-measured for a rect that has completely changed.
let collageNudged     = false;
// The bounded retry that waits for the module frame to come up, so the text
// layer is never shown before it has somewhere to be.
let collageTextRetry  = null;

// ── COLLAGE v2: THE REMEMBERED COLLAGE (2026-10-11) ───────────────────────
// ONE authoritative current-collage string. The top card is its live view;
// cards relegated to history are a trail of earlier versions. Kept current
// while the collage IS the top card — by the press handler that writes it and
// by the card writers that update it — and frozen when it is relegated, which
// is what makes "wander away and come back" work. Plan §4.2.
let collageRemembered = '';

// The slot block for a node, ready to go into a collage.
//
// TEXT takes the node's PROSE — nodeProse strips every directive, and a text
// node has nothing else worth carrying. GRAPHIC and MUSIC take the module's
// LIVE script: `explorationByNode` holds what the steppers are actually set to,
// recorded from the module's own announcements, so what goes in is what is on
// screen rather than what was last saved. That is also why no asynchronous pull
// is needed — plan §7.1.
function collageBlockFor(node) {
  if (!node || !node.length) return null;
  const saved = node.data('text') || '';
  const type  = collageTypeOf(saved);
  if (!type) return null;
  if (type === 'TEXT') {
    const prose = (typeof nodeProse === 'function' ? nodeProse(saved) : saved).trim();
    if (!prose) return null;
    return { kind: 'text', text: '%%bd_module text\n%%bd_text [\n' + prose + '\n%%bd_]' };
  }
  const live = (explorationByNode.get(node.id()) || saved).trim();
  if (!parseModuleId(live)) return null;
  return { kind: type === 'MUSIC' ? 'music' : 'visual', text: live };
}

// ── THE COLLAGE DIMS THE PICTURE FOR YOU (2026-10-11) ─────────────────────
// A figure at full opacity swamps the words over it, so every collage began
// with the same manual chore: find the opacity stepper, wind it down. The
// author: *"The user can do this manually but it's slightly annoying — it would
// be better if it happened automatically when the user presses Collage, set it
// to 0.4."*
//
// 0.4 is a starting point, not a verdict: the stepper still works, and what it
// says syncs into the collage through the echo like any other value. The one
// consequence to know is that a LATER press re-applies 0.4, because the press
// means "take this module into the collage" and that is what the collage does
// to a picture.
//
// Both visual modules take `%%bd_opacity` on 0..1 with step 0.01 (checked in
// V_Kolam and V_Kolam3D), so the value is legal in both and needs no
// per-module table.
const COLLAGE_GRAPHIC_OPACITY = 0.45;

// Set one directive in a block, replacing the existing line IN PLACE or
// inserting it after the module header. Line-walking, not a regex over the
// whole text, for the usual reason: a `%%bd_score [ … %%bd_]` body can contain
// anything at all, including something that looks like a directive, and a
// global replace would reach inside it.
//
// ── THE NAME IN THE SCRIPT IS NOT THE BARE NAME (fixed 2026-10-11) ────────
// Every stepper-backed directive carries the `p_` prefix. The real Kolam node
// says `%%bd_p_opacity 0.76`, so matching `^%%bd_opacity` found nothing,
// INSERTED a second line, and left both in the script — whereupon the module's
// parser, which reads both spellings into one key, took the LAST and kept 0.76.
// The symptom was the worst kind: a log line saying the opacity had been set,
// and a figure that had not changed. `BD_BLOCK_OPEN_RE` two lines up already
// allows for the prefix; this did not.
//
// So the match accepts either spelling and the replacement KEEPS the one the
// script was using. An insertion takes the prefix from the block itself —
// measured, not assumed, because which directives have steppers is the
// module's business and not knowable from here.
// `prefix` forces the spelling: '' for a directive that must NEVER be marked as
// a stepper, undefined to take it from the block. Added 2026-10-13 after the
// timeline directives came out as `%%bd_p_duration` — the prefix-from-the-block
// rule is right for a value the module owns and has a control for, and exactly
// wrong for one the COLLAGE owns and deliberately gives no control. `_p_` is a
// claim about a stepper existing, so it cannot be guessed from the neighbours.
function collageSetDirective(blockText, name, value, prefix) {
  const re   = new RegExp('^%%bd_(p_)?' + name + '[ \t]');
  const pref = (prefix != null) ? prefix
             : (/^%%bd_p_/m.test(String(blockText)) ? 'p_' : '');
  const out  = [];
  let inBlock = false, done = false, headerAt = -1;
  for (const line of String(blockText).split('\n')) {
    if (inBlock) { out.push(line); if (BD_BLOCK_CLOSE_RE.test(line)) inBlock = false; continue; }
    if (BD_BLOCK_OPEN_RE.test(line)) { inBlock = true; out.push(line); continue; }
    if (/^%%bd_module[ \t]/.test(line)) { headerAt = out.length; out.push(line); continue; }
    const m = done ? null : re.exec(line);
    if (m) {
      const keep = (prefix != null) ? prefix : (m[1] || '');
      out.push('%%bd_' + keep + name + ' ' + value); done = true; continue;
    }
    out.push(line);
  }
  if (!done) {
    out.splice(headerAt >= 0 ? headerAt + 1 : 0, 0, '%%bd_' + pref + name + ' ' + value);
  }
  return out.join('\n');
}

// ── THE TIMELINE DIRECTIVES: `loop` AND `duration` (2026-10-13) ───────────
// The author's design, and the names are deliberately the ones that already
// exist rather than new ones: *"try to align the behaviours rather than have
// new directives like show"*.
//
// WHAT ALIGNS. `loop` already means "repeat the thing you belong to" in all
// three music modules, and in a collage's PREAMBLE — above the first
// `%%bd_module` line, where it belongs to no module — it means the same of the
// whole arrangement. Nothing collides, because the scope differs and
// parseCollage already keeps preamble lines apart. `duration` already means
// "how long this plays" to DroneFrac (narrowed to the bake length by the
// loop/duration decoupling); in a collage it means how long the slot runs, and
// the author's point is that these are one idea: *"the user can manually edit
// the script if for example they want a long play of a piece to make a .wav"*.
//
// WHERE THEY LIVE, AND WHY NOT IN THE MODULES' OWN DEFAULT SCRIPTS. RULE 9: a
// module carries no directive it cannot act on — it is why `%%bd_weight` and
// `%%bd_stroke` came out of `bd_V_Kolam3D_001`. A visual module cannot act on
// `duration`; the COLLAGE can. So these are stamped into the collage's blocks,
// where the thing that reads them lives, and a module ignores them harmlessly.
// DroneFrac's own `duration` stays in its own script, because it is genuinely
// that module's.
//
// NOT `_p_`, i.e. no stepper, and the author's own rule says why: a control
// earns its place when the value cannot be chosen without perceiving the
// outcome. A duration cannot be judged by eye in a preview; it is set by
// editing.
const COLLAGE_TIMELINE = {
  // Text and music run once and hand on; a figure holds the screen.
  // DEBUG VALUE, 2026-10-13: 30 rather than 300 at the author's request, so a
  // step change can be watched without waiting five minutes. Restore to '300'
  // before this leaves development.
  visual: { loop: 'true',  duration: '30' },    // DEBUG (was 300 = five minutes)
  music:  { loop: 'false' },                    // duration is DroneFrac's own
  text:   { loop: 'false' }                     // duration ABSENT = 0.5s x words
};

// A directive from the PREAMBLE only — the lines above the first module header,
// which belong to the collage rather than to any module. Scoped deliberately:
// reading `loop` from the whole text would find a BLOCK's loop once the
// preamble had none, and silently answer a question about the arrangement with
// a fact about one module.
function collagePreambleDirective(collageText, name) {
  const lines = String(collageText).split('\n');
  const re = new RegExp('^%%bd_' + name + '[ \t]+(.+)$');
  for (const line of lines) {
    if (/^%%bd_module[ \t]/.test(line)) break;
    const m = re.exec(line);
    if (m) return m[1].trim();
  }
  return null;
}

// Read one directive's value out of a block, either spelling, ignoring
// anything inside a bracket block. Returns null when absent.
function collageGetDirective(blockText, name) {
  const re = new RegExp('^%%bd_(?:p_)?' + name + '[ \t]+(.+)$');
  let inBlock = false;
  for (const line of String(blockText).split('\n')) {
    if (inBlock) { if (BD_BLOCK_CLOSE_RE.test(line)) inBlock = false; continue; }
    if (BD_BLOCK_OPEN_RE.test(line)) { inBlock = true; continue; }
    const m = re.exec(line);
    if (m) return m[1].trim();
  }
  return null;
}

// Stamp the timeline directives onto a block that is about to go into a
// collage — CARRYING FORWARD whatever the collage already said for that slot.
//
// That carry-forward is the point, and it is a direct instruction: a
// hand-edited `duration` must survive a Collage press, because editing the
// script is how the author expects a long play to be set up for a bake. A
// module's live script does not mention `loop` or `duration` at all (they are
// not its business), so without this every press would reset them to the
// default and quietly undo that edit.
// `prevBlockText` is the LAST block of this kind, not the current step: a new
// step inherits what the author set for the kind in THIS collage, rather than
// reverting to the global default. It is the same reasoning as the carry-forward
// itself — a hand-set duration is an intention about this arrangement.
function collageStampTimeline(blockText, kind, prevBlockText) {
  const want = COLLAGE_TIMELINE[kind];
  if (!want) return blockText;
  let out = blockText;
  for (const name of Object.keys(want)) {
    const prev = prevBlockText ? collageGetDirective(prevBlockText, name) : null;
    const have = collageGetDirective(out, name);
    const val  = prev != null ? prev : (have != null ? have : want[name]);
    // FORCED BARE. These are the collage's, and `_p_` would claim a stepper
    // that deliberately does not exist.
    out = collageSetDirective(out, name, val, '');
  }
  return out;
}

// The preamble a new collage starts from. `%%bd_loop` here is the COLLAGE's,
// not any module's, because it is above every module header — which is the
// whole reason no new name was needed.
const COLLAGE_PREAMBLE = '%%bd_collage 1\n%%bd_loop true\n';

// ── THE LAST STEP OF A KIND HOLDS (author, 2026-10-14) ────────────────────
// First *"only the last graphic should have loop true the others loop false"*,
// then, on seeing the text wrap: *"might it be better to loop = true on the
// last text in the collage?"* Yes, and for a better reason than symmetry — **a
// piece that arrives somewhere is a better default than one that never ends.**
// Words cycling for ever under a settled figure is a particular effect, not a
// sensible default.
//
// So for EVERY kind with more than one step: the last gets `loop true`, which
// the sequencer reads as "hold here", and every earlier one `false`. A lone
// block of a kind is left alone and keeps its own default.
//
// Music is included, and there the directive does double duty by luck rather
// than design: `loop true` is also what a music module reads as "repeat my own
// material", so the last drone repeats while the arrangement rests on it. That
// is the behaviour wanted, but it is worth knowing it is a coincidence of two
// meanings agreeing, not one meaning.
//
// It is an INVARIANT of the arrangement rather than a value anyone sets, so it
// is re-established after every change to the number of blocks of a kind. This
// is the ONE deliberate exception to "a sealed block is never written to again"
// (plan 9.8), and worth naming as such: `loop` here says which step HOLDS,
// which is structural — a fact about the block's position in the sequence, not
// a parameter the author chose for it. Every composed value stays frozen.
//
// HOW TO GET CYCLING BACK, since the default now settles: set the last block of
// a kind to `loop false` by hand and the preamble's `%%bd_loop true` takes over
// for that kind. Which is also how the words-cycling-over-a-settled-figure
// asymmetry is expressed, if it is ever wanted.
function collageLastStepHolds(collageText) {
  const C = parseCollage(collageText);
  if (!C) return collageText;
  const n = { visual: collageSlots(C, 'visual').length,
              music:  collageSlots(C, 'music').length,
              text:   collageSlots(C, 'text').length };

  const pre = [], kept = [];
  let cur = null, curKind = null;
  const seen = Object.create(null);
  const flush = () => {
    if (cur === null) return;
    let text = cur.join('\n').replace(/\s+$/, '');
    if (n[curKind] > 1) {
      const i = (seen[curKind] = (seen[curKind] == null ? 0 : seen[curKind] + 1));
      text = collageSetDirective(text, 'loop', (i === n[curKind] - 1) ? 'true' : 'false', '');
    }
    kept.push(text);
    cur = null; curKind = null;
  };
  for (const line of String(collageText).split('\n')) {
    const mh = line.match(/^%%bd_module[ \t]+(\S+)/);
    if (mh) {
      flush(); cur = [line];
      curKind = (mh[1] === 'text') ? 'text' : (getModuleKind(mh[1]) || 'visual');
      continue;
    }
    if (cur === null) { pre.push(line); continue; }
    cur.push(line);
  }
  flush();
  const out = pre.concat();
  for (const t of kept) { out.push(''); out.push(t); }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '') + '\n';
}

// Add a block — or, with mode 'replace', substitute the current step's block of
// that kind in place.
//
// ── A PRESS NOW ADDS (2026-10-13, the author's rule change) ───────────────
// It used to replace, which was §6.8 invariant 2, and the author inverted it to
// make sequences reachable without a new gesture: *"the most flexible is to
// change the rule so that module scripts are not replaced but added … it avoids
// the user gesture departure."*
//
// What makes that safe is that REPLACE WAS ALREADY REDUNDANT. A slot does not
// need a press to stay current: the echo merges each module's announcements into
// its own block, per step, so moving a stepper updates the collage by itself.
// The author's version: *"the user can already adjust (ie replace) parameter
// values via the steppers or editing."* So the press has exactly one job — put
// this module IN — and deletion is how one of several comes out.
//
// ADDED LAST AMONG ITS KIND, the author's choice (*"last is more likely and once
// again can always be edited"*). Appending plus the canonical sort gives that
// for nothing: the sort is stable, so equal ranks keep their insertion order and
// the kinds stay grouped.
//
// 'replace' is kept rather than deleted because a "replace this step" gesture is
// a likely thing to want, and a mode that must be asked for cannot be arrived at
// by accident.
function collageAddOrReplace(collageText, block, mode) {
  if (!block) return collageText;

  const base = parseCollage(collageText);
  if (!base) return collageText;
  const replace = (mode === 'replace');
  // ── A DOUBLE PRESS IS NOT A SEQUENCE OF TWO IDENTICAL STEPS ────────────
  // Adding is now the default, so pressing twice on the same node with nothing
  // changed in between would otherwise leave two byte-identical blocks — which
  // nobody means, and which the user would then have to delete. Anything the
  // least bit different still adds, so two steps of the same module at
  // different angles are unaffected. Refusing identity is not policy about
  // what a sequence may contain; it is refusing a no-op.
  if (!replace) {
    const same = collageSlots(base, block.kind);
    const last = same.length ? same[same.length - 1] : null;
    if (last && last.script.trim() === String(block.text).trim()) return collageText;
  }


  const pre = [];                                   // lines before any block
  const kept = [];                                  // { kind, text }
  let cur = null, curKind = null, replaced = false;
  // WHICH of a kind gets replaced: the current step. The first cut tested the
  // kind alone, which with two blocks of that kind pushed the replacement in
  // for BOTH — two identical slots out of one press. Counting the blocks of
  // each kind as the walk passes them is all that is needed, and with one of a
  // kind the count is always 0 and the behaviour is exactly as before.
  const seen = Object.create(null);
  // -1 on an add, so no block matches and the new one is appended.
  const want = replace ? collageStepOf(block.kind, collageCountOf(base, block.kind)) : -1;
  const flush = () => {
    if (cur === null) return;
    const idx = (seen[curKind] = (seen[curKind] == null ? 0 : seen[curKind] + 1));
    if (replace && curKind === block.kind && idx === want) {
      kept.push({ kind: block.kind, text: block.text }); replaced = true;
    } else kept.push({ kind: curKind, text: cur.join('\n').replace(/\s+$/, '') });
    cur = null; curKind = null;
  };
  for (const line of collageText.split('\n')) {
    const mh = line.match(/^%%bd_module[ \t]+(\S+)/);
    if (mh) {
      flush();
      cur = [line];
      const id = mh[1];
      curKind = (id === 'text') ? 'text' : (getModuleKind(id) || 'visual');
      continue;
    }
    if (cur === null) { pre.push(line); continue; }     // the preamble
    cur.push(line);
  }
  flush();
  if (!replaced) kept.push({ kind: block.kind, text: block.text });

  // ── THE BLOCKS COME OUT IN A CANONICAL ORDER (2026-10-11) ────────────────
  // Block order is the STACKING order — a later block draws over an earlier
  // one — and in v1 that was a decision, because a v1 collage was written by
  // hand. In v2 the order is simply which button was pressed first, which
  // carries no intention whatever. Build text-then-graphic, as anyone would,
  // and the figure lands ON TOP of the words and hides them behind its own
  // background: reported as *"it's not yet overlaying the text on the View"*.
  //
  // So the string is emitted picture, sound, words — words last, therefore on
  // top, which is the only arrangement that is legible by default. The
  // stacking RULE is untouched; what changes is that press order no longer
  // leaks into it. Picture-over-text remains expressible (the v1 demonstration
  // node bd_Collage_002 still does it, and still reads correctly, because this
  // runs only on the v2 press path) and is what the `on_top` directive in plan
  // §4.3 is for. Until that exists, a v2 collage cannot ask for it — which is
  // the honest trade: a default that works, and no way yet to override it.
  const RANK = { visual: 0, music: 1, text: 2 };
  kept.sort((a, b) => (RANK[a.kind] != null ? RANK[a.kind] : 9) -
                      (RANK[b.kind] != null ? RANK[b.kind] : 9));

  const out = pre.concat();
  for (const b of kept) { out.push(''); out.push(b.text); }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '') + '\n';
}

// ── COLLAGE v2: A SCRIPT'S TYPE (2026-10-11) ───────────────────────────────
// TEXT, GRAPHIC or MUSIC, DERIVED and never declared — so nothing is stored
// and nothing can drift out of step with the module it describes. A collage
// itself has no type: it is a collage, not a slot.
//
// A LOOKUP rather than a chain of conditionals, because the author expects
// further types with their own placement rules and a chain is where that goes
// wrong. Plan: CollageV2Plan_2026-10-11.md §6.2.
function collageTypeOf(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  if (parseCollage(text)) return null;              // a collage is not a slot
  const id = parseModuleId(text);
  if (!id) return 'TEXT';                           // no module line at all
  const kind = getModuleKind(id);
  return kind === 'music' ? 'MUSIC' : kind === 'visual' ? 'GRAPHIC' : null;
}

// ── A MERGE INTO A COLLAGE MUST BE PER-SLOT (2026-10-11) ───────────────────
// mergeExploredValues keys values by their BARE NAME, which is right for one
// script and wrong for a collage: two modules can use the same name for
// different things. `bd_Collage_002` has Kolam3D's `%%bd_p_angle 124` and
// DroneFrac's `%%bd_angle 90` — the second a grammar directive with no stepper
// at all — and merging either module's announcement across the whole text
// overwrote the other's `angle`.
//
// The author found it from the symptom that named the cause: *"the _p_angle
// stepper is changing when I alter the iterations stepper, and HERE'S the clue,
// the _p_angle stepper is not showing"*. Not showing because it is DroneFrac's
// and DroneFrac has no angle stepper; changing because the merge could not tell
// the two apart. The visible effect was a value moving and then reverting, as
// each module's next announcement undid the other's.
//
// So the merge is scoped to the block it belongs to. `incoming` may be a single
// module's script — merged into the block that names that module — or a whole
// collage, merged block by block. Any line outside the matching block is
// returned untouched, which is what keeps the other slots and the text block
// intact.
//
// Checked against the real node: `angle` is the ONLY name shared between its
// two modules today, and nothing stops the next pair sharing more.
function collageMergeBySlot(baseText, incoming, grow) {
  const base = parseCollage(baseText);
  if (!base || typeof incoming !== 'string') return baseText;

  // ── AND IT MUST BE PER STEP, NOT PER MODULE ID (2026-10-13) ────────────
  // Keying by module id alone was right while a collage held one block of each
  // kind. Two blocks naming the SAME module — two kolam steps with different
  // angles, which is the whole point of a sequence — cannot be told apart by
  // module id, so one announcement would have been written into both and the
  // other step's hand-set values destroyed. Only the block that is CURRENT can
  // have announced, so only that one is merged into.
  const inc = parseCollage(incoming);
  // A collage on the incoming side is matched by kind AND POSITION, which is
  // the only reading that survives two of a kind.
  const incByKind = new Map();
  if (inc) {
    for (const b of inc.blocks) {
      if (!incByKind.has(b.kind)) incByKind.set(b.kind, []);
      incByKind.get(b.kind).push(b.script);
    }
  }
  const soleId = inc ? null : bdModuleOf(incoming);
  if (!inc && !soleId) return baseText;

  // Walk the base, gathering each block's lines, and merge only within it.
  // The header test comes FIRST on every line, which is the same construction
  // that makes parseCollage's implicit block close reliable.
  // Which overall block index is the LAST one naming the incoming module.
  let lastOfModule = -1;
  if (soleId) {
    base.blocks.forEach((b, i) => { if (b.moduleId === soleId) lastOfModule = i; });
  }

  // ── A SEALED BLOCK GROWS A NEW ONE RATHER THAN BEING WRITTEN TO ────────
  // See collageSealed. `grow` is passed only by the ECHO's write path and only
  // for a DELIBERATE change: the display merge (collageLive) and the
  // exploration record must never add a block, and drift must never add one
  // either.
  if (grow && soleId && collageSealed[soleId] && lastOfModule >= 0) {
    const b     = base.blocks[lastOfModule];
    const fresh = mergeExploredValues(b.script, incoming);
    // Nothing actually different: no step, and the seal stays on. A module can
    // announce the same values repeatedly, and an identical step is never
    // what anyone means.
    if (fresh.trim() === b.script.trim()) return baseText;
    delete collageSealed[soleId];
    const out = [];
    let cur = null, nth = -1;
    const flushGrow = () => {
      if (cur === null) return;
      out.push(cur.join('\n').replace(/\s+$/, ''));
      // Immediately AFTER the sealed block, which keeps the new step inside its
      // own kind's group — the canonical order groups by kind, so appending at
      // the very end would be wrong for anything but the last kind.
      if (nth === lastOfModule) out.push('', fresh);
      cur = null;
    };
    for (const line of baseText.split('\n')) {
      if (/^%%bd_module[ \t]/.test(line)) { flushGrow(); cur = [line]; nth += 1; continue; }
      if (cur === null) { out.push(line); continue; }
      cur.push(line);
    }
    flushGrow();
    console.log('[collage] ' + soleId + ' changed after a press — a new step added');
    return collageLastStepHolds(
      out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '') + '\n');
  }

  const out = [];
  let cur = null, curId = null, curKind = null, nth = -1;
  const seen = Object.create(null);
  const flush = () => {
    if (cur === null) return;
    const text = cur.join('\n');
    const idx  = (seen[curKind] = (seen[curKind] == null ? 0 : seen[curKind] + 1));
    let src = null;
    if (inc) {
      const list = incByKind.get(curKind);
      src = (list && list[idx] != null) ? list[idx] : null;
    } else if (curId === soleId && nth === lastOfModule && !collageSealed[curId]) {
      // ── AND NEVER A SEALED BLOCK ───────────────────────────────────────
      // "A sealed block is never written to again" has to mean never, not
      // "never by a deliberate change". The grow branch above has already
      // returned for a deliberate change, so reaching here while sealed means
      // DRIFT — and drift would otherwise go on rewriting a finished step's
      // `angle_minutes` for as long as it ran. The first test of this missed it
      // because the fixture's block had no angle to drift.
      //
      // THE LAST BLOCK NAMING THAT MODULE, not the current step. Simpler and
      // more robust than a step index: the last block of a kind is the live
      // one by construction (a commit inserts ahead of it), so "the last block
      // this module appears in" is always the one the module is currently
      // standing for — and it stays right after a paste, which makes the
      // pasted block live without touching any step counter.
      src = incoming;
    }
    out.push(src ? mergeExploredValues(text, src) : text);
    cur = null; curId = null; curKind = null;
  };
  for (const line of baseText.split('\n')) {
    const mh = line.match(/^%%bd_module[ \t]+(\S+)/);
    if (mh) {
      flush(); cur = [line]; curId = mh[1]; nth += 1;
      curKind = (curId === 'text') ? 'text' : (getModuleKind(curId) || 'visual');
      continue;
    }
    if (cur === null) { out.push(line); continue; }   // the preamble
    cur.push(line);
  }
  flush();
  return out.join('\n');
}

// A MODULE'S ANNOUNCEMENT MUST *UPDATE* A COLLAGE CARD, NEVER REPLACE IT.
//
// The `auto` writer and the focusout echo both write whatever the module last
// announced straight into the focused card. For a module node that is exactly
// right — the card and the module hold the same one script. For a COLLAGE it
// silently destroyed the document: the module announces its own slot, so the
// card lost `%%bd_collage`, lost the text block, and was left holding the
// Kolam3D slot alone. Reported as "the collage module header and the text
// module stuff is absent in preview with only Kolam3d script present", and
// "maybe I saw it briefly on initial press" — which is exactly right: the card
// was correct until the module's first announcement overwrote it.
//
// It was also one keystroke from permanent. The card is what Sv saves, so
// saving after that overwrite would have written the slot over the collage in
// the database. That is the Sv lesson a third time: A RENDERER NEEDS ITS
// INVERSE BESIDE IT. mergeExploredValues is that inverse — it replaces values
// by bare name and returns every other line untouched, so the header, the
// module boundaries and the whole text block survive while the slot's values
// move.
//
// An incoming script that is ITSELF a collage is a genuine replacement and
// passes straight through; so does every write to an ordinary card, which is
// why this is safe to put in front of both writers.
// `grow` is "this change was deliberate", and it is the ONLY path allowed to
// add a step. See collageSealed.
function collagePreservingWrite(cardText, incoming, grow) {
  if (typeof cardText !== 'string' || typeof incoming !== 'string') return incoming;
  if (!parseCollage(cardText)) return incoming;     // ordinary card — unchanged
  if (parseCollage(incoming))  return incoming;     // a whole collage — a real replace
  // PER-SLOT, not across the whole text: see collageMergeBySlot.
  return collageMergeBySlot(cardText, incoming, grow);
}

// THE VISUAL SLOT A NODE SHOULD ACTUALLY BE SHOWING — saved script with the
// user's live exploration merged back in. Two callers need exactly this (the
// Player-mode loader and View), and the first cut had each build it from the
// raw saved text, so both ignored every stepper the user had moved. Reported
// as "the image that appears is the default script not that current in the
// preview".
//
// The merge is onto the WHOLE collage text, not onto the slot. That is what
// keeps the collage intact: mergeExploredValues replaces values by BARE NAME
// and returns every other line untouched, so `%%bd_collage`, the module
// headers and the whole text block survive and only the visual slot's values
// move. Re-parsed afterwards so the slot still comes from one place.
function collageLive(savedText, explored) {
  // PER-SLOT here too, and for the same reason: the stored exploration is
  // itself collage-shaped, so a bare-name merge would collapse two modules'
  // `angle` into whichever came last and then apply it to both.
  const merged = explored ? collageMergeBySlot(savedText, explored) : savedText;
  return parseCollage(merged);
}
function collageVisualSlot(savedText, explored) {
  return collageSlot(collageLive(savedText, explored), 'visual');
}

// ── TWO BLOCKS OF A KIND, AND WHICH ONE IS "THE" SLOT (2026-10-13) ────────
// Stage 2 of the sequencing design, plan §9.5. Until now `collageSlot` returned
// the FIRST block of a kind and twelve call sites were built on that, each one
// meaning "the slot that is showing". With a sequence those are two different
// things, and the honest reading of every one of those callers is **the CURRENT
// step**, not the first.
//
// So the meaning of this one function changes and the callers do not. That is
// the whole of stage 2: with one block per kind the current step is 0 and
// nothing moves at all, which is what makes it testable.
//
// ORDER IN THE SCRIPT IS THE IDENTITY, by the author's choice — *"they will
// [play] in order, use the order in script"* — so no `%%bd_slot` directive is
// needed for sequencing. One would still be needed for PLACEMENT, which is not
// in play. Moving a block in the script reorders the sequence, which is the
// editing gesture the author already relies on.
// ── A PRESS SEALS A STEP; THE NEXT CHANGE STARTS THE NEXT ONE (2026-10-13) ─
// Third iteration of this mechanism, and the author chose it over keeping the
// second with a tooltip. The second kept the committed value in an invisible
// snapshot while the block on screen showed the draft of the NEXT step, so the
// script did not say what the collage held and which value survived depended on
// what you did next. The author: *"there's a user understanding problem … first
// press brings collage on screen but nothing freezes till second press."*
//
// What replaces it has no hidden state at all:
//
//   · a press SEALS the block (and adds one first, if that module has none);
//   · a sealed block is never written to again — it is a step, finished;
//   · the next DELIBERATE change appends a NEW block at that value, which then
//     tracks the module until the next press.
//
// So every block in the script is real, nothing reverts, and a simple collage
// stays one block for as long as nothing is touched after the press. The cost,
// stated: a press on a module already in the collage changes nothing visible —
// it creates the boundary, and the next change is what shows it.
//
// DELIBERATE, not drift. Drift announces about once a second, so if it counted
// as a change it would append a step while nobody was looking. A sealed step
// therefore holds its angle until a stepper is actually moved.
const collageSealed = Object.create(null);    // moduleId -> true once sealed
// MODULE SCOPE on purpose. The sequencer lives in a block nested deep inside
// init(); `autoWrite` is shallower, and deeper sees shallower and not the
// reverse — the trap recorded in "block scope is not function scope". A flag at
// the top is one line in each place instead of a hoisted reference that would
// throw on the first write.
let collageSeqOn = false;
const collageStep = Object.create(null);     // kind -> index; unset = the LAST
// UNSET MEANS THE LAST, not the first: with no sequencer yet, the block worth
// showing is the one being worked on, which is the live one at the end. A
// sequencer will set the step explicitly and this default will stop mattering.
function collageStepOf(kind, count) {
  const n = Math.max(0, (count | 0) - 1);
  if (collageStep[kind] == null) return n;
  return Math.min(Math.max(0, collageStep[kind] | 0), n);
}
function collageStepSet(kind, i) { collageStep[kind] = Math.max(0, i | 0); }
function collageStepReset() {
  for (const k of Object.keys(collageStep)) delete collageStep[k];
  // The seals belong to the arrangement being composed, so they go with it.
  for (const k of Object.keys(collageSealed)) delete collageSealed[k];
}
function collageCountOf(collage, kind) {
  return collage ? collage.blocks.filter((b) => b.kind === kind).length : 0;
}
// Every block of a kind, in script order.
function collageSlots(collage, kind) {
  if (!collage) return [];
  return collage.blocks.filter((b) => b.kind === kind);
}
// THE slot of a kind: the current step, clamped. Returns null when there is
// none of that kind.
function collageSlot(collage, kind) {
  if (!collage) return null;
  const all = collageSlots(collage, kind);
  if (!all.length) return null;
  return all[collageStepOf(kind, all.length)] || null;
}

// 2026-07-17 — extract the MOST RECENT module-script from a card's
// accumulated text. Chat cards can gather many node-taps + prose;
// only the module block belongs in a deep-link URL, the rest is
// prior browsing noise.
//
// Algorithm — line-walk from the LAST `%%bd_module <id>` line, no
// paragraph-boundary requirement:
//   1. Find the last line matching `%%bd_module <id>`.
//   2. From that line forward, keep every line while:
//        - It starts with `%%bd_` (any directive), OR
//        - We're inside a `%%bd_score [ … %%bd_]` block (blank lines
//          allowed; block closes on the `%%bd_]` line).
//   3. Stop at the first line that's neither a `%%bd_` directive nor
//      inside an open score block. That line marks non-module text.
// The module's own syntax is the boundary — no need for a blank line
// above the %%bd_module marker.
// The walk itself, shared by the two finders below. Step 2 and step 3 of the
// algorithm; which header to start from is the callers' business.
function moduleBlockFrom(lines, startIdx) {
  const out = [];
  let inScoreBlock = false;
  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i];
    if (inScoreBlock) {
      out.push(line);
      if (/^%%bd_\]/.test(line)) inScoreBlock = false;
      continue;
    }
    if (/^%%bd_score\s*\[/.test(line)) { out.push(line); inScoreBlock = true; continue; }
    if (/^%%bd_/.test(line))           { out.push(line);                      continue; }
    break;   // non-directive line + not inside a score → module block ends here
  }
  return out.join('\n').trim();
}

function extractLatestModuleScript(text) {
  if (typeof text !== 'string' || !text.includes('%%bd_module')) return null;
  const lines = text.split('\n');
  let startIdx = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (/^%%bd_module\s+\S+/.test(lines[i])) { startIdx = i; break; }
  }
  if (startIdx < 0) return null;
  return moduleBlockFrom(lines, startIdx);
}

// ── THE FIRST PROPERLY PARSED MODULE, AND NOTHING OUTSIDE IT ──────────────
// The author's rule for a pasted script: *"anything outside the first properly
// parsed module is ignored and just the module is shown"*. Plan §8.3.
//
// FIRST, not latest, and that is a deliberate difference from the function
// above. `extractLatestModuleScript` serves a chat card that has ACCUMULATED
// many node taps, where the most recent is what the user means. A paste is one
// act with one intention, and its intention is at the top.
//
// "Properly parsed" is made concrete rather than left to taste: the header's id
// must RESOLVE through getModuleUrl, so a line naming a module BD does not have
// is skipped and the search goes on to the next header. Without that test a
// typo would produce a block that looks valid and loads nothing — the shape of
// failure this file keeps meeting.
//
// Returns { moduleId, kind, script } or null.
function extractFirstModuleScript(text) {
  if (typeof text !== 'string' || !text.includes('%%bd_module')) return null;
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^%%bd_module[ \t]+(\S+)/);
    if (!m) continue;
    const id = m[1];
    if (id === 'text') continue;              // a text block names no module
    if (!getModuleUrl(id)) {
      console.warn('[paste] %%bd_module names an unknown module: ' + id + ' — skipped');
      continue;
    }
    const script = moduleBlockFrom(lines, i);
    if (!script) continue;
    return { moduleId: id, kind: getModuleKind(id) === 'music' ? 'music' : 'visual', script };
  }
  return null;
}

// --- Neo4j → Cytoscape element builders ---

function shortText(text, wordCount) {
  const words = (text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  return words.length <= wordCount
    ? words.join(' ')
    : words.slice(0, wordCount).join(' ') + '…';
}

// TextNode label priority (2026-07-04):
//   0. Gateway TextNodes (work "title cards") — return source_text (the work
//      name) directly. Structural exception, kept unchanged.
//   1. seq AND title both present → "seq: title" (numbered verses / sections).
//   2. name present → name. Wins over source_text so Kolam_1 shows as
//      "Kolam_1" instead of its parent work ("Visual Tests").
//   3. source_text present → first 4 words of source_text.
//   4. Fallback → first 4 words of text.
// bd_V_Kolam_001 -> Kolam_001. The bd_X_ prefix is TAXONOMY: identical across
// every node of a module, so it says nothing about which node you are on — and
// it is the first thing to eat the width, leaving cytoscape's ellipsis (which
// cuts the END) to swallow the sequence number, which is the only part that
// distinguishes one node from the next.
//
// MEASURED: a breadcrumb chip is 59px at 8px, about 14 characters, and
// `bd_V_Kolam_001` is exactly 14 — hence `bd_V_Kolam_0…`. Stripped, the longest
// current name is `Kolam3D_001` at 11, which fits with room to spare. The main
// canvas was never the problem: 113px at 10px is about 21 characters.
//
// Only the LABEL changes. `name` is untouched, so `%%bd_module`, parseModuleId,
// the AV module id and every id-keyed lookup are unaffected — and TextNodes
// carry no display_name in the database, so this is purely a rendering choice.
const BD_NAME_PREFIX_RE = /^bd_[A-Za-z0-9]+_(?=[A-Za-z])/;
function stripBdPrefix(name) {
  return String(name == null ? '' : name).replace(BD_NAME_PREFIX_RE, '');
}

function getTextNodeLabel(props) {
  if (props.gateway) return stripBdPrefix(props.source_text) || shortText(props.text, 4);
  if (props.seq !== undefined && props.seq !== null && props.title) {
    return `${props.seq}: ${props.title}`;
  }
  if (props.name) return stripBdPrefix(props.name);
  if (props.source_text) return shortText(stripBdPrefix(props.source_text), 4);
  return shortText(props.text, 4);
}

function buildNodeData(n) {
  const labels = n.labels || [];
  const props = flattenProps(n.properties || {});
  const id = nodeId(n);

  if (labels.includes('Family')) {
    const familyColour = FAMILY_COLOURS[props.name] || '#aaaaaa';
    return Object.assign({}, props, {
      id, type: 'Family',
      display_name: props.name || '',
      colour: familyColour,
      hex: familyColour,
    });
  }
  if (labels.includes('Cluster')) {
    return Object.assign({}, props, {
      id, type: 'Cluster',
      display_name: props.display_name || props.name || '',
      colour: '#666666',
    });
  }
  if (labels.includes('TextNode')) {
    return Object.assign({}, props, {
      id, type: 'TextNode',
      display_name: getTextNodeLabel(props),
      colour: '#111111',
    });
  }
  if (labels.includes('Entry')) {
    return Object.assign({}, props, {
      id, type: 'Entry',
      // 2026-10-31 — display_name first, as Cluster already does. The author
      // asked for "Only Local AI" on three lines, and the base style sets
      // `text-wrap: 'wrap'`, so cytoscape honours newlines in the label.
      //
      // WHY NOT PUT THE NEWLINES IN `name`. For an Entry the name is both the
      // label AND the lookup key: five style selectors match on it
      // (node[type="Entry"][name="Settling"] and friends), bd_tool and every
      // Cypher query find nodes by it, and it appears in breadcrumbs and chips.
      // A newline inside it would break all of that invisibly. So the line
      // breaks live in display_name and `name` stays "Only Local AI".
      display_name: props.display_name || props.name || '',
      colour: props.colour || '#888888',
    });
  }
  if (labels.includes('Root')) {
    return Object.assign({}, props, {
      id, type: 'root',
      display_name: props.name || 'ButterflyDreaming',
      colour: '#FFD700',
    });
  }
  return Object.assign({}, props, { id, type: 'Unknown', display_name: '', colour: '#555555' });
}

function buildEdgeData(r, n, m) {
  const type = r.type;
  const props = flattenProps(r.properties || {});
  // Neo4j props first — Cytoscape-required fields override last.
  // Necessary because CHILD relationships have a 'source' property ('sequence'/'dyad'/etc.)
  // that would otherwise overwrite the source node ID.
  return Object.assign({}, props, {
    id: getElementId(r),
    raw_rel_id: getElementId(r),  // preserved after ed.id is overwritten with cf_/sf_/r_ prefix
    // Endpoints are NODE references, so they take node ids. The edge's own id
    // stays elementId-based — edge ids never cross clients.
    source: nodeId(n),
    target: nodeId(m),
    // 2026-08-16 — endpoint names carried on the edge so stylesheet selectors
    // can single out specific hops (e.g. the faint Gateways nav-aid edge)
    // without a post-load tagging pass. Cytoscape selectors can't reach into
    // an edge's endpoint node data, so we denormalise the names here.
    source_name: (n.properties && n.properties.name) || '',
    target_name: (m.properties && m.properties.name) || '',
    rel_source: props.source,  // preserve Neo4j 'source' prop ('seed'/'dyad') before Cytoscape overwrites it
    type,
    colour: EDGE_COLOURS[type] || '#666666',
  });
}

function getClusterRelWidth(edge) {
  const w = Math.max(
    edge.data('tagged_as')      || 0,
    edge.data('resonates_with') || 0,
    edge.data('bridges_to')     || 0,
    edge.data('echoes')         || 0,
    edge.data('gives')          || 0
  );
  return Math.max(1.0, w * 2.5);
}

// 2026-08-28 — INK MODE, an experiment on the `remote-graph-view` branch.
// Off by default; turn on with ?ink=1.
//
// WHY, and it is not a tidy-up. Colour currently encodes CONTENT — which family
// a node belongs to — and the plan for showing your partner's whole graph needs
// colour to encode STATE: yours, theirs, shared. One channel cannot carry both,
// and the halos already compete with the fills on a busy screen.
//
// So: every node body goes BLACK and the identity moves to the LABEL. That
// frees the fill and the outline for state, which is the precondition for the
// remote-graph idea rather than a separate cosmetic change.
// 2026-09-06 — the achromatic model is now the DEFAULT. `?ink=0` returns the
// coloured one, mirroring `?uf=0` for UNIFIED_FOCUS.
//
// Stage 1 of ink_promotion_plan.md. The flip itself is this line; the cost is
// that every colour decision made against the coloured model is now untested in
// the ground it actually sits on. The base stylesheet's colour work is left in
// place deliberately — it costs nothing, and it is what keeps ?ink=0 working as
// a comparison and a way back.
const INK_MODE = (() => {
  try { return new URLSearchParams(location.search).get('ink') !== '0'; }
  catch (_) { return true; }
})();
const INK_BG   = '#0b0b0f';

// 2026-08-29 — the bodies are TRANSPARENT, not black.
//
// Painting them black made every node an occluder: an overlapping neighbour was
// simply hidden, and dense cluster views lose nodes to each other routinely.
// With no fill the labels and halos show through one another, so an overlap
// costs legibility rather than costing a node.
//
// background-opacity, not opacity — the latter would take the label and the
// halo with it, and would stop the node receiving taps. This one only affects
// the fill, so a transparent node is still fully hittable across its shape.
//
// Raise it if the bodies turn out to be wanted as a faint ground; INK_BG is
// still the colour they would be painted in.
const INK_BODY_OPACITY = 0;

// 2026-08-28 — the LABEL palette, "swatch B", chosen from ink_palette_swatch.html.
//
// The first attempt normalised every family to one HSL lightness, reasoning that
// this made them all equally legible. It did — and equally legible turned out to
// mean equally INDISTINGUISHABLE. The user could not separate Nature from
// Symbolic, and the numbers said why: 9% apart in luminance, with Reason and
// Spirit 1% apart. For a reading that does not lean on hue, that removes the
// only channel that works.
//
// So luminance is now ASSIGNED, in even steps of roughly 1.2x-1.4x, with the
// widest separation given to the four hues in the red-green confusable band
// (red, orange, gold, green). Hues are untouched: same palette, re-spaced.
//
//   Symbolic  14.2:1      Nature   7.6:1
//   Spirit    11.5:1      Reason   6.0:1
//   Arts       9.6:1      Emotion  4.5:1
//
// Driven by HUE rather than by family name, which is the part that matters:
// cluster colours are BLENDS computed at load time from FAMILY_COLOURS, so a
// six-entry table would have fixed the six families and left all 126 clusters
// on the old flat lightness — the great majority of what is on screen. A blend
// lands between its neighbours' targets, so the spread holds across the corpus.
//
// The trade, stated rather than hidden: reaching a high luminance forces
// desaturation, so the top two are pastel. That is why swatch B puts the deep
// saturated green at 7.6 and not at the top.
const INK_BG_LUM = 0.0045;                 // relative luminance of INK_BG

// [hue°, target contrast against INK_BG]. Sorted by hue; the curve wraps.
const INK_ANCHORS = [[2, 4.5], [18, 9.6], [43, 14.2], [125, 7.6], [215, 6.0], [300, 11.5]];
const INK_SATS    = [0.75, 0.68, 0.60, 0.52, 0.45];   // tried in order; first that reaches the target wins

// 2026-08-29 — PURITY. The user noticed that sub-families inheriting from five
// or six families came out brighter than a pure family — Symbolic Action, a
// six-way blend, was reaching 9.9:1 against Nature's 7.7:1.
//
// The cause was that inkify forced EVERY colour to the same saturation and took
// its luminance from hue alone. A six-family blend is 9% saturated — very nearly
// grey — so its hue is residual noise, and pushing it to 75% invented a strong
// identity that the node does not have.
//
// That low saturation is INFORMATION: it means "belongs to many families". So
// both saturation and target luminance are now scaled by how PURE the source
// colour is. A single family is unchanged; a heavily blended one recedes toward
// a quiet neutral instead of shouting on an arbitrary hue.
//
// The gradient is the point — a two-family blend keeps most of its identity, a
// six-family one keeps almost none, which is exactly what those numbers mean.
// Purity arrives from the node (data('inkPurity')), computed where the blend is,
// because a colour alone cannot distinguish a six-way blend from a family that
// happens to be muted — Spirit is only 19% saturated and was wrongly dimmed by a
// saturation-based guess.
const INK_NEUTRAL_C   = 4.0;    // contrast a fully-blended colour lands at
const INK_NEUTRAL_SAT = 0.10;   // and its saturation
const _inkCache   = new Map();

function _srgbToLin(c) { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
function _lumOf(r, g, b) { return 0.2126 * _srgbToLin(r * 255) + 0.7152 * _srgbToLin(g * 255) + 0.0722 * _srgbToLin(b * 255); }
function _hslToRgb(h, l, s) {
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = tt => {
    if (tt < 0) tt += 1; if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}
function _targetContrast(hueDeg) {
  const a = INK_ANCHORS;
  if (hueDeg < a[0][0]) {                       // wrap: below the first anchor
    const span = 360 - a[a.length - 1][0] + a[0][0];
    const tpos = (hueDeg + 360 - a[a.length - 1][0]) / span;
    return a[a.length - 1][1] + (a[0][1] - a[a.length - 1][1]) * tpos;
  }
  for (let i = 0; i < a.length - 1; i++) {
    if (hueDeg >= a[i][0] && hueDeg <= a[i + 1][0]) {
      const tpos = (hueDeg - a[i][0]) / (a[i + 1][0] - a[i][0]);
      return a[i][1] + (a[i + 1][1] - a[i][1]) * tpos;
    }
  }
  const span = 360 - a[a.length - 1][0] + a[0][0];
  const tpos = (hueDeg - a[a.length - 1][0]) / span;
  return a[a.length - 1][1] + (a[0][1] - a[a.length - 1][1]) * tpos;
}
function inkify(hex, purity) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return '#c8c8cc';
  const pur = Math.max(0, Math.min(1, typeof purity === 'number' ? purity : 1));
  const key = m[1].toLowerCase() + '@' + pur.toFixed(3);
  if (_inkCache.has(key)) return _inkCache.get(key);

  const v = parseInt(key, 16);
  const r = ((v >> 16) & 255) / 255, g = ((v >> 8) & 255) / 255, b = (v & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0;
  if (max !== min) {
    const d = max - min;
    if      (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else                h = ((r - g) / d + 4) / 6;
  }
  const wantC  = INK_NEUTRAL_C   + (_targetContrast(h * 360) - INK_NEUTRAL_C)   * pur;
  const satTop = INK_NEUTRAL_SAT + (INK_SATS[0]              - INK_NEUTRAL_SAT) * pur;
  const targetLum = wantC * (INK_BG_LUM + 0.05) - 0.05;

  // Solve lightness for that luminance, most saturated first. Twenty halvings
  // is exact to well under one 8-bit step.
  let best = null;
  for (const s of INK_SATS.map(x => Math.min(x, satTop))) {
    let lo = 0, hi = 1, mid = 0.5;
    for (let k = 0; k < 20; k++) {
      mid = (lo + hi) / 2;
      const [rr, gg, bb] = _hslToRgb(h, mid, s);
      if (_lumOf(rr, gg, bb) < targetLum) lo = mid; else hi = mid;
    }
    const [rr, gg, bb] = _hslToRgb(h, (lo + hi) / 2, s);
    const got = (_lumOf(rr, gg, bb) + 0.05) / (INK_BG_LUM + 0.05);
    if (best === null) best = [rr, gg, bb];
    if (Math.abs(got - wantC) / wantC < 0.06) { best = [rr, gg, bb]; break; }
  }
  const to = x => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0');
  const out = '#' + to(best[0]) + to(best[1]) + to(best[2]);
  _inkCache.set(key, out);
  return out;
}

function inkModeOverrides() {
  return [
    {
      // Body black, identity moved to the label.
      selector: 'node',
      style: {
        'background-color': INK_BG,
        'background-opacity': INK_BODY_OPACITY,
        // 2026-08-30 — NO TYPE BORDERS. The user's principle, and it is the right
        // one: border and outline carry STATE — local, remote, shared, selected —
        // and nothing else. Type is carried by shape and by label colour.
        //
        // The base sheet gives root a 5px green border and Cluster, Family and
        // Entry their own 2px darkened ones. renderMembership was already
        // clearing them, but only INCIDENTALLY, as a side effect of every branch
        // having to set every property it touches — so they appeared on first
        // paint and vanished once marks were rendered. Zeroing them here makes
        // the intent explicit and the appearance stable from the first frame.
        //
        // renderMembership's inline styles still win over this, so the amber
        // band of the LR case is unaffected.
        'border-width': 0,
        'color': function(node) { return inkify(node.data('colour'), node.data('inkPurity')); },
      }
    },
    {
      // Family colours are computed, not stored — same source the fill used.
      selector: 'node[type="Family"]',
      style: {
        'background-color': INK_BG,
        'background-opacity': INK_BODY_OPACITY,
        'color': function(node) {
          // A top-level family is pure by definition; a sub-family carries the
          // purity recorded when its colour was blended.
          const own = FAMILY_COLOURS[node.data('name')];
          return own ? inkify(own, 1) : inkify(node.data('colour') || '#aaaaaa', node.data('inkPurity'));
        },
      }
    },
    // Text nodes read as body text rather than as category: light grey. They are
    // the great majority of nodes, so this is what decides whether the scheme
    // reads calm or noisy.
    { selector: 'node[type="TextNode"]',                 style: { 'color': '#c8c8cc' } },
    // 2026-08-31 — title pages in GREY ITALIC. A title is a different kind of
    // utterance from the passages under it, and italic says so typographically
    // without touching anything the rings use — font-style and colour cannot
    // affect border, outline, opacity or width, so the state signalling is
    // untouched by construction.
    //
    // Slightly dimmer than the body grey rather than brighter: the title is
    // orientation, and the passages are what you came to read.
    { selector: 'node[type="TextNode"][?section_title]',
      style: { 'color': '#b9bec6', 'font-style': 'italic', 'background-opacity': INK_BODY_OPACITY } },
    // These three set their own opaque fills in the base sheet (white, gold,
    // white), which would survive the rule above and go on occluding. Cleared
    // explicitly rather than relying on the generic node rule.
    { selector: 'node[type="TextNode"][?gateway]',       style: { 'color': '#ffffff', 'background-opacity': INK_BODY_OPACITY } },
    // These carried literal fills rather than data(colour), so the old fill
    // becomes the label colour and their identity survives the change.
    { selector: 'node[type="root"]',                     style: { 'color': '#FFD700', 'background-opacity': INK_BODY_OPACITY } },
    { selector: 'node[type="Entry"][name="Gateways"]',   style: { 'color': '#ffffff', 'background-opacity': INK_BODY_OPACITY } },
    { selector: 'node[type="Cluster"]', style: { 'color': function(node) { return inkify(node.data('colour'), node.data('inkPurity')); } } },
  ];
}

// --- Cytoscape stylesheet ---

// ── THE ROOT'S BUTTERFLY (2026-11-14) ──────────────────────────────────────
// Lorenz's 1963 attractor, seen face on in its xz plane — the "classic"
// two-lobed picture, as on the Lorenz Workbench's back wall — drawn as the
// root node's background image, under its label. Computed HERE, in the
// browser, once per page (the client-derives rule): integrate, project, and
// write an SVG path; no file, no request.
//   Equations: dx/dt = σ(y − x), dy/dt = x(ρ − z) − y, dz/dt = xy − βz,
//   with Lorenz's σ 10, ρ 28, β 8/3, started at (1, 1, 1), stepped by
//   4th-order Runge–Kutta with dt 0.005 (the Workbench's defaults).
//   The first SKIP steps (the run-in from the start point) are left out, then
//   KEEP steps are drawn, every EVERY-th one (decimated: the SVG stays ~40 KB).
// Returns a data: URI. Cytoscape rasterises an SVG at its OWN width/height
// attributes and then scales the bitmap, so those are set large (SIZE) to stay
// sharp when the graph is zoomed in.
// `ink`: on ?ink=1 the root's body is transparent on a dark ground, so the
// strokes go gold there instead of dark.
//
// 2026-11-14 (later) — the butterfly is now DRAWN LIVE (startRootButterfly,
// below), and this still image is only the fallback for a device that asks
// for reduced motion (prefers-reduced-motion). buildStyle uses it only then.
const ROOT_BUTTERFLY_STILL = (() => {
  try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; }
})();
let _rootButterflyUri = null;
function rootButterflyUri() {
  if (_rootButterflyUri) return _rootButterflyUri;
  const S = 10, R = 28, B = 8 / 3, DT = 0.005, SKIP = 400, KEEP = 9000, EVERY = 2, SIZE = 600;
  const f = (x, y, z) => [S * (y - x), x * (R - z) - y, x * y - B * z];
  let x = 1, y = 1, z = 1;
  const pts = [];
  for (let n = 0; n < SKIP + KEEP; n++) {
    const [a1, b1, c1] = f(x, y, z);
    const [a2, b2, c2] = f(x + a1 * DT / 2, y + b1 * DT / 2, z + c1 * DT / 2);
    const [a3, b3, c3] = f(x + a2 * DT / 2, y + b2 * DT / 2, z + c2 * DT / 2);
    const [a4, b4, c4] = f(x + a3 * DT, y + b3 * DT, z + c3 * DT);
    x += DT / 6 * (a1 + 2 * a2 + 2 * a3 + a4);
    y += DT / 6 * (b1 + 2 * b2 + 2 * b3 + b4);
    z += DT / 6 * (c1 + 2 * c2 + 2 * c3 + c4);
    if (n >= SKIP && (n - SKIP) % EVERY === 0) pts.push(x.toFixed(2) + ' ' + (-z).toFixed(2));   // SVG y runs down, so −z
  }
  // viewBox in Lorenz units: x about ±20, z about 2..48. Square, centred on
  // the figure (x 0, z 25), and 65 units across where the figure needs ~52,
  // so it fills 80% of the node: at 100% the wing tips touched the circle.
  const stroke = INK_MODE ? '#FFD700' : '#000000';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="-32.5 -57.5 65 65">` +
    `<path d="M${pts.join('L')}" fill="none" stroke="${stroke}" stroke-opacity="0.38" stroke-width="0.27" stroke-linejoin="round"/></svg>`;
  _rootButterflyUri = 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
  return _rootButterflyUri;
}

// ── THE ROOT'S BUTTERFLY, DRAWN LIVE (2026-11-14) ───────────────────────────
// The same curve as rootButterflyUri, but the integration never stops: each
// frame advances STEPS_PER_FRAME steps and redraws the newest TRAIL points, so
// the path keeps being drawn and the oldest of it fades out.
//   Where: a canvas of its own (#root-butterfly), fixed, BEHIND #cy
//   (z-index 0 under #cy's 1; cytoscape's canvases are transparent), so the
//   root's label draws OVER it. pointer-events none: taps go to the graph.
//   Following the node: every frame it is re-placed on the root's rendered
//   position and size, so pan, zoom, layout animation and drag all carry it.
//   It hides when there is no root, the root is hidden, or #cy is.
//   Why not the node's background image: a new image every frame would have
//   to LOAD before cytoscape draws it, and blank while it loads — a flicker.
//   Fade: the trail is stroked in BANDS chunks, oldest faintest (alpha rising
//   linearly to ALPHA_MAX on the newest), with no head marker.
// Lorenz's σ 10, ρ 28, β 8/3, from (1, 1, 1), RK4, dt 0.005 — as the
// Workbench. Projection: x across, z up (the classic xz view).
function startRootButterfly(cy) {
  if (ROOT_BUTTERFLY_STILL) return;
  if (document.getElementById('root-butterfly')) return;   // once per page
  const S = 10, R = 28, B = 8 / 3, DT = 0.005, SKIP = 2000;   // t = 10: well onto the attractor
  const STEPS_PER_FRAME = 5;     // ~1.5 Lorenz time units a second at 60 fps
  const TRAIL = 4000;            // points shown: ~20 time units, ~13 s of drawing
  const BANDS = 24, ALPHA_MAX = 0.6;
  const FILL = 0.8;              // the figure's ~52 units fill 80% of the node
  const colour = INK_MODE ? '255, 215, 0' : '0, 0, 0';
  const f = (x, y, z) => [S * (y - x), x * (R - z) - y, x * y - B * z];
  let x = 1, y = 1, z = 1;
  const step = () => {
    const [a1, b1, c1] = f(x, y, z);
    const [a2, b2, c2] = f(x + a1 * DT / 2, y + b1 * DT / 2, z + c1 * DT / 2);
    const [a3, b3, c3] = f(x + a2 * DT / 2, y + b2 * DT / 2, z + c2 * DT / 2);
    const [a4, b4, c4] = f(x + a3 * DT, y + b3 * DT, z + c3 * DT);
    x += DT / 6 * (a1 + 2 * a2 + 2 * a3 + a4);
    y += DT / 6 * (b1 + 2 * b2 + 2 * b3 + b4);
    z += DT / 6 * (c1 + 2 * c2 + 2 * c3 + c4);
  };
  for (let n = 0; n < SKIP; n++) step();
  // Ring buffer of projected points (x, z), newest at `head - 1`.
  const px = new Float32Array(TRAIL), pz = new Float32Array(TRAIL);
  let head = 0, filled = 0;
  const push = () => { px[head] = x; pz[head] = z; head = (head + 1) % TRAIL; if (filled < TRAIL) filled++; };
  // Start with the whole trail already drawn, so the butterfly is there on
  // the first frame and then carries on.
  for (let n = 0; n < TRAIL; n++) { step(); push(); }

  const canvas = document.createElement('canvas');
  canvas.id = 'root-butterfly';
  canvas.style.cssText = 'position:fixed;z-index:0;pointer-events:none;left:0;top:0;width:0;height:0;';
  const cyEl = cy.container();
  cyEl.parentNode.insertBefore(canvas, cyEl);
  const ctx = canvas.getContext('2d');

  const frame = () => {
    requestAnimationFrame(frame);
    for (let n = 0; n < STEPS_PER_FRAME; n++) { step(); push(); }
    const root = cy.nodes('[type="root"]').first();
    const rect = cyEl.getBoundingClientRect();
    if (!root.length || !root.visible() || rect.width === 0 || cyEl.classList.contains('hidden')) {
      if (canvas.style.display !== 'none') canvas.style.display = 'none';
      return;
    }
    const d = root.renderedWidth();                  // CSS px across the node
    const p = root.renderedPosition();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const side = Math.max(1, Math.round(d * dpr));
    if (canvas.width !== side) { canvas.width = side; canvas.height = side; }
    canvas.style.display = '';
    canvas.style.width = d + 'px'; canvas.style.height = d + 'px';
    canvas.style.left = (rect.left + p.x - d / 2) + 'px';
    canvas.style.top  = (rect.top  + p.y - d / 2) + 'px';
    canvas.style.opacity = String(root.effectiveOpacity());
    ctx.clearRect(0, 0, side, side);
    const k = side * FILL / 52;                       // canvas px per Lorenz unit
    const cx = side / 2, cz = side / 2 + 25 * k;      // figure centred on (x 0, z 25)
    ctx.lineWidth = Math.max(0.6, 0.27 * k);
    ctx.lineJoin = 'round';
    const start = (head - filled + TRAIL) % TRAIL;
    const per = Math.ceil(filled / BANDS);
    for (let b = 0; b < BANDS; b++) {
      const i0 = b * per, i1 = Math.min(filled - 1, (b + 1) * per);  // bands share an end point, so no gaps
      if (i0 >= i1) break;
      ctx.strokeStyle = `rgba(${colour}, ${(ALPHA_MAX * (b + 1) / BANDS).toFixed(3)})`;
      ctx.beginPath();
      for (let i = i0; i <= i1; i++) {
        const j = (start + i) % TRAIL;
        const X = cx + px[j] * k, Y = cz - pz[j] * k;
        if (i === i0) ctx.moveTo(X, Y); else ctx.lineTo(X, Y);
      }
      ctx.stroke();
    }
  };
  requestAnimationFrame(frame);
}

function buildStyle() {
  const base = [
    {
      selector: 'node',
      style: {
        'background-color': 'data(colour)',
        'background-opacity': 0.7,
        'label': 'data(display_name)',
        'text-valign': 'center',
        'text-halign': 'center',
        'text-wrap': 'wrap',
        'font-size': '11px',
        'color': '#ffffff',
        'border-width': 0,
        // The resting tier of the local halo. Deliberately in the STYLESHEET
        // rather than painted per node: clearMarksFrom strips inline outline-*,
        // so a node that stops being marked falls back to this by itself
        // instead of needing to be repainted.
        // 2026-08-31 — the resting fallback follows the achromatic scheme too,
        // so a node that has never been through renderMembership still shows the
        // right ring rather than an amber one from the old vocabulary.
        'outline-width': HALO_THIN,
        'outline-color': MARK_RING,
        'outline-opacity': RING_LOCAL,
        'outline-offset': 0,
        'overlay-padding': 10,
      }
    },
    {
      selector: 'node[type="root"]',
      style: {
        // 2026-09-01 — the node grew so the LABEL could. "ButterflyDreaming" is
        // a single 17-character word with no break point, so its type size is
        // capped by the box it has to fit on one line, and at 76px the ceiling
        // was smaller than the 10px every Entry around it uses — the root read
        // as the least important node on its own splash.
        //
        // 110px gives a 100px text-max-width; 17 characters at 11px is roughly
        // 93px, which clears it. 11px also puts Root a step ABOVE Settling
        // rather than below, which is the right order for the two.
        //
        // These are load-bearing together: shrink the node and the font must
        // follow, or the label truncates.
        'width': 110,
        'height': 110,
        'background-color': '#FFD700',
        'color': '#000000',
        'font-size': '11px',
        'text-max-width': '100px',
        'border-width': 5,
        'border-color': '#90EE90',
        // The Lorenz butterfly, under the label — see rootButterflyUri().
        // 'contain' fits the WHOLE image to the node, and overrides
        // background-width/-height (measured: 80% there changed nothing), so
        // the margin that keeps the wing tips off the circle's edge is in the
        // SVG's own viewBox instead.
        // Only for reduced motion; otherwise startRootButterfly draws it live.
        ...(ROOT_BUTTERFLY_STILL ? { 'background-image': rootButterflyUri(), 'background-fit': 'contain' } : {}),
        'background-image-opacity': 1,
      }
    },
    {
      selector: 'node[type="Entry"]',
      style: {
        'width': 68,
        'height': 68,
        'font-size': '10px',
        'text-max-width': '62px',
      }
    },
    {
      // ── ARRIVING (2026-10-26) — the mirror of Settling ────────────────────
      // An INVERTED triangle, base at the top, so it reads as a pair with
      // Settling's upright one and points down into it. Cytoscape has no
      // inverted triangle among its named shapes, so `polygon` supplies the
      // points: (-1,-1) (1,-1) (0,1) in its -1..1 box — flat edge on top, apex
      // at the bottom.
      //
      // The label problem is Settling's, mirrored. At the vertical centre a
      // triangle is half its width, so a centred word overhangs the slanted
      // sides — but THIS triangle is wide at the TOP, so the label moves UP
      // rather than down. -13px puts it at about 33% of the height, where the
      // shape is ~51px across at 76px wide: the same clearance Settling gets
      // from +13.
      selector: 'node[type="Entry"][name="Arriving"]',
      style: {
        'width': 76,
        'height': 76,
        'shape': 'polygon',
        'shape-polygon-points': '-1 -1 1 -1 0 1',
        'text-max-width': '70px',
        'text-margin-y': -13,
        'border-width': 2,
        'border-color': function(node) {
          const hex = (node.data('colour') || '#666666').replace('#', '');
          const r = Math.round(parseInt(hex.slice(0,2), 16) / 3).toString(16).padStart(2,'0');
          const g = Math.round(parseInt(hex.slice(2,4), 16) / 3).toString(16).padStart(2,'0');
          const b = Math.round(parseInt(hex.slice(4,6), 16) / 3).toString(16).padStart(2,'0');
          return `#${r}${g}${b}`;
        },
        'border-opacity': 0.5,
      }
    },
    {
      // ── INFORMATION (2026-10-26) — a page, not a triangle ─────────────────
      // `cut-rectangle` reads as a page with a clipped corner, which is what
      // this door leads to. Deliberately NOT a second inverted triangle: shape
      // carries real identity load here since state went achromatic, and two
      // triangles side by side at the same point in the spine would stop
      // carrying any. Unused elsewhere — the taken shapes are round-triangle
      // (Settling), ellipse (Gateways), octagon (Conversations, section
      // titles), round-rectangle (Cluster, TextNode, chip) and diamond
      // (gateways).
      //
      // No text-margin-y: a cut rectangle is full width at its centre, so the
      // ordinary centring is correct and the Settling/Arriving correction would
      // be a bug here.
      selector: 'node[type="Entry"][name="Information"]',
      style: {
        // 2026-10-26 — SMALLER AND DIMMER THAN SETTLING, on the author's
        // instruction: "the main route from Arriving will be Settling".
        //
        // 76x60 -> 56x44 and the label dimmed. Size is the loudest status
        // signal on this canvas — the Gateways note above says so, having been
        // enlarged for exactly that reason — so a smaller node reads as the
        // side door without a word of explanation.
        //
        // text-opacity, NOT a dimmer colour. In ink mode, which is the default,
        // node bodies are transparent (INK_BG at INK_BODY_OPACITY) and identity
        // lives in the LABEL, coloured through inkify(). So brightness here IS
        // the label's, and text-opacity is the one lever that dims it in both
        // modes: inkModeOverrides sets `color` but never text-opacity.
        //
        // inkPurity would have been the wrong dial — it drives CHROMA toward
        // neutral, not lightness, so it would have made Information greyer
        // rather than quieter, and greyness is not a hierarchy a reader with
        // reduced colour vision can see.
        'width': 56,
        'height': 44,
        'shape': 'cut-rectangle',
        'font-size': '9px',
        'text-opacity': 0.6,
        'text-max-width': '52px',
        'border-width': 2,
        'border-color': function(node) {
          const hex = (node.data('colour') || '#666666').replace('#', '');
          const r = Math.round(parseInt(hex.slice(0,2), 16) / 3).toString(16).padStart(2,'0');
          const g = Math.round(parseInt(hex.slice(2,4), 16) / 3).toString(16).padStart(2,'0');
          const b = Math.round(parseInt(hex.slice(4,6), 16) / 3).toString(16).padStart(2,'0');
          return `#${r}${g}${b}`;
        },
        'border-opacity': 0.5,
      }
    },
    {
      selector: 'node[type="Entry"][name="Settling"]',
      style: {
        'width': 76,
        'height': 76,
        'shape': 'round-triangle',
        'text-max-width': '70px',
        // 2026-09-01 — push the label down about one line.
        //
        // text-valign:center puts it at the vertical MIDDLE of the bounding
        // box, and a triangle is only half its width there: 38px across, for a
        // word that measures about 42px at 10px type. So it overhung the
        // slanted sides — the same centring that is right for every other shape
        // is wrong for this one, because the box and the shape disagree.
        //
        // 13px down puts it at 67% of the height, where the triangle is ~51px
        // across, leaving a few px each side. Tied to the font size: raise the
        // type and this has to go further down, or the word touches again.
        'text-margin-y': 13,
        'border-width': 2,
        'border-color': function(node) {
          const hex = (node.data('colour') || '#666666').replace('#', '');
          const r = Math.round(parseInt(hex.slice(0,2), 16) / 3).toString(16).padStart(2,'0');
          const g = Math.round(parseInt(hex.slice(2,4), 16) / 3).toString(16).padStart(2,'0');
          const b = Math.round(parseInt(hex.slice(4,6), 16) / 3).toString(16).padStart(2,'0');
          return `#${r}${g}${b}`;
        },
        'border-opacity': 0.5,
      }
    },
    {
      // 2026-09-01 — Gateways is now a CHILD OF CONVERSATIONS, alongside the
      // six Families, so it takes the Family treatment: a 60px circle at 10px
      // type. It was a 42px square hanging off Settling, deliberately smaller
      // than everything around it because it was a side-door nav aid. It is a
      // sibling now, and size is the loudest status signal on the canvas — a
      // 42px node among 60px ones reads as subordinate whatever the graph says.
      //
      // White body and black type are what still distinguish it: every Family
      // carries a family colour, and Gateways is the one child that is a route
      // rather than a subject.
      selector: 'node[type="Entry"][name="Gateways"]',
      style: {
        'shape': 'ellipse',
        'width': 60,
        'height': 60,
        'background-color': '#ffffff',
        'background-opacity': 1,
        'color': '#000000',
        'font-size': '10px',
        'text-max-width': '54px',
        'border-width': 1,
        'border-color': '#000000',
        'border-opacity': 1,
      }
    },
    {
      selector: 'node[type="Entry"][name="Conversations"]',
      style: {
        'width': 88,
        'height': 76,
        // 2026-09-01 — octagon, and the eight sides are not decoration: six
        // Families, Gateways, and Settling. Settling is Conversations' PARENT
        // rather than a child, but expandToNode uses closedNeighborhood(), so
        // what a user actually sees hanging off this node is eight — and the
        // shape answers to the view, not to the direction of the edges.
        'shape': 'octagon',
        'text-max-width': '72px',
        'border-width': 2,
        'border-color': function(node) {
          const hex = (node.data('colour') || '#666666').replace('#', '');
          const r = Math.round(parseInt(hex.slice(0,2), 16) / 3).toString(16).padStart(2,'0');
          const g = Math.round(parseInt(hex.slice(2,4), 16) / 3).toString(16).padStart(2,'0');
          const b = Math.round(parseInt(hex.slice(4,6), 16) / 3).toString(16).padStart(2,'0');
          return `#${r}${g}${b}`;
        },
        'border-opacity': 0.5,
      }
    },
    {
      selector: 'node[type="Family"]',
      style: {
        'width': 60,
        'height': 60,
        'background-color': function(node) {
          const name = node.data('name');
          return FAMILY_COLOURS[name] || node.data('colour') || '#aaaaaa';
        },
        'background-opacity': 1,
        'font-size': '10px',
        'text-max-width': '54px',
        'border-width': 2,
        'border-color': function(node) {
          const hex = (FAMILY_COLOURS[node.data('name')] || node.data('colour') || '#666666').replace('#', '');
          const r = Math.round(parseInt(hex.slice(0,2), 16) / 3).toString(16).padStart(2,'0');
          const g = Math.round(parseInt(hex.slice(2,4), 16) / 3).toString(16).padStart(2,'0');
          const b = Math.round(parseInt(hex.slice(4,6), 16) / 3).toString(16).padStart(2,'0');
          return `#${r}${g}${b}`;
        },
        'border-opacity': 0.5,
      }
    },
    {
      selector: 'node[type="Family"].subfamily',
      style: {
        'width': 56,            // 2026-08-17 — +5% (was 53) so labels fit; also offsets the
                                // 5px central-node border which straddles the edge (~2.5px inward)
        'height': 22,
        'font-size': '6.8px',   // 2026-08-17 — −8% then −8% again (8→7.4→6.8) so SubFamily labels fit the node
        'text-max-width': '52px',
      }
    },
    {
      selector: 'node[type="Cluster"]',
      style: {
        'width': 70,
        'height': 34,
        'shape': 'round-rectangle',
        'text-max-width': '63px',
        'font-size': '10px',
        'text-margin-y': -3,
        'border-width': 2,
        'border-color': function(node) {
          const hex = (node.data('colour') || '#666666').replace('#', '');
          const r = Math.round(parseInt(hex.slice(0,2), 16) / 3).toString(16).padStart(2,'0');
          const g = Math.round(parseInt(hex.slice(2,4), 16) / 3).toString(16).padStart(2,'0');
          const b = Math.round(parseInt(hex.slice(4,6), 16) / 3).toString(16).padStart(2,'0');
          return `#${r}${g}${b}`;
        },
        'border-opacity': 0.5,
      }
    },
    {
      selector: 'node[type="Cluster"].active-cluster',
      style: {
        'width': 98,
        'height': 48,
        'text-max-width': '91px',
        'font-size': '11px',
      }
    },
    {
      selector: 'node[type="TextNode"]',
      style: {
        'width': 120,
        'height': 34,
        'background-color': '#1a1a2e',
        'color': '#ffffff',
        'shape': 'round-rectangle',
        'text-max-width': '113px',
        'font-size': '10px',
        'border-width': function(node) {
          if (node.data('source') === 'seed') return 0.5;
          return 0.3;
        },
        'border-color': '#888888',
      }
    },
    {
      selector: 'edge',
      style: {
        'line-color': 'data(colour)',
        'width': function(edge) { return Math.max(0.5, (edge.data('weight') || 0) * 2.5); },
        'curve-style': 'bezier',
        'opacity': 0.7,
        'target-arrow-shape': 'none',
      }
    },
    {
      // 2026-07-15 — deep-link arrival breadcrumb hop. Handles the Root→target
      // edge added in handleReturnFromStandalone: renders as a modest upward
      // arc, distinguishing it from the straight chip-to-chip edges the user
      // builds by tapping. Signals "we jumped here, didn't walk step by step",
      // without going so far as to obscure the chip labels on the 23px bar.
      selector: 'edge.deep-link-hop',
      style: {
        'curve-style': 'unbundled-bezier',
        'control-point-distances': [-11],   // px above the straight line (neg = up)
        'control-point-weights':  [0.5],    // midpoint
        'line-color': '#a07820',            // amber — pairs with #chat-btn / action bar
        'opacity': 0.9,
        'width': 1.5,
      }
    },
    {
      selector: 'edge[type="CHILD"]',
      style: {
        'target-arrow-shape': 'triangle',
        // 2026-08-14 — softened for all reading-sequence CHILD edges
        // (any TextNode-sourced CHILD — covers gateway→title, title→text-
        // node, AND text-node→text-node hops). Opacity 0.5 + arrow-scale
        // 0.6 across the board so the descendant graph inside a work reads
        // as a calm sequence rather than a forbidding directed graph with
        // bright bulky arrows. Non-TextNode-sourced CHILD edges (if any)
        // keep the 0.7 / 1.2 defaults.
        'arrow-scale': function(edge) {
          return edge.source().data('type') === 'TextNode' ? 0.6 : 1.2;
        },
        'opacity': function(edge) {
          return edge.source().data('type') === 'TextNode' ? 0.5 : 0.7;
        },
        'width': function(edge) {
          const isGateway = edge.source().data('gateway');
          const rs = edge.data('rel_source');
          if (isGateway && rs === 'sequence') return 1.0;
          if (rs === 'dyad') return 0.6;
          return 0.7;
        },
        'line-color': function(edge) {
          const rs = edge.data('rel_source');
          if (rs === 'dyad') return '#888888';
          if (edge.source().data('gateway')) return '#ffffff';
          return '#cccccc';
        },
        'target-arrow-color': function(edge) {
          const rs = edge.data('rel_source');
          if (rs === 'dyad') return '#888888';
          if (edge.source().data('gateway')) return '#ffffff';
          return '#cccccc';
        },
      }
    },
    {
      // 2026-08-16 — reading-spine signalling (see applySeqSignals). ONLY the
      // central (just-tapped) node's forward hop to its successor is marked
      // (tap 19 → arrow 19→20), pointing the way to the next node. Class applied
      // at layout time; placed after the CHILD rule so it wins.
      //
      // 2026-08-31 — DOTTED GREY, matching the local ring. It was amber, from
      // when MARK_LOCAL was the selection colour; that tie broke when state went
      // achromatic, and a lone yellow arrow was then the only coloured thing on
      // screen that was not content. Dotted because it is a suggestion — where
      // to read next — rather than a structural fact, which is what separates it
      // from the route arrow's solid line.
      selector: 'edge.seq-edge',
      style: {
        'line-style': 'dotted',
        'line-color': MARK_RING,
        'target-arrow-color': MARK_RING,
        'opacity': RING_LOCAL,
        'target-arrow-shape': 'triangle',
        'arrow-scale': 1.44,         // 2026-08-27 — +20%. The arrow is now the
                                     // ONLY successor signal, so it carries
                                     // alone what it used to share with a
                                     // border.  (~2x the softened 0.6
                                     // TextNode-CHILD arrow before the bump.)
        'width': 2.5,                // thicker than the ~0.6 default hop
        'opacity': 0.95,
        'z-index': 15,
      }
    },
    {
      // The successor node itself — 2x-ish border in amber so the "next" node
      // reads as the target of the amber arrow. The central (just-tapped) node
      // gets its own thicker amber border via markReadNode (inline → wins).
      selector: 'node.seq-successor',
      style: {
        // 2026-08-27 — border REMOVED. The successor is signalled by the arrow
        // alone now; a second mark on the node competed with the local ring
        // for the same meaning. The class is kept so applySeqSignals still has
        // something to target, and so the successor can be styled again
        // without re-deriving which node it is.
        'border-width': 0,
      }
    },
    {
      // Synthetic root→family edges: invisible but present for fCoSE layout
      selector: 'edge[type="__root_edge__"]',
      style: {
        'opacity': 0,
        'events': 'no',
      }
    },
    {
      selector: 'edge[type="CONTAINS_CLUSTER"]',
      style: { 'opacity': 0, 'events': 'no' }
    },
    {
      selector: 'edge[type="DESCENDS_FROM"]',
      style: { 'opacity': 0.7, 'target-arrow-shape': 'none' }
    },
    {
      // 2026-08-16 — Main route highlight. CONTAINS is used ONLY for the
      // primary spine Root → Settling → Conversations (verified: exactly
      // two CONTAINS edges in the DB). Render it bright with a small arrow
      // so the eye reads it as THE way in, distinct from the many faint
      // descent / nav-aid edges. Luminance-forward (not hue) for reduced-
      // colour-vision legibility.
      selector: 'edge[type="CONTAINS"]',
      style: {
        'line-color': '#e0e0e0',
        'target-arrow-color': '#e0e0e0',
        'target-arrow-shape': 'triangle',
        'arrow-scale': 0.65,
        'opacity': 0.95,
        'width': 1.8,
        'curve-style': 'bezier',
      }
    },
    // ── AN AUTHORED READER ROUTE (2026-11-02) ─────────────────────────────
    //
    // The author, having nudged the Methods children into place: *"i now want
    // to hint at a reader route though this - ... make the edge out to
    // Transpersonal Experience twice as thick with a bigger arrow head and
    // remove all the other edges to faint grey."*
    //
    // Driven by a PROPERTY ON THE EDGE (`reader_route`), not by a selector
    // naming Transpersonal Experience. buildEdgeData spreads every Neo4j edge
    // property into the cytoscape data, so marking one edge in the database is
    // the whole of the authoring — and the next route he wants costs a single
    // `SET`, with no code change at all. A rule naming the node would have had
    // to be edited every time, and renaming the node would silently un-style it.
    //
    // Exactly twice, both of them: width 1.8 -> 3.6, arrow-scale 0.65 -> 1.3.
    //
    // NOT `.route-step`, which looks similar and is something else entirely —
    // the dynamic next-step indicator maintained by updateNextStep from
    // navigation state. Sharing the class would have made an authored route
    // flicker as the reader moved.
    {
      selector: 'edge[type="CONTAINS"].reader-route',
      style: {
        'width': 3.6,
        'arrow-scale': 1.3,
        'line-color': '#f5f5f5',
        'target-arrow-color': '#f5f5f5',
        'opacity': 1,
        'z-index': 20,
      }
    },
    {
      // The siblings recede. LUMINANCE, not hue: against the #001f4d ground
      // this reads as faint at a glance and still reads as faint in greyscale,
      // which is the only way it can work for this author's colour vision.
      selector: 'edge[type="CONTAINS"].route-dim',
      style: {
        'line-color': '#5a6472',
        'target-arrow-color': '#5a6472',
        'opacity': 0.4,
      }
    },
    // ── STANDING ROUTE MARKS (2026-11-19) ─────────────────────────────────
    // The author: make the edges from Information out to Methods and
    // Development Status "thinner and grey so as to discourage those direct
    // routes and encourage routing through Aims", and "a new strong arrow from
    // Aims out to Methods" (a CONTAINS edge added for it).
    //
    // Unlike reader_route above, these hold in EVERY view the edge appears in,
    // not only when its source is centred: the Aims->Methods arrow has to read
    // as strong at Information, where it is a sibling edge, not an out-edge.
    // Again a property on the edge, so the next one is a `SET`, no code:
    //   route_faint  — thinner (1.8 -> 0.9), smaller head, grey by LUMINANCE
    //   route_strong — the reader-route look: twice the width, bigger head
    // `route-taken` (the dotted "you came this way") is later and still wins.
    {
      selector: 'edge[type="CONTAINS"][?route_faint]',
      style: {
        'width': 0.9,
        'arrow-scale': 0.5,
        'line-color': '#5a6472',
        'target-arrow-color': '#5a6472',
        'opacity': 0.5,
      }
    },
    {
      selector: 'edge[type="CONTAINS"][?route_strong]',
      style: {
        'width': 3.6,
        'arrow-scale': 1.3,
        'line-color': '#f5f5f5',
        'target-arrow-color': '#f5f5f5',
        'opacity': 1,
        'z-index': 20,
      }
    },
    // 2026-09-01 — the faint Settling->Gateways side-door rule is gone with the
    // hop itself. Gateways now descends from Conversations, so its edge falls
    // through to the generic DESCENDS_FROM rule above and looks exactly like
    // the six Family edges beside it. That IS the equal status, on the edge as
    // much as on the node.
    {
      // 2026-08-16 — GATEWAY_LINK: navigation-aid edges from each
      // gateway TextNode to the Gateways Entry node. Subtle so a fan
      // of many edges radiating from Gateways doesn't dominate the
      // canvas visually. Distinct edge type so upstream views can
      // filter these out later ("show me only 'real' descent edges").
      selector: 'edge[type="GATEWAY_LINK"]',
      style: {
        'width': 0.6,
        'opacity': 0.4,
        'line-color': '#888888',
        'target-arrow-shape': 'none',
      }
    },
    {
      selector: 'edge[type="CLUSTER_REL"]',
      style: {
        'width': function(edge) { return getClusterRelWidth(edge); },
        'line-color': 'data(colour)',
        'opacity': 0.7,
        'target-arrow-shape': 'none',
      }
    },
    {
      // 2026-08-29 — THE NEXT STEP toward your partner. Blue because it points at
      // them, dotted because it is guidance rather than part of your view, and
      // arrowed because unlike every other signal here it has a DIRECTION: this
      // way, not merely "these are related".
      // 2026-08-30 — SOLID, THICKER, ARROWED: the viewer's "recommended step"
      // convention, already carried by the reading-spine successor arrow. Dotted
      // said "provisional", which was wrong — the next step toward your partner
      // is a recommendation to act on. Blue rather than the spine's amber,
      // because it points at THEM rather than onward through the text.
      selector: 'edge.route-step',
      style: {
        'line-style': 'solid',
        // 2026-08-31 — 5 -> 2.5 and the head back to default scale. It had been
        // sized to carry alone, before the halos and the shadow ramp were doing
        // as much of the work; at 5px it was the heaviest thing on a canvas of
        // half-pixel rings.
        'width': 2.5,
        'arrow-scale': 1,
        'line-color': MARK_ROUTE,
        'opacity': 0.9,
        // 2026-08-30 — the arrow SHAPES are set inline by updateNextStep, not
        // here, because which end carries the head depends on the direction of
        // TRAVEL and the stylesheet only knows the edge's own direction. CHILD
        // runs seq 2->3, so heading backwards down a work put the head on the
        // node you were already standing on — pointing at where you are rather
        // than where to click.
        'target-arrow-color': MARK_ROUTE,
        'source-arrow-color': MARK_ROUTE,
        'z-index': 30,
      }
    },
    {
      // A step BACKWARDS down the reading spine — they are behind you in the same
      // work. Hollow head and dimmer: still available, but not urging you on.
      // Drawn after .route-step so it wins on the properties it restates.
      selector: 'edge.route-step.route-back',
      style: {
        'opacity': 0.55,
        'width': 3,
      }
    },
    {
      // 2026-08-29 — a REVEALED path. These are real corpus edges, not drawn
      // connections; the dotting is a provenance signal, saying "shown to
      // explain how their node reaches yours" rather than "part of your
      // neighbourhood". Solid would claim it was already in your view.
      selector: 'edge.bridge-edge',
      style: {
        'line-style': 'dotted',
        'width': 2,
        'line-color': '#8b95a6',
        'target-arrow-color': '#8b95a6',
        'source-arrow-color': '#8b95a6',
        'opacity': 0.75,
        // 2026-08-31 — the arrow SHAPES are set inline by showRouteToPartner, per
        // edge, because which end carries the head depends on the direction of
        // TRAVEL and an edge's own source/target come from the database. The same
        // reason the next-step arrow sets its own — and the same bug if it does
        // not: heads landing on the node you came from.
      }
    },
    {
      selector: 'edge[type="PART_OF"]',
      style: { 'opacity': 0.55, 'target-arrow-shape': 'none' }
    },
    {
      // 2026-08-31 — passage -> its TITLE PAGE. An alternative way to read the
      // work: the title view shows EVERY passage in order with the filtered ones
      // marked, which the gateway view cannot show at all.
      //
      // Head on the TITLE, since that is where it takes you. Neutral grey, the
      // title label's own colour, so the edge belongs to the thing it leads to —
      // and 0.7 so it can be seen through rather than blocking what it crosses.
      selector: 'edge.title-edge',
      style: {
        'line-style': 'solid',
        'width': 4,
        'line-color': '#b9bec6',
        'target-arrow-color': '#b9bec6',
        'target-arrow-shape': 'triangle',
        'source-arrow-shape': 'none',
        'opacity': 0.7,
        'z-index': 25,
      }
    },
    {
      // The FILTERING CLUSTER's claim on this passage. Informative, not
      // navigational — so the head is on the PASSAGE, the opposite way to the
      // title edge above.
      //
      // Wears the cluster's OWN colour, inkified to match the label you can see
      // on the cluster node; the stored blend is far too dark against black.
      selector: 'edge.fc-edge',
      style: {
        'line-style': 'solid',
        'width': 4,
        'line-color':        function(e) { return inkify(e.target().data('colour'), e.target().data('inkPurity')); },
        'source-arrow-color':function(e) { return inkify(e.target().data('colour'), e.target().data('inkPurity')); },
        'source-arrow-shape': 'triangle',
        'target-arrow-shape': 'none',
        'opacity': 0.7,
        'z-index': 25,
      }
    },
    {
      selector: 'node[type="TextNode"][?section_title]',
      style: {
        // 2026-08-31 — an OCTAGON. cut-rectangle was too close to the passages:
        // it clips the corners of a rectangle, which at a 34px node is a couple
        // of pixels of difference and reads as the same silhouette.
        //
        // An octagon breaks the rectangle outline properly while staying a
        // regular, settled shape — which suits a heading. It is also symmetric
        // in both axes, so edges attach consistently wherever the layout puts it
        // (the fault that ruled out the tag for gateways).
        'shape': 'octagon',
        'background-color': '#cccccc',
        'color': '#1a1a1a',
        // 2026-08-16 — keep the pinned title fully tappable even in a dense
        // work. Tao Te Ching has 82 content nodes; fcose lays some of them
        // over the title, and the overlapping (later-drawn) node was stealing
        // the tap so only the title's exposed top edge fired. z-index draws
        // the title on top so it wins the hit-test; text-events makes the
        // whole label (not just the small node box) a tap target. Sparse
        // works never overlapped, which is why only Tao Te Ching showed it.
        'z-index': 20,
        'text-events': 'yes',
      }
    },
    {
      selector: 'node[type="TextNode"][?gateway]',
      style: {
        // 2026-08-31 — a DIAMOND, arrived at through two wrong shapes.
        //
        // A TAG was asymmetric — flat one side, pointed the other — so which
        // face an edge left from depended on where the layout put the node, and
        // the same relationship looked different from one view to the next.
        //
        // A RHOMBOID is cytoscape's name for a PARALLELOGRAM, not a rhombus: a
        // skewed rectangle, which is precisely why it read as a 3D sheet seen in
        // perspective on an otherwise flat page. The user's objection was exact.
        //
        // A diamond is the shape with four equal sides, and its width and height
        // ARE the horizontal and vertical DIAGONALS — so it sits squarely in a
        // rectangle you control, stays flat, and is symmetric in both axes, which
        // means edges attach consistently wherever it lands.
        //
        // The label sits at the vertical centre, where a diamond is at its full
        // width, so a wide shallow one holds a single line comfortably. Its
        // text-max-width is pulled well inside the span because the shape narrows
        // fast above and below the middle.
        'shape': 'diamond',
        'width': 170,          // the HORIZONTAL diagonal
        'height': 38,          // the VERTICAL diagonal
        'text-max-width': '104px',
        'text-transform': 'uppercase',
        'background-color': '#ffffff',
        'background-opacity': 0.85,
        'color': '#000000',
      }
    },
    {
      selector: 'node[type="TextNode"].abbreviated',
      style: {
        'width': 40,
        'height': 34,
        'text-max-width': '34px',
      }
    },
    {
      selector: 'node.buddy-gone',
      style: { 'opacity': 0.3 }
    },
    {
      selector: 'node.family-view',
      style: { 'background-opacity': 0.35, 'text-opacity': 0.6 }
    },
    {
      selector: 'node.snake-section',
      style: {
        'width': 70,
        'height': 40,
        'label': 'data(seq)',
        'text-max-width': '64px',
        'font-size': '12px',
      }
    },
    {
      selector: 'node.latest',
      style: {
        'border-width': 2,
        'border-color': '#ffffff',
        'border-opacity': 1,
      }
    },
    {
      selector: 'node[type="ClusterEditChip"]',
      style: {
        'width': 53,
        'height': 21,
        'shape': 'round-rectangle',
        'background-color': 'data(colour)',
        'background-opacity': 0.85,
        'color': '#ffffff',
        'label': 'data(display_name)',
        'font-size': '7px',
        'text-max-width': '48px',
        'border-width': 0,
        'overlay-padding': 4,
      }
    },
    // Breadcrumb chip override — applied in addYouChip / appendBuddyChip via
    // addClass('breadcrumb-chip'). Defined AFTER all per-type rules so it
    // wins on specificity ties. The bar is 23px tall; chips need to fit
    // inside that with a small margin. Width kept generous-ish so labels
    // aren't truncated too aggressively — pinch-zoom is enabled if more
    // reading room is needed.
    {
      // §4 — an edge from the Blue Node to something already on screen. Thin
      // and blue so it reads as the partner's connection rather than part of
      // the local structure.
      selector: 'edge.bn-edge',
      style: {
        'line-color': '#4a9bff',
        'width': 1,
        'opacity': 0.75,
        'line-style': 'solid',
      }
    },
    {
      selector: 'node.breadcrumb-chip',
      style: {
        'width': 63,                           /* 2026-07-15 — +5% from 60 so
                                                  edge characters clear the chip
                                                  border with headroom. Kept
                                                  under the pinch-zoom trigger. */
        'height': 18,
        'font-size': '8px',                    /* 2026-07-15 — dropped from 9px
                                                  (~10% smaller) so first/last
                                                  characters of labels no longer
                                                  clip inside the chip. */
        'text-max-width': '59px',              /* proportional to width bump
                                                  (was 56/60 = 0.93; now 59/63). */
        /* 2026-08-20 — TRUNCATE, don't wrap. The base `node` selector sets
           text-wrap:'wrap' (b61364e, for in-node labels on the main canvas),
           which inside an 18px chip pushed long names onto a second and third
           line that overlapped each other — the squashed look. 'ellipsis' cuts
           at text-max-width and adds "…" on one line instead. Long-standing;
           only became conspicuous once the trail was right-aligned and the
           newest chip stopped drifting. */
        'text-wrap': 'ellipsis',
        'text-margin-y': 0,
        /* 2026-08-25 — a 1px black hairline round every chip.
           The chips take their colour from the node palette, which spans the
           whole luminance range, so the STRIP behind them was having to carry
           all the separation — and that forced it darker than every chip,
           which is what kept it from matching the selection ring. With each
           chip carrying its own edge, the strip colour is free.
           border-position OUTSIDE so the hairline does not eat the interior:
           these are 63x18 and their labels already clip. */
        'border-width': 1,
        'border-color': '#000000',
        'border-opacity': 1,
        'border-position': 'outside',
      }
    },
    {
      /* The newest chip keeps its WHITE edge. This rule sits after the one
         above, so the colour must be restated — inheriting would leave the
         latest chip black and lose the marker entirely. */
      selector: 'node.breadcrumb-chip.latest',
      style: { 'border-width': 1.5, 'border-color': '#ffffff', 'border-opacity': 1 }
    },
    // ── A SIDE DOOR'S EDGE (2026-10-26) ────────────────────────────────────
    // Dotted and grey, so the route to Information reads as secondary to the
    // one into Settling. The author will place the node by hand; this says
    // which way the main road goes.
    //
    // DATA-DRIVEN, not hard-coded to these two nodes: the edge carries
    // `aside: true` in the DB, buildEdgeData passes unknown properties
    // straight through, and `edge[?aside]` matches whatever is flagged. So the
    // Information layer can mark further secondary links without touching a
    // stylesheet — the same reasoning as holding the curation in the relation
    // type rather than in a list of node names.
    //
    // LAST in `base` on purpose. The ink-mode edge rule above recolours lines
    // from their target's ink, and later rules win — so this has to follow it.
    // inkModeOverrides() appends after all of this but styles NODES only, so
    // nothing of it reaches here.
    {
      selector: 'edge[?aside]',
      style: {
        'line-style': 'dotted',
        'line-color': '#6a6a72',
        'width': 1,
        'opacity': 0.45,
      }
    },
    // ── THE ROUTE ALREADY TAKEN, AND THE WAYS ON (2026-11-14) ───────────────
    // Classes set by applySeqSignals on every view.
    //
    // `route-taken`: a main-route (CONTAINS) edge INTO the centred node. The
    // author: at Conversations, "there should not be a thick white arrow line
    // to it — the user has already taken that route so doesn't need
    // reminding". Drawn exactly as an aside (the Settling edge's look),
    // keeping its arrowhead small and grey. Leaving the node, the same edge is
    // the way ON and keeps its bright route look.
    {
      selector: 'edge.route-taken',
      style: {
        'line-style': 'dotted',
        'line-color': '#6a6a72',
        'target-arrow-color': '#6a6a72',
        'arrow-scale': 0.65,
        'width': 1,
        'opacity': 0.45,
      }
    },
    // JOURNEY ARROWS (2026-11-14): arrowheads that suggest which way to go,
    // per hub, from the JOURNEY_ARROWS table (see applySeqSignals). The
    // head goes on whichever END the table asks for, and an edge's own
    // source/target come from the database, so there are two classes: head at
    // the edge's target, or at its source.
    //
    // Each head wears its own line's colour. The LINE colours are set inline by
    // the DESCENDS_FROM colouring loop (which also makes Gateways' line grey
    // rather than white — all seven at Conversations are 2.5px, and the white
    // one read as thicker); it records each in data.lineColour.
    {
      selector: 'edge.jh-target',
      style: {
        'target-arrow-shape': 'triangle',
        'arrow-scale': 0.9,
        'target-arrow-color': function(e) { return e.data('lineColour') || '#cccccc'; },
      }
    },
    {
      selector: 'edge.jh-source',
      style: {
        'source-arrow-shape': 'triangle',
        'arrow-scale': 0.9,
        'source-arrow-color': function(e) { return e.data('lineColour') || '#cccccc'; },
      }
    },
  ];
  // Later rules win in cytoscape, so the experiment is an APPEND and touches
  // none of the above. Switching it off is switching off one flag.
  return INK_MODE ? base.concat(inkModeOverrides()) : base;
}

// --- Layout ---

// 2026-08-16 — reading-spine signalling. Mark ONLY the single forward hop from
// the CENTRAL (just-tapped) node to its successor, e.g. tap 19 → amber arrow
// 19→20 and only node 20 bordered. NOT the backward 18→19 hop, NOT any other
// node's hops. `centralNode` is runLayout's parentNode (what expandToNode
// passes = the tapped node). Cleared first so a prior view's mark doesn't
// linger. No-op unless the central node is a content TextNode (not a gateway).
// ── THE RETRACE REMINDER (2026-11-14) ─────────────────────────────────────
// Author: at Conversations, "a little reminder to appear about 10 seconds
// after arriving there ... in the buttons bar to the right of the Local
// button": #retrace-hint, "◀ Hint: Press here to retrace your steps."
//   Called from applySeqSignals with every view's centre. Only a CHANGE of
//   centre counts as arriving, because a re-layout of the same view also
//   passes through there and must not restart the ten seconds.
//   Leaving Conversations cancels a pending reminder and hides a shown one.
//   Once Local has been pressed (retraceHintUsed, set in its click handler)
//   the reader has found it, and the reminder is not shown again this visit
//   to the page.
//   It shows only if Local itself is on screen (.visible) — a hint pointing
//   at a button that is not there would be worse than none.
const RETRACE_HINT_DELAY_MS = 10000;
let retraceHintTimer = null, retraceHintCentre = null, retraceHintUsed = false;
function retraceHintHide() {
  clearTimeout(retraceHintTimer); retraceHintTimer = null;
  const el = document.getElementById('retrace-hint');
  if (el) el.hidden = true;
}
function retraceHintFor(centralNode) {
  const id = (centralNode && centralNode.length) ? centralNode.id() : null;
  if (id === retraceHintCentre) return;
  retraceHintCentre = id;
  retraceHintHide();
  const isConversations = !!id && centralNode.data('type') === 'Entry' &&
                          centralNode.data('name') === 'Conversations';
  if (!isConversations || retraceHintUsed) return;
  retraceHintTimer = setTimeout(() => {
    retraceHintTimer = null;
    const el = document.getElementById('retrace-hint');
    const local = document.getElementById('back-btn');
    if (!el || retraceHintUsed || retraceHintCentre !== id) return;
    if (!local || !local.classList.contains('visible')) {
      console.log('[retrace-hint] not shown: the Local button is not on screen');
      return;
    }
    el.hidden = false;
    console.log('[retrace-hint] shown at Conversations');
  }, RETRACE_HINT_DELAY_MS);
}

// ── JOURNEY ARROWS (2026-11-14) ────────────────────────────────────────────
// The author, helping the reader's journey: arrowheads at a hub that say which
// way the usual route runs. Keyed by the CENTRED node's name; each entry says,
// for that hub's DESCENDS_FROM neighbours (by name):
//   away:   arrow from the hub OUT to these ('*' = every neighbour)
//   toward: '*' = every other neighbour gets an arrow pointing IN to the hub
//   except: neighbours left plain — the parent you arrived from, typically
//
//   Conversations — out to the six family circles and Gateways, "to invite
//     the user to move on".
//   Music — out to Drone, Fractal and Scores; every other neighbour points
//     IN, "indicating the most common route is from them towards the Music
//     node" — Arts (its parent) included, at the author's word.
// Neighbour names are the nodes' `name`, not their display_name (which can
// carry line breaks).
const JOURNEY_ARROWS = {
  Conversations: { away: '*' },
  Music:         { away: ['Drone', 'Fractal', 'Scores'], toward: '*' },
};

function applySeqSignals(cy, centralNode, suppress) {
  retraceHintFor(suppress ? null : centralNode);
  cy.edges('.route-taken').removeClass('route-taken');
  cy.edges('.jh-target').removeClass('jh-target');
  cy.edges('.jh-source').removeClass('jh-source');
  cy.edges('.seq-edge').removeClass('seq-edge');
  cy.nodes('.seq-successor').removeClass('seq-successor');
  cy.edges('.title-edge').removeClass('title-edge');
  cy.edges('.fc-edge').removeClass('fc-edge');
  // 2026-08-31 — the reading spine is not part of a ROUTE view. A route shows
  // one thing — how to reach your partner — and a second dotted arrow offering
  // the next verse is a different conversation happening over the top of it.
  if (suppress) return;
  if (!centralNode || !centralNode.length) return;
  // 2026-11-14 — the route already taken goes quiet; at Conversations the ways
  // on get arrowheads. Styles and reasons at `edge.route-taken` and JOURNEY_ARROWS.
  // Before the TextNode-only return below: these are for hubs too.
  centralNode.connectedEdges('edge[type="CONTAINS"]')
    .filter(e => e.target().id() === centralNode.id())
    .addClass('route-taken');
  const journey = JOURNEY_ARROWS[centralNode.data('name')];
  if (journey) {
    centralNode.connectedEdges('edge[type="DESCENDS_FROM"]').forEach(e => {
      const other = e.source().id() === centralNode.id() ? e.target() : e.source();
      if (!other.visible()) return;
      const name = other.data('name');
      if ((journey.except || []).includes(name)) return;
      const away = journey.away === '*' || (journey.away || []).includes(name);
      const toward = !away && journey.toward === '*';
      if (!away && !toward) return;
      const headOn = away ? other : centralNode;          // where the arrow points
      e.addClass(headOn.id() === e.target().id() ? 'jh-target' : 'jh-source');
    });
  }
  if (centralNode.data('type') !== 'TextNode' || centralNode.data('gateway')) return;
  const fwd = centralNode.connectedEdges('edge[type="CHILD"]').filter(e =>
    e.source().id() === centralNode.id() &&
    e.target().data('type') === 'TextNode' &&
    e.visible() && e.target().visible()
  );
  fwd.addClass('seq-edge');
  fwd.targets().addClass('seq-successor');

  // 2026-08-31 — the two edges that say what this passage BELONGS to, marked so
  // they stand out from the rest of its neighbourhood.
  //
  // They point OPPOSITE ways, deliberately, and the direction is the difference:
  //
  //   title  <-- passage   the head is on the TITLE, because that is where you
  //                        would GO. Every other arrow here means "click this"
  //                        — the route step, the reading spine — and this is a
  //                        navigation route, not a fact.
  //   passage <-- cluster  the head is on the PASSAGE, because this is a fact
  //                        about it: the theme claims this text. Nothing to go to.
  //
  // Both are stored as text->X in the database (verified: all 188 PART_OF run
  // passage to title, all 1640 CLUSTER_REL run passage to cluster), so the
  // stylesheet can place the heads without inspecting each edge.
  centralNode.connectedEdges('edge[type="PART_OF"]')
    .filter(e => e.source().id() === centralNode.id() && e.target().visible())
    .addClass('title-edge');

  if (FILTER_CLUSTER_ID) {
    centralNode.connectedEdges('edge[type="CLUSTER_REL"]')
      .filter(e => e.target().id() === FILTER_CLUSTER_ID && e.target().visible())
      .addClass('fc-edge');
  }
}

// fCoSE cannot separate nodes that begin at EXACTLY the same point: the
// repulsion between two bodies at zero distance has no direction, so a
// coincident pair stays welded together for the whole simulation. Seeding the
// un-hinted children on a ring (below) fixed the case where WE stacked them,
// but any node can arrive coincident — nodes revealed by a view are not all
// children of its parent (expandToFamily shows the grandparent and siblings
// too), so they are neither pinned nor seeded and keep stale positions from
// wherever they last were.
//
// So nudge duplicates apart just before the simulation, whatever put them
// there. Golden-angle spiral: deterministic, so a view resolves the same way
// every visit, and successive duplicates spread instead of forming a line.
// `skipIds` protects pinned nodes, whose positions are curated.
function separateCoincidentNodes(nodes, skipIds) {
  const seen = new Map();
  nodes.forEach(n => {
    if (skipIds && skipIds.has(n.id())) return;
    const p = n.position();
    const key = Math.round(p.x * 100) + ',' + Math.round(p.y * 100);
    const prior = seen.get(key) || 0;
    if (prior > 0) {
      // 70 is node-scale (a SubFamily is 56x22, a Family 60 across). Breaking
      // the degeneracy needs only a hair, but if fCoSE then barely moves them
      // — and with most nodes pinned it often does not — a hair still reads as
      // overlapping. Separate them properly here and let the simulation refine.
      const a = 2.399963229 * prior;        // golden angle in radians
      const r = 70 * Math.sqrt(prior);
      n.position({ x: p.x + r * Math.cos(a), y: p.y + r * Math.sin(a) });
    }
    seen.set(key, prior + 1);
  });
}

function runLayout(cy, parentNode = null) {
  const visible = cy.elements(':visible');
  applySeqSignals(cy, parentNode, ROUTE_VIEW_ACTIVE);
  if (visible.nodes().length <= 1) {
    cy.fit(visible.not('.parked-mark, .imported-mark'), fitPadding(cy, 120));
    return;
  }

  // Scan DESCENDS_FROM edges for hint_x/hint_y when a parent context is known.
  // Edge direction is inconsistent in the DB (some stored child→parent, some parent→child),
  // so match on EITHER endpoint being the parent.  The "neighbour" end of each edge is
  // whichever endpoint is NOT the parent.
  //
  // 2026-07-23 — view-scoped hints. Each edge can carry MULTIPLE hint sets,
  // keyed by the URL-UUID of the "viewing" parent that captured them:
  //   hint_x_<uuid> / hint_y_<uuid> / hint_scale_<uuid>
  // Same edge participates in ≥2 views (e.g. Nature→Animals is in both
  // Nature's view AND Animals's view), and each view now stores its own
  // hint set — no more clobbering. Bare hint_x/y/scale from before this
  // change serve as fallback so old edges still restore.
  let hintMode    = 'force';
  let childEdges  = null;
  let hintedEdges = null;
  let getHintX    = e => e.data('hint_x');
  let getHintY    = e => e.data('hint_y');
  let getHintScale = e => e.data('hint_scale');
  if (parentNode) {
    const pid = parentNode.id();
    const parentUuid = (parentNode.data('url') || '').split('/').pop();
    if (parentUuid) {
      const kx = `hint_x_${parentUuid}`;
      const ky = `hint_y_${parentUuid}`;
      const ks = `hint_scale_${parentUuid}`;
      // Prefer view-scoped values; fall back to bare keys for pre-scoping edges
      // — EXCEPT under a Cluster parent.
      //
      // 2026-08-22. A bare hint is a pre-2026-07-23 single-slot value, written
      // by whichever view happened to save last. For a Cluster that is never
      // the cluster's own arrangement: measured across all 126 clusters, not
      // one has hints scoped to itself, while 59 were being dragged out of the
      // clean grid path into hybrid mode by a stale bare value left behind by
      // a Family view. The effect was one node pinned at a meaningless
      // coordinate and the rest scattered around it — the clusters that
      // "don't work", against Garden/Wild which has no bare hints and does.
      //
      // Using one view's coordinates in another is precisely the clobbering
      // view-scoping was introduced to stop; the fallback just predates it.
      // Restricted rather than removed, because Family views legitimately
      // still rely on it. Once a curator runs Write in a cluster view the
      // hints are stored scoped, and that view moves to the preset path with
      // real curation behind it.
      const allowBare = parentNode.data('type') !== 'Cluster';
      getHintX     = e => e.data(kx) != null ? e.data(kx) : (allowBare ? e.data('hint_x')     : null);
      getHintY     = e => e.data(ky) != null ? e.data(ky) : (allowBare ? e.data('hint_y')     : null);
      getHintScale = e => e.data(ks) != null ? e.data(ks) : (allowBare ? e.data('hint_scale') : null);
    }
    childEdges  = visible.edges().filter(
      e => e.source().id() === pid || e.target().id() === pid
    );
    hintedEdges = childEdges.filter(e => getHintX(e) != null && getHintY(e) != null);
    const total = childEdges.length;
    hintMode = total === 0 || hintedEdges.length === 0 ? 'force'
             : hintedEdges.length === total             ? 'preset'
             :                                            'hybrid';
    const storedScaleLog = hintedEdges.length ? getHintScale(hintedEdges[0]) : null;
    const formulaScaleLog = 100 * Math.sqrt((total || 1) + 1);
    console.log(`[BD] hint scan: parent=${parentNode.data('name')} uuid=${parentUuid || '(none)'} total=${total} hinted=${hintedEdges.length} mode=${hintMode} hint_scale=${storedScaleLog?.toFixed(1)} formula_scale=${formulaScaleLog.toFixed(1)}`);
  }

  // 2026-08-17 — title-at-top pinning DISABLED. It used to place section-title
  // nodes at y = centre − 100·√(nodeCount). In the now-primary text-node views
  // the title (linked to the central node via PART_OF, so it's in the view)
  // sat far above everything, inflating the cy.fit bounds so the rest of the
  // graph zoomed down to tiny. With titlePins left empty, fcose places the
  // title naturally beside its content and the view scales tightly. The
  // seq-grid (gateway) branch below positions titles itself (titleY =
  // clusterY − 150) and is unaffected. To restore the old behaviour,
  // repopulate titlePins from titleNodes here.
  const titleNodes = visible.nodes().filter(n => !!n.data('section_title'));
  const titlePins  = [];

  // 2026-09-01 — the successor pin, computed BEFORE the branches so every layout
  // path can honour it.
  //
  // It used to live inside the force branch only, and Zhuangzi 22 and 23 were the
  // proof that that was wrong: their CLUSTER_REL edges carry BARE hint_x/hint_y
  // (the pre-2026-07-23 unscoped form), so the hint scan sends those two views
  // down the preset/hybrid branch, which has its own pin list and never saw the
  // constraint. Every other passage falls to force and worked.
  //
  // "Successor to the right" is a rule of the VIEW, not a preference of one
  // layout path, so it belongs where all of them can reach it.
  const seqPins = [];
  if (parentNode && parentNode.length &&
      parentNode.data('type') === 'TextNode' && !parentNode.data('gateway')) {
    const succ = parentNode.outgoers('edge[type="CHILD"]').targets()
      .filter(n => n.data('type') === 'TextNode' && n.visible());
    if (succ.length === 1) {
      const a = cy.container().getBoundingClientRect();
      const z = cy.zoom() || 1;
      // NUMBERS, not a live position() reference — a constraint built from one
      // gives the layout a value that moves while it solves.
      const cx = (a.width  / 2 - cy.pan().x) / z;
      const cyy = (a.height / 2 - cy.pan().y) / z;
      const s = succ.first();
      seqPins.push({ nodeId: parentNode.id(), position: { x: cx, y: cyy } });
      seqPins.push({ nodeId: s.id(),
                     position: { x: cx + (parentNode.width() + s.width()) / 2 + 46, y: cyy } });
    }
  }
  // Anything the seq pins claim wins over a hint for the same node.
  const seqPinned = new Set(seqPins.map(p => p.nodeId));

  // Seq-grid: detect gateway view with un-curated TextNodes that carry seq numbers.
  // section_title nodes are excluded — they go to the top via titlePins.
  const gridNodes = (hintMode === 'force' && parentNode && parentNode.data('type') === 'Cluster')
    ? visible.nodes().filter(n => n.data('type') === 'TextNode' && !n.data('section_title') && n.data('seq') != null)
    : cy.collection();

  const hasRoot = visible.nodes().filter(n => n.data('type') === 'root').length > 0;
  // Distinguish the root SPLASH (parent is the root itself) from a nav-layer
  // view that merely keeps root visible as a neighbour — e.g. the Settling
  // view (parent = Settling, an Entry) still shows ButterflyDreaming above it.
  // 2026-08-16 — the hardcoded hasRoot layout below used to fire for BOTH,
  // silently discarding curated hints in the Settling view (Write saved the
  // hints to the DB fine, but re-entry overwrote them with an even spread).
  // Now the fixed nav layout only owns the splash, or an un-curated view with
  // no hints; once a view carries hints (preset/hybrid) we honour them even
  // when root is on screen.
  const parentIsRoot = !parentNode || parentNode.data('type') === 'root';

  if (hasRoot && (parentIsRoot || hintMode === 'force')) {
    // Nav-layer view: use preset layout so nodes hold exact computed positions.
    // Positions are derived from the graph container (not the window) so the
    // arrangement stays correct if a sidebar shrinks the available area.
    // fit: false on the layout prevents auto-centering that would override
    // placement; we do a single cy.fit() afterwards to frame the two nodes.
    const rect = cy.container().getBoundingClientRect();
    const cx   = rect.width  / 2;
    const positions = {};
    const rootNodes = visible.nodes().filter(n => n.data('type') === 'root');
    const nonRoot   = visible.nodes().filter(n => n.data('type') !== 'root');

    // 2026-09-01 — the vertical gap was a FRACTION of the canvas: root at 0.15
    // of its height, children at 0.40. The nodes are a fixed 76px and 68px, so
    // on a short canvas that 0.25 fraction collapses toward the nodes' own
    // diameter and Root ends up all but touching Settling, with no room for the
    // edge to read as an edge. cy.fit cannot rescue it — fit scales the gap and
    // the nodes together, so a separation that is not there in model space is
    // not there at any zoom.
    //
    // Derive it from the two node sizes instead, which is what the eye is
    // actually judging: rim to rim, with a fixed clear span between them.
    const ROOT_GAP = 96;
    const rootH  = rootNodes.length ? rootNodes.first().height() : 76;
    const childH = nonRoot.length   ? nonRoot.first().height()   : 68;
    const rootY  = rect.height * 0.15;
    const childY = rootY + rootH / 2 + childH / 2 + ROOT_GAP;

    rootNodes.forEach(n => { positions[n.id()] = { x: cx, y: rootY }; });
    nonRoot.forEach((n, i) => {
      const spread = Math.min(180, rect.width / (nonRoot.length + 1));
      positions[n.id()] = {
        x: cx + (i - (nonRoot.length - 1) / 2) * spread,
        y: childY,
      };
    });
    visible.layout({ name: 'preset', positions, fit: false }).run();
    cy.fit(visible.not('.parked-mark, .imported-mark'), fitPadding(cy, 80));

  } else if (hintMode === 'preset' || hintMode === 'hybrid') {
    // Recover hinted children from stored offsets, pin them, and run fCoSE so any
    // un-hinted nodes (grandparent Family, un-hinted children in hybrid) settle
    // naturally via edge attraction rather than sitting at stale off-screen positions.
    //
    // renderScale must be in graph coordinate units (not screen pixels), so divide
    // by the current zoom.  Parent is placed at the graph-space centre of the
    // viewport so cy.fit() frames it correctly after the layout.
    const area        = cy.container().getBoundingClientRect();
    // renderScale: use the stored capture scale if available (exact match to what the
    // user arranged). Fall back to sqrt formula for old hints that predate hint_scale.
    // Uses the view-scoped getter so we pick the current view's scale, not
    // whichever view happened to Write last.
    const storedScale = hintedEdges.length ? getHintScale(hintedEdges[0]) : null;
    const renderScale = storedScale != null ? storedScale
                      : 100 * Math.sqrt((childEdges.length || 1) + 1);
    // Centre the parent at the current viewport centre in graph space.
    const curZoom = cy.zoom() || 1;
    const graphCx = (area.width  / 2 - cy.pan().x) / curZoom;
    const graphCy = (area.height / 2 - cy.pan().y) / curZoom;

    const pid = parentNode.id();
    parentNode.position({ x: graphCx, y: graphCy });
    const pins = [{ nodeId: pid, position: { x: graphCx, y: graphCy } }];
    let sumX = 0, sumY = 0;
    hintedEdges.forEach(e => {
      const child = e.source().id() === pid ? e.target() : e.source();
      const pos = {
        x: graphCx + getHintX(e) * renderScale,
        y: graphCy + getHintY(e) * renderScale,
      };
      child.position(pos);
      pins.push({ nodeId: child.id(), position: { ...pos } });
      sumX += pos.x;
      sumY += pos.y;
    });
    if (hintMode === 'hybrid') {
      // 2026-08-22 — seed un-hinted children on a RING around the centroid,
      // not all at the centroid itself.
      //
      // They used to be given identical coordinates, and fCoSE runs with
      // randomize:false so it starts from exactly those. Repulsion between two
      // nodes at ZERO distance has no direction — the separation force is
      // degenerate — so coincident nodes can stay welded together for the
      // whole simulation. That is what hid subfamilies behind one another:
      // the lower one was there, exactly underneath, with no way to know.
      //
      // A ring is a non-degenerate start, and deterministic — the same view
      // always seeds the same way, so positions do not jitter between visits
      // the way a random scatter would. fCoSE then settles them properly.
      const centroid = { x: sumX / hintedEdges.length, y: sumY / hintedEdges.length };
      const unhinted = childEdges.filter(e => getHintX(e) == null || getHintY(e) == null);
      const ringR    = Math.max(60, renderScale * 0.35);
      unhinted.forEach((e, i) => {
        const c = e.source().id() === pid ? e.target() : e.source();
        const a = (2 * Math.PI * i) / Math.max(1, unhinted.length) - Math.PI / 2;
        c.position({ x: centroid.x + ringR * Math.cos(a),
                     y: centroid.y + ringR * Math.sin(a) });
      });
    }
    separateCoincidentNodes(visible.nodes(), new Set(pins.map(p => p.nodeId)));

    visible.layout({
      name: 'fcose',
      animate: true,
      animationDuration: 450,
      randomize: false,
      fit: true,
      padding: 8,
      nodeSeparation: 75,
      idealEdgeLength: 100,
      nodeRepulsion: 4500,
      gravity: 0.25,
      fixedNodeConstraint: [
        ...pins.filter(p => !seqPinned.has(p.nodeId)),
        ...titlePins.filter(p => !seqPinned.has(p.nodeId)),
        ...seqPins,
      ],
    }).run();

  } else if (gridNodes.length > 0) {
    // Seq-grid mode — gateway view, no stored hints.
    // Sort TextNodes by seq rank and place on a ceil(√n)-column grid.
    // Pure preset layout: all positions computed, no simulation needed.
    const sorted  = gridNodes.toArray().sort((a, b) => (a.data('seq') || 0) - (b.data('seq') || 0));
    const n       = sorted.length;

    // 2026-08-22 — the grid used ONE spacing of 120 for both axes while the
    // node is 120 x 34. That was wrong in both directions at once: a 0px gap
    // horizontally (the nodes touched) and 86px wasted vertically on every
    // row. Give each axis a cell matched to the node.
    // 2026-08-23 — cells and gaps tightened ~15%. These are shared by the
    // optimiser below AND by the seeding code further down: if they ever
    // disagree, the optimiser is choosing a shape for a layout that is not the
    // one drawn, so keep them in one place.
    const cellW = 136, cellH = 56;          // gateway 120 x 34, so 16 / 22 clear
    const FAM_W = 112, FAM_H = 70;          // family   56 x 22, so 56 / 48 clear
    const GAP_BELOW = 60, GAP_ABOVE = 60;   // cluster -> gateway / family blocks

    // Seed shape: aim for a SQUARE block, and cap by what the canvas can hold.
    //
    // 2026-08-23 — this rule was `sqrt(n * 1.6)`, which deliberately aims WIDER
    // than tall. That is right for the small Family nodes and exactly wrong
    // here: a gateway is 120 x 34, so a cell is 148 x 62 and any column-heavy
    // arrangement is nearly a line before the simulation even runs. Measured:
    // the seed for 5 gateways was 416 x 96 — aspect 4.3 — which is what was
    // being seen briefly and then reported as "floating down into a row".
    //
    // fCoSE was NOT the culprit; it only widened 4.8 to 5.1. No parameter
    // tuning helped (every variant landed between 4.0 and 5.7) because the
    // seed it starts from was already flat. Fix the seed, not the simulation.
    //
    // 0.7*sqrt(n) balances the 148x62 cell into a square-ish block: 5 gateways
    // become 268 x 158 instead of 416 x 96, and 12 become 268 x 344 instead of
    // 712 x 158 — which is the width that was setting the scale for the whole
    // view. Floor of 2 columns so it can never become a single stack; the cap
    // stops a narrow phone being handed a block it cannot show.
    // 2026-08-23 — choose the gateway columns by minimising how far cy.fit must
    // zoom OUT for the WHOLE VIEW, not for the gateway block alone.
    //
    // Measured before this: the view filled 100% of the canvas height and only
    // 50-70% of its width, so height bound the fit and all the slack was
    // horizontal — "the views only occupy the central half". Optimising the
    // gateway block in isolation cannot see that, because the binding
    // dimension is the total stack: families + cluster + gateways.
    const gArea  = cy.container().getBoundingClientRect();
    const availW = Math.max(200, gArea.width);
    const availH = Math.max(200, gArea.height);
    // Everything that is neither the cluster, a gateway, nor a section title is
    // a Family parent. Both blocks are shaped together below, because they
    // share one bounding box and cy.fit sees only that.
    const gridIds  = new Set(sorted.map(nd => nd.id()));
    const titleIds = new Set(titleNodes.map(nd => nd.id()));
    const famCount = visible.nodes().filter(nd =>
      nd.id() !== parentNode.id() && !gridIds.has(nd.id()) && !titleIds.has(nd.id())
    ).length;

    // Choose BOTH column counts together, minimising how far cy.fit must zoom
    // out. Shaping either block alone cannot see the binding dimension, which
    // is the total stack: families + cluster + gateways.
    //
    // No cap on columns by canvas width — that cap blocked options the
    // optimiser would have rejected anyway on their own merits, while
    // forbidding ones that cost nothing because the OTHER block was already
    // that wide.
    let cols = 2, famCols = 2, bestFit = Infinity;
    for (let gc = 1; gc <= Math.max(1, n); gc++) {
      const gr = Math.ceil(n / gc);
      const gW = (gc - 1) * cellW + 120, gH = (gr - 1) * cellH + 34;
      for (let fc = 1; fc <= Math.max(1, famCount); fc++) {
        const fr = Math.ceil(famCount / fc) || 0;
        const fW = famCount ? (fc - 1) * FAM_W + 56 : 0;
        const fH = famCount ? (fr - 1) * FAM_H + 22 : 0;
        const totalW = Math.max(gW, fW, 70);
        const totalH = GAP_ABOVE + fH + 34 + GAP_BELOW + gH;
        const s = Math.max(totalW / availW, totalH / availH);
        if (s < bestFit - 1e-9) { bestFit = s; cols = gc; famCols = fc; }
      }
    }
    const gridW = (cols - 1) * cellW;
    const rows  = Math.ceil(n / cols);

    // Work from a fixed origin — cy.fit() normalises to the viewport afterwards.
    const ox = 0, oy = 0;
    const clusterY  = oy - 100;
    // 2026-08-23 — gaps cut from 180/170 to 110. They were pure empty edge:
    // 180 between the cluster's centre and the first gateway row is ~146px of
    // nothing once both node heights are taken off. That extra height was what
    // bound the fit and shrank everything, which is the "edges are quite long,
    // the diagram is bigger than it needs to be" observation. Compacting and
    // scaling up were the same fix, as suspected.
    const gridTopY  = clusterY + GAP_BELOW;
    const titleY    = clusterY - GAP_ABOVE;

    const positions = {};
    positions[parentNode.id()] = { x: ox, y: clusterY };

    // 2026-08-23 — the gateways are SEEDED below the cluster, not pinned into a
    // grid. Any fixed shape is chosen for today's counts and stops being right
    // as works are added: the row was setting the width of the whole view, and
    // that only gets worse. Seeding a compact block and letting fCoSE arrange
    // it — a cloud constrained to stay below the cluster — degrades gracefully
    // instead, because the simulation re-solves for whatever n happens to be.
    //
    // Nothing is lost by dropping the grid order: every gateway carries
    // seq = -1, so the sort above is a no-op on them. It still applies if this
    // branch ever sees TextNodes with real seq values.
    const gwSeedIds = new Set();
    const gwPins = [];
    sorted.forEach((node, rank) => {
      const row  = Math.floor(rank / cols);
      const col  = rank % cols;
      const rowN = Math.min(cols, n - row * cols);
      const seat = {
        x: ox + (col - (rowN - 1) / 2) * cellW,
        y: gridTopY + row * cellH,
      };
      node.position(seat);
      gwSeedIds.add(node.id());
      // Pin from the COMPUTED values, never from node.position(): that getter
      // returns cytoscape's live internal position object, not a copy — so the
      // pin would be the very object the layout mutates, and would follow the
      // node instead of holding it. Verified: read a position, move the node,
      // and the captured "value" has changed. That silent no-op is why the
      // block kept floating back into a line despite being pinned.
      gwPins.push({ nodeId: node.id(), position: { x: seat.x, y: seat.y } });
    });

    const tCount = titleNodes.length;
    const tSep   = Math.min(200, Math.max(120, gridW / Math.max(1, tCount - 1)));
    titleNodes.forEach((node, i) => {
      positions[node.id()] = {
        x: ox + (i - (tCount - 1) / 2) * tSep,
        y: titleY,
      };
    });

    // 2026-08-22 — the cluster's Family parents go ABOVE it, but are NUDGED
    // there rather than pinned into a line.
    //
    // A single row was the wrong answer. Eight subfamilies at row spacing is
    // ~840px wide, so cy.fit zooms the whole view down until nothing is
    // legible — worst on iOS, bad enough on desktop. It also throws away the
    // vertical dimension, which is most of the point of a graph layout.
    //
    // So: seed them in a compact staggered block above the cluster and let
    // fCoSE arrange them, with the deterministic part of the view PINNED
    // (cluster, gateway grid, section titles) so the grid survives exactly as
    // before. relativePlacementConstraint then guarantees "above" as a
    // property of the layout rather than something the seeding merely hopes
    // for. Sorted by name so the seed is stable between visits.
    const famNodes = visible.nodes()
      .filter(n2 => !positions[n2.id()] && !gwSeedIds.has(n2.id()))
      .sort((a, b) => String(a.data('name') || a.data('title') || '')
        .localeCompare(String(b.data('name') || b.data('title') || '')));

    // Anchor the pinned part first — fCoSE runs with randomize:false, so it
    // starts from whatever is on the nodes now, not from `positions`.
    Object.keys(positions).forEach(id => {
      const n = cy.getElementById(id);
      if (n.length) n.position(positions[id]);
    });

    if (famNodes.length) {
      // Wider than tall: ~1.6 aspect keeps the block from becoming a column,
      // which would fight the vertical space the gateway grid needs below.
      const fCols  = Math.max(1, Math.min(famCols, famNodes.length));
      const fSepX  = FAM_W, fSepY = FAM_H;
      const fBaseY = (titleNodes.length ? titleY : clusterY) - GAP_ABOVE;
      famNodes.forEach((n, i) => {
        const row  = Math.floor(i / fCols);
        const col  = i % fCols;
        const rowN = Math.min(fCols, famNodes.length - row * fCols);
        n.position({
          x: ox + (col - (rowN - 1) / 2) * fSepX,
          y: fBaseY - row * fSepY,          // rows stack UPWARD, away from the cluster
        });
      });
    }

    const layout = visible.layout({
      name: 'fcose',
      // 2026-08-23 — animate:false. With the gateways pinned, the only nodes
      // that move are the families, and the animation bought a race instead of
      // a flourish: layoutstop lost to a 700ms backstop, so the fit was framing
      // MID-animation. Synchronous completion means run() returns with final
      // positions and the fit can simply follow it — no events, no timer.
      animate: false,
      randomize: false,
      fit: true,
      padding: 60,
      nodeSeparation: 75,
      idealEdgeLength: 100,
      nodeRepulsion: 4500,
      gravity: 0.25,
      // Gateways are PINNED at their seed, not arranged by the simulation.
      //
      // 2026-08-23 — a force layout cannot give a compact cloud from this
      // topology, and the reason is structural rather than a tuning problem.
      // Every gateway attaches to the ONE cluster node, which sits above them,
      // so attraction to a single fixed point plus mutual repulsion settles
      // them on an arc at roughly constant distance — and an arc below a point
      // is inherently wide and shallow. Measured: a compact 148x124 seed came
      // out of fCoSE at 405x101. That is the "floats down into a line".
      //
      // The seed is already the shape wanted, so keep it. It is also
      // deterministic, which means a cluster looks the same every visit —
      // the spatial-memory argument in the scaling brief §3.5.
      fixedNodeConstraint: Object.keys(positions).map(id => ({
        nodeId: id, position: positions[id],
      })).concat(gwPins),
      // NO relativePlacementConstraint. It enforces an EXACT offset, so every
      // node sharing an anchor collapses onto one line — measured headlessly
      // against this exact case: all 5 gateways at the same y, and all 8
      // families too. That was the reported row, and it was this.
      //
      // Staggering the gaps per row was tried and is worse: it holds the sides
      // but pins y while leaving x free to compress, giving 5 overlapping
      // pairs at 12 gateways and 44 at 40. Unconstrained gives a real cloud
      // with none. The sides are kept below instead, by moving each group
      // whole.
    });

    // Keep the two halves on their own sides WITHOUT distorting either.
    // Unconstrained, a gateway can drift past the cluster once there are
    // enough of them (measured: fine at 5, crosses at 12+). Shifting the whole
    // group rigidly preserves the arrangement fCoSE found — every relative
    // position within the cloud is untouched — where a per-node constraint
    // flattens or overlaps it.
    const finish = () => {
      try {
        const anchorY = parentNode.position().y;
        const shift = (coll, below) => {
          if (!coll || !coll.length) return;
          let worst = 0;
          coll.forEach(nd => {
            const dy = nd.position().y - anchorY;
            // Threshold matched to the gap it protects. It was a hardcoded 90
          // against a 60px gap, so it pushed the families 30px further out on
          // every view — measured as 362px of content where 336 was intended.
          const need = below ? (GAP_BELOW - dy) : (dy + GAP_ABOVE);
            if (need > worst) worst = need;
          });
          if (worst > 0) {
            const d = below ? worst : -worst;
            coll.forEach(nd => {
              const q = nd.position();
              nd.position({ x: q.x, y: q.y + d });
            });
          }
        };
        // The gateways are pinned below the cluster by construction — only
        // the families are free to drift across it.
        shift(famNodes, false);
        cy.fit(visible.not('.parked-mark, .imported-mark'), fitPadding(cy, 60));
      } catch (err) { console.warn('[BD] side-shift failed', err); }
    };
    layout.run();
    finish();          // synchronous: run() has returned with final positions

    // No separateCoincidentNodes and no cy.fit here any more. Every node in
    // this view is now either pinned or seeded, so nothing arrives coincident;
    // and fCoSE animates with fit:true, so an immediate cy.fit would frame the
    // pre-animation positions and fight it.

  } else {
    // force mode — fCoSE from scratch.  If title nodes are present, pin them at
    // the top (and anchor the parent at centre) so they don't drift randomly.
    const centreAt = () => {
      const a = cy.container().getBoundingClientRect();
      const z = cy.zoom() || 1;
      return { x: (a.width/2 - cy.pan().x)/z, y: (a.height/2 - cy.pan().y)/z };
    };

    const forceConstraint = seqPins.length
      ? [...titlePins.filter(p => !seqPinned.has(p.nodeId)), ...seqPins]
      : (titlePins.length > 0 && parentNode
          ? [...titlePins, { nodeId: parentNode.id(), position: centreAt() }]
          : []);
    // 2026-08-23 — padding was a hardcoded 60, and fcose's own fit:true is the
    // only fit this branch performs. On a 430x381 phone canvas that gave away
    // 28% of the width and 31% of the height as margin — worse than the
    // cluster view, and this is the branch a TextNode view uses.
    //
    // fitPadding scales with the canvas, so the same call is ~11 on a phone and
    // ~19 on a desktop. Passed INTO fcose rather than followed by a cy.fit,
    // deliberately: a post-layout fit races the animation, which is exactly
    // what framed the cluster view mid-flight.
    const forcePad = fitPadding(cy, 60);
    visible.layout({
      name: 'fcose',
      animate: true,
      animationDuration: 450,
      randomize: true,
      fit: true,
      padding: forcePad,
      nodeSeparation: 75,
      idealEdgeLength: 100,
      nodeRepulsion: 4500,
      gravity: 0.25,
      ...(forceConstraint.length ? { fixedNodeConstraint: forceConstraint } : {}),
    }).run();
  }
}

// --- Interactions ---

function isTouchEvent(evt) {
  const orig = evt.originalEvent;
  if (!orig) return false;
  if (orig.pointerType === 'touch') return true;
  if (typeof TouchEvent !== 'undefined' && orig instanceof TouchEvent) return true;
  if (orig.touches && orig.touches.length > 0) return true;
  if (orig.changedTouches && orig.changedTouches.length > 0) return true;
  return false;
}

function showSessionExpired(message) {
  const overlay = document.getElementById('session-expired');
  if (message) {
    const p = overlay.querySelector('p');
    if (p) p.textContent = message;
  }
  overlay.classList.add('active');
}

function setupInteractions(cy, wsRef, addBadge, youCy, buddyCy, pairingState) {
  // --- Module Session Token (MST) — 2026-09-14 ------------------------------
  //
  // A module may be hosted anywhere, so it cannot read BD's localStorage and
  // cannot share a cookie. BD asks the server to mint a short-lived, single-use
  // token and hands it over in the module's URL (?t=...); the module presents it
  // in its Socket.IO handshake as auth.token.
  //
  // Resolves to null rather than throwing: a module that cannot be given a token
  // should fall back to a lesser data mode (SD or UD — see module_data_modes.md),
  // not fail to open.
  // pushToAV lives at module scope, outside setupInteractions, so it needs a
  // way to reach the socket. Exposed here rather than passed down, because the
  // push sites are scattered across the file.
  window.__bdWsRef = wsRef;

  // A viewer asking for state. Attached once, to whatever socket is current at
  // the time the message arrives — wsRef.current is re-pointed on reconnect, so
  // reading it lazily is what keeps this working across a drop.
  (function attachAVStateListener() {
    const bind = () => {
      const ws = wsRef.current;
      if (!ws || ws.__avStateBound) return;
      ws.__avStateBound = true;
      ws.on('msg', (m) => {
        if (!m || m.type !== 'av_request_state') return;
        answerAVStateRequest();
        try { window.dispatchEvent(new Event('bd-av-viewer-arrived')); } catch (_) {}
        // A viewer has announced itself, so arm it for a reconnection it will
        // not be able to ask us about. Staggered for the same reason as in
        // BDX: mint_module_token has no correlation id, so a reply is taken by
        // whichever one-shot listener is waiting, and letting the launch
        // settle first keeps replies from crossing.
        setTimeout(armViewerWithSpare, 750);
      });
    };
    bind();
    setInterval(bind, 2000);   // cheap, and survives a reconnect replacing the socket
  })();

  async function requestModuleToken(moduleId) {
    const ws = wsRef.current;
    if (!ws || !ws.connected) return null;
    return new Promise((resolve) => {
      let done = false;
      const finish = (t) => {
        if (done) return;
        done = true;
        try { ws.off('msg', onMsg); } catch (_) {}
        resolve(t);
      };
      const onMsg = (m) => {
        if (!m || m.type !== 'module_token') return;
        if (!m.token) console.warn('[BD] MST refused by server:', m.reason || 'unknown');
        finish(m.token || null);
      };
      ws.on('msg', onMsg);
      avLastModuleId = moduleId || null;   // what any later spare is minted for
      ws.emit('msg', { type: 'mint_module_token', moduleId: moduleId || undefined });
      setTimeout(() => finish(null), 4000);   // never hang a module launch
    });
  }
  // Exposed for a module launcher, and so the path can be exercised without one.
  window.bdRequestModuleToken = requestModuleToken;

  // ── Arming a viewer against a drop it cannot recover from (2026-09-22) ───
  //
  // A module token is single-use and spent at first connect. The server's
  // connectionStateRecovery hides a drop under sixty seconds; past that the
  // reconnection is a FRESH one, the handshake runs again, and the spent token
  // is refused for ever — the 45-minute silent desync described at
  // `AV/bd_av_client.js`.
  //
  // A viewer BD opened recovers by asking its opener for another token over
  // postMessage. That has always been enough here, because every BD viewer has
  // been one BD opened. It stops being enough the moment a viewer is opened
  // from a pasted link or a QR code — there is no opener to ask — and on a
  // phone, where switching apps suspends the page and may discard it, that is
  // the ordinary case rather than the rare one.
  //
  // So hand one over while the line is still up. The viewer stores it and says
  // nothing until the day it needs it; returning on it, it announces itself
  // again and is handed another, so this re-arms itself.
  //
  // Already carried by the relay (`av_spare_token`) and already understood by
  // the client (`bd_av_client.js`), both of which are shared with the BDX
  // demo. This is the half that was only ever written there.
  async function armViewerWithSpare() {
    const ws = wsRef.current;
    if (!ws || !ws.connected) return;
    const token = await requestModuleToken(avLastModuleId || undefined);
    if (!token) return;
    const live = wsRef.current;               // a mint takes a round trip
    if (!live || !live.connected) return;
    live.emit('msg', {
      type: 'av_spare_token',
      moduleId: avLastModuleId || undefined,
      token
    });
    console.log('[AV] viewer armed with a spare token');
  }


  async function safeQuery(type, query, params = {}) {
    // Once expired, stay expired. Without this the reconnect below would
    // silently re-establish the session the idle timer just ended.
    if (wsRef.expired) throw new Error('session_expired');
    if (!wsRef.current || !wsRef.current.connected) {
      if (Date.now() - wsRef.lastActivity > wsRef.maxIdleMs) {
        // Truly idle for > 60 min — session ended
        throw new Error('session_expired');
      }
      // Socket dropped (e.g. mobile background/screen lock) but within session window
      // — reconnect transparently so the user can continue without interruption
      wsRef.current = await connectWS();
      attachClientLogSocket(wsRef.current);
    }
    return queryWS(wsRef.current, type, query, params);
  }
  const tooltip = document.getElementById('label-tooltip');
  let dwellTimer = null;
  const history = [];
  let activeNodeId = null;
  // 2026-07-24 — double-tap detection retired for main canvas. These
  // pending/timer slots used to hold the deferred routeNodeText state;
  // under the one-gesture chunk UX every tap fires immediately, so the
  // slots are gone. Breadcrumb tap handlers (buddyCy/youCy) keep their
  // own separate youDesktopTimer/youDesktopPending because breadcrumbs
  // still use the single-tap-defers-then-double-tap-navigates model.
  let tooltipNodeId = null;
  let recentTouch = false;
  let recentTouchTimer = null;
  let lastClusterNode = null;
  // Fires the first time the user drills past a gateway TextNode into
  // the title-node + text-node layout (see handleGatewayClick). One-shot
  // per session — flip to false to re-arm, or drop the flag entirely to
  // make the helper fire on every gateway click.
  let gatewayHelperShown = false;
  let currentClusterColour = null;
  let lastParentNode = null;
  let lastReadNodeId = null;
  let lastReadNodeCy = null;

  function markReadNode(cytoNode, instanceCy) {
    if (lastReadNodeId && lastReadNodeCy) {
      // Clear BOTH ring properties from the node we are leaving — a stale
      // outline would otherwise persist there — then let renderMarks() below
      // put the partner's mark back if it still belongs to that node.
      try { clearMarksFrom(lastReadNodeCy.getElementById(lastReadNodeId)); } catch (_) {}
    }
    // 2026-08-16 — the central (just-tapped) node on the MAIN canvas gets a
    // thick WHITE border ("you are here"); only the successor is amber, so the
    // white central vs amber next reads as a clear non-hue (colour + luminance)
    // distinction. Breadcrumb trail chips (youCy/buddyCy) keep the original
    // subtle 2px grey so the small chips don't get heavy.
    const central = instanceCy === cy;
    // 2026-08-27 — remember where we came FROM. Only on the main canvas, and
    // only on a real change: re-marking the same node must not push it into its
    // own history.
    if (central && lastReadNodeCy === cy && lastReadNodeId &&
        lastReadNodeId !== cytoNode.id()) {
      clearPrevVisuals();              // BEFORE the id moves on — it needs it
      prevReadNodeId = lastReadNodeId;
    }
    lastReadNodeId = cytoNode.id();
    lastReadNodeCy = instanceCy;
    if (central) {
      // 2026-08-21 — the white mark is now stamped by renderMarks(), which also
      // knows about the partner's blue one. Arriving on a node the partner is
      // already on means WHITE arrived last, so white takes the outer ring
      // (§1.2 case B, "I went to them").
      if (bnNodeId && bnNodeId === cytoNode.id()) bnOuter = 'white';
      renderMarks();
    } else {
      cytoNode.style({ 'border-width': 2, 'border-color': '#cccccc', 'border-opacity': 1 });
    }
  }

  // ══ Blue Node (blue_node_spec.md) ═══════════════════════════════════════
  //
  // TWO INDEPENDENT MARKS, never a combined "agreed" state (§1.2.1). The local
  // user's white mark and the partner's blue mark are tracked separately and
  // rendered by ONE function that reads both. Agreement is emergent: when the
  // two land on the same node it wears two rings, and when either party moves
  // its own mark moves with it — nothing to assemble, nothing to tear down.
  //
  // renderMarks() is a pure function of that state, so it is safe to call after
  // every navigation (§5) — the same inputs always give the same result. The
  // 2026-08-20 pane/anchor runaway is what happens when a re-asserted thing is
  // not idempotent.
  let bnNodeId  = null;   // node carrying the partner's mark
  let bnOuter   = null;   // 'blue' | 'white' — which ring is OUTER when both coincide
  let bnGone    = false;  // partner left: dim, do not remove (§2)
  let prevReadNodeId = null;   // the node selected before the current one
  // --- Explore sessions (editing_spec.md) --------------------------------
  // 'none' | 'offered' (we asked) | 'invited' (they asked) | 'active'

  // 2026-08-27 — the GN STACK (corner_controls_plan.md step 4b/5). The BNs you
  // actually CLICKED: a record of your own choices, not of your partner's
  // wanderings. Their trail is already browsable in the remote breadcrumb strip
  // and does not need a second, worse copy here.
  //
  // It CYCLES rather than pops — a record must survive being visited, unlike
  // the back stack, where consuming the entry is the point.
  const GN_CAP  = 3;
  const gnStack = [];

  // 2026-08-27 — the BN STACK. Reopened at the user's request after being
  // deferred: their argument is that it makes BN and PN behave SYMMETRICALLY,
  // which helps understanding and may simplify both, and is quasi-symmetrical
  // with GN too. The symptom that reopened it is the argument making itself —
  // once you have jumped, the button names the node you are standing on and
  // there is nowhere further to go.
  //
  // A CURSOR, not a rotation. The stack is newest-first and the halo always
  // tracks bnStack[0] — where your partner IS — while the cursor is where your
  // browsing has got to. Rotating the array would make "their current position"
  // wander, and that is the one thing the BN must never lie about.
  //
  // Any move by your partner resets the cursor to 0. They moved; that is news,
  // and it outranks a tour of where they have been.
  const BN_CAP  = 3;
  const bnStack = [];
  let   bnCursor = 0;

  // 2026-08-29 — REMOTE VIEW, slice 1 of remote_view_spec.md. Received and
  // stored; nothing is drawn from it yet. Their STRUCTURAL view only — what
  // arrives is expand(their current node), never anything they merged from us,
  // or the union would grow every time it crossed the wire.
  // 2026-08-29 — held as a SET and consulted LIVE. Their view is no longer
  // merged wholesale: a node of theirs lights blue only if it is ALREADY in your
  // view, so consulting this costs nothing and moves nothing.
  let remoteViewIds   = new Set();
  let remoteCurrentId = null;   // the node they are on
  let remotePrevId    = null;   // the node they came from

  // 2026-08-29 — slice 2a. The merged snapshot of their view, and YOUR OWN set
  // recorded separately, because once merging exists the two can no longer be
  // read off what is on screen (remote_view_spec.md §4).
  const mergedRemoteIds = new Set();
  let   localViewIds    = new Set();
  // Nodes on a revealed shortest path. Declared HERE, with the other view sets,
  // rather than beside findBridge — applyMergedView reads it, and a const
  // declared further down would be a temporal-dead-zone throw waiting for the
  // first caller that runs early enough.
  const bridgeIds       = new Set();
  // id -> outer-ring opacity along a revealed route. Consulted by
  // renderMembership rather than painted directly: that pass repaints every
  // visible node on every change, so anything painted outside it is overwritten
  // on the next navigation.
  const routeRamp       = new Map();
  // 2026-08-29 — raised 3 -> 5. The route is now shown INSTEAD of your view
  // rather than added to it, so a longer chain costs nothing: five nodes alone
  // on the canvas is still a simpler picture than any ordinary cluster view.
  const BRIDGE_MAX      = 5;      // intermediate nodes; beyond this there is no route to show
  let   routeActive     = false;

  // Snapshot what is yours, THEN reveal what is theirs. The order is the whole
  // correctness of it: a navigation hides everything and shows its own expand
  // set, so at this moment "visible" means exactly "mine" — and after the merged
  // nodes are shown it never does again.
  function applyMergedView() {
    localViewIds = new Set(cy.nodes(':visible').map(n => n.id()));
    if (!mergedRemoteIds.size) return;
    mergedRemoteIds.forEach(id => {
      const n = cy.getElementById(id);
      if (n.length) n.show();
    });
    // Bridge nodes are LOCAL — they are on your screen, so they wear amber like
    // everything else and are re-shown with the rest of your view.
    bridgeIds.forEach(id => {
      const n = cy.getElementById(id);
      if (n.length) n.show();
    });
    // 2026-08-30 — NO blanket edge reveal. This showed every edge whose endpoints
    // both happened to be visible, which is NOT the rule the expands use:
    // expandToNode shows the closed neighbourhood of the CENTRE, so edges between
    // two of its neighbours stay hidden. The looser rule here put onward and
    // backward edges on intermediate nodes — real relationships that say nothing
    // about the view you are in, and clutter exactly where the route is trying to
    // be legible.
    //
    // Whatever needs an edge now shows its own: the route view reveals its path
    // edges, updateNextStep reveals the single step it draws.
  }

  // 2026-08-29 — SIMPLIFIED, at the user's judgement that the full union is more
  // than a reader can hold. Their whole view is no longer pulled across; only
  // their CURRENT node is, and only if it is not already yours.
  //
  // Everything else they are looking at still shows — but only where it overlaps
  // what you are already looking at, and that overlap is painted live by
  // renderMembership without adding a node or moving one. So the picture answers
  // "which of these are we both seeing?" rather than "what is everything either
  // of us can see?", which is the question a person can actually hold.
  //
  // The button therefore adds at most ONE node. That is also why the layout-churn
  // argument no longer applies to the overlap: recolouring a halo moves nothing.
  // 2026-08-29 — placeImportedNodes is GONE. It existed to park a structurally
  // disconnected node just outside your content, because dropping it into an
  // existing view left the layout free to pack it against the window edge. The
  // route view replaced that case entirely: nothing is ever added to a view any
  // more, the view is replaced by the route, and every node in a route is
  // connected to the next. Its .imported-mark class is still cleared on exit in
  // case an older session left one behind.

  // 2026-08-29 — the shortest path from where you are to where they are.
  //
  // Entirely local: the whole corpus is resident, so this is a Dijkstra in
  // memory — no query, and nothing asked of the partner, which is the principle
  // that these controls never touch remote structure.
  //
  // HUBS EXCLUDED — root, the Entry nodes, and __root_edge__. They connect
  // broadly, so paths would route up through the hierarchy and back down, and if
  // everything is four hops from everything by way of the root then the answer
  // carries no information. Excluding them forces the path through the
  // meaningful channel: shared clusters, which is what the corpus's 1,640
  // CLUSTER_REL edges are.
  function findBridge(fromNode, toNode) {
    if (!fromNode || !fromNode.length || !toNode || !toNode.length) return null;
    try {
      // 2026-08-29 — GATEWAYS excluded too. The user found routes "commoning out
      // on the gateways, which leaves a lot unsaid", and that is exactly right:
      // a gateway carries up to 48 CONTAINS_CLUSTER edges, so it is as much a hub
      // as the root. A route through one says only "these are both in the
      // corpus". Excluded as INTERMEDIATES; still reachable as an endpoint.
      const hubs = cy.nodes().filter(n => {
        const ty = n.data('type');
        return ty === 'root' || ty === 'Entry' || (ty === 'TextNode' && n.data('gateway'));
      });
      // Never exclude the two ENDS, whatever they are. Dijkstra needs its root
      // in the collection, and the partner may legitimately be standing on an
      // Entry node — excluding it would fail every route to them.
      const drop = hubs.difference(fromNode).difference(toNode);
      const searchable = cy.elements()
        .difference(drop)
        .difference(drop.connectedEdges())
        .difference(cy.edges('[type="__root_edge__"]'));
      // 2026-08-31 — A CANONICAL shortest path, so both of you compute the SAME
      // one. The user found that Analytical→Dance and Dance→Analytical returned
      // different node sequences of equal length, which quietly breaks the whole
      // convergence idea: two people following their own arrows walk different
      // corridors and never meet.
      //
      // The cause is that dijkstra's pathTo reconstructs through a predecessor
      // tree rooted at the SOURCE, and with ties the tree from A differs from the
      // one from B. Both answers are correct; they are just not the same answer.
      //
      // Two things make it symmetric. Distances are run from the endpoint with
      // the smaller url — so both clients solve the identical problem regardless
      // of who is asking — and ties are broken by url, which is order-independent
      // and therefore immune to the two graphs having been built up differently.
      const a = fromNode.id() <= toNode.id() ? fromNode : toNode;
      const b = fromNode.id() <= toNode.id() ? toNode   : fromNode;
      const dj = searchable.dijkstra({ root: a, directed: false });
      const total = dj.distanceTo(b);
      if (!isFinite(total) || total <= 0) return null;      // unreachable without hubs
      if (total - 1 > BRIDGE_MAX) {
        console.log('[bridge] nearest route is', total - 1, 'nodes — beyond the cap of', BRIDGE_MAX);
        return null;
      }

      // Walk back from b to a, always stepping to a neighbour one closer to a,
      // and among those choosing the smallest url. Deterministic, and identical
      // on both machines.
      const seq = [b];
      let cur = b;
      for (let step = total; step > 0; step--) {
        const d = dj.distanceTo(cur);
        let pick = null;
        cur.openNeighborhood().nodes().forEach(nb => {
          if (!searchable.contains(nb)) return;
          if (dj.distanceTo(nb) !== d - 1) return;
          if (!pick || nb.id() < pick.id()) pick = nb;
        });
        if (!pick) return null;                             // should not happen
        seq.push(pick);
        cur = pick;
      }
      seq.reverse();                                        // now a ... b

      // Hand it back in the direction the CALLER travels.
      const nodes = (seq[0].id() === fromNode.id()) ? seq : seq.slice().reverse();
      const edges = [];
      for (let i = 0; i < nodes.length - 1; i++) {
        const e = nodes[i].edgesWith(nodes[i + 1]).first();
        if (!e || !e.length) return null;
        edges.push(e);
      }
      return { nodes, edges };
    } catch (err) {
      console.warn('[bridge] failed:', err && err.message);
      return null;
    }
  }

  // 2026-08-29 — THE NEXT STEP. Recomputed whenever either of you moves, and
  // drawn as a dotted blue arrow from where you are to the first node on the way
  // to your partner.
  //
  // The whole route was too much to read; one step is not. And it costs almost
  // nothing on screen, because the first hop from your current node is a DIRECT
  // NEIGHBOUR — usually already visible, so the arrow points at something you can
  // already tap and no new node appears at all.
  //
  // Follow it and it recomputes from where you land. If your partner is doing the
  // same, the two of you close on each other without either having to know where
  // the other is going.
  let stepEdgeId = null, stepNodeId = null, hopDistance = null;
  // 2026-08-29 — where they are IN THE WORK, when that is a meaningful thing to
  // say: same work, and a route that never leaves it. Within a work the route
  // runs along CHILD, which IS the seq order, so the hop count already equals the
  // gap — what it cannot say is which SIDE of you they are on, and that is the
  // whole difference. Four verses forward is an invitation; four verses back is
  // asking you to un-read something.
  let remoteSeq = null, remoteAhead = false;

  function clearNextStep() {
    hopDistance = null; remoteSeq = null; remoteAhead = false;
    if (stepEdgeId) {
      const e = cy.getElementById(stepEdgeId);
      if (e.length) {
        e.removeClass('route-step route-back');
        e.removeStyle('target-arrow-shape source-arrow-shape');
      }
    }
    stepEdgeId = null; stepNodeId = null;
  }

  function updateNextStep() {
    clearNextStep();
    if (routeActive) return;                 // the full route is already on screen
    if (!remoteCurrentId || !pairingState || !pairingState.active) return;
    const from = (lastReadNodeId && lastReadNodeCy === cy) ? cy.getElementById(lastReadNodeId) : null;
    const to   = cy.getElementById(remoteCurrentId);
    if (!from || !from.length || !to.length) return;
    if (from.id() === to.id()) return;        // you are there — the Snap ring says so

    const path = findBridge(from, to);
    if (!path) return;
    const nodes = path.nodes;
    if (nodes.length < 2) return;
    const next = nodes[1];

    // Adjacent by construction, so a REAL edge always exists — nothing synthetic
    // is drawn, and the arrow is the corpus's own relationship, marked.
    hopDistance = nodes.length - 1;   // the count stands whether or not an arrow is drawn

    // Their position in the work, computed BEFORE any early return: the readout
    // is wanted even when the arrow is not, and it is the countdown that makes
    // waiting for someone legible.
    const work = from.data('source_text');
    const inWork = !!work && to.data('source_text') === work &&
                   nodes.every(nd => nd.data('source_text') === work);
    if (inWork) {
      const mySeq = from.data('seq'), theirSeq = to.data('seq');
      if (typeof mySeq === 'number' && typeof theirSeq === 'number') {
        remoteSeq = theirSeq; remoteAhead = theirSeq > mySeq;
      }
    }

    // 2026-08-29 — DRAW NOTHING WHEN THE OVERLAP ALREADY SAYS IT.
    //
    // In a TextNode view your linked Clusters are on screen, so when you share a
    // cluster with your partner — which is 80% of pairs, at two hops — that
    // cluster is ALREADY visible on both screens wearing a blue ring. The route
    // system would be pointing at something the halos have already answered.
    //
    // Worse than redundant: at two hops EVERY shared cluster is an equally short
    // way to them, so an arrow picks one arbitrarily and implies it is the way.
    // Saying nothing is more honest — tap any blue node.
    //
    // The test is on the node itself rather than on the distance, so it adjusts
    // to the view: a Cluster view does not show one-hop neighbours, and there the
    // arrow is still needed at the same distance.
    if (next.visible() && remoteViewIds.has(next.id())) return;

    const link = path.edges[0];
    if (!link || !link.length) return;

    if (!next.visible()) next.show();
    link.show().addClass('route-step');

    // THE HEAD GOES ON THE NODE YOU SHOULD CLICK. An edge's source and target
    // come from the database and are arbitrary with respect to the journey, so
    // the end to mark is worked out here: whichever end IS the next step.
    const headAtTarget = link.target().id() === next.id();
    const head = (remoteSeq !== null && !remoteAhead) ? 'triangle-tee' : 'triangle';
    link.style({
      'target-arrow-shape': headAtTarget ? head : 'none',
      'source-arrow-shape': headAtTarget ? 'none' : head,
    });

    stepEdgeId = link.id();
    stepNodeId = next.id();

    // A step BACKWARDS down the reading spine is a different act from a step
    // onward, so it is drawn differently — an invitation to return, not to
    // continue. Only ever a probably: they may not be "behind" at all, just
    // elsewhere in the text. So it flags, and never forbids.
    if (remoteSeq !== null && !remoteAhead) link.addClass('route-back');
  }

  // 2026-08-29 — THE ROUTE VIEW. Pressing Remote replaces your view with just
  // the chain of nodes from where you are to where your partner is.
  //
  // Adding their node to your existing view produced a graph too complicated to
  // read — the user's judgement twice over, and the second time the bridge made
  // it worse rather than better, because a path drawn THROUGH a full cluster
  // view is one more thing on top rather than an explanation.
  //
  // Shown ALONE it is an explanation: five nodes and the edges between them,
  // answering "how do I get from here to there" and nothing else. Your ordinary
  // view comes back with the Local control, which is the existing Back — the
  // route is an ordinary view change, so saveState already covers it.
  function showRouteToPartner() {
    if (!remoteCurrentId) return;
    const target = cy.getElementById(remoteCurrentId);
    if (!target.length) return;
    const from = (lastReadNodeId && lastReadNodeCy === cy) ? cy.getElementById(lastReadNodeId) : null;
    if (!from || !from.length) {
      console.log('[route] nowhere to route FROM — select a node first');
      return;
    }
    if (from.id() === remoteCurrentId) {
      console.log('[route] you are already on their node');
      return;
    }

    saveState();                      // Local/Back restores your view
    const path = findBridge(from, target);
    mergedRemoteIds.clear();
    bridgeIds.clear();
    routeRamp.clear();
    cy.elements().hide();

    if (path) {
      // findBridge now returns { nodes, edges } as plain arrays IN TRAVEL ORDER,
      // which is what makes the arrow direction and the ramp straightforward —
      // a cytoscape collection has no inherent order to read them from.
      path.nodes.forEach(pn => pn.show());
      path.edges.forEach(e => e.show().addClass('bridge-edge'));
      path.nodes.forEach(pn => { if (pn.id() !== from.id()) bridgeIds.add(pn.id()); });

      // EVERY hop gets an arrowhead, pointing the way to them. A dijkstra path
      // comes back in walk order — node, edge, node, edge, … — so the node
      // FOLLOWING an edge is the direction of travel across it, whatever the
      // edge's own orientation in the database happens to be.
      path.edges.forEach((e, i) => {
        const onward = path.nodes[i + 1];
        const headAtTarget = e.target().id() === onward.id();
        e.style({
          'target-arrow-shape': headAtTarget ? 'triangle' : 'none',
          'source-arrow-shape': headAtTarget ? 'none' : 'triangle',
        });
      });
      // The shadow brightens toward them: RING_ROUTE_MIN at the node you are
      // leaving, one even step per hop, reaching the ordinary remote strength at
      // the far end. The ENDPOINTS still win — your centre is local, theirs is
      // their centre — so the ramp only really paints what lies between.
      const ns = path.nodes, hops = ns.length - 1;
      if (hops > 0) {
        const step = (RING_REMOTE - RING_ROUTE_MIN) / hops;
        ns.forEach((pn, i) => routeRamp.set(pn.id(), RING_ROUTE_MIN + i * step));
      }
      console.log('[route] showing', path.nodes.length, 'nodes,', path.nodes.length - 1, 'hops');
    } else {
      // No route within the cap. Show the two ends anyway and let the absence of
      // a line between them say it — that is a fact about the corpus, and more
      // useful than refusing to do anything.
      from.show();
      target.show();
      console.log('[route] no near route — showing both ends, unconnected');
    }

    mergedRemoteIds.add(remoteCurrentId);
    routeActive  = true;
    ROUTE_VIEW_ACTIVE = true;
    localViewIds = new Set(cy.nodes(':visible').map(n => n.id()));
    runLayout(cy, from);
  }

  // The route is transient: it must not be re-shown after the view it replaced
  // comes back, which is what applyMergedView would otherwise do on every
  // navigation. Emptying the sets is what stops that.
  function exitRouteView() {
    if (!routeActive) return;
    routeActive = false;
    ROUTE_VIEW_ACTIVE = false;
    clearNextStep();
    cy.edges('.bridge-edge')
      .removeStyle('target-arrow-shape source-arrow-shape')
      .removeClass('bridge-edge');
    cy.nodes('.imported-mark').removeClass('imported-mark');
    mergedRemoteIds.clear();
    bridgeIds.clear();
    routeRamp.clear();
  }

  // The ✕ leaves the route, exactly as the Local control does. Kept as a second
  // way out because Local also unwinds your navigation history, and someone who
  // only wants their view back should not have to think about which.
  function clearMergedView() {
    if (!routeActive) return;
    if (!restoreState()) exitRouteView();
    console.log('[route] left');
  }

  function receiveRemoteView(data) {
    if (!data) return;
    remoteViewIds   = new Set(Array.isArray(data.ids) ? data.ids : []);
    remoteCurrentId = data.url || null;
    remotePrevId    = data.previous || null;
    // Resolvable HERE, not merely received: an id that names nothing in this
    // graph is useless later, and counting now is what makes a mismatch visible
    // while it is still cheap to explain.
    let known = 0;
    remoteViewIds.forEach(id => { if (cy.getElementById(id).length) known++; });
    console.log('[remote-view] received', remoteViewIds.size, 'ids,',
                known, 'resolvable | current=', remoteCurrentId, '| prev=', remotePrevId);
    renderMarks();     // the overlap re-lights immediately — nothing moves
    updateNextStep();  // they moved: the way to them changed
  }

  function pushBn(id) {
    const i = bnStack.indexOf(id);
    if (i !== -1) bnStack.splice(i, 1);        // revisiting moves it to the top
    bnStack.unshift(id);
    while (bnStack.length > BN_CAP) bnStack.pop();
    bnCursor = 0;                              // their move resets your browsing
  }

  // The ONE place a GN is minted: a click on the LIVE BN. That is what makes
  // this cheap — your marker lands on their screen on the node they are
  // standing on, so both sides record the same moment with no protocol at all.
  // A click on a stale remote breadcrumb chip navigates but mints NOTHING:
  // there is no convergence to record, and a green mark for a node your partner
  // has already left would be a fiction.
  function pushGn(id) {
    const i = gnStack.indexOf(id);
    if (i !== -1) gnStack.splice(i, 1);      // revisiting moves it to the top
    gnStack.unshift(id);
    while (gnStack.length > GN_CAP) gnStack.pop();
    updateGnBtn();
  }
  let snapNodeId    = null;   // node currently carrying BOTH marks, or null
  // Did WE reveal this node, or was it already part of the user's view? Only a
  // node we revealed may be hidden again when the BN moves on — hiding one the
  // user had navigated to would delete part of their own view.
  let bnWasRevealed = false;
  // Edges WE revealed, so retiring can put exactly those back. Same rule as
  // the node: never hide an edge the view itself had shown.
  let bnShownEdges = null;
  // Types the design draws at opacity 0 on purpose — structural links that
  // exist for derivation and layout, not for reading. edge.bn-edge sits LATER
  // in the stylesheet than their rules, so for equal specificity it wins and
  // marking one would override that zero, drawing a line the graph is meant
  // never to show.
  const BN_EDGE_SKIP = new Set(['CONTAINS_CLUSTER', '__root_edge__']);
  // 2026-08-22 — the high-level navigation views. There the graph is a few
  // large hub nodes spread wide, and a BN sized to whatever peer happens to be
  // on screen, dropped at a fraction of the extent, lands at a scale that
  // makes no sense. Suppress it on the main canvas entirely; the breadcrumb
  // trail still carries the partner's position, so nothing is lost.
  //
  // The test is which node is CENTRED, not which are on screen. Those are
  // very different: selecting a Family leaves Conversations sitting in the
  // view, and an on-screen test wrongly suppressed the whole Family level.
  //
  // lastParentNode is the right signal of the three available. activeNodeId is
  // nulled by restoreState, and lastReadNodeId is never re-set by it — both go
  // wrong on Back, the navigation most likely to return you to the top, which
  // is exactly when this must be right. lastParentNode is set by every expand
  // AND restored from the saved state on Back.
  const BN_SUPPRESS_HUBS = new Set(['Settling', 'Gateways', 'Conversations']);
  function bnViewSuppressed() {
    const centre = lastParentNode;
    if (!centre || !centre.length) return true;     // boot, and the root view
    const type = centre.data('type');
    if (type === 'root') return true;
    return type === 'Entry' && BN_SUPPRESS_HUBS.has(centre.data('name'));
  }

  // Put the BN out of sight WITHOUT forgetting it — bnNodeId and bnOuter
  // survive, so navigating down to an ordinary view brings it straight back
  // via the re-assert. Distinct from retireBlueNode, which forgets.
  function hideBlueVisualsForView() {
    clearBlueEdges();
    if (!bnNodeId) return;
    const n = cy.getElementById(bnNodeId);
    if (!n.length) return;
    if (isExploreAnchor(bnNodeId)) {
      // Green is NOT suppressed at the top-level views (§10) — it is the way
      // back. So leave the node alone and let renderMarks repaint it green.
      gnWasRevealed = gnWasRevealed || bnWasRevealed;
    } else {
      clearMarksFrom(n);
      const isLocalCentral = (lastReadNodeId === bnNodeId && lastReadNodeCy === cy);
      n.removeStyle('opacity');      // unconditional: it may survive on screen
      if (bnWasRevealed && !isLocalCentral) { n.removeStyle(BN_SIZE_KEYS); n.hide(); }
    }
    bnWasRevealed = false;
    renderMarks();          // restore the local white mark clearMarksFrom stripped
  }

  // 2026-08-25 — the local mark is AMBER, not white: the same #7f6d00 as
  // #cy-you, .card.local .card-head and .hi-bread. That makes the three marks
  // read as one scheme — local amber, remote blue, agreed green — and green
  // then sits between the two it is made of.
  //
  // Named for its ROLE rather than its colour, because "MARK_WHITE = amber"
  // is exactly the sort of stale name that misleads a future reader.
  //
// MARK_LOCAL / MARK_SUCCESSOR are declared at module scope — see there.
  const MARK_BLUE  = '#4a9bff';
  // §5 — the agreed node's ring, DERIVED from the two breadcrumb colours rather
  // than picked: hue 134° sits midway between local gold (51°) and remote navy
  // (216°). Agreed is made from local and remote, and now says so.
  //
  // Mixing the two literally does NOT work — averaging or adding them lands on
  // olive at hue 68-69°, barely 17° from the gold and 1.4:1 from it in
  // luminance. Additive yellow + blue gives grey-olive on a screen; the pigment
  // intuition does not transfer. Only the hue midpoint gives an actual green.
  //
  // 6.8:1 against the canvas, 1.7:1 from the gold ([[user-colour-vision]] —
  // never hue alone, so the luminance gap matters).
  // 2026-08-30 — A THREE-STEP LADDER, hue and luminance progressing together.
  //
  //   thin blue      #4a9bff  hue 213  contrast  6.9   they see it
  //   fat turquoise  #16CAB8  hue 174  contrast  9.5   their centre
  //   green          #50E272  hue 134  contrast 11.7   you are both here
  //
  // The user's turquoise: literally the hue midpoint of the blue and the green,
  // so the colour moves along the same axis as the meaning — awareness, focus,
  // convergence.
  //
  // Green was RAISED to keep the ladder monotonic. At #1bbb40 it was contrast
  // 7.7, only 1.1x above the blue: for a reading that leans on luminance rather
  // than hue those two were nearly the same, and a turquoise between them had
  // nowhere to sit. Its hue is untouched — 134 is still the midpoint of the
  // local gold and the remote navy, which is where it came from.
  //
  // The culmination should also be the brightest thing, and it now is. Before
  // this the rare, meaningful state was dimmer than the common one.
  const MARK_TURQ  = '#16CAB8';
  const MARK_GREEN = '#50E272';
  let   gnWasRevealed = false;

  function clearMarksFrom(node) {
    if (!node || !node.length) return;
    try { node.stop(true); } catch (_) {}   // cancel a pulse still in flight
    node.removeStyle('border-width border-color border-opacity border-position ' +
                     'outline-width outline-color outline-opacity outline-offset ' +
                     'background-fill background-gradient-stop-colors ' +
                     'background-gradient-stop-positions');
  }

  // The RIM glows, not the core. A radial gradient is the obvious way to make
  // a node conspicuous, but the LABEL sits in the middle — a bright centre
  // fights it for contrast, on nodes whose labels are already tight. Holding
  // the node's own colour across the middle and running it out to a blue rim
  // keeps the text on its normal background and reinforces the halo instead
  // of competing with it.
  //
  // THE STOP POSITIONS ARE NOT INTUITIVE. Cytoscape builds a node's radial
  // gradient as createRadialGradient(cx, cy, 0, cx, cy, max(paddedWidth,
  // paddedHeight)) — the radius is the node's FULL long dimension, not half
  // of it. So the node's own edge sits at 50% along the gradient, and
  // everything from 50% to 100% is painted outside the shape where it can
  // never be seen. A stop at 100% therefore does nothing at all, which is
  // exactly how the first attempt failed: it looked like the property was
  // unsupported when in fact the blue was landing off the node.
  //
  // Hence blue by 50%. On a wide node the short axis reaches only
  // (height/2)/width along the radius, so the glow lands on the long-axis
  // ends and the corners rather than evenly all round — inherent to putting
  // a circular gradient on a rectangle, and acceptable: it reads as the node
  // being lit from its edges.
  function applyBlueFill(node) {
    const base = bnBaseColour(node);
    node.style({
      'background-fill': 'radial-gradient',
      'background-gradient-stop-colors': base + ' ' + base + ' ' + MARK_BLUE,
      'background-gradient-stop-positions': '0% 30% 50%',
    });
  }

  // The gradient must start from what the node ACTUALLY renders as, which is
  // not data('colour'). Several types set background-color literally in the
  // stylesheet and never touch that data field: gateway TextNodes are white
  // with black text and carry colour:null in the DB, so reading the data field
  // gave the grey fallback and painted a dark core under black text —
  // unreadable, and the opposite of the node's real appearance. The root node,
  // the Gateways square and the snake view's inline fills are all the same.
  //
  // The result is then normalised to a SPACE-FREE hex string. Cytoscape splits
  // multi-value properties on whitespace, so an "rgb(255, 255, 255)" returned
  // by the style getter would be torn into three broken tokens.
  function bnBaseColour(node) {
    // In INK MODE every body is black, so the rendered background no longer
    // identifies anything — the label does. Without this the three corner
    // controls would all come out black and the blue radial fill would have no
    // base to grow from. Falls back to the label colour for the types that
    // carry no stored colour (gateways, the Gateways square, the root).
    const raw = INK_MODE
      ? (node.data('colour') || node.style('color'))
      : (node.style('background-color') || node.data('colour'));
    const hex = v => '#' + v.map(n =>
      Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('');
    if (Array.isArray(raw)) return hex(raw.slice(0, 3));
    if (typeof raw === 'string') {
      const m = raw.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
      if (m) return hex([+m[1], +m[2], +m[3]]);
      const s = raw.replace(/\s+/g, '');
      if (s) return s;
    }
    return '#666666';
  }

  // Arrival pulse. The static marks say WHERE the partner is; nothing said
  // WHEN they moved — which is why an arrival on a node already on screen was
  // so easy to miss: it simply gained a thin ring, with no perceptible moment
  // of change. Motion is detected pre-attentively and does not depend on
  // telling two blues apart, so it carries where a colour cue would not.
  //
  // The RING pulses, never the body: an outline draws entirely outside the
  // shape, so the label is untouched throughout.
  //
  // Rest values are READ, not assumed — solo and Snap use different widths,
  // and hardcoding either would leave the other wrong when it settles.
  // 6 cycles at 560ms each ~= 3.4s. Doubled from 3 on 2026-08-22: the rhythm
  // was right, only the duration was short. Extended by adding CYCLES rather
  // than slowing each one, so the beat the user approved is unchanged.
  function pulseBlueNode(node, cycles = 6) {
    if (!node || !node.length) return;
    try { node.stop(true); } catch (_) {}
    const restW = node.numericStyle('outline-width');
    const restO = node.numericStyle('outline-opacity');
    if (!restW) return;                        // nothing drawn to pulse
    let done = 0;
    const settle  = () => node.style({ 'outline-width': restW, 'outline-opacity': restO });
    const outward = () => {
      if (done++ >= cycles) { settle(); return; }
      node.animate({
        style: { 'outline-width': restW * 3, 'outline-opacity': Math.max(0.05, restO * 0.2) },
        duration: 300, complete: inward,
      });
    };
    const inward = () => node.animate({
      style: { 'outline-width': restW, 'outline-opacity': restO },
      duration: 260, complete: outward,
    });
    outward();
  }

  // THE RULE (§1.2): the OUTER ring is whoever arrived last. Rings accrete
  // outward, like tree rings. Whichever mark belongs inside is drawn as the
  // BORDER, whichever outside as the OUTLINE — the pairing is not fixed.
  // An outline draws entirely outside the shape, so it never eats the node's
  // interior the way a border does (which is what nibbles tight labels).
  // 2026-08-29 — AMBER IS NOT A CATEGORY, IT IS THE GROUND. Everything on your
  // screen is your view, so every visible node wears amber; blue is an
  // ANNOTATION on top of it, saying "and your partner is looking at this too".
  //
  // The user's correction, and it is better than the model it replaces. Their
  // node, once fetched onto your graph, IS yours — it simply arrived by
  // computation rather than by navigation. There was never a third kind of node,
  // only a leftover from the design where whole views were merged: with the
  // overlap model, nothing on your screen is non-local by definition.
  //
  // It also dissolves a problem rather than solving one — bridge nodes on a
  // computed path need no state of their own, because they are local like
  // everything else that is here.
  //
  // Ring geometry is unchanged and deliberately so: amber occupies [0,W] beyond
  // the body whether it is drawn as the outline (alone) or the border (with blue
  // outside it), so gaining a blue ring does not make the amber one move.
  //
  // Painted INLINE in one pass rather than by classes. The class argument was
  // that clearMarksFrom strips inline styles, which is true but only matters if
  // membership is painted somewhere other than here. This function owns every
  // visible node and runs on every change, so a stripped style is restored
  // immediately — and a class scheme would have needed a rule for every
  // local-tier x remote-tier combination.
  // 2026-08-30 — prevId and isGreen parameters dropped: predecessors stopped
  // being signalled, and the recorded convergence stopped painting a ring, so
  // both were ways of skipping work that no longer exists.
  function renderMembership(centralNode) {
    const centralId = (centralNode && centralNode.length) ? centralNode.id() : null;
    // 2026-08-30 — NO PARTNER, NO BLUE. Every remote signal is derived from
    // whether the connection is live, so a departure cancels the green snap and
    // the fat centre wherever it came from — three separate sites clear
    // pairingState.active and only two of them call markBuddyGone, so testing
    // the state here covers the paths a per-site fix would miss.
    //
    // This supersedes the old "dim, never remove" rule (spec §2). That was right
    // when blue was an ANCHOR you might still want to return to; it is now a LIVE
    // POSITION, and a live position for someone who has gone is simply false.
    const remoteLive = !!(pairingState && pairingState.active) && !bnGone;
    const rCur  = remoteLive ? remoteCurrentId : null;
    const rPrev = remoteLive ? remotePrevId    : null;
    const dim = 1;

    // 2026-08-31 — the tier and width helpers are gone with the colour scheme.
    // Opacity is now chosen inline from three named constants and width from
    // one, so there is nothing left to look up.
    cy.batch(() => {
      cy.nodes(':visible').forEach(n => {
        const id  = n.id();
        const isR = remoteLive &&
                    (remoteViewIds.has(id) || mergedRemoteIds.has(id) || id === rCur);
        const ramp = routeRamp.get(id);   // undefined unless a route is showing

        // 2026-08-31 — YOUR centre thickens the INNER ring, theirs thickens the
        // OUTER. The vocabulary is symmetric: whichever ring grows tells you
        // whose focus the node is, and neither needs a colour to say it.
        //
        // This puts a marker back on your own centre, which the achromatic move
        // had removed on the argument that you had just clicked it. That
        // argument held for a coloured marker, which would have been loud; a
        // half-pixel of extra width costs nothing and answers the glance the
        // Local control otherwise has to answer in words.
        const isSnap = (id === centralId && id === rCur);
        const wIn = isSnap             ? HALO_THIN * SNAP_WIDTH_MUL
                  : (id === centralId) ? HALO_THIN * SEL_MUL_IN
                  : HALO_THIN;

        // Local only, and not on a revealed route: ONE ring. Drawn as the
        // OUTLINE so it occupies the same band the inner ring would, which means
        // a node gaining an outer ring does not make its inner one move.
        if (!isR && ramp === undefined) {
          n.style({
            'border-width': 0,
            'outline-width': wIn,
            'outline-color': MARK_RING,
            'outline-opacity': RING_LOCAL,
            'outline-offset': 0,
          });
          return;
        }

        const outerOp = isSnap ? RING_SNAP
                      : (ramp !== undefined) ? ramp
                      : RING_REMOTE;
        // Their centre widens the OUTER ring; a snap widens both.
        const wOut = isSnap        ? HALO_THIN * SNAP_WIDTH_MUL
                   : (id === rCur) ? HALO_THIN * SEL_WIDTH_MUL
                   : HALO_THIN;

        // Two bands: yours inside, theirs outside.
        //
        // 2026-09-01 — outline-width is wOut, NOT wIn + wOut.
        //
        // The previous line assumed the outline runs the whole way out from the
        // BODY with the border painted over its inner wIn, so that the padding
        // was hidden. Measured, it is not: with border-position 'outside' the
        // outline begins at the border's OUTER edge, so the two are laid end to
        // end and every pixel of that padding became extra WHITE. On your own
        // centre that made the outer ring 4.0px where the design says 0.8 — five
        // times too wide, and wider than the 3.2px inner ring it is supposed to
        // sit against, which inverted the whole signal.
        //
        // The measurement, from a node's bounding box: excess over the body came
        // to border + outline, not max(border, outline). If that ever changes,
        // this is the number to re-derive — do not reason about it from the
        // property names.
        n.style({
          'border-width': wIn, 'border-position': 'outside',
          'border-color': MARK_RING, 'border-opacity': RING_LOCAL,
          'outline-width': wOut, 'outline-color': MARK_RING,
          'outline-opacity': outerOp, 'outline-offset': 0,
        });
      });
    });
  }

  function renderMarks() {
    // Central node: white, unless the BN shares it (handled below).
    const centralNode = (lastReadNodeId && lastReadNodeCy === cy)
      ? cy.getElementById(lastReadNodeId) : null;
    const bn = (bnNodeId && !bnViewSuppressed()) ? cy.getElementById(bnNodeId) : null;
    const together = !!(centralNode && bn && centralNode.length && bn.length &&
                        centralNode.id() === bn.id());

    // §2 — the Snap IS the trigger for Explore, and it is already computed
    // here as an emergent property of two independent marks. Publishing it
    // rather than recomputing keeps one definition of "we are both here", and
    // it decomposes by itself the moment either user navigates away.
    const prevSnap = snapNodeId;
    snapNodeId = together ? bn.id() : null;
    // 2026-08-28 — snapNodeId is still PUBLISHED (it is the definition of "we
    // are both here" and is cheap), but nothing acts on the transition any
    // more. The offer that used to lapse here no longer exists.

    // §5 — the agreed node wears ONE green ring, and it replaces whatever else
    // would have been drawn there. Two rings mean "two independent marks that
    // happen to coincide"; one means "a shared commitment", and the difference
    // reads without a legend.
    const green   = greenNodeEl();
    const greenId = green ? green.id() : null;
    const greenIdOf = g => (g && g.length ? g.id() : null);
    const isGreen = n => !!(n && n.length && greenId && n.id() === greenId);

    const prevN  = prevNodeEl();
    const prevId = prevN ? prevN.id() : null;

    // 2026-08-30 — THE RECORDED CONVERGENCE NO LONGER PAINTS A RING.
    //
    // There were TWO greens and only one of them was live. This one marked
    // gnStack[0] — a node you once agreed on — and by design it PERSISTED, which
    // is exactly the "green halo not clearing when you navigate off" that was
    // reported. It was not failing to clear; it was a record doing its job under
    // a vocabulary that has since changed out from under it.
    //
    // Under the four states, green on the graph means one thing: you are BOTH ON
    // this node, NOW. That is the 8px ring inside renderMembership, and it clears
    // by itself the moment either of you moves. The record still exists — it is
    // the Common control in the corner, which is where a record belongs.
    //
    // ONE membership pass over every visible node: a node can be in both views at
    // once, so no branch may assume it owns the node it paints.
    renderMembership(centralNode);

    if (bn && bn.length) applyBlueFill(bn);
    updateBnBtn();      // the corner controls track the same state as the halos
    updateGnBtn();
    // 2026-08-31 — the Local control names the current node now, so it has to be
    // repainted whenever that changes, not only when the history does.
    // expandToCluster marks the node AFTER calling saveState, so driving it from
    // saveState alone left the readout one navigation behind in that view.
    try { updateBackBtn(); } catch (_) {}
    const clearBtn = document.getElementById('clear-merge-btn');
    if (clearBtn) clearBtn.classList.toggle('visible', routeActive);
  }

  // 2026-08-28 — the EXPLORE CONTROL and its four-state label machine are gone,
  // along with the offer / accept / cancel / leave protocol behind them.
  //
  // A GN is minted by a deliberate arrival at your partner's position — the
  // Remote control or a tap on their haloed node — so there is nothing left for
  // a negotiation to settle. The button did a job nothing needed.
  //
  // KEPT DELIBERATELY, because a consent step IS wanted later for SAVING:
  //   - editing_spec.md §7, the rule that the exploratory and the write
  //     vocabularies must never share a control or a word, so nobody presses
  //     Save from muscle memory built on Explore;
  //   - showSnapDialog below, disabled but whole, as the nearest thing to a
  //     template for that dialog;
  //   - the server relay's shape — paired check, partner-online check, url
  //     only, never the sender's payload.
  // The removed code is recoverable from git if the save flow wants it, but it
  // should be re-derived rather than restored: it was built for a negotiation
  // over WHERE to work, and the save is a negotiation over WHAT to write.

  // Retained for gn_mark, which is the only partner-to-partner message this
  // module still sends. Name kept because the server relay and both whitelists
  // still speak of "explore" types.
  function sendExplore(type, url) {
    const ws = wsRef.current;
    if (!ws || !ws.connected) return false;
    ws.emit('msg', { type, url: url || null });
    return true;
  }

  // Incoming explore traffic. Exposed to init(), which owns the message
  // dispatch — the state it mutates lives in THIS scope, so it must be called
  // rather than assigned across the boundary.
  // 2026-08-28 — reduced to ONE message. The offer / accept / cancel / leave /
  // denied cases went with the protocol; gn_mark is all that crosses between
  // partners now, besides the position crumbs themselves.
  function handleExploreMsg(msg) {
    switch (msg.type) {
      case 'gn_mark': {
        // Your partner followed you here. Record it on this side too — by URL,
        // never by their cy id, which does not mean the same node in this graph.
        // Resolved through the shared helper, so a node newer than our graph
        // load is FETCHED rather than silently dropped.
        resolvePartnerNode(msg.url, null)
          .then(n => { if (n) { pushGn(n.id()); renderMarks(); } })
          .catch(err => console.warn('[gn_mark] resolve failed', err && err.message));
        break;
      }
      // The server still answers a send with explore_denied when the partner
      // is offline. Nothing to undo now — a gn_mark that did not arrive simply
      // means their side has no record of it — but say so rather than going
      // quiet, which was the failure mode all of this replaced.
      case 'explore_denied':
        if (msg.reason === 'partner_offline') {
          prependSystemCard('Your partner is not connected just now, so they have no record of that.');
        }
        break;
      default: return;
    }
  }

  // Show the partner's arrival as a node on OUR graph (§1, §2, §3, §4).
  // LATEST WINS (§2): a fast-moving partner would otherwise back up a queue of
  // stale positions; the question this answers is "where are they NOW".
  // 2026-08-28 — resolve a url sent by the partner to a node in OUR graph,
  // fetching it if it post-dates our load (§7.3).
  //
  // EXTRACTED because showBlueNode had this fallback and the gn_mark handler did
  // not: that one did a bare nodeByUrl and gave up in silence. So for any node
  // newer than the receiver's graph load, the BLUE mark appeared — fetched —
  // while the GREEN one did not, on that side only and with nothing said. That
  // is precisely the shape of an intermittent "green on one side" fault, and one
  // copy of the logic stops the two drifting apart again.
  async function resolvePartnerNode(url, mainId) {
    let node = url ? nodeByUrl(url) : null;
    if (!node && mainId) {
      const byId = cy.getElementById(mainId);            // pre-url crumbs
      if (byId.length) node = byId;
    }
    if (!node && url) {
      try {
        const ws = wsRef.current;
        if (ws && ws.connected) {
          const rows = await fetchNodeByUrl(ws, url);
          if (rows && rows.length) { addFetchedRows(cy, rows); node = nodeByUrl(url); }
        }
      } catch (err) {
        console.warn('[partner-node] fetch failed for', url, err && err.message);
      }
    }
    return (node && node.length) ? node : null;
  }

  async function showBlueNode(data) {
    const node = await resolvePartnerNode(data && data.url, data && data.mainId);

    if (!node) {
      // §8.3 — show NOTHING rather than a provisional node that could not
      // honestly become your central node when tapped. But SAY so: silence is
      // the failure mode this replaces.
      prependSystemCard('Your partner has moved to somewhere this graph does not have yet. Reload to catch up.');
      return;
    }

    // Retire the previous BN before adopting the new one. Clearing its STYLE
    // is not enough: a node we revealed stays on the canvas, so successive
    // arrivals pile up on top of one another. Put it back out of sight —
    // unless the user has since made it their own central node, in which case
    // it is part of their view now and not ours to remove.
    if (bnNodeId && bnNodeId !== node.id()) retireBlueNode();

    bnNodeId = node.id();
    pushBn(bnNodeId);
    bnGone   = false;
    // Blue arrived last. If we are already standing here, that is §1.2 case A
    // ("they came to me") — white stays inside, blue takes the outer ring.
    bnOuter  = 'blue';

    if (bnViewSuppressed()) { hideBlueVisualsForView(); flashBnBtn(); return; }
    placeBlueNode(node);
    renderMarks();
    markBlueEdges(node);
    // No halo to tap means the button is the only route — say so. Checked AFTER
    // renderMarks, since that is what decides whether the node is on screen.
    if (!node.visible()) flashBnBtn();
    else pulseBlueNode(node);
  }

  // Undo everything showBlueNode did to the previous node.
  // True when the node the Blue Node is leaving is ALSO the agreed node. Then
  // it is not ours to strip or hide — the green anchor owns it now.
  function isExploreAnchor(id) {
    return gnStack.indexOf(id) !== -1;            // a recorded convergence
  }

  function retireBlueNode() {
    if (!bnNodeId) return;
    const prev = cy.getElementById(bnNodeId);
    if (prev.length) {
      clearBlueEdges();
      if (isExploreAnchor(bnNodeId)) {
        // 2026-08-24 — the partner has moved off the node you both agreed on.
        // Retiring the Blue Node used to clear that node's marks and hide it,
        // which took the GREEN anchor with it: A navigating away made B's green
        // mark disappear. The reveal transfers to green rather than being undone,
        // so whoever revealed it, green is now responsible for putting it back.
        gnWasRevealed = gnWasRevealed || bnWasRevealed;
        // If it was PARKED, it is sitting in the Blue Node's bottom-right
        // corner — where the partner's new position is about to be drawn.
        // Move it to green's own corner so the two never overlap.
        if (gnWasRevealed) prev.position(markCorner(prev, 'green'));
      } else {
        clearMarksFrom(prev);
        const isLocalCentral = (lastReadNodeId === bnNodeId && lastReadNodeCy === cy);
        prev.removeStyle('opacity');   // unconditional: it may survive on screen
        if (bnWasRevealed && !isLocalCentral) { prev.removeStyle(BN_SIZE_KEYS); prev.hide(); }
      }
    }
    bnNodeId = null; bnOuter = null; bnWasRevealed = false;
  }

  // Some views lay out their own grid and set width/height/font-size INLINE,
  // computed from the live canvas — the snake view does, clamped [46,120]. A
  // node WE revealed never went through that layout, so it keeps its type
  // default (a TextNode is 120 wide) and towers over neighbours the layout has
  // shrunk to fit. How badly depends on the canvas: a phone's narrow column
  // lands near the top of the clamp and the mismatch does not show, while a
  // desktop's wider grid sizes nodes down and the default looks twice too big.
  // Copy the size the view is actually using rather than re-deriving it.
  const BN_SIZE_KEYS = 'width height font-size';
  // 2026-08-22 — a BN we REVEALED is drawn translucent: it is not part of the
  // view the user built, it is news from elsewhere, and the whole node says so
  // — body, halo and label together. Cytoscape's element-level `opacity`
  // multiplies the lot, which is why it is one property rather than
  // background-/outline-/text-opacity set separately.
  //
  // A BN that was ALREADY on screen stays fully opaque: it is a node of the
  // user's own view and dimming it would degrade what they are reading.
  const BN_REVEAL_OPACITY = 0.75;
  function sizeBlueNodeToView(node) {
    node.removeStyle(BN_SIZE_KEYS);          // back to the type default first
    const peer = cy.nodes('.snake-section').filter(n => n.visible() && n.id() !== node.id()).first();
    if (!peer.length) return;                // ordinary view: the default IS right
    node.style({
      'width':     peer.numericStyle('width'),
      'height':    peer.numericStyle('height'),
      'font-size': peer.style('font-size'),
    });
  }

  // The agreed node, parked top-left when it is not part of the current view.
  // Same treatment as the Blue Node: reveal it rather than lose the anchor,
  // and remember that WE revealed it so it can be put back.
  // 2026-08-27 — not parked any more, for the third and last time: a cytoscape
  // node has ONE position. The corner is #gn-btn. The green halo still paints
  // wherever a recorded node is genuinely in your view.
  function placeGreenNode(_node) { /* the corner is a DOM button now */ }

  // Undo everything the previous-node mark did, before the id moves on. Same
  // asymmetry as the Blue Node: revealing and marking are separate effects, so
  // clearing the style without un-revealing leaves a node on the canvas that
  // nothing owns.
  function clearPrevVisuals() {
    if (!prevReadNodeId) return;
    const n = cy.getElementById(prevReadNodeId);
    if (!n || !n.length) return;
    clearMarksFrom(n);
  }

  function prevNodeEl() {
    if (!prevReadNodeId || prevReadNodeId === lastReadNodeId) return null;
    const n = cy.getElementById(prevReadNodeId);
    return n && n.length ? n : null;
  }

  // 2026-08-27 — the previous node is marked IN PLACE and never parked.
  //
  // It was briefly parked top-right as a graph node (d8141fc), before the
  // corner marks were redesigned as DOM controls — see editing_spec.md §v0.2
  // and corner_controls_plan.md. A parked graph node in the corner is the thing
  // being retired, so it goes now rather than sitting on screen as a leftover
  // of a superseded design.
  //
  // The faint amber halo stays: where the node IS structurally present, that is
  // the honest signal, and the corner control will be additional rather than a
  // replacement for it.
  function reassertPrevNode() { /* nothing to re-park */ }

  // 2026-08-28 — the green mark is now driven by the GN STACK rather than by an
  // "active session". The top of the stack is the most recent convergence, and
  // that is what wears the ring; every other recorded node still counts as an
  // anchor (isExploreAnchor) so its halo survives a view change.
  function greenNodeEl() {
    if (!gnStack.length) return null;
    const n = cy.getElementById(gnStack[0]);
    return n && n.length ? n : null;
  }

  // §10 — the green mark is an ANCHOR, not information: it is how the user
  // gets back. Unlike the Blue Node it is NOT suppressed at the top-level
  // views, because that would remove the way home exactly when someone is
  // deepest in the graph.
  function reassertGreenNode() {
    const node = greenNodeEl();
    if (!node) return;
    if (lastReadNodeId === node.id() && lastReadNodeCy === cy) {
      gnWasRevealed = false; node.removeStyle('opacity'); node.removeClass('parked-mark');
    } else placeGreenNode(node);
  }

  // §3 — bottom-right of the current view. If the node is already on screen it
  // is left exactly where it is: moving a node the user is looking at would be
  // worse than not hinting at all.
  // 2026-08-24 — ALWAYS park a mark at its own corner: blue bottom-right, green
  // top-left. Previously a marked node was only moved when it was NOT part of
  // the current view; when it happened to be a visible neighbour it sat
  // wherever the layout put it, so the marks wandered and the user had to hunt
  // for them. A fixed seat means you always know where to look.
  //
  // Returns true if the node had to be REVEALED (it was hidden), which is what
  // decides whether teardown should hide it again. Moving a node that was
  // already on screen is not something to undo.
  function parkMark(node, which) {
    const wasHidden = !node.visible();
    sizeBlueNodeToView(node);          // size FIRST — the corner inset depends on it
    node.position(markCorner(node, which));
    node.style('opacity', BN_REVEAL_OPACITY);
    if (wasHidden) node.show();
    // 2026-08-25 — a PARKED node has been moved out of its structural position,
    // so its edges no longer describe the graph: they run from a viewport
    // corner to whatever is in the middle, and the larger the window the longer
    // they get. That is the "long diagonals mistaken for real topology" the
    // scaling brief warns about in §4. Hide them; the next navigation
    // recomputes the view and shows whatever genuinely belongs.
    node.connectedEdges().hide();
    // 2026-08-25 — tag it so fits can EXCLUDE it. Including a parked mark in
    // cy.fit is a feedback loop: the fit zooms out to reach the corner, which
    // widens the extent, which pushes the next park further out, which widens
    // the next fit. Left alone the marks end up several graph-widths away.
    node.addClass('parked-mark');
    return wasHidden;
  }

  // 2026-08-27 — the BN is NO LONGER PARKED, for the reason PN stopped being
  // parked: a cytoscape node has one position, so it cannot be both in the
  // graph and in a corner. The corner is now #bn-btn, a DOM control.
  //
  // The in-graph blue halo stays wherever the partner's node is genuinely in
  // your view — that is the honest signal, and the control is additional. What
  // goes is the pretence, and with it the edge-hiding, the size-to-view and the
  // .parked-mark exclusion this used to need.
  function placeBlueNode(_node) { /* the corner is a DOM button now */ }

  // The partner's node as a corner control. Unlike the halo it is NEVER
  // suppressed at the top-level views: bnViewSuppressed exists because a graph
  // node drawn at Root or Gateways scale looked absurd, and a fixed-size button
  // has no such problem. Suppressing the way to your partner exactly when you
  // are furthest from them was always the wrong behaviour; it was a workaround
  // for the representation, not a decision.
  // 2026-08-28 — an ORPHAN BN: your partner's node is not in your view, so
  // pressing this is the only way to get it onto your graph. Flash to say there
  // is something new to fetch.
  //
  // 2026-08-29 — ~2.4s total, half the original, but the pulse RATE is 50%
  // quicker. The overlap carries most of the signal now, so the flash is
  // shorter; but what is left is routing the user cannot get any other way, so
  // while it lasts it should be hard to look past. Shorter and more insistent,
  // which are not in tension — a slow pulse is exactly what gets missed.
  //
  // The cue is a spreading ring, not a colour change: it reads as motion and
  // luminance rather than hue, which is the channel to rely on here.
  let bnFlashTimer = null;
  function flashBnBtn() {
    const btn = document.getElementById('bn-btn');
    if (!btn) return;
    btn.classList.remove('bn-alert');
    void btn.offsetWidth;                 // reflow, so a repeat arrival restarts it
    btn.classList.add('bn-alert');
    clearTimeout(bnFlashTimer);
    bnFlashTimer = setTimeout(() => btn.classList.remove('bn-alert'), 2350);
  }

  function updateBnBtn() {
    // Looked up per call, NOT held in a closure const. renderMarks calls this
    // and runs earlier in setupInteractions' body than any const declared here
    // would initialise — a temporal-dead-zone throw that would kill the rest of
    // renderMarks and take the halos with it. Same trap as the init() destructure.
    const bnBtn = document.getElementById('bn-btn');
    if (!bnBtn) return;
    const targetId = bnStack.length ? bnStack[Math.min(bnCursor, bnStack.length - 1)] : bnNodeId;
    const n = targetId ? cy.getElementById(targetId) : null;
    const show = !!(n && n.length && pairingState && pairingState.active);
    bnBtn.classList.toggle('visible', show);
    if (!show) return;
    // A number when you are browsing BACK through their trail: 1 = one position
    // ago. Blank at the cursor's home, where the button means "where they are".
    // The hop count, when there is one and you are not already adjacent. It
    // turns the control into a distance readout — the thing that makes following
    // the arrow feel like closing on someone rather than just navigating.
    // Their position in the work when that means something, the hop count
    // otherwise. The arrow tells you which way; this tells you how far, and the
    // number COUNTS DOWN as they close on you — which is what waiting for
    // someone to catch up actually looks like.
    const suffix = (remoteSeq !== null)
      ? (remoteAhead ? '\u2191' : '\u2193') + remoteSeq
      : ((hopDistance && hopDistance > 1) ? String(hopDistance) : '');
    paintNodeButton(bnBtn, n, suffix, 'Remote:');
    // §2 — the partner left: dim, do not remove. They are still where they were.
    // And dim when you are ALREADY on their node: clicking then jumps you to
    // where you already stand, which is correctly a no-op but was a silent one,
    // and a silent no-op reads as a broken button.
    const here = (lastReadNodeId === targetId && lastReadNodeCy === cy);
    bnBtn.style.opacity = (bnGone || here) ? '0.45' : '';
    bnBtn.style.cursor  = here ? 'default' : 'pointer';
  }

  // Following your partner. This is the act corner_controls_plan.md step 4
  // makes the ONLY way a GN is created — a deliberate choice rather than the
  // coincidence of a Snap, which is what deletes the offer/accept/lapse
  // machinery. The GN itself lands in the next slice; the jump comes first.
  //
  // Dispatches by type exactly as the tap handler does, so a jump is an
  // ordinary navigation in every respect — including saveState, which all three
  // expand functions call. That is what lets Back return you across the jump,
  // and it is the whole reason the corner control was wanted: the destination
  // may have no structural path back to where you were.
  // Dispatches by type exactly as the tap handler does, so a jump is an ordinary
  // navigation in every respect — including saveState, which all three expand
  // functions call. That is what lets Back return you across a jump whose
  // destination has no structural path back.
  function jumpToNode(n) {
    markReadNode(n, cy);
    // navigateInto, NOT a second hand-rolled dispatch. It already routes
    // gateways and section-title pages to their own handlers, and duplicating
    // the branch list here sent a jump to a partner's GATEWAY through
    // expandToNode — the whole-neighbourhood path, i.e. exactly the 70-cluster
    // tableau, every single time.
    navigateInto(n);
    addYouChip(n);
    renderMarks();
  }

  // Open a node as though the user had tapped it on the canvas.
  //
  // 2026-09-17 — jumpToNode was being used for this and only does half the
  // job: it navigates the graph but never opens the node's card, so the
  // viewer's way-back button left BD sitting on a graph with no card and no
  // Player. The Player is engaged by LANDING on a module node in the reading
  // sense, not by arriving at it in the graph sense.
  //
  // These are the two steps the canvas tap handler runs, in its order. If that
  // handler grows a third that belongs here too, this is where it goes — the
  // point of the name is that there is one place to look.
  //
  // `fresh` re-opens a node BD is ALREADY reading. advanceOrNavigate is a
  // one-gesture toggle: on a node whose readingState already matches, and
  // whose chunks are exhausted, it deliberately returns doing nothing —
  // correct for a finger on a canvas, wrong for a button in another window
  // that means "show me this". Without it the way-back button worked once and
  // was then inert until the user tapped some other node, which is precisely
  // the erratic behaviour reported: "clicking once or twice on BD nodes
  // restores responsivity".
  function openNodeAsTap(node, opts) {
    if (!node || !node.length) return;
    markReadNode(node, cy);
    if (opts && opts.fresh) armFreshOpen(node);
    advanceOrNavigate(node);
  }

  function jumpToPartner() {
    const atHead   = (bnCursor === 0);
    const targetId = bnStack.length ? bnStack[Math.min(bnCursor, bnStack.length - 1)] : bnNodeId;
    if (!targetId) return;
    const n = cy.getElementById(targetId);
    if (!n.length) return;

    // Advance BEFORE navigating, so a second press goes one further back rather
    // than sticking on the node you have just arrived at — which is the whole
    // complaint this stack answers. Wraps, so the tour returns to their current
    // position rather than dead-ending.
    if (bnStack.length > 1) bnCursor = (bnCursor + 1) % bnStack.length;

    // A GN is minted ONLY from their CURRENT position. Following them to where
    // they have already been is not a convergence — they are not there, so a
    // green mark saying "we were both here" would be a fiction, and the
    // gn_mark would land on their screen for a node neither of you occupies.
    if (!atHead) { jumpToNode(n); return; }

    pushGn(targetId);          // following your partner IS the record
    // 2026-08-27 — and TELL them, so the record lands on both sides.
    //
    // The plan expected this to be symmetric "for free" — you arrive on the
    // node they are standing on, so they could notice the convergence
    // themselves. They cannot: nothing about your arrival changes their state,
    // because your position reaches them as an ordinary crumb they were already
    // receiving. The convergence is only an event for the side that CHOSE it,
    // so the choice is what has to be sent. One message, no negotiation.
    sendExplore('gn_mark', n.data('url') || null);
    jumpToNode(n);
  }

  // Visiting a snap must not destroy it, so the top rotates to the back rather
  // than being consumed. Repeated presses walk the record and return to where
  // they started — the opposite of the Back button, deliberately.
  function cycleGn() {
    if (!gnStack.length) return;
    const id = gnStack[0];
    const n  = cy.getElementById(id);
    if (!n.length) { gnStack.shift(); updateGnBtn(); return; }   // node went away
    gnStack.push(gnStack.shift());
    jumpToNode(n);
    updateGnBtn();
  }

  function updateGnBtn() {
    const btn = document.getElementById('gn-btn');   // per call — see updateBnBtn
    if (!btn) return;
    const n = gnStack.length ? cy.getElementById(gnStack[0]) : null;
    const show = !!(n && n.length);
    btn.classList.toggle('visible', show);
    if (!show) return;
    paintNodeButton(btn, n, gnStack.length > 1 ? String(gnStack.length) : '', 'Common:');
  }
  const gnBtnEl = document.getElementById('gn-btn');
  if (gnBtnEl) gnBtnEl.addEventListener('click', cycleGn);
  // 2026-08-29 — the Remote control MERGES rather than jumps
  // (remote_view_spec.md §5). Jumping destroyed your context, which is why it
  // needed Back to survive it; merging keeps your context and adds theirs, and
  // their node is then on screen to tap if you do want to go there.
  //
  // jumpToPartner and the BN cursor are left in place but unbound: the retrace
  // stack is PARKED, not deleted, because it may prove unnecessary once you can
  // see where they have been.
  const bnBtnEl = document.getElementById('bn-btn');
  if (bnBtnEl) bnBtnEl.addEventListener('click', showRouteToPartner);
  const clearBtnEl = document.getElementById('clear-merge-btn');
  if (clearBtnEl) clearBtnEl.addEventListener('click', clearMergedView);

  // ALWAYS the bottom-right corner, never a searched-for gap. A node that
  // moves about to dodge obstacles makes the user hunt for it on every
  // arrival; one that is always in the same place can be found without
  // looking. Predictability beats optimality here, so collisions are accepted.
  //
  // In practice it collides LESS than the old 78%/80% did: the layout fits
  // with padding, so the true corner is usually the emptiest part of the
  // canvas, while 78%/80% sat just inside where the content actually is.
  //
  // Inset by the node's own half-size plus air for the halo (the outline
  // reaches 10 beyond the body), so it sits hard in the corner without any
  // part of it running off the canvas.
  //
  // Model coordinates — cy.extent(), width() and height() are all model space,
  // unlike renderedBoundingBox(). Mixing those is a silent zoom-dependent bug;
  // it is the trap that displaced the n_r badge.
  // 2026-08-25 — park against the CONTENT, not the canvas.
  //
  // A cluster view lays its content to roughly the panel width and centres it,
  // while the canvas is the full window. Parking at cy.extent() therefore put
  // the mark hard against the screen edge with the graph in a narrow column in
  // the middle — a long way from anything, which is what made the marks look
  // detached and their edges enormous.
  //
  // So: the corner of what the layout actually occupies, a short gap beyond
  // it, then CLAMPED into the viewport so it can never be pushed off-screen
  // when the content already fills the window. Small diagram -> the mark sits
  // just outside it; full-width diagram -> the old behaviour, at the edge.
  function markCorner(node, which) {
    const halfW = (node.width()  || 40) / 2 + 14;
    const halfH = (node.height() || 30) / 2 + 14;
    const ext   = cy.extent();
    const body  = cy.elements(':visible').not('.parked-mark, .imported-mark');
    const bb    = body.length ? body.boundingBox() : ext;
    const gap   = 26;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const left  = clamp(bb.x1 - gap - halfW, ext.x1 + halfW, ext.x2 - halfW);
    const right = clamp(bb.x2 + gap + halfW, ext.x1 + halfW, ext.x2 - halfW);
    const top   = clamp(bb.y1 - gap - halfH, ext.y1 + halfH, ext.y2 - halfH);
    const bot   = clamp(bb.y2 + gap + halfH, ext.y1 + halfH, ext.y2 - halfH);
    // Agreed top-left, partner bottom-right. ('prev' was here too until
    // 2026-08-27 — it is marked in place now, pending its DOM control.)
    if (which === 'green') return { x: left, y: top };
    return { x: right, y: bot };
  }
  function blueNodeCorner(node) { return markCorner(node, 'blue'); }

  // §4 — thin blue edges to nodes ALREADY on screen. The edges already exist in
  // cy, so this is a class change, not a graph change. Edges to nodes that are
  // not visible are simply not drawn.
  // §5 — every local navigation does cy.elements().hide() and shows a computed
  // set, which would take the BN with it. Re-assert after each. renderMarks()
  // is a pure function of state, and this shows the node again rather than
  // toggling anything, so calling it repeatedly is safe — the property that
  // the 2026-08-20 pane/anchor runaway lacked.
  // Scheduled, not immediate: each navigation calls hide() FIRST and then shows
  // its computed set, so re-asserting inline would be undone a few lines later.
  // A single rAF puts it after that synchronous work. The pending flag makes
  // repeated calls in one frame collapse to one.
  let blueReassertPending = false;
  // Re-asserts the marks AND repaints every halo after a view change.
  //
  // 2026-08-30 — THE GUARD IS GONE. It skipped the whole pass when there was no
  // Blue Node, no green anchor, no predecessor and nothing merged — which was
  // sound when this only re-parked marks, and wrong once renderMembership became
  // the thing that paints EVERY halo.
  //
  // The symptom: a node that was FAT because it was your centre got hidden by a
  // navigation, so the repaint skipped it, and when it came back into view it
  // was still fat although it was no longer selected. It only bit when nothing
  // else wanted the pass — which is why it looked intermittent.
  //
  // Everything inside is a no-op when there is nothing to do, so running it
  // always costs a batched style pass over the visible nodes.
  function scheduleBlueReassert() {
    if (blueReassertPending) return;
    blueReassertPending = true;
    requestAnimationFrame(() => {
      blueReassertPending = false;
      applyMergedView();          // re-show the route, and re-snapshot what is yours
      updateNextStep();           // you moved: recompute the way to them
      reassertBlueNode();
      reassertGreenNode();
      reassertPrevNode();
      renderMarks();
    });
  }

  // 2026-08-24 — re-park after EVERY layout completes.
  //
  // scheduleBlueReassert parks on the next animation frame, but a navigation
  // then runs a layout, and the fCoSE branches animate for ~450ms afterwards
  // and reposition whatever they are given. So the layout won the race and the
  // mark landed wherever the simulation put it — reported as the green node
  // drawing north-east instead of top-left whenever its node happened to be
  // part of the view.
  //
  // layoutstop is the honest moment: positions are final and nothing else is
  // going to move them. Parking a node emits no layout, so this cannot recurse.
  cy.on('layoutstop', () => {
    try { placeGatewayTopPair(); } catch (err) { console.warn('[gateway] top placement failed', err); }

    try {
      reassertBlueNode();
      reassertGreenNode();
      reassertPrevNode();
      renderMarks();
    } catch (err) { console.warn('[marks] re-park after layout failed', err); }
  });

  // 2026-08-25 — the Snap dialog. Shown when you and your partner first land on
  // the same node, BEFORE any green state exists, to explain what the buttons
  // are for. Session-only suppression: a plain variable, so it resets on reload
  // and never becomes a setting nobody remembers turning on.
  // 2026-08-27 — DISABLED for now, at the user's request: it explains more than
  // is wanted, and it describes the offer/accept flow that the corner-controls
  // redesign is in the middle of retiring (the GN is minted by a BN click now,
  // not by agreeing to anything). Kept whole rather than deleted, because some
  // one-time explanation of the green mark will probably still be wanted once
  // the new model has settled — and it will need rewriting, not restoring.
  const SNAP_DIALOG_ENABLED = false;
  let snapDialogSuppressed = false;
  let snapDialogOpen       = false;
  function showSnapDialog() {
    if (!SNAP_DIALOG_ENABLED) return;
    if (snapDialogSuppressed || snapDialogOpen) return;
    snapDialogOpen = true;
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.85);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;overflow-y:auto;';
    const card = document.createElement('div');
    card.style.cssText = 'background:#1a1a2e;color:#eee;border:1px solid #555;border-radius:6px;padding:16px;max-width:520px;width:100%;max-height:90vh;overflow-y:auto;font-family:sans-serif;font-size:14px;line-height:1.5;box-sizing:border-box;';
    card.innerHTML =
      '<p style="margin:0 0 12px;">You are now viewing the same node as your partner.</p>' +
      '<p style="margin:0 0 12px;">You can agree, if you wish, to explore this node further \u2014 perhaps with a view to saving your thoughts. To do this press the red <b>Explore</b> button, or the amber <b>Accept</b> button if your partner has already asked.</p>' +
      '<p style="margin:0 0 14px;">The node will then show a <b style="color:#1bbb40;">green halo</b> to bookmark itself. You can safely go off and gather text from other nodes, and find your way back.</p>' +
      '<label style="display:flex;align-items:center;gap:8px;margin:0 0 14px;font-size:13px;color:#bbb;cursor:pointer;">' +
        '<input type="checkbox" id="snap-noshow" style="width:18px;height:18px;"> Don\u2019t show this again this session</label>' +
      '<div style="display:flex;justify-content:flex-end;">' +
        '<button id="snap-ok" type="button" style="padding:10px 18px;background:#4080ff;color:#fff;border:none;border-radius:4px;font-size:14px;font-family:sans-serif;font-weight:bold;cursor:pointer;">Got it</button>' +
      '</div>';
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    const close = () => {
      const box = document.getElementById('snap-noshow');
      if (box && box.checked) snapDialogSuppressed = true;
      snapDialogOpen = false;
      overlay.remove();
    };
    document.getElementById('snap-ok').onclick = close;
    overlay.onclick = (e) => { if (e.target === overlay) close(); };
  }

  // Both breadcrumb bars, re-synced and re-anchored. Exposed for the same
  // reason as reassertMarks: init() owns the resize handler, these live here.
  function refitBars() {
    if (!BREADCRUMB_BARS) return;
    try { panYouCyToLatest();   } catch (_) {}
    try { panBuddyCyToLatest(); } catch (_) {}
  }

  // Both marks, re-parked. Exposed because init() owns the resize handler and
  // the marks live here — the same boundary that silently half-broke unpair.
  function reassertMarks() {
    try {
      reassertBlueNode();
      reassertGreenNode();
      reassertPrevNode();
      renderMarks();
    } catch (err) { console.warn('[marks] re-assert failed', err); }
  }

  function reassertBlueNode() {
    if (!bnNodeId) return;
    const node = cy.getElementById(bnNodeId);
    if (!node.length) { bnNodeId = null; return; }
    if (bnViewSuppressed()) { hideBlueVisualsForView(); return; }
    // The exception to parking: if this is the node you are standing on, it
    // belongs in the middle. You do not need a corner to find what is already
    // in front of you.
    if (lastReadNodeId === bnNodeId && lastReadNodeCy === cy) {
      bnWasRevealed = false; node.removeStyle('opacity'); node.removeClass('parked-mark');
    } else placeBlueNode(node);
    renderMarks();
    markBlueEdges(node);
  }

  function clearBlueEdges() {
    if (bnShownEdges) { bnShownEdges.hide(); bnShownEdges = null; }
    cy.edges('.bn-edge').removeClass('bn-edge');
  }

  // 2026-08-31 — RETIRED, and this is why the route view had three kinds of edge
  // on it at once.
  //
  // It belongs to blue_node_spec, where the partner's position was a haloed GRAPH
  // NODE and marking the edges around it said something. Their position is a
  // RING now, and edges to it are not a signal we use — so this was painting a
  // third vocabulary nobody was reading.
  //
  // Worse, it REVEALED HIDDEN EDGES (`hidden.show()`), which is the same "stray
  // edges" complaint from two days ago arriving by a route I had not found: the
  // blanket reveal in applyMergedView was only half of it.
  //
  // Kept as an empty function rather than deleted, because two call sites live
  // in the Blue Node re-assert path that is itself due for retirement.
  function markBlueEdges(_node) { clearBlueEdges(); }

  function markBlueEdgesRETIRED(node) {
    clearBlueEdges();
    if (!node || !node.length) return;
    // Only when the Blue Node sits where it actually belongs. Parked in a
    // corner, these would be the long diagonals parkMark just suppressed —
    // drawing them again here would undo that in the same frame.
    if (bnWasRevealed) return;
    const eligible = node.connectedEdges().filter(e =>
      !BN_EDGE_SKIP.has(e.data('type')) &&
      e.source().visible() && e.target().visible());

    // The edges are resident but hidden. Every navigation does
    // cy.elements().hide() and shows only what the view computed, and the BN
    // was not in that set — placeBlueNode shows the NODE alone. A class sets
    // line-color and opacity; it cannot undo display:none. So marking without
    // showing drew nothing whatsoever, which is what made this look built.
    //
    // Split before showing, so we hide back exactly what we revealed and
    // leave the view's own edges alone.
    const hidden = eligible.filter(e => !e.visible());
    hidden.show();
    bnShownEdges = hidden.length ? hidden : null;
    eligible.addClass('bn-edge');
  }

  function clearReadMark() {
    if (lastReadNodeId && lastReadNodeCy) {
      try {
        clearMarksFrom(lastReadNodeCy.getElementById(lastReadNodeId));
      } catch (_) {}
      lastReadNodeId = null;
      lastReadNodeCy = null;
      // The node may still carry the partner's blue mark — clearing OUR mark
      // must not take theirs with it. Re-render from the remaining state.
      try { renderMarks(); } catch (_) {}
    }
  }

  // --- Help text with downloading indicator ---
  // #help-bar / #help-text was removed in A50; setHelpText / setDownloading
  // are kept as silent no-ops so the many call sites don't all need editing.
  const helpEl = document.getElementById('help-text');
  let currentHelpText = helpEl ? helpEl.textContent : '';
  let isDownloading = false;

  function setHelpText(text) {
    currentHelpText = text;
    if (helpEl) helpEl.textContent = isDownloading ? text + ' — downloading' : text;
  }

  function setDownloading(active) {
    isDownloading = active;
    if (helpEl) helpEl.textContent = isDownloading ? currentHelpText + ' — downloading' : currentHelpText;
  }

  // --- You breadcrumb chips ---
  let youChipCount = 0;
  let youChipX = 0;
  let lastYouChipId = null;
  let lastYouSourceText = null;

  // 2026-08-27 — TELLING YOUR PARTNER WHERE YOU ARE is not part of drawing the
  // breadcrumb strip, and must outlive it. It lived inside addYouChip, so
  // gating that function for the strip's retirement silently stopped our
  // position reaching the partner — which killed their Blue Node, and ours (no
  // crumbs coming back), and every green mark, since a GN is minted from a BN
  // click. One gate, three features, and no error anywhere.
  //
  // The lesson is not "check the gates": it is that a transport concern was
  // sitting inside a rendering function, where nobody would look for it.
  // 2026-08-29 — YOUR STRUCTURAL VIEW: what you are actually exploring, which
  // is not the same as what is on screen once merging exists. Today they are
  // identical because nothing merges yet; slice 2 subtracts mergedRemoteIds
  // here, and this is the ONE place that has to change for it.
  //
  // Never send the merged remainder. A merges B's view, sends it all back, B
  // merges that — and the union grows every round trip until both screens are
  // the same blob and the remote channel means nothing.
  function currentLocalViewIds() {
    return cy.nodes(':visible').map(n => n.id()).filter(id => !mergedRemoteIds.has(id) || localViewIds.has(id));
  }

  // 2026-08-29 — DEFERRED BY ONE FRAME, and this is not an optimisation.
  //
  // addYouChip — and so this — runs at the TOP of the fresh-tap branch, before
  // navigateInto expands the view at the bottom of it. So reading the visible
  // set here described the view you were LEAVING: `current` named the node you
  // had just tapped while `ids` still held the previous view. Pressing the
  // partner's button merged a graph one navigation out of date, which is
  // exactly how the user described it.
  //
  // A frame later the expand has run. Only the show/hide matters — the id set is
  // settled synchronously, well before the layout animates positions.
  //
  // COALESCED, because deferring alone would have swapped one mismatch for
  // another: two navigations inside one frame would fire two callbacks that
  // both read the final view, so the first message would carry the second's
  // ids. Keeping only the latest pending node sends one message describing the
  // state actually arrived at — the intermediate one was never occupied.
  let pendingPublishNode = null, publishScheduled = false;

  function publishPosition(node) {
    if (!pairingState.active) return;
    pendingPublishNode = node;
    if (publishScheduled) return;
    publishScheduled = true;
    requestAnimationFrame(() => {
      publishScheduled = false;
      const n = pendingPublishNode;
      pendingPublishNode = null;
      if (n && n.length) emitPosition(n);
    });
  }

  function emitPosition(node) {
    if (!pairingState.active) return;
    const sendWs = wsRef.current;
    if (!sendWs || !sendWs.connected) return;
    sendWs.emit('msg', {
      type: 'breadcrumb',
      data: {
        type:          node.data('type'),
        display_name:  node.data('display_name') || node.data('name') || '',
        colour:        node.data('colour') || '#444444',
        name:          node.data('name') || '',
        mainId:        node.id(),
        url:           node.data('url') || null,   // the stable id (2026-08-21)
        source_text:   node.data('source_text') || null,
        seq:           node.data('seq') ?? null,
        gateway:        node.data('gateway') || false,
        section_title:  node.data('section_title') || false,
        subfamily:      node.hasClass('subfamily'),
        clusterNodeId:  lastClusterNode ? lastClusterNode.id() : null,
        // 2026-08-29 — the view rides on the EXISTING crumb. server.js forwards
        // msg.data wholesale, so these fields need no server change and no
        // whitelist entries; a new message type would need three sites, and two
        // of three fails silently.
        //
        // One message carries both the label and the set, so the button cannot
        // name one view while merging another.
        ids:            currentLocalViewIds(),
        // null when it equals `current` — a re-tap on the same node leaves
        // prevReadNodeId pointing at it, and "you came from where you are" is
        // not a previous node. prevNodeEl() already guards this locally; the
        // payload has to as well, or the 0.65 tier would fight the 0.85 one.
        previous:       (prevReadNodeId && prevReadNodeId !== lastReadNodeId) ? prevReadNodeId : null,
      }
    });
  }

  // 2026-08-31 — publish where you already are, without waiting to move.
  //
  // publishPosition fired from ONE place, addYouChip, which only runs on
  // navigation. So after pairing neither side had told the other anything: the
  // first person to navigate became visible, and saw nothing back until their
  // partner also moved. That is the asymmetric remote ring the user reported,
  // and why it "settled down later" — it resolves once both have navigated.
  //
  // The rings are symmetric BY CONSTRUCTION: a node you can see is in your
  // structural view, which is what you send, so your partner marks it if they
  // can see it too. The symmetry only fails while one side has never spoken.
  function publishCurrentPosition() {
    if (!lastReadNodeId || lastReadNodeCy !== cy) return;
    const n = cy.getElementById(lastReadNodeId);
    if (n && n.length) publishPosition(n);
  }

  function addYouChip(node) {
    publishPosition(node);       // ALWAYS — never gated on the strip
    if (!BREADCRUMB_BARS) return;
    const type        = node.data('type');
    const sourceText  = type === 'TextNode' ? (node.data('source_text') || null) : null;
    const seq         = node.data('seq') ?? null;
    const abbreviated = type === 'TextNode' && !node.data('gateway') && !node.data('section_title') && sourceText !== null && sourceText === lastYouSourceText;
    const isSubfamily = node.hasClass('subfamily');
    const displayName = abbreviated ? String(seq ?? '?')
                       : truncateChipLabel(node.data('display_name') || node.data('name') || '');

    const id = 'you_' + (youChipCount++);
    if (lastYouChipId) {
      const prev = youCy.getElementById(lastYouChipId);
      if (prev.length) prev.removeClass('latest');
    }
    youCy.add({
      group: 'nodes',
      data: {
        id,
        type,
        display_name:  displayName,
        colour:        node.data('colour') || '#444444',
        name:          node.data('name') || '',
        url:           node.data('url') || null,
        mainId:        node.id(),
        source_text:   sourceText,
        seq,
        clusterNodeId:  lastClusterNode ? lastClusterNode.id() : null,
        gateway:        node.data('gateway') || false,
        section_title:  node.data('section_title') || false,
        subfamily:      isSubfamily,
      },
      position: { x: 0, y: 11 }              // centre of 23px bar
    });
    const chip = youCy.getElementById(id);
    chip.addClass('breadcrumb-chip');         // override per-type size to fit bar
    if (abbreviated)  chip.addClass('abbreviated');
    if (isSubfamily)  chip.addClass('subfamily');
    const w = chip.width();
    chip.position({ x: youChipX + w / 2, y: 11 });

    lastYouSourceText = type === 'TextNode' ? sourceText : null;
    if (lastYouChipId) {
      youCy.add({
        group: 'edges',
        data: {
          id: 'you_e_' + id,
          source: lastYouChipId,
          target: id,
          colour: '#333333',
          weight: 0.2,
        }
      });
    }
    chip.addClass('latest');
    youChipX    += w + 7;
    lastYouChipId = id;
    panYouCyToLatest();
    saveYouBreadcrumbs();                       // 2026-08-16 — cache after every hop
  }

  // 2026-08-16 — breadcrumb persistence. Save on every hop + every 5 s
  // + on beforeunload; restore at boot. Kills the "blank breadcrumb bar
  // after reload → have to re-navigate to test" friction. Only the local
  // "you" chips are persisted — buddy chips are tied to a pair session
  // and mean nothing after the WS drops.
  const BD_YOU_CRUMBS_KEY   = 'bd_you_breadcrumbs';
  const BD_YOU_CRUMBS_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;   // 7 days
  let   restoringYouCrumbs  = false;            // guard: don't re-save while restore is in flight

  function saveYouBreadcrumbs() {
    if (!BREADCRUMB_BARS) return;
    if (restoringYouCrumbs) return;
    try {
      const chips = youCy.nodes().map(n => n.data());
      if (!chips.length) {
        localStorage.removeItem(BD_YOU_CRUMBS_KEY);
        return;
      }
      const payload = { savedAt: Date.now(), chips };
      localStorage.setItem(BD_YOU_CRUMBS_KEY, JSON.stringify(payload));
    } catch (_) { /* quota / disabled — silent */ }
  }

  function addYouChipFromData(d) {
    if (!BREADCRUMB_BARS) return;
    // Chip-render logic mirrors addYouChip's, but works off a saved
    // data dict (from localStorage) instead of a live main-graph node.
    // Skips the pair-broadcast (restore fires pre-pair).
    const type = d.type;
    const isSubfamily = !!d.subfamily;
    const abbreviated = type === 'TextNode' && !d.gateway && !d.section_title &&
                        d.source_text && d.source_text === lastYouSourceText;
    const id = 'you_' + (youChipCount++);
    if (lastYouChipId) {
      const prev = youCy.getElementById(lastYouChipId);
      if (prev.length) prev.removeClass('latest');
    }
    youCy.add({
      group: 'nodes',
      data: {
        id, type,
        // 2026-08-25 — truncateChipLabel here too. This is the RESTORE-from-cache
        // builder, and it was rendering the stored name in full while the live
        // builder truncated to 13 — so long cluster titles came back mangled
        // after a reload and were fine before one. Idempotent: truncating an
        // already-short label is a no-op, so it does not matter whether the
        // cache holds the full name or the trimmed one.
        display_name:   abbreviated ? String(d.seq ?? '?')
                                    : truncateChipLabel(d.display_name || d.name || ''),
        colour:         d.colour || '#444444',
        name:           d.name || '',
        url:            d.url || null,
        mainId:         d.mainId,
        source_text:    d.source_text || null,
        seq:            d.seq ?? null,
        clusterNodeId:  d.clusterNodeId || null,
        gateway:        !!d.gateway,
        section_title:  !!d.section_title,
        subfamily:      isSubfamily,
      },
      position: { x: 0, y: 11 }
    });
    const chip = youCy.getElementById(id);
    chip.addClass('breadcrumb-chip');
    if (abbreviated) chip.addClass('abbreviated');
    if (isSubfamily) chip.addClass('subfamily');
    const w = chip.width();
    chip.position({ x: youChipX + w / 2, y: 11 });
    lastYouSourceText = type === 'TextNode' ? (d.source_text || null) : null;
    if (lastYouChipId) {
      youCy.add({
        group: 'edges',
        data: {
          id: 'you_e_' + id,
          source: lastYouChipId, target: id,
          colour: '#333333', weight: 0.2,
        }
      });
    }
    chip.addClass('latest');
    youChipX += w + 7;
    lastYouChipId = id;
  }

  function restoreYouBreadcrumbs() {
    if (!BREADCRUMB_BARS) return;
    let raw;
    try { raw = localStorage.getItem(BD_YOU_CRUMBS_KEY); } catch (_) { return; }
    if (!raw) return;
    let payload;
    try { payload = JSON.parse(raw); } catch (_) { return; }
    if (!payload || !Array.isArray(payload.chips) || !payload.chips.length) return;
    if (payload.savedAt && (Date.now() - payload.savedAt) > BD_YOU_CRUMBS_MAX_AGE_MS) {
      try { localStorage.removeItem(BD_YOU_CRUMBS_KEY); } catch (_) {}
      return;
    }
    restoringYouCrumbs = true;
    try {
      for (const chipData of payload.chips) addYouChipFromData(chipData);
      panYouCyToLatest();
      console.log(`[BD] restored ${payload.chips.length} breadcrumb chip(s) from cache`);
    } finally {
      restoringYouCrumbs = false;
    }
  }

  // 2026-08-25 — every chip sits at model y = 11, which is the centre of the
  // 23px bar ONLY at zoom 1. Screen y is model_y * zoom + pan_y, so at zoom 2
  // the chips render at 22px and at zoom 3 at 33px — off the bottom of the bar
  // entirely. The bars are zoomable, which is the whole point of them being
  // cytoscape instances, so the pan has to carry the correction.
  const BAR_CHIP_Y = 11;
  function barPanY(barCy, containerId) {
    const el = document.getElementById(containerId);
    const h  = (el && el.offsetHeight) || 23;
    return h / 2 - BAR_CHIP_Y * barCy.zoom();
  }
  // 2026-08-25 — on zoom, RE-ANCHOR the whole trail rather than only fixing the
  // vertical. Correcting y alone left the horizontal pan wherever the pinch had
  // put it, so the chips could slide out of the bar sideways with no way to get
  // them back — the strip went blank and stayed blank. Re-anchoring keeps the
  // newest chip in its usual place at every zoom, which is the invariant the
  // bar is built around.
  youCy.on('zoom',   () => { try { panYouCyToLatest();   } catch (_) {} });
  buddyCy.on('zoom', () => { try { panBuddyCyToLatest(); } catch (_) {} });

  function panYouCyToLatest() {
    if (!BREADCRUMB_BARS) return;
    if (youChipCount === 0) return;
    youCy.resize();   // 2026-08-18 — sync canvas to the (possibly narrowed) container before panning
    const containerWidth = document.getElementById('cy-you').offsetWidth;
    const rightEdge = youChipX - 7;
    // 2026-08-20 — right-ALIGNED at every length. The old Math.min(0, …) clamp
    // pinned a short trail to the left edge and only started scrolling once it
    // overflowed, so the newest chip moved rightwards as you went and only
    // settled at the right end when the bar filled. Without the clamp the trail
    // hangs from the right: newest always in the same place, older ones running
    // off to the left — which is also where the enlarged copy now sits.
    const panX = containerWidth - rightEdge - 12;
    youCy.pan({ x: panX, y: barPanY(youCy, 'cy-you') });
  }

  window.addEventListener('resize', panYouCyToLatest);

  // 2026-08-21 — resolve a node by its DURABLE url, not by cytoscape's id.
  //
  // cy ids are Memgraph elementIds, and viewer.js:4460 documents that the same
  // Cluster or Family comes back with DIFFERENT elementIds in different query
  // contexts — the client works around it by deduplicating on name and keeping
  // whichever it saw first. "First seen" depends on result ordering, which is
  // not guaranteed to match between two browsers. So a crumb saying "I am at
  // node 89" can mean different nodes on the two machines.
  //
  // `url` is a stored property (a UUID, written once at creation), identical
  // everywhere and forever. It is the platform's stable id and the only safe
  // thing to send across the wire.
  function nodeByUrl(url) {
    if (!url) return null;
    const hit = cy.nodes().filter(n => n.data('url') === url);
    return hit.length ? hit.first() : null;
  }

  // Resolve a chip to its main-graph node: durable url first, cy id as the
  // legacy fallback for chips that predate the url being sent.
  function resolveChipNode(chip) {
    return nodeByUrl(chip.data('url')) || cy.getElementById(chip.data('mainId'));
  }

  // 2026-08-20 — chip labels are truncated HERE, not left to the renderer.
  // text-max-width + text-wrap:'ellipsis' was not constraining them: labels ran
  // wider than the 63px chip, spilled both sides, and the neighbouring chips —
  // drawn afterwards — painted over the spill, so only the middle survived
  // ("arden Wi" for "Garden Wild"). Cutting the string is deterministic and
  // cannot be defeated by style precedence or an unsupported text-wrap value.
  // 13 chars ≈ 55px at the chip's 8px font, inside the 63px node with margin.
  // The ENLARGED copy is unaffected: appendBuddyChip passes it the untruncated
  // data.display_name separately, which is that panel's whole purpose.
  const CHIP_LABEL_MAX = 13;
  // 2026-08-25 — FLATTEN first, then truncate.
  //
  // Cluster display_name carries an embedded NEWLINE by design — "Loss\nLonging",
  // "Garden\nWild", "Naming\nBecoming" — which is right for the main graph,
  // where the node is tall enough for two lines. A breadcrumb chip is 18px and
  // cannot take it: the label rendered wrong and dropped characters, so "Loss"
  // appeared as "oss" and "Garden Wild" as "arden Wi".
  //
  // It also defeated the length check: "Loss\nLonging" is 12 characters, under
  // the 13 limit, so it was passed through untouched — the truncation looked
  // like it was working precisely because it did nothing.
  function truncateChipLabel(s) {
    // Collapse every run of whitespace — newlines included — to one space,
    // BEFORE measuring. Measuring first would let a two-line name slip under
    // the limit and reach the chip with its newline intact.
    const str = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    if (str.length <= CHIP_LABEL_MAX) return str;
    // A name ending in a sequence number is read from the RIGHT — the number is
    // what tells one node from the next — so cut the front and keep the tail.
    // Everything else (Order/Chaos, a work's title) reads from the left and is
    // cut the usual way.
    if (/_\d+$/.test(str)) {
      return '\u2026' + str.slice(-(CHIP_LABEL_MAX - 1));
    }
    return str.slice(0, CHIP_LABEL_MAX - 1).trimEnd() + '\u2026';
  }

  // --- buddyCy chip trail ---

  let buddyChipCount = 0;
  let buddyChipX = 0;
  let lastBuddyChipId = null;
  let lastBuddySourceText = null;

  function appendBuddyChip(data) {
    // The Blue Node is driven from here and must run whether or not the strip
    // does — same fault as publishPosition above, on the receiving side. Moved
    // to the TOP so the gate below cannot reach past it; it depends on nothing
    // the chip builds.
    showBlueNode(data).catch(err => console.warn('[BN] showBlueNode failed', err));
    receiveRemoteView(data);   // slice 1 — stored, not drawn
    if (!BREADCRUMB_BARS) return;
    const type        = data.type;
    const sourceText  = type === 'TextNode' ? (data.source_text || null) : null;
    const seq         = data.seq ?? null;
    const abbreviated = type === 'TextNode' && !data.gateway && !data.section_title && sourceText !== null && sourceText === lastBuddySourceText;
    const isSubfamily = data.subfamily || false;
    const displayName = abbreviated ? String(seq ?? '?')
                       : truncateChipLabel(data.display_name || data.name || '');

    const id = 'buddy_' + (buddyChipCount++);
    if (lastBuddyChipId) {
      const prev = buddyCy.getElementById(lastBuddyChipId);
      if (prev.length) prev.removeClass('latest');
    }
    buddyCy.add({
      group: 'nodes',
      data: {
        id,
        type,
        display_name:  displayName,
        colour:        data.colour || '#444444',
        name:          data.name || '',
        mainId:        data.mainId || null,
        url:           data.url || null,
        source_text:   sourceText,
        seq,
        gateway:        data.gateway || false,
        section_title:  data.section_title || false,
        subfamily:      isSubfamily,
        clusterNodeId:  data.clusterNodeId || null,
      },
      position: { x: 0, y: 11 }              // centre of 23px bar
    });
    const chip = buddyCy.getElementById(id);
    chip.addClass('breadcrumb-chip');         // override per-type size to fit bar
    if (abbreviated)  chip.addClass('abbreviated');
    if (isSubfamily)  chip.addClass('subfamily');
    const w = chip.width();
    chip.position({ x: buddyChipX + w / 2, y: 11 });

    if (lastBuddyChipId) {
      buddyCy.add({
        group: 'edges',
        data: { id: 'buddy_e_' + id, source: lastBuddyChipId, target: id, colour: '#333333', weight: 0.2 }
      });
    }
    chip.addClass('latest');
    lastBuddySourceText = type === 'TextNode' ? sourceText : null;
    buddyChipX    += w + 7;
    lastBuddyChipId = id;
    panBuddyCyToLatest();
  }

  // 2026-08-21 — the enlarged-copy panel (#buddy-latest / buddyLatestCy, built
  // 2026-08-20) is RETIRED. The partner's position is now a node on the user's
  // own graph — see showBlueNode above and blue_node_spec.md §6. Its unresolved
  // problem went with it: circular types fitted badly into a fixed panel, and a
  // real graph node has none.

  function panBuddyCyToLatest() {
    if (!BREADCRUMB_BARS) return;
    if (buddyChipCount === 0) return;
    buddyCy.resize();   // 2026-08-18 — sync canvas to the (possibly narrowed) container before panning
    const containerWidth = document.getElementById('cy-buddy').offsetWidth;
    const rightEdge = buddyChipX - 7;
    // 2026-08-20 — right-ALIGNED at every length. The old Math.min(0, …) clamp
    // pinned a short trail to the left edge and only started scrolling once it
    // overflowed, so the newest chip moved rightwards as you went and only
    // settled at the right end when the bar filled. Without the clamp the trail
    // hangs from the right: newest always in the same place, older ones running
    // off to the left — which is also where the enlarged copy now sits.
    const panX = containerWidth - rightEdge - 12;
    buddyCy.pan({ x: panX, y: barPanY(buddyCy, 'cy-buddy') });
  }

  function resetBuddyBar() {
    // §2 — a new pair clears the partner's MARK as well as their trail, and the
    // mark outlives the strip. Third function today whose gate would have
    // reached past a rendering concern into a live one: without this, pairing
    // with someone new leaves the previous partner's Blue Node on your graph.
    retireBlueNode();
    bnStack.length = 0;      // a new partner does not inherit the last one's trail
    bnCursor = 0;
    bnGone = false;
    // 2026-08-31 — nor their VIEW. Without this a new pair keeps the previous
    // partner's remote rings until the new one's first crumb arrives, which is
    // the same asymmetry as the unpublished-on-pairing case wearing a different
    // hat: one side showing rings the other has no reason to.
    remoteViewIds.clear();
    remoteCurrentId = null;
    remotePrevId    = null;
    try { renderMarks(); } catch (_) {}
    if (!BREADCRUMB_BARS) return;
    buddyCy.elements().remove();
    buddyChipCount      = 0;
    buddyChipX          = 0;
    lastBuddyChipId     = null;
    lastBuddySourceText = null;
    buddyCy.pan({ x: 0, y: barPanY(buddyCy, 'cy-buddy') });
  }

  window.addEventListener('resize', panBuddyCyToLatest);

  // --- buddyCy chip interactions ---
  //
  // 2026-07-24 — single-tap navigates. Same one-gesture model as the main
  // canvas: no defer windows, no double-tap detection. Tapping a chip
  // re-enters that node's view (chip becomes the centre) via handleNodeTap,
  // which dispatches to the right expand function per node type. The old
  // buddyTouchPending / buddyDesktopPending timer state is retired.

  const buddyContainer = document.getElementById('cy-buddy');

  buddyCy.on('tap', 'node', evt => {
    const chip = evt.target;
    // url first — the partner's cy id may not mean the same node here (see
    // nodeByUrl). This is why tapping a remote Cluster or Family chip could
    // already do nothing at all: the lookup missed and this guard returned
    // silently, with no error and no explanation.
    const main = resolveChipNode(chip);
    if (!main || !main.length) return;
    if (isTouchEvent(evt)) markRecentTouch();
    hideTooltip();
    markReadNode(chip, buddyCy);
    handleNodeTap(main);
  });

  // --- youCy chip interactions ---

  const youContainer = document.getElementById('cy-you');

  youCy.on('tap', 'node', evt => {
    const chip = evt.target;
    // url first — the partner's cy id may not mean the same node here (see
    // nodeByUrl). This is why tapping a remote Cluster or Family chip could
    // already do nothing at all: the lookup missed and this guard returned
    // silently, with no error and no explanation.
    const main = resolveChipNode(chip);
    if (!main || !main.length) return;
    if (isTouchEvent(evt)) markRecentTouch();
    hideTooltip();
    markReadNode(chip, youCy);
    handleNodeTap(main);
  });

  function markRecentTouch() {
    recentTouch = true;
    clearTimeout(recentTouchTimer);
    recentTouchTimer = setTimeout(() => { recentTouch = false; }, 600);
  }

  // Tooltip

  // Returns { label, name } for navigation nodes (Root/Entry/Family/Cluster),
  // null otherwise. The label is the memgraph DB label so the server can match
  // `$label IN labels(n)`. Sub-families are :Family nodes with a non-palette
  // name — they share the Family label, distinguished by name alone.
  function navNodeMeta(node) {
    const type = node.data('type');
    const name = node.data('name');
    if (!name) return null;
    const labelByType = { root: 'Root', Entry: 'Entry', Family: 'Family', Cluster: 'Cluster' };
    const label = labelByType[type];
    return label ? { label, name } : null;
  }

  // Routes a node-click insert to either the chat panel (Copy-collage workflow,
  // when chat mode is active) or the default panel (editable system card with
  // Save button). The "Node: <name>\n" header added by buildTooltipContent is
  // stripped on chat inserts, then a compact inline `<name>: ` prefix is
  // prepended after text processing so the reader sees which node the excerpt
  // came from (e.g. "Conversations: Some areas for ...").
  //
  // Boot-helper sequence override (2026-07-23): while onboarding cards are
  // still queued, a single tap on Root triggers the next helper INSTEAD of
  // inserting Root's welcome text. Once the queue drains (server sends the
  // last card with bootHelperMoreAvailable=false), Root taps revert to
  // normal text-insert behaviour.
  // insertNodeChunkAsCard — display one chunk as a system-kind card in the
  // chat stack. Body is a div, so it can hold two children: a chunk-text
  // paragraph and a centred chunk-hint below it (styled via .chunk-hint CSS).
  // Card head shows the numbered source label "<name> (N)". Prepended per
  // BD's newest-on-top convention — a fresh card per chunk, not accumulated
  // into a textarea, because textareas can't centre-align inline text.
  //
  // TextNode chunks get an extra `.text-reading` class on the card element
  // so CSS can dim the head + hint to 0.5 opacity — the actual verse/text
  // content is the star; the metadata is distraction when reading.
  // Which part of its section a content TextNode is. Returns null for
  // anything that should not carry one — non-TextNodes, the section titles
  // themselves, gateways, and nodes with no seq or no reachable title.
  //
  // PART_OF is matched direction-agnostically: edge direction in this DB is
  // not reliable, and the title is simply whichever endpoint is the
  // section_title one.
  function textNodePartNumber(node) {
    if (!node || !node.data) return null;
    if (node.data('type') !== 'TextNode') return null;
    if (node.data('section_title') || node.data('gateway')) return null;
    const seq = node.data('seq');
    if (seq == null) return null;
    const title = node.connectedEdges('[type="PART_OF"]')
      .connectedNodes()
      .filter(n => !!n.data('section_title'))
      .first();
    if (!title || !title.length) return null;
    const titleSeq = title.data('seq');
    if (titleSeq == null) return null;
    const part = seq - titleSeq;
    return part >= 1 ? part : null;
  }

  function insertNodeChunkAsCard(chunkBody, hint, node, chunkIndex) {
    // Recorded BEFORE the speak call and unconditionally — the point is to
    // know what is on screen even when speech was off at the time.
    speakCurrentText = chunkBody || '';
    speak(chunkBody, { interrupt: true });
    let text = chunkBody;
    // Bot-context handling — paragraph-normalise, then strip/unnormalise
    // per curator vs ordinary view. Same rules as the old routeNodeText
    // chat-mode branch (see bot_context.md §4.1/§4.3).
    text = text.replace(/(\s*)(%%bd_ai_read \[[\s\S]*?%%bd_\])(\s*)/g, '\n\n$2\n\n');
    const devCodeEl = document.getElementById('dev-code');
    const curatorView = !!(devCodeEl && devCodeEl.value.trim());
    text = curatorView ? unnormalizeBotBlocks(text) : stripBotBlocks(text);
    text = text.replace(/\n{3,}/g, '\n\n').replace(/^\s+|\s+$/g, '');

    // Sensible head label per node type. TextNodes use title/source_text
    // since they typically have no `name` property; nav nodes use `name`.
    const nodeType = node && node.data ? node.data('type') : null;
    const nodeName = (node && node.data)
      ? (node.data('name') || node.data('title') || node.data('source_text') || 'TextNode')
      : '(node)';
    // Part number for content TextNodes: THIS node's seq minus its SECTION
    // TITLE's seq. Verified against all 10 sections in the corpus — every one
    // is contiguous and starts at part 1.
    //
    // Subtracting the TITLE's seq, rather than using seq raw, is what makes
    // the Hardy poems right: they share one seq space across the work, so His
    // Visitor's first part is seq 6 and The Walk's is seq 11. Raw seq would
    // label them "(part 6)" and "(part 11)".
    //
    // Skipped when the name already carries one — Snow White's parts have
    // "(part N)" hand-authored into their title property, and this must not
    // produce "Snow White (part 1) (part 1)".
    const partNo = textNodePartNumber(node);
    const hasAuthoredPart = /\(\s*part\b/i.test(nodeName);
    const namePlusPart = (partNo != null && !hasAuthoredPart)
      ? `${nodeName} (part ${partNo})`
      : nodeName;

    // Show a chunk position ONLY when there is more than one chunk. Today
    // every node is a single chunk — nothing in the corpus carries
    // %%bd_chunk — and Unified Focus retires chunk-advance for non-root nodes
    // anyway, so this suffix read "(0)" on every card everywhere and told the
    // reader nothing. Worse, a bare "0" invites reading it as a count.
    //
    // If multi-chunk text returns, it shows "(2/5)": 1-based, with the total,
    // so the number says where you are AND how much is left.
    const chunkTotal = (readingState && readingState.chunks)
      ? readingState.chunks.length : 1;
    const label = (chunkIndex != null && chunkTotal > 1)
      ? `${namePlusPart} (${chunkIndex + 1}/${chunkTotal})`
      : namePlusPart;

    const card = createCard({ kind: 'system', label });
    if (!card || !card.body) return;

    // 2026-09-01 — the node's OWN colour on the title, so a reading card says
    // what you are reading as well as that you are reading. A plain passage takes
    // white: its label on the graph is grey body-text, and there is no identity
    // colour to echo. Everything else — cluster, family, gateway, title page —
    // wears the colour it wears on the canvas, inkified, since the stored blend
    // is far too dark to read on the dark head.
    try {
      const lbl = card.el && card.el.querySelector('.card-head-label');
      if (lbl && node && node.data) {
        const isPlainPassage = node.data('type') === 'TextNode' &&
                               !node.data('gateway') && !node.data('section_title');
        lbl.style.color = isPlainPassage
          ? '#ffffff'
          : inkify(node.data('colour'), node.data('inkPurity'));
      }
    } catch (_) {}
    // Tag every chunk card so it stands out in DOM inspection. Uniform
    // stack contrast (top = 1.0, others = 0.7) is now handled by
    // refreshCardOpacities in createCard — no per-chunk override needed.
    if (card.el && card.el.classList) {
      card.el.classList.add('chunk-card');
      if (nodeType === 'TextNode') card.el.classList.add('text-reading');
    }

    const body = card.body;
    renderChunkBody(body, text, hint);
    card.text = text + (hint ? '\n' + hint : '');
    // Scroll the chat stack to the top so the newly-inserted chunk is in
    // view. Without this, if the user has scrolled down to read a long
    // earlier chunk, tapping to the next chunk (or into a new node) leaves
    // the new card off-screen above the scroll position.
    if (chatStackEl) chatStackEl.scrollTop = 0;
    return card;
  }

  // advanceOrNavigate — the one-gesture UX entry point. Every tap on a
  // main-canvas node routes here:
  //   • Fresh node (readingState mismatch)  → set state, show chunk 0
  //   • Same node, chunks remaining          → advance to next chunk
  //   • Same node, past last chunk + descendants  → navigate into node
  //   • Same node, past last chunk + no descendants → silent no-op
  //   • No text at all                       → navigate immediately
  // `opts.textOnly` — SHOW THE NODE'S TEXT AND MOVE NOTHING (2026-10-11).
  //
  // The Back button restores the view perfectly and then shows the WRONG
  // TEXT: it sets activeNodeId and calls markReadNode, so it asserts "you are
  // now reading dest", while the panel goes on showing whatever was there
  // before — which after leaving a collage is the whole collage script, and
  // misleading enough to look like a caching fault.
  //
  // It could not simply call this function, because the card write and the
  // navigation live in it together. textOnly separates them, which is the
  // whole of the fix: the three `navigateInto` calls and the breadcrumb chip
  // are skipped, and everything about reading the node happens as usual.
  //
  // IT ALSO REMOVES A WORSE BUG THAN THE ONE BEING FIXED. navigateInto routes
  // to handleGatewayClick / handleTitlePageTap / expandToNode, and each of
  // those calls saveState — so a Back that navigated would pop one state and
  // push another, the stack would never shrink, and a second press could never
  // reach further back. Verified that advanceOrNavigate saves nowhere else, so
  // suppressing navigateInto suppresses the save with it and no flag is needed.
  function advanceOrNavigate(node, opts) {
    if (!node || !node.length) return;
    const textOnly = !!(opts && opts.textOnly);
    const meta = navNodeMeta(node);
    const nid = node.id();
    // Root is the one node that keeps chunk-advance (the staged boot: message
    // 0 → tap → message 1 + Settling revealed). So the unified one-tap expand
    // never applies to Root, even when UNIFIED_FOCUS is on.
    const isRoot = node.data('type') === 'root';
    // 2026-10-26 — THE NOTICES MOVE FROM ROOT TO ARRIVING. The author: the
    // development notice and the speech offer firing on Root meant Root's own
    // text could not be READ until both dialogs were dismissed. Arriving exists
    // partly to carry them, so Root reads immediately.
    //
    // Matched on the NAME and not a new type, because Arriving is an ordinary
    // Entry — see InformationLayer_Plan_2026-10-26.md for why a new label would
    // have cost six sites, one of them making the node's text unsaveable.
    const isArriving = node.data('type') === 'Entry' &&
                       node.data('name') === 'Arriving';

    // Different node → reset reading state to fresh chunks of the new node.
    // A PRIMED state counts as different: the card was placed at boot without
    // the user asking, so their first tap should read it from the beginning
    // rather than continue from it.
    if (readingState && readingState.primed) readingState = null;
    if (!readingState || readingState.nodeId !== nid) {
      // THE ADDRESS BAR FOLLOWS THE READING, so the URL a visitor copies is
      // always the node in front of them. This is the fresh-open branch, which
      // a Back reaches too (textOnly), so one call covers both routes in.
      syncAddressBar(node);
      // A copy-scope notice names the node it was copied from, so it cannot
      // survive moving to a different one.
      dismissCopyScopeNotice();
      // Breadcrumb chip: add once per node visited, on the FRESH tap only —
      // subsequent chunk-advance taps on the same node don't duplicate the chip.
      const type = node.data('type');
      if (type === 'Entry' || type === 'Family' || type === 'Cluster' || type === 'TextNode') {
        // Not on a Back: restoreState has already placed the chip for dest,
        // and a second would be a crumb for a step nobody took.
        if (!textOnly) addYouChip(node);
      }
      // Reaching Conversations is what unlocks Pair — see updateBackBtn.
      if (type === 'Entry' && node.data('name') === 'Conversations') pairUnlocked = true;
      // 2026-09-29 — Browse shows the PROSE, Create shows the whole script.
      // Every node, not just module ones: it is what makes "BD is pure text in
      // Browse" true by construction. A node that is nothing BUT directives —
      // every module node today — falls back to its name, so the card is never
      // blank while the View button offers the work itself.
      const fullText = node.data('text') || '';
      const rawText  = (bdViewMode === 'create')
        ? fullText
        : (nodeProse(fullText) || node.data('name') || node.data('label') || '');
      const chunks = splitNodeChunks(rawText);   // → [{body, hint}, …]
      const desc   = hasNavDescendants(node);
      // `nav` drives the tap AND the hint together, so a childless cluster
      // cannot navigate while its card still says there is nowhere to go.
      const nav    = navigatesOnTap(node, desc);
      if (chunks.length === 0) {
        // No text at all → still show a single placeholder chunk (hint
        // only, empty body) so EVERY node follows the same "tap to read,
        // tap again to advance" rhythm. Without this, empty-text nodes
        // navigated on a single tap and inconsistency bit users who had
        // learned to double-tap. The `desc` flag steers getChunkHint to
        // the right message ("Tap once more..." vs "no further descendants").
        readingState = { nodeId: nid, chunkIndex: 0, chunks: [{body: '', hint: null}], hasDescendants: nav, cardsByIdx: {} };
        const emptyCard = insertNodeChunkAsCard('', getChunkHint(true, nav, node, isRoot), node, 0);
        if (emptyCard) readingState.cardsByIdx[0] = emptyCard;
        // Unified focus: reveal the neighbourhood on the SAME fresh tap.
        if (!textOnly && UNIFIED_FOCUS && nav && !isRoot) navigateInto(node);
        return;
      }
      readingState = { nodeId: nid, chunkIndex: 0, chunks, hasDescendants: nav, cardsByIdx: {} };
      const isLast = chunks.length === 1;
      const c0     = chunks[0];
      // Decided BEFORE the card is inserted, because inserting it is what
      // speaks. Asking whether to read aloud while already reading aloud is the
      // one thing this dialog must not do.
      // Every visit — see the note above showSpeechIntro. The only conditions
      // left are structural: a real click on Root, the whole text in one card,
      // and somewhere to go afterwards.
      const introWillShow = isArriving && isLast && !bootPriming &&
                            hasNavDescendants(node) && !introShownThisSession;
      // The diagnostic below exists to catch a STRUCTURAL reason the dialogs
      // did not appear, and says so: "if this ever prints again it is the node
      // that is wrong". Having been shown already is not such a reason, so it
      // must not print for that — or it would cry wolf on every return to
      // Arriving and stop being read.
      if (isArriving && !bootPriming && !introWillShow && !introShownThisSession) {
        // Only structural causes remain. If this ever prints again it is the
        // node that is wrong, not anything remembered about the user.
        console.log('[BD] speech intro not shown — isLast=' + isLast +
                    ' hasDesc=' + hasNavDescendants(node) +
                    ' search=' + JSON.stringify(location.search) +
                    '  (asked every visit; only isLast/hasDesc can suppress it)');
      }
      if (introWillShow) speechSuppressed = true;
      // The boot card is a prompt, not the node's text — see ROOT_BOOT_MESSAGE.
      // No hint either: the message IS the instruction, and a cue beneath it
      // would only repeat itself.
      const isBootCard = isRoot && bootPriming;
      const c0Card = insertNodeChunkAsCard(
        isBootCard ? (ARRIVED_VIA_LINK ? ROOT_ARRIVAL_MESSAGE : ROOT_BOOT_MESSAGE)
                  : c0.body,
        isBootCard ? '' : getChunkHint(isLast, nav, node, isRoot),
        node, 0);
      if (introWillShow) speechSuppressed = false;
      if (c0Card) readingState.cardsByIdx[0] = c0Card;
      // Unified focus: text + neighbourhood together, one tap (spec §3).
      // `!isArriving` as well as `!isRoot` (2026-10-26). This fires BEFORE the
      // dialog block below, so without it Arriving would open the graph and
      // THEN show the notices — precisely what that block's own comment says
      // must not happen, since the dialog would compete with a layout
      // animation. Root was already excluded for the same reason; Arriving now
      // inherits it, and the block below does the navigating for both.
      if (!textOnly && UNIFIED_FOCUS && nav && !isRoot && !isArriving) navigateInto(node);
      // Suppressed while priming: see primeRootReading.
      // 2026-09-01 — Root boot, when Root's FIRST chunk is also its LAST.
      //
      // The reveal-Settling rule at the bottom of this function only runs on
      // the chunk-advance path, which needs a second tap. That was fine while
      // Root's text was two chunks. Now that it is one, the fresh tap returns
      // here and the rule below can never fire — leaving Root a dead end with
      // a card telling you to tap a node that was never shown. Same rule, both
      // ends of the function; keep them together if either changes.
      // `isRoot || isArriving`, and the pair is deliberate: this block does TWO
      // jobs — fire the dialogs (via introWillShow, now Arriving's alone) and
      // reveal the node's children. Root still needs the second, or tapping it
      // would leave a card telling you to choose something that was never
      // shown. Narrowing the whole gate to Arriving would have taken Root's
      // reveal away with the dialogs.
      if ((isRoot || isArriving) && isLast && hasNavDescendants(node) && !bootPriming) {
        // First real click on Root: offer speech BEFORE opening the graph, so
        // the dialog is not competing with a layout animation.
        if (introWillShow) {
          rootIntroPending = false;   // consumed — however Arriving was reached
          // Set BEFORE the dialogs open, not in their .then(). They are
          // promises, so a second tap on Arriving while the first notice is
          // still on screen would otherwise pass the test again and stack a
          // second pair of dialogs behind the first.
          introShownThisSession = true;
          // The development notice first: it explains why a control is missing,
          // and that belongs before a question about a different subject.
          showDevNotice().then(() => {
            // A code entered in the dialog has to reach the button immediately;
            // updateBackBtn is what paints it.
            updateBackBtn();
            return showSpeechIntro();
          }).then(async accepted => {
            if (accepted) {
              await enableSpeechFromIntro();
              speak(c0.body, { interrupt: true });
            } else {
              // "Not now" means not now, and ONLY now: nothing is written, so
              // the offer comes back on the next visit. Declining used to be
              // permanent, which is the bug this whole change removes.
              const box = document.getElementById('speak-toggle');
              if (box) box.checked = false;
              speakEnabled = false;
            }
            if (!textOnly) navigateInto(node);
          });
          return;
        }
        if (!textOnly) navigateInto(node);
      }
      return;
    }

    // Unified focus (non-Root): the node is already focused + expanded from
    // the fresh tap, so re-tapping it is a no-op. Chunk-advance and past-last
    // navigation are retired here. Keeps 1 click = 1 breadcrumb (spec §3, D4).
    // Root falls through to the chunk path below so its staged boot still runs.
    if (UNIFIED_FOCUS && !isRoot) return;

    // Same node, past-last tap → navigate or no-op.
    const nextIdx = readingState.chunkIndex + 1;
    if (nextIdx >= readingState.chunks.length) {
      if (readingState.hasDescendants) {
        const target = node; // preserve variable for clarity
        readingState = null;
        navigateInto(target);
      }
      // else: silent no-op — user reads the last chunk again or moves on
      return;
    }

    // Same node, more chunks → advance.
    readingState.chunkIndex = nextIdx;
    const isLast = nextIdx === readingState.chunks.length - 1;
    const cn = readingState.chunks[nextIdx];
    const cnCard = insertNodeChunkAsCard(
      cn.body,
      getChunkHint(isLast, readingState.hasDescendants, node, isRoot),
      node,
      nextIdx
    );
    if (cnCard) {
      readingState.cardsByIdx = readingState.cardsByIdx || {};
      readingState.cardsByIdx[nextIdx] = cnCard;
    }

    // Root boot (unconditional, both modes): on reaching the last message,
    // reveal Settling — Root's sole neighbour — so the user can tap straight
    // into it, matching the "Tap the Settling node to advance" CTA. No extra
    // "navigate" tap needed. navigateInto → expandToNode(root) shows
    // root + Settling and runs the parentIsRoot nav layout.
    if (!textOnly && isRoot && isLast && hasNavDescendants(node)) navigateInto(node);
  }

  // navigateInto — the pure "expand into this node" branch, extracted from
  // handleNodeTap. Called by advanceOrNavigate when the user has tapped
  // past the last chunk of a node that has descendants.
  // Mark one CONTAINS edge out of `parent` as the reader's route and recede the
  // rest. Does nothing unless an edge here carries `reader_route`, so every
  // other view looks exactly as it did.
  //
  // CLEARED FIRST, EVERY TIME. `cy` holds the whole corpus for the life of the
  // page and navigation is hide/show, so a class added in one view is still on
  // that edge in the next one — dimming would follow the reader around the
  // graph. Classes rather than `.style()` for the same reason: inline style on
  // a persistent element leaks and has to be unset by hand.
  function applyReaderRoute(parent) {
    cy.edges().removeClass('reader-route route-dim');
    if (!parent || !parent.length) return;
    const pid = parent.id();
    const out = cy.edges().filter(e =>
      e.data('type') === 'CONTAINS' && e.source().id() === pid);
    const route = out.filter(e => e.data('reader_route'));
    if (!route.length) return;
    route.addClass('reader-route');
    out.difference(route).addClass('route-dim');
    console.log(`[route] ${parent.data('name')}: ${route.length} route edge(s), ` +
                `${out.length - route.length} dimmed`);
  }

  function navigateInto(node) {
    const type = node.data('type');
    if (type === 'Cluster') {
      const target = (clusterEditActive() && editSelectedClusterId && editSelectedClusterId !== node.id())
        ? cy.getElementById(editSelectedClusterId)
        : node;
      expandToCluster(target);
    } else if (type === 'Family') {
      expandToFamily(node);
    } else if (type === 'TextNode' && node.data('gateway')) {
      handleGatewayClick(node);
    } else if (type === 'TextNode' && node.data('section_title')) {
      handleTitlePageTap(node);
    } else {
      expandToNode(node);
    }
  }

  // Legacy routeNodeText — the pre-chunked-UX tap-inserts-text-into-chat
  // path. All main-canvas + breadcrumb taps now go through
  // advanceOrNavigate / insertNodeChunkAsCard instead. Kept only as a
  // safety belt for any residual callsite; the Root-tap boot-helper
  // override that was here is retired.
  function routeNodeText(content, meta) {
    if (chatModeActive) {
      let text = content;
      if (meta && meta.name) {
        const prefix = `Node: ${meta.name}\n`;
        if (text.startsWith(prefix)) text = text.slice(prefix.length);
      }
      // 2026-07-16 — bot-context handling on chat inserts, mirroring
      // setSystemText's default-panel fork (bot_context.md §4.1):
      //   - Paragraph-normalise the block FIRST (works on the canonical
      //     %%bd_ai_read [ … %%bd_] form). Blank lines added before AND
      //     after so the block reads as its own paragraph when it lands
      //     in a chat card.
      //   - THEN apply the curator/user fork against #dev-code (§4.3):
      //       curator view → unnormalizeBotBlocks → block stays as [ … ]
      //       ordinary view → stripBotBlocks → block removed entirely
      //   - Collapse any 3+ run of newlines that either transformation
      //     may leave behind (e.g. strip leaves the blank lines where
      //     the block used to be) and trim edges.
      text = text.replace(/(\s*)(%%bd_ai_read \[[\s\S]*?%%bd_\])(\s*)/g, '\n\n$2\n\n');
      const devCodeEl = document.getElementById('dev-code');
      const curatorView = !!(devCodeEl && devCodeEl.value.trim());
      text = curatorView ? unnormalizeBotBlocks(text) : stripBotBlocks(text);
      text = text.replace(/\n{3,}/g, '\n\n').replace(/^\s+|\s+$/g, '');
      if (meta && meta.name) {
        text = text ? `${meta.name}: ${text}` : `${meta.name}:`;
      }
      setChatText(text);
    } else {
      setSystemText(content, meta);
    }
    // MM1.6 Strategy B — notify the outer scope that a node has been read-
    // tapped. If Player mode is active, the outer handler auto-loads the
    // node's module into the iframe. lastReadNodeId is already up to date
    // (set by markReadNode earlier in the tap chain), so no need to pass id.
    document.dispatchEvent(new Event('bd:node-read'));
  }

  function buildTooltipContent(node) {
    const type = node.data('type');
    const navHeader = name => `Node: ${name}\n`;
    if (type === 'root') {
      const name = node.data('name') || 'ButterflyDreaming';
      return navHeader(name) + (node.data('text') || '');
    }
    if (type === 'Entry' || type === 'Family' || type === 'Cluster') {
      const name = node.data('name') || node.data('label') || '';
      return navHeader(name) + (node.data('text') || '');
    }
    if (type === 'TextNode') {
      const title = node.data('title') || '';
      const work  = node.data('source_text') || '';
      const seq   = node.data('seq');
      const text  = node.data('text') || '';
      const body  = text.split('\n').filter(l => l.trim()).join('\n');
      const showSeq = !node.data('gateway') && !node.data('section_title');
      let header  = title;
      if (work)              header += (header ? ' : ' : '') + work;
      if (showSeq && seq != null) header += (header ? ' : ' : '') + seq;
      return header ? `${header}\n${body}` : body;
    }
    return '';
  }

  function topCard() {
    return cards.length ? cards[cards.length - 1] : null;
  }

  // Most recent local card — chat-side destinations (node-click inserts, copy
  // appends) always target the newest *editable* card, never a system/received
  // card sitting on top of the stack.
  function topLocalCard() {
    for (let i = cards.length - 1; i >= 0; i--) {
      if (cards[i].kind === 'local') return cards[i];
    }
    return null;
  }

  // Post-2026-07-25: no more N=0 ghost. topLocalCard() alone suffices;
  // callers just null-check.

  function createCard({ kind = 'local', label, toHistory = false } = {}) {
    if (!chatStackEl) return null;
    const id        = 'card_' + nextCardSerial;
    nextCardSerial++;
    const serial    = kind === 'local' ? nextLocalSerial++ : null;
    // Starting volume. refreshCardOpacities overrides this as soon as a card
    // lands in a stack, so it only governs the moment between creation and
    // placement — but it was 0.85, which made a new card fade UP, and the flicker
    // read as a rendering fault rather than as an arrival.
    const card      = { id, kind, serial, volume: 1, text: '' };

    const el = document.createElement('div');
    el.className          = 'card ' + kind;
    el.dataset.cardId     = id;
    el.style.opacity      = card.volume;

    const head = document.createElement('div');
    head.className   = 'card-head';
    const headLabel = document.createElement('span');
    headLabel.className = 'card-head-label';
    headLabel.textContent = label !== undefined
      ? label
      : kind === 'local'  ? ('Local (' + serial + ')')
      : kind === 'system' ? 'Helper'
      :                     'Remote';
    head.appendChild(headLabel);

    const body = kind === 'local'
      ? document.createElement('textarea')
      : document.createElement('div');
    body.className = 'card-body';
    if (kind === 'local') {
      body.value = '';
    } else {
      // 2026-07-25 — all card bodies editable by default. Edits are DOM-
      // only (no DB write) so nothing bad happens; the user can rework
      // wording for reading clarity or select-and-copy fragments cleanly.
      // Was contentEditable = 'false' — that blocked in-panel edits on
      // system/received cards, including chunk cards under the new UX.
      body.contentEditable = 'true';
      body.textContent = '';
    }

    el.append(head, body);
    // 2026-08-14 — split-panel insertion: promote the previous "current"
    // card down into History, then land the new card in the empty Current
    // slot. Guard for boot ordering (currentStackEl may not yet be bound
    // if createCard is somehow called before init runs).
    if (toHistory && chatStackEl) {
      // 2026-08-17 — land straight in History (older slot) WITHOUT displacing
      // whatever is in Current. Used for the Player helper card so the node's
      // script card keeps the Current pane.
      chatStackEl.prepend(el);
    } else if (currentStackEl) {
      // 2026-08-17 — Nodes mode is a single scrollable pane: every card stays
      // in #current-stack (no promotion to History). Edit/Player keep the
      // split (newest in Current, previous promoted to History).
      const singlePane = !document.body.classList.contains('edit-active') &&
                         !document.body.classList.contains('player-active');
      if (!singlePane) promoteCurrentToHistory();
      currentStackEl.prepend(el);
      currentStackEl.scrollTop = 0;
    } else {
      chatStackEl.prepend(el);              // fallback to legacy single-stack behaviour
    }
    card.el   = el;
    card.body = body;
    cards.push(card);

    // Local cards drive the Send button's enable state (communications.md §6.1).
    if (kind === 'local') {
      body.addEventListener('input', updateSendBtn);
    }
    updateSendBtn();
    refreshCardOpacities();

    return card;
  }

  // Uniform stack contrast (2026-07-25): whichever card is visually on top
  // (last-pushed to `cards`, which is the DOM's firstElementChild after
  // chatStackEl.prepend) reads at full brightness; every card beneath it
  // reads dimmer, regardless of kind. Called after any card insertion so
  // the previous top demotes automatically.
  function refreshCardOpacities() {
    // 2026-08-17 — opacity is determined by the PANE, not insertion order:
    // History pane (#chat-stack) is always the dimmer version; Current pane
    // (and the Nodes single pane) is always full white. Previously the
    // last-inserted card was bright regardless of pane, which lit the History
    // helper while dimming the Current script.
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      if (!c.el) continue;
      // 2026-09-01 — History was 0.6, which took the head colours down with the
      // text and made the panel read as switched off rather than as past. 0.78
      // still recedes behind the Current card without the whole panel looking
      // disabled.
      const inHistory = !!(chatStackEl && chatStackEl.contains(c.el));
      c.el.style.opacity = inHistory ? '0.78' : '1';
    }
  }

  function setCardText(card, content) {
    if (!card) return;
    if (card.kind === 'local') {
      card.body.value = content;
      try { card.body.setSelectionRange(0, 0); } catch (_) {}
      card.body.scrollTop = 0;
    } else {
      card.body.textContent = content;
    }
    card.text = content;
    // Programmatic value assignment doesn't fire 'input' — re-evaluate Send.
    updateSendBtn();
  }

  function scrollTextareaToInsertPoint(textarea, insertAt) {
    // Use a hidden mirror div to measure the actual rendered y-position of insertAt
    // including wrapped lines (split('\n') alone undercounts when text wraps).
    const style         = getComputedStyle(textarea);
    const lineHeight    = parseFloat(style.lineHeight) || 26;
    const paddingBottom = parseFloat(style.paddingBottom) || 0;

    const mirror = document.createElement('div');
    Object.assign(mirror.style, {
      position:      'absolute',
      visibility:    'hidden',
      top:           '-9999px',
      left:          '0',
      whiteSpace:    'pre-wrap',
      wordWrap:      'break-word',
      overflowWrap:  'break-word',
      boxSizing:     'border-box',
      width:         textarea.clientWidth + 'px',
      paddingTop:    style.paddingTop,
      paddingBottom: style.paddingBottom,
      paddingLeft:   style.paddingLeft,
      paddingRight:  style.paddingRight,
      fontFamily:    style.fontFamily,
      fontSize:      style.fontSize,
      fontWeight:    style.fontWeight,
      fontStyle:     style.fontStyle,
      lineHeight:    style.lineHeight,
      letterSpacing: style.letterSpacing,
    });
    mirror.textContent = textarea.value.substring(0, insertAt);
    document.body.appendChild(mirror);
    const scrollTo = Math.max(0, mirror.offsetHeight - paddingBottom - lineHeight);
    document.body.removeChild(mirror);
    textarea.scrollTop = scrollTo;
  }

  function appendToCard(card, content) {
    if (!card) return;
    // 2026-07-16 — separator between accumulated inserts is now a blank
    // line (\n\n) not a single newline. Strict-append with no delimiter
    // was hard to read when multiple node-taps piled up in one card;
    // paragraph breaks make each insert scannable. Trailing newlines on
    // the previous content are trimmed so the separator is clean.
    const separator = '\n\n';
    if (card.kind === 'local') {
      const current  = card.body.value.replace(/\n+$/, '');
      const prefix   = current.length > 0 ? current + separator : '';
      const insertAt = prefix.length;
      card.body.value = prefix + content;
      card.text = card.body.value;
      // Cursor at the start of the inserted text. No focus() — that would
      // pop up the iOS keyboard on every node click.
      try { card.body.setSelectionRange(insertAt, insertAt); } catch (_) {}
      scrollTextareaToInsertPoint(card.body, insertAt);
    } else {
      const current = card.body.textContent.replace(/\n+$/, '');
      const prefix  = current.length > 0 ? current + separator : '';
      card.body.textContent = prefix + content;
      card.text = card.body.textContent;
    }
    // Programmatic value assignment doesn't fire 'input' — re-evaluate Send.
    updateSendBtn();
  }

  function setChatText(content) {
    const dest = topLocalCard() || createCard({ kind: 'local' });
    if (dest.text) {
      appendToCard(dest, content);
    } else {
      setCardText(dest, content);
    }
  }

  // Per-local-card counter for inbound helper (system) messages —
  // mirrors receivedCountByN for Remote cards. Frozen at receipt:
  // numbering reflects the top local at the moment the message arrived,
  // not whatever the top local is now.
  const helperCountByN = new Map();

  // Inbound helper card (server-emitted). Strict newest-on-top, same as
  // Local and Remote cards — createCard's prepend puts the new helper at
  // the top of the stack.
  //
  // Head label "Helper (N.M)": N = top-local serial at receipt (0 for
  // boot-time messages that arrive before Local (1) exists), M = per-N
  // counter. Same scheme as Remote (N.M) — see prependPartnerCard.
  //
  // 2026-07-16 (late) — dropped the previous "dock below top local"
  // rule. That was legacy A/B-symmetry logic from when helpers were a
  // narrow status-notification channel; under the newer advisory /
  // AI-bot role a helper arriving now IS the most relevant card and
  // should read where the user's eye naturally lands (top). Also
  // matches user's mental model — "newer messages float up".
  // Helper label: 'Helper (N.M)' when a Local exists (N=top local serial,
  // M=count of helpers arrived during Local N's compose window); plain
  // 'Helper' before any Local exists. Post-2026-07-25 no auto-Local at
  // boot, so pre-Local helpers are the norm during the initial batch.
  function prependSystemCard(text, { toHistory = false } = {}) {
    speak(text);
    const top = topLocalCard();
    let label;
    if (top) {
      const parentN = top.serial;
      const m = (helperCountByN.get(parentN) || 0) + 1;
      helperCountByN.set(parentN, m);
      label = 'Helper (' + parentN + '.' + m + ')';
    } else {
      label = 'Helper';
    }
    const sys = createCard({ kind: 'system', label, toHistory });
    if (!sys) return;
    if (sys.body) {
      sys.body.textContent = text;
      sys.text = text;
    }
  }

  // Server's chat_ready signal: initial system batch is in. Post-2026-07-25
  // no auto-Local — the stack starts with just helper cards, and the user
  // creates a Local themselves via New/Edit when they want to compose. Still
  // kick off Root's chunk-0 as the pre-tap onboarding card so the first
  // tap gesture is teachable without any Local present.
  function handleChatReady() {
    if (!readingState) primeRootReading();
  }

  function primeRootReading() {
    const rootNode = cy.nodes('[type="root"]').first();
    if (rootNode && rootNode.length) {
      // 2026-09-05 — Root ALONE on the first screen. Priming used to reveal
      // Settling as a side effect, which let the user click straight past Root
      // and skip the introduction entirely. Root is now the only thing to click.
      bootPriming = true;
      try { advanceOrNavigate(rootNode); } finally { bootPriming = false; }
      // Mark it as PRIMED rather than read. advanceOrNavigate keys off
      // readingState.nodeId, so without this the user's first tap on Root looks
      // like a second tap — it advances (or, with Root down to one chunk, just
      // navigates) instead of reading from the top.
      if (readingState) readingState.primed = true;
    }
  }

  // Per-local-card counter for inbound partner messages
  // (communications.md §4.1). Frozen at receipt: numbering reflects the
  // top local at the moment the message arrived, not whatever the top
  // local is now.
  const receivedCountByN = new Map();

  // Inbound partner card (server-relayed). Teal, non-editable. Head label
  // "Remote (N.M)" — N is the top-local serial at the moment of receipt,
  // M is the per-N counter, so e.g. Remote (2.1) reads as "1st remote
  // message that arrived while Local (2) was on top". Preserves the
  // compose-card association that plain linear numbering lost.
  // Newest on top — createCard's prepend puts it at the absolute top.
  // Partner label: 'Remote (N.M)' when a Local exists (N=top local serial,
  // M=count of Remotes arrived during Local N's compose window); plain
  // 'Remote' before any Local exists. Under the new no-auto-Local model,
  // a paired user who never composes will just see 'Remote' cards.
  function prependPartnerCard(text) {
    speak(text);
    const top = topLocalCard();
    let label;
    if (top) {
      const parentN = top.serial;
      const m = (receivedCountByN.get(parentN) || 0) + 1;
      receivedCountByN.set(parentN, m);
      label = 'Remote (' + parentN + '.' + m + ')';
    } else {
      label = 'Remote';
    }
    const rcv = createCard({ kind: 'received', label });
    if (!rcv) return;
    if (rcv.body) {
      rcv.body.textContent = text;
      rcv.text = text;
    }
  }

  // ── Send / ack plumbing (communications.md §6) ────────────────────────────
  const pendingSends = new Map(); // sendId → card object
  let nextSendId = 1;
  let sendBtnEl = null;

  function setSendBtn(el) { sendBtnEl = el; updateSendBtn(); }

  // Make a re-arrival at a node BD is ALREADY on behave like a first arrival.
  //
  // 2026-09-17 — two pieces of state conspire to make "go back to this node"
  // do nothing at all:
  //
  //   readingState         advanceOrNavigate is a one-gesture toggle, so on a
  //                        node it already names, with chunks exhausted, it
  //                        deliberately returns having done nothing.
  //   lastAutoPlayerNodeId having auto-engaged Player for node X once, it
  //                        never engages for X again. So even a fresh card
  //                        left the user on a graph with no player.
  //
  // Both are correct for what they guard — a finger tapping the same node
  // twice, and repeated updateSendBtn calls dragging someone back into Player
  // after they chose Nodes. Both are wrong for an EXPLICIT request to show a
  // node: the way-back button, or a tap on a module node while out of Player.
  //
  // Cleared HERE, at the moment of the request, and NOT when Player is left.
  // Clearing on exit was the first thing I tried and it is a trap: with
  // readingState still naming the node, the very next updateSendBtn would see
  // a fresh landing and auto-engage Player again, dragging the user straight
  // back in — the exact thing the guard exists to prevent.
  function armFreshOpen(node) {
    if (!node || !node.length) return;
    if (readingState && readingState.nodeId === node.id()) readingState = null;
    lastAutoPlayerNodeId = null;
  }

  // Auto-Player bookkeeping (2026-08-09, reworked 2026-08-19). The original
  // `prevHasModule` was a single sticky boolean, and that was the bug: once a
  // module script reached the top Current card — exactly what the ↓ arrow does
  // — hasModule stayed true for the rest of the session, the false→true edge
  // never came round again, and no later module node ever auto-engaged Player.
  // Key off the module NODE instead, and track the top-card path separately.
  let lastAutoPlayerNodeId = null;   // node we last auto-switched for
  let prevCardHasModule    = false;  // top-card path only (pasted script)
  function updateSendBtn() {
    const top = topLocalCard();
    const text = top && top.body ? top.body.value : '';
    if (sendBtnEl) sendBtnEl.disabled = !pairingState.active || !text.trim();

    // Player radio visibility. Two paths:
    //  1. Legacy: user pasted / typed a module script into the top local
    //     textarea — check `text` above.
    //  2. Chunked UX (2026-07-24): user tapped a module TextNode; its
    //     full text lives on node.data('text') via readingState.nodeId,
    //     not in any editable card. Check the node text directly.
    // If either path finds a %%bd_module directive, show + enable Player.
    // If neither, hide + disable; if we're currently in Player mode when
    // the module disappears, force back to Nodes via bd:force-nodes-mode.
    // 2026-09-29 — this drove a Player RADIO until the modes became two. It
    // now drives the LAYOUT directly and leaves the mode alone, which is the
    // whole change: arriving at a module node is a layout consequence, not a
    // mode switch. setModuleLayout early-returns when nothing changed, and
    // this function runs often, so the repetition costs nothing.
    {
      const MODULE_RE = /^%%bd_module\s+\S+/m;
      // Two independent sources, kept apart so the auto-switch can key off the
      // node while the enable/disable state still honours a pasted script.
      const cardHasModule = MODULE_RE.test(text);
      let nodeHasModule = false;
      let moduleNodeId  = null;
      if (readingState && readingState.nodeId) {
        const rn = cy.getElementById(readingState.nodeId);
        if (rn && rn.length && MODULE_RE.test(rn.data('text') || '')) {
          nodeHasModule = true;
          moduleNodeId  = readingState.nodeId;
        }
      }
      const hasModule = cardHasModule || nodeHasModule;
      // ── DOES IT HAVE STEPPERS? (2026-10-26) ─────────────────────────────
      //
      // `hasModule` is too loose to answer that, and the Settling Meditation
      // showed why: MODULE_RE matches ANY `%%bd_module`, including
      // `%%bd_module text`, so a text-only collage counts as having a module.
      // The Player helper card then told the author that "the script controls
      // the pattern and the steppers can synchronise" — on a node with no
      // pattern and no steppers — and prependSystemCard SPEAKS, so with Speak
      // on it read that out at the end of a meditation.
      //
      // getModuleKind is the discriminator: it answers 'visual' or 'music' for
      // a real module and nothing for `text`. Both sources are consulted, since
      // a pasted script and the node itself can disagree.
      //
      // EVERY module line, not parseModuleId's FIRST. bd_Collage_002 opens with
      // `%%bd_module text` and carries Kolam3D and DroneFrac after it, so
      // asking only the first block would have called that collage
      // stepper-less and taken its helper away — a fix introducing the
      // mirror of the bug it fixed.
      {
        const anyStepperModule = (t) => (String(t || '').match(/^%%bd_module[ \t]+\S+/gm) || [])
          .some(line => !!getModuleKind(line.replace(/^%%bd_module[ \t]+/, '')));
        let nodeText = '';
        if (moduleNodeId) {
          const rn2 = cy.getElementById(moduleNodeId);
          if (rn2 && rn2.length) nodeText = rn2.data('text') || '';
        }
        bdNodeHasSteppers = anyStepperModule(text) || anyStepperModule(nodeText);
      }
      // The module went away while its layout was showing — drop back to the
      // graph, keeping whatever mode the user is in.
      if (!hasModule && moduleLayoutActive()) {
        document.dispatchEvent(new CustomEvent('bd:force-nodes-mode'));
      }
      // Auto-switch to Player when a module script "lands". Two ways:
      //   · the user read-taps a module NODE we haven't auto-switched for yet
      //     (keyed by node id, so a second module node fires again, and so
      //     does returning to the first one after reading something else);
      //   · a script is pasted into the top card while no module node is in
      //     play — the original false→true edge, kept for that path only.
      // Manual Nodes selection is still respected: while the reading node is
      // unchanged its id already equals lastAutoPlayerNodeId, so the repeated
      // updateSendBtn calls can't drag the user back into Player.
      const landedOnModuleNode = nodeHasModule && moduleNodeId !== lastAutoPlayerNodeId;
      // ── A COLLAGE IN THE CARD DOES NOT RAISE THE MODULE LAYOUT ────────
      // (2026-10-11, plan §8.3.) A collage has no page preview in v2 — it is
      // read in the card and shown in View — so raising the layout for one puts
      // a module on screen that is NOT the collage, which is the half-state
      // this whole question started from.
      //
      // It also fixes a misfire the log had been showing all along: pressing
      // Collage on a text passage logged "module layout for pasted script",
      // because BD's own write into the card looks exactly like a paste to this
      // test. A collage is never the thing this path is for.
      const cardIsCollage      = !!parseCollage(text);
      const pastedIntoTopCard  = !nodeHasModule && cardHasModule &&
                                 !prevCardHasModule && !cardIsCollage;
      // 2026-09-29 — no longer switches the MODE. Browse is where a collage is
      // read, and a tap on a module node hijacking the screen is the opposite
      // of browsing. So the module appears when you are in Create and not
      // before; Browse offers the View button instead and stays text.
      //
      // bdNodeHasModule is remembered so that PRESSING Create while standing on
      // a module node brings the module up — the mode change consults it.
      bdNodeHasModule = hasModule;
      if ((landedOnModuleNode || pastedIntoTopCard) && !moduleLayoutActive()
          && bdViewMode === 'create') {
        console.log('[auto-create] module layout for',
                    moduleNodeId ? ('node ' + moduleNodeId) : 'pasted script');
        setModuleLayout(true);
      }
      // The View button is offered whenever a module is in play, in EITHER
      // mode — it is how Browse reaches the work without giving up the graph.
      const hadModuleClass = document.body.classList.contains('module-node');
      document.body.classList.toggle('module-node', hasModule);

      // ── VIEW ON A TEXT NODE (2026-10-09) ────────────────────────────────
      // A text node has no module, so `module-node` is false and #jb-right —
      // which holds View — stays hidden. But View on text is wanted: the
      // node's prose, large and centred, with its reference in dim grey so the
      // collage's Merge can name what it took later.
      //
      // Its own class rather than widening `module-node`, because the two are
      // not the same claim and #jb-right holds DEVICE as well: there is
      // nothing for another screen to watch on a text node, so that button is
      // hidden here rather than offered and inert.
      //
      // CREATE ONLY for now, by the author's decision. The module case is
      // offered in both modes; direct View from Browse is wanted later and is
      // one condition away.
      //
      // Gated on there being PROSE rather than on text existing at all: a node
      // that is nothing but directives shows only its name in Browse, and
      // offering to present that full-screen would be offering nothing.
      let textNodeForView = false;
      if (!hasModule && readingState && readingState.nodeId) {
        const rn = cy.getElementById(readingState.nodeId);
        if (rn && rn.length) {
          textNodeForView = !!(nodeProse(rn.data('text') || '') || '').trim();
        }
      }
      // 2026-10-26 — NO LONGER GATED ON CREATE. The author: "I don't see why we
      // can't have the text nodes renderable by View". Nothing in View needs
      // Create: it reads the node's prose into a full-screen panel, which is a
      // reading surface rather than an authoring one, and the Browse reader is
      // the one most likely to want it.
      //
      // Collage does NOT come along, which is the author's other requirement:
      // #collage-btn sits inside #jb-right but carries its own
      // `body:not(.edit-active):not(.player-active)` rule, so revealing the
      // group in Browse still leaves Collage hidden. Device is likewise hidden
      // on a text node by `body.text-node #send-to-device-btn`.
      document.body.classList.toggle('text-node', textNodeForView);

      // 2026-09-29 — ONE-SHOT GEOMETRY PROBE for the Jump Bar.
      //
      // Reported on iOS: View and Device sit beside Local instead of at the
      // right edge, though `margin-left: auto` on #jb-right is the correct tool
      // and the nesting is right. margin-left:auto only pushes when there IS
      // free space, so the question is whether the bar overflows — and this
      // file's own history says not to answer that by arithmetic. Six rounds of
      // correct measurements on the invisible copy buttons were settled by one
      // call to elementFromPoint; the rule since is MEASURE, DON'T MODEL.
      //
      // Fires only on the false -> true edge, so it costs nothing while
      // browsing and cannot flood the log.
      if (hasModule && !hadModuleClass) {
        try {
          const bar = document.getElementById('bd-toppanel');
          const right = document.getElementById('jb-right');
          if (bar && right) {
            const kids = [...bar.children]
              .filter(el => getComputedStyle(el).display !== 'none')
              .map(el => el.id + ':' + Math.round(el.getBoundingClientRect().width))
              .join(' ');
            const br = bar.getBoundingClientRect(), rr = right.getBoundingClientRect();
            console.log('[JB] bar w=' + Math.round(br.width) +
                        ' scrollW=' + bar.scrollWidth +
                        (bar.scrollWidth > Math.ceil(br.width) ? ' OVERFLOWS' : ' fits') +
                        ' | jb-right left=' + Math.round(rr.left - br.left) +
                        ' w=' + Math.round(rr.width) +
                        ' gapToEdge=' + Math.round(br.right - rr.right) +
                        ' | visible: ' + kids);
          }
        } catch (_) {}
      }
      // Remember what we acted on. Reading a NON-module node clears the key, so
      // coming back to a module node counts as a fresh landing.
      lastAutoPlayerNodeId = nodeHasModule ? moduleNodeId : null;
      prevCardHasModule    = cardHasModule;
    }
  }

  // Click-time send: read the *current* textarea value (card.text isn't synced
  // on direct user typing). Returns true if the WS frame went out.
  function sendTopLocalCard() {
    const top = topLocalCard();
    if (!top || !top.body) return false;
    const text = top.body.value;
    if (!text.trim()) return false;
    const wsNow = wsRef.current;
    if (!wsNow || !wsNow.connected) return false;
    const sendId = 'send_' + (nextSendId++);
    pendingSends.set(sendId, top);
    wsNow.emit('msg', { type: 'buddy_card', sendId, text });
    return true;
  }

  function fmtDeliveredAt(iso) {
    const d = new Date(iso);
    const pad = n => String(n).padStart(2, '0');
    return 'delivered ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  // Stamp the matching card on `buddy_card_ack`. Overwrites any prior stamp
  // so a re-sent card shows only the most recent delivery time (§6.5).
  function handleBuddyCardAck(msg) {
    const card = pendingSends.get(msg.sendId);
    if (!card) return;
    pendingSends.delete(msg.sendId);
    if (!card.el) return;
    const head = card.el.querySelector('.card-head');
    if (!head) return;
    let stamp = head.querySelector('.card-delivered');
    if (!stamp) {
      stamp = document.createElement('span');
      stamp.className = 'card-delivered';
      head.appendChild(stamp);
    }
    stamp.textContent = fmtDeliveredAt(msg.deliveredAt);
  }

  function positionTooltip(x, y) {
    const pad = 14;
    const tw = tooltip.offsetWidth;
    const th = tooltip.offsetHeight;
    let left = x + pad;
    let top  = y + pad;
    if (left + tw > window.innerWidth  - pad) left = x - tw - pad;
    if (left < pad) left = pad;
    if (top  + th > window.innerHeight - pad) top  = y - th - pad;
    if (top < BARS_BOTTOM) top = BARS_BOTTOM;
    tooltip.style.left = left + 'px';
    tooltip.style.top  = top  + 'px';
  }

  function positionTooltipTouch(node) {
    const pos = node.renderedPosition();
    const th = tooltip.offsetHeight;
    let top = pos.y - 80;
    if (top < BARS_BOTTOM) top = pos.y + 80;
    if (top + th > window.innerHeight - 10) top = window.innerHeight - th - 10;
    tooltip.style.left = '14px';
    tooltip.style.top  = top + 'px';
  }

  function showTooltip(node, x, y, isTouch) {
    const content = buildTooltipContent(node);
    if (!content) return;
    tooltip.textContent = content;
    tooltip.style.display = 'block';
    tooltipNodeId = node.id();
    if (isTouch) positionTooltipTouch(node);
    else positionTooltip(x, y);
  }

  function hideTooltip() {
    clearTimeout(dwellTimer);
    dwellTimer = null;
    tooltip.style.display = 'none';
    tooltipNodeId = null;
  }

  function startDwell(node, x, y, isTouch) {
    clearTimeout(dwellTimer);
    dwellTimer = setTimeout(() => showTooltip(node, x, y, isTouch), DWELL_MS);
  }

  function cancelDwell() {
    clearTimeout(dwellTimer);
    dwellTimer = null;
  }

  // Touch hold dwell (tapstart held 400ms without move)
  cy.on('tapstart', 'node', evt => {
    if (!isTouchEvent(evt)) return;
    markRecentTouch();
    if (!buildTooltipContent(evt.target)) return;
    const rp = evt.renderedPosition;
    startDwell(evt.target, rp.x, rp.y, true);
  });

  cy.on('tapend', 'node', evt => {
    if (isTouchEvent(evt)) cancelDwell();
  });

  cy.on('tapdrag', evt => { if (isTouchEvent(evt)) cancelDwell(); });

  // History (for collapse)

  const backBtn = document.getElementById('back-btn');

  // 2026-08-27 — the Back button now WEARS the node it will return you to.
  //
  // This is the PN control of corner_controls_plan.md step 2. The plan had it
  // as a NEW DOM control with its own stack, until the user asked whether the
  // PN is simply this button carrying the previous node's style. It is — and
  // this button's stack already POPS (saveState/restoreState), which the
  // parallel `prevReadNodeId` history built beside it did not, and that missing
  // pop was the whole of the A->B->A->B oscillation.
  //
  // So step 2 is APPEARANCE ONLY. No new stack, no new click handler, no
  // recording. The button already went to the right place; it just never said
  // where that was.

  // Black or white ink, chosen by measured luminance rather than by eye. The
  // family palette spans a wide lightness range, so no single ink works for all
  // of it — and the user relies on luminance contrast rather than hue, which
  // makes guessing this the wrong move specifically here.
  const INK_DARK = '#1a1a20', INK_DARK_L = 0.0106;   // relative luminance of INK_DARK
  function readableInk(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!m) return INK_DARK;
    const v = parseInt(m[1], 16);
    const lin = c => (c /= 255) <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    const L = 0.2126 * lin((v >> 16) & 255) + 0.7152 * lin((v >> 8) & 255) + 0.0722 * lin(v & 255);
    const vsWhite = 1.05 / (L + 0.05);
    const vsDark  = (L + 0.05) / (INK_DARK_L + 0.05);
    return vsWhite > vsDark ? '#ffffff' : INK_DARK;
  }

  function updateBackBtn() {
    // 2026-08-31 — this names WHERE YOU ARE, not where Back would take you.
    //
    // The graph stopped marking your own centre when the rings went achromatic,
    // on the reasoning that you had just clicked it and the reading panel names
    // it anyway. In practice that left nothing to glance at — and the button was
    // naming a DIFFERENT node, which is what made the behaviour confusing.
    //
    // Pressing it still goes back, so the label and the action disagree. That is
    // accepted deliberately: the back behaviour is learned in a few presses,
    // while "where am I" is asked constantly. The arrow is dropped for the same
    // reason — a left arrow after the name would claim the name was the
    // destination.
    const here = (lastReadNodeId && lastReadNodeCy === cy)
      ? cy.getElementById(lastReadNodeId) : null;
    const show = !!(here && here.length);
    backBtn.classList.toggle('visible', show);

    // 2026-09-05 — Pair waits for CONVERSATIONS, not merely for a first tap.
    // It used to unlock the moment the Local button appeared. Two reasons to
    // move it: the space belongs to the download note until then, and a Remote
    // offered on the opening screen is one the user has no position to share
    // into. pairUnlocked is now set where Conversations is entered.
    //
    // Still a LATCH — once up it stays, since a Pair button vanishing
    // mid-session, possibly mid-pair, is worse than one that arrived early.
    // This sits ABOVE the early return so it runs even when Local has nothing
    // to show.
    // 2026-09-08 — pairing now ALSO requires the curation code.
    //
    // BD is publicly reachable and there is no content screening yet, so it is
    // not fit for public pairing. Restoring the dev-code gate that was dropped
    // when Pair folded into Chat closes that off until screening exists.
    //
    // The pair state itself keeps the button alive: clearing the field while
    // paired must not strand someone mid-session with no way to leave.
    const pairBtn = document.getElementById('chat-btn');
    if (pairBtn) {
      const pairAllowed = pairUnlocked &&
        (pairCodePresent() || pairingState.active || pairingState.waiting);
      pairBtn.style.display = pairAllowed ? '' : 'none';
      pairBtn.disabled      = !pairAllowed;
    }

    if (!show) return;

    // 2026-08-31 — the border is left to the stylesheet now. It carries STATE,
    // achromatically, exactly as the rings do; only the background still takes a
    // colour, because that is the node's CONTENT.
    paintNodeButton(backBtn, here, '', 'Local:');
    // Dimmed when there is nowhere to go back TO, so the readout survives while
    // the action's availability stays honest — the same treatment the Remote
    // control gets when you are already standing on its node.
    const canGoBack = history.length > 0;
    backBtn.style.opacity = canGoBack ? '' : '0.45';
    backBtn.style.cursor  = canGoBack ? 'pointer' : 'default';
  }

  // Shared by every corner control, so PN, BN and GN cannot drift apart in
  // appearance. `suffix` is an optional glyph placed AFTER the label — the
  // user's rule, and it is a good one: a left-pointing arrow after the word
  // points AT the word, reading "go to this", where leading it points away
  // from the name and reads as a description of where you already are.
  function paintNodeButton(btn, node, suffix, role) {
    // bnBaseColour, NOT data('colour') — the same distinction the blue radial
    // fill already had to make. Several node types set background-color
    // literally in the stylesheet and never touch the data field: gateway
    // TextNodes render WHITE with black text but carry colour:null, so reading
    // the data field painted the button the dark fallback instead. The root
    // node, the Gateways square and the snake view's inline fills are all the
    // same, and a control that stands for a node must wear what that node
    // actually looks like or it stops being recognisable — which is the whole
    // job it has.
    const colour = bnBaseColour(node);
    const full   = String(node.data('display_name') || node.data('name') || '');
    // truncateChipLabel FLATTENS whitespace before measuring — load-bearing,
    // since Cluster display_name carries real newlines ("Loss\nLonging") and a
    // length test on the raw string passes while the render is wrong.
    const label  = truncateChipLabel(full);

    // Two lines: a quiet role prefix over the node's name. Built as DOM nodes,
    // not innerHTML — display_name comes from the database and is not ours to
    // trust with markup, and textContent needs no escaping to be safe.
    btn.textContent = '';
    const roleEl = document.createElement('span');
    roleEl.className = 'btn-role';
    roleEl.textContent = role || '';
    const nameEl = document.createElement('span');
    nameEl.className = 'btn-name';
    nameEl.textContent = label ? (suffix ? label + ' ' + suffix : label) : (suffix || '');
    btn.append(roleEl, nameEl);
    btn.style.background = colour;
    btn.style.color      = readableInk(colour);
    // 2026-09-01 — the Gateways special case is gone: it was the corpus's one
    // square node and is now a circle like the Families, so there is no square
    // left to signal. Everything that can reach a corner is round in some
    // degree, and none of those shapes survive being drawn 20px high — rounding
    // is the honest half of the shape signal, and the colour carries the rest.
    btn.style.borderRadius = '6px';
    btn.title = full.replace(/\s+/g, ' ');   // the untruncated name, on hover
  }

  // 2026-08-31 — a ROUTE VIEW is not a place to come back to.
  //
  // saveState records whatever is visible, and leaving a route by TAPPING a node
  // clears the route's state while its nodes are still on screen — so the expand
  // that followed captured the hop diagram as the view Back would restore. The
  // user spotted it: pressing Back after touring a route brought the route back.
  //
  // showRouteToPartner already saved the view you were in BEFORE the route, so
  // suppressing this one save leaves that on top of the history, which is the
  // view you actually want returned. The route is transparent to Back rather
  // than a stop on it.
  let skipNextSave = false;

  function saveState() {
    if (skipNextSave) { skipNextSave = false; updateBackBtn(); return; }
    const focusEl = activeNodeId ? cy.getElementById(activeNodeId) : null;
    const chipNode = (focusEl && focusEl.length) ? focusEl : lastParentNode;
    history.push({ ids: cy.elements(':visible').map(el => el.id()), parent: lastParentNode, chipNode });
    updateBackBtn();
  }

  function restoreState() {
    if (history.length === 0) return false;
    exitSnakeView();
    exitRouteView();
    gatewayTopPair = null;
    const state = history.pop();
    const ids = new Set(state.ids);
    lastParentNode = state.parent;
    activeNodeId = null;
    cy.elements().hide();
    scheduleBlueReassert();   // §5 — survive this view change
    cy.elements().filter(el => ids.has(el.id())).show();
    runLayout(cy, lastParentNode);
    updateBackBtn();
    const dest = state.chipNode || state.parent;
    if (dest && dest.length) {
      const ptype = dest.data('type');
      if (ptype === 'Entry' || ptype === 'Family' || ptype === 'Cluster' || ptype === 'TextNode') addYouChip(dest);
      // 2026-08-27 — restore the SELECTION too, not only the view. Back used to
      // null activeNodeId, which was tolerable while Back only ever meant
      // "collapse to the parent": there was no particular node to come back to.
      // Returning across a BN jump is different — you were reading something
      // specific — and arriving with nothing selected loses the amber ring and
      // leaves Unified Focus with nothing to focus. Guarded on visible() so a
      // node the restored view does not show cannot become the selection.
      if (dest.visible()) {
        activeNodeId = dest.id();
        markReadNode(dest, cy);
        // AND SHOW ITS TEXT. Back restored the view; this makes the panel agree
        // with it. textOnly, so not one node moves — the view you came back to
        // is the view you keep.
        try { advanceOrNavigate(dest, { textOnly: true }); } catch (_) {}
      }

      // Arrived back at Root without ever having had its opening — a deep-link
      // visitor who wandered first. restoreState restores the VIEW only: no
      // card, no dev notice, no speech offer, because in ordinary use you saw
      // all three on the way out. Run it now, so reaching Root is the same
      // experience however you got there.
      // 2026-10-26 — ARRIVING, not Root, now that the notices live there. Left
      // pointing at Root, a visitor who arrived by a /n/<uuid> link and pressed
      // Local would reach Root, see its text, and never meet the development
      // notice at all — they would have to click on into Arriving for it.
      if (rootIntroPending && dest.data('type') === 'Entry' &&
          dest.data('name') === 'Arriving') {
        rootIntroPending = false;
        advanceOrNavigate(dest);
      }
    }
    return true;
  }

  // 2026-09-13 — consumed by the FIRST Local press after a deep-link arrival.


  // Plain Back. The deep-link arrival now records Root as a real step
  // (jumpToNode in handleReturnFromStandalone), so there is a trail to walk and
  // no special case is needed here. Root's opening is attached to Root, in
  // restoreState, rather than to this button.
  backBtn.addEventListener('click', () => {
    // Local found: the retrace reminder has done its job (retraceHintFor).
    retraceHintUsed = true; retraceHintHide();
    restoreState();
  });

  // Expand

  function clearFamilyView() {
    cy.$('.family-view').removeClass('family-view');
  }

  function expandToNode(node) {
    gatewayTopPair = null;
    clearFamilyView();
    exitSnakeView();
    saveState();
    activeNodeId = node.id();
    // Make every expand a first-class hint context: track the node as
    // lastParentNode AND pass it to runLayout. Previously this was only
    // set on Family/Cluster expand — so clicking Root/Entry (e.g.
    // Conversations) or a TextNode left lastParentNode either null
    // ("tap a family first" on Write) or stale from a prior Family view
    // (Write silently captured against edges that aren't even visible).
    // Passing the node into runLayout also enables hint restore on
    // reload for these tiers, symmetric with the Cluster-expand fix.
    lastParentNode = node;
    cy.elements().hide();
    scheduleBlueReassert();   // §5 — survive this view change

    if (node.data('type') === 'root') {
      // Root click: show root + its real Neo4j neighbours (Family nodes + invisible edges)
      node.closedNeighborhood().show();
    } else {
      // One-hop rule: show node + immediate neighbours
      node.show();
      node.closedNeighborhood()
        .filter(el => el.data('type') !== '__root_edge__')
        .show();
    }
    applyReaderRoute(node);

    runLayout(cy, node);
  }

  function expandToFamily(familyNode) {
    gatewayTopPair = null;
    clearFamilyView();
    saveState();
    lastParentNode = familyNode;
    activeNodeId = familyNode.id();
    cy.elements().hide();
    scheduleBlueReassert();   // §5 — survive this view change
    familyNode.show();

    // Show all DESCENDS_FROM edges connected to this family (both directions)
    // and their neighbouring nodes — gives Conversations context above and Buds below
    const descEdges = familyNode.connectedEdges('[type="DESCENDS_FROM"]');
    descEdges.show();
    descEdges.connectedNodes().show();

    runLayout(cy, familyNode);
  }

  function expandChildLevel() {
    // For a TextNode repeated click: reveal one more level of CHILD relationships
    saveState();
    cy.nodes('[type="TextNode"]:visible').forEach(tn => {
      const childEdges = tn.connectedEdges('[type="CHILD"]');
      childEdges.show();
      childEdges.connectedNodes().show();
    });
    runLayout(cy);
  }

  function expandToCluster(clusterNode) {
    gatewayTopPair = null;
    clearFamilyView();
    exitSnakeView();
    cy.$('node[type="Cluster"].active-cluster').removeClass('active-cluster');
    clusterNode.addClass('active-cluster');
    lastClusterNode = clusterNode;
    FILTER_CLUSTER_ID = clusterNode.id();
    // The dev-write button captures hint_x/hint_y for lastParentNode's child
    // edges. Cluster expand IS a first-class hint context (its gateways and
    // Family parents are the "children" to arrange), so lastParentNode has
    // to be the cluster — otherwise Write would silently record positions
    // against whatever previous parent was set (e.g. the containing Family).
    lastParentNode = clusterNode;
    currentClusterColour = clusterNode.data('colour');
    saveState();
    activeNodeId = clusterNode.id();
    cy.elements().hide();
    scheduleBlueReassert();   // §5 — survive this view change

    clusterNode.show();
    clusterNode.connectedEdges().forEach(edge => {
      const other = edge.source().id() === clusterNode.id() ? edge.target() : edge.source();
      if (other.data('type') === 'Family') { edge.show(); other.show(); }
    });

    // Show gateway nodes connected via CONTAINS_CLUSTER, with chapter counts as badges
    const gwEdges = clusterNode.incomers('edge[type="CONTAINS_CLUSTER"]');
    gwEdges.forEach(edge => {
      const gw = edge.source();
      gw.show();
      gw.data('n_r', edge.data('count') || 0);
      addBadge(gw);
    });

    cy.edges().filter(e =>
      e.source().visible() && e.target().visible() && e.data('type') !== 'CHILD'
    ).show();

    // Pass the cluster as parentNode so runLayout's hint scan finds edges
    // touching it and can restore hint-based positions (previously null, so
    // hint mode was always 'force' on cluster expand — no restore).
    runLayout(cy, clusterNode);

    // 2026-08-17 — re-apply the white active-node border. The tap handler runs
    // markReadNode(cluster) BEFORE this expand, but exitSnakeView() above wipes
    // border styles off ALL Cluster nodes — so the just-set border was lost on
    // the first tap (a second, no-op same-node tap re-set it). Re-mark here so
    // the border lands on the very first cluster tap.
    markReadNode(clusterNode, cy);

    // 2026-08-23 — REMOVED: a deferred fallback that put every gateway in a
    // single row at clusterY + 150, 500ms after this function returned.
    //
    // It dated from before runLayout placed gateways at all, and it was the
    // real cause of "the block floats down into a line": the seq-grid branch
    // laid out a compact block, and half a second later this silently
    // overwrote it. Every attempt to fix the block — reshaping the seed,
    // retuning fCoSE, pinning the nodes — was being undone by a second writer
    // nobody was looking at.
    //
    // Its own guard could never fire: it skipped only when a gateway edge
    // carried a bare hint_x/hint_y, and CONTAINS_CLUSTER edges carry no hints
    // at all. So the row was applied on EVERY cluster expand, unconditionally.
    //
    // runLayout's seq-grid branch now seeds the gateways in a square-ish block
    // and pins them, so there is nothing left for a fallback to fall back to.
    // The cy.fit it also did is covered by the layout's own fit:true and the
    // layoutstop handler.
  }

  // The gateway and cluster held above the content, or null. Cleared by every
  // other view builder, so the placement cannot leak into a view it was never
  // meant for.
  let gatewayTopPair = null;

  function placeGatewayTopPair() {
    if (!gatewayTopPair) return;
    const { gw, cluster } = gatewayTopPair;
    if (!gw || !gw.length || !cluster || !cluster.length) return;
    if (!gw.visible() || !cluster.visible()) return;
    const content = cy.nodes(':visible').difference(gw.union(cluster));
    if (!content.length) return;
    const bb   = content.boundingBox();   // the CONTENT, never cy.extent()
    const y    = bb.y1 - 86;
    const midX = (bb.x1 + bb.x2) / 2;
    gw.position({ x: midX - 105, y });        // the work, left
    cluster.position({ x: midX + 105, y });   // the theme, right
  }

  async function handleGatewayClick(node) {
    gatewayTopPair = null;
    // 2026-08-27 — this used to read `if (!lastClusterNode)`, and that one
    // condition carried two faults the user found as "sometimes clicking a
    // gateway shows a tableau of 70+ clusters".
    //
    // lastClusterNode is written ONLY by expandToCluster and never cleared, so:
    //
    //  1. Cold — before any cluster has been visited it is null, and the click
    //     fell through to expandToNode, whose one-hop rule shows the gateway's
    //     ENTIRE neighbourhood: up to 48 clusters plus every chunk TextNode.
    //     Hence "sometimes", and hence "not usually" — normally you have been
    //     through a cluster first.
    //  2. Stale — it is whatever cluster you saw LAST, which may belong to a
    //     different work. The query then finds no chunk of THIS work in THAT
    //     cluster, and the focused view collapses to two nodes with no
    //     explanation. Quieter than fault 1 and probably read as "did nothing".
    //
    // So the context is now VALIDATED rather than assumed: use it only when
    // this gateway actually contains it.
    const ctxValid = !!(lastClusterNode && lastClusterNode.length &&
      node.outgoers('edge[type="CONTAINS_CLUSTER"]').targets()
          .some(c => c.id() === lastClusterNode.id()));

    if (!ctxValid) {
      // 2026-08-31 — no cluster context, so this is someone ENTERING THE WORK
      // (from the Gateways hub, typically). Show the way IN: the gateway and its
      // title page, which is its single CHILD.
      //
      // This replaces a "work's themes" view I added a few days ago, which showed
      // the gateway's CONTAINS_CLUSTER clusters — up to 48 of them for the Tao Te
      // Ching. That was better than the whole neighbourhood it replaced, but it
      // was still a wall, and it was a DEAD END: nothing about a list of themes
      // tells you how to start reading. It also dropped the title node
      // altogether, which is what the user noticed was missing.
      //
      // The title page is the reading entrance — tapping it gathers the work's
      // passages into the spine (handleTitlePageTap) — so gateway -> title ->
      // passages is the path, and this shows the first step of it.
      exitSnakeView();
      saveState();
      activeNodeId = node.id();
      lastParentNode = node;
      cy.elements().hide();
      scheduleBlueReassert();
      node.show();
      // 2026-08-31 — the work's sections. CONTAINS_SECTION when the graph has
      // it, source_text otherwise.
      //
      // CHILD is the linear reading spine — seq n to seq n+1 — so a gateway's
      // CHILD reaches only the FIRST title and the rest are one hop at a time
      // along the whole work. That is why only one section showed. It also means
      // "contains this section" was never a relation the graph had: Grimms
      // expressed it by hanging a second CHILD off its gateway, which conflated
      // two meanings in one edge type.
      //
      // CONTAINS_SECTION is that relation, named to match CONTAINS_CLUSTER. The
      // source_text fallback keeps this correct before the edges exist, and for
      // any work ingested without them.
      const work = node.data('source_text');
      const viaEdge = node.outgoers('edge[type="CONTAINS_SECTION"]').targets();
      const titles = viaEdge.length
        ? viaEdge
        : (work
            ? cy.nodes('node[type="TextNode"]').filter(n =>
                n.data('section_title') && n.data('source_text') === work)
            : cy.collection());
      // ── A MODULE GATEWAY HAS NO SECTIONS (fixed 2026-10-08) ─────────────
      // `titles` is empty for all FIVE module gateways — verified, not assumed:
      // every bd_* gateway has zero CONTAINS_SECTION edges and no section_title
      // node naming it as its source_text. So this branch showed the gateway
      // ALONE, reported as "Kolam3D from Gateway was registering no children at
      // all". It had been true of every module since they were ingested; the
      // Cluster route (Conversation -> Arts -> Graphics -> Kolam3D) works and is
      // how they have always been reached.
      //
      // The fallback is the gateway's own CHILD targets, and it is not a second
      // idea of what a section is: a module gateway's children ARE its content,
      // there is no title page between them, and the CHILD edge genuinely
      // exists — so drawing it claims nothing the graph does not. A work with
      // sections is untouched, because `titles` is non-empty there.
      const shown = titles.length
        ? titles
        : node.outgoers('edge[type="CHILD"]').targets();
      shown.show();
      // Only edges that genuinely exist between what is shown — which is the
      // gateway's link to the first title. The others connect through passages
      // that are not in this view, and inventing a line to them would be a claim
      // the graph does not make.
      node.edgesWith(shown).show();
      runLayout(cy, node);
      markReadNode(node, cy);
      return;
    }

    const work = node.data('source_text');
    const clusterName = lastClusterNode.data('name');
    let records;
    try {
      records = await safeQuery('gwClick',
        'MATCH (n:TextNode {source_text: $work, gateway: false})-[r]->(c:Cluster {name: $clusterName}) ' +
        'RETURN n, r',
        { work, clusterName }
      );
    } catch (err) {
      if (err.message === 'session_expired') showSessionExpired();
      else console.error('[BD] Gateway click error:', err);
      return;
    }

    const showIds = new Set([lastClusterNode.id(), node.id()]);
    for (const rec of records) {
      if (!rec.n) continue;
      // stable_id_spec.md §6 — THE site the July 2026 attempt got wrong. It
      // canonicalised at load time only, leaving this follow-up query speaking
      // elementIds, so the two sources stopped agreeing. Using nodeId() here
      // means load and follow-up mint the same identifier by construction.
      const id = nodeId(rec.n);
      showIds.add(id);
      // Also include the title page (section_title node) connected via PART_OF
      // so the user can tap it to enter snake view
      const contentNode = cy.getElementById(id);
      if (contentNode.length) {
        contentNode.connectedEdges('[type="PART_OF"]').targets().forEach(tp => showIds.add(tp.id()));
      }
    }

    exitSnakeView();
    saveState();
    activeNodeId = node.id();
    cy.elements().hide();
    scheduleBlueReassert();   // §5 — survive this view change
    showIds.forEach(id => { const el = cy.getElementById(id); if (el.length) el.show(); });
    // Show every edge whose both endpoints are visible. Previously excluded
    // CHILD explicitly — that created the "click gateway shows no arrow to
    // its TextNodes but click a TextNode shows the arrow to its gateway"
    // asymmetry. Consistent rule: if the relationship exists, show it.
    //
    // 2026-08-31 — WITH TWO EXCEPTIONS, because "show every relationship that
    // exists" produced a moire of lines here rather than information.
    //
    // Every passage in this view links to the SAME cluster and to its own title
    // page, so those two relationships are true of everything on screen: N
    // passages give 2N lines converging on two points. A fact that holds for
    // every node distinguishes none of them, and it is not what someone opening
    // Thomas Hardy is prepared to look at.
    //
    // What survives is what varies: the gateway's link to the cluster, and to
    // its sections. The passages sit as a field to browse.
    //
    // KEPT DELIBERATELY: all the passages, not only the titles. Showing titles
    // alone would be tidier and is the obvious alternative — but then reading
    // any passage means entering the spine and expanding one at a time, which
    // is cumbersome, and you lose the ability to scan the set for content and
    // for OTHER clusters at a glance. The field is worth the untidiness.
    const HIDE_IN_GATEWAY_VIEW = new Set(['PART_OF', 'CLUSTER_REL']);
    cy.edges().filter(e => {
      if (!e.source().visible() || !e.target().visible()) return false;
      const ty = e.data('type');
      if (HIDE_IN_GATEWAY_VIEW.has(ty)) return false;
      // 2026-08-31 — and no CHILD edge that TOUCHES a title.
      //
      // A title sits IN the sequence (Hardy's at seq 0, 5, 10, 13), so it has
      // spine edges to the passages either side of it. Hiding those breaks the
      // chain at each section boundary — and the BREAK is the signal. A gap
      // where a title stands says "this section starts here" more plainly than a
      // line into the title would, and costs nothing on screen.
      //
      // The seq arrows BETWEEN passages stay: they are the reading order, and
      // their discontinuity is what makes the boundary legible.
      if (ty === 'CHILD' &&
          (e.source().data('section_title') || e.target().data('section_title'))) return false;
      return true;
    }).show();
    lastParentNode = lastClusterNode;

    // 2026-08-31 — put the GATEWAY and the CLUSTER above everything else, so the
    // view reads downward: the work and the theme at the top, their sections and
    // passages beneath.
    //
    // Done AFTER layoutstop rather than by constraining the layout. fcose's
    // relativePlacementConstraint pins an exact offset and flattens every node
    // sharing an anchor into one row — the fault that took two days over the
    // gateway row — and a preset only moves what it is given, leaving everything
    // else where it was. Laying out normally and then shifting two nodes is both
    // simpler and immune to that.
    //
    // Positioned against the CONTENT's bounding box, not the canvas: a view laid
    // out to the panel width sits in the middle of a wide window, and using
    // cy.extent() would strand these two at the top corners.
    // 2026-08-31 — remembered, and re-applied on EVERY layoutstop while this
    // view stands, rather than once.
    //
    // cy.one() was racy: a layout already in flight when this view is built
    // fires its own layoutstop first and consumes the handler, so the placement
    // ran against the OLD arrangement and the real layout then moved everything
    // on top of it. That is "whatever runs last decides" again, and registering
    // once cannot win it. Re-applying is immune to how many layouts run, and in
    // what order.
    gatewayTopPair = { gw: node, cluster: lastClusterNode };
    runLayout(cy, lastClusterNode);

    // 2026-07-31 — first-time helper: user just arrived at the title-node
    // + text-node layout for the first time this session; orient them.
    //
    // 2026-11-12 — ONLY when this view actually holds a grey title node. A
    // module gateway (ShanShui, Kolam3D…) has none, so the card described
    // nodes that were not there — and was spoken. Not shown there, the flag
    // stays false, so the first real text work still gets it.
    const viewHasTitle = cy.nodes(':visible').some(n => n.data('section_title') === true);
    if (!gatewayHelperShown && viewHasTitle) {
      prependSystemCard(
        'The grey nodes are title nodes — click once to see any ' +
        'comments on the particular work and again to see the complete ' +
        'work divided into parts. Or click the black text node directly ' +
        'to view a particularly relevant section.'
      );
      gatewayHelperShown = true;
    }
  }

  function exitSnakeView() {
    cy.$('.snake-section').forEach(n => {
      n.removeClass('snake-section');
      n.removeStyle('background-color background-opacity width height font-size text-valign text-margin-y border-width border-color border-opacity');
    });
    cy.nodes('[type="Cluster"]').removeStyle('width height text-max-width background-color label border-width border-color border-opacity');
    cy.nodes('[type="ClusterEditChip"]').remove();
    // Restore lastClusterNode badge to its own n_r in case a temporary-swap left it
    // showing a different cluster's count during edit mode
    if (lastClusterNode && lastClusterNode.length) addBadge(lastClusterNode);
    editSelectedClusterId  = null;
    editSelectedTextNodeId = null;
    chipGridParams         = null;
    document.getElementById('cluster-editor-bar').style.display = 'none';
    document.getElementById('clone-panel').style.display = 'none';
  }

  function positionEditorBar() {
    const bar = document.getElementById('cluster-editor-bar');
    if (bar.style.display === 'none') return;
    if (!lastClusterNode || !lastClusterNode.length || !lastClusterNode.visible()) return;
    try {
      const bb            = lastClusterNode.renderedBoundingBox({ includeLabels: false, includeOverlays: false });
      const containerRect = cy.container().getBoundingClientRect();
      const nodeRightX    = Math.round(containerRect.left + bb.x2);
      const nodeScreenY   = Math.round(containerRect.top  + (bb.y1 + bb.y2) / 2);
      bar.style.left      = (nodeRightX + 8) + 'px';
      bar.style.top       = nodeScreenY + 'px';
      bar.style.transform = 'translateY(-50%)';
    } catch (_) {}
  }

  function updateEditorBar() {
    const bar       = document.getElementById('cluster-editor-bar');
    const deleteBtn = document.getElementById('editor-delete-btn');
    const cloneBtn  = document.getElementById('editor-clone-btn');
    const saveBtn   = document.getElementById('editor-save-btn');
    const spinners  = bar.querySelectorAll('.spinner-group');

    if (!editSelectedClusterId) {
      bar.style.display = 'none';
      return;
    }

    bar.style.display = 'flex';
    cloneBtn.style.display = 'inline-block';
    positionEditorBar();

    if (!editSelectedTextNodeId) {
      spinners.forEach(s => { s.style.display = 'none'; });
      saveBtn.style.display  = 'none';
      deleteBtn.style.display = 'none';
      return;
    }
    const textNode = cy.getElementById(editSelectedTextNodeId);
    if (!textNode.length) {
      spinners.forEach(s => { s.style.display = 'none'; });
      saveBtn.style.display   = 'none';
      deleteBtn.style.display = 'none';
      return;
    }

    spinners.forEach(s => { s.style.display = 'flex'; });
    saveBtn.style.display = 'inline-block';

    const edge = textNode.outgoers('edge[type="CLUSTER_REL"]')
      .filter(e => e.target().id() === editSelectedClusterId)
      .first();
    if (edge.length) {
      document.getElementById('sp-tagged-as').value      = edge.data('tagged_as')      ?? 0.0;
      document.getElementById('sp-resonates-with').value = edge.data('resonates_with') ?? 0.0;
      document.getElementById('sp-bridges-to').value     = edge.data('bridges_to')     ?? 0.0;
      document.getElementById('sp-echoes').value         = edge.data('echoes')         ?? 0.0;
      document.getElementById('sp-gives').value          = edge.data('gives')          ?? 0.0;
      deleteBtn.style.display = 'inline-block';
    } else {
      document.getElementById('sp-tagged-as').value      = 0.5;
      document.getElementById('sp-resonates-with').value = 0.0;
      document.getElementById('sp-bridges-to').value     = 0.0;
      document.getElementById('sp-echoes').value         = 0.0;
      document.getElementById('sp-gives').value          = 0.0;
      deleteBtn.style.display = 'none';
    }
  }

  function clearEditSelection() {
    if (editSelectedTextNodeId) {
      const tn = cy.getElementById(editSelectedTextNodeId);
      if (tn.length) tn.removeStyle('border-width border-color border-opacity');
    }
    const chipW = 53, chipH = 21;
    cy.nodes('[type="ClusterEditChip"]').forEach(chip => {
      chip.style({ 'width': chipW, 'height': chipH, 'border-width': 0 });
    });
    // Keep editSelectedClusterId so the next text-node tap reopens the bar immediately
    editSelectedTextNodeId = null;
    document.getElementById('clone-panel').style.display = 'none';
    updateEditorBar();
  }

  function applyEditChipSelection(selectedClusterId) {
    editSelectedClusterId = selectedClusterId;
    document.getElementById('clone-panel').style.display = 'none';
    const selectedCluster = cy.getElementById(selectedClusterId);
    const selectedColour  = selectedCluster.data('colour');
    const selectedName    = selectedCluster.data('display_name') || selectedCluster.data('name') || '';

    const chipW = 53, chipH = 21;

    // Chips are unbordered by default — selection shown only via the cluster node above the grid
    cy.nodes('[type="ClusterEditChip"]').forEach(chip => {
      chip.style({ 'opacity': 1.0, 'width': chipW, 'height': chipH, 'border-width': 0 });
    });

    // Update the current cluster node above the text grid to reflect the selection.
    // Its badge is wired to its own n_r data; temporarily swap that data to show
    // the selected cluster's count, then restore so underlying data stays correct.
    if (lastClusterNode && lastClusterNode.length) {
      lastClusterNode.style({
        'background-color': selectedColour,
        'label':            selectedName,
      });
      const origN_r = lastClusterNode.data('n_r');
      lastClusterNode.data('n_r', selectedCluster.data('n_r') ?? 0);
      addBadge(lastClusterNode);
      lastClusterNode.data('n_r', origN_r);
    }

    // Highlight text nodes belonging to the selected cluster
    cy.$('.snake-section').forEach(n => {
      const linked = n.outgoers('edge[type="CLUSTER_REL"]')
        .filter(e => e.target().id() === selectedClusterId).length > 0;
      n.style({
        'background-color':   linked && selectedColour ? selectedColour : '#1a1a1a',
        'background-opacity': linked ? 0.9 : 0.35,
      });
    });

    // Re-apply grey exterior borders if a text node is currently selected
    if (editSelectedTextNodeId) {
      const textNode = cy.getElementById(editSelectedTextNodeId);
      if (textNode.length) {
        const linkedClusterIds = new Set(
          textNode.outgoers('edge[type="CLUSTER_REL"]').targets().map(c => c.id())
        );
        cy.nodes('[type="ClusterEditChip"]').forEach(chip => {
          const linked = linkedClusterIds.has(chip.data('mainClusterId'));
          chip.style({
            'width':          linked ? chipW + 4 : chipW,
            'height':         linked ? chipH + 4 : chipH,
            'border-width':   linked ? 2 : 0,
            'border-color':   '#888888',
            'border-opacity': linked ? 1.0 : 0,
          });
        });
      }
    }
    updateEditorBar();
  }

  function applyEditTextSelection(node) {
    const chipW = 53, chipH = 21;

    // Clear border from previously selected text node
    if (editSelectedTextNodeId && editSelectedTextNodeId !== node.id()) {
      cy.getElementById(editSelectedTextNodeId).removeStyle('border-width border-color border-opacity');
    }
    editSelectedTextNodeId = node.id();

    // White border on the selected text node
    node.style({ 'border-width': 2, 'border-color': '#ffffff', 'border-opacity': 1 });

    // Find all clusters this text node belongs to
    const linkedClusterIds = new Set(
      node.outgoers('edge[type="CLUSTER_REL"]').targets().map(c => c.id())
    );

    // Grey exterior (+4px) border on all related chips, unbordered otherwise
    cy.nodes('[type="ClusterEditChip"]').forEach(chip => {
      const linked = linkedClusterIds.has(chip.data('mainClusterId'));
      chip.style({
        'width':          linked ? chipW + 4 : chipW,
        'height':         linked ? chipH + 4 : chipH,
        'border-width':   linked ? 2 : 0,
        'border-color':   '#888888',
        'border-opacity': linked ? 1.0 : 0,
      });
    });
    updateEditorBar();
  }

  function handleTitlePageTap(titlePage) {
    const clusterNode   = lastClusterNode;
    const clusterColour = currentClusterColour;

    // Get all content parts that belong to this title page via PART_OF
    const parts = titlePage.connectedEdges('[type="PART_OF"]')
      .connectedNodes()
      .filter(n => n.data('type') === 'TextNode' && !n.data('section_title') && !n.data('gateway'))
      .sort((a, b) => (a.data('seq') ?? 0) - (b.data('seq') ?? 0));

    if (!parts.length) {
      expandToNode(titlePage);
      return;
    }

    exitSnakeView();
    saveState();
    activeNodeId = titlePage.id();
    cy.elements().hide();
    scheduleBlueReassert();   // §5 — survive this view change

    if (clusterNode && clusterNode.length) clusterNode.show();
    titlePage.show();
    // 2026-08-14 — also surface the gateway node for this work. It's the
    // upstream link between Cluster and Title in the reading breadcrumb;
    // hiding it here forced the user to mentally interpolate the connection.
    // Match by source_text (both gateway and title carry the work name).
    const workText = titlePage.data('source_text');
    const gatewayNode = workText
      ? cy.nodes('[type="TextNode"][?gateway]').filter(n => n.data('source_text') === workText).first()
      : null;
    if (gatewayNode && gatewayNode.length) gatewayNode.show();

    const count    = parts.length;
    const cols     = Math.min(15, Math.max(5, Math.round(Math.sqrt(count))));
    const gapX     = 10;
    const gapY     = 10;
    const originX  = 50;
    const clusterX = 0;
    // A52c: adaptive sizing — make the grid fill the available canvas width
    // after the layout's fit padding so each device gets the right tap-target
    // size for its CSS viewport. iPhone Mini gets smaller cells than Pro Max,
    // desktop gets larger; all fill the available horizontal space.
    // Clamped [46, 120]: 46 = Apple-recommended minimum tap target;
    // 120 stops desktop / wide viewports going overboard.
    //
    // layoutPad MUST be the same number passed to cy.layout({ padding: ... })
    // below — that padding is what eats the canvas around the fit. Shrunk on
    // small canvases so phones don't lose half their width to padding.
    const canvasW  = (cy.width()  && cy.width()  > 100) ? cy.width()  : window.innerWidth;
    const canvasH  = (cy.height() && cy.height() > 100) ? cy.height() : window.innerHeight;
    const layoutPad = Math.max(20, Math.min(50, Math.min(canvasW, canvasH) * 0.06));
    const availW   = canvasW - 2 * layoutPad;
    const nodeW    = Math.max(46, Math.min(120,
      Math.floor((availW - (cols - 1) * gapX) / cols)
    ));
    const nodeH    = Math.round(nodeW * 0.57);
    const fontSize = nodeW >= 60 ? 12 : nodeW >= 50 ? 11 : 10;
    const headerY  = 30;

    // Edit mode: text nodes 50% of base size, doubled columns, grid at bottom
    const dispCols  = clusterEditActive() ? Math.min(30, Math.max(10, cols * 2)) : cols;
    const dispNodeW = clusterEditActive() ? Math.round(nodeW * 0.5) : nodeW;
    const dispNodeH = clusterEditActive() ? Math.round(dispNodeW * 0.57) : nodeH;
    const dispFont  = clusterEditActive() ? 7 : fontSize;
    const stepX     = dispNodeW + gapX;
    const stepY     = dispNodeH + gapY;

    parts.forEach(n => {
      n.show();
      n.addClass('snake-section');
      const linked = clusterNode &&
        n.outgoers('edge[type="CLUSTER_REL"]')
         .filter(e => e.target().id() === clusterNode.id()).length > 0;
      n.style({
        'width':              dispNodeW,
        'height':             dispNodeH,
        'font-size':          dispFont + 'px',
        'background-color':   linked && clusterColour ? clusterColour : '#1a1a1a',
        'background-opacity': 0.7,
        'text-valign':        'center',
        'text-margin-y':      clusterEditActive() ? -Math.round(dispNodeH / 4) : 0,
      });
    });

    const positions = {};

    if (!clusterEditActive()) {
      // Non-edit reading-mode layout (rev 2026-08-16):
      //   [Cluster]   [Gateway]   [Title]      ← ONE row, spanning grid width
      //        ↓ 5 px gap                       ← gap between header row and grid
      //   [ text-node snake grid ]
      //
      // Cluster's LEFT edge = grid's left edge; Title's RIGHT edge = grid's
      // right edge; Gateway centred between them. Row bottom sits 5 px
      // above the grid top. Cluster row absent-gateway falls back to a
      // two-node distribution (Cluster left, Title right).
      // Node dimensions used are the CSS defaults from the style block:
      //   active-cluster: 98 × 48; TextNode (gateway/title): 120 × 34.
      const CLUSTER_W = 98,  CLUSTER_H = 48;
      const NODE_W    = 120, NODE_H    = 34;
      const rowH      = Math.max(CLUSTER_H, NODE_H);
      const HEADER_GAP = 5;

      const gridLeftEdge  = originX - dispNodeW / 2;
      const gridRightEdge = originX + (dispCols - 1) * stepX + dispNodeW / 2;
      const clusterCenterX = gridLeftEdge  + CLUSTER_W / 2;
      const titleCenterX   = gridRightEdge - NODE_W    / 2;
      const gatewayCenterX = (clusterCenterX + titleCenterX) / 2;

      const rowCenterY = 0;   // arbitrary reference; cy.fit re-frames anyway
      const gridY = rowCenterY + rowH / 2 + HEADER_GAP + dispNodeH / 2;

      if (clusterNode && clusterNode.length)
        positions[clusterNode.id()] = { x: clusterCenterX, y: rowCenterY };
      if (gatewayNode && gatewayNode.length)
        positions[gatewayNode.id()] = { x: gatewayCenterX, y: rowCenterY };
      positions[titlePage.id()]     = { x: titleCenterX,   y: rowCenterY };

      parts.forEach((n, i) => {
        const row      = Math.floor(i / dispCols);
        const col      = i % dispCols;
        const snakeCol = (row % 2 === 0) ? col : (dispCols - 1 - col);
        positions[n.id()] = { x: originX + snakeCol * stepX, y: gridY + row * stepY };
      });
    } else {
      // Edit mode: chip grid at top, title+cluster immediately above text grid
      const titleW       = 120;
      const titleH       = 34;
      const editClusterW = Math.round(titleH * 37 / 16);  // chip aspect ratio, title height

      const chipW = 53, chipH = 21, chipGapX = 5, chipGapY = 5;
      const chipStepX  = chipW + chipGapX;
      const chipStepY  = chipH + chipGapY;
      // alignX = left edge of text grid (node centres are at originX, so left edge is half a node left)
      const alignX     = originX - dispNodeW / 2;
      const chipStartX = alignX;
      const canvasRight = originX + (dispCols - 1) * stepX + dispNodeW / 2;
      const chipsPerRow = Math.max(1, Math.floor((canvasRight - alignX) / chipStepX));
      // const sortedClusters = sortClustersByColour(cy.nodes('[type="Cluster"]').toArray());
      const sortedClusters = sortClustersByRgb(cy.nodes('[type="Cluster"]').toArray(), clusterNode);
      const chipRows    = Math.ceil(sortedClusters.length / chipsPerRow);

      // Y layout: chips → gap → title+cluster → gap → text grid
      const chipBlockTop  = 0;
      const editHeaderY   = chipBlockTop + chipRows * chipStepY + 15 + titleH / 2;
      const editGridY     = editHeaderY + titleH / 2 + 10 + dispNodeH / 2;

      // Selected cluster defaults to the current cluster on entry
      if (!editSelectedClusterId)
        editSelectedClusterId = clusterNode ? clusterNode.id() : (sortedClusters[0]?.id() || null);

      // Store layout params so rebuildClusterEditGrid can re-render chips after clone
      chipGridParams = { chipW, chipH, chipStepX, chipStepY, chipStartX, chipBlockTop, chipsPerRow };

      // Chip grid
      cy.nodes('[type="ClusterEditChip"]').remove();
      sortedClusters.forEach((cluster, i) => {
        const row = Math.floor(i / chipsPerRow);
        const col = i % chipsPerRow;
        const chipId = 'cec_' + cluster.id();
        cy.add({
          group: 'nodes',
          data: {
            id: chipId,
            type: 'ClusterEditChip',
            mainClusterId: cluster.id(),
            colour: cluster.data('colour'),
            display_name: cluster.data('display_name') || cluster.data('name') || '',
          }
        });
        positions[chipId] = {
          x: chipStartX + col * chipStepX + chipW / 2,
          y: chipBlockTop + row * chipStepY + chipH / 2,
        };
      });

      // Title: left edge aligned with text grid left edge
      const titleCenterX = alignX + titleW / 2;
      positions[titlePage.id()] = { x: titleCenterX, y: editHeaderY };

      // Cluster: to the right of title, resized to chip aspect ratio at title height
      // +4 to width/height expands the 2px white border outward without reducing content area
      if (clusterNode && clusterNode.length) {
        clusterNode.style({
          'width':          editClusterW + 4,
          'height':         titleH + 4,
          'text-max-width': (editClusterW - 6) + 'px',
          'border-width':   2,
          'border-color':   '#ffffff',
          'border-opacity': 1,
        });
        positions[clusterNode.id()] = {
          x: titleCenterX + titleW / 2 + 8 + editClusterW / 2,
          y: editHeaderY,
        };
      }

      // Text grid
      parts.forEach((n, i) => {
        const row      = Math.floor(i / dispCols);
        const col      = i % dispCols;
        const snakeCol = (row % 2 === 0) ? col : (dispCols - 1 - col);
        positions[n.id()] = { x: originX + snakeCol * stepX, y: editGridY + row * stepY };
      });

      // Apply initial chip selection state
      applyEditChipSelection(editSelectedClusterId);
    }

    cy.layout({
      name: 'preset',
      positions,
      animate: true,
      animationDuration: 400,
      fit: true,
      padding: layoutPad,                /* A52c: was hardcoded 50 — now matches the nodeW math above */
    }).run();
  }

  // Media bar

  const mediaBar = document.getElementById('media-bar');

  // 2026-08-20 — stop BD's own track. Jump-to-external uses window.open, so
  // this tab stays alive and its audio carried on playing into the standalone;
  // with the ↻ loop on it never even ended. Worse, arriving back via the
  // standalone's "Jump to BD" navigates THAT tab, creating a second BD page —
  // so the still-playing one was a tab behind, with no visible transport, and
  // quitting Safari was the only way to silence it.
  // pagehide covers same-tab exits; the jump handler calls this directly,
  // because window.open does not fire pagehide here.
  function stopMediaPlayback() {
    const a = mediaBar && mediaBar.querySelector('audio');
    if (!a) return;
    if (!a.paused) a.pause();
    try { a.currentTime = 0; } catch (_) { /* not seekable yet */ }
    const b = mediaBar.querySelector('.mp-btn');
    if (b) b.textContent = '▶';
  }
  window.addEventListener('pagehide', stopMediaPlayback);
  // Published for init(): the media bar lives in setupInteractions()'s scope,
  // init() cannot see it. Mirrors window.bdStopMedia in the standalone.
  window.bdStopMedia = stopMediaPlayback;

  function fmtTime(s) {
    if (!isFinite(s)) return '–:––';
    const m = Math.floor(s / 60);
    return m + ':' + String(Math.floor(s % 60)).padStart(2, '0');
  }

  function displayName(filename) {
    return filename.replace(/^[DA]_/i, '').replace(/\.mp3$/i, '').slice(0, 12);
  }

  function formatOption(file) {
    const name = displayName(file.name);
    const mb = Math.round(file.size / (1024 * 1024));
    return `${name}: ${mb < 1 ? '<1' : mb} MB`;
  }

  function loadMediaTrack(audio, btn, src) {
    const wasPlaying = !audio.paused;
    if (wasPlaying) audio.pause();
    audio.src = src;
    btn.textContent = '▶';
    setDownloading(true);
    if (wasPlaying) audio.play().then(() => { btn.textContent = '⏸'; }).catch(() => {});
  }

  // Build the media-bar's <select> HTML combining disk files + session tracks
  // (with an <optgroup> divider when both are present so the source is clear).
  function buildMediaSelectHtml(selectedValue) {
    let html = `<select class="mp-select">`;
    const useGroups = mediaFilesList.length > 0 && sessionTracksList.length > 0;
    if (mediaFilesList.length > 0) {
      if (useGroups) html += `<optgroup label="Files">`;
      for (const f of mediaFilesList) {
        const sel = f.name === selectedValue ? ' selected' : '';
        html += `<option value="${f.name}"${sel}>${formatOption(f)}</option>`;
      }
      if (useGroups) html += `</optgroup>`;
    }
    if (sessionTracksList.length > 0) {
      if (useGroups) html += `<optgroup label="Session">`;
      for (const t of sessionTracksList) {
        const sel = t.url === selectedValue ? ' selected' : '';
        const mb  = (t.sizeBytes / (1024 * 1024)).toFixed(1);
        html += `<option value="${t.url}"${sel}>${t.name}: ${mb} MB</option>`;
      }
      if (useGroups) html += `</optgroup>`;
    }
    html += `</select>`;
    return html;
  }

  // Loop preference persists within the session — once the user turns loop on
  // for one track, it stays on for the next auto-opened track.
  let mediaLoopOn = false;

  function toggleMediaBar(label, audioSrc) {
    if (mediaBar.classList.contains('active') && mediaBar.dataset.node === label) {
      return;
    }
    const existingAudio = mediaBar.querySelector('audio');
    if (existingAudio) { existingAudio.pause(); existingAudio.src = ''; }

    // Close (✕) button dropped 2026-08-05: once the bar has a track it stays
    // put, and the space matters more than the ability to hide it.
    // Loop (↻) toggle added: browsers give <audio loop> for free; the button
    // just flips audio.loop and keeps its own visual on/off state.
    mediaBar.innerHTML =
      buildMediaSelectHtml(audioSrc) +
      `<button class="mp-btn" aria-label="play">▶</button>` +
      `<button class="mp-loop" aria-label="loop" title="Loop this track">↻</button>` +
      `<audio src="${audioSrc}"${mediaLoopOn ? ' loop' : ''}></audio>`;

    mediaBar.dataset.node = label;
    mediaBar.classList.add('active');

    const audio    = mediaBar.querySelector('audio');
    const btn      = mediaBar.querySelector('.mp-btn');
    const loopBtn  = mediaBar.querySelector('.mp-loop');
    const select   = mediaBar.querySelector('.mp-select');

    audio.loop = mediaLoopOn;
    loopBtn.classList.toggle('on', mediaLoopOn);

    // 2026-09-04 — the player checks the voice at START-UP.
    //
    // Ducking only ever fired when SPEECH began, so starting a track while a
    // node was being read came in at full volume and stayed there until the
    // next utterance — a few seconds of music over the voice. This is the
    // mirror case, and it needs to be asked at every play rather than once when
    // the bar is built: a track can be started, paused and restarted, and each
    // restart is a fresh chance to be loud.
    audio.addEventListener('play', () => {
      if (typeof speechActive === 'function' && speechActive()) duckMedia(true);
      else if (typeof applyMediaBase === 'function') applyMediaBase();
    });

    btn.addEventListener('click', () => {
      if (audio.paused) { audio.play(); btn.textContent = '⏸'; }
      else              { audio.pause(); btn.textContent = '▶'; }
    });
    loopBtn.addEventListener('click', () => {
      mediaLoopOn = !mediaLoopOn;
      audio.loop  = mediaLoopOn;
      loopBtn.classList.toggle('on', mediaLoopOn);
    });
    audio.addEventListener('ended', () => { if (!audio.loop) btn.textContent = '▶'; });
    audio.addEventListener('loadstart', () => setDownloading(true));
    audio.addEventListener('canplay', () => setDownloading(false));
    select.addEventListener('change', () => loadMediaTrack(audio, btn, select.value));
  }

  mediaBar.addEventListener('click', evt => {
    if (evt.target.classList.contains('media-close')) {
      setDownloading(false);
      mediaBar.classList.remove('active');
      mediaBar.dataset.node = '';
      mediaBar.innerHTML = '';
    }
  });

  // Accept an in-memory audio blob from a media module (e.g. bd_M_ABC's
  // Create-mp3 bake), register it as a session track, and open the media bar
  // with it selected. Capped to SESSION_TRACK_CAP most recent; oldest URL is
  // revoked when a new one pushes it out.
  function addSessionTrack({ label, audioData, mime, sizeBytes }) {
    if (!audioData) {
      console.warn('[addSessionTrack] no audioData — bail');
      return;
    }
    const blob = new Blob([audioData], { type: mime || 'audio/wav' });
    const url  = URL.createObjectURL(blob);
    sessionTracksList.push({ name: label || 'session', url, sizeBytes: sizeBytes || audioData.byteLength });
    while (sessionTracksList.length > SESSION_TRACK_CAP) {
      const oldest = sessionTracksList.shift();
      try { URL.revokeObjectURL(oldest.url); } catch (_) {}
    }
    console.log('[addSessionTrack] added', { label, url, sessionCount: sessionTracksList.length });
    // Force a rebuild — if the bar is already open we still want the new option
    // to appear and be selected. Clearing dataset.node bypasses the same-node
    // early-return in toggleMediaBar.
    mediaBar.dataset.node = '';
    toggleMediaBar(label, url);
  }

  // Tap handler

  // 2026-08-28 — WARNING: this function is currently DEAD. Its only callers were
  // the youCy and buddyCy chip tap handlers, and both breadcrumb bars are
  // retired (BREADCRUMB_BARS). It is kept whole with them, and comes back if
  // that constant is flipped.
  //
  // It reads like the obvious home for anything tap-related and IS NOT: the
  // live path is cy.on('tap','node'), which calls markReadNode and
  // advanceOrNavigate directly. Adding the haloed-node GN mint here cost a
  // round of testing before that was noticed.
  function handleNodeTap(node, addChip = true) {
    wsRef.lastActivity = Date.now();
    const type = node.data('type');

    if (CLUSTER_ASSIGN && type === 'ClusterEditChip') {
      applyEditChipSelection(node.data('mainClusterId'));
      return;
    }

    if (clusterEditActive() && node.hasClass('snake-section')) {
      applyEditTextSelection(node);
      return;
    }

    if (addChip && (type === 'Entry' || type === 'Family' || type === 'Cluster' || type === 'TextNode')) {
      addYouChip(node);
    }


    if (node.id() === activeNodeId) {
      if (type === 'TextNode') {
        if (node.data('gateway')) {
          handleGatewayClick(node);
        } else if (node.data('section_title')) {
          handleTitlePageTap(node);
        } else {
          expandToNode(node);
        }
      } else if (type === 'Family') {
        expandToFamily(node);
      } else {
        restoreState();
        activeNodeId = null;
      }
    } else {
      if (type === 'Cluster') {
        // In snake edit mode the displayed cluster node is visually repurposed to
        // show the selected chip. Navigate to the chip's actual cluster instead.
        const target = (clusterEditActive() && editSelectedClusterId && editSelectedClusterId !== node.id())
          ? cy.getElementById(editSelectedClusterId)
          : node;
        expandToCluster(target);
      } else if (type === 'Family') {
        expandToFamily(node);
      } else if (type === 'TextNode' && node.data('gateway')) {
        handleGatewayClick(node);
      } else if (type === 'TextNode' && node.data('section_title')) {
        handleTitlePageTap(node);
      } else {
        expandToNode(node);
      }
    }

    // Media bar is now persistently open — no per-node auto-open. See the
    // media_files handler in init for the initial toggleMediaBar call.
    if (type === 'Cluster') {
      setHelpText('Enter one of the Works shown');
    } else if (type === 'TextNode' && node.data('section_title')) {
      setHelpText('To return enter a text node, search rectangle or breadcrumb');
    } else if (type === 'TextNode' && node.data('gateway')) {
      setHelpText(isTouchDevice ? 'Double tap a node for further context' : 'Double click a node for further context');
    } else if (type === 'TextNode' && !node.data('gateway')) {
      setHelpText('Enter the grey section title to see the whole story/poem etc');
    } else if (type === 'Family' && node.hasClass('subfamily')) {
      setHelpText('Keep browsing or, enter a rectangle.');
    } else if (type === 'Family') {
      setHelpText('Choose a sub family or a search term (rectangle)');
    } else {
      setHelpText(helpText);
    }
  }

  // 2026-07-24 — one-gesture UX. Every tap on a main-canvas node routes
  // through advanceOrNavigate, which either shows the next chunk of the
  // node's text OR navigates into the node (if past its last chunk with
  // descendants). Double-tap detection retired: no more 320/560 ms defer
  // window, no more touchPendingNodeId / tapResetTimer state — every tap
  // fires immediately. The message body itself tells the user what
  // tapping does next (Tap for next / Tap once more to choose / no
  // further descendants).
  // 2026-08-17 v2 — pinch guard. On mobile a two-finger pinch-zoom with a
  // finger on a node makes Cytoscape fire a spurious 'tap' on that node, which
  // creates a reading card mid-gesture and leaves the panes half-reverted (the
  // collapsed control bar flashing back with the text). v1 listened on
  // cy.container() with a fragile length===1 reset that could clear mid-pinch
  // (and the container may not even see the events during a captured pinch).
  // v2 tracks the LIVE global finger count on document (capture phase, so it
  // fires before Cytoscape): the moment ≥2 fingers are down we latch
  // multiTouchRecent, and only clear it 250 ms after ALL fingers lift — so any
  // tap during OR right after a pinch is dropped, while a later clean tap works.
  let activeTouches = 0;
  let multiTouchRecent = false;
  const trackTouches = (e) => {
    activeTouches = (e.touches && e.touches.length) || 0;
    if (activeTouches >= 2) {
      multiTouchRecent = true;
      // THE actual mobile Nodes-mode glitch: a finger resting on a node during
      // a pinch never fires tapdrag for itself, so its 400 ms dwell survives and
      // pops the node tooltip near the top (looked like the control bar coming
      // back with the node's text). Kill any pending dwell AND hide any tooltip
      // already showing the instant a second finger lands.
      cancelDwell();
      hideTooltip();
    } else if (activeTouches === 0) {
      setTimeout(() => { if (activeTouches === 0) multiTouchRecent = false; }, 250);
    }
  };
  document.addEventListener('touchstart',  trackTouches, { capture: true, passive: true });
  document.addEventListener('touchend',    trackTouches, { capture: true, passive: true });
  document.addEventListener('touchcancel', trackTouches, { capture: true, passive: true });

  cy.on('tap', 'node', evt => {
    const node = evt.target;
    const type = node.data('type');
    wsRef.lastActivity = Date.now();

    // Pinch guard: drop taps that fired during (or within 250 ms of) a
    // multi-touch pinch so brushing a node while zooming doesn't navigate.
    if (multiTouchRecent) return;

    // (The parked previous-node mark used to act as a Back button here. It is
    // marked in place now and is an ordinary node again, so an ordinary tap is
    // correct. The Back behaviour returns with its DOM control.)

    // Special cases with their own semantics, unchanged by the chunk UX.
    if (CLUSTER_ASSIGN && type === 'ClusterEditChip') {
      applyEditChipSelection(node.data('mainClusterId'));
      return;
    }
    if (clusterEditActive() && node.hasClass('snake-section')) {
      applyEditTextSelection(node);
      return;
    }

    if (isTouchEvent(evt)) {
      markRecentTouch();
      cancelDwell();
    }
    hideTooltip();
    // 2026-08-14 v2 — no promoteCurrentToHistory() here. Original spec
    // promoted on every node tap; in practice a same-node re-tap or a
    // pure-navigation tap doesn't create a card downstream, leaving the
    // Current pane visibly empty for no benefit. Promote only when new
    // content is actually arriving — that's inside createCard. Result:
    // Current stays populated with the last card until the NEXT tap
    // (on a new node) brings a new card that displaces it.
    markReadNode(node, cy);

    // 2026-08-28 (moved here 2026-08-28) — tapping your partner's HALOED node mints a GN, exactly as
    // pressing the Remote button does. The user's point, and it makes the rule
    // simpler rather than more complex: it is no longer "you pressed a
    // particular control" but "you deliberately arrived at where your partner
    // is". The halo means they are here; tapping it IS following them, and the
    // distinction between doing that on the graph and doing it on the chrome
    // was arbitrary.
    //
    // Guarded to their CURRENT position and to their still being present, which
    // is the same rule the button follows: arriving where they have already
    // been is not a convergence, and the gn_mark would land on their screen for
    // a node neither of you occupies.
    //
    // Accepting the false positive deliberately — you might tap a haloed node
    // because it is in your path rather than because you noticed the halo. It
    // costs one of three slots, and what it recorded was TRUE. A missed
    // convergence costs the record itself, so the asymmetry favours minting.
    if (bnNodeId && node.id() === bnNodeId && !bnGone && pairingState && pairingState.active) {
      pushGn(bnNodeId);
      sendExplore('gn_mark', node.data('url') || null);
    }
    // 2026-08-30 — a tap is an explicit navigation, so it LEAVES the route view.
    // Without this, routeActive and its sets survived every exit except the Back
    // button, so the partner's OLD position kept its blue ring long after they
    // had moved on — which is what the user noticed.
    //
    // 2026-08-31 — and the navigation that follows must NOT save the route as
    // the view to come back to. Set before exitRouteView, since that clears the
    // flag this reads.
    // ASSIGNED, not conditionally set: a tap outside a route clears any flag a
    // previous tap left behind. Without that, a tap that exits a route but does
    // not navigate — a same-node re-tap under Unified Focus returns early —
    // would leave the flag armed to eat the next legitimate save.
    skipNextSave = routeActive;
    exitRouteView();
    // Tapping a MODULE node while not in Player means "bring the player back",
    // and advanceOrNavigate would otherwise no-op because readingState still
    // names this node from before Local was pressed. Same distinction the
    // way-back button needed: a toggle is right for a finger returning to a
    // node it is already reading, wrong for a gesture that means "show me
    // this". Narrowed to module nodes out of Player so ordinary tap-again
    // behaviour everywhere else is untouched.
    if (!document.body.classList.contains('player-active') &&
        /^%%bd_module\s/m.test(node.data('text') || '')) {
      armFreshOpen(node);
    }
    advanceOrNavigate(node);
  });

  // Tap on empty canvas — just hide tooltip. Under the one-gesture model
  // there's no pending tap state to reset.
  cy.on('tap', evt => {
    if (evt.target !== cy) return;
    hideTooltip();
  });

  cy.on('render', positionEditorBar);

  // Keep butterfly cursor — Cytoscape resets it during its own mouseover pipeline,
  // so we re-apply on every mousemove, which fires after Cytoscape's handlers settle.
  // Root-relative for the same reason as the voice files: on a `/n/<uuid>` page
  // a bare `cursor-wings.svg` resolves to `/n/cursor-wings.svg` and 404s, and a
  // missing cursor image fails silently back to `auto`. Cosmetic where the voice
  // was not, but the same bug and found in the same sweep.
  const butterflyCursor = "url('/cursor-wings.svg') 16 16, auto";
  cy.container().addEventListener('mousemove', () => {
    cy.container().querySelectorAll('canvas').forEach(c => {
      if (c.style.cursor !== butterflyCursor) c.style.cursor = butterflyCursor;
    });
  }, { passive: true });

  // --- Dev panel (position curation) ---
  const devCodeEl   = document.getElementById('dev-code');
  const devStatusEl = document.getElementById('dev-status');
  devCodeEl.addEventListener('input', () => {
    rememberCurationCode(devCodeEl.value.trim());
    // The Pair button's visibility depends on the code, and updateBackBtn is
    // what paints it — without this the button would not appear until the next
    // navigation, which reads as the gate being broken.
    updateBackBtn();
  });

  function devStatus(msg) {
    devStatusEl.textContent = msg;
    clearTimeout(devStatus._t);
    devStatus._t = setTimeout(() => { devStatusEl.textContent = ''; }, 3000);
  }

  document.getElementById('dev-write').addEventListener('click', () => {
    if (!lastParentNode) { devStatus('tap a family first'); return; }
    const code = devCodeEl.value.trim();
    if (!code) { devStatus('enter code'); return; }

    // View-scoped property keys use the parent's URL-UUID as suffix so
    // the same edge can hold independent hint sets for each view it
    // participates in (e.g. Nature→Animals stores hint_x_<Nature_uuid>
    // and hint_x_<Animals_uuid> side-by-side).
    const parentUrl  = lastParentNode.data('url') || '';
    const parentUuid = parentUrl.split('/').pop();
    if (!parentUuid) { devStatus('parent has no URL — cannot save view-scoped hints'); return; }
    const kx = `hint_x_${parentUuid}`;
    const ky = `hint_y_${parentUuid}`;
    const ks = `hint_scale_${parentUuid}`;

    const vis = cy.elements(':visible');
    const ppid = lastParentNode.id();
    const childEdges = vis.edges().filter(
      e => e.source().id() === ppid || e.target().id() === ppid
    );
    if (!childEdges.length) { devStatus('no children'); return; }

    const parentPos = lastParentNode.position();
    const scale = Math.max(...childEdges.map(e => {
      const c = e.source().id() === ppid ? e.target() : e.source();
      return Math.hypot(c.position('x') - parentPos.x, c.position('y') - parentPos.y);
    })) || 1;

    const hints = [];
    childEdges.forEach(e => {
      const c = e.source().id() === ppid ? e.target() : e.source();
      const hx = (c.position('x') - parentPos.x) / scale;
      const hy = (c.position('y') - parentPos.y) / scale;
      hints.push({
        relId: e.data('raw_rel_id'),
        // View-scoped only: keys carry the parent's UUID. Legacy bare
        // hint_x/y/scale on this edge (if any) are left untouched — they
        // become dead history that the reader ignores in favour of the
        // view-scoped keys, but are still present for auditing.
        props: {
          [kx]: hx,
          [ky]: hy,
          [ks]: scale,
        },
      });
    });

    const wsNow = wsRef.current;
    if (!wsNow || !wsNow.connected) { devStatus('ws not open'); return; }
    wsNow.on('msg', function handler(msg) {
      if (!msg || msg.type !== 'write_hints') return;
      wsNow.off('msg', handler);
      if (msg.error) {
        if (msg.error === 'bad_code') forgetCurationCode();
        devStatus(msg.error); return;
      }
      // Reflect the same keys into Cytoscape edge data so Reset / re-entry
      // uses preset mode immediately (no reload required).
      const hintByRelId = new Map(hints.map(h => [h.relId, h]));
      childEdges.forEach(e => {
        const h = hintByRelId.get(e.data('raw_rel_id'));
        if (h) for (const [k, v] of Object.entries(h.props)) e.data(k, v);
      });
      editModeUnlocked = true;
      // 2026-09-01 — say so when the server matched fewer edges than we sent.
      // "saved 8" for a write that stored nothing is worse than an error: it
      // sends the curator away to find out on the next reload.
      devStatus(msg.sent != null && msg.count !== msg.sent
        ? `saved ${msg.count} of ${msg.sent} — ${msg.sent - msg.count} not found`
        : `saved ${msg.count}`);
      // No layout re-run — positions are already correct on screen
    });
    wsNow.emit('msg', { type: 'write_hints', code, hints });
    devStatus('writing…');
  });

  document.getElementById('dev-reset').addEventListener('click', () => {
    if (!lastParentNode) { devStatus('tap a family first'); return; }
    runLayout(cy, lastParentNode);
    devStatus('reset');
  });

  // Sv (Save) — persist text edits from chunk cards of the currently-read
  // node to the DB via edit_node_text. Reads back the DOM content of each
  // chunk card (.chunk-text children), falls back to the original chunk data
  // in readingState for chunks the user hasn't yet displayed. Reassembles the
  // full text with %%bd_chunk between chunks.
  //
  // 2026-09-25 — it used to write %%bd_hint back as well. That directive is
  // retired, and re-emitting it here would have put it back into the corpus
  // one saved node at a time.
  document.getElementById('dev-save').addEventListener('click', () => {
    if (!readingState || !readingState.nodeId) { devStatus('tap a node first'); return; }
    const code = document.getElementById('dev-code').value.trim();
    if (!code) { devStatus('enter code'); return; }
    const node = cy.getElementById(readingState.nodeId);
    if (!node.length) { devStatus('node not found'); return; }
    const type = node.data('type');
    const labelByType = { root: 'Root', Entry: 'Entry', Family: 'Family', Cluster: 'Cluster' };
    const label = labelByType[type];
    if (!label) { devStatus(`cannot save ${type} nodes`); return; }
    const name = node.data('name');
    if (!name) { devStatus('node has no name'); return; }

    // 2026-09-29 — Sv reads the CARDS and writes them to the node. In Browse
    // those cards hold prose with every directive stripped, and THE STRIP HAS
    // NO INVERSE — saving would destroy the whole script. This is the Sv bug
    // it already caused once ("a renderer needs its INVERSE beside it") and the
    // Down button's flattening a second time, so it is refused rather than
    // guessed at.
    if (bdViewMode !== 'create') {
      devStatus('switch to Create before saving — Browse cards have no directives');
      return;
    }
    // ── COLLAGE v2 STEP 1: Sv REFUSES A COLLAGE CARD ──────────────────────
    // Sv reads the CARDS and writes them to the node. With a v2 collage in the
    // top card that would write a collage script onto a navigation node —
    // and Sv saves only root / Entry / Family / Cluster, so it is one of those
    // it would land on.
    //
    // NARROWER THAN I FIRST CLAIMED, and the correction is worth keeping: I
    // said a collage could be saved over a text passage. It cannot. labelByType
    // above has no TextNode, so Sv already refuses those outright.
    //
    // A refusal with a reason, not a feature. What a DELIBERATE collage save
    // means is undecided — plan §4.1, deferred so that what needs saving can be
    // learned from a working system rather than designed for in advance.
    const cardsByIdx = readingState.cardsByIdx || {};
    const parts = [];
    // ── SAY WHY, IF IT EVER READS EMPTY AGAIN (2026-11-02) ────────────────
    //
    // A passage was lost on this path: four saves arrived at the server
    // carrying the empty string, each reported as saved. Afterwards neither
    // candidate explanation survived contact with the code -- there is no
    // client-side delta mechanism, so a concurrent database write could not
    // have pushed a re-render; and Wr explicitly does NOT re-run layout. The
    // author's own test then showed that saving onto an empty node works.
    //
    // So the cause is NOT KNOWN, and guessing a third time is worth less than
    // making the next occurrence explain itself. This records, per chunk:
    // whether a card reference existed, whether that element is still IN THE
    // DOCUMENT (`isConnected` — a detached element reads as empty, never as an
    // error, which is the whole danger), and how many characters came back.
    const svDiag = [];
    for (let i = 0; i < readingState.chunks.length; i++) {
      const cardRef = cardsByIdx[i];
      // 2026-09-25 — the .chunk-hint div is read no longer, and no %%bd_hint
      // is written back. It used to reconstruct an authored hint from the DOM,
      // carefully skipping the three automatic strings so a fallback was not
      // saved as if someone had written it. With the directive retired there
      // is nothing to reconstruct, and re-emitting whatever sat in that div
      // would quietly put the directive back into the corpus one node at a
      // time — a retirement that un-retires itself.
      const live = cardRef && cardRef.body
        ? readChunkBody(cardRef.body)          // live read — the user may have edited
        : null;
      const stored = readingState.chunks[i].body;
      parts.push(live !== null ? live : stored);
      svDiag.push({
        i,
        card: cardRef ? (cardRef.body ? 'body' : 'no-body') : 'missing',
        attached: cardRef && cardRef.body ? !!cardRef.body.isConnected : null,
        textNodes: cardRef && cardRef.body
          ? cardRef.body.querySelectorAll('.chunk-text').length : null,
        read: live === null ? null : live.length,
        stored: stored ? stored.length : 0,
      });
    }
    // Printed on EVERY save, not only on failure: a line that appears only when
    // something is wrong tells you nothing about what normal looks like, and it
    // was the absence of a normal baseline that made the lost passage so hard
    // to account for afterwards.
    console.log('[Sv] read ' + readingState.chunks.length + ' chunk(s) of "' +
                name + '": ' + JSON.stringify(svDiag));
    // normalizeBotBlocks RESTORED here, 2026-09-25.
    //
    // It used to run on the default-panel Save, which was retired on
    // 2026-07-25 when always-on-chat orphaned that button — and the call went
    // with it. Nothing has produced a bot block since, which is why the corpus
    // has none and why the display fork has been hiding a form nothing wrote.
    //
    // Sv saves ANY node, not just nav nodes, which is exactly why the
    // authoring convention had to be doubled brackets first: this path meets
    // ABC scores, and single brackets would have eaten their chords.
    const text = normalizeBotBlocks(parts.join('\n%%bd_chunk\n'));

    // ── COLLAGE v2 STEP 1: Sv REFUSES A COLLAGE ───────────────────────────
    // CHECKED HERE, on the text Sv is about to write, and not on the top card
    // — which is both simpler and stricter. The first cut read the top card
    // with getCardText, and that is defined in init() while this handler is in
    // setupInteractions: SIBLING SCOPES, so it was a ReferenceError swallowed
    // by a try/catch, and the guard would have silently done nothing. The
    // block-scope note in this project's history is about exactly that, and
    // check_module.sh cannot see it because the syntax is fine.
    //
    // Checking the assembled text also needs no reader of its own, so there is
    // no second copy of getCardText to keep in step.
    //
    // Sv saves only root / Entry / Family / Cluster, so a collage saved here
    // would land on a navigation node. NARROWER THAN I FIRST CLAIMED and the
    // correction is worth keeping: I said a collage could be saved over a text
    // passage, and it cannot — labelByType above has no TextNode.
    //
    // A refusal with a reason, not a feature. What a DELIBERATE collage save
    // means is undecided — CollageV2Plan_2026-10-11.md §4.1, deferred so that
    // what needs saving can be learned from a working system.
    if (parseCollage(text)) {
      devStatus('that is a collage, not this node\u2019s script — not saved');
      console.log('[collage] Sv refused: the card holds a collage (' +
                  (parseCollage(text).blocks.map((b) => b.kind).join(',') || 'no slots') + ')');
      return;
    }

    // ── NEVER SAVE EMPTINESS, AND NEVER SAY "SAVED" WHEN NOTHING WAS ─────
    //
    // 2026-11-02. The author wrote a passage under Methods, saved it four
    // times, was told "saved" each time, and it was gone: *"I received messages
    // it was being saved okay (several saves in fact) - but ... the text is not
    // there"*. Each save wrote the EMPTY STRING. Methods had no text, so BD
    // built a placeholder card (the `chunks.length === 0` branch), and the
    // read-back above returned '' from a card reference that no longer pointed
    // at what was on screen -- the layout write logged between his saves had
    // re-rendered the stack. The words never left the browser.
    //
    // Compare the same failure elsewhere in this project: "the model's newest
    // card is not the one on screen". A stale card reference reads as EMPTY,
    // not as an error, which is what makes it so dangerous on a save path.
    //
    // Two guards, and both are DIALOGS, because devStatus is a few words in a
    // corner that a confident user walks away from:
    //   - empty assembled text is refused outright; it is never what anyone
    //     means, and the previous value exists nowhere recoverable.
    //   - a save that would cut existing text by more than half asks first.
    const existing = String(node.data('text') || '');
    if (!text.trim()) {
      console.warn('[Sv] refused: assembled text is EMPTY for "' + name + '"');
      devStatus('NOT saved — the card read as empty');
      alert('NOT SAVED — nothing was written.\n\n' +
            'The text assembled from the cards came through EMPTY, so saving ' +
            'would have erased "' + name + '" rather than filled it.\n\n' +
            'Whatever you typed has not reached the save. Check the card still ' +
            'shows your words — if it does, this is a bug worth reporting; if it ' +
            'does not, the text is only in the card you typed it into.');
      return;
    }
    if (existing.trim() && text.length < existing.length / 2) {
      const ok = confirm('This save would SHORTEN "' + name + '" from ' +
                         existing.length + ' characters to ' + text.length + '.\n\n' +
                         'That is less than half of what is stored. If you did not ' +
                         'mean to delete most of it, cancel now — the stored text ' +
                         'cannot be recovered afterwards.\n\nSave anyway?');
      if (!ok) { devStatus('not saved — kept the longer stored text'); return; }
    }

    const wsNow = wsRef.current;
    if (!wsNow || !wsNow.connected) { devStatus('ws not open'); return; }
    devStatus('saving…');
    wsNow.on('msg', function handler(m) {
      if (!m || m.type !== 'edit_node_text') return;
      wsNow.off('msg', handler);
      if (m.error) {
        if (m.error === 'bad_code') forgetCurationCode();
        // A refusal from the server is a DIALOG too. `empty_text` means the
        // two guards disagreed, which is exactly the condition that lost a
        // passage, so it must not be four words in a corner.
        if (m.error === 'empty_text') {
          alert('NOT SAVED — nothing was written.\n\n' +
                (m.detail || 'The server refused an empty save.'));
        }
        devStatus(m.error); return;
      }
      devStatus(`saved ${name}`);
      // Update in-memory node text so next tap re-parses the fresh chunks.
      node.data('text', text);
      // Also refresh readingState.chunks so subsequent Sv rounds see the
      // committed content, not stale.
      readingState.chunks = splitNodeChunks(text);
    });
    wsNow.emit('msg', { type: 'edit_node_text', code, label, name, text });
  });

  // --- Default panel node-text Save --- RETIRED 2026-07-25
  //
  // The Save button was orphaned by always-on-chat (default panel never got
  // the bdName/bdLabel metadata Save required). Button removed from HTML
  // and CSS. Node text editing now goes through `bd_tool.js write` against
  // nav_nodes_text.md — that path is documented in BackupNotes.md and the
  // bd-tool-and-helper-messages memory. Server's edit_node_text handler is
  // still live in case any other client path uses it.

  // --- Cluster editor bar buttons ---

  document.getElementById('editor-save-btn').addEventListener('click', () => {
    if (!editSelectedClusterId || !editSelectedTextNodeId) return;
    const textNode    = cy.getElementById(editSelectedTextNodeId);
    const clusterNode = cy.getElementById(editSelectedClusterId);
    if (!textNode.length || !clusterNode.length) return;
    const wsNow = wsRef.current;
    if (!wsNow || !wsNow.connected) return;

    const ta = parseFloat(document.getElementById('sp-tagged-as').value);
    const rw = parseFloat(document.getElementById('sp-resonates-with').value);
    const bt = parseFloat(document.getElementById('sp-bridges-to').value);
    const ec = parseFloat(document.getElementById('sp-echoes').value);
    const gi = parseFloat(document.getElementById('sp-gives').value);
    const props = {};
    if (ta > 0) props.tagged_as      = ta;
    if (rw > 0) props.resonates_with = rw;
    if (bt > 0) props.bridges_to     = bt;
    if (ec > 0) props.echoes         = ec;
    if (gi > 0) props.gives          = gi;

    wsNow.emit('msg', {
      type:        'edit_save',
      code:        curationCodeToSend(),
      textNodeUrl: textNode.data('url'),
      clusterName: clusterNode.data('name'),
      work:        textNode.data('source_text'),
      props,
    });
  });

  document.getElementById('editor-delete-btn').addEventListener('click', () => {
    if (!editSelectedClusterId || !editSelectedTextNodeId) return;
    const textNode    = cy.getElementById(editSelectedTextNodeId);
    const clusterNode = cy.getElementById(editSelectedClusterId);
    if (!textNode.length || !clusterNode.length) return;
    const wsNow = wsRef.current;
    if (!wsNow || !wsNow.connected) return;

    wsNow.emit('msg', {
      type:        'edit_delete',
      code:        curationCodeToSend(),
      textNodeUrl: textNode.data('url'),
      clusterName: clusterNode.data('name'),
      work:        textNode.data('source_text'),
    });
  });

  function rebuildClusterEditGrid() {
    if (!chipGridParams) return;
    const { chipW, chipH, chipStepX, chipStepY, chipStartX, chipBlockTop, chipsPerRow } = chipGridParams;
    const startNode = editSelectedClusterId ? cy.getElementById(editSelectedClusterId) : null;
    const sortedClusters = sortClustersByRgb(cy.nodes('[type="Cluster"]').toArray(), startNode);
    cy.nodes('[type="ClusterEditChip"]').remove();
    sortedClusters.forEach((cluster, i) => {
      const row    = Math.floor(i / chipsPerRow);
      const col    = i % chipsPerRow;
      const chipId = 'cec_' + cluster.id();
      cy.add({
        group: 'nodes',
        data: {
          id:           chipId,
          type:         'ClusterEditChip',
          mainClusterId: cluster.id(),
          colour:       cluster.data('colour'),
          display_name: cluster.data('display_name') || cluster.data('name') || '',
        }
      });
      cy.getElementById(chipId).position({
        x: chipStartX + col * chipStepX + chipW / 2,
        y: chipBlockTop + row * chipStepY + chipH / 2,
      });
    });
    if (editSelectedClusterId) applyEditChipSelection(editSelectedClusterId);
  }

  document.getElementById('editor-clone-btn').addEventListener('click', () => {
    if (!editSelectedClusterId) return;
    const sourceCluster = cy.getElementById(editSelectedClusterId);
    const sourceName    = sourceCluster.data('name') || '';
    document.getElementById('clone-name-input').value = sourceName + ' (2)';
    const bar   = document.getElementById('cluster-editor-bar');
    const panel = document.getElementById('clone-panel');
    const rect  = bar.getBoundingClientRect();
    panel.style.left      = rect.left + 'px';
    panel.style.top       = (rect.bottom + 4) + 'px';
    panel.style.transform = 'none';
    panel.style.display   = 'flex';
  });

  document.getElementById('clone-cancel-btn').addEventListener('click', () => {
    document.getElementById('clone-panel').style.display = 'none';
  });

  document.getElementById('clone-confirm-btn').addEventListener('click', () => {
    const newName = document.getElementById('clone-name-input').value.trim();
    if (!newName || !editSelectedClusterId) return;
    const sourceCluster = cy.getElementById(editSelectedClusterId);
    const wsNow = wsRef.current;
    if (!wsNow || !wsNow.connected) return;
    wsNow.emit('msg', {
      type:       'edit_clone_cluster',
      code:       curationCodeToSend(),
      sourceName: sourceCluster.data('name'),
      newName,
    });
    document.getElementById('clone-panel').style.display = 'none';
  });

  function handleClusterCloned(msg) {
    const sourceNode   = cy.nodes('[type="Cluster"]').filter(n => n.data('name') === msg.sourceName).first();
    const sourceColour = sourceNode.length ? sourceNode.data('colour') : '#666666';
    cy.add({
      group: 'nodes',
      data: {
        ...msg.newCluster,
        type:         'Cluster',
        colour:       sourceColour,
        display_name: msg.newCluster.display_name || msg.newCluster.name || '',
        n_r:          0,
      }
    });
    // Add DESCENDS_FROM edges so expandToCluster shows the correct Family parents.
    // Direction follows Cytoscape convention: source=Cluster, target=Family.
    if (msg.parents && msg.parents.length) {
      msg.parents.forEach(p => {
        const familyNode = cy.nodes('[type="Family"]').filter(n => n.data('name') === p.fname).first();
        if (familyNode.length) {
          cy.add({ group: 'edges', data: {
            type:   'DESCENDS_FROM',
            source: msg.newCluster.id,
            target: familyNode.id(),
            weight: p.weight ?? 1,
          }});
        }
      });
    }
    if (editSelectedClusterId) {
      // In snake edit view: hide the raw Cluster node (it's shown via a chip)
      // and rebuild the grid. Do NOT change the selection — the clone will appear
      // in its natural colour-sorted position adjacent to the source cluster.
      cy.getElementById(msg.newCluster.id).hide();
      rebuildClusterEditGrid();
    }
  }

  function handleClusterRelMsg(msg) {
    const clusterNode = cy.nodes('[type="Cluster"]')
      .filter(n => n.data('name') === msg.clusterName).first();

    if (msg.type === 'cluster_rel_saved') {
      const textNode = cy.nodes('[type="TextNode"]')
        .filter(n => n.data('url') === msg.textNodeUrl).first();
      if (textNode.length && clusterNode.length) {
        const existing = textNode.outgoers('edge[type="CLUSTER_REL"]')
          .filter(e => e.target().id() === clusterNode.id()).first();
        if (existing.length) {
          ['tagged_as', 'resonates_with', 'bridges_to', 'echoes', 'gives']
            .forEach(k => existing.removeData(k));
          if (msg.props) Object.keys(msg.props).forEach(k => existing.data(k, msg.props[k]));
        } else {
          const edgeData = {
            type:   'CLUSTER_REL',
            source: textNode.id(),
            target: clusterNode.id(),
          };
          if (msg.props) Object.assign(edgeData, msg.props);
          cy.add({ group: 'edges', data: edgeData });
        }
      }
    } else if (msg.type === 'cluster_rel_deleted') {
      const textNode = cy.nodes('[type="TextNode"]')
        .filter(n => n.data('url') === msg.textNodeUrl).first();
      if (textNode.length && clusterNode.length) {
        textNode.outgoers('edge[type="CLUSTER_REL"]')
          .filter(e => e.target().id() === clusterNode.id())
          .remove();
      }
    }

    // Refresh snake view text-node background colours with updated edge data
    if (editSelectedClusterId) applyEditChipSelection(editSelectedClusterId);

    // Update Cluster n_r badge
    if (clusterNode.length && msg.n_r !== undefined) {
      clusterNode.data('n_r', msg.n_r);
      addBadge(clusterNode);
      // lastClusterNode is the only visible Cluster node in snake view. It's visually
      // repurposed to show the selected cluster's colour/label (applyEditChipSelection),
      // so if it's a different node its badge also needs to reflect the saved count.
      if (lastClusterNode && lastClusterNode.length && lastClusterNode.id() !== clusterNode.id()) {
        const orig = lastClusterNode.data('n_r');
        lastClusterNode.data('n_r', msg.n_r);
        addBadge(lastClusterNode);
        lastClusterNode.data('n_r', orig);  // preserve actual data; exitSnakeView restores badge
      }
    }

    // Update CONTAINS_CLUSTER edge count and gateway badge (cluster view).
    // If no CONTAINS_CLUSTER edge exists yet (first association), create it in Cytoscape.
    if (clusterNode.length && msg.cc_count !== undefined) {
      let ccEdge = clusterNode.incomers('edge[type="CONTAINS_CLUSTER"]')
        .filter(e => e.source().data('source_text') === msg.work).first();
      if (!ccEdge.length) {
        const gwNode = cy.nodes('[type="TextNode"][?gateway]')
          .filter(n => n.data('source_text') === msg.work).first();
        if (gwNode.length) {
          cy.add({ group: 'edges', data: { type: 'CONTAINS_CLUSTER', source: gwNode.id(), target: clusterNode.id(), count: msg.cc_count } });
          ccEdge = clusterNode.incomers('edge[type="CONTAINS_CLUSTER"]')
            .filter(e => e.source().data('source_text') === msg.work).first();
        }
      }
      if (ccEdge.length) {
        ccEdge.data('count', msg.cc_count);
        const gw = ccEdge.source();
        gw.data('n_r', msg.cc_count);
        addBadge(gw);
      }
    }

    clearEditSelection();
  }

  // enterNode — programmatic "navigate to and read this node" used by the
  // return-from-standalone flow. Combines markReadNode (sets lastReadNodeId
  // + visual border) with expandToNode (sets activeNodeId, shows one-hop
  // neighbourhood). Matches what a manual read-tap achieves, minus the
  // read-tap's own tooltip/panel routing (caller handles that separately).
  function enterNode(node) {
    if (!node || !node.length) return;
    // 2026-08-14 v2 — no promote here either. Any card that follows this
    // programmatic navigation (return-from-standalone auto-loads a
    // system/local card) goes through createCard, which handles the
    // Current-slot rotation. Firing promote here as well was leaving
    // Current empty until the follow-up card arrived, which the user
    // read as a bug (see cy.on('tap','node') comment above).
    markReadNode(node, cy);
    expandToNode(node);
  }

  // §2 — the partner left: dim their marks, do not remove them. Exposed
  // because bnGone and renderMarks are setupInteractions' own state and init()
  // cannot reach them; assigning across that boundary threw a ReferenceError
  // under module strict mode and killed the rest of the handler.
  function markBuddyGone() {
    bnGone = true;
    // Forget where they were, so nothing downstream keeps acting on it: no route
    // arrow, no hop count, and the Remote control has no node to name. The halos
    // are handled by remoteLive in renderMembership, but the arrow and the button
    // read this state directly.
    remoteViewIds.clear();
    remoteCurrentId = null;
    remotePrevId    = null;
    clearNextStep();
    renderMarks();
  }

  return { publishCurrentPosition, refitBars, reassertMarks, handleExploreMsg, markBuddyGone, appendBuddyChip, resetBuddyBar, handleClusterRelMsg, handleClusterCloned, createCard, setChatText, prependSystemCard, prependPartnerCard, handleChatReady, setSendBtn, updateSendBtn, sendTopLocalCard, handleBuddyCardAck, topLocalCard, getActiveNodeId: () => activeNodeId, getLastReadNodeId: () => lastReadNodeId, enterNode, jumpToNode, addYouChip, toggleMediaBar, addSessionTrack, saveYouBreadcrumbs, restoreYouBreadcrumbs, refreshCardOpacities, devStatus, openNodeAsTap };

}

// --- n_r badge overlay ---

function setupNrBadges(cy) {
  const container = document.getElementById('cy');
  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none;overflow:hidden;z-index:1;';
  container.appendChild(overlay);

  const badges = new Map();

  cy.nodes().forEach(node => {
    const nr = node.data('n_r');
    if (!nr || nr <= 0) return;
    if (node.data('type') === 'root') return;
    const div = document.createElement('div');
    div.textContent = String(nr);
    div.style.cssText = 'position:absolute;font-size:9px;font-family:sans-serif;line-height:1;display:none;transform:translate(-50%,-100%);';
    div.style.color = node.data('gateway') ? 'rgba(0,0,0,0.75)' : 'rgba(255,255,255,0.65)';
    overlay.appendChild(div);
    badges.set(node.id(), div);
  });

  function updatePositions() {
    const fontSize = Math.max(5, 9 * cy.zoom()) + 'px';
    badges.forEach((div, id) => {
      const node = cy.getElementById(id);
      if (!node.length || !node.visible()) { div.style.display = 'none'; return; }
      div.style.display = 'block';
      div.style.fontSize = fontSize;
      // 2026-08-21 — measure from the node BODY, never from the bounding box.
      // The box grows to enclose the OUTLINE as well as the border, and the
      // old formula subtracted only border-width — so every pixel of halo
      // pushed the badge outward. A Blue Node's 6px ring put it half outside
      // the fill; the Snap's two rings swallowed it whole. The body is the
      // thing the badge belongs to, and no outline can move it.
      //
      // Then step in past whatever border is drawn, which depends on
      // border-position: 'center' straddles (half inside), 'inside' is wholly
      // within, 'outside' takes nothing from the interior at all. Read it
      // rather than assume it — renderMarks writes 'outside' on marked nodes,
      // and the plain Cluster border is 'center'.
      const zoom  = cy.zoom();
      const rp    = node.renderedPosition();
      const bodyBottom = rp.y + node.renderedHeight() / 2;
      const bw    = (parseFloat(node.style('border-width')) || 0) * zoom;
      const bpos  = node.style('border-position') || 'center';
      const inset = bpos === 'inside' ? bw : bpos === 'outside' ? 0 : bw / 2;
      div.style.left = rp.x + 'px';
      div.style.top  = (bodyBottom - inset - 3) + 'px';
    });
  }

  cy.on('render', updatePositions);

  function addBadge(node) {
    const nr = node.data('n_r');
    if (badges.has(node.id())) {
      // Always update existing badge text — clears it (to '') when nr=0 so
      // the temp-swap in applyEditChipSelection doesn't leave stale counts visible
      badges.get(node.id()).textContent = (nr && nr > 0) ? String(nr) : '0';
      return;
    }
    if (!nr || nr <= 0) return;
    const div = document.createElement('div');
    div.textContent = String(nr);
    div.style.cssText = 'position:absolute;font-size:9px;font-family:sans-serif;line-height:1;display:none;transform:translate(-50%,-100%);';
    div.style.color = node.data('gateway') ? 'rgba(0,0,0,0.75)' : 'rgba(255,255,255,0.65)';
    overlay.appendChild(div);
    badges.set(node.id(), div);
  }

  return { addBadge };
}

// --- Socket.IO connection helpers ---

// (2026-07-13) Migrated from raw WebSocket to Socket.IO. `io()` with no
// args uses same-origin auto-detected protocol. Server-side
// connectionStateRecovery (see server.js) gives us automatic session
// recovery on reconnection within 60 s — chat + pair state survive iOS
// tab-suspension events.
//
// The `ws` variable name is preserved throughout the client for minimal
// diff; despite the name it is now a Socket.IO Socket, not a raw
// WebSocket. Translations that applied globally:
//   ws.send(JSON.stringify(x))          →  ws.emit('msg', x)
//   ws.readyState === WebSocket.OPEN    →  ws.connected
//   ws.addEventListener('message', h)   →  ws.on('msg', h)
//     — h now takes the message object directly (no JSON.parse needed)
//   ws.removeEventListener('message', h)→  ws.off('msg', h)
//   ws.close()                          →  ws.disconnect()
function connectWS() {
  return new Promise((resolve, reject) => {
    const ws = io();
    ws.on('connect',       () => resolve(ws));
    ws.on('connect_error', () => reject(new Error('Socket.IO connection failed')));
  });
}

// 2026-12-10 — the server runs ONLY queries on its READ_QUERY_ALLOW list
// (server.js). A new query here must be added there too, or it is refused
// with error 'query_not_allowed' (and logged as REFUSED in the server log).
function queryWS(ws, type, query, params = {}) {
  return new Promise((resolve, reject) => {
    function handler(msg) {
      if (!msg || msg.type !== type) return;
      ws.off('msg', handler);
      if (msg.error) reject(new Error(msg.error));
      else resolve(msg.records);
    }
    ws.on('msg', handler);
    ws.emit('msg', { type, query, params });
  });
}

// ── Fetching nodes the client does not have (blue_node_spec.md §7.3) ──────
//
// A client that loaded before a node was created has no way to show it — today
// that fails silently (`if (!main.length) return;`). These two functions repair
// it on demand, over the SAME query channel the graph load already uses.
//
// LABEL-SCOPED BY NECESSITY. Memgraph 3.2.1 has no global property index, so
// `MATCH (n) WHERE n.updated_at > $t` is a full scan (verified by EXPLAIN:
// ScanAll + Filter, versus ScanAllByLabelProperties when a label is given).
// Eight indexed lookups cost nothing; the tempting one-liner silently does not
// scale — see spec §7.5.
const SYNC_LABELS = ['TextNode', 'Cluster', 'Family', 'SubFamily', 'Entry', 'Root'];  // also READ_SINCE_LABELS in server.js — change both

// queryWS resolves on the FIRST reply whose `type` matches, so two fetches in
// flight with the same type would resolve each other's promise — the second
// crumb's node landing in the first's caller. A counter makes every request
// its own conversation.
let syncReqSeq = 0;

// One node plus its immediate edges. The edges come back whole; the CALLER
// decides which to keep, because cytoscape cannot hold an edge whose other end
// is missing (spec §7.3).
function fetchNodeByUrl(ws, url) {
  return queryWS(ws, 'fetch_node_' + (++syncReqSeq),
    'MATCH (n {url: $url}) ' +
    'OPTIONAL MATCH (n)-[r]-(m) ' +
    'RETURN n, r, m',
    { url });
}

// Everything changed since `since` (ms UTC), one indexed query per label.
async function fetchNodesSince(ws, since) {
  const out = [];
  for (const label of SYNC_LABELS) {
    const rows = await queryWS(ws, 'fetch_since_' + label + '_' + (++syncReqSeq),
      'MATCH (n:' + label + ') WHERE n.updated_at > $since ' +
      'OPTIONAL MATCH (n)-[r]-(m) ' +
      'RETURN n, r, m',
      { since });
    out.push(...rows);
  }
  return out;
}

// Add fetched rows to the live graph. Returns the node ids actually added.
//
// Edges are added only where BOTH ends are present — deliberately, per spec §4:
// unknown neighbours are NOT imported, so the graph stays a record of where the
// pair has actually been rather than quietly growing.
function addFetchedRows(cy, rows) {
  const added = [];
  // Nodes first: an edge cannot be added before its endpoints exist.
  for (const rec of rows) {
    if (!rec || !rec.n) continue;
    const nd = buildNodeData(rec.n);
    if (!cy.getElementById(nd.id).length) { cy.add({ group: 'nodes', data: nd }); added.push(nd.id); }
  }
  for (const rec of rows) {
    if (!rec || !rec.r || !rec.m) continue;      // OPTIONAL MATCH gives null for an edgeless node
    const ed = buildEdgeData(rec.r, rec.n, rec.m);
    ed.id = 'r_' + ed.id;                        // same prefix rule as the graph load
    if (cy.getElementById(ed.id).length) continue;
    if (!cy.getElementById(ed.source).length || !cy.getElementById(ed.target).length) continue;
    cy.add({ group: 'edges', data: ed });
  }
  return added;
}

// --- Boot ---

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// --- Curation code persistence (2026-08-22) ---
//
// Retyping the code into every browser on every debug cycle was the actual
// cost of pair testing. This remembers it PER BROWSER so it is typed once.
//
// It weakens nothing: the code is enforced server-side with timingSafeEqual
// against a gitignored config, and this stores it only where it was already
// typed. Deliberately NOT an IP-based grant — cloudflared runs on this host,
// so every public visitor reaches the server from 127.0.0.1 and a loopback
// check would have handed the code to the internet.
const CURATION_STORE_KEY = 'bd_curation_code';
// 2026-09-08 — the PAIRING code is a separate secret with a separate store.
//
// It is handed to visitors who ask; the curation code carries write access to
// the corpus and is not. Keeping one key per secret means revoking one cannot
// disturb the other, and a visitor's browser never holds a curation code it was
// never given.
const PAIR_STORE_KEY = 'bd_pair_code';
const PAIR_CODE_LEN  = 4;

function storedPairCode() {
  try { return localStorage.getItem(PAIR_STORE_KEY) || ''; } catch (_) { return ''; }
}
function rememberPairCode(code) {
  try {
    if (code && code.length >= PAIR_CODE_LEN) localStorage.setItem(PAIR_STORE_KEY, code);
    else if (!code) localStorage.removeItem(PAIR_STORE_KEY);
  } catch (_) {}
}
function forgetPairCode() {
  try { localStorage.removeItem(PAIR_STORE_KEY); } catch (_) {}
}
// The code actually sent when Join is pressed. A curator holds strictly more
// authority than a paired reader, so their code is accepted for pairing too and
// they need carry only one.
function pairCodeToSend() {
  const stored = storedPairCode();
  if (stored) return stored;
  try {
    const el = document.getElementById('dev-code');
    return el ? el.value.trim() : '';
  } catch (_) { return ''; }
}
function pairCodePresent() {
  return storedPairCode().length >= PAIR_CODE_LEN || curationCodePresent();
}

// Storage throws in Safari Private mode and when cookies are blocked. Every
// path here degrades to "type it in", which is exactly the status quo, so
// failures are swallowed rather than surfaced.
function restoreCurationCode() {
  try {
    const el = document.getElementById('dev-code');
    if (!el || el.value.trim()) return;          // never overwrite live typing
    const saved = localStorage.getItem(CURATION_STORE_KEY);
    if (saved) el.value = saved;
  } catch (_) {}
}

// The curation code to SEND with a write. Companion to curationCodePresent()
// below: that one decides whether to offer a button, this one supplies the
// proof. Neither judges correctness — only the server can, and it does.
//
// 2026-09-15 — added when the server began requiring a code on edit_save /
// edit_delete / edit_clone_cluster. Those three had never sent one, because
// the server had never asked.
function curationCodeToSend() {
  try {
    const el = document.getElementById('dev-code');
    return el ? el.value.trim() : '';
  } catch (_) { return ''; }
}

// 2026-09-08 — is a COMPLETE curation code present, typed or restored?
//
// Not "is it correct": only the server can say that, and it does. This is the
// gate on OFFERING an action, so it must be answerable synchronously on every
// keystroke. A wrong code gets you as far as the button and no further.
function curationCodePresent() {
  try {
    const el = document.getElementById('dev-code');
    if (!el) return false;
    const full = el.maxLength > 0 ? el.maxLength : 4;
    return el.value.trim().length >= full;
  } catch (_) { return false; }
}

function rememberCurationCode(code) {
  try {
    // Only a COMPLETE code is worth keeping. Persisting a half-typed one would
    // restore a value that puts the UI in curator view but can never validate.
    const el = document.getElementById('dev-code');
    const full = el && el.maxLength > 0 ? el.maxLength : 4;
    if (code && code.length >= full) localStorage.setItem(CURATION_STORE_KEY, code);
    else if (!code) localStorage.removeItem(CURATION_STORE_KEY);
  } catch (_) {}
}

// Called when the SERVER rejects the code. Clears the store but leaves the
// field as typed — the user may be mid-correction, and blanking it under them
// would drop them out of curator view mid-action.
function forgetCurationCode() {
  try { localStorage.removeItem(CURATION_STORE_KEY); } catch (_) {}
}


async function init() {
  // #help-text was removed in A50 — guard the legacy assignment so init() doesn't abort.
  const helpTextEl = document.getElementById('help-text');
  if (helpTextEl) helpTextEl.textContent = helpText;

  restoreCurationCode();   // before the first render reads #dev-code

  const overlay = document.getElementById('loading-overlay');
  const msgEl   = document.getElementById('loading-msg');
  const setMsg  = t => { msgEl.textContent = t; };

  overlay.classList.add('active');
  setMsg('Connecting…');

  // Retry loop — keeps trying until both the WebSocket and the graph queries
  // succeed. Handles cold Docker / Memgraph / Cloudflare start-up gracefully
  // without blocking alerts or silent reloads.
  let ws, nodeRecords, records, cfRecords, sfRecords;
  for (let attempt = 1; ; attempt++) {
    // Connect (or reconnect) WebSocket
    while (true) {
      try { ws = await connectWS(); attachClientLogSocket(ws); break; }
      catch {
        setMsg(`Waiting for server… (${attempt})`);
        await sleep(3000);
      }
    }

    // Run queries with a 15-second timeout per attempt
    setMsg(attempt === 1 ? 'Loading graph…' : `Loading graph… (attempt ${attempt})`);
    try {
      [nodeRecords, records, cfRecords, sfRecords] = await Promise.race([
        Promise.all([
          // ── SEND EACH NODE ONCE (2026-10-08) ────────────────────────────
          // This was ONE query, `MATCH (n)-[r]->(m) RETURN n, r, m`, which
          // returns a row per EDGE carrying BOTH endpoints in full. Measured
          // here: 483 nodes, 2,725 edge rows — so node payloads crossed the
          // wire 5,450 times for 483 nodes, **11.3x**, and a TextNode is the
          // heaviest thing in the graph. BD_Viewer_Scaling_Brief.md §CC.4 rates
          // this the most valuable of the three scaling fixes and the easiest.
          //
          // `MATCH (n)` rather than a pattern predicate because every node in
          // this graph has at least one edge — checked, not assumed: the
          // proposed set is 483, the old set is 483, and the database holds
          // 483. So this cannot introduce isolated nodes that were previously
          // invisible, which is the one way it could have changed behaviour.
          queryWS(ws, 'graphNodes', 'MATCH (n) RETURN n'),
          // The edge query now carries only what buildEdgeData needs from its
          // endpoints, which is THREE fields rather than a whole node:
          //   url   — nodeId() prefers it
          //   name  — denormalised onto the edge as source_name/target_name,
          //           because a cytoscape selector cannot reach into an
          //           endpoint's data
          //   id    — nodeId()'s fallback for the 42 url-less orphan
          //           endpoints, which stable_id_spec.md records as
          //           load-bearing
          // toString(id(n)) is exactly what the client receives as elementId —
          // verified against a live row rather than assumed, because
          // serializeEntity sends `elementId ?? identity.toString()` and the
          // two would not have to agree.
          queryWS(ws, 'graphEdges',
            'MATCH (n)-[r]->(m) RETURN r, ' +
            'n.url AS sUrl, n.name AS sName, toString(id(n)) AS sEid, ' +
            'm.url AS tUrl, m.name AS tName, toString(id(m)) AS tEid'),
          queryWS(ws, 'clusterFamily',
            'MATCH (c:Cluster)-[r]-(f:Family) RETURN c, r, f'),
          queryWS(ws, 'subfamilyLinks',
            'MATCH (sf:Family)-[r:DESCENDS_FROM]->(f:Family) RETURN sf, r, f'),
        ]),
        sleep(8000).then(() => { throw new Error('timeout'); }),
      ]);
      break; // success
    } catch (err) {
      console.warn('Load attempt', attempt, 'failed:', err.message);
      ws.disconnect(); // close so stale message listeners are dropped
      await sleep(2000);
    }
  }

  // ── A NODE LINK SHOULD LOOK LIKE A DESTINATION, NOT A BOOT SEQUENCE ──────
  //
  // The author: arriving by a copied View link briefly shows BD's load screens,
  // and "this will discourage external creators from pasting a node View in".
  // Right — and the flash is everything that happens AFTER this line: the graph
  // is built, Root is primed, its card is made, and only then does
  // handleNodeIdArrival jump to the node and press View. The curtain was going
  // up before the stage was set.
  //
  // So for a /n/<uuid> arrival the overlay STAYS, and is dismissed by the
  // arrival itself. Only for that case: a ?data= return is the author's own
  // round-trip, where watching it work is reassurance rather than noise.
  if (NODE_URL_UUID) {
    setMsg('Opening…');
    // THE DEAD MAN'S HANDLE IS ARMED HERE, where the decision to hold is taken,
    // and NOT inside the arrival handler. Anything that throws between this
    // line and that handler's own timer would otherwise arm nothing at all, and
    // an overlay that never lifts is a black screen — worse than the flash it
    // was added to hide.
    setTimeout(() => {
      if (!overlay.classList.contains('active')) return;
      overlay.classList.remove('active');
      console.warn('[/n] overlay lifted by the safety timeout — the arrival ' +
                   'did not complete, so something above failed');
    }, 6000);
  } else {
    overlay.classList.remove('active');
  }
  // Build element maps (deduplicate nodes and edges by ID)
  const nodesById = new Map();
  const edgesById = new Map();

  // Nodes arrive once now, from their own query — see the note on it above.
  for (const rec of nodeRecords) {
    const n = rec.n;
    const nId = nodeId(n);
    if (!nodesById.has(nId)) nodesById.set(nId, buildNodeData(n));
  }

  for (const rec of records) {
    const r = rec.r;
    // Endpoint SHIMS. buildEdgeData() and nodeId() read exactly `elementId`
    // and `properties.{url,name}` from an endpoint, so those three fields are
    // rebuilt into the shape they expect and both functions stay untouched.
    // Keeping the builders out of this is deliberate: they are shared with the
    // clusterFamily and subfamily loops below, which still pass real nodes.
    const n = { elementId: rec.sEid, properties: { url: rec.sUrl, name: rec.sName } };
    const m = { elementId: rec.tEid, properties: { url: rec.tUrl, name: rec.tName } };
    // Prefix all relationship IDs with 'r_' to avoid Cytoscape silently dropping edges
    // whose integer ID happens to equal a node's integer ID (Memgraph shares the
    // integer namespace between nodes and relationships).
    const rId = 'r_' + getElementId(r);
    if (!edgesById.has(rId)) {
      const ed = buildEdgeData(r, n, m);
      ed.id = rId;
      edgesById.set(rId, ed);
    }
  }

  // 2026-08-21 (stable_id_spec.md §4.5) — the name-based deduplication that
  // used to sit here is GONE, along with clusterIdByName / familyIdByName /
  // canonicalNodeId and the edge-rewrite loop.
  //
  // It existed because the same Cluster or Family returned different Memgraph
  // elementIds in different query contexts, so one node could enter the graph
  // twice and TextNode→Cluster edges could land on the phantom — producing
  // disconnected components that fCoSE gridded into a "neat table".
  //
  // Node ids are now the durable `url`, so the two query contexts yield the
  // SAME id and `nodesById` (a Map keyed by that id) collapses them by itself.
  // Removing the cause removed the need for the treatment.
  //
  // The 2026-07-04 warning that lived here — that TextNode dedup was reverted
  // because handleGatewayClick's follow-up query still spoke elementIds — is
  // answered by construction now: every site mints ids the same way. It is
  // preserved in stable_id_spec.md §6 rather than deleted.

  for (const rec of cfRecords) {
    const c = rec.c, r = rec.r, f = rec.f;
    const cProps = flattenProps(c.properties || {});
    const fProps = flattenProps(f.properties || {});
    const rId = getElementId(r);
    const cId = nodeId(c);
    const fId = nodeId(f);
    if (!nodesById.has(cId)) nodesById.set(cId, buildNodeData(c));
    if (!nodesById.has(fId)) nodesById.set(fId, buildNodeData(f));
    // Prefix with 'cf_' to avoid ID collision: Memgraph shares the integer namespace
    // between nodes and relationships, so rId may equal an existing TextNode's id.
    // Nodes are added to Cytoscape first; without the prefix, Cytoscape silently
    // drops the edge because the ID is already taken by a node.
    const cfEdgeId = 'cf_' + rId;
    const ed = buildEdgeData(r, c, f);
    ed.id = cfEdgeId;
    ed.source = cId;
    ed.target = fId;
    edgesById.delete('r_' + rId);  // remove main-loop entry (r_-prefixed) if present
    edgesById.set(cfEdgeId, ed);
  }

  // Ensure all SubFamily→Family DESCENDS_FROM edges are present.
  // Same elementId inconsistency as Cluster-Family edges; resolve by name.
  for (const rec of sfRecords) {
    const sf = rec.sf, r = rec.r, f = rec.f;
    const sfProps = flattenProps(sf.properties || {});
    const fProps  = flattenProps(f.properties  || {});
    const rId  = getElementId(r);
    const sfId = nodeId(sf);
    const fId  = nodeId(f);
    if (!nodesById.has(sfId)) nodesById.set(sfId, buildNodeData(sf));
    if (!nodesById.has(fId))  nodesById.set(fId,  buildNodeData(f));
    const sfEdgeId = 'sf_' + rId;
    const ed = buildEdgeData(r, sf, f);
    ed.id = sfEdgeId;
    ed.source = sfId;
    ed.target = fId;
    edgesById.delete('r_' + rId);  // remove main-loop entry (r_-prefixed) if present
    edgesById.set(sfEdgeId, ed);
  }

  // ── WHAT THE BOOT ACTUALLY COST (2026-10-08) ──────────────────────────
  // One line, forwarded to the server log by the console bridge above, because
  // BD_Viewer_Scaling_Brief.md's whole argument is that the WIRE cost is the
  // number that binds and nothing was reporting it. `rows` against `nodes` is
  // the duplication factor the scaling fixes exist to remove: it read 5,450
  // node payloads for 483 nodes before the split, and should now read 483.
  console.log('[boot] graph built:', nodesById.size, 'nodes,', edgesById.size,
              'edges — from', nodeRecords.length, 'node rows and',
              records.length, 'edge rows',
              '(+' + cfRecords.length + ' cf, +' + sfRecords.length + ' sf)');

  // ── A SELF-CHECKING CANARY (2026-10-09) ───────────────────────────────
  // The canary is a border colour in style.css, and the whole point of it is to
  // answer "am I seeing my edit or a cached copy". But style.css is the MORE
  // cacheable of the two files: at the origin it is max-age=0, and CLOUDFLARE
  // rewrites it to max-age=14400 — four hours — while viewer.js is no-store and
  // therefore always current. So the canary can be four hours stale while the
  // code is fresh, and it fails in the worst direction: a stale colour reads as
  // "old code" when the code is new. That is exactly the doubt this was written
  // to remove, and the comment in style.css still says "do not argue from
  // Cache-Control", which was true of the origin and not of the CDN.
  //
  // So viewer.js — which cannot be stale — reports what colour the CSS the
  // browser ACTUALLY HAS is painting, beside the colour this build expects.
  // Agreement means both files are current. Disagreement names the stale one.
  // The question stops being a judgement about a shade and becomes a line in
  // the log, which can be read from here.
  //
  // BD_CANARY_EXPECTED is updated in the same commit as the border, so the two
  // cannot drift without carelessness — and if they do, this says so loudly,
  // which beats the silence that let SPEAK_MODEL_MB sit wrong for a month.
  try {
    const cl = document.getElementById('copy-link-btn');
    if (cl) {
      const got = getComputedStyle(cl).borderTopColor;
      const want = BD_CANARY_EXPECTED;
      // The stylesheet names its own build, which a colour cannot: red has
      // been the canary three times in one day, so "stale" and "three
      // rotations stale" are indistinguishable by shade. Quotes are stripped
      // because a CSS string value keeps them.
      const cssBuild = (getComputedStyle(document.documentElement)
                          .getPropertyValue('--bd-css-build') || '')
                       .trim().replace(/^["']|["']$/g, '') || '(none — pre-marker)';
      // BOTH HALVES, not the colour alone. A build mismatch is exactly as much
      // a staleness signal as a colour mismatch, and reporting MATCH beside a
      // printed disagreement is worse than not checking at all.
      const colourOk = got.replace(/\s/g, '') === want.rgb.replace(/\s/g, '');
      const buildOk  = (cssBuild === want.build);
      const ok = colourOk && buildOk;
      console.log('[boot] canary: css build ' + cssBuild +
                  ', viewer expects ' + want.build +
                  ' | css paints ' + got + ', expects ' + want.rgb +
                  ' — ' + (ok ? 'MATCH, both files current'
                              : 'MISMATCH — style.css is stale, hard-reload'));
    }
  } catch (_) {}

  // Post-process edges
  edgesById.forEach(ed => {
    const src = nodesById.get(ed.source);
    const tgt = nodesById.get(ed.target);
    // Gateway TextNode↔Cluster edge widths
    const textNode    = (src && src.type === 'TextNode') ? src : (tgt && tgt.type === 'TextNode') ? tgt : null;
    const clusterNode = (src && src.type === 'Cluster')  ? src : (tgt && tgt.type === 'Cluster')  ? tgt : null;
    if (textNode && clusterNode) {
      ed.width = textNode.gateway ? 4 : 1;
    }
  });

  // Assemble Cytoscape elements from real Neo4j data only
  const elements = [];
  nodesById.forEach(nd => elements.push({ data: nd }));
  edgesById.forEach(ed => elements.push({ data: ed }));

  // Pin #cy's top to the bottom of the panel stack BEFORE cytoscape constructs,
  // so the initial cy.fit() uses the real canvas dimensions. If this runs after
  // init, the root ends up off-centre (mis-fit against the CSS fallback rect),
  // visible especially on iPhone after #default-panel grew to 34dvh.
  // 2026-08-14 v3 — panel split: #chat-panel (History) is now the last flow
  // element above #cy. #action-bar sits MID-STACK between #current-panel and
  // #chat-panel, so pinning cy.top to action-bar's bottom made cy overlap
  // History (root ended up rendered in the visible bottom half of an
  // over-tall canvas). Reference chat-panel here — same fix mirrors the
  // positionCyEl() reordering. default-panel is the pre-boot fallback for
  // the very-first-tap-not-yet-happened case; action-bar retained as a
  // last-resort defensive fallback.
  {
    const chatPanelEl = document.getElementById('chat-panel');
    const refEl = (chatPanelEl && chatPanelEl.getBoundingClientRect().height > 0 ? chatPanelEl : null)
              || document.getElementById('default-panel')
              || document.getElementById('action-bar')
              || document.getElementById('cy-you');
    const topPx = Math.ceil(refEl.getBoundingClientRect().bottom) + 'px';
    const cyEarly = document.getElementById('cy');
    cyEarly.style.top = topPx;
    // A42 §42.3 — iframe intrinsic default height (150 px per HTML spec)
    // overrides position: fixed with top+bottom on some browsers, so we
    // stamp width/height/top explicitly from #cy's measured rect.
    const iframeEl = document.getElementById('visual-iframe');
    if (iframeEl) {
      const cyRect = cyEarly.getBoundingClientRect();
      iframeEl.style.top    = cyRect.top    + 'px';
      iframeEl.style.left   = cyRect.left   + 'px';
      iframeEl.style.width  = cyRect.width  + 'px';
      iframeEl.style.height = cyRect.height + 'px';
    }
  }

  // Init Cytoscape
  const cy = cytoscape({
    container: document.getElementById('cy'),
    elements,
    style: buildStyle(),
    layout: { name: 'preset' },
    minZoom: 0.05,
    maxZoom: 8,
    wheelSensitivity: 0.3,
  });
  // Debug hook: viewer.js loads as a module so `cy` isn't automatically on
  // window. Expose the main cy instance for browser-console diagnostics.
  window.cy = cy;
  startRootButterfly(cy);   // the live Lorenz butterfly behind the root node

  computeBlendedColours(cy);
  cy.elements().hide();
  const root = cy.nodes('[type="root"]').first();
  root.show();
  // Rough initial fit — cy container may still be resizing as boot
  // completes (chat-panel .active toggle at line ~5010 hides the taller
  // default-panel and reveals the shorter chat-panel, so cy grows). The
  // authoritative re-fit is scheduled below inside the boot's rAF.
  cy.fit(root, fitPadding(cy, 120));
  if (cy.zoom() > 1.5) {
    cy.zoom({ level: cy.zoom() * ROOT_INITIAL_ZOOM_FACTOR, position: root.position() });
    cy.center(root);
  }

  const MAX_IDLE_MS = 60 * 60 * 1000; // 60 min idle → session considered ended
  const wsRef = { current: ws, lastActivity: Date.now(), maxIdleMs: MAX_IDLE_MS };

  // MM3 revised (2026-07-12) — anti-self-pair, not cross-tab kick. Server
  // stamps ws.deviceId from the bd_device_id cookie on each connection and
  // refuses to pair two ws with the same deviceId (via pair_denied
  // {reason: 'same_device'} handled below). Multiple BD tabs per browser
  // are allowed — a user returning from EV via Jump-in doesn't lose their
  // still-alive paired BD session in a different tab. Only the specific
  // gaming moment (same device completing a pair with itself) is blocked.
  // Cookie mechanism is still origin-agnostic (bd_device_id belongs to
  // BD's origin, travels with every ws upgrade regardless of where the
  // navigation came from).

  // Idle-timeout check — runs every minute, shows session-expired overlay once the
  // user has been inactive for 60 min. Connection keepalive is now handled entirely
  // server-side via WebSocket protocol ping/pong (see server.js), which is more
  // reliable than a JS timer and works even when the browser throttles background tabs.
  // ── NO AUTO LOGOUT WHILE THE CURATION CODE IS ENTERED (2026-11-02) ────
  //
  // The author: *"Can you make it so there is no auto log out if the code is
  // entered please"*. He writes node text in long sittings and steps away from
  // it; being logged out mid-passage is how work gets lost, and he had just
  // lost a passage. A curator with the code in the field is working, not an
  // abandoned tab.
  //
  // ONE SIGNAL SATISFIES BOTH CLOCKS, which is why this is here and not in two
  // places. Refreshing `wsRef.lastActivity` covers the client's 60-minute timer
  // AND the independent check in safeQuery that reads the same field; emitting
  // any message that is not `client_log` refreshes `socket.data.lastActiveAt`,
  // which is what the server's 65-minute idle reaper measures. Without the
  // emit the server would reap the socket five minutes after the client
  // stopped expiring it, which would look exactly like the bug being fixed.
  //
  // THE COST, STATED: an abandoned CURATOR tab now holds a connection slot
  // indefinitely — the precise failure the reaper was added for in August
  // ("7 connected" with two people present). Accepted because the curator is
  // one known person on one machine, and because losing his writing is worse
  // than miscounting a session. Readers without the code are unaffected.
  let curatingTicks = 0;
  const idleTimer = setInterval(() => {
    const codeEl = document.getElementById('dev-code');
    if (codeEl && codeEl.value.trim()) {
      wsRef.lastActivity = Date.now();
      try {
        if (wsRef.current && wsRef.current.connected) {
          wsRef.current.emit('msg', { type: 'curating' });
        }
      } catch (err) { console.warn('[BD] curating keepalive failed', err); }
      // Logged on the first suppression and every 30th minute after, not once
      // and not every minute: a once-only line hides a repeating state, and a
      // line a minute buries the log.
      curatingTicks++;
      if (curatingTicks === 1 || curatingTicks % 30 === 0) {
        console.log(`[BD] idle expiry suppressed — curation code entered ` +
                    `(${curatingTicks} min)`);
      }
      return;
    }
    if (curatingTicks) {
      // Code cleared: start the idle window again from now rather than from
      // whenever he last tapped, so clearing the field does not expire him on
      // the spot.
      console.log('[BD] curation code cleared — idle expiry active again');
      curatingTicks = 0;
      wsRef.lastActivity = Date.now();
      return;
    }
    if (Date.now() - wsRef.lastActivity > MAX_IDLE_MS) {
      clearInterval(idleTimer);
      // 2026-08-22 — expiry must actually LEAVE. This used to show the overlay
      // and nothing else, so the socket stayed open and the server went on
      // counting the tab in sessions.size: that is how "7 connected" happened
      // with two people actually present. Every abandoned tab held a slot for
      // as long as the browser stayed open.
      //
      // disconnect() rather than close(): it also stops Socket.IO's automatic
      // reconnection, which would otherwise walk straight back in.
      //
      // Guarded so a failure here cannot cost the user the overlay — the
      // message is the part they must not miss.
      wsRef.expired = true;
      try { if (wsRef.current) wsRef.current.disconnect(); }
      catch (err) { console.warn('[BD] expiry disconnect failed', err); }
      showSessionExpired();
    }
  }, 60000);

  const youCy = cytoscape({
    container: document.getElementById('cy-you'),
    elements: [],
    style: buildStyle(),
    layout: { name: 'preset' },
    zoom: 1,
    userZoomingEnabled: true,            // pinch / wheel zoom enabled (2026-06-29)
    userPanningEnabled: true,            // drag pan along trail
    boxSelectionEnabled: false,
  });

  const buddyCy = cytoscape({
    container: document.getElementById('cy-buddy'),
    elements: [],
    style: buildStyle(),
    layout: { name: 'preset' },
    zoom: 1,
    userZoomingEnabled: true,
    userPanningEnabled: true,
    boxSelectionEnabled: false,
  });

  // After CSS sets the new 23px bar heights, sync cytoscape's internal size
  // and fit any existing chips. Empty on first load — these are no-ops then —
  // but harmless and gives a clean reset point if the bars are ever rebuilt.
  youCy.resize();   youCy.fit();
  buddyCy.resize(); buddyCy.fit();

  const pairingState = { active: false, waiting: false };

  const chatBtn   = document.getElementById('chat-btn');
  const chatPanel = document.getElementById('chat-panel');
  const cyEl      = document.getElementById('cy');

  // (Chat button was previously dev-code gated; that gating was removed when
  // Pair was folded into Chat — Chat is now the single pair+chat toggle,
  // pressable at any time.)

  function positionCyEl() {
    // ── VIEW OWNS THE IFRAME'S RECT (2026-10-08) ───────────────────────
    // This function stamps INLINE top/left/width/height, which beats any
    // stylesheet rule. In View the iframe is not sharing #cy's rect at all,
    // so the honest fix is for this writer to stand down rather than for the
    // View rules to shout `!important` over it. Narrowing a selector against
    // a competing writer cost three rounds on the stepper buttons and the
    // lesson was to remove the competition, not to out-specify it.
    if (document.body.classList.contains('view-active')) return;
    // 2026-08-14 — panel split changes what sits at the bottom of the
    // panel stack. Layout is now:
    //   #current-panel  →  #action-bar  →  #chat-panel  →  cy
    // so #chat-panel (History) is the last flow element above cy.
    // #action-bar is NO LONGER the correct pin — it's mid-stack now.
    // Fall back through the pre-split candidates for defensive safety.
    // 2026-08-17 — Nodes mode collapses to a single reading pane: History is
    // hidden and the action-bar strip is zero-height, so #current-panel is the
    // bottom-most visible flow element and must anchor #cy. Edit/Player keep
    // the split, where #chat-panel (History) is the bottom-most.
    const nodesMode = !document.body.classList.contains('edit-active') &&
                      !document.body.classList.contains('player-active');
    // 2026-08-20 — FEEDBACK LOOP FIX. In Player mode the anchor below is
    // #chat-panel (History), and the Kolam branch of positionExtendPanel grows
    // that pane down to the canvas top. So: grown pane → anchor lower → iframe
    // top pushed down → iframe shorter → canvas smaller and LOWER → pane grown
    // deeper still. One pass per event hid it; adding settle re-runs for the
    // rotation bug turned it into a runaway, which is why the pane kept the
    // screen and the square collapsed.
    //
    // Clearing the inline height here means the anchor is always measured
    // against the pane's NATURAL height, so every pass computes the same
    // geometry and positionExtendPanel re-grows from a stable canvas rect.
    // Idempotent, and the collapse-and-regrow happens within one frame.
    const histNatural = document.getElementById('chat-panel');
    if (histNatural) histNatural.style.height = '';
    const currentPanelEl = document.getElementById('current-panel');
    const refEl =
      (nodesMode && currentPanelEl && currentPanelEl.getBoundingClientRect().height > 0 ? currentPanelEl : null) ||
      (chatModeActive && chatPanel.getBoundingClientRect().height > 0 ? chatPanel : null) ||
      document.getElementById('default-panel') ||
      document.getElementById('action-bar') ||
      document.getElementById('cy-you');
    // 2026-08-27 — the CONTROL PANEL takes the anchor, and the canvas starts
    // below it. Both are driven from the same measurement so they cannot
    // separate; giving the panel its own would be a second writer, and this
    // file has been bitten by that three times.
    const anchorBottom = Math.ceil(refEl.getBoundingClientRect().bottom);
    const topPanel = document.getElementById('bd-toppanel');
    if (topPanel) topPanel.style.top = anchorBottom + 'px';
    const topPx = (anchorBottom + TOP_PANEL_H) + 'px';
    cyEl.style.top = topPx;
    // A42 §42.3 — #visual-iframe must share #cy's rect exactly. iframe
    // elements have an HTML intrinsic default height of 150 px that the
    // browser can honour even under position: fixed with top+bottom set,
    // so we stamp explicit width/height/top from #cy's bounding rect
    // rather than relying on CSS to derive them.
    const iframeEl = document.getElementById('visual-iframe');
    const GRID_MODULES = ['/bd_M_ABC/', '/bd_M_Fractal/'];   // modules on the panel-grid layout
    const isGridModule = !!(iframeEl && iframeEl.src &&
                            GRID_MODULES.some(u => iframeEl.src.indexOf(u) !== -1));
    if (isGridModule) {
      // 2026-08-18 — music-player grid module (music_player_layout_spec): the
      // iframe = the panel-width COLUMN. Match the bottom panel's left/width
      // (40% centred on desktop, 100% mobile), start 5px below it, fill down to
      // the breadcrumb clearance. Fractal joined the grid 2026-08-19; add any
      // further grid module to GRID_MODULES above.
      const rr = refEl.getBoundingClientRect();
      // + TOP_PANEL_H, because #bd-toppanel sits between the anchor and the
      // canvas and is OPAQUE.
      //
      // 2026-09-23 — this said `rr.bottom + 5`, which starts the iframe AT the
      // anchor, so the module's first 50px lay under that panel. #cy has
      // always been given `anchorBottom + TOP_PANEL_H` for exactly this
      // reason; the grid branch was written later and did not inherit it.
      //
      // It cost an afternoon because every measurement was RIGHT. The buttons
      // reported at y 470..516, nothing overlapped them, nothing clipped the
      // iframe, the wrapper was exactly where it should be — and they were
      // invisible, because a fixed panel at z-index 6 was painted over the
      // top of them. BD's own arrows survived in the same band only because
      // they are z-index 7. document.elementFromPoint named it in one line
      // after six rounds of arithmetic could not.
      const top = Math.ceil(rr.bottom) + TOP_PANEL_H + 5;
      iframeEl.style.top    = top + 'px';
      iframeEl.style.left   = Math.round(rr.left)  + 'px';
      iframeEl.style.width  = Math.round(rr.width) + 'px';
      iframeEl.style.height = Math.max(0, window.innerHeight - 90 - top) + 'px';
    } else if (iframeEl) {
      const cyRect = cyEl.getBoundingClientRect();
      // Only stamp when #cy has non-zero dimensions. In Player mode #cy has
      // `.hidden` (display: none) so its rect collapses to zeros — if we
      // stamped those zeros onto the iframe, its inner module would render
      // into a 0×0 viewport and appear blank. Skipping the stamp keeps the
      // most recent good rect (from the last un-hidden call) so the iframe
      // stays sized correctly across the toggleChatMode → setViewMode('player')
      // rAF sequence used by the ?data= return-from-standalone flow.
      if (cyRect.width > 0 && cyRect.height > 0) {
        // MM3 right-reserve for DESKTOP landscape (V_Kolam needs the 100 px
        // band for the invite panel on the right).
        //
        // v13 — MOBILE left-reserve REMOVED. Was globally shifting every
        // module iframe right by 88 px which caused unwanted crosstalk on
        // music_module (its top-row LH-actions + centred title + Play/Stop
        // all shifted right). Instead each module handles its own gutter
        // for BD's extend panel via its own CSS (V_Kolam adds padding-left
        // in its portrait media query; music_module accepts the panel
        // overlapping only its bottom stepper-band, which was invisible-
        // anyway on the leftmost steppers).
        const isDesktop     = window.innerWidth > 767;
        const reserveRight  = isDesktop ? 100 : 0;
        const stampedWidth  = Math.max(0, cyRect.width - reserveRight);
        iframeEl.style.top    = cyRect.top    + 'px';
        iframeEl.style.left   = cyRect.left   + 'px';
        iframeEl.style.width  = stampedWidth  + 'px';
        iframeEl.style.height = cyRect.height + 'px';
      } else if (iframeEl.classList.contains('active')) {
        // 2026-08-18 — #cy is hidden (Player mode) but the module iframe is
        // showing. Compute the rect from the intended #cy geometry (top =
        // refEl.bottom via topPx, CSS bottom:90px, full width) so the iframe
        // follows the CURRENT Player pane layout instead of a stale Nodes-mode
        // rect. Fixes the History pane overlapping the iframe top when Player is
        // entered straight from Nodes (Edit→Player already had the right rect).
        const top          = parseInt(topPx, 10) || 0;
        const isDesktop    = window.innerWidth > 767;
        const reserveRight = isDesktop ? 100 : 0;
        const w = Math.max(0, window.innerWidth  - reserveRight);
        // 90 was the old #cy bottom, clearing the two breadcrumb strips. They are
        // retired and the canvas now ends at CY_BOTTOM; the iframe shares #cy's
        // rect exactly (A42 §42.3), so it has to move with it or Player mode
        // keeps a 53px band of dead space the canvas no longer has.
        const h = Math.max(0, window.innerHeight - CY_BOTTOM - top);
        iframeEl.style.top    = top + 'px';
        iframeEl.style.left   = '0px';
        iframeEl.style.width  = w + 'px';
        iframeEl.style.height = h + 'px';
      }
    }

    // ── COLLAGE PREVIEW: THE MUSIC MODULE AS A CLIPPED OVERLAY ───────────
    // STAGE 1 of the overlay design. The music frame now covers the WHOLE
    // module rect — the same rect the visual module has — and is CLIPPED to
    // just the region its transport occupies. Everything outside the clip
    // belongs to the module underneath, for the eye and for the mouse alike.
    //
    // Why clipped rather than made pointer-transparent: pointer events inside
    // an iframe cannot pass through to the parent document, because the iframe
    // ELEMENT is the hit target. `pointer-events: none` on the frame would make
    // Play unclickable along with everything else. A clip-path takes part in
    // hit-testing, so the clipped-away area is not a target at all.
    //
    // That is what makes one frame able to hold two separated parts: the clip
    // need not be a single rectangle. Stage 1 clips to one region and should
    // look EXACTLY like the small bar it replaces — that is its whole test.
    // Stage 2 adds the stepper region to the clip.
    //
    // Still AFTER the stamps above and never instead of them, for the reason
    // the earlier attempt proved: in Player mode #cy is display:none, its rect
    // is zeros, and a branch of its own returned before the fallback that keeps
    // the last good rect. This reads what the working code just wrote.
    // ── THE TEXT LAYER TAKES THE SQUARE ─────────────────────────────────
    // Before the music block, because both need the square and measuring it
    // twice would be two writers of one number.
    //
    // AND IT RE-MEASURES, which the first cut did not. Coming back from View
    // the square is briefly still View's — `min(100vw, 100dvh - 44px)`, far
    // larger than the preview's — because View clears the frame's inline rect
    // on the way in and the module re-lays-out from a ResizeObserver that
    // fires AFTER this pass. Placed once, the words took the View-sized square
    // and spilled past both edges of the screen, which is exactly what was
    // reported. The music overlay already had this pass; the text did not, and
    // the difference is the whole bug.
    if (document.body.classList.contains('collage-preview-text') && iframeEl) {
      const tl = document.getElementById('collage-preview-text');
      const tb = document.getElementById('collage-preview-text-body');
      const placeText = (g) => {
        // Returns false WITHOUT revealing anything. The reveal is the caller's,
        // and only ever after a successful placement.
        if (!tl || !tb || !g || !(g.width > 40)) return false;
        collageLastCanvas = g;
        tl.style.top    = Math.round(g.top) + 'px';
        tl.style.left   = Math.round(g.left) + 'px';
        tl.style.width  = Math.round(g.width) + 'px';
        tl.style.height = Math.round(g.height) + 'px';
        // 5% padding and a 4.2%-of-the-square font, View's own proportions —
        // the dividend of relative units: ONE decision serves the unreadable
        // preview and the readable View. Computed here because a square is not
        // a viewport.
        tl.style.padding  = Math.round(g.width * 0.05) + 'px';
        tb.style.fontSize = Math.max(4, Math.round(g.width * 0.042)) + 'px';
        // Under the module frame (z-index 1) or over it, by the SCRIPT's block
        // order. Under works because the figure's canvas is see-through when
        // the slot says `%%bd_background transparent`, and because the frame
        // itself is transparent in a collage preview — the fourth background.
        tl.style.zIndex = collageTextOnTop ? '2' : '0';
        const say = 'text layer ' + Math.round(g.width) + 'x' + Math.round(g.height) +
                    ' at ' + Math.round(g.left) + ',' + Math.round(g.top) +
                    ' font ' + tb.style.fontSize + ' z' + tl.style.zIndex +
                    ' chars ' + (tb.textContent || '').length;
        if (say !== collageTextProbe) { collageTextProbe = say; console.log('[collage] ' + say); }
        return true;
      };
      const tryPlaceText = () => {
        const m = collageModuleRects(iframeEl);
        const g = (m && m.canvas) || collageLastCanvas;
        if (placeText(g)) { tl.hidden = false; return true; }
        tl.hidden = true;        // never on screen unplaced
        return false;
      };
      if (!tryPlaceText()) {
        // A BOUNDED RETRY, because two animation frames is not long enough for
        // a module frame to come up on a phone — and the two rAF passes below
        // were the only thing trying. Stops on success, on leaving the collage,
        // or after three seconds, so it cannot outlive what it is waiting for.
        if (collageTextRetry) { clearInterval(collageTextRetry); collageTextRetry = null; }
        let tries = 0;
        collageTextRetry = setInterval(() => {
          if (!document.body.classList.contains('collage-preview-text') ||
              document.body.classList.contains('view-active') ||
              ++tries > 30 || tryPlaceText()) {
            clearInterval(collageTextRetry);
            collageTextRetry = null;
            if (tries > 30) console.warn('[collage] text layer never placed — square never measured');
          }
        }, 100);
      }
      // Twice more, a frame apart: the module's own ResizeObserver settles the
      // square after this pass, and after a return from View it has a long way
      // to settle. Sets only this layer's own properties, so it cannot drive
      // another layout pass and cannot loop.
      // Same stand-down in View as the music overlay's deferred passes below.
      const textLive = () => document.body.classList.contains('collage-preview-text') &&
                             !document.body.classList.contains('view-active');
      requestAnimationFrame(() => {
        if (!textLive()) return;
        const m2 = collageModuleRects(iframeEl);
        if (placeText(m2 && m2.canvas)) tl.hidden = false;
        collageNudgeVisual(iframeEl);
        requestAnimationFrame(() => {
          if (!textLive()) return;
          const m3 = collageModuleRects(iframeEl);
          if (placeText(m3 && m3.canvas)) tl.hidden = false;
        });
      });
    }


    if (document.body.classList.contains('collage-bar') && iframeEl) {
      const bar = document.getElementById('collage-playbar');
      const t0 = parseInt(iframeEl.style.top, 10);
      const l0 = parseInt(iframeEl.style.left, 10);
      const w0 = parseInt(iframeEl.style.width, 10);
      const h0 = parseInt(iframeEl.style.height, 10);
      if (bar && [t0, l0, w0, h0].every(Number.isFinite) && h0 > COLLAGE_BAR_H + 120) {
        // The frame IS the module rect. One writer, same numbers.
        bar.style.top    = t0 + 'px';
        bar.style.left   = l0 + 'px';
        bar.style.width  = w0 + 'px';
        bar.style.height = h0 + 'px';

        const COLLAGE_BAR_MIN_W = 240;
        // ── THE SPLIT COMES FROM THE FRAME, NOT FROM THE COLUMN ─────────
        // This was `col.top + col.height / 2`, which is a RUNAWAY: the column
        // is the thing being shortened, so the next pass measures the halved
        // column, halves that, and the midpoint creeps upward until the lane
        // collapses. A measurement must not be derived from a value this code
        // is about to change.
        //
        // The frame's own height is stable — BD stamps it and nothing else
        // touches it — so the midpoint is fixed and the loop cannot start.
        // Both columns scroll far more than the lane can ever show (18 rows at
        // ~94px is three times its depth), so splitting by directive count
        // would buy nothing and half is predictable.
        const mid = t0 + Math.round(h0 / 2);
        // Frame-relative, because that is what both the clip and the module
        // need. Page coordinates would have to be converted twice and could
        // disagree once.
        const barRect = (g) => {
          // THE BAR MUST NOT BE WIDER THAN THE THING IT SITS UNDER (2026-10-24).
          //
          // Reported by the author: on a phone the transport frame's right edge
          // overhangs the graphic's by two or three pixels, while on a desktop
          // the two align exactly. One cause: `left` tracks the graphic but the
          // width was clamped to COLLAGE_BAR_MIN_W, so on a desktop — graphic
          // far wider than 240 — the clamp never binds and they agree, and on a
          // phone the clamp wins by precisely the few pixels by which the
          // graphic falls short of 240.
          //
          // A MINIMUM THAT OVERRIDES A MEASUREMENT IS NOT A MINIMUM, IT IS A
          // MISALIGNMENT. So the floor now applies only to the UNMEASURED
          // branch, where there is no graphic rect to align with and 240 is a
          // sensible guess. Where the graphic has been measured, its width is
          // the answer.
          //
          // The author's suspicion that the buttons force it out is the right
          // instinct one step removed: 240 exists because the transport needs
          // 108 + 108 + 10 gap + 6 padding = 232. At the ~237px a phone graphic
          // actually measures they still fit, so nothing has to shrink — and
          // the desktop is untouched, because the clamp was never reached there.
          // Should a graphic ever be narrower than 232, the transport will clip
          // rather than overhang, and the fix then is to let .big-btn shrink;
          // that is deliberately not done now, since it would change the
          // desktop the author reports as correct.
          const measured = (g && g.width > 40);
          const width = Math.round(measured ? g.width
                                            : Math.max(COLLAGE_BAR_MIN_W, w0 - 130 - 44));
          // `measured`, not the test repeated. left and width MUST agree about
          // whether there is a graphic rect: that is the whole of the alignment,
          // and two copies of one condition is how they would come to disagree.
          const left  = Math.round(measured ? (g.left - l0) : 0);
          // Flush with the frame's bottom, or just under the square when the
          // square is tall enough to reach into that band. 52 == the reserve
          // `.canvas-wrapper` keeps, so the two usually coincide exactly.
          const flush = h0 - COLLAGE_BAR_H;
          const under = (g && Number.isFinite(g.top))
            ? (g.top - t0) + g.height + COLLAGE_BAR_GAP
            : flush;
          return { left, top: Math.round(Math.max(flush, under)),
                   width, height: COLLAGE_BAR_H };
        };

        const apply = (g, col) => {
          const b = barRect(g);
          if (g && g.width > 40) collageLastCanvas = g;

          // ── STAGE 2: THE CLIP COVERS BOTH REGIONS ───────────────────────
          // The transport sits at the bottom-left and the steppers up the
          // right, so the clip has to admit both. It is still ONE rectangle,
          // deliberately: the bounding box of the two is the band from the
          // lane's midpoint down to the frame's bottom, and a single `inset()`
          // says that. A two-region clip would need `path()` with two
          // subpaths, which is a narrower feature for no gain.
          //
          // What that band costs is clicks on the graphic's lower half, which
          // the canvas never wanted — it takes no pointer input at all — and
          // clicks on Kolam3D's lower column, which is exactly the half
          // Kolam3D is now told to stop short of. Nothing reachable is lost.
          const top = col ? Math.max(0, mid - t0) : b.top;
          bar.style.clipPath = 'inset(' + top + 'px 0px 0px 0px)';

          // Where to draw inside that clip. The module cannot know: only BD
          // can see where the module UNDERNEATH put its canvas and its column.
          const msg = { type: 'bd_collage_layout', bar: b };
          if (col) {
            msg.col = {
              left:   Math.round(col.left - l0),
              top:    Math.round(mid - t0),
              // Down to the frame's bottom, not to the column's — the column's
              // height is the value being changed and cannot be read back.
              height: Math.round(t0 + h0 - mid),
              width:  Math.round(col.width),
            };
          }
          try { bar.contentWindow.postMessage(msg, '*'); } catch (_) {}

          // ── STAGE 3: AND THE MODULE UNDERNEATH YIELDS THE LOWER HALF ────
          // Without this its column would run the full depth behind the
          // overlay's clip, so its lower rows would be unreachable — visible
          // through nothing and clickable through nothing.
          if (col && iframeEl.contentWindow) {
            try {
              // Stop at the midpoint. Computed from the column's TOP, which is
              // stable, and never from its height, which this is setting.
              iframeEl.contentWindow.postMessage({ type: 'bd_collage_layout',
                columnMaxHeight: Math.max(40, Math.round(mid - col.top)) }, '*');
            } catch (_) {}
          }
          return !!(g && g.width > 40);
        };

        const m = collageModuleRects(iframeEl);
        if (!apply(m && m.canvas, m && m.column)) apply(collageLastCanvas, null);

        // ── THE SECOND MEASURE ────────────────────────────────────────────
        // The module sizes its square from a ResizeObserver that fires AFTER
        // this pass, so a rect read once is read while it is still settling.
        // Sets only the overlay's clip and sends a message, so it cannot drive
        // another layout pass and cannot loop.
        // ── AND NOT ONCE VIEW HAS OPENED (2026-11-13) ─────────────────────
        // These deferred passes outlive the pass that queued them, and
        // `collage-bar` stays on the body in View — so a View pressed within
        // two frames of a preview pass (exactly what a ?mode=create&view=1
        // link does) had them land AFTER bdViewEnter cleared the frame: they
        // put the preview's clip back — inset(174px) on a 110px strip, i.e.
        // nothing visible — and sent the module the preview's bar rect. No
        // Play/Stop. positionCyEl itself stands down in View; its deferred
        // halves now do too. Measured with a probe, not inferred.
        const previewLive = () => document.body.classList.contains('collage-bar') &&
                                  !document.body.classList.contains('view-active');
        requestAnimationFrame(() => {
          if (!previewLive()) return;
          const m2 = collageModuleRects(iframeEl);
          apply(m2 && m2.canvas, m2 && m2.column);
          try {
            const c = m2 && m2.canvas, col = m2 && m2.column;
            const b = barRect(c);
            const line = 'overlay s2/3 | graphic ' +
                         (c ? Math.round(c.width) + 'x' + Math.round(c.height) : '?') +
                         ' | lane ' + (col ? Math.round(col.width) + 'x' + Math.round(col.height) : '?') +
                         ' | frame ' + w0 + 'x' + h0 +
                         ' | bar(frame-rel) ' + b.width + 'x' + b.height +
                         ' at ' + b.left + ',' + b.top;
            if (line !== collageLastProbe) {
              collageLastProbe = line;
              console.log('[collage] ' + line);
            }
          } catch (_) {}
          collageNudgeVisual(iframeEl);
          requestAnimationFrame(() => {
            if (!previewLive()) return;
            const m3 = collageModuleRects(iframeEl);
            apply(m3 && m3.canvas, m3 && m3.column);
          });
        });
      }
    }



  }

  // Kept as named constants because THREE places have to agree about them: this
  // file's canvas placement, the iframe rect that mirrors it, and the CSS
  // fallbacks. They were literals (158 / 90) and drifted out of step with the
  // comments describing them.
  // A42 §42.3 — Nodes/Player view switch. Called by the radio change handler
  // and by toggleChatMode when chat closes (forces back to Nodes).
  const visualIframe = document.getElementById('visual-iframe');

  // MM1.6 (2026-07-05) — track the module currently loaded in the iframe so
  // navigating to another node using the same module is a cheap postMessage
  // rather than a full src reload. Starts null: the iframe has no src at
  // page load (see index.html comment), so the first loadModuleForNode call
  // takes the src-swap + BD_READY path. Same-module navigations thereafter
  // take the fast postMessage path.
  let currentModuleId = null;

  // MM1.6 loader — Strategy B (see amendment discussion). Called only from
  // Player-mode entry and from the bd:node-read handler when Player is
  // active. Same module → postMessage the script (fast). Different module
  // → swap src, await BD_READY, then postMessage script.
  // ── THE COLLAGE'S PREVIEW FURNITURE MUST COME DOWN ON LEAVING ──────────
  // It did not, and the symptom read like a caching fault: pressing Back to an
  // earlier node left the collage's text layer painted over the graph, and on
  // iOS the words and the whole collage script appeared together.
  //
  // THE CAUSE IS THAT THE TEARDOWN LIVED IN THE WRONG PLACE. It was inside
  // loadModuleForNode, which is called ONLY in Player mode and which returns
  // early for a node with no module at all — so navigating back to a text node
  // never reached it, in either mode. The furniture is BD's OWN DOM, fixed and
  // z-indexed, so it outlives the iframe it was arranged around and has to be
  // taken down by whatever notices the node changed.
  //
  // Idempotent and cheap: it returns at once unless something is actually up.
  function collagePreviewTeardown() {
    const b = document.body;
    if (!b.classList.contains('collage-preview') &&
        !b.classList.contains('collage-preview-text') &&
        !b.classList.contains('collage-bar')) return;
    b.classList.remove('collage-preview', 'collage-preview-text',
                       'collage-bar', 'collage-music');
    if (collageTextRetry) { clearInterval(collageTextRetry); collageTextRetry = null; }
    const tl  = document.getElementById('collage-preview-text');
    const tlb = document.getElementById('collage-preview-text-body');
    if (tl)  tl.hidden = true;
    if (tlb) tlb.textContent = '';
    const bar = document.getElementById('collage-playbar');
    if (bar) {
      // SILENCED, not merely hidden: a hidden iframe can go on playing. And
      // its inline rect and clip cleared, or they would be waiting for the
      // next collage with the last one's geometry.
      if (bar.contentWindow) {
        try { bar.contentWindow.postMessage({ type: 'BD_STOP' }, '*'); } catch (_) {}
      }
      bar.style.top = bar.style.left = bar.style.width = bar.style.height = '';
      bar.style.clipPath = '';
      bar.style.zIndex = '';
    }
    // And the visual module gets its full stepper column back, or it would
    // stay capped for a collage it is no longer in.
    const vf = document.getElementById('visual-iframe');
    if (vf && vf.contentWindow) {
      try {
        vf.contentWindow.postMessage({ type: 'bd_collage_layout',
          columnMaxHeight: 0 }, '*');
      } catch (_) {}
    }
    // The cached square belongs to a layout that has gone. "Do not move
    // anything yet" is always better than a number from somewhere else.
    collageLastCanvas = null;
    collageTextProbe  = '';
    collageLastProbe  = '';
    collageNudged     = false;
    console.log('[collage] preview furniture down');
  }

  // ── "ONLY YOUR OUTPUT", IN ONE PLACE (2026-10-20) ───────────────────────
  //
  // bdViewEnter sent this itself, which was fine while View could only ever
  // show a module that was ALREADY loaded. Now that View loads one on demand,
  // the message can arrive before the module has a listener — and a module
  // that never hears it shows its FULL interface in View, which is the silent
  // failure this project keeps meeting. So it lives here, at init()'s own
  // block level, where loadModuleForNode's onReady can send it the moment
  // readiness is known. bdViewEnter is nested deeper and can see it.
  //
  // ALL THREE FLAGS, not just outputOnly: see the note at the call site. A
  // module not yet taught outputOnly degrades to "controls hidden, no chrome"
  // rather than showing its whole interface.
  function tellModuleOutputOnly(frame) {
    if (!frame || !frame.contentWindow) return false;
    try {
      frame.contentWindow.postMessage({ type: 'bd_ui_config',
        outputOnly: true, hideControls: true, hostChrome: false }, '*');
      return true;
    } catch (_) { return false; }
  }

  function loadModuleForNode(nodeId) {
    if (!nodeId || !visualIframe) return;
    const node = cy.getElementById(nodeId);
    if (!node || node.length === 0) return;
    const savedText = node.data('text');

    // A COLLAGE NODE IS NOT A MODULE NODE, though parseModuleId cannot tell:
    // it would return the first block's id and then the WHOLE collage script —
    // text block and all — would be posted to that module. It would mostly
    // work, which is the dangerous kind of wrong. Player mode gets the picture
    // slot and nothing else; View is where a collage is actually assembled.
    const collageHere = parseCollage(savedText);
    if (collageHere) {
      // EXPLORATION HAS TO WORK HERE TOO, and the first cut lost it in both
      // directions. This branch returned before `avNodeId` and `savedByNode`
      // were set, so the bd_av_state listener's record guard
      // — bdSameModule(text, savedByNode.get(avNodeId)) — could never pass and
      // nothing was ever remembered; then View re-posted the stored script and
      // the figure snapped back to it. Setting both is what makes a collage
      // node explorable on the same terms as a module node.
      avNodeId = nodeId;
      savedByNode.set(nodeId, savedText);
      const liveC = collageLive(savedText, explorationByNode.get(nodeId)) || collageHere;
      const slot  = collageSlot(liveC, 'visual');
      const musC  = collageSlot(liveC, 'music');

      // The PLAYBAR, preview only. The class first, because positionCyEl reads
      // it to decide whether to take its slice — and the slice has to be taken
      // in the same pass that stamps the graphic, or the graphic is briefly
      // full height and the bar lands on top of it.
      // Marks a collage in the PREVIEW. Used ONLY to make the module frame
      // see-through — never for positioning: the version that gave this class
      // its own branch in positionCyEl returned before the stamp and left the
      // graphic in the top-left corner.
      document.body.classList.add('collage-preview');
      document.body.classList.toggle('collage-bar', !!musC);

      // ── THE TEXT LAYER (2026-10-10) ───────────────────────────────────
      // Not a module: BD's own DOM, so it needs none of the overlay
      // machinery. Its CONTENT is set here; its rect, its font size and its
      // z-index are stamped by positionCyEl, which is where the square is
      // measured.
      const txtC = collageSlot(liveC, 'text');
      const tl   = document.getElementById('collage-preview-text');
      const tlb  = document.getElementById('collage-preview-text-body');
      // nodeProse — see the note at the View text body: the pause directive
      // must not be shown, and collageTextBody does not remove it.
      if (tlb) tlb.textContent = nodeProse((txtC && txtC.body) || '');
      // HIDDEN UNTIL PLACED, not shown and then positioned. A `position: fixed`
      // element with no insets falls back to its STATIC position — in the flow,
      // beside the script panel — so showing it before the square has been
      // measured puts the words there until something measures. On iOS the
      // module frame is not up for several frames, which is why the fault was
      // iOS-only and why going to Browse and back or into View and back
      // "fixed" it: those paths measure again. positionCyEl reveals it.
      if (tl)  tl.hidden = true;
      document.body.classList.toggle('collage-preview-text', !!(txtC && txtC.body));
      // THE SCRIPT'S BLOCK ORDER DECIDES THE STACKING, as it already does in
      // View: a later block sits on top. Recorded here rather than recomputed
      // in positionCyEl, which has no business parsing a script.
      collageTextOnTop = !!(txtC && slot && txtC.index > slot.index);
      if (musC && typeof loadCollagePlaybar === 'function') {
        loadCollagePlaybar(musC.moduleId, musC.script);
      } else if (typeof stopCollagePlaybar === 'function') {
        stopCollagePlaybar();
      }

      if (slot) loadCollageVisual(slot.moduleId, slot.script);
      // Re-stamp now the band has to be shared.
      try { positionCyEl(); } catch (_) {}
      return;
    }

    // Leaving a collage for an ordinary module node.
    collagePreviewTeardown();

    const moduleId = parseModuleId(savedText);
    if (!moduleId) return;                                // not a media node

    // Restore where this node was last explored to, if it was.
    //
    // The values are merged ONTO the saved text rather than replacing it, so
    // the node stays the source of everything structural and only the stepper
    // values come back. The CARD is untouched either way — it still shows the
    // node's saved script, so the Down button remains the way back to it. That
    // is the whole point: the exploration is what you see, the saved script is
    // one press away, and neither can quietly become the other.
    //
    // Sent to the module AND the viewer, so the two never disagree about what
    // reopening a node means.
    avNodeId = nodeId;
    savedByNode.set(nodeId, savedText);
    const explored = explorationByNode.get(nodeId);
    const text = explored ? mergeExploredValues(savedText, explored) : savedText;
    if (explored && text !== savedText) {
      console.log('[BD] restored exploration for ' + nodeId);
    }

    const url = getModuleUrl(moduleId);
    if (!url) {
      console.warn(`[MM1.6] Unknown module id '${moduleId}' on node ${nodeId} — ignoring`);
      return;
    }
    // Enable Copy Up (↑) whenever a script actually reaches the iframe —
    // Player-mode auto-load counts as "there's a script playing" just as
    // much as a manual Copy Down (↓) does.
    const enableCopyUp = () => {
      const cuBtn = document.getElementById('copy-up-btn');
      if (cuBtn) cuBtn.disabled = false;
    };

    if (moduleId === currentModuleId) {
      // Same module already loaded — just push the script over.
      console.log('[MM1.6] loadModuleForNode: fast path, posting bd_script_update, script length=', text.length);
      try {
        visualIframe.contentWindow.postMessage({ type: 'bd_script_update', script: text }, '*');
        pushToAV(text);   // mirror to any open Ancillary Viewer
        enableCopyUp();
      } catch (_) {}
      return;
    }
    // Different module — swap src, wait for BD_READY from the new module,
    // then send the script. Listener removes itself after firing so we
    // don't accumulate.
    console.log('[MM1.6] loadModuleForNode: swap path, setting src=', url, 'script length=', text.length);
    currentModuleId = moduleId;
    const onReady = (e) => {
      const d = e && e.data;
      if (!d || d.type !== 'BD_READY') return;
      console.log('[MM1.6] onReady: BD_READY received, source match=', e.source === visualIframe.contentWindow);
      window.removeEventListener('message', onReady);
      try {
        visualIframe.contentWindow.postMessage({ type: 'bd_script_update', script: text }, '*');
        pushToAV(text);   // mirror to any open Ancillary Viewer
        enableCopyUp();
        console.log('[MM1.6] onReady: bd_script_update posted');
        // If View is what asked for this load, the module was not listening
        // when bdViewEnter sent its bd_ui_config. Send it again now.
        if (document.body.classList.contains('view-active')) {
          tellModuleOutputOnly(visualIframe);
          console.log('[view] module ready — re-sent outputOnly');
        }
        // 2026-08-09 — module (and its abc-pane) is now up; re-anchor
        // the extend panel. Delay one frame so the abc-pane has done
        // its first layout pass.
        requestAnimationFrame(() => positionExtendPanel());
        setTimeout(() => positionExtendPanel(), 150);
      } catch (err) {
        console.warn('[MM1.6] onReady: postMessage failed', err);
      }
    };
    window.addEventListener('message', onReady);
    visualIframe.src = url;
  }

  // ── WHERE THE GRAPHIC ACTUALLY IS (2026-10-10) ────────────────────────
  // The playbar has to match the GRAPHIC's width and horizontal placement, not
  // the iframe's: the iframe also holds the module's stepper column, so a bar
  // the width of the frame covers it — which is what was reported.
  //
  // And the graphic's rect cannot be computed. The canvas keeps itself SQUARE
  // at min(wrapper width, wrapper height) and is right-aligned in its wrapper
  // behind a 44px band kept for BD's arrows, with different alignment and an
  // 88px left pad in the portrait media query. Every one of those would have to
  // be duplicated here and kept in step — a formula about someone else's
  // layout, which is the fault "measure, don't model" is named for.
  //
  // So it is MEASURED. Both frames are same-origin (BD's own host, and the
  // sandbox carries allow-same-origin), so the canvas rect is readable through
  // the wrapper. Returns null rather than a guess if the frames are not up yet;
  // the caller keeps the last good value, which is the same discipline
  // positionCyEl already applies to #cy's collapsed rect.


  function collageModuleRects(outerIframe) {
    try {
      const outerRect = outerIframe.getBoundingClientRect();
      const d1 = outerIframe.contentDocument;
      if (!d1) return null;
      let offX = 0, offY = 0, doc = d1;
      // The wrapper holds a second iframe (visual_module.html). Its offset
      // within the wrapper is added rather than assumed to be zero — it is
      // zero today, and that is exactly the kind of thing that changes.
      const inner = d1.querySelector('iframe');
      if (inner) {
        const ir = inner.getBoundingClientRect();
        offX += ir.left; offY += ir.top;
        doc = inner.contentDocument;
      }
      if (!doc) return null;
      const page = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        if (!(r.width > 0 && r.height > 0)) return null;
        return { left: outerRect.left + offX + r.left,
                 top:  outerRect.top  + offY + r.top,
                 width: r.width, height: r.height };
      };
      const canvas = page(doc.getElementById('kolam-canvas') || doc.querySelector('canvas'));
      const column = page(doc.querySelector('.control-panel'));
      if (!canvas && !column) return null;
      return { canvas, column };
    } catch (_) {
      return null;            // cross-origin one day, or simply not loaded yet
    }
  }


  // ── COLLAGE PREVIEW: THE PLAYBAR (2026-10-10) ─────────────────────────
  // Its own frame, and its own idea of what is loaded: sharing
  // `currentModuleId` between two frames is the same desync the visual
  // loader's note warns about, one frame further on.
  //
  // Always outputOnly, in the preview too — the author asked for a simple
  // playbar and NOT the steppers. For DroneFrac that is exactly Play and Stop:
  // `.player-panel` holds those two buttons and nothing else, checked rather
  // than assumed. NOTE there is therefore no volume control in it; `volume` is
  // a `%%bd_p_` stepper in the column output-only hides, so putting one here
  // is a change to the MODULE and not something BD can arrange from outside.
  // 52px, and the number is not arbitrary: it is exactly the reserve
  // `.canvas-wrapper` keeps below the square for BD's Extension strip
  // (`padding-bottom: 52px`). At 52 the two candidate positions for the bar —
  // flush with the frame's bottom, and directly under the square — COINCIDE,
  // so there is no overlap and no hang. It was 70, which is where both of
  // those faults came from.
  const COLLAGE_BAR_H   = 52;
  const COLLAGE_BAR_GAP = 0;
  let currentBarModuleId = null;
  // ── THE LAST CALLER DECIDES, EVEN BEFORE THE FRAME IS READY (2026-11-13) ──
  // Two loaders share this frame: the preview's (loadCollagePlaybar) and
  // View's (loadCollageViewPlayer), with different flags. A ?mode=create&view=1
  // link calls BOTH within a second: Create's swap path sets the src and waits
  // for BD_READY; View then saw the module id already set, took the FAST path
  // and posted its flags into a page that was not listening yet — lost — and
  // ~3 s later the preview's BD_READY listener posted the PREVIEW's flags. View
  // got an overlay-mode drone and no Play/Stop. Reported by the author:
  // "entering via the view URL did not display the play stop button".
  //
  // So the BD_READY handler no longer carries its own script and flags; it
  // posts whatever `barPending` holds when the frame actually answers, and a
  // fast path taken before then REPLACES barPending instead of posting.
  let barReady   = false;   // has the frame's current page said BD_READY?
  let barPending = null;    // { script, flags, who } — delivered on BD_READY
  function barSend(bf, moduleId, script, flags, who) {
    if (!barReady) {
      barPending = { script, flags, who };
      console.log('[collage] ' + who + ': ' + moduleId + ' still loading — queued for its BD_READY');
      return;
    }
    try { bf.contentWindow.postMessage({ type: 'bd_script_update', script }, '*'); } catch (_) {}
    flags();
  }
  function barLoad(bf, url, moduleId, script, flags, who) {
    currentBarModuleId = moduleId;
    barReady = false;
    barPending = { script, flags, who };
    const onReady = (e) => {
      const d = e && e.data;
      if (!d || d.type !== 'BD_READY') return;
      // THE SOURCE MUST BE CHECKED: two module frames are alive, so a
      // BD_READY from the other one would otherwise satisfy this listener.
      if (e.source !== bf.contentWindow) return;
      window.removeEventListener('message', onReady);
      barReady = true;
      const p = barPending; barPending = null;
      if (!p) return;
      try {
        bf.contentWindow.postMessage({ type: 'bd_script_update', script: p.script }, '*');
      } catch (err) { console.warn('[collage] playbar postMessage failed', err); }
      p.flags();
      console.log('[collage] ' + p.who + ' BD_READY — ' + moduleId +
                  ' iterations=' + ((p.script.match(/^%%bd_p_iterations (\S+)/m) || [])[1] || '-'));
    };
    window.addEventListener('message', onReady);
    bf.src = url;
  }

  function loadCollagePlaybar(moduleId, script) {
    const bf = document.getElementById('collage-playbar');
    if (!bf || !moduleId || !script) return;
    const url = getModuleUrl(moduleId);
    if (!url) {
      console.warn(`[collage] unknown music module '${moduleId}' — playbar skipped`);
      return;
    }
    const flags = () => {
      try {
        // NO compactControls. The playbar is the TRANSPORT ALONE, which is
        // what outputOnly has always meant and what this bar was approved as.
        // The 25 music steppers belong in the stepper lane — a separate piece
        // of work, and the flag and DroneFrac's two layouts for it are left in
        // place ready for it.
        bf.contentWindow.postMessage({ type: 'bd_ui_config',
          outputOnly: true, hideControls: true, hostChrome: false,
          overlay: true }, '*');
      } catch (_) {}
    };
    if (moduleId === currentBarModuleId) {
      console.log('[collage] playbar fast path, posting script to ' + moduleId +
                  ', length=' + script.length);
      barSend(bf, moduleId, script, flags, 'playbar');
      return;
    }
    console.log('[collage] playbar swap path, src=' + url + ', script length=' + script.length);
    collageNudged = false;   // a new load gets a fresh second measure
    barLoad(bf, url, moduleId, script, flags, 'playbar');
  }

  // ── THE SECOND MEASURE, ONCE PER LOAD (2026-10-10) ────────────────────
  // The module sizes its square from a ResizeObserver on its own wrapper, so
  // the first draw happens against a frame rect that BD is still settling and
  // the square comes out slightly too tall. A resize fixes it — which is why
  // "resize the window" and "press View and come back" both did.
  //
  // So BD supplies that resize itself, same-origin, ONCE per playbar load
  // rather than on every layout pass: the handler only re-measures and redraws,
  // it never resizes the frame, so it cannot feed back — but a nudge on every
  // pass would still be a redraw on every pass.

  function collageNudgeVisual(outerIframe) {
    if (collageNudged || !outerIframe) return;
    try {
      const d1 = outerIframe.contentDocument;
      const inner = d1 && d1.querySelector('iframe');
      const win = inner ? inner.contentWindow : (outerIframe.contentWindow || null);
      if (!win) return;
      win.dispatchEvent(new Event('resize'));
      collageNudged = true;
      console.log('[collage] nudged the visual module to re-measure its square');
    } catch (_) { /* cross-origin one day, or not loaded yet */ }
  }

  // ── THE SAME FRAME, VIEW'S FLAGS (2026-10-11) ─────────────────────────
  // View's music Output is the TRANSPORT ALONE — no steppers, no overlay, no
  // clip — which is what outputOnly has always meant. The preview's extra
  // flags are therefore sent as explicit FALSE rather than omitted: the module
  // keeps a class once it is set, so a flag that merely stops being sent is a
  // flag that stays on.
  function loadCollageViewPlayer(moduleId, script) {
    const bf = document.getElementById('collage-playbar');
    if (!bf || !moduleId || !script) return;
    const url = getModuleUrl(moduleId);
    if (!url) {
      console.warn(`[collage] unknown music module '${moduleId}' — View player skipped`);
      return;
    }
    const flags = () => {
      try {
        bf.contentWindow.postMessage({ type: 'bd_ui_config',
          outputOnly: true, hideControls: true, hostChrome: false,
          overlay: false, compactControls: false }, '*');
      } catch (_) {}
    };
    if (moduleId === currentBarModuleId) {
      console.log('[collage] View player fast path — ' + moduleId);
      barSend(bf, moduleId, script, flags, 'View player');
      return;
    }
    barLoad(bf, url, moduleId, script, flags, 'View player');
  }

  function stopCollagePlaybar() {
    const bf = document.getElementById('collage-playbar');
    if (bf && bf.contentWindow) {
      try { bf.contentWindow.postMessage({ type: 'BD_STOP' }, '*'); } catch (_) {}
    }
  }

  // ── COLLAGE: load a SCRIPT, not a node (2026-10-08) ────────────────────
  // loadModuleForNode works from a node because an ordinary media node holds
  // exactly one script. A collage holds several, so the picture slot needs the
  // same swap/fast-path logic driven by (moduleId, script) instead.
  //
  // It lives HERE, beside loadModuleForNode, for one reason: `currentModuleId`
  // does. Keeping that variable in step is the whole point — BD believing
  // module X is loaded while the iframe holds Y is silent and nasty, because
  // the next ordinary navigation then takes the fast path and posts a Kolam
  // script into a Kolam3D.
  //
  // NO export is needed, and the first cut wrongly added one. Both this and
  // loadModuleForNode sit at init()'s own block level; bdViewEnter is nested
  // DEEPER inside init(), and deeper can see shallower. The trap recorded in
  // "block scope is not function scope" is the other direction — a function
  // declared in a nested block is invisible outside it — and the accessors
  // bdViewNode reaches for (getActiveNodeId) cross a genuinely different
  // boundary, setupInteractions', which this does not.
  //
  // `pushToAV` is deliberately NOT called. The Ancillary Viewer would then show
  // the picture slot alone and call it the collage, which is a claim this has
  // not earned yet — the AV is a send-to-another-screen action and what a
  // collage means there is undecided.
  function loadCollageVisual(moduleId, script) {
    if (!visualIframe || !moduleId || !script) return;
    const url = getModuleUrl(moduleId);
    if (!url) {
      console.warn(`[collage] unknown module id '${moduleId}' — slot skipped`);
      return;
    }
    if (moduleId === currentModuleId) {
      console.log('[collage] fast path, posting slot script to ' + moduleId +
                  ', length=' + script.length);
      try {
        visualIframe.contentWindow.postMessage(
          { type: 'bd_script_update', script }, '*');
      } catch (_) {}
      return;
    }
    console.log('[collage] swap path, src=' + url + ', script length=' + script.length);
    currentModuleId = moduleId;
    const onReady = (e) => {
      const d = e && e.data;
      if (!d || d.type !== 'BD_READY') return;
      window.removeEventListener('message', onReady);
      try {
        visualIframe.contentWindow.postMessage(
          { type: 'bd_script_update', script }, '*');
        console.log('[collage] BD_READY — slot script posted to ' + moduleId);
      } catch (err) {
        console.warn('[collage] postMessage failed', err);
      }
      // The flags have to be re-sent AFTER the module is up, because a module
      // that has only just loaded has not seen View's bd_ui_config. Same
      // receivers-first reasoning as bdViewEnter: all three, not just
      // outputOnly, so a module that does not know the flag still degrades to
      // "controls hidden, no chrome" rather than showing its whole interface
      // behind the text.
      try {
        if (document.body.classList.contains('view-active')) {
          visualIframe.contentWindow.postMessage({ type: 'bd_ui_config',
            outputOnly: true, hideControls: true, hostChrome: false }, '*');
        }
      } catch (_) {}
    };
    window.addEventListener('message', onReady);
    visualIframe.src = url;
  }

  // 2026-08-17 — merge/split the card DOM when the layout mode changes. Nodes
  // mode is one scrollable pane (all cards in #current-stack); Edit/Player show
  // the split (newest in #current-stack, the rest in #chat-stack/History). Only
  // DOM parentage moves — logical card state lives in cards[], untouched. The
  // single card whose home differs is really just "everything below the newest"
  // so this is cheap: merge appends History under the current card (newest-first
  // order preserved); split moves all-but-first back down to History.
  function reflowCardsForMode() {
    if (!currentStackEl || !chatStackEl) return;
    const singlePane = !document.body.classList.contains('edit-active') &&
                       !document.body.classList.contains('player-active');
    if (singlePane) {
      while (chatStackEl.firstChild) currentStackEl.appendChild(chatStackEl.firstChild);
    } else {
      const kids = Array.from(currentStackEl.children);
      for (let i = 1; i < kids.length; i++) chatStackEl.appendChild(kids[i]);
    }
    // 2026-08-17 — cards changed pane → re-evaluate pane-based opacity.
    refreshCardOpacities();
  }

  // 2026-08-17 — one-shot helper card on first Player entry (see below).
  let playerHelperShown = false;

  document.addEventListener('bd:view-apply', () => applyView());


  function applyEditFurniture() {
    const wasEdit = document.body.classList.contains('edit-active');
    const isEdit  = (bdViewMode === 'create');
    document.body.classList.toggle('edit-active', isEdit);
    if (isEdit && !wasEdit) {
      document.dispatchEvent(new CustomEvent('bd:edit-mode-enter'));
    }
  }

  // 2026-09-30 — the card's CONTENT depends on the mode (Browse shows the prose,
  // Create shows the whole script), but the card is built at NAVIGATION time, so
  // a mode change left whatever was already on screen.
  //
  // It surfaced as two faults that look unrelated and are the same one:
  //   · Fractal and ABC in Create showed only the fallback NAME, because nothing
  //     rebuilt the card and a music module has no reason to echo anything back;
  //   · Kolam in Browse kept the SCRIPT, because the only thing that had ever
  //     put the script in that card was the module's echo, and an echo that
  //     stops does not undo what it wrote.
  //
  // So Kolam "working" in Create was an accident of that echo, never the rule.
  // The card is now rewritten from the NODE whenever the mode changes.
  let refreshingCards = false;
  function refreshCardsForViewMode() {
    // setCardText calls updateSendBtn, which can reach setModuleLayout and come
    // back here. It settles after one pass, but a guard is cheaper than relying
    // on that.
    if (refreshingCards) return;
    if (!readingState || !readingState.nodeId || !readingState.chunks) return;
    const node = cy.getElementById(readingState.nodeId);
    if (!node || !node.length) return;
    const full  = node.data('text') || '';
    const shown = (bdViewMode === 'create')
      ? full
      : (nodeProse(full) || node.data('name') || node.data('label') || '');
    const chunks = splitNodeChunks(shown);
    // %%bd_chunk is retired and present in ZERO nodes, so this is one chunk in
    // practice. If that ever stops being true, refreshing would have to add or
    // remove CARDS — which is advanceOrNavigate's job — so bail rather than
    // leave readingState describing a card stack that is not on screen.
    if (chunks.length !== readingState.chunks.length) {
      console.warn('[mode] chunk count differs between modes (' +
                   readingState.chunks.length + ' -> ' + chunks.length +
                   ') — card not refreshed');
      return;
    }
    refreshingCards = true;
    try {
      chunks.forEach((c, i) => {
        readingState.chunks[i] = c;
        const card = readingState.cardsByIdx && readingState.cardsByIdx[i];
        if (!card || !card.body) return;
        // renderChunkBody, NOT setCardText. There are two functions called
        // setCardText in this file — one in setupInteractions taking a CARD,
        // one in init taking a BODY — and from here the init one wins, which is
        // what threw. But neither is right anyway: a chunk card's body is BUILT
        // from .chunk-text divs, and writing plain text into it would leave
        // readChunkBody with nothing to read back.
        renderChunkBody(card.body, c.body, null);
        card.text = c.body;
      });
      console.log('[mode] card refreshed for ' + bdViewMode + ': ' +
                  chunks.map(c => c.body.length).join('+') + ' chars');
    } finally {
      refreshingCards = false;
    }
  }

  // Which layout was on screen last time, so the ENTRY actions fire on a
  // transition and not on every apply. applyView now runs on a plain mode
  // toggle too, and without this, switching Browse <-> Create while on a
  // module node would re-run loadModuleForNode and flash the module.
  let lastAppliedLayout = null;
  let lastAppliedMode   = null;

  function applyView() {
    const mode = bdModuleLayout ? 'player' : bdViewMode;
    const enteringLayout = (mode === 'player') !== (lastAppliedLayout === 'player');
    lastAppliedLayout = (mode === 'player') ? 'player' : 'graph';
    // Only on a real MODE change. Not on a layout change: entering the module
    // layout must not rewrite a card the module is about to echo into, and not
    // on every apply, or a drift would fight the refresh five times a second.
    const modeChanged = (bdViewMode !== lastAppliedMode);
    lastAppliedMode = bdViewMode;
    if (mode === 'player') {
      // Refresh the iframe rect from #cy in case anything shifted since the
      // last chat toggle (window resize, etc.). Then swap visibility.
      positionCyEl();
      cyEl.classList.add('hidden');
      if (visualIframe) visualIframe.classList.add('active');
      // MM3 (2026-07-12) — body class so CSS can gate the invite panel
      // on Player mode. Hidden by default; visible while player-active.
      document.body.classList.add('player-active');
      // NOT cleared any more — see the note above. Create keeps its compose
      // controls whichever layout the node has chosen.
      applyEditFurniture();
      reflowCardsForMode();   // 2026-08-17 — leave the single-pane merge if coming from Nodes
      // 2026-08-17 — first Player entry this session: drop a Helper card into
      // HISTORY (toHistory) explaining the ↓↑ arrows and the Copy button, so the
      // node's script card keeps the Current pane. Once only (like
      // gatewayHelperShown) so it doesn't spam on every Player toggle.
      // `bdNodeHasSteppers`, not merely entering the layout. Reported by the
      // author on the Settling Meditation: pressing Back from View displayed
      // AND READ this card, which describes steppers the node does not have.
      // prependSystemCard speaks, so a helper about a pattern arrived at the
      // end of a meditation.
      if (enteringLayout && !playerHelperShown && bdNodeHasSteppers) {
        // 2026-09-26 — rewritten. The old text described the Copy button,
        // retired on 2026-09-15 when the standalone-URL path was frozen, and
        // it named the arrows as the only way across — which stopped being
        // true when `auto` arrived and made the card and the steppers one
        // thing in both directions.
        //
        // 2026-10-21 — "Or manually through the up down arrows" removed. That
        // rewrite trimmed the arrows from being the ONLY way across and left
        // them as a second way, which they then stopped being too: on
        // 2026-10-13 the pair was repurposed to carry CARDS, and they have
        // had nothing to do with the steppers since. Reported by the author,
        // who met it as the Helper card on a Kolam node.
        //
        // The lesson for the next edit here: a sentence trimmed is a sentence
        // still making a claim. This one survived a rewrite that was ABOUT its
        // subject.
        //
        // "View" capitalised because that is the button's own label; the
        // wording is otherwise the author's.
        prependSystemCard('The script controls the pattern and the steppers can synchronise automatically with the script. Press View to better visualise the pattern.', { toHistory: true });
        playerHelperShown = true;
      }
      // 2026-08-18 — re-anchor the iframe now that player-active is set and the
      // panes are in Player layout (History pane shown). The positionCyEl() at
      // the top ran against the PREVIOUS layout (Nodes single pane sits higher),
      // which left the iframe top overlapped by the History pane. Re-run against
      // the real Player layout; rAF catches any post-class-swap reflow.
      positionCyEl();
      requestAnimationFrame(positionCyEl);
      // MM1.6 Strategy B — on entering Player mode, load the current node's
      // module so the user sees the visual immediately without having to
      // press Copy Down.
      // Entry only. Reloading the module on a mode toggle would flash it, and
      // the module is already showing the right script — the mode changed, not
      // the node.
      if (enteringLayout) {
        const nodeId = (typeof getLastReadNodeId === 'function' && getLastReadNodeId()) ||
                       (typeof getActiveNodeId    === 'function' && getActiveNodeId());
        if (nodeId) loadModuleForNode(nodeId);
      }
      // 2026-08-09 — position the extend panel now and again after a
      // paint so we catch the iframe layout stabilising.
      positionExtendPanel();
      requestAnimationFrame(() => positionExtendPanel());
    } else {
      // LEAVING THE PLAYER LAYOUT. #cy comes back and the module iframe goes,
      // but the collage's own layers are fixed-position DOM of BD's and would
      // sit over the graph. Taken down here as well as on a node read, because
      // a mode change is the other way out of a collage.
      collagePreviewTeardown();
      // The graph layout: cy visible, iframe hidden. Both modes use it — the
      // only difference is body.edit-active, which CSS uses to surface the
      // compose controls (Send + New) that belong to Create.
      cyEl.classList.remove('hidden');
      if (visualIframe) visualIframe.classList.remove('active');
      document.body.classList.remove('player-active');
      applyEditFurniture();
      // 2026-08-17 — merge/split the card panes for the new mode, then re-anchor
      // #cy: Nodes hides History + collapses the bar, so #cy's top moves up.
      reflowCardsForMode();
      positionCyEl();
      // Cy's internal size may have gone stale while it was hidden (any
      // resize / rAF re-fit was skipped). Re-sync after a frame so the
      // container has real dimensions again, then re-fit to whatever
      // sub-graph is currently visible.
      requestAnimationFrame(() => {
        positionCyEl();
        cy.resize();
        cy.fit(cy.elements(':visible').not('.parked-mark, .imported-mark'), fitPadding(cy, 40));
      });
    }

    // Both layouts have finished with the DOM by here, so the card is rewritten
    // once, whichever branch ran — and only when the MODE actually changed.
    if (modeChanged) refreshCardsForViewMode();
  }

  // MM1.6 Strategy B — auto-load a module when the user read-taps a node
  // AND is currently in Player mode. In Nodes mode we don't touch the
  // iframe; the user's mental model is "browsing", not "previewing".
  document.addEventListener('bd:node-read', () => {
    const nodeId = (typeof getLastReadNodeId === 'function' && getLastReadNodeId()) ||
                   (typeof getActiveNodeId    === 'function' && getActiveNodeId());
    // ── BEFORE THE PLAYER-MODE GATE, AND DELIBERATELY ──────────────────
    // The collage's furniture is BD's own fixed DOM, so it survives both the
    // mode and the iframe. If the node just read is not a collage it must come
    // down whatever mode we are in — the gate below is about whether to LOAD a
    // module, which is a different question.
    const nRead = nodeId && cy.getElementById(nodeId);
    const readIsCollage = !!(nRead && nRead.length &&
                             parseCollage(nRead.data('text') || ''));
    if (!readIsCollage) collagePreviewTeardown();

    if (!visualIframe || !visualIframe.classList.contains('active')) return;
    if (nodeId) loadModuleForNode(nodeId);
  });
  // Window resize while Player is active — restamp the iframe rect from #cy.
  // 2026-08-20 — repositioning ONCE is not enough on an orientation change.
  // iOS fires resize while it is still reporting the old viewport, so the
  // single synchronous pass measured a half-rotated layout and nothing ran
  // afterwards to correct it. Re-run on the next frame and again after the
  // rotation animation, which is why leaving for the external player and
  // coming back "fixed" it — that path repositions from a settled layout.
  function repositionPlayer() {
    if (!visualIframe || !visualIframe.classList.contains('active')) return;
    positionCyEl();
    positionExtendPanel();
  }
  function repositionPlayerSettled() {
    repositionPlayer();
    requestAnimationFrame(repositionPlayer);
    setTimeout(repositionPlayer, 250);
    setTimeout(repositionPlayer, 600);   // iOS rotation animation is ~400ms
  }
  window.addEventListener('resize', repositionPlayerSettled);
  window.addEventListener('orientationchange', repositionPlayerSettled);

  // 2026-08-09 — JS-anchored extend-panel positioning. CSS-only rules
  // (media queries with vh offsets) couldn't reliably align the panel
  // with the module's #abc-pane across phone / iPad / desktop because
  // the two live in different coordinate systems: extend panel is in
  // BD's DOM (viewport-relative), abc-pane is inside the same-origin
  // module iframe. Formula: get iframe rect + abc-pane rect through
  // iframe.contentDocument, sum them, set panel's inline top/left to
  // align with abc-pane's top-left corner (offset a few px so the
  // panel sits *beside* it, not on top). Falls back to CSS defaults
  // when the loaded module has no #abc-pane (e.g. V_Kolam).
  let dockWhy = null;   // last geometry logged, so a resize does not flood
  // ── THE ARROWS' DOCKING PROMISE (2026-10-21) ────────────────────────────
  // `body.arrows-docked` gates the media rule that makes the ↓↑ pair
  // `position: fixed`. Only a path that has stamped a left and a top may set
  // it; everything else must clear it, so the fallback is the bar's own flow.
  //
  // THE REASON IS LOGGED, on change and every 50th repeat. A silent guard here
  // has cost a round three times in this file, and this particular one hid a
  // broken layout on every narrow screen for as long as the rule has existed.
  let arrowsDockWhy = '', arrowsDockN = 0;
  function arrowsDocked(why) {
    const on = why === true;
    document.body.classList.toggle('arrows-docked', on);
    const said = on ? 'docked' : String(why);
    if (arrowsDockWhy === said) { arrowsDockN += 1; if (arrowsDockN % 50) return; }
    else { arrowsDockWhy = said; arrowsDockN = 0; }
    if (!on) console.log('[arrows] not docked: ' + said +
                         (arrowsDockN ? ' (x' + arrowsDockN + ')' : '') +
                         ' — they stay in the control bar');
  }

  function positionExtendPanel() {
    const panel = document.getElementById('bd-invite-panel-viewer');
    if (!panel) return;
    // 2026-09-29 — the panel is empty and hidden: View and Device moved to the
    // Jump Bar. Positioning it would be measuring and moving nothing, several
    // times a frame during a drift. Bail rather than delete, so the dock-slot
    // machinery survives intact if this panel is ever given contents again.
    // ── THE ARROW RESET RUNS BEFORE EVERY EARLY RETURN (moved 2026-10-13) ──
    // It used to sit AFTER the `display: none` check below, so when the extend
    // panel was hidden — which is the no-module case — the reset never ran and
    // any inline `position: fixed` + coordinates stamped for the mobile player
    // layout survived into the next one. That was invisible while the arrows
    // were hidden without a module; they are shown in Create now, so a stale
    // rect would float them over the cards.
    //
    // Release any inline geometry we stamp onto BD chrome for module docking
    // (↓↑ arrow position/size) so leaving a module/Player restores the CSS
    // defaults. Re-applied below when applicable. auto-echo joins the reset:
    // it is stamped position:fixed inline by the branch below, and without
    // clearing it a box positioned for one layout keeps those coordinates into
    // the next one — which is how it came to sit on top of the arrows on
    // desktop.
    // The promise is withdrawn before anything is measured, and re-made only
    // by a path that actually stamps. See the note in style.css.
    arrowsDocked('reset — nothing measured yet');
    ['copy-up-btn', 'copy-down-btn', 'auto-echo'].forEach((id) => {
      const b = document.getElementById(id);
      if (b) { b.style.position = ''; b.style.top = ''; b.style.left = ''; b.style.width = ''; b.style.height = ''; b.style.right = ''; b.style.zIndex = ''; }
    });
    if (getComputedStyle(panel).display === 'none') return;
    // 2026-08-17 — release any inline geometry we grew for the Kolam player
    // (History-pane height, ↓↑ arrow tops); the Kolam branch below re-applies
    // each call when applicable (mobile Player). Cleared here so leaving Kolam/
    // Player/desktop restores CSS defaults.
    const histReset = document.getElementById('chat-panel');
    if (histReset) histReset.style.height = '';
    panel.style.width = '';
    // 2026-08-18 — the desktop early-return moved into the LEGACY path below
    // (after the dock-slot check), so grid modules (ABC) dock their arrows +
    // Extension panel onto their slots on desktop too. Non-slot modules
    // (Kolam/Fractal) still fall back to the CSS default on desktop.
    if (!document.body.classList.contains('player-active')) return;
    const outerIframe = document.getElementById('visual-iframe');
    if (!outerIframe) return;

    // v2 (2026-08-09) — walk the iframe chain summing each level's rect
    // offsets, because getBoundingClientRect() is relative to the *own*
    // iframe's viewport, NOT the top-level document. First cut assumed
    // otherwise and stuck the panel at the top of the screen.
    let topPx  = null;
    let leftPx = null;
    let centerUnderCanvas = false;   // 2026-08-17 — Kolam mobile: horizontal bar centred under the canvas
    try {
      const outerRect = outerIframe.getBoundingClientRect();
      const outerDoc  = outerIframe.contentDocument;
      if (!outerDoc) throw new Error('no outer doc');

      // Module shapes:
      //  a) Relay wrapper (music modules): outer doc has #module-frame iframe
      //     → inner doc has #abc-pane.
      //  b) Single-iframe module: outer doc has #abc-pane directly.
      //  c) Kolam: relay wrapper → inner doc has #kolam-canvas (no abc-pane).
      const inner = outerDoc.getElementById('module-frame');
      let innerOffsetTop = 0, innerOffsetLeft = 0, innerDoc = null;
      if (inner) {
        const innerRect = inner.getBoundingClientRect();
        innerOffsetTop  = innerRect.top;   // relative to outerDoc's viewport
        innerOffsetLeft = innerRect.left;
        innerDoc        = inner.contentDocument;
      }
      // 2026-08-18 — dock-slot mechanism (music_player_layout_spec §3). If the
      // module reserves #bd-ext-slot / #bd-arrows-slot (ABC grid), mirror BD's
      // Extension panel + ↓↑ arrows onto those slots and we're done. Kolam /
      // Fractal keep the per-module fallbacks below.
      const extSlot    = innerDoc && innerDoc.getElementById('bd-ext-slot');
      const arrowsSlot = innerDoc && innerDoc.getElementById('bd-arrows-slot');
      if (extSlot || arrowsSlot) {
        if (extSlot) {
          const r = extSlot.getBoundingClientRect();
          // 2026-08-19 — `in-slot` distinguishes THIS placement (a tall grid
          // cell, buttons stacked and full-width) from Kolam's under-canvas
          // strip, which shares `under-canvas` only for the bare-buttons look.
          // Both used to ride on `under-canvas` alone, which is how 322ed49's
          // stacking silently made Kolam's horizontal bar vertical.
          panel.classList.add('under-canvas', 'in-slot');
          panel.style.top       = (outerRect.top  + innerOffsetTop  + r.top)  + 'px';
          panel.style.left      = (outerRect.left + innerOffsetLeft + r.left) + 'px';
          panel.style.width     = r.width + 'px';
          panel.style.right     = 'auto';
          panel.style.bottom    = 'auto';
          panel.style.transform = 'none';
        }
        if (arrowsSlot) {
          const r = arrowsSlot.getBoundingClientRect();
          const x = outerRect.left + innerOffsetLeft + r.left;
          const y = outerRect.top  + innerOffsetTop  + r.top;
          const half = Math.max(20, Math.round((r.height - 4) / 2));
          const dock = (btn, ty, h, w, lx) => {
            if (!btn) return;
            btn.style.position = 'fixed';
            btn.style.left     = lx + 'px';
            btn.style.top      = ty + 'px';
            btn.style.width    = w + 'px';
            btn.style.height   = h + 'px';
            btn.style.right    = 'auto';
            btn.style.zIndex   = '7';
          };

          // 2026-09-23 — the bar is laid out right to left, on the author's
          // instruction, because the right edge is the only fixed thing in it:
          //
          //   [Copy Script][Copy abc] … [auto]  (gap)  [↑↓]
          //                                             ^ right edge of the
          //                                               stepper box
          //
          // The arrows were stretched to the whole slot width, which is wide,
          // and that pushed everything left over the module's own copy panel —
          // "two buttons were obscured". A stepper button's width is enough
          // for an arrow and leaves the rest of the bar for the module.
          const sbEl  = innerDoc.querySelector('.step-btn');
          const sbw   = (sbEl && Math.ceil(sbEl.getBoundingClientRect().width)) || 34;
          const cpEl2 = innerDoc.getElementById('control-panel') ||
                        innerDoc.querySelector('.control-panel');
          const cpRight = cpEl2
            ? outerRect.left + innerOffsetLeft + cpEl2.getBoundingClientRect().right
            : x + r.width;
          const ax = Math.round(cpRight - sbw);

          dock(document.getElementById('copy-up-btn'),   y,            half, sbw, ax);
          dock(document.getElementById('copy-down-btn'), y + half + 4, half, sbw, ax);
          arrowsDocked(true);

          // The tick box sits left of the arrows with a deliberately generous
          // gap: on a phone these are adjacent targets doing unrelated things,
          // and the cost of hitting ↓ when you meant `auto` is overwriting the
          // module from the card.
          const GAP = 14;
          const cA = document.getElementById('auto-echo');
          let boxLeft = null, aw = 0;
          if (cA) {
            const aR = cA.getBoundingClientRect();
            aw = Math.ceil(aR.width) || 30;
            const ah = Math.ceil(aR.height) || 18;
            boxLeft = Math.round(ax - aw - GAP);
            cA.style.position = 'fixed';
            cA.style.left     = boxLeft + 'px';
            cA.style.top      = Math.round(y + (r.height - ah) / 2) + 'px';
            cA.style.right    = 'auto';
            cA.style.zIndex   = '7';
          }

          // Numbers, because this bar has now been guessed at several times
          // and a measurement settles in one line what an impression does not.
          // The module's own copy panel, reported too: it shares the top row
          // with the arrows slot, and "the copy buttons are not there" could
          // mean covered, collapsed to nothing, or scrolled out of a clipped
          // row. Its rect distinguishes all three in one line.
          const cpanel = innerDoc.querySelector('.copy-panel');
          let cpDesc = 'none';
          if (cpanel) {
            const q = cpanel.getBoundingClientRect();
            const btns = cpanel.querySelectorAll('button');
            let bDesc = '';
            btns.forEach((b) => {
              const br = b.getBoundingClientRect();
              bDesc += ' [' + (b.id || '?') + ' ' + Math.round(br.width) + 'x' +
                       Math.round(br.height) + (b.disabled ? ' disabled' : '') + ']';
            });
            // VERTICAL too. The first version logged only the x-range, which
            // measured perfectly while saying nothing about whether the row
            // is on screen: a copy panel sitting above the iframe's visible
            // area, or behind BD's own panels, has exactly these numbers.
            cpDesc = 'x ' + Math.round(outerRect.left + innerOffsetLeft + q.left) + '..' +
                     Math.round(outerRect.left + innerOffsetLeft + q.right) +
                     ' y ' + Math.round(outerRect.top + innerOffsetTop + q.top) + '..' +
                     Math.round(outerRect.top + innerOffsetTop + q.bottom) +
                     ' btns=' + btns.length + bDesc;
          }
          const dockLine = 'slot x=' + Math.round(x) + ' w=' + Math.round(r.width) +
                           ' | stepBtn=' + sbw + ' | stepperRight=' + Math.round(cpRight) +
                           ' | arrows x=' + ax + ' w=' + sbw +
                           ' | box x=' + boxLeft + ' w=' + aw +
                           ' | copyPanel ' + cpDesc +
                           ' | iframe y ' + Math.round(outerRect.top) + '..' +
                           Math.round(outerRect.bottom) +
                           ' | arrowsSlot y ' + Math.round(y) + '..' + Math.round(y + r.height);
          if (dockWhy !== dockLine) { dockWhy = dockLine; console.log('[dock] ' + dockLine); }

        }
        return;
      }

      // Legacy modules with no dock-slots: on desktop, clear inline overrides
      // and let the CSS default (right-side panel) win.
      // 2026-08-19 — EXCEPT Kolam. Its Extension panel belongs UNDER the canvas
      // at every size, and its arrows beside the stepper column at every size,
      // so it must reach the under-canvas branch below rather than returning
      // here. Returning was what flipped the panel to the vertical right-edge
      // default as soon as the window passed 1024.
      const kolamHere = innerDoc && moduleSquareIn(innerDoc);
      if (window.innerWidth > 1024 && !kolamHere) {
        panel.classList.remove('under-canvas', 'in-slot');
        panel.style.top = ''; panel.style.left = ''; panel.style.right = '';
        panel.style.bottom = ''; panel.style.transform = '';
        return;
      }

      const abcPane = (innerDoc && innerDoc.getElementById('abc-pane')) || outerDoc.getElementById('abc-pane');

      if (abcPane) {
        const abcRect = abcPane.getBoundingClientRect();
        // Sum: main-viewport-y-of-outer + outer-viewport-y-of-inner + inner-viewport-y-of-abc
        topPx  = outerRect.top  + innerOffsetTop  + abcRect.top;
        leftPx = outerRect.left + 8;                             // panel hugs left edge of iframe
      } else {
        // 2026-08-17 — under-square Extension bar for modules with a central
        // square: Kolam (#kolam-canvas) and ABC (#piece-title). Fractal keeps
        // the left-gutter #abc-pane path above. Horizontal strip centred just
        // BELOW the square.
        const kolamCanvas = innerDoc && moduleSquareIn(innerDoc);
        const abcSquare   = innerDoc && innerDoc.getElementById('piece-title');
        const square = kolamCanvas || abcSquare;
        if (square) {
          const cRect = square.getBoundingClientRect();
          // Vertical anchor: just below the square (Kolam) OR below the whole
          // ABC group (play/stop) so the bar doesn't wedge between them.
          let bottomRect = cRect;
          if (abcSquare && !kolamCanvas) {
            const pr = innerDoc.querySelector('.playback-row');
            if (pr) bottomRect = pr.getBoundingClientRect();
          }
          topPx  = outerRect.top  + innerOffsetTop  + bottomRect.bottom + 6;         // just under the square/group
          leftPx = outerRect.left + innerOffsetLeft + cRect.left + cRect.width / 2;  // square centre-x
          centerUnderCanvas = true;
          // Kolam-only extras: grow the History pane and stack the ↓↑ arrows to
          // the canvas top. ABC positions its own arrows separately (later).
          if (kolamCanvas) {
            const canvasTopVp = outerRect.top + innerOffsetTop + cRect.top;
            const onPhone = window.innerWidth <= 767;
            // Grow the History pane (#chat-panel) DOWN so its bottom sits just
            // above the canvas top. The module iframe is frozen + z-index 1 in
            // Player mode, so CSS layers #chat-panel above it and here we anchor
            // its height to the live canvas top. Mobile only.
            // 2026-08-20 — skip entirely while the rotate-to-portrait overlay
            // is up. In landscape the canvas rect is meaningless, and the
            // oversized height computed from it was being stamped and kept:
            // rotating back fired one resize, which recomputed from a viewport
            // iOS had not finished updating, so the bad value stuck and the
            // History pane covered the graphic. Reading the overlay's computed
            // display uses the same media query the CSS does, so the two can
            // never disagree. The reset at the top of this function has already
            // cleared the height, so skipping leaves the CSS default.
            const rotOverlay = document.getElementById('rotate-to-portrait');
            const rotated = rotOverlay &&
                            getComputedStyle(rotOverlay).display !== 'none';
            const histPane = document.getElementById('chat-panel');
            if (histPane && histPane.classList.contains('active') && onPhone && !rotated) {
              const h = Math.max(0, Math.round((canvasTopVp - 6) - histPane.getBoundingClientRect().top));
              if (h > 0) histPane.style.height = h + 'px';
            }
            // ↓↑ arrows stacked beside the stepper column, TOP arrow aligned
            // with the canvas top (= top stepper).
            //
            // 2026-08-19 — read the column's LIVE rect instead of trusting the
            // CSS `right: 116px`. That constant assumed the module's SMALL
            // layout (108px column), but the module switches layout on its own
            // iframe width (500px), not on the window: at a ~700px window the
            // iframe is above 500 so the column is 220px, and the arrows landed
            // on the steppers. Measuring can't disagree with the module.
            //
            // Side: prefer the band the module leaves BETWEEN the canvas and
            // the stepper column (the iOS placement) — but only when it is
            // really there. 2026-08-19: keying that on window width was wrong.
            // The band comes from the MODULE's layout, so at a ~700px window,
            // where the module is in its landscape layout, the arrows were
            // being put to the left of the column and landing on the graphic.
            // Measure the gap instead; if it can't hold them, use the 100px
            // band positionCyEl reserves to the RIGHT of the iframe (768+).
            const cUp   = document.getElementById('copy-up-btn');
            const cDown = document.getElementById('copy-down-btn');
            const cAuto = document.getElementById('auto-echo');
            const cpEl  = innerDoc && innerDoc.querySelector('.control-panel');
            if (!cUp || !cDown || !cpEl) {
              // WHICH of the three is missing, because "the arrows are in the
              // wrong place" and "this branch never ran" look identical on
              // screen. cpEl reaches through two nested iframes.
              arrowsDocked('kolam path: ' +
                [!cUp && '#copy-up-btn', !cDown && '#copy-down-btn',
                 !cpEl && '.control-panel inside the module'].filter(Boolean).join(', ') +
                ' not found');
            }
            if (cUp && cDown && cpEl) {
              const cpRect = cpEl.getBoundingClientRect();
              const bw = Math.ceil(cUp.getBoundingClientRect().width) || 30;
              const colLeftVp  = outerRect.left + innerOffsetLeft + cpRect.left;
              const colRightVp = outerRect.left + innerOffsetLeft + cpRect.right;
              const innerGap   = cpRect.left - cRect.right;   // canvas → column
              const fitsInside = innerGap >= bw + 8;
              // 3px, not 6 — the arrows read as belonging to the column.
              const x = fitsInside ? Math.round(colLeftVp - bw - 3)
                                   : Math.round(colRightVp + 4);
              // 2026-09-18 — the ↓ sits 39px below the ↑, was 26.
              //
              // +50% on the user's request: the two arrows do opposite things
              // — ↓ overwrites the MODULE from the card, ↑ overwrites the CARD
              // from the module — so the cost of hitting the wrong one is
              // losing whichever side you had just got right. A gap you have
              // to aim across is worth more than the pixels it costs.
              const DOWN_DY = 39;
              // The tick box hangs below the ↓, measured rather than guessed so
              // it still clears the button if the arrows are ever resized.
              const btnH    = Math.ceil(cDown.getBoundingClientRect().height) || 24;
              // Under the ↓, as it has been since 2026-09-18 and as the
              // author prefers here. NOT beside, which is right for the
              // dock-slot modules above and wrong applied to this branch:
              // Kolam's arrows sit in a one-button-wide column hard against
              // the steppers, and there is nothing to sit beside.
              const rows    = [[cUp, 0], [cDown, DOWN_DY]];
              if (cAuto) rows.push([cAuto, DOWN_DY + btnH + 6]);
              rows.forEach(([b, dy]) => {
                b.style.position = 'fixed';
                b.style.left     = x + 'px';
                b.style.right    = 'auto';
                b.style.top      = Math.round(canvasTopVp + dy) + 'px';
                b.style.zIndex   = '7';
              });
              // The tick box is narrower than a button; centre it under them.
              if (cAuto) {
                const aw = Math.ceil(cAuto.getBoundingClientRect().width) || bw;
                cAuto.style.left = Math.round(x + (bw - aw) / 2) + 'px';
              }
              // A ZERO-WIDTH COLUMN IS NOT A MEASUREMENT. A display:none
              // element reports an all-zero rect, so the arithmetic above
              // would place the arrows at the iframe's left edge and call it
              // a success. Refuse rather than dock somewhere arbitrary.
              if (cpRect.width > 0 && cRect.width > 0) {
                arrowsDocked(true);
              } else {
                arrowsDocked('kolam path: the module reports a zero-size ' +
                  (cpRect.width > 0 ? 'canvas' : 'stepper column') +
                  ' — its layout has not settled, or it is hidden');
              }
            }
          }
        }
      }
    } catch (_) {
      // Cross-origin or DOM not ready — fall through to CSS defaults.
    }

    if (topPx === null) {
      // Clear inline overrides so the CSS media-query defaults win.
      panel.classList.remove('under-canvas', 'in-slot');
      panel.style.top = '';
      panel.style.left = '';
      panel.style.right = '';
      panel.style.bottom = '';
      panel.style.transform = '';
      return;
    }

    // .under-canvas drives the horizontal layout (buttons in a row, labels
    // hidden) for the Kolam under-canvas placement; music modules keep the
    // vertical left-gutter panel.
    panel.classList.toggle('under-canvas', centerUnderCanvas);
    panel.classList.remove('in-slot');   // this path is never a dock slot
    panel.style.left      = leftPx + 'px';
    panel.style.right     = 'auto';
    panel.style.bottom    = 'auto';
    panel.style.transform = centerUnderCanvas ? 'translateX(-50%)' : 'none';
    if (centerUnderCanvas) {
      // 2026-08-19 — the strip must live in the gap BETWEEN the canvas bottom
      // and the breadcrumbs, never over them. Classes and width are set above,
      // so the panel's real height can be measured now; clamp the top so its
      // bottom edge clears the breadcrumbs by 4px.
      // 2026-08-20 — take the HIGHER of the two strips rather than naming one.
      // This read #cy-you as "the upper breadcrumb strip", which stopped being
      // true when the two were swapped so the remote strip could sit under its
      // enlarged copy; the ext strip would then have been allowed 26px lower,
      // straight over the bar that had moved up.
      const barTop = ['cy-buddy', 'cy-you'].reduce((top, id) => {
        const el = document.getElementById(id);
        if (!el) return top;
        const r = el.getBoundingClientRect();
        return (r.height > 0 && r.top < top) ? r.top : top;
      }, window.innerHeight - 63);
      const limit = barTop - 4;
      const ph = panel.getBoundingClientRect().height || 36;
      topPx = Math.min(topPx, limit - ph);
    }
    panel.style.top       = topPx + 'px';
  }

  // 2026-07-15 — Chat is now always active from boot (no toggle). The
  // chat button is now the Join / Leave button: press Join to enter the
  // pair queue (curation-code-gated for the arriver), press Leave to
  // unpair or to walk out of the wait queue. Label reflects state.
  function updateJoinButtonLabel() {
    // 2026-08-14 — labels shortened to Pair / Unpair as part of the
    // button-rationalisation pass. Tightens visual footprint in the
    // top row and is more direct about what the button does (previously
    // "Join Remote" / "Say: Bye"). Server-side NO_PARTNER_WAITING_TEXT
    // helper copy still references the older "Join" verb; update there
    // if drift becomes confusing.
    chatBtn.textContent = (pairingState.active || pairingState.waiting) ? 'Unpair' : 'Pair';
  }

  function togglePair() {
    const wsNow = wsRef.current;
    if (!wsNow || !wsNow.connected) return;

    if (pairingState.active || pairingState.waiting) {
      // Leave — either walking out of the wait queue or unpairing from a
      // live partner. Server's unpair handler notifies the buddy via
      // buddy_disconnected (if paired) and drops "Partner disconnected."
      // in their chat log. This user does NOT auto re-queue.
      // 2026-08-15 — Unpair does NOT deactivate Edit mode. User's spec:
      // once Edit is engaged, only a radio press exits Edit. Unpair only
      // undoes the pair state, not the compose mode. So we deliberately
      // do not touch #view-mode-toggle or body.edit-active here.
      console.log('[pair-debug] Leave press → unpair (active=', pairingState.active, ', waiting=', pairingState.waiting, ')');
      wsNow.emit('msg', { type: 'unpair' });
      pairingState.active = false;
      pairingState.waiting = false;
      // Leaving must dim the partner's marks exactly as buddy_disconnected
      // does on the other side. This used to reset only the pair flags, so
      // the person who LEFT went on showing their ex-partner's trail and Blue
      // Node at full strength, as though the pair were still live — the two
      // screens disagreed about whether it existed.
      buddyCy.nodes().addClass('buddy-gone');
      try { markBuddyGone(); } catch (err) { console.warn('[BN] markBuddyGone failed', err); }
      const pairStatusEl = document.getElementById('pair-status');
      if (pairStatusEl) pairStatusEl.textContent = '';
      updateJoinButtonLabel();
      updateSendBtn();
      return;
    }

    // Join — enter the pair queue. Curation code from #dev-code is always
    // sent when present; server ignores it if no CURATION_CODE is
    // configured, gates on it (arriver only) if one is. Server responds
    // with wait_state, paired, or pair_denied; those flow through the
    // message dispatch below to update pairingState + label.
    const code = pairCodeToSend();
    console.log('[pair-debug] Join press → ready_to_pair (code:', code ? 'present' : 'empty', ')');
    wsNow.emit('msg', { type: 'ready_to_pair', code });
    pairingState.waiting = true;
    updateJoinButtonLabel();
    // 2026-08-15 — pressing Pair also engages Edit mode (compose posture).
    // User's spec: Pair-and-Edit are entered together; Edit stays on after
    // Unpair; only the radios exit Edit. Idempotent if Edit is already
    // selected.
    setViewMode('create');
  }

  // A42 §42.3 — Nodes/Player radio change handler.
  document.querySelectorAll('#view-mode-toggle input[type="radio"]').forEach(radio => {
    radio.addEventListener('change', () => {
      if (radio.checked) setViewMode(radio.value);
    });
  });

  chatBtn.addEventListener('click', togglePair);

  chatStackEl    = document.getElementById('chat-stack');
  currentStackEl = document.getElementById('current-stack');   // 2026-08-14 split
  defaultStackEl = document.getElementById('default-stack');

  // ── SR (Speech Recognition) wire-up — 2026-08-15 ─────────────────────
  // MVP1 scope:
  //   - Mic button in action-bar (visible only in Edit mode)
  //   - Click "Use Mic" → grants browser permission (one-shot)
  //   - Press-and-hold once granted → capture PCM
  //   - Release → transcribe via Whisper (bias from visible History)
  //   - Final text lands in the top Local card in #current-stack
  // NOT YET (MVP2):
  //   - Alignment / {?…} substitution (sr_module.js exports available;
  //     just not called here yet)
  //   - Accept-{?…} button
  //   - Quality report banner
  const srMicBtn      = document.getElementById('sr-mic-btn');
  const srLevelMeter  = document.getElementById('sr-level-meter');
  const srMicPrimer   = document.getElementById('sr-mic-primer');
  const srLevelBar    = srLevelMeter ? srLevelMeter.querySelector('.bar') : null;
  let   srMicState    = 'need-permission';   // need-permission | ready | recording | processing | error
  let   srUseMic      = false;
  // 2026-08-15 MVP2 — snapshot captured at record-start of visible-History
  // text. Feeds BOTH the bias prompt (widens Whisper's vocab) AND the post-
  // hoc alignment (finds source spans and marks them {?…} in the output).
  let   srSourceSnapshot = '';
  // 2026-08-15 — caret snapshot for insertion targeting. Pressing-and-
  // holding the mic button transfers focus AWAY from any Current textarea,
  // wiping the visible caret. We track caret position on every relevant
  // interaction (focus/input/keyup/mouseup/focusout) with textareas inside
  // #current-stack, so at transcript-arrival time we know exactly where
  // the user was editing. Falls back to "append to end of top Local card"
  // if no valid caret snapshot exists (e.g. user hasn't touched Current
  // yet, or the tracked textarea has since moved to History).
  let   srCaretSnapshot = null;   // {textarea, selectionStart, selectionEnd}

  // Continuously track caret position in any Current textarea. Delegated
  // listeners so we don't have to re-attach when cards get created /
  // promoted. On focusout we snapshot the position of the element LOSING
  // focus (that's the useful moment: after this, activeElement moves to
  // the mic button and the natural cursor is gone).
  function captureCaretIfInCurrent(fromEl) {
    const el = fromEl || document.activeElement;
    if (el && el.tagName === 'TEXTAREA' && currentStackEl && currentStackEl.contains(el)) {
      srCaretSnapshot = {
        textarea:       el,
        selectionStart: el.selectionStart,
        selectionEnd:   el.selectionEnd,
      };
    }
    refreshWrapBtnEnabled();
  }
  // 2026-08-23 — {?} works across the whole editor, not just Current textareas.
  //
  // It was limited to <textarea> inside #current-stack, which is only the top
  // LOCAL card. Every other card body is a contenteditable div, and History is
  // editable too, so most of the editor could not be marked at all. {?} is
  // general editor vocabulary — "this bit is tentative" — so it should work
  // wherever the user can type.
  function inEditorStack(el) {
    return !!(el && ((currentStackEl && currentStackEl.contains(el)) ||
                     (chatStackEl    && chatStackEl.contains(el))));
  }

  // The live selection, whichever kind of editable it is in. Read at click
  // time rather than from a snapshot: the button suppresses its own
  // pointerdown, so focus and selection are still intact when it fires.
  function editorSelection() {
    const ae = document.activeElement;
    if (ae && ae.tagName === 'TEXTAREA' && inEditorStack(ae) &&
        ae.selectionStart !== ae.selectionEnd) {
      return { kind: 'ta', el: ae, start: ae.selectionStart, end: ae.selectionEnd };
    }
    const sel = window.getSelection();
    if (sel && sel.rangeCount && !sel.isCollapsed) {
      const n = sel.anchorNode;
      const host = n && (n.nodeType === 1 ? n : n.parentElement);
      const ce = host && host.closest && host.closest('[contenteditable="true"]');
      if (ce && inEditorStack(ce)) return { kind: 'ce', el: ce, sel };
    }
    return null;
  }

  function refreshWrapBtnEnabled() {
    const btn = document.getElementById('sr-wrap-btn');
    if (!btn) return;
    btn.disabled = !editorSelection();
  }
  if (currentStackEl) {
    currentStackEl.addEventListener('focusin',  () => captureCaretIfInCurrent());
    currentStackEl.addEventListener('input',    () => captureCaretIfInCurrent());
    currentStackEl.addEventListener('keyup',    () => captureCaretIfInCurrent());
    currentStackEl.addEventListener('mouseup',  () => captureCaretIfInCurrent());
    currentStackEl.addEventListener('focusout', (e) => captureCaretIfInCurrent(e.target));
    // 2026-08-23 — touchend, because iOS does not fire mouseup. Selecting text
    // by long-press produced NONE of the five events above, so the snapshot
    // never updated, the {?} button stayed disabled, and a disabled button
    // does not even emit click. That is why it appeared dead on iOS.
    currentStackEl.addEventListener('touchend', () => captureCaretIfInCurrent());
  }
  // History is editable too, and {?} now works there. It does not feed the SR
  // insertion snapshot — that deliberately tracks Current only — so these just
  // refresh the button.
  if (chatStackEl) {
    ['mouseup', 'touchend', 'keyup', 'focusin', 'input']
      .forEach(ev => chatStackEl.addEventListener(ev, () => refreshWrapBtnEnabled()));
  }
  // selectionchange is the only event that reliably fires for EVERY way a
  // selection can be made — drag, long-press, double-tap, keyboard, and the
  // iOS selection handles being dragged after the initial press. It lives on
  // document rather than on the element, so it is guarded to textareas inside
  // Current.
  document.addEventListener('selectionchange', () => {
    const el = document.activeElement;
    if (el && el.tagName === 'TEXTAREA' && currentStackEl && currentStackEl.contains(el)) {
      captureCaretIfInCurrent(el);   // Current textarea: also feeds SR insertion
    } else {
      refreshWrapBtnEnabled();       // anywhere else in the editor: {?} only
    }
  });
  // selectionchange fires globally on the document — catches keyboard/
  // touch selection expansion inside textareas even between the events
  // above. Lightweight guard: only refresh Wrap-btn state (don't re-
  // snapshot the caret unless activeElement is a Current textarea).
  document.addEventListener('selectionchange', () => {
    const ae = document.activeElement;
    if (ae && ae.tagName === 'TEXTAREA' && currentStackEl && currentStackEl.contains(ae)) {
      srCaretSnapshot = {
        textarea:       ae,
        selectionStart: ae.selectionStart,
        selectionEnd:   ae.selectionEnd,
      };
    }
    refreshWrapBtnEnabled();
  });

  // Snapshot the alignment source at record-start. Per 2026-08-15 design
  // discussion: "passage being aligned needs to be deduced as a subset of
  // what is approximately visible on screen." Card counts as visible if
  // its bounding rect intersects #chat-stack's viewport rect. Bodies are
  // concatenated with single spaces (collage style — no paragraph
  // separators; user prefers contiguous stream). Directive blocks are
  // stripped so %%bd_module etc. don't corrupt the bias / (future)
  // alignment source.
  function snapshotVisibleHistorySource() {
    if (!chatStackEl) return '';
    const pane = chatStackEl.getBoundingClientRect();
    const parts = [];
    for (const cardEl of chatStackEl.querySelectorAll('.card')) {
      const r = cardEl.getBoundingClientRect();
      if (r.bottom <= pane.top || r.top >= pane.bottom) continue;
      const body = cardEl.querySelector('.card-body');
      if (!body) continue;
      const raw = (body.value !== undefined ? body.value : body.textContent) || '';
      parts.push(srStripDirectives(raw));
    }
    return parts.join(' ').trim();
  }

  function refreshSRMicUI() {
    if (!srMicBtn) return;
    srMicBtn.classList.remove('listening', 'processing');
    srMicBtn.disabled = false;
    // 2026-08-16 — icon-only across all states to save action-bar width.
    // State communicated via CSS class (colour) and the title attribute
    // (hover text on desktop, VoiceOver readout on iOS).
    srMicBtn.textContent = '🎤';
    switch (srMicState) {
      case 'need-permission':
        srMicBtn.title = 'Click to grant microphone permission';
        break;
      case 'ready':
        srMicBtn.title = 'Press and hold to record';
        break;
      case 'recording':
        srMicBtn.classList.add('listening');
        srMicBtn.title = 'Release to transcribe';
        break;
      case 'processing':
        srMicBtn.classList.add('processing');
        srMicBtn.disabled = true;
        srMicBtn.title = 'Transcribing…';
        break;
      case 'error':
        srMicBtn.title = 'Click to retry';
        break;
    }
  }

  const srEngine = createSREngine({
    onStatus: (msg, kind) => console.log('[SR status]', kind || 'info', msg),
    onLog:    (msg, kind) => console.log('[SR log]',    kind || 'info', msg),
    onLevel:  (peak) => {
      if (!srLevelBar) return;
      const dbfs = peak > 0 ? 20 * Math.log10(peak) : -60;
      const pct = Math.max(0, Math.min(100, ((dbfs + 60) / 60) * 100));
      srLevelBar.style.width = pct + '%';
      srLevelBar.classList.remove('mid', 'hot');
      if (dbfs > -3)       srLevelBar.classList.add('hot');
      else if (dbfs > -12) srLevelBar.classList.add('mid');
    },
    onFinal:  (text) => {
      // 2026-08-15 MVP2 — align transcription against the record-start
      // snapshot; wrap detected substitutions in {?…} markers with em-dash
      // boundaries at commentary/quote transitions. Falls back to raw text
      // if no significant match found (snapshot empty, no overlap, etc.).
      // Mode threads through to insertion so free-mode injections get
      // em-dash separators against adjacent existing content.
      const { text: marked, mode } = srAlignAndMark(text, srSourceSnapshot);
      insertTranscriptIntoCurrent(marked, mode);
      if (srMicState === 'processing') { srMicState = 'ready'; refreshSRMicUI(); }
    },
    onError:  (err) => {
      console.warn('[SR] engine error', err);
      if (srMicState === 'processing' || srMicState === 'recording') {
        srMicState = 'ready';
        refreshSRMicUI();
      }
    },
    compressionOn: true,
  });

  // Insert final Whisper text into a Current textarea.
  //
  // Priority order (2026-08-15):
  //   1. If srCaretSnapshot points to a textarea still in Current, insert
  //      at that saved caret position. Preserves the user's cursor after
  //      the mic-button focus grab wiped it. If the saved range was a
  //      selection, collapse to its end first (matches sr_editor's
  //      "append after previous auto-selection" rule — Delete first, then
  //      re-record, if you want to REPLACE the previous one).
  //   2. Else fall back to appending to the end of the top Local card in
  //      Current (creating one if none exists).
  //
  // Boundary separator between the new injection and adjacent existing
  // text depends on mode:
  //   mode='bound' → ' ' (space) — reading continues, no visual break
  //   mode='free'  → ' — ' — em-dash marks commentary against neighbouring text
  // Any adjacent whitespace on either side of the insertion point is
  // absorbed into the replaced range so we don't get double-spaces or
  // "space then em-dash" doubling.
  //
  // Inserted text (including any boundary marks) is auto-selected via
  // setRangeText 'select' so a single Delete wipes the whole insertion
  // for a redo. srCaretSnapshot is refreshed to the new selection so
  // consecutive recordings chain naturally.
  function insertTranscriptIntoCurrent(text, mode) {
    const clean = (text || '').trim();
    if (!clean) return;
    const isFree = (mode === 'free');

    // Helper: given the raw existing value and a [start, end] range for
    // insertion, compute the actual replacement range (absorbing adjacent
    // whitespace) and the composed insertText (with boundary marks
    // prepended/appended if adjacent non-whitespace exists).
    function composeInsertion(value, start, end) {
      // Collapse selection to its end (append after previous auto-select).
      if (start !== end) start = end;
      const beforeRaw = value.slice(0, start);
      const afterRaw  = value.slice(end);
      const beforeTrimmed = beforeRaw.replace(/\s+$/, '');
      const afterTrimmed  = afterRaw.replace(/^\s+/, '');
      const hasBefore = beforeTrimmed.length > 0;
      const hasAfter  = afterTrimmed.length > 0;
      // 2026-08-15 — mid-passage lowercase. If we're inserting after
      // existing non-terminal text (anything except . ! ?), lowercase
      // the FIRST alpha char of the new content. Whisper always emits
      // sentence-initial caps; makes no sense mid-sentence.
      let body = clean;
      if (hasBefore) {
        const lastChar = beforeTrimmed.slice(-1);
        if (!/[.!?]/.test(lastChar)) {
          // Find first letter and lowercase it. Skip over any {? marker
          // opening (e.g. "{?Foo}" → "{?foo}") for cleaner reading.
          body = body.replace(/^(\{\?)?([A-Z])/, (m, prefix, ch) => (prefix || '') + ch.toLowerCase());
        }
      }
      const sep = isFree ? ' — ' : ' ';
      let insertText = body;
      if (hasBefore) insertText = sep + insertText;
      if (hasAfter)  insertText = insertText + sep;
      // Absorb the adjacent whitespace we trimmed off so we replace it
      // rather than leaving it in place next to our new separator.
      const trailingWSLen = beforeRaw.length - beforeTrimmed.length;
      const leadingWSLen  = afterRaw.length  - afterTrimmed.length;
      return {
        insertText,
        replaceStart: start - trailingWSLen,
        replaceEnd:   end + leadingWSLen,
      };
    }

    // Path 1: use saved caret if valid
    if (srCaretSnapshot && srCaretSnapshot.textarea &&
        currentStackEl && currentStackEl.contains(srCaretSnapshot.textarea)) {
      const ta = srCaretSnapshot.textarea;
      const savedStart = Math.min(srCaretSnapshot.selectionStart, ta.value.length);
      const savedEnd   = Math.min(srCaretSnapshot.selectionEnd,   ta.value.length);
      const { insertText, replaceStart, replaceEnd } = composeInsertion(ta.value, savedStart, savedEnd);
      try {
        ta.focus({ preventScroll: true });
        ta.setRangeText(insertText, replaceStart, replaceEnd, 'select');
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        srCaretSnapshot = {
          textarea:       ta,
          selectionStart: ta.selectionStart,
          selectionEnd:   ta.selectionEnd,
        };
      } catch (err) {
        console.warn('[SR] caret-anchored insert failed, falling back', err);
        srCaretSnapshot = null;
      }
      if (srCaretSnapshot) return;
    }

    // Path 2: fallback — append to end of top Local card in Current
    let top = topLocalCard();
    const topInCurrent = top && top.el && currentStackEl && currentStackEl.contains(top.el);
    if (!topInCurrent) top = createCard({ kind: 'local' });
    if (!top || !top.body) return;
    const body = top.body;
    const endPos = body.value.length;
    const { insertText, replaceStart, replaceEnd } = composeInsertion(body.value, endPos, endPos);
    try {
      body.focus({ preventScroll: true });
      body.setRangeText(insertText, replaceStart, replaceEnd, 'select');
      body.dispatchEvent(new Event('input', { bubbles: true }));
    } catch (_) {}
    srCaretSnapshot = {
      textarea:       body,
      selectionStart: body.selectionStart,
      selectionEnd:   body.selectionEnd,
    };
  }

  // 2026-08-15 MVP2 — alignment + {?…} substitution wrapper. Uses the
  // Smith-Waterman aligner from sr_module.js. Same thresholds as sr_editor
  // defaults (minLen 3, minScore 4, phonWeight 0.5). Returns raw text
  // untouched if no match survives; otherwise returns text with sub/del/
  // ins spans wrapped in `{?…}` and em-dash boundaries where the quote
  // meets user commentary.
  // Returns { text, mode } where mode ∈ 'bound' | 'free'. Bound = the
  // utterance overwhelmingly aligned to source (≥ 70 %); Free = it did
  // not, so the transcription is treated as commentary. Insertion code
  // uses mode to pick the boundary separator (' ' vs ' — ') when
  // adjacent text exists.
  function srAlignAndMark(uttText, srcText) {
    // 2026-08-15 — strip leading/trailing quote marks from Whisper
    // output. Whisper sometimes wraps a recording it perceives as a
    // direct quotation / recitation in " " or ' ' (typical when the
    // speaker's cadence reads as "reading aloud"). Not user-spoken;
    // remove before alignment / insertion so we don't drag them into
    // the destination. Handles straight " ' plus curly " " ' '.
    const QUOTE_RE = /^["'“”‘’]+\s*|\s*["'“”‘’]+$/g;
    uttText = (uttText || '').replace(QUOTE_RE, '');
    if (!uttText || !srcText) return { text: uttText, mode: 'free' };
    try {
      const uttToks = srTokenise(uttText);
      const srcToks = srTokenise(srcText);
      let matches = srAlignLocal(uttToks, srcToks, { minLen: 3, minScore: 4, phonWeight: 0.5 });
      if (!matches.length) return { text: uttText, mode: 'free' };
      const preRatio = matches.reduce((s, m) => s + m.length, 0) / uttToks.length;
      const mode = preRatio >= 0.7 ? 'bound' : 'free';
      // Snapshot the primary match's boundaries BEFORE extension so we
      // can log what the extension added.
      const firstMatch = matches.reduce((f, m) => m.aStart < f.aStart ? m : f, matches[0]);
      const lastMatch  = matches.reduce((l, m) => m.aEnd   > l.aEnd   ? m : l, matches[0]);
      const preFirst = { aStart: firstMatch.aStart, bStart: firstMatch.bStart };
      const preLast  = { aEnd:   lastMatch.aEnd,   bEnd:   lastMatch.bEnd   };
      matches = srExtendBoundaries(matches, uttToks, srcToks, { boundThreshold: 0.7 });
      const { text: marked, subs } = srApplySubstitutions(uttText, uttToks, srcToks, matches, { mode });
      const postMatched = matches.reduce((s, m) => s + m.length, 0);
      console.log(`[SR] alignment: ${matches.length} match(es), pre-ratio ${(preRatio*100).toFixed(0)}% → ${mode} mode, ${postMatched}/${uttToks.length} tokens after extend, ${subs.length} edit(s)`);
      // Detail log: what the boundary extension paired up (2026-08-15
      // diagnostic — helps trace cases like Whisper condensing "of late
      // to" → "o" where positional 1:1 pairing can't fully recover).
      if (mode === 'bound') {
        const backAdded = preFirst.aStart - firstMatch.aStart;
        const fwdAdded  = lastMatch.aEnd - preLast.aEnd;
        if (backAdded) {
          const pairs = [];
          for (let k = 1; k <= backAdded; k++) {
            const aIdx = preFirst.aStart - k, bIdx = preFirst.bStart - k;
            if (aIdx < 0 || bIdx < 0) break;
            pairs.push(`utt[${aIdx}]"${uttToks[aIdx].surface}"→src[${bIdx}]"${srcToks[bIdx].surface}"`);
          }
          console.log(`[SR] extend backward (${backAdded}): ${pairs.join(', ')}`);
        }
        if (fwdAdded) {
          const pairs = [];
          for (let k = 1; k <= fwdAdded; k++) {
            const aIdx = preLast.aEnd + k, bIdx = preLast.bEnd + k;
            if (aIdx >= uttToks.length || bIdx >= srcToks.length) break;
            pairs.push(`utt[${aIdx}]"${uttToks[aIdx].surface}"→src[${bIdx}]"${srcToks[bIdx].surface}"`);
          }
          console.log(`[SR] extend forward  (${fwdAdded}): ${pairs.join(', ')}`);
        }
        if (!backAdded && !fwdAdded) {
          console.log(`[SR] no extension (match already spans utt[${firstMatch.aStart}..${lastMatch.aEnd}] of ${uttToks.length}, src[${firstMatch.bStart}..${lastMatch.bEnd}] of ${srcToks.length})`);
        }
      }
      return { text: marked, mode };
    } catch (err) {
      console.warn('[SR] alignment failed, using raw text', err);
      return { text: uttText, mode: 'free' };
    }
  }

  // Stale-event guard (sr_editor.html: filters Safari's dead-letter queue
  // of pointer events held behind the permission modal). If an event's
  // timestamp is > 500ms old, drop it.
  function srStaleEvent(evt) {
    return evt && typeof evt.timeStamp === 'number' &&
           (performance.now() - evt.timeStamp) > 500;
  }

  async function srGrantMic(evt) {
    if (srStaleEvent(evt)) return;
    if (srMicPrimer) srMicPrimer.hidden = false;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      for (const t of s.getTracks()) t.stop();
      srUseMic  = true;
      srMicState = 'ready';
      refreshSRMicUI();
    } catch (err) {
      srMicState = 'error';
      refreshSRMicUI();
      console.warn('[SR] mic denied:', err.message);
    } finally {
      if (srMicPrimer) srMicPrimer.hidden = true;
    }
  }

  async function srStartRecording(evt) {
    if (srStaleEvent(evt)) return;
    if (srMicState !== 'ready') return;
    // 2026-08-15 — snapshot the alignment / bias source at pointerdown.
    // User can't scroll while holding mic; whatever is visible right now
    // is the reading source for the recording that's about to happen.
    srSourceSnapshot = snapshotVisibleHistorySource();
    srMicState = 'recording';
    refreshSRMicUI();
    try {
      await srEngine.start();
    } catch (err) {
      srMicState = 'ready';
      refreshSRMicUI();
      console.warn('[SR] start failed', err);
    }
  }

  async function srStopRecording() {
    if (srMicState !== 'recording') return;
    srMicState = 'processing';
    refreshSRMicUI();
    // Build bias prompt from the snapshot taken at pointerdown.
    let biasText = '';
    if (srSourceSnapshot) {
      const built = srBuildBiasPrompt(srSourceSnapshot, 4);
      biasText = built.text || '';
    }
    try {
      await srEngine.stop(biasText);
    } catch (err) {
      srMicState = 'ready';
      refreshSRMicUI();
      console.warn('[SR] stop failed', err);
    }
  }

  // 2026-08-15 — kick off Whisper model download on first entry to Edit
  // mode so first mic press doesn't pay a ~2 s cold-start. install() is
  // idempotent: returns immediately if pipeline already loaded, so
  // repeated Edit re-entries are cheap. Fire-and-forget (background).
  function srWarmUp() {
    srEngine.install().catch(err => {
      console.warn('[SR] pre-warm install failed', err);
    });
  }
  document.addEventListener('bd:edit-mode-enter', srWarmUp);
  // If Edit is already active at wire-up time (defensive — user pressing
  // Pair before this code runs), warm up now.
  if (document.body.classList.contains('edit-active')) srWarmUp();

  if (srMicBtn) {
    // State 1 (idle): click grants permission
    srMicBtn.addEventListener('click', (evt) => {
      if (srMicState === 'need-permission' || srMicState === 'error') {
        srGrantMic(evt);
      }
    });
    // States 3-4 (ready → recording): press-and-hold
    // Uses pointerdown/pointerup (unified across mouse+touch); passive
    // for scroll-perf (we're not preventing default anyway).
    srMicBtn.addEventListener('pointerdown', (evt) => {
      if (srMicState === 'ready') srStartRecording(evt);
    });
    srMicBtn.addEventListener('pointerup',     () => { if (srMicState === 'recording') srStopRecording(); });
    srMicBtn.addEventListener('pointercancel', () => { if (srMicState === 'recording') srStopRecording(); });
    srMicBtn.addEventListener('pointerleave',  () => { if (srMicState === 'recording') srStopRecording(); });
    refreshSRMicUI();
  }
  // 2026-08-15 MVP2 — Accept button: strip {?…} tentative markers
  // throughout the top card in Current. Em-dashes inside ins-wraps
  // survive as permanent literary asides (that's why they were placed
  // INSIDE the markers by applySubstitutions).
  // 2026-08-16 — broadened from topLocalCard() to "top card in Current,
  // whatever kind" so it also strips markers from a Received partner
  // card (arrives with {?…} from the sender's Wrap button below).
  // Textareas use setRangeText (preserves undo stack); received/system
  // cards are contenteditable divs — use .textContent.
  function topBodyInCurrent() {
    if (!currentStackEl) return null;
    const cardEl = currentStackEl.querySelector('.card');
    return cardEl ? cardEl.querySelector('.card-body') : null;
  }
  const srAcceptBtn = document.getElementById('sr-accept-btn');
  if (srAcceptBtn) {
    srAcceptBtn.addEventListener('click', () => {
      const body = topBodyInCurrent();
      if (!body) return;
      const isTextarea = body.tagName === 'TEXTAREA';
      const before = isTextarea ? (body.value || '') : (body.textContent || '');
      const after  = srStripTentative(before);
      if (before === after) {
        console.log('[SR] no {?…} markers to strip');
        return;
      }
      try {
        if (isTextarea) {
          body.focus({ preventScroll: true });
          body.setRangeText(after, 0, before.length, 'end');
          body.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
          body.textContent = after;
        }
        const count = (before.match(/\{\?[^}]+\}/g) || []).length;
        console.log(`[SR] accepted ${count} tentative marker(s)`);
      } catch (err) {
        console.warn('[SR] accept failed', err);
      }
    });
  }

  // 2026-08-16 — Wrap-{?} button. Wraps the current selection in a
  // Current textarea with {?…} tentative-review markers. Sent verbatim
  // over the wire (sendTopLocalCard reads body.value as-is), so the
  // paired remote sees the markers and can Accept-strip them.
  // Enabled state managed by refreshWrapBtnEnabled above.
  const srWrapBtn = document.getElementById('sr-wrap-btn');
  if (srWrapBtn) {
    // Keep the selection alive while the button is pressed. Without this the
    // textarea blurs on pointer-down, and on some browsers that collapses the
    // selection before the click handler ever reads it — the button then acts
    // on nothing. preventDefault on pointerdown stops focus moving at all.
    srWrapBtn.addEventListener('pointerdown', (e) => e.preventDefault());
    srWrapBtn.addEventListener('mousedown',   (e) => e.preventDefault());
    srWrapBtn.addEventListener('click', () => {
      const s = editorSelection();
      if (!s) return;
      try {
        if (s.kind === 'ta') {
          const ta = s.el;
          const selected = ta.value.slice(s.start, s.end);
          ta.focus({ preventScroll: true });
          ta.setRangeText('{?' + selected + '}', s.start, s.end, 'select');
          ta.dispatchEvent(new Event('input', { bubbles: true }));
          srCaretSnapshot = {
            textarea:       ta,
            selectionStart: ta.selectionStart,
            selectionEnd:   ta.selectionEnd,
          };
          console.log(`[BD] wrapped ${selected.length}-char selection in {?…}`);
        } else {
          // contenteditable. execCommand is deprecated but is the only way to
          // edit a contenteditable AND keep the browser's native undo stack, and
          // a Range splice would break Ctrl-Z on the card. Falls back to the
          // splice if it is ever refused.
          const text = s.sel.toString();
          const ok = document.execCommand('insertText', false, '{?' + text + '}');
          if (!ok) {
            const r = s.sel.getRangeAt(0);
            r.deleteContents();
            r.insertNode(document.createTextNode('{?' + text + '}'));
          }
          s.el.dispatchEvent(new Event('input', { bubbles: true }));
          console.log(`[BD] wrapped ${text.length}-char selection in {?…} (contenteditable)`);
        }
        refreshWrapBtnEnabled();
      } catch (err) {
        console.warn('[BD] {?} wrap failed', err);
      }
    });
  }
  // ── end SR wire-up ────────────────────────────────────────────────────

  const newCardBtn = document.getElementById('chat-new-card-btn');
  if (newCardBtn) {
    newCardBtn.addEventListener('click', () => {
      const card = createCard({ kind: 'local' });
      // 2026-08-14 — reset both panes' scroll positions after a new card
      // arrives (History freshly-topped by promotion; Current freshly-
      // populated). createCard already sets scrollTop=0 on both, but we
      // keep this line as a belt-and-braces for the "user clicked New
      // then scrolled" edge case.
      if (currentStackEl) currentStackEl.scrollTop = 0;
      if (chatStackEl)    chatStackEl.scrollTop    = 0;
      if (card && card.body && card.body.focus) {
        try { card.body.focus(); } catch (_) {}
      }
    });
  }

  // Pair button was removed 2026-07-04 — its function is now the first step
  // of the Chat toggle-on (see toggleChatMode). pairStatus span kept for
  // the Waiting.../Paired status messages routed through the message
  // handler below.
  const pairStatus = document.getElementById('pair-status');

  // 2026-07-25 — Edit checkbox retired. editModeActive is now derived
  // from "curation code field non-empty". Server-side code check still
  // happens at real-write time (write_hints, edit_node_text, cluster
  // edit save) — a wrong code silently unlocks edit mode client-side
  // but any DB-write attempt fails meaningfully. Simpler than the old
  // pre-validate-via-write_hints-ping dance.
  //
  // editModeUnlocked kept as a boolean, aliased to editModeActive here
  // so any pre-existing check that reads `editModeUnlocked` still works.
  (function wireEditModeToCodeField() {
    const codeEl = document.getElementById('dev-code');
    if (!codeEl) return;
    // Sv/Wr/Re are visible only when the code field is filled to its full
    // 4-char length — cuts clutter for ordinary readers who never touch it.
    // Server still enforces the actual code on any DB-write attempt.
    const devBtns = ['dev-save', 'dev-write', 'dev-reset']
      .map(id => document.getElementById(id))
      .filter(Boolean);
    const sync = () => {
      const val = codeEl.value.trim();
      const active = !!val;
      editModeActive = active;
      editModeUnlocked = active;
      const showBtns = val.length === 4;
      devBtns.forEach(b => { b.style.display = showBtns ? '' : 'none'; });
    };
    codeEl.addEventListener('input', sync);
    sync();
  })();

  const { addBadge }      = setupNrBadges(cy);
  const { publishCurrentPosition, refitBars, reassertMarks, handleExploreMsg, markBuddyGone, appendBuddyChip, resetBuddyBar, handleClusterRelMsg, handleClusterCloned, createCard, setChatText, prependSystemCard, prependPartnerCard, handleChatReady, setSendBtn, updateSendBtn, sendTopLocalCard, handleBuddyCardAck, topLocalCard, getActiveNodeId, getLastReadNodeId, enterNode, jumpToNode, addYouChip, toggleMediaBar, addSessionTrack, saveYouBreadcrumbs, restoreYouBreadcrumbs, refreshCardOpacities, devStatus, openNodeAsTap } = setupInteractions(cy, wsRef, addBadge, youCy, buddyCy, pairingState);

  // 2026-08-25 — live resize. #cy had NO resize handler: only the two
  // breadcrumb bars and the media player listened, so the graph kept its old
  // dimensions and framing until the next navigation.
  //
  // Order matters. positionCyEl re-places the element, cy.resize() makes
  // cytoscape re-read it, cy.fit re-frames — and the marks are re-parked LAST,
  // because their corners are derived from cy.extent() and the fit is what
  // changes it. Skipping that step is worse than doing nothing: the canvas
  // would look correctly re-framed while the two corner marks sat at
  // coordinates from the old extent, which reads as a fresh bug rather than a
  // stale view. A plain cy.fit emits no layoutstop, so the re-park that
  // normally follows a layout never fires here.
  //
  // Debounced: resize fires continuously during a drag, and re-fitting on
  // every event is wasted work. 120ms is short enough to feel live.
  function resyncCanvas(reason) {
    try {
      positionCyEl();
      cy.resize();
      cy.fit(cy.elements(':visible').not('.parked-mark, .imported-mark'), fitPadding(cy, 60));
      reassertMarks();
      // The bars have their OWN resize listeners, but those fire immediately
      // while this one is debounced — so positionCyEl re-lays the panes
      // AFTER the bars have already corrected themselves, leaving them stale
      // again. Re-sync them last, once everything else has settled.
      refitBars();
    } catch (err) { console.warn('[BD] canvas resync failed (' + reason + ')', err); }
  }

  // 2026-09-02 — the Speak toggle. Remembered per browser, like the curation
  // code: having to re-tick it every visit would make it feel like a setting
  // that does not stick.
  // 2026-09-05 — unlock the audio element on the FIRST gesture of any kind.
  //
  // iOS only permits playback started from a user gesture, and the Speak state
  // is remembered across visits — so a returning user with it already ticked
  // never touches the checkbox and would never unlock. A once-only listener on
  // the first pointerdown covers every route in.
  (function bindFirstGestureUnlock() {
    const unlock = () => {
      audioUnlocked = true;
      try {
        const el = speakElement();
        el.src = 'data:audio/wav;base64,UklGRiQNAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQANAAA=';
        el.play().catch(() => {});
      } catch (_) {}
      document.removeEventListener('pointerdown', unlock, true);
    };
    document.addEventListener('pointerdown', unlock, true);
  })();

  (function bindSpeakToggle() {
    const box = document.getElementById('speak-toggle');
    if (!box) return;
    // 2026-09-06 — ALWAYS clear at boot. The answer is per-visit, so there is
    // nothing to restore, and showing the box already ticked would display
    // speech as enabled before the question had been put.
    speakEnabled = false;
    box.checked = false;
    // Retire the keys from the remembered-answer era. Nothing reads either
    // now, so leaving them would only mislead whoever next opens localStorage
    // looking for why speech is behaving as it is.
    try { localStorage.removeItem('bd_speak'); } catch (_) {}
    try { localStorage.removeItem('bd_speak_explained'); } catch (_) {}
    // The same for the toggle itself: clicked with a pointer it would keep
    // focus, and a later space would un-tick or re-tick it invisibly. Bound as
    // `click` rather than `change` because only a click carries `detail`.
    box.addEventListener('click', (ev) => {
      if (ev && ev.detail > 0) { try { box.blur(); } catch (_) {} }
    });
    box.addEventListener('change', async () => {
      // 2026-09-04 — the voice is a ~60 MB download on first use, and it must
      // NOT begin because a checkbox was ticked out of curiosity. Asked once,
      // then remembered; un-ticking and re-ticking does not ask again.
      //
      // A browser confirm() is blunt, and deliberately so for now: it is
      // unambiguous, works on every device, and cannot be dismissed by
      // accident. Worth replacing with something in BD's own idiom once the
      // rest is settled.
      // The consent, the audio unlock and the warm-up are prepareVoice()'s,
      // shared with View's Speak button — one place for the download question.
      if (box.checked && !prepareVoice()) { box.checked = false; return; }
      speakEnabled = box.checked;
      // Deliberately NOT persisted: the box holds THIS visit's answer, and the
      // dialog puts the question again next time.
      // Un-ticking must silence what is already playing, not merely stop the
      // next one — otherwise the control appears not to work for a paragraph.
      if (!speakEnabled) { stopSpeech(); return; }

      // ── AND READ WHAT IS ALREADY ON SCREEN (author, 2026-10-23) ────────
      // *"If the speak button is off and it is ticked on then at the moment it
      // does not read out the current node's text — it does not speak till the
      // next node."* Right, and the asymmetry was the oddity: UNticking
      // silences the passage in progress, so ticking should start the one in
      // front of you. A control that only takes effect on the NEXT thing reads
      // as not working.
      //
      // IN VIEW THE TEXT PANEL IS THE AUTHORITY, not the card: View may be
      // showing a collage's text block, which is not any node's chunk. Read
      // from the panel when it is actually displaying something — over a module
      // it is hidden, there is no text, and the Speak button is hidden too, so
      // falling through to silence is correct.
      //
      // `interrupt` for the same reason the reading path uses it: whatever a
      // previous tick left queued is not what is on screen now.
      let nowText = speakCurrentText;
      try {
        const tp = document.getElementById('bd-view-text');
        const tb = document.getElementById('bd-view-text-body');
        if (document.body.classList.contains('view-active') && tp && !tp.hidden && tb) {
          nowText = tb.textContent || '';
        }
      } catch (_) {}
      if (nowText && nowText.trim()) {
        console.log('[speak] ticked on — reading what is already on screen (' +
                    nowText.trim().length + ' chars)');
        try { speak(nowText, { interrupt: true }); }
        catch (e) { console.warn('[speak] reading the current passage threw: ' + e.message); }
      } else {
        console.log('[speak] ticked on — nothing on screen to read yet');
      }
    });
  })();

  let cyResizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(cyResizeTimer);
    cyResizeTimer = setTimeout(() => resyncCanvas('window'), 120);
  });

  // 2026-09-01 — the intermittent "everything tiny on first load".
  //
  // cy.fit frames content into the size CYTOSCAPE HAS CACHED, not the size the
  // element currently is. positionCyEl stamps #cy's height during boot, but the
  // only cy.resize() that follows sits inside the visibleCount === 1 branch of
  // the boot rAF — so on any path where the element reaches its final size
  // after that point, cytoscape keeps the earlier, smaller box and fits into
  // it. The content is then drawn small inside a container that is genuinely
  // larger, which is exactly the report. Nudging the window fixed it because
  // the resize handler above calls cy.resize().
  //
  // Watching the ELEMENT catches every such settle — a webfont landing, dvh
  // panels resolving, a panel appearing — without having to guess which of them
  // is late, or on which platform. That guessing is why this was intermittent.
  //
  // The single-root splash is left alone: the boot rAF owns it, and it applies
  // a deliberate zoom-DOWN afterwards that a plain fit here would undo.
  const cyElForObserver = document.getElementById('cy');
  if (cyElForObserver && typeof ResizeObserver === 'function') {
    let lastCyW = 0, lastCyH = 0, cyRoTimer = null;
    new ResizeObserver(entries => {
      const r = entries[0] && entries[0].contentRect;
      if (!r) return;
      const w = Math.round(r.width), h = Math.round(r.height);
      if (w === lastCyW && h === lastCyH) return;   // no real change
      lastCyW = w; lastCyH = h;
      clearTimeout(cyRoTimer);
      cyRoTimer = setTimeout(() => {
        if (cy.nodes(':visible').length <= 1) return;   // splash: boot rAF owns it
        resyncCanvas('element');
      }, 120);
    }).observe(cyElForObserver);
  }

  // 2026-08-16 — Breadcrumb persistence triggers.
  //   1. Restore right after setupInteractions returns (youCy is live;
  //      main cy graph is loaded; safe to reference mainIds).
  //   2. Save every 5 s as a safety net for hops that somehow bypass
  //      the addYouChip-tail save (shouldn't happen, but cheap insurance).
  //   3. Save on pagehide / beforeunload so a fresh reload always has
  //      the latest state.
  try { restoreYouBreadcrumbs(); } catch (err) { console.warn('[BD] breadcrumb restore threw', err); }
  setInterval(() => { try { saveYouBreadcrumbs(); } catch (_) {} }, 5000);
  window.addEventListener('pagehide',      () => { try { saveYouBreadcrumbs(); } catch (_) {} });
  window.addEventListener('beforeunload',  () => { try { saveYouBreadcrumbs(); } catch (_) {} });

  // Bind Send button — must run AFTER setupInteractions destructure because
  // setSendBtn is an immediate call (not deferred into a closure like newCard's
  // createCard reference). Hoisting only saves function declarations, not
  // const bindings from object destructuring.
  const sendBtn = document.getElementById('chat-send-btn');
  if (sendBtn) {
    setSendBtn(sendBtn);
    sendBtn.addEventListener('click', () => { sendTopLocalCard(); });
  }

  // 2026-07-15 — supplementary listeners: any graph-navigation action
  // (Back button, or tap on the Root breadcrumb chip) should also drop the
  // user out of Player mode so they actually see the graph they've just
  // navigated to. Without this, a user arriving via deep-link into Player
  // mode presses Back / taps Root chip and the graph updates correctly
  // underneath but stays hidden by the module iframe — looks like "nothing
  // happened". These listeners fire in addition to the setupInteractions
  // ones (restoreState / handleNodeTap); ordering doesn't matter as long
  // as setViewMode('nodes') runs somewhere. setViewMode is defined later
  // in init() as a `function` declaration and is hoisted, so this call
  // resolves at click time.
  const backBtnEl = document.getElementById('back-btn');
  if (backBtnEl) {
    backBtnEl.addEventListener('click', () => {
      // 2026-09-29 — drops the module layout and KEEPS the mode, so Back
      // from a module node in Create lands in the graph still in Create.
      if (moduleLayoutActive()) setModuleLayout(false);
    });
  }
  youCy.on('tap', 'node', evt => {
    if (evt.target.data('type') !== 'root') return;
    if (!moduleLayoutActive()) return;
    setModuleLayout(false);
  });

  // #cy top is pinned earlier — before cytoscape constructs — so init fits
  // the root correctly. No re-pin needed here; cy.resize on subsequent panel
  // toggles is handled by positionCyEl().

  // A42 §42.6 / §42.7 — Copy Down (card → iframe) and Copy Up (iframe → card).
  // Both are gated on chat being active (see toggleChatMode). Copy Up is also
  // gated on a successful Copy Down having happened first (§42.7).
  //
  // "Focused card" per the answer to Q3: whichever local card's textarea has
  // DOM focus; fallback = topLocalCard() (may be null if the user hasn't
  // pressed New/Edit yet — in which case there's no Local to copy into/out of).
  {
    const copyDownBtn = document.getElementById('copy-down-btn');
    const copyUpBtn   = document.getElementById('copy-up-btn');
    const iframeEl2   = document.getElementById('visual-iframe');

    // Read/write helpers so callers don't have to know whether a card body is
    // a textarea (Local cards) or a contentEditable div (system/received).
    function getCardText(body) {
      if (body.tagName === 'TEXTAREA') return body.value;
      // ── A chunk card's body is BUILT, so it must be READ back (2026-09-16) ──
      //
      // This was `body.textContent`, and that is what broke the Down button.
      //
      // A chunk card's body is not one text node. It is one or two .chunk-text
      // divs plus an optional .chunk-hint div, and textContent concatenates
      // block elements with NO separator. So the script's last line and the
      // hint were run together: "%%bd_]" became "%%bd_]Tap the node again…".
      //
      // parseBD closes a bracket block only on a line whose trim is exactly
      // "%%bd_]". With the hint welded on, it never closed — the parser stayed
      // in bracket state to the end of the text and never committed `score`.
      // The renderer then had no axiom and threw, silently, inside its own
      // try/catch. Measured in the log: 14 directives on load, 13 after Down,
      // with `score` the one missing.
      //
      // readChunkBody is the INVERSE the Sv save path already uses: it takes
      // only .chunk-text children, skips the hint, and restores <<colour>>
      // markup. The lesson is the one Sv taught in September — a renderer needs
      // its inverse beside it, and reading the rendered DOM back as plain text
      // is not that inverse.
      if (body.querySelector && body.querySelector('.chunk-text')) {
        return readChunkBody(body);
      }
      return readEditableLines(body);
    }

    // ── Lines in, lines out (2026-09-23) ────────────────────────────────────
    //
    // `body.textContent = text` puts the whole script in ONE text node with \n
    // characters in it. On screen that looks right, because the card body is
    // white-space: pre-wrap. On the CLIPBOARD it is not: a copy offers both
    // text/plain and text/html, and in HTML a \n is ordinary whitespace, so the
    // html flavour collapses to a single line. Paste into BD, or anywhere
    // taking plain text, and it is fine; paste into Notes, which prefers html,
    // and every directive runs together into one unusable line.
    //
    // Reported after the blur fix, and that is why: before it, the card
    // usually held the structure the USER had typed, which the browser builds
    // out of real block elements. Writing over it with a flat text node is
    // what lost the breaks.
    //
    // So write real <br> elements, and read them back. Both halves, together —
    // textContent would join <br>-separated lines with NO separator, which is
    // the Down-button bug of 2026-09-16 in a new place.
    function readEditableLines(el) {
      if (!el || !el.childNodes) return '';
      let out = '';
      el.childNodes.forEach((n) => {
        if (n.nodeType === 3) { out += n.data; return; }             // text
        if (n.nodeName === 'BR') { out += '\n'; return; }
        // A block the browser made while someone typed. It starts a line.
        if (out && !out.endsWith('\n')) out += '\n';
        out += readEditableLines(n);
      });
      return out;
    }

    function setCardText(body, text) {
      if (body.tagName === 'TEXTAREA') { body.value = text; }
      else {
        while (body.firstChild) body.removeChild(body.firstChild);
        const lines = String(text).split('\n');
        lines.forEach((line, i) => {
          if (i) body.appendChild(document.createElement('br'));
          if (line) body.appendChild(document.createTextNode(line));
        });
      }
      body.dispatchEvent(new Event('input', { bubbles: true }));
    }

    // Return the "current" card body — whichever card the user is engaged with.
    // 2026-08-05 v6 — widened from local-only to any card body (user report:
    // "it needs to work with the script as it is in the panel not to need a
    // new card"). Precedence:
    //   1. Any focused editable body inside .card  (textarea or contentEditable div)
    //   2. topLocalCard() body
    //   3. Topmost card of any kind (system/received cards use contentEditable
    //      divs; setCardText handles the type difference)
    // Which rung of getFocusedCardBody last matched. Diagnostic only — see the
    // note below for why it exists.
    let lastCardRung = '?';

    // 2026-09-16 — instrumentation for an INTERMITTENT report: "the up arrow
    // that maps stepper state into the script is not working reliably, and
    // when it fails it also messes up View".
    //
    // The two symptoms are one symptom. Copy Up WRITES to getFocusedCardBody()
    // and buildExternalWebsiteUrl READS from getFocusedCardBody() — the same
    // function, so they cannot disagree about which card at a single instant.
    // But rung 1 is document.activeElement, which moves as the user taps, and
    // the write and the read happen at DIFFERENT instants. If focus shifts
    // between the two presses, the script was pulled into one card and the URL
    // is built from another. When that other card holds no %%bd_module
    // paragraph, buildExternalWebsiteUrl falls through to the active NODE's
    // text; if the user has since navigated to a non-module node, parseModuleId
    // returns null, wantViewer is false, and View opens the standalone instead
    // of a viewer. That is "it also messes up the View jump".
    //
    // This is a hypothesis, not a diagnosis, and the fault is intermittent by
    // nature — it depends on where focus happens to be, so it will "work fine"
    // on any given try. Guessing at it again is not worth another round: BD
    // forwards client console to /private/tmp/bd_server.log, so log which card
    // each side actually touched and let the next occurrence say what happened.
    function describeCardBody(body) {
      if (!body) return 'none';
      try {
        const card  = body.closest('.card');
        const stack = card && card.parentElement ? (card.parentElement.id || '?') : '?';
        const sibs  = card && card.parentElement ? Array.prototype.slice.call(card.parentElement.children) : [];
        const idx   = card ? sibs.indexOf(card) : -1;
        const kind  = card ? (card.className || '').replace(/\s+/g, '.') : '?';
        // getCardText, not textContent. textContent concatenates block
        // elements with NO separator, so this printed
        // "module=bd_M_Fractal%%bd_axiom" and looked exactly like a script
        // whose newlines had been eaten — which sent me looking for a
        // corruption that was not there. A diagnostic that lies costs more
        // than one that is missing.
        const text  = (body.value != null ? body.value : getCardText(body)) || '';
        const mod   = /^%%bd_(?:p_)?module\s+(\S+)/m.exec(text);
        return lastCardRung + ' ' + stack + '[' + idx + '] ' + kind +
               ' len=' + text.length + ' module=' + (mod ? mod[1] : 'NONE');
      } catch (_) { return lastCardRung + ' (undescribable)'; }
    }

    function getFocusedCardBody() {
      const active = document.activeElement;
      if (active && (active.tagName === 'TEXTAREA' || active.isContentEditable)
                 && active.closest('.card')) {
        lastCardRung = 'activeElement';
        return active;
      }
      // ── THE NEWEST LOCAL CARD, BUT ONLY WHILE IT IS ON SCREEN ─────────
      // `topLocalCard()` answers "the newest local card in the MODEL". Every
      // caller of this function — the drift echo, Copy Down, publishCard —
      // means the card the user is LOOKING at. The two agree until a wander
      // relegates that card to History, and then they do not.
      //
      // What the difference cost, 2026-10-11: after one Collage press the
      // collage is the newest local card for good, so arriving at a Kolam node
      // and working its steppers wrote into the relegated collage instead of
      // the node's own reading card. The collage accepted the announcement
      // (`bdSameModule` is collage-aware, and rightly), found no slot of that
      // module to put it in, and the no-op write was reported as "card already
      // equals the script" — the SAME reason as the previous skip, so the
      // change-only log suppressed it and the steppers appeared to sync with
      // nothing at all. Reported as *"the steppers should sync with the normal
      // Kolam module"*.
      //
      // So: the card on screen wins. In the ordinary case the two are the same
      // element and nothing changes; when they differ, the one in Current is
      // the one that is true. A card in Current that must NOT receive the
      // script is still refused downstream by `bdSameModule`, out loud — so
      // the worst case here is a logged refusal, not a wrong write.
      const top = topLocalCard();
      const inCurrent = (el) => !!(currentStackEl && el && currentStackEl.contains(el));
      if (top && top.body && inCurrent(top.el)) { lastCardRung = 'topLocalCard'; return top.body; }
      // 2026-08-14 — panel split: the newest card lives in #current-stack
      // now, older cards in #chat-stack. Check both, current-first.
      const curEl = document.querySelector('#current-stack .card');
      if (curEl) {
        const body = curEl.querySelector('.card-body');
        if (body) { lastCardRung = 'firstCardInCurrent'; return body; }
      }
      // Current is empty: fall back to the old meaning rather than to nothing.
      if (top && top.body) { lastCardRung = 'topLocalCard(relegated)'; return top.body; }
      const topEl = document.querySelector('#chat-stack .card');
      if (topEl) {
        const body = topEl.querySelector('.card-body');
        if (body) { lastCardRung = 'firstCardInHistory'; return body; }
      }
      lastCardRung = 'none';
      return null;
    }

    // ══ ↑ AND ↓ CARRY CARDS, NOT SCRIPTS (2026-10-13) ══════════════════
    // They were Copy Down (card → module) and Copy Up (module → card). The
    // author asked for the pair the glyphs actually suggest, and had already
    // observed that the old pair does nothing while `auto` is ticked — which it
    // is by default, and which keeps the card and the steppers in step both
    // ways without a press:
    //
    //   ↓  keep a copy of the top card in History, and leave the top card's
    //      content SELECTED, ready for one keystroke to clear it.
    //   ↑  copy the picked History card up into Current.
    //
    // WHAT IS GIVEN UP, stated rather than discovered later: the manual
    // card↔module route. `auto` covers both directions, so the only real loss
    // is the OVERRIDE for the two cases publishCard declines on purpose — a
    // card with no directives, and a directive whose value has been deleted
    // mid-keystroke. Untick `auto` and there is now no manual way across at
    // all. Say so if that is ever wanted back; a long-press is the obvious
    // home for it.
    //
    // `bd_script_request`/`bd_script_response` is UNTOUCHED and still live —
    // checked rather than assumed, because it would have been easy to call it
    // dead along with the button. Two paths still send the request: the
    // Copy-Link update gate (`requestModuleSyncBD`, which syncs the card before
    // baking a URL out of it, so a stale card cannot become a stale share) and
    // the first-push state query, which asks a module what it is showing when
    // nothing has been pushed this session. The §42.7 response handler
    // therefore still writes into the focused card. All that changed is that no
    // BUTTON reaches it any more.

    // WHICH History card ↑ MEANS: the last one touched. No new gesture is
    // invented — you tap into the card you want in order to read it, and that
    // tap is the pick. `pointerdown`, so it is recorded before the arrow's own
    // press moves focus anywhere.
    let historyPick = null;
    function markHistoryPick(el) {
      if (historyPick === el) return;
      if (historyPick) historyPick.classList.remove('picked');
      historyPick = el || null;
      if (historyPick) historyPick.classList.add('picked');
    }
    if (chatStackEl) {
      chatStackEl.addEventListener('pointerdown', (e) => {
        const card = e.target && e.target.closest ? e.target.closest('.card') : null;
        if (!card || !chatStackEl.contains(card)) return;
        markHistoryPick(card);
        const b = card.querySelector('.card-body');
        console.log('[pick] History card picked — ' +
                    (b ? describeCardBody(b) : 'no body'));
      });
    }

    if (copyDownBtn) {
      copyDownBtn.addEventListener('click', () => {
        const top = topBodyInCurrent();
        if (!top) { console.warn('[down] no card in Current — nothing to keep'); return; }
        const text = getCardText(top) || '';
        if (!text.trim()) { console.warn('[down] the top card is empty — nothing to keep'); return; }
        // toHistory, so Current is NOT displaced: the copy goes to the older
        // slot and the card you are looking at stays where it is.
        const card = createCard({ kind: 'local', toHistory: true });
        const body = card && card.body;
        if (!body) { console.warn('[down] could not make a History card'); return; }
        setCardText(body, text);
        if (chatStackEl) chatStackEl.scrollTop = 0;
        markHistoryPick(card.el);
        // SELECTED, NOT CLEARED. The author: *"the down arrow may as well leave
        // the current card content selected ready for a one key delete if that
        // is what the user wants"* — so the decision stays theirs and nothing
        // is destroyed on their behalf. A textarea has select(); a built card
        // is a div and needs a Range.
        try {
          top.focus({ preventScroll: true });
          if (typeof top.select === 'function') top.select();
          else {
            const r = document.createRange();
            r.selectNodeContents(top);
            const sel = window.getSelection();
            sel.removeAllRanges(); sel.addRange(r);
          }
        } catch (err) { console.warn('[down] could not select the top card: ' + err.message); }
        console.log('[down] kept ' + text.length + ' chars in History; the top card is selected ' +
                    'and one keystroke will clear it');
        document.dispatchEvent(new CustomEvent('bd:cards-changed'));
      });
    }

    if (copyUpBtn) {
      copyUpBtn.addEventListener('click', () => {
        // NEVER DISABLED, and the press says what it decided — the lesson from
        // the Collage button, which was greyed from stale state and so produced
        // no click event at all.
        const srcEl = historyPick;
        const src   = srcEl && srcEl.querySelector('.card-body');
        if (!src) {
          console.warn('[up] no History card picked — tap the card you want first');
          return;
        }
        const text = getCardText(src) || '';
        if (!text.trim()) { console.warn('[up] the picked History card is empty'); return; }
        // Into the top card if it is EMPTY, otherwise a new one — which
        // relegates the current top card rather than overwriting it. Bringing
        // something up must not destroy what is already there.
        const top     = topBodyInCurrent();
        const topText = top ? (getCardText(top) || '') : '';
        let dest = (top && !topText.trim()) ? top : null;
        const made = !dest;
        if (!dest) {
          const card = createCard({ kind: 'local' });
          dest = card && card.body;
        }
        if (!dest) { console.warn('[up] nowhere to put it'); return; }
        setCardText(dest, text);
        if (currentStackEl) currentStackEl.scrollTop = 0;
        console.log('[up] copied ' + text.length + ' chars up from History into ' +
                    (made ? 'a new top card' : 'the empty top card'));
        document.dispatchEvent(new CustomEvent('bd:cards-changed'));
      });
    }

    // ── The renderer's console, relayed into ours (2026-09-16) ────────────
    // visual_module.html runs in an iframe, so its console and its uncaught
    // errors reached nobody — and render() catches its own exceptions, so a
    // throw in there was silent twice over. Three bugs in this area were
    // debugged blind. BD's console IS forwarded to /private/tmp/bd_server.log,
    // so re-emitting here is all it takes to make the renderer visible.
    //
    // Prefixed [module] so it is distinguishable from BD's own output at a
    // glance, and never trusted as anything but text.
    window.addEventListener('message', (e) => {
      const d = e && e.data;
      if (!d || d.type !== 'bd_module_log') return;
      const line = '[module] ' + String(d.line == null ? '' : d.line).slice(0, 600);
      if (d.level === 'error')      console.error(line);
      else if (d.level === 'warn')  console.warn(line);
      else                          console.log(line);
    });

    // §42.7 — inbound bd_script_response from the iframe writes into the
    // currently focused card body (2026-08-05 v6 — any kind, not just local).
    // setCardText handles the textarea-vs-contentEditable-div type split.
    window.addEventListener('message', (e) => {
      const d = e && e.data;
      if (!d || d.type !== 'bd_script_response') return;
      const body = getFocusedCardBody();
      if (!body || typeof d.script !== 'string') {
        console.warn('[Copy Up] response had nowhere to land (body=' +
                     describeCardBody(body) + ')');
        return;
      }
      // Logged BEFORE the write, so the line describes the target as it was.
      console.log('[Copy Up] writing ' + d.script.length + ' chars into: ' +
                  describeCardBody(body));
      setCardText(body, d.script);
    });

    // ── auto: the script keeps up with the steppers (2026-09-18) ──────────
    //
    // Ticked, every stepper change is written straight into the focused card —
    // the same result as pressing ↑ each time, without the press. The aim is
    // to let the SCRIPT be the thing that is true: it is the only form that
    // can be shared, saved and collaged, so a control state that exists only
    // inside the module is a state you cannot do anything with.
    //
    // Unticked by default, and deliberately so: this OVERWRITES the card, and
    // a control that rewrites your text should be asked for rather than
    // assumed.
    //
    // DRIFT IS INCLUDED, and THROTTLED — 2026-09-18.
    //
    // The drifting angle determines the picture more than any other parameter,
    // so a script that omits it does not describe what is on screen, and the
    // whole point of this is that the script be the thing that is true.
    //
    // It was skipped for one reason — write frequency, not relevance. The
    // renderer announces on every render, five to ten times a second. But the
    // SCRIPT does not change nearly that often: angle_seconds is deliberately
    // not written out, so the text only moves when the minutes roll over.
    // Measured, at depth 1-3: drift 1 changes it every 6s, drift 5 every 1.2s,
    // and only drift 10 and above exceed once a second (drift 100 reaches 17/s).
    //
    // So a throttle rather than a veto: at most one drift-driven write a
    // second, with the last one always landing via the trailing timer, so
    // stopping the drift leaves the script holding where it actually stopped.
    // Low drift is unaffected — its natural rate is already slower than the
    // limit.
    //
    // A non-drift change — a stepper moved by hand — still writes at once and
    // clears any pending drift write, because it is newer.
    const AUTO_DRIFT_MIN_MS = 1000;
    let autoLastWriteAt  = 0;
    let autoPendingText  = null;
    let autoPendingFor   = null;   // the node that pending text belongs to
    let autoPendingTimer = null;

    // ── The script is what reaches a viewer (2026-09-18, phase 2) ─────────
    //
    // BD used to push the MODULE's announcement straight to a viewer. Now the
    // card is pushed, so a viewer shows what the script says — the same text
    // that gets shared, saved or collaged. A control state that exists only
    // inside the module is one you cannot do anything with.
    //
    // THE ANGLE IS STILL HELD BACK WHILE DRIFT RUNS, and that is deliberate
    // rather than an oversight in the new arrangement. The viewer runs the
    // same renderer from the same script, so it is already advancing the angle
    // itself; sending ours can only overwrite its smooth value with our older
    // one. On a desktop both run at full speed and it is invisible; on a phone
    // BD is a BACKGROUND tab, throttled or suspended, so our angle is stale
    // and every push snapped the viewer backwards — the fault fixed on 09-16.
    // Recording the angle in the SCRIPT (which is what changed today) and
    // sending it to a viewer that computes it anyway are different questions,
    // and only the first one needed answering.
    //
    // Everything else — symmetry, colour, step, the drift RATE itself, and the
    // angle whenever drift is off — goes straight through.
    let lastScriptPushed = null;

    function pushScriptToAV(text, fromDrift) {
      if (typeof text !== 'string' || !text) return;
      if (text === lastScriptPushed) return;
      if (fromDrift && lastScriptPushed &&
          avWithoutClockDriven(text) === avWithoutClockDriven(lastScriptPushed)) {
        return;                                      // the viewer's own clock
      }
      lastScriptPushed = text;
      pushToAV(text);
    }


    // Two jobs, and only ONE of them has to wait for the keyboard.
    //
    // 2026-09-18, third attempt at this guard, and the first two were wrong in
    // opposite directions because both treated it as a single decision:
    //
    //   v1  skip everything while the card has focus. The caret STAYS in the
    //       card after you stop typing, so sync died permanently after any
    //       manual edit.
    //   v2  write anyway once typing paused, restoring the caret. Fine for a
    //       textarea; useless for a contentEditable card body, where replacing
    //       textContent destroys every child node and the caret collapses to
    //       the start — "the cursor jumps almost immediately to the beginning".
    //
    // The two jobs are: RECORD AND PUSH the script, and REDRAW the card.
    // Recording is data and must never stop, whatever the caret is doing.
    // Redrawing is presentation and must never happen under a live cursor.
    // Separating them makes both easy and removes the trade entirely: the
    // viewer and the exploration record stay live while you type, and the card
    // catches up the moment you are done with it.
    let autoWhy = null, autoWhyN = 0;   // declared BEFORE their user, not after
    function autoWrite(text, fromDrift) {
      // 1. Data. Unconditional.
      autoLastWriteAt = Date.now();
      pushScriptToAV(text, fromDrift);

      // 2. Presentation. Only when nobody is in the box — and only while the
      //    module is the thing on screen.
      //
      // Leaving Player mode HIDES the iframe; it does not unload it
      // (setViewMode, 'player-active'). So a module goes on drifting and goes
      // on announcing from behind the graph, and this listener went on
      // redrawing "the focused card" with it. In Edit mode that card is
      // whichever node you just opened: its text appeared, and about a second
      // later — AUTO_DRIFT_MIN_MS, the drift echo interval — the old Kolam
      // script landed on top of it.
      //
      // The card is only the module's card while the module is showing. The
      // file already draws the line this fix needs: recording is data and must
      // never stop, redrawing is presentation and must not happen where it
      // does not belong. A hidden module has nothing to present.
      // Temporary instrument, 2026-09-23. Reported: the echo does not reach
      // the card until Copy Up has been pressed once, after which it works.
      // Four conditions can decline here and all four are silent, so say which
      // — measuring beats a third guess. Remove once the cause is known.
      // Logged when the REASON changes, plus every 50th repeat — the
      // once-per-change form alone hid this very bug: the same skip recurred
      // silently for minutes and looked like nothing happening at all.
      const why = (r) => {
        if (autoWhy === r) { autoWhyN += 1; if (autoWhyN % 50) return; }
        else { autoWhy = r; autoWhyN = 0; }
        console.log('[auto] ' + r + (autoWhyN ? ' (x' + autoWhyN + ')' : ''));
      };
      if (!document.body.classList.contains('player-active')) { why('skip: not player-active'); return; }
      // ── NOT WHILE A SEQUENCE IS PLAYING ────────────────────────────────
      // The sequencer posts step 1's script to the module; the module
      // normalises it and announces, and this would then merge those values
      // into the LAST block of that module — a performance overwriting its own
      // score. The card is the document; playback is not an edit of it.
      if (collageSeqOn) { why('skip: a collage sequence is playing'); return; }
      const body = getFocusedCardBody();
      if (!body) { why('skip: no card body (rung=' + lastCardRung + ')'); return; }
      // A hand on a stepper is a hand OFF the card.
      //
      // The guard below is right for drift — a redraw must not land under a
      // live cursor — but it was also refusing after a deliberate control
      // change, and the caret does not move on its own. So editing a script
      // and then working the steppers echoed nothing, for ever, which is
      // precisely the v1 failure this design was meant to have left behind:
      // "sync died permanently after any manual edit".
      //
      // Pressing Copy Up appeared to cure it. It did not: the press moved
      // focus to the BUTTON, and that is all that was ever needed.
      //
      // ── THE BLUR EXCEPTION IS WITHDRAWN (2026-10-13) ──────────────────
      // It read: "fromDrift:false means a person moved a control, so they are
      // demonstrably not typing in the card — take the caret out and write."
      // That premise was true when it was written and is not true any more.
      //
      // With `auto` on, a HAND EDIT of the card now causes a non-drift
      // announcement: publishCard pushes the card down, the module normalises
      // it and announces back with fromDrift:false. So typing in the card
      // triggered the one path that assumes you are not typing in the card —
      // and about a second after you stopped (which is to say right after a
      // space, where a typist pauses) the echo BLURRED the card and replaced
      // its value. The caret left mid-sentence and further typing landed at
      // the end of the script, below `%%bd_]`. Reported as *"it interprets a
      // space as a newline, or some sort of end entry signal"* — and the text
      // was never corrupted at all; the caret was taken away from it.
      //
      // Withdrawing the exception costs NOTHING, and that is provable rather
      // than hoped: working a stepper necessarily moves focus to the stepper's
      // button, so a card still holding focus cannot be a card whose owner has
      // just reached for a control. The case the exception was added for
      // ("editing a script then working the steppers echoed nothing, for
      // ever") is therefore unreachable here, and is in any event now covered
      // by the focusout catch-up, which did not exist when it was written.
      //
      // This restores the rule the file states for itself two screens up:
      // recording is data and must never stop; REDRAWING IS PRESENTATION AND
      // MUST NOT HAPPEN UNDER A LIVE CURSOR.
      if (document.activeElement === body) {
        why('skip: caret is in the target card' + (fromDrift ? '' : ' (a hand edit echoing back)'));
        return;
      }
      // NEVER put one module's script into another module's card.
      //
      // The node check on the pending write was necessary and not sufficient:
      // avNodeId is set inside loadModuleForNode, while the card is built by
      // advanceOrNavigate, and between those two a Kolam write still found a
      // Fractal card with the old node id still current. Reported as the panel
      // staying stuck on the Kolam script while the Fractal steppers worked.
      //
      // This compares what the two scripts SAY they are, so it holds whatever
      // the order happens to be — and it cannot be defeated by a path nobody
      // remembered to notify.
      // bdSameModule, not a bare comparison of the two names: a COLLAGE card
      // legitimately receives announcements from several modules, and a direct
      // `have !== want` rejected every one that was not its visual slot. The
      // ordinary case is unchanged — for two single-module scripts the two
      // tests agree exactly.
      if (!bdSameModule(getCardText(body), text)) {
        why('skip: card is a ' + bdModuleOf(getCardText(body)) +
            ' script, incoming is ' + bdModuleOf(text));
        return;
      }
      // Through collagePreservingWrite, so a module's announcement updates a
      // collage card instead of replacing it with one slot. See its note.
      const outgoing = collagePreservingWrite(getCardText(body), text, !fromDrift);
      // The remembered collage follows the live card. Without this a stepper
      // moved after the collage was assembled would be in the card and not in
      // the memory, so wandering away and coming back would lose it. Plan §4.2.
      if (parseCollage(outgoing)) collageRemembered = outgoing;
      if (getCardText(body) === outgoing) { why('skip: card already equals the script'); return; }
      why('writing ' + outgoing.length + ' chars into ' + describeCardBody(body) +
          (outgoing === text ? '' : ' (merged into a collage)'));
      setCardText(body, outgoing);
    }

    function autoClearPending() {
      if (autoPendingTimer) { clearTimeout(autoPendingTimer); autoPendingTimer = null; }
      autoPendingText = null;
      autoPendingFor  = null;
    }

    window.addEventListener('message', (e) => {
      const d = e && e.data;
      if (!d || d.type !== 'bd_av_state') return;
      const box = document.getElementById('auto-echo-box');
      if (!box || !box.checked) { autoClearPending(); return; }
      if (typeof d.text !== 'string' || !d.text) return;

      if (!d.fromDrift) {                            // a hand on a stepper
        autoClearPending();
        autoWrite(d.text, false);
        return;
      }

      const since = Date.now() - autoLastWriteAt;
      if (since >= AUTO_DRIFT_MIN_MS) { autoWrite(d.text, true); return; }

      // Too soon. Hold the newest and make sure it lands — without this the
      // final position of a drift that stops mid-interval would never reach
      // the script, which is the one value most worth having.
      // WHOSE text this is. A pending write can outlive the node it came
      // from: navigate Kolam -> Fractal with a drift write in flight and it
      // lands up to a second later, putting the KOLAM script into the card
      // that has just been built for the Fractal node.
      //
      // And nothing corrects it afterwards, because bd_M_Fractal does not
      // announce bd_av_state at all — it predates the echo. So the panel stays
      // stuck on the old script while the new module's steppers work
      // perfectly, which is exactly how it was reported.
      //
      // Validated here rather than cancelled from outside. A cancel has to be
      // remembered at every place that changes node or module, and the one
      // that matters is always the one nobody thought of; a write that checks
      // its own provenance cannot be forgotten.
      autoPendingText = d.text;
      autoPendingFor  = avNodeId;
      if (!autoPendingTimer) {
        autoPendingTimer = setTimeout(() => {
          autoPendingTimer = null;
          const t = autoPendingText, forNode = autoPendingFor;
          autoPendingText = null; autoPendingFor = null;
          if (!t || !box.checked) return;
          if (forNode !== avNodeId) {
            console.log('[auto] dropped a drift write for ' + forNode +
                        ' — the module is on ' + avNodeId + ' now');
            return;
          }
          autoWrite(t, true);
        }, AUTO_DRIFT_MIN_MS - since);
      }
    });

    // ── A hand-edited card drives BOTH the module and the viewer ──────────
    //
    // 2026-09-18. Editing the script changed the viewer but not BD's own
    // steppers, which left the card telling the truth to one of them and not
    // the other. So the same text now goes to the module as well — which is
    // precisely what the ↓ button does, performed for you.
    //
    // Done locally rather than by asking the viewer to send it back: routing
    // your own steppers through another window is a round trip to nowhere, and
    // would not work at all with no viewer open.
    //
    // Gated on `auto`, like the opposite direction, so the tick box has ONE
    // meaning that covers both: the card and the module are the same thing.
    // Unticked restores the manual world, where ↑ and ↓ are the only ways
    // across and each is a deliberate press.
    //
    // Safe against the loop it looks like it should cause. The module may
    // NORMALISE what it is given — applyControlDirectives rewrites every
    // directive it owns — so the text it announces back can differ from what
    // was typed. That announcement runs through autoWrite, which declines to
    // write while the card has focus, so nothing fights the keyboard; the
    // canonical form lands once you click away. And the write it eventually
    // makes dispatches a SYNTHETIC input event, which the isTrusted test below
    // ignores, so it cannot come back round as a fresh edit.
    let handEditTimer = null;
    document.addEventListener('input', (e) => {
      const el = e && e.target;
      if (!el || !el.classList || !el.classList.contains('card-body')) return;
      if (!document.body.classList.contains('player-active')) return;
      // ── Publishing the card: always to the viewer, to the module if coupled ─
    //
    // One implementation, two callers: a hand edit (debounced), and re-ticking
    // `auto` after it has been off. Both mean the same thing — the script is
    // what is true now, make everything else agree with it — so they must not
    // be allowed to drift apart in what they check.
    //
    // A HALF-TYPED SCRIPT IS NOT A SCRIPT. Refuse a card with no directives at
    // all, and refuse one where a directive has lost its VALUE — the state you
    // pass through the instant you delete a digit. The renderer fills a missing
    // or unparseable value from its own hardcoded default
    // (safeParseNumber(directives.symmetry, 8) and friends), which is right for
    // a script arriving cold and wrong for one being edited: it makes the
    // figure jump to the DEFAULT mid-keystroke instead of holding still.
    // Holding the send back IS the fix — the module goes on drawing what it
    // already has, and the finished value arrives a moment later.
    //
    // A PARTIAL number is deliberately allowed: typing 1 on the way to 16 is a
    // real value and should render. Only the valueless state is held.
    // BARE_LEGAL are the directives that correctly carry no value, so they are
    // not mistaken for one that has been deleted.
    const BARE_LEGAL = /^%%bd_(center|hint|chunk)[ \t]*$/;

    function publishCard(reason) {
      const body = getFocusedCardBody();
      if (!body) return;
      const text = getCardText(body);
      if (!text) return;
      if (!/^%%bd_\w+/m.test(text)) {
        console.log('[auto] card has no %%bd_ directives — not sent to the module');
        return;
      }
      if (text.split('\n').some((line) =>
            /^%%bd_\w+[ \t]*$/.test(line) && !BARE_LEGAL.test(line))) {
        console.log('[auto] a directive has no value yet — holding the current figure');
        return;
      }
      // THE VIEWER ALWAYS FOLLOWS THE SCRIPT. Not optional, and not what the
      // tick box is about.
      //
      // 2026-09-18: the box.checked test used to sit at the top of this
      // function, which gated this push as well — so with `auto` off the
      // viewer stopped updating from the script entirely. That was a
      // regression I introduced while factoring the hand-edit path out, and it
      // came from a modelling error worth naming: `auto` governs the
      // CARD-to-MODULE coupling and nothing else. A viewer is a view OF THE
      // SCRIPT; if the script changes, it changes.
      pushScriptToAV(text, false);

      // The module, on the other hand, is coupled only while the box is
      // ticked. Unticked is exactly the request to let the steppers and the
      // script go their own ways.
      const box = document.getElementById('auto-echo-box');
      if (box && box.checked && iframeEl2 && iframeEl2.contentWindow) {
        // ── A COLLAGE IS SPLIT PER SLOT HERE TOO (2026-10-11) ────────────
        // This posted the WHOLE card to #visual-iframe, which for a collage
        // means the visual module reads the music slot's directives as its own
        // — bd_Collage_002 has DroneFrac's `%%bd_angle 90` against Kolam3D's
        // `%%bd_p_angle 124` — while the music module receives nothing. Same
        // fault as Copy Down had, in a second place, which is the shape of
        // every bug in this file's history: one idea written twice.
        const cP = parseCollage(text);
        if (cP) {
          const vP = collageSlot(cP, 'visual');
          const mP = collageSlot(cP, 'music');
          const mfP = document.getElementById('collage-playbar');
          if (vP) {
            try {
              iframeEl2.contentWindow.postMessage(
                { type: 'bd_script_update', script: vP.script }, '*');
            } catch (_) {}
          }
          if (mP && mfP && mfP.contentWindow) {
            try {
              mfP.contentWindow.postMessage(
                { type: 'bd_script_update', script: mP.script }, '*');
            } catch (_) {}
          }
          console.log('[auto] card -> modules per slot (' + reason + '): ' +
            cP.blocks.map((b) => b.kind).join(','));
        } else {
          try {
            iframeEl2.contentWindow.postMessage({ type: 'bd_script_update', script: text }, '*');
            console.log('[auto] card -> module (' + reason + ')');
          } catch (_) {}
        }
      }
    }

    // Re-ticking `auto` makes the STEPPERS follow the script, not the other way
    // round.
    //
    // 2026-09-18. Re-ticking did nothing, so the next announcement from the
    // module wrote the steppers into the card and whatever had been typed while
    // the box was off was quietly lost. Wrong way round: the box says the two
    // are one thing again, and the script is the one that is true — it is the
    // form that can be shared, saved and collaged, and the only one the user
    // has actually been editing.
    //
    // Unticking deliberately does nothing. They diverge from that moment, which
    // is what unticking is for.
    {
      const box = document.getElementById('auto-echo-box');
      if (box) {
        box.addEventListener('change', () => {
          if (box.checked) publishCard('re-ticked');
        });
      }
    }

    // Leaving the card is when it can safely catch up.
    //
    // While the caret is in it the card is deliberately not redrawn, so it can
    // fall behind whatever the steppers have been doing. Without this it would
    // stay behind until the module happened to announce again — immediately if
    // drift is running, but possibly never if it is not, which would look
    // exactly like the sync being broken again.
    document.addEventListener('focusout', (e) => {
      const el = e && e.target;
      if (!el || !el.classList || !el.classList.contains('card-body')) return;
      const box = document.getElementById('auto-echo-box');
      if (!box || !box.checked) return;
      // A frame, so activeElement has settled — during focusout it is still
      // the element being left, and getFocusedCardBody would hand it back.
      requestAnimationFrame(() => {
        if (typeof avLastState !== 'string' || !avLastState) return;
        const body = getFocusedCardBody();
        if (!body || document.activeElement === body) return;
        // THE REPORTED JUMP. avLastState is whatever module last announced,
        // and Fractal announces only on a stepper press — so after editing a
        // Fractal script by hand it still held Kolam's, and leaving the card
        // wrote Kolam's script over the edit. Refuse to hand a card another
        // module's script, here as everywhere else.
        if (!bdSameModule(avLastState, getCardText(body))) {
          console.log('[auto] focusout: not writing a ' + bdModuleOf(avLastState) +
                      ' script into a ' + bdModuleOf(getCardText(body)) + ' card');
          return;
        }
        // Same guard as the auto writer, and for the same reason.
        const outgoing = collagePreservingWrite(getCardText(body), avLastState);
        if (getCardText(body) === outgoing) return;
        setCardText(body, outgoing);
      });
    });

    // A REAL keystroke only. setCardText dispatches a synthetic input event
      // so the rest of BD notices a programmatic write — and every auto-echo
      // goes through it, including drift ones. Without this test each of those
      // would come back round here as a "hand edit", be pushed with
      // fromDrift:false, and sail straight past the clock-driven suppression that
      // keeps a viewer smooth. isTrusted is false on a constructed Event and
      // true on a genuine one, which is exactly the distinction needed.
      if (!e.isTrusted) return;
      if (handEditTimer) clearTimeout(handEditTimer);
      handEditTimer = setTimeout(() => {
        handEditTimer = null;
        publishCard('edit');
      }, 600);
    });

    // 2026-08-09 — BD-level bake/save info dialog. Renders in BD's DOM
    // (not the module iframe) so it can overlay the extend panel and use
    // the full viewport height (button row was being clipped inside the
    // iframe on iPhone). Module posts BD_INFO_DIALOG_REQUEST; we show the
    // dialog and post BD_INFO_DIALOG_RESULT back with {action, dontShowAgain}.
    function showBakeInfoDialogInBD(actionLabel, respond) {
      const existing = document.getElementById('bake-info-modal');
      if (existing) existing.remove();
      const overlay = document.createElement('div');
      overlay.id = 'bake-info-modal';
      overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.85);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;overflow-y:auto;';
      const card = document.createElement('div');
      card.style.cssText = 'background:#1a1a2e;color:#eee;border:1px solid #555;border-radius:6px;padding:16px;max-width:520px;width:100%;max-height:90vh;overflow-y:auto;font-family:sans-serif;font-size:14px;line-height:1.45;box-sizing:border-box;';
      const esc = (s) => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
      card.innerHTML =
        '<div style="font-weight:bold;font-size:16px;margin-bottom:10px;">About ' + esc(actionLabel) + '</div>' +
        '<div style="margin-bottom:10px;">' +
          '<strong>Bake</strong> renders the current fractal music offline into a WAV file and drops it into the audio player at the bottom of the screen — so you can play it back while browsing other nodes. ' +
          '<strong>Save wav</strong> downloads that same WAV file to your device.' +
        '</div>' +
        '<div style="margin-bottom:10px;color:#c9a227;">' +
          'Longer tunes take longer to bake — several seconds is normal.' +
        '</div>' +
        '<div style="margin-bottom:14px;color:#ff8080;">' +
          '<strong>Known limitation — Safari Private Browsing:</strong> Safari 17+ deliberately injects random noise into all Web Audio API output in Private mode as an anti-fingerprinting measure. The bake will sound like noise. Use a regular (non-private) Safari tab, or Chrome/Firefox (private tabs OK there).' +
        '</div>' +
        '<label style="display:flex;align-items:center;gap:8px;margin-bottom:14px;font-size:13px;cursor:pointer;">' +
          '<input type="checkbox" id="bake-info-noshow" style="width:18px;height:18px;"> Don’t show this again this session' +
        '</label>' +
        '<div style="display:flex;gap:10px;justify-content:flex-end;">' +
          '<button id="bake-info-cancel" type="button" style="padding:10px 18px;background:#4a4a4a;color:#eee;border:none;border-radius:4px;font-size:14px;font-family:sans-serif;cursor:pointer;">Cancel</button>' +
          '<button id="bake-info-ok"     type="button" style="padding:10px 18px;background:#4080ff;color:#fff;border:none;border-radius:4px;font-size:14px;font-family:sans-serif;font-weight:bold;cursor:pointer;">Continue</button>' +
        '</div>';
      overlay.appendChild(card);
      document.body.appendChild(overlay);
      const finish = (action) => {
        const dontShowAgain = !!document.getElementById('bake-info-noshow').checked;
        overlay.remove();
        respond({ action, dontShowAgain });
      };
      document.getElementById('bake-info-ok').onclick     = () => finish('continue');
      document.getElementById('bake-info-cancel').onclick = () => finish('cancel');
    }

    window.addEventListener('message', (e) => {
      const d = e && e.data;
      if (!d || d.type !== 'BD_INFO_DIALOG_REQUEST') return;
      const iframeSrc = e.source;
      showBakeInfoDialogInBD(d.actionLabel || 'Bake', (result) => {
        try {
          if (iframeSrc && iframeSrc.postMessage) {
            iframeSrc.postMessage({ type: 'BD_INFO_DIALOG_RESULT', action: result.action, dontShowAgain: result.dontShowAgain }, '*');
          }
        } catch (_) {}
      });
    });

    // Media-module bake-to-mp3 payload → session-track ingestion.
    // Module produces a WAV in-memory via Tone.Offline, ships the raw bytes as
    // an ArrayBuffer through the iframe relay; here we wrap in a Blob, mint a
    // blob URL, and open the bottom-bar player with it selected.
    window.addEventListener('message', (e) => {
      const d = e && e.data;
      if (!d || d.type !== 'BD_MEDIA_BLOB') return;
      console.log('[BD_MEDIA_BLOB] received', {
        label: d.payload && d.payload.label,
        sizeBytes: d.payload && d.payload.sizeBytes,
        audioDataType: d.payload && d.payload.audioData &&
                       (d.payload.audioData.constructor && d.payload.audioData.constructor.name)
      });
      try {
        addSessionTrack(d.payload || {});
      } catch (err) {
        console.error('[BD_MEDIA_BLOB] addSessionTrack threw', err);
      }
    });

    // Media-module Deep Link request. Module has already pushed its live script
    // to the focused card via BD_UPDATE; simulate a click on the action-bar's
    // Copy Link button so the existing URL-build + clipboard flow runs unchanged.
    //
    // 2026-10-23 — NOTHING SENDS THIS ANY MORE. Checked across the repo while
    // retiring the state link: the type survives only in the three wrapper
    // allowlists (M_Music, M_Fractal, M_DroneFrac index.html) and one stale CSS
    // comment in M_Music/music_module.html; no module posts it. So the mechanism
    // LOOKS live in four places and has no sender, and Copy Link's change of
    // meaning reaches no module.
    //
    // Left wired rather than deleted: if a module revives a Deep Link button it
    // would now copy a NODE URL, losing the live score the button existed to
    // share. That is a decision to take then, with the author, not a silent
    // consequence of this change.
    window.addEventListener('message', (e) => {
      const d = e && e.data;
      if (!d || d.type !== 'BD_MODULE_COPY_LINK_REQUEST') return;
      // First, mirror BD_UPDATE semantics — the module's payload.text should
      // land in the focused card so Copy Link picks it up. Guard on payload
      // shape since older modules may omit it.
      if (d.payload && typeof d.payload.text === 'string') {
        const body = getFocusedCardBody();
        if (body) setCardText(body, d.payload.text);
      }
      const copyLinkBtn = document.getElementById('copy-link-btn');
      if (copyLinkBtn) copyLinkBtn.click();
    });

    // BD_UPDATE from a media module — mirror its live script into the focused
    // card. Legacy music_1 semantic (Send Back). Modern modules use
    // bd_script_response, but this keeps drop-in compatibility.
    window.addEventListener('message', (e) => {
      const d = e && e.data;
      if (!d || d.type !== 'BD_UPDATE') return;
      const text = d.payload && d.payload.text;
      if (typeof text !== 'string') return;
      const body = getFocusedCardBody();
      if (!body) return;
      setCardText(body, text);
    });

    // ── External Website URL builder (MM3, 2026-07-12) ────────────────────
    // Assembles the standalone-player URL that both #jump-to-ext-btn and
    // #copy-link-to-ext-btn (in #bd-invite-panel-viewer) point at. Payload:
    //   { script, node_url, name, source_text, title }
    // - name added 2026-07-17: module nodes have names like
    //   "bd_V_Kolam_2"; EV's source-context display prefers name over
    //   source_text so the specific node identity survives the round-trip.
    // - script         = current panel/card text (see 4-tier precedence below)
    // - node_url et al = properties of the currently-visible-in-panel node,
    //   preferred by lastReadNodeId over activeNodeId (a user hitting these
    //   buttons wants a link to whatever they last READ, not to whatever
    //   Family/Cluster they'd double-tap-navigated into).
    // Base URL is the GitHub Pages deployment of the standalone EV
    // repo (github.com/wrcstewart/bd_V_Kolam) — moved from localhost
    // on 2026-07-17. Same file is still served locally at
    // http://<hostname>:8080/bd_V_Kolam/preview.html as a fallback,
    // but the shared Copy Link URL points at the public deployment.

    // JSP encoding lives in module_wire_tables.js — one implementation shared
    // with every standalone, so the two can never disagree on an edge case.
    const buildJspUrl = (baseUrl, script, nodeUrl, moduleId) =>
      (window.BD_JSP ? window.BD_JSP.encode(baseUrl, script, nodeUrl, moduleId) : null);

    function buildExternalWebsiteUrl() {
      let currentNodeUrl = null, currentSourceText = null, currentTitle = null, currentName = null;
      let activeNode = null;
      const readId   = getLastReadNodeId && getLastReadNodeId();
      const activeId = getActiveNodeId   && getActiveNodeId();
      const nodeId   = readId || activeId;
      if (nodeId) {
        const n = cy.getElementById(nodeId);
        if (n && n.length > 0) {
          activeNode = n;
          currentNodeUrl    = n.data('url')         || null;
          currentName       = n.data('name')        || null;
          currentSourceText = n.data('source_text') || null;
          currentTitle      = n.data('title')       || null;
        }
      }

      // Panel text precedence (updated 2026-07-17):
      //   1. Focused local-card textarea — extract only the latest module
      //      script paragraph, not the whole card
      //   2. topLocalCard body — same extraction
      //   3. activeNode.data('text') — raw source of truth (already a
      //      clean module script for module nodes)
      //   4. #default-card-body textContent — last-ditch welcome-message
      // Reason for the extraction on tiers 1+2: cards accumulate
      // paragraphs from every node-tap. Baking the whole card into a
      // deep-link URL was including "text from previous browsing"
      // (unrelated tapped nodes, curator prose, chat). extractLatest
      // ModuleScript pulls just the last %%bd_module paragraph.
      // Use the SAME card getFocusedCardBody targets — the bd_script_response
      // handler writes there via setCardText, so this is the freshest source.
      // Previously this only checked topLocalCard (a textarea), but responses
      // often land in contentEditable DIVs (system/helper cards) — mismatch
      // caused stale DB text to be shipped in the URL after a successful pull.
      let currentPanelText = '';
      const focusedBody = getFocusedCardBody();
      // Same describe format as [Copy Up] above, so the two lines in the log
      // can be compared directly: if View names a different card from the one
      // Copy Up wrote into, that IS the fault, and the log says so.
      console.log('[View] reading from: ' + describeCardBody(focusedBody));
      let cardText = null;
      if (focusedBody) {
        cardText = getCardText(focusedBody);
      }
      const extracted = cardText !== null ? extractLatestModuleScript(cardText) : null;
      if (extracted) {
        currentPanelText = extracted;
      } else if (activeNode) {
        currentPanelText = activeNode.data('text') || '';
      } else {
        const defBody = document.getElementById('default-card-body');
        currentPanelText = defBody ? (defBody.textContent || '') : '';
      }

      const payload = {
        script:      currentPanelText,
        node_url:    currentNodeUrl,           // 'butterflydreaming.org/n/<uuid>' — the
                                               // project's durable UUID-based identity,
                                               // stable across DB reimports (unlike Neo4j
                                               // elementId). See migrate_mm1.js / apply_mm.js.
        name:        currentName,              // e.g. 'bd_V_Kolam_2' — module-node identity
                                               // shown by EV's source-context (2026-07-17).
        source_text: currentSourceText,
        title:       currentTitle
      };
      // Base64 → URL: must percent-encode. Raw base64 contains `+` `/` `=`
      // — all legal in URLs but `+` gets decoded as space by URLSearchParams
      // (application/x-www-form-urlencoded rules), which corrupts the round
      // trip and silently drops the standalone into DEFAULT_SCRIPT.
      // encodeURIComponent turns +→%2B, /→%2F, =→%3D. Kept after the move to
      // #data= — a fragment read raw is safe from the `+ → space` rule, but
      // percent-encoding costs ~5% and survives anything that re-parses the
      // URL as a query. Revisit together with base64url if size ever binds.
      const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
      // v16: module-aware standalone URL. Read the module id from the
      // current script (via %%bd_module directive) and route to the matching
      // standalone. Falls back to bd_V_Kolam if the current text has no
      // module directive — preserves the pre-v16 behaviour for unspecified /
      // legacy cases.
      const moduleId  = parseModuleId(payload.script) || 'bd_V_Kolam';
      const baseUrl   = getStandaloneUrl(moduleId) || getStandaloneUrl('bd_V_Kolam');
      // 2026-09-27 — bd_V_Kolam3D has no deep-link standalone, so a 3D script
      // copied through this button goes to the 2D player, which will draw it
      // WITHOUT the pitch or the camera. The fallback is kept because a dead
      // button is worse than a degraded one, but it is no longer silent: this
      // is the log line that explains a link that came back flat.
      //
      // 2026-09-30 — the module DOES now have a home page that renders it
      // properly, it just cannot be sent a script by URL. Naming it here is
      // the useful half: the script is already on the clipboard route, so a
      // developer who wants the real thing can open the page and paste.
      // OPEN DECISION, deliberately not taken here: whether this button should
      // send a 3D script to the right renderer with the WRONG figure (the page,
      // on its default) or the wrong renderer with an APPROXIMATION of the
      // right figure (today's behaviour). Both are lossy; the choice is the
      // author's, so nothing silently changed.
      if (!getStandaloneUrl(moduleId)) {
        const home = getModulePageUrl(moduleId);
        console.warn('[external link] ' + moduleId + ' has no deep-link standalone; sending to ' +
                     baseUrl + ' — directives it does not know will be ignored' +
                     (home ? ' (its own page, which cannot take a script by URL, is ' + home + ')' : ''));
      }
      // Prefer the compact JSP form where the wire table can express the whole
      // script; buildJspUrl returns null when it cannot, and we fall back.
      const jsp = buildJspUrl(baseUrl, payload.script, payload.node_url, moduleId);
      const url = jsp || `${baseUrl}?data=${encodeURIComponent(encoded)}`;
      if (jsp) console.log('[JSP] link ' + jsp.length + ' chars (envelope would be ' +
                           (baseUrl.length + 6 + encodeURIComponent(encoded).length) + ')');
      return { url, payload };
    }

    // ── Clipboard helpers ──────────────────────────────────────────────
    const copyLinkText = (text) => {
      console.log('External Website URL:', text);
      return navigator.clipboard && navigator.clipboard.writeText
        ? navigator.clipboard.writeText(text)
        : Promise.reject(new Error('clipboard API unavailable'));
    };

    const showFallback = (url) => {
      document.getElementById('copy-link-fallback')?.remove();
      const box = document.createElement('div');
      box.id = 'copy-link-fallback';
      const hint = document.createElement('div');
      hint.className = 'fb-hint';
      hint.textContent = 'Clipboard blocked on plain HTTP — copy manually:';
      const ta = document.createElement('textarea');
      ta.readOnly = true;
      ta.value = url;
      box.appendChild(hint);
      box.appendChild(ta);
      document.body.appendChild(box);
      ta.focus();
      ta.select();
      const dismiss = (ev) => {
        if (ev.target === ta || box.contains(ev.target)) return;
        box.remove();
        document.removeEventListener('mousedown', dismiss, true);
        document.removeEventListener('touchstart', dismiss, true);
      };
      setTimeout(() => {
        document.addEventListener('mousedown', dismiss, true);
        document.addEventListener('touchstart', dismiss, true);
      }, 0);
    };

    // ── Copy-Link update-script gate (2026-07-15) ─────────────────────
    // Mirrors preview.html's dialog. In Player mode, the visual iframe's
    // module may have drifted since the focused card was last synced
    // (Copy Up in BD = ↑ in EV: postMessage bd_script_request →
    // bd_script_response handler at §42.7 writes into the focused card).
    // A button that bakes the focused CARD into an outgoing URL has this
    // problem — stale card means stale share. As of 2026-09-15 that is
    // #copy-link-btn (live) and #copy-link-to-ext-btn (retired but wired).
    // #jump-to-ext-btn is NO LONGER one of them: it opens a viewer that
    // reads the module directly, so the card it would have synced is
    // never consulted. withUpdatePrompt
    // fires the dialog by default, honours the session-scoped
    // updateModePref if the user has ticked "Don't ask again this
    // session", and only fires when body.player-active — normal-node
    // BD-self Copy Links skip the gate entirely (payload is ignored by
    // the receiver anyway,
    // per Op 1).
    // 2026-07-15 (late) — session-scoped preference (in-memory). Was
    // briefly localStorage-backed but that caused "dialog rarely
    // appears" confusion when a stale preference from an earlier
    // session was silently suppressing it. Per-page-load feels right:
    // tick "Don't ask again this session", quiet for the rest of this
    // load; a browser refresh asks again. No diagnostic mystery.
    let updateModePref = 'ask';   // 'ask' | 'update' | 'skip'
    // Best-effort cleanup of the retired localStorage key so users
    // upgrading from the previous version don't carry an invisible
    // preference forward. Silent, one-shot, harmless if absent.
    try { localStorage.removeItem('bd_ev_copylink_updatemode'); } catch {}
    function requestModuleSyncBD(timeoutMs = 500) {
      return new Promise((resolve) => {
        if (!iframeEl2 || !iframeEl2.contentWindow) { resolve(false); return; }
        let done = false;
        function handler(event) {
          const d = event.data;
          if (!d || d.type !== 'bd_script_response') return;
          if (done) return;
          done = true;
          window.removeEventListener('message', handler);
          resolve(true);
        }
        window.addEventListener('message', handler);
        iframeEl2.contentWindow.postMessage({ type: 'bd_script_request' }, '*');
        setTimeout(() => {
          if (done) return;
          done = true;
          window.removeEventListener('message', handler);
          resolve(false);
        }, timeoutMs);
      });
    }
    function withUpdatePrompt(action) {
      // Skip gate entirely if the user isn't in Player mode — the module
      // isn't in play, drift isn't happening, and (for normal nodes) the
      // receiver's Op 1 code ignores payload.script anyway.
      if (!document.body.classList.contains('player-active')) { action(); return; }
      if (updateModePref === 'update') { requestModuleSyncBD().then(() => action()); return; }
      if (updateModePref === 'skip')   { action(); return; }
      const dialog = document.getElementById('update-script-dialog');
      if (!dialog) { action(); return; }
      const yesBtn = document.getElementById('update-script-yes');
      const noBtn  = document.getElementById('update-script-no');
      const cb     = document.getElementById('update-script-remember');
      cb.checked = false;
      dialog.hidden = false;
      function cleanup() {
        yesBtn.onclick = null;
        noBtn.onclick  = null;
        dialog.hidden = true;
      }
      yesBtn.onclick = () => {
        if (cb.checked) updateModePref = 'update';
        cleanup();
        requestModuleSyncBD().then(() => action());
      };
      noBtn.onclick = () => {
        if (cb.checked) updateModePref = 'skip';
        cleanup();
        action();
      };
    }

    // ── Jump → open an Ancillary Viewer (AV) — repurposed 2026-09-14 ───
    //
    // WAS: opened the frozen standalone with the whole payload in the URL.
    // NOW: opens a VIEWER and drives it live over the socket.
    //
    // Why this button and not Copy Link. The two have different physics:
    //
    //   Jump      has a window reference and a live session, so it can mint a
    //             token, open a viewer, and keep pushing as things change.
    //   Copy Link has neither — there is no window to talk to and no session at
    //             the far end — so everything it sends must fit in the URL.
    //             That is what the standalone is for, and Copy Link still goes
    //             there, unchanged.
    //
    // So the standalone is not orphaned: it remains reachable, and remains the
    // right answer for sending someone a node. This button simply stops using
    // the worse of the two mechanisms available to it.
    //
    // Falls back to the old behaviour whenever a viewer cannot be opened —
    // no session, no token, popup blocked. A press must always do SOMETHING.
    // A viewer has sent its state back. Shown rather than logged: BD is about
    // to jump to a node and change the card, and an effect with no stated
    // cause reads as a glitch.
    let syncNoteTimer = null;
    function flashSyncNote() {
      const el = document.getElementById('av-sync-note');
      if (!el) return;
      el.hidden = false;
      if (syncNoteTimer) clearTimeout(syncNoteTimer);
      syncNoteTimer = setTimeout(() => { el.hidden = true; syncNoteTimer = null; }, 2000);
    }
    // NOT a convenience — the way across. The av_return dispatcher is a
    // nesting level out from here, so it cannot see this declaration. I
    // checked the scope with a crude backwards search for an indent-0
    // function header, which reported "both inside init()" and was useless:
    // both ARE inside init, at different depths, and depth is the whole
    // question. Compare indentation, or export deliberately.
    window.bdFlashSyncNote = flashSyncNote;

    // ── "Device": the same viewer, somewhere that is not this machine ────
    //
    // View opens a viewer beside BD and can reach it directly. A phone, a
    // tablet, a headset has no window handle between it and BD, which is the
    // one case the relay exists for.
    //
    // Minted on the press and never in advance: a module token is single-use
    // and lives three minutes, so a code sitting on screen from earlier is a
    // dead link that looks usable. The countdown reads the RELAY's own
    // figure rather than a number copied in here, so the two cannot drift.
    (function wireSendToDevice() {
      const btn   = document.getElementById('send-to-device-btn');
      const dlg   = document.getElementById('device-dialog');
      const urlEl = document.getElementById('device-url');
      const qrEl  = document.getElementById('device-qr');
      const ttlEl = document.getElementById('device-ttl');
      const hint  = document.getElementById('device-hint');
      const copyB = document.getElementById('device-copy');
      const close = document.getElementById('device-close');
      if (!btn || !dlg) return;

      let ttlTimer = null;

      function shut() {
        dlg.hidden = true;
        if (ttlTimer) { clearInterval(ttlTimer); ttlTimer = null; }
        qrEl.classList.remove('on');
        qrEl.width = qrEl.height = 0;
        urlEl.value = '';
      }

      function countdown(ms) {
        const dies = Date.now() + ms;
        if (ttlTimer) clearInterval(ttlTimer);
        const tick = () => {
          const left = Math.max(0, dies - Date.now());
          if (left <= 0) {
            ttlEl.textContent = 'This link has expired — press Device again.';
            ttlEl.classList.add('expired');
            clearInterval(ttlTimer); ttlTimer = null;
            return;
          }
          const mm = Math.floor(left / 60000);
          const ss = Math.floor(left % 60000 / 1000);
          ttlEl.classList.remove('expired');
          ttlEl.textContent = 'Expires in ' + mm + ':' + String(ss).padStart(2, '0') +
                              ' · one device per link.';
        };
        tick();
        ttlTimer = setInterval(tick, 1000);
      }

      // The encoder is 57 KB and most sessions never press this button, so it
      // arrives on the first press and not before. Failing to load is not
      // fatal — the link is on screen and copyable — so it degrades to no QR
      // rather than to an error nobody can act on.
      let qrLoading = null;
      function withQr() {
        if (typeof qrcode === 'function') return Promise.resolve(true);
        if (!qrLoading) qrLoading = new Promise((res) => {
          const el = document.createElement('script');
          el.src = '/qrcode.js';
          el.onload  = () => res(typeof qrcode === 'function');
          el.onerror = () => res(false);
          document.head.appendChild(el);
        });
        return qrLoading;
      }

      function drawQr(text) {
        withQr().then((ok) => {
          if (!ok || urlEl.value !== text) return;     // stale while loading
          let q;
          try { q = qrcode(0, 'M'); q.addData(text); q.make(); }
          catch (err) { console.warn('[AV] qr failed', err); return; }
          const n = q.getModuleCount(), quiet = 4;
          // An INTEGER pixels-per-module, and enough of them: a software
          // decoder reads two happily, a phone camera at an angle on a glossy
          // screen does not.
          const scale = Math.max(3, Math.floor(250 / (n + 2 * quiet)));
          const px = (n + 2 * quiet) * scale;
          qrEl.width = qrEl.height = px;
          qrEl.style.width = qrEl.style.height = px + 'px';
          const g = qrEl.getContext('2d');
          g.fillStyle = '#fff'; g.fillRect(0, 0, px, px);
          g.fillStyle = '#000';
          for (let r = 0; r < n; r++)
            for (let c = 0; c < n; c++)
              if (q.isDark(r, c))
                g.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
          qrEl.classList.add('on');
        });
      }

      // Safari refuses a clipboard write that happens after an await, for the
      // same reason it refuses window.open: the gesture is over by then, and
      // minting a token is a round trip. The documented way round is to hand
      // the clipboard the PROMISE during the gesture and let it resolve when
      // the token lands. Then writeText; then the link on screen with its own
      // button, which is a fresh gesture and always works. Three paths,
      // because a copy that silently does nothing is worse than no button.
      function copyWhenReady(promise) {
        if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
          try {
            return navigator.clipboard.write([new ClipboardItem({
              'text/plain': promise.then((u) => new Blob([u], { type: 'text/plain' }))
            })]).then(() => true, () => false);
          } catch (_) { /* fall through */ }
        }
        return promise.then((u) => (navigator.clipboard && navigator.clipboard.writeText)
          ? navigator.clipboard.writeText(u).then(() => true, () => false)
          : false, () => false);
      }

      const isLoopback = () => {
        const h = location.hostname;
        return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]';
      };

      btn.addEventListener('click', () => {
        // Refused rather than explained afterwards. On localhost the link
        // means THE OTHER DEVICE ITSELF: it would open, find nothing, and look
        // like BD's fault. BD is published at graph.virtualfictions.uk, so
        // this is about which address YOU are using, not whether it is
        // possible.
        if (isLoopback()) {
          alert('You are on localhost, which no other device can reach.\n\n' +
                'Open BD at its public address first, then press Device.');
          return;
        }
        const ws = wsRef.current;
        if (!ws || !ws.connected) { alert('Not connected — try again in a moment.'); return; }

        let hand;
        const urlReady = new Promise((res) => { hand = res; });
        const copying  = copyWhenReady(urlReady);    // claimed INSIDE the gesture

        hint.textContent = 'Minting a link…';
        ttlEl.textContent = '';
        dlg.hidden = false;

        // Through the window handle, NOT directly: requestModuleToken lives
        // inside setupInteractions and this runs inside init(), which are
        // different scopes. That is precisely what bdRequestModuleToken was
        // exposed for, and calling the bare name here would have been a
        // ReferenceError on the first press.
        const mint = window.bdRequestModuleToken;
        if (typeof mint !== 'function') {
          hint.textContent = 'BD is still starting up — try again in a moment.';
          return;
        }
        mint(avLastModuleId || undefined).then((token) => {
          if (!token) { hint.textContent = 'BD would not issue a link. Try again.'; return; }
          // d=1 says "this viewer is on ANOTHER DEVICE", and the viewer
          // needs telling because it cannot work it out. window.opener is not
          // the test: a same-browser viewer loses its opener on a reload, and
          // would then be misread as remote. BD knows which route it used, so
          // BD says so — and it survives a reload, being in the URL.
          //
          // What turns on it: the "← controls" button. It closes this window
          // and raises BD, which is right when BD is behind it in the same
          // browser and meaningless on a phone across the room.
          // m= names the module, because the viewer must load the right
          // renderer BEFORE any script reaches it. Without it every viewer
          // got Kolam, whatever the node was.
          const url = window.location.origin + '/AV/kolam.html?t=' +
                      encodeURIComponent(token) + '&d=1' +
                      (avLastModuleId ? '&m=' + encodeURIComponent(avLastModuleId) : '') +
                      (avNodeId ? '&n=' + encodeURIComponent(avNodeId) : '');
          hand(url);
          urlEl.value = url;
          drawQr(url);
          countdown(3 * 60 * 1000);
          copying.then((ok) => {
            copyB.textContent = ok ? 'copy again' : 'copy link';
            hint.textContent = ok
              ? 'Copied. Scan the code with the other device, or paste the link there.'
              : 'Scan the code with the other device, or press copy link.';
          });
        });
      });

      copyB.addEventListener('click', () => {
        urlEl.focus(); urlEl.select();
        const v = urlEl.value;
        if (!v) return;
        const done = () => { hint.textContent = 'Copied — paste it on the other device.'; };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(v).then(done, () => {
            hint.textContent = 'Select the link and copy it by hand.';
          });
        } else { try { document.execCommand('copy'); done(); } catch (_) {} }
      });

      close.addEventListener('click', shut);
      dlg.addEventListener('click', (e) => { if (e.target === dlg) shut(); });
      // A viewer arriving is the confirmation the hand-off worked, and is
      // worth having when the other device is across the room.
      window.addEventListener('bd-av-viewer-arrived', () => {
        if (!dlg.hidden) { hint.textContent = 'The other device is connected.'; setTimeout(shut, 1200); }
      });
    })();

    // 2026-09-29 — remember which mode View was pressed FROM, so coming back
    // restores it. BD never changes mode while the viewer is open (it is a
    // separate window), but the way back re-opens the node through
    // armFreshOpen, which clears lastAutoPlayerNodeId so the node counts as a
    // fresh landing — and in Create that would raise the module layout. This
    // is a restore, not a decision.
    const jumpToBtn = document.getElementById('jump-to-ext-btn');
    if (jumpToBtn) {
      // Opening the viewer window: the CLICK is the gesture.
      //
      // Safari refuses window.open once the user-gesture chain is broken, and
      // every await breaks it. This has bitten three times in this file (the
      // clipboard write, the token mint, and the dialog's update branch), so
      // the rule is now structural rather than remembered:
      //
      //   EVERYTHING from the click to window.open is SYNCHRONOUS.
      //   The only await happens AFTER the window is already ours.
      //
      // 2026-09-15 — this used to be much harder, because the update dialog
      // had to be answered before the window appeared (a blank window ahead of
      // it is distracting on desktop and fatal on iOS, where Back reaches the
      // dialog but the onward step to the viewer is lost). The reconciliation
      // was that the dialog's own Yes click is also a gesture.
      //
      // The dialog is gone from this path, so none of that applies. It asked
      // "pull the module's live script into the card before baking the URL?",
      // which mattered when the button baked a standalone URL out of the CARD.
      // The viewer does not read the card at all: it asks (av_hello) and
      // answerAVStateRequest replies with the MODULE's live script, so
      // whatever the card holds is overwritten in the viewer regardless. The
      // question had no consequence left to attach to.
      //
      // Removing it removed the only reason this handler was ever async before
      // opening — so the awkward pre-claim/gate machinery went with it.
      function openViewerWindow() {
        // A WINDOW, not a tab: a tab covers BD, and the point of a viewer is to
        // watch it while working BD's controls. The features string is what
        // makes a browser give a window; '_blank' alone gives a tab. Sized to
        // the right-hand side so BD stays usable beside it.
        // No 'noopener' — the handle is needed to navigate and to close.
        try {
          const vw    = Math.max(640, Math.round(screen.availWidth  * 0.55));
          const vh    = Math.max(480, Math.round(screen.availHeight * 0.88));
          const vleft = Math.max(0, screen.availWidth - vw);
          const w = window.open(
            'about:blank', '_blank',
            `popup=yes,width=${vw},height=${vh},left=${vleft},top=0,` +
            'menubar=no,toolbar=no,location=no,status=no,resizable=yes,scrollbars=no'
          );
          if (!w) console.warn('[AV] window.open refused — popups blocked for this site');
          return w;
        } catch (_) { return null; }
      }

      // ══ VIEW — the in-page presentation surface (2026-10-08) ══════════
      // "BD Viewer": the preview's own module at full size, BD's furniture out
      // of the way. The author's framing — one surface, two sizes.
      //
      // It shows the module's OUTPUT and nothing else, and that is the point
      // rather than a style: the Output is what a collage will be given, so if
      // View showed more it would teach the user that more is available to
      // collage than is. View is therefore a REHEARSAL of the collage contract,
      // which is why building it first is worth more than sequencing.
      //
      // Nothing moves in the DOM. Reparenting an <iframe> reloads it — the
      // document is destroyed and rebuilt — which would restart the module,
      // stop the audio and lose the user's setup. #visual-iframe is already a
      // direct child of <body> positioned by CSS, so View is a class.
      function bdViewNode() {
        // The same route buildExternalWebsiteUrl takes, and for the same
        // reason: activeNodeId and lastReadNodeId live in setupInteractions,
        // this code lives in init(), and the two are SIBLING functions — not
        // nested. Reaching for those names directly here would throw on the
        // first click. The accessors exist to cross exactly that gap.
        const id = (typeof getLastReadNodeId === 'function' && getLastReadNodeId()) ||
                   (typeof getActiveNodeId   === 'function' && getActiveNodeId());
        if (!id) return null;
        const n = cy.getElementById(id);
        return (n && n.length > 0) ? n : null;
      }

      // What the text panel is currently showing, so Speak reads the same
      // words that are on screen rather than going back to the node and
      // risking a second idea of what the text is.
      let bdViewProse = '';
      // ── WHAT VIEW BORROWED, SO IT CAN BE GIVEN BACK ───────────────────
      // Set when View renders a collage that came from a CARD (not from a
      // collage NODE, where there is nothing to reinstate — the node is the
      // collage). Read on the way out, by the two halves of the hand-back.
      let bdViewCollageShown = '';
      // Clears the Speak button's lit state when the reading actually ends.
      // Without it the indicator says "speaking" for ever after the last
      // sentence — a small lie, and the kind this file has been bitten by:
      // a readout that stops tracking the thing it names.
      let bdViewSpeakPoll = null;

      // ══ STAGE 3 — THE SEQUENCER (2026-10-13) ══════════════════════════
      // Plan §9.5 step 3. A collage with more than one block of a kind plays
      // through them in script order, each for its own `duration`, and the
      // preamble's `loop` decides whether the kind starts again after the last.
      //
      // IN VIEW ONLY. The preview surface is retired (§4.7) and composing is
      // the page's job, so a sequence that advanced while you were working
      // would be moving the thing you were trying to set.
      //
      // ONE TICKER, not a timer per kind: one thing to clear, and a kind's next
      // advance is a timestamp rather than a pending callback, so a slow frame
      // cannot leave two timers racing.
      //
      // THE KINDS ADVANCE INDEPENDENTLY. "More than one module of the same type
      // present … they will [play] in order" is a statement about a kind, and
      // nothing in it ties the picture's clock to the words'.
      //
      // IT NEVER WRITES TO THE CARD. Advancing is presentation; the card is the
      // document. Posting step 0's script to the module makes the module
      // announce it, and the echo would then merge those values into the LAST
      // block of that module — scrambling the sequence with its own playback.
      // So the echo's card write is suppressed while a sequence is running, and
      // says so once.
      let collageSeqTimer  = null;
      let collageSeqAt     = Object.create(null);   // kind -> ms, when to advance
      let collageSeqHeld   = Object.create(null);   // kind -> logged "holds" once
      let collageSeqWait   = Object.create(null);   // kind -> waiting for the voice
      let collageSeqMin    = Object.create(null);   // kind -> not before this ms
      let collageSeqParsed = null;                  // the collage as it was at entry
      let collageSeqCardText = '';                  // its text, for the preamble

      function collageSeqDuration(blk, kind) {
        const v = collageGetDirective(blk.script, 'duration');
        const n = v != null ? parseFloat(v) : NaN;
        if (isFinite(n) && n > 0) return n;
        // ABSENT MEANS COMPUTED for text, which is why no number is stamped
        // into a text block: a stamped one goes stale the moment the words are
        // edited. 0.5s a word, with a floor so a two-word line is not a blink.
        if (kind === 'text') {
          const words = String(blk.body || '').trim().split(/\s+/).filter(Boolean).length;
          return Math.max(4, 0.5 * words);
        }
        return 30;
      }

      // An EXPLICITLY SET duration, in seconds, or 0 when the block has none.
      // Distinct from collageSeqDuration, which falls back to the computed
      // estimate: only a value someone actually wrote can hold a step open past
      // the end of its reading.
      function collageSeqFloor(blk) {
        const v = collageGetDirective(blk.script, 'duration');
        const n = v != null ? parseFloat(v) : NaN;
        return (isFinite(n) && n > 0) ? n : 0;
      }

      function collageSeqShow(kind, blk) {
        if (kind === 'visual') {
          if (typeof loadCollageVisual === 'function') loadCollageVisual(blk.moduleId, blk.script);
        } else if (kind === 'music') {
          if (typeof loadCollageViewPlayer === 'function') loadCollageViewPlayer(blk.moduleId, blk.script);
        } else if (kind === 'text') {
          const bodyEl = document.getElementById('bd-view-text-body');
          // nodeProse, because collageTextBody deliberately strips NOTHING —
          // that is what lets %%bd_pause survive as far as speech. So the
          // directive has to be removed HERE, at the one place the words are
          // shown, or a reader sees "%%bd_pause 7" in the middle of a
          // meditation. nodeProse is the existing, tested stripper for exactly
          // this, and a text block contains no block forms for it to trip on.
          if (bodyEl) bodyEl.textContent = nodeProse(blk.body || '');
          bdViewProse = blk.body || '';
          // ── SPEAK IT AS IT ARRIVES (author, 2026-10-14) ─────────────────
          // *"If speak is ticked it should commence the read of the text
          // whenever it comes on screen — including of course the second text."*
          // `interrupt` because the previous passage is no longer on screen and
          // a voice reading words that have gone is worse than silence.
          collageSeqWait[kind] = false;
          if (speakEnabled && (blk.body || '').trim()) {
            try {
              speak(blk.body, { interrupt: true });
              // ── AND THE READING BECOMES THE STEP'S LENGTH ───────────────
              // 0.5 s a word is an ESTIMATE, needed only because the real
              // length was unknowable. With the voice running it is knowable,
              // so the step ends when the reading does — which is what "sync"
              // means here. If the speech never started (no voice loaded, audio
              // not unlocked, Speak suppressed) `speechActive()` is already
              // false and the clock keeps its old job.
              if (speechActive()) collageSeqWait[kind] = true;
              else console.log('[collage] Speak is on but no speech started — ' +
                               'the text step keeps its computed duration');
            } catch (e) {
              console.warn('[collage] speaking a text step threw: ' + e.message);
            }
          }
        }
      }

      function collageSeqTick() {
        const C = collageSeqParsed;
        if (!C) return;
        const now = Date.now();
        for (const kind of ['visual', 'music', 'text']) {
          const all = collageSlots(C, kind);
          if (all.length < 2) continue;
          // WAITING FOR THE VOICE, not the clock. collageSeqAt is then a CAP
          // rather than the length: if the reading never ends — a synthesis that
          // stalls, a tab the browser has throttled — the step would otherwise
          // hold for ever with nothing said about it.
          if (collageSeqWait[kind]) {
            const capped  = collageSeqAt[kind] <= now;
            // ── AN EXPLICIT `duration` IS A FLOOR (author, 2026-10-14) ────
            // *"If the duration setting is longer than the read time give
            // preference to the duration."* So a step set to 30 s holds for 30 s
            // even when the reading finishes in ten — the words stay to be
            // looked at. The reading governs only when it is the LONGER of the
            // two, which is the case the computed estimate could never get
            // right. An ABSENT duration sets no floor: the computed value is a
            // worse estimate of the reading than the reading itself, so letting
            // it extend a step would hold the words for no reason.
            const tooSoon = (collageSeqMin[kind] || 0) > now;
            if ((speechActive() || tooSoon) && !capped) continue;
            if (speechActive()) {
              console.log('[collage] ' + kind + ' step overran its speech cap — advancing anyway');
            }
            collageSeqWait[kind] = false;
          } else if (!(collageSeqAt[kind] <= now)) continue;
          const cur = collageStepOf(kind, all.length);
          const blk = all[cur];
          // `loop true` HOLDS this step. The author's rule: *"if loop false and
          // there is more than one module of the same type present then they
          // will [play] in order"*. Said out loud ONCE per kind, because a
          // sequence that silently refuses to advance is indistinguishable from
          // a broken timer — and the visual DEFAULT is `loop true`, so this is
          // the case a first test will meet.
          if (collageGetDirective(blk.script, 'loop') === 'true') {
            if (!collageSeqHeld[kind]) {
              collageSeqHeld[kind] = true;
              console.log('[collage] ' + kind + ' step ' + (cur + 1) + ' of ' + all.length +
                          ' HOLDS — it says %%bd_loop true. Set %%bd_loop false on a block ' +
                          'to let it hand on.');
            }
            collageSeqAt[kind] = now + 2000;        // ask again, cheaply
            continue;
          }
          let nxt = cur + 1;
          if (nxt >= all.length) {
            const wrap = collagePreambleDirective(collageSeqCardText, 'loop');
            if (wrap === 'false') {
              console.log('[collage] ' + kind + ' sequence finished and the collage says ' +
                          '%%bd_loop false — holding the last step');
              collageSeqAt[kind] = Infinity;
              continue;
            }
            nxt = 0;
          }
          collageStepSet(kind, nxt);
          const show = collageSlots(C, kind)[nxt];
          collageSeqShow(kind, show);
          const secs = collageSeqDuration(show, kind);
          // Four times the estimate plus a minute: long enough that a real
          // reading never hits it, short enough that a stall is not for ever.
          const wait = collageSeqWait[kind];
          const floor = collageSeqFloor(show);
          collageSeqAt[kind]  = now + (wait ? (Math.max(secs, floor) * 4 + 60) : secs) * 1000;
          collageSeqMin[kind] = now + (wait ? floor : 0) * 1000;
          console.log('[collage] ' + kind + ' -> step ' + (nxt + 1) + ' of ' + all.length +
                      ' (' + (show.moduleId || 'text') + ', ' +
                      (wait ? ('until the reading ends' + (floor ? ', at least ' + floor + 's' : ''))
                            : secs + 's') + ')');
        }
      }

      // ONE AUTHORITY FOR WHAT IS SHOWN AT THE START, whether or not anything
      // will advance. It used to return early when no kind had two blocks,
      // which meant a single passage was never spoken — and the author's rule
      // is that a passage is read "whenever it comes on screen", not only when
      // it is part of a sequence. So step 1 of every kind is rendered here, and
      // the TICKER is what depends on there being something to advance.
      function collageSeqStart(collageText, C) {
        collageSeqStop();
        if (!C) return;
        collageSeqParsed   = C;
        collageSeqCardText = collageText || '';
        collageSeqHeld     = Object.create(null);
        const now = Date.now();
        let advancing = false;
        for (const kind of ['visual', 'music', 'text']) {
          const all = collageSlots(C, kind);
          if (!all.length) { collageSeqAt[kind] = Infinity; continue; }
          // START AT THE FIRST STEP. The step pointer has been following the
          // block being WORKED on, which is the last; a performance starts at
          // the beginning.
          collageStepSet(kind, 0);
          collageSeqShow(kind, all[0]);
          if (all.length < 2) { collageSeqAt[kind] = Infinity; continue; }
          advancing = true;
          const secs = collageSeqDuration(all[0], kind);
          const wait = collageSeqWait[kind];
          const floor = collageSeqFloor(all[0]);
          collageSeqAt[kind]  = now + (wait ? (Math.max(secs, floor) * 4 + 60) : secs) * 1000;
          collageSeqMin[kind] = now + (wait ? floor : 0) * 1000;
          console.log('[collage] sequence ' + kind + ': ' + all.length + ' steps, step 1 ' +
                      (wait ? ('until the reading ends' + (floor ? ', at least ' + floor + 's' : ''))
                            : 'for ' + secs + 's'));
        }
        if (!advancing) {
          console.log('[collage] no sequence — one block of each kind at most');
          return;
        }
        collageSeqOn    = true;
        collageSeqTimer = setInterval(collageSeqTick, 250);
      }

      function collageSeqStop() {
        collageSeqOn = false;
        if (collageSeqTimer) { clearInterval(collageSeqTimer); collageSeqTimer = null; }
        collageSeqParsed   = null;
        collageSeqCardText = '';
        collageSeqAt       = Object.create(null);
        collageSeqHeld     = Object.create(null);
        collageSeqWait     = Object.create(null);
        collageSeqMin      = Object.create(null);
      }

      function bdViewExit() {
        const body = document.body;
        if (!body.classList.contains('view-active')) return;
        // FIRST, so no tick can fire into a half-dismantled View — and so the
        // echo is released before anything else runs.
        try { collageSeqStop(); } catch (e) { console.warn('[collage] seq stop threw: ' + e.message); }
        // STOP SPEAKING ON THE WAY OUT, by the author's instruction. Leaving a
        // voice reading a page nobody is looking at is the same fault as BD's
        // media bar playing on into the standalone — which needed an explicit
        // stop for exactly this reason (viewer.js:8880).
        try { stopSpeech(); } catch (_) {}
        if (bdViewSpeakPoll) { clearInterval(bdViewSpeakPoll); bdViewSpeakPoll = null; }
        bdViewTitleText = '';
        const sb = document.getElementById('bd-view-speak');
        if (sb) { sb.hidden = true; sb.classList.remove('speaking'); }
        bdViewProse = '';
        const res = document.getElementById('collage-sound-reserve');
        if (res) { res.hidden = true; const sp = res.querySelector('span'); if (sp) sp.textContent = ''; }
        // SILENCED, not merely hidden: its CSS stops matching the moment
        // `collage-music` comes off, and a hidden iframe can go on playing —
        // the same fault as BD's media bar playing into the standalone. And
        // its overlay mode handed back, or returning to the preview leaves a
        // transport that is no longer positioned by anything.
        const mfx = document.getElementById('collage-playbar');
        if (mfx && mfx.contentWindow) {
          try { mfx.contentWindow.postMessage({ type: 'BD_STOP' }, '*'); } catch (_) {}
          try {
            mfx.contentWindow.postMessage({ type: 'bd_ui_config',
              outputOnly: true, hideControls: true, hostChrome: false,
              overlay: true }, '*');
          } catch (_) {}
        }
        body.classList.remove('view-active', 'view-music', 'view-has-module',
                              'collage-active', 'collage-music');
        const bar = document.getElementById('bd-view-bar');
        const tp  = document.getElementById('bd-view-text');
        if (bar) bar.hidden = true;
        if (tp)  tp.hidden  = true;
        const f = document.getElementById('visual-iframe');
        // The collage stamps z-index and pointer-events inline, so it has to
        // take them off again — an inline style outlives every class this
        // function removes, and a stuck `pointer-events: none` on the module
        // iframe would be invisible until someone tried to use a stepper.
        if (f) { f.style.zIndex = ''; f.style.pointerEvents = ''; }
        if (tp) tp.style.zIndex = '';
        if (f && f.contentWindow) {
          // Back to BD's own defaults: its chrome returns, its steppers
          // return. hostScriptPanel is not sent in either direction — BD has
          // never sent it and View does not change that.
          try {
            f.contentWindow.postMessage({ type: 'bd_ui_config',
              outputOnly: false, hideControls: false, hostChrome: true }, '*');
          } catch (_) {}
        }
        // THE CACHED SQUARE IS VIEW'S NOW, and it is much larger than the
        // preview's. Keeping it would let the first preview pass fall back to
        // it the moment a live measurement is not ready — which is how the
        // words came back spilling past both edges of the screen. Dropping it
        // means the fallback is "do not move anything yet" instead of "use a
        // number from a different layout".
        collageLastCanvas = null;
        collageTextProbe  = '';
        collageLastProbe  = '';
        // The module must re-measure its square for the preview's rect, and
        // the nudge is once-per-load, so it has to be re-armed.
        collageNudged = false;

        // ══ VIEW GIVES BACK WHAT IT BORROWED (2026-10-11) ═══════════════
        // A collage View takes over the ONE module frame and points it at the
        // collage's visual slot. Leaving put the classes back and nothing
        // else, so the page returned holding the wrong module: stand on a
        // DroneFrac node, View the collage, press Back, and the preview is the
        // KOLAM with Kolam steppers while the card beside it is the plain
        // DroneFrac script. Reported as *"sort of a double error"*, and it is
        // exactly two: the frame was not handed back, and the collage was not
        // put back on top.
        //
        // Both halves are the same principle — View is a surface that BORROWS
        // the page's state, so every exit has to restore it. Nothing here
        // decides what the state should be; it asks the node and the card, the
        // two things that already know.
        if (bdViewCollageShown) {
          const txt = bdViewCollageShown;
          bdViewCollageShown = '';
          const n = bdViewNode();
          // WHICH BLOCK THE USER IS ABOUT TO WORK ON: the node's own module,
          // since that is what the frame is being handed back to just below.
          // A text node has no module line, and 'text' is the right answer
          // there rather than nothing.
          const centreOn = n ? (parseModuleId(n.data('text') || '') || 'text') : null;
          // 1. The collage is what the user was just working on, so it is the
          //    current script again — and scrolled to the block in question,
          //    whether it had to be reinstated or was already on top.
          try { collageReinstate('back from View', centreOn); }
          catch (e) { console.warn('[collage] reinstate on exit threw: ' + e.message); }
          // 2. The module frame goes back to the NODE's own module, with its
          //    own steppers — which is where v2 says a slot is adjusted. The
          //    collage card then follows those steppers through the echo, which
          //    is the whole point of having put it back on top.
          if (n) {
            try { loadModuleForNode(n.id()); }
            catch (e) { console.warn('[view] handing the frame back threw: ' + e.message); }
          }
          console.log('[view] left a collage — frame handed back to ' +
                      (n ? (parseModuleId(n.data('text') || '') || 'no module') : 'no node') +
                      ', collage ' + txt.length + ' chars back on top');
        }
        bdViewCollageShown = '';
        // positionCyEl stood down while View held the rect; hand it back.
        try { positionCyEl(); } catch (_) {}
        console.log('[view] left');
      }

      function bdViewEnter() {
        const body = document.body;
        if (body.classList.contains('view-active')) return;
        const node     = bdViewNode();
        // ── COLLAGE v2 STEP 2: VIEW FOLLOWS THE CARD ON SCREEN ──────────
        // A v2 collage lives in a CARD, not in a node, so View has to be able
        // to read it from there. The card is consulted ONLY when it holds a
        // collage — the one case where the card is the document and the node is
        // not.
        //
        // AND ONLY WHILE THAT CARD IS THE ONE ON SCREEN (corrected
        // 2026-10-11). The first cut asked `topLocalCard()`, the newest local
        // card in the MODEL, so a collage relegated to History went on
        // answering for ever: wander to a NEW graphic node, press View before
        // pressing Collage, and you got the old collage instead of the node you
        // were standing on. The author found it; it is the same place-versus-
        // model confusion as §4.4a and §4.4b, met a third time.
        //
        // This supersedes the earlier reading of the author's *"a press of the
        // view button could still display it"*: it does, and the press that
        // makes it so is **Collage**, which reinstates the collage as the top
        // card. One rule covers both — VIEW SHOWS WHAT IS ON SCREEN — and the
        // comment this replaces had already stated the reason it should:
        // a View showing something other than the current node is a surprise
        // with nothing on screen to explain it.
        let cardCollage = '';
        try { cardCollage = collageCurrentText(); }
        catch (e) { console.warn('[collage] View could not read the top card: ' + e.message); }
        if (!cardCollage) {
          // SAY WHY, because "View shows the node" and "View failed to find the
          // collage" look identical on screen.
          try {
            const tc = collageTopCard();
            if (tc) console.log('[collage] View: a collage exists but is not the card ' +
                                'on screen — showing the node instead. Press Collage first.');
          } catch (_) {}
        }
        const text     = cardCollage || (node ? (node.data('text') || '') : '');
        bdViewCollageShown = cardCollage || '';
        if (cardCollage) console.log('[collage] View is reading the TOP CARD, not the node');
        const name     = (node && node.data('name')) || '';
        const moduleId = parseModuleId(text);
        const collage  = parseCollage(text);
        const bar      = document.getElementById('bd-view-bar');
        const title    = document.getElementById('bd-view-title');
        const tp       = document.getElementById('bd-view-text');
        const f        = document.getElementById('visual-iframe');

        if (collage) {
          // ══ COLLAGE v1 — the picture behind, the words over it ═════════
          // This is the whole of the first experiment: a visual module at low
          // opacity filling the screen, bright text above it. It needs almost
          // no new layout, because View already stacks #bd-view-text (z-index
          // 2) over #visual-iframe (z-index 1) with a transparent panel — the
          // two were simply never shown at the same time.
          //
          // The figure is dimmed by the MODULE's own `%%bd_opacity`, in its own
          // slot script, NOT by CSS on the iframe. That is the right lever and
          // not merely the convenient one: a module's opacity fades its ink
          // toward its own background, so on BD's near-black ground it recedes;
          // CSS opacity on the iframe would also fade the slot's own black
          // toward the page and buy nothing. See PLANNING_REGISTER.md,
          // "Added 2026-10-08 — text over a 3D graphic".
          body.classList.add('collage-active');
          // A collage SHOWS a module, so the frame is wanted. Set here rather
          // than inferred from `collage-active`, because a collage with no
          // visual slot shows no module either and must not reserve one.
          if (collageSlot(collage, 'visual')) body.classList.add('view-has-module');
          if (collage.version !== 1) {
            console.warn('[collage] script declares version ' + collage.version +
                         ' and this build renders v1 — rendering anyway');
          }

          const live = collageLive(text,
                         node ? explorationByNode.get(node.id()) : null) || collage;
          const vis  = collageSlot(live, 'visual');
          const txtB = collageSlot(live, 'text');

          // ── THE SCRIPT'S ORDER IS THE STACKING ORDER ───────────────────
          // A later block sits on top of an earlier one. That needs no
          // directive, reads the way a document reads, and is already true of
          // what exists: visual-then-text puts the words over the picture.
          // Reverse the two blocks in the script and the kolam draws OVER the
          // text — which is what the figure's own `%%bd_background transparent`
          // is for. Nothing else to learn, and placement still carries no
          // `_p_`.
          const picUnder = !(vis && txtB) || vis.index < txtB.index;
          if (f)  f.style.zIndex  = picUnder ? '10' : '12';
          if (tp) tp.style.zIndex = picUnder ? '12' : '10';
          // When the picture is ON TOP it must not swallow the taps that scroll
          // the text beneath it. Safe to disable outright: in outputOnly the
          // canvas takes no pointer input at all — the module's only handlers
          // are on the stepper buttons, which are hidden.
          if (f) f.style.pointerEvents = picUnder ? '' : 'none';

          if (vis && f) {
            // Clear the inline rect positionCyEl stamped, so the stylesheet
            // can own it — the same reason the single-module branch does.
            f.style.top = f.style.left = f.style.width = f.style.height = '';
            // ── SENT HERE, NOT ONLY ON THE SWAP PATH (fixed 2026-10-08) ─────
            // The first cut sent bd_ui_config only from loadCollageVisual's
            // BD_READY handler, which fires on the SWAP path alone. Every
            // entry after the first takes the FAST path — the module is
            // already loaded — so nothing was sent and the module kept its
            // steppers. Reported as "there are sliders in the view mode which
            // is incorrect", on both platforms, which is exactly the shape of
            // a flag that is sent once and then not again.
            //
            // So it is sent unconditionally here, the way the single-module
            // branch does it, and the BD_READY handler keeps its copy for the
            // swap path where this one would arrive before the module exists.
            // Sending it twice is harmless; sending it never is not.
            //
            // All three flags, by RULE 3's receivers-first discipline: a module
            // that has not been taught outputOnly still degrades to "controls
            // hidden, no chrome".
            try {
              f.contentWindow.postMessage({ type: 'bd_ui_config',
                outputOnly: true, hideControls: true, hostChrome: false }, '*');
            } catch (_) {}
            if (typeof loadCollageVisual === 'function') {
              loadCollageVisual(vis.moduleId, vis.script);
            }
            // ── GEOMETRY PROBE ─────────────────────────────────────────────
            // On iOS the picture appeared as a small frame instead of filling
            // the screen, and nothing in the stylesheet explains it from here.
            // Two frames' delay so the load and the first layout pass are done.
            requestAnimationFrame(() => setTimeout(() => {
              try {
                const cs = getComputedStyle(f);
                const r  = f.getBoundingClientRect();
                console.log('[collage] iframe rect ' + Math.round(r.width) + 'x' +
                  Math.round(r.height) + ' at ' + Math.round(r.left) + ',' +
                  Math.round(r.top) + ' | position=' + cs.position +
                  ' top=' + cs.top + ' bottom=' + cs.bottom +
                  ' w=' + cs.width + ' h=' + cs.height +
                  ' display=' + cs.display +
                  ' | body.class=' + document.body.className +
                  ' | dvh supported=' + CSS.supports('height', '100dvh'));
              } catch (_) {}
            }, 120));
          } else {
            console.warn('[collage] no visual slot — text will sit on the ground colour');
          }

          const txt    = txtB;
          const bodyEl = document.getElementById('bd-view-text-body');
          const refEl  = document.getElementById('bd-view-text-ref');
          // nodeProse, because collageTextBody deliberately strips NOTHING —
          // that is what lets %%bd_pause survive as far as speech. So the
          // directive has to be removed HERE, at the one place the words are
          // shown, or a reader sees "%%bd_pause 7" in the middle of a
          // meditation. nodeProse is the existing, tested stripper for exactly
          // this, and a text block contains no block forms for it to trip on.
          if (bodyEl) bodyEl.textContent = nodeProse((txt && txt.body) || '');
          // NO reference line over a picture. It exists so a reader can tell
          // which node they are looking at while browsing; in a collage it is
          // a monospace address sitting on the artwork.
          if (refEl) refEl.textContent = '';
          if (tp) tp.hidden = !(txt && txt.body);
          bdViewProse = (txt && txt.body) || '';

          // THE MUSIC SLOT IS RESERVED, NOT RENDERED. Reserving it now is what
          // keeps the picture's proportions honest while the player is built:
          // the text column already sits clear of the strip, so adding the
          // player later changes no layout that has been looked at and
          // approved. There is only ONE #visual-iframe, so a second module
          // needs a second frame — that is the next step, not a missing line.
          const mus = collageSlot(live, 'music');
          if (mus) {
            // The class comes FIRST: --bd-collage-side subtracts
            // --bd-collage-music, so the square has to be told to shrink
            // before anything appears in the space it gives up.
            body.classList.add('collage-music');
            // ── THE PREVIEW'S GEOMETRY MUST COME OFF FIRST ──────────────
            // The same frame serves both surfaces. In the preview it is a
            // full-size overlay with an inline rect and a clip-path; in View
            // it is a 110px strip from the stylesheet. An inline style beats
            // the stylesheet, and positionCyEl — the only writer that would
            // remove them — stands down in View, so nothing else ever would.
            const mf = document.getElementById('collage-playbar');
            if (mf) {
              mf.style.top = mf.style.left = mf.style.width = mf.style.height = '';
              mf.style.clipPath = '';
              mf.style.zIndex = '';
            }
            if (typeof loadCollageViewPlayer === 'function') {
              loadCollageViewPlayer(mus.moduleId, mus.script);
              const res = document.getElementById('collage-sound-reserve');
              if (res) res.hidden = true;
              console.log('[collage] View player ' + mus.moduleId +
                          ' — 110px strip, square shrinks by that much');
            } else {
              const res = document.getElementById('collage-sound-reserve');
              if (res) {
                const sp = res.querySelector('span');
                if (sp) sp.textContent = mus.moduleId + ' — reserved';
                res.hidden = false;
              }
            }
          }

          const sb = document.getElementById('bd-view-speak');
          if (sb) sb.hidden = !bdViewProse;
          syncViewSpeakBtn();   // the word from the REAL speech state on entry — Speak unless reading is running
          console.log('[collage] v' + collage.version + ' — ' +
            collage.blocks.map((bl) => bl.kind + ':' + bl.moduleId).join(', '));
          // STARTED LAST, after every slot is loaded and the layout is settled:
          // its first act is to show step 1 of each kind, which would otherwise
          // race the one-off loading above.
          try { collageSeqStart(text, live); }
          catch (e) { console.warn('[collage] sequencer failed to start: ' + e.message); }
        } else if (moduleId && f) {
          // ── VIEW ALWAYS SHOWS THE GRAPHIC (author, 2026-10-20) ─────────
          // The test used to be `moduleId && f && f.src`, and `f.src` was
          // doing duty for "a module is available" when it really means "a
          // module has already been loaded at some point". Entering Create
          // mode calls loadModuleForNode, which sets the src, and it persists
          // — so View showed the PROSE in a fresh Browse session and the
          // GRAPHIC in Browse re-entered after Create. Reported as *"the
          // effect of View in browse mode is variable"*, and nobody chose it:
          // it is the iframe's loaded state leaking into a presentation
          // decision.
          //
          // The rule is now deterministic — VIEW SHOWS THE RICHEST THING THE
          // NODE HAS: the graphic where its script names a module, the prose
          // otherwise — and Back returns to the card either way. The author's
          // reasoning for preferring the graphic, which is the part worth
          // keeping: in Browse the text is ALREADY on screen, so View-of-text
          // is a bigger copy of what you can see, where View-of-graphic is the
          // only way to see the figure in Browse at all.
          //
          // WHAT THIS GIVES UP, decided rather than overlooked: a module
          // node's prose is no longer readable full-screen, and no longer read
          // aloud. The author: *"I don't think hearing the module prose is
          // very important as it has little artistic value — if we need
          // artistic it can go in collage. Thus the content will be technical
          // and that's suitable for reading."* A plain text node keeps both.
          //
          // AND BADLY SIGHTED USERS ARE NOT SERVED BY THIS, which the author
          // named rather than let pass: BD leans on seeing where a thing is.
          // Some degree of auto-navigation is the eventual answer and is not
          // this change.
          // ── THE TEST IS THE NODE, NOT THE MODULE ──────────────────────
          // 2026-10-20, reported within the hour of the change above: "View
          // Kolam3D_002 correct. Back to Kolam3D_001. View still shows the
          // 002" — and symmetrically the other way round.
          //
          // The guard was `currentModuleId !== moduleId`, which asks whether
          // the right MODULE is loaded. Both of those nodes are
          // bd_V_Kolam3D, so it never fired and the iframe kept whichever
          // SCRIPT it already had. Two nodes sharing one module need the
          // script pushed, not the module loaded — and a test on the module
          // cannot tell them apart. `avNodeId` is the variable that records
          // which NODE the module is showing, and it is declared saying so.
          //
          // loadModuleForNode is safe to call whenever the node differs: it
          // merges any recorded exploration onto the saved script rather than
          // discarding it, and sets avNodeId itself. Same node already
          // showing → no call, so a live exploration is never snapped back.
          if (node && avNodeId !== node.id()) {
            // The cost is a short delay and an empty frame when the module has
            // to be fetched, where it used to be instant — accepted, because
            // the alternative is the variable behaviour this replaces. The
            // fast path, which is this case, is a postMessage. onReady
            // re-sends the outputOnly flags when a real load was needed.
            console.log('[view] module is showing ' + (avNodeId || 'nothing') +
                        ', not ' + node.id() + ' — loading this node for View');
            try { loadModuleForNode(node.id()); }
            catch (e) { console.warn('[view] could not load the module: ' + e.message); }
          }
          // Clear the inline rect positionCyEl stamped, so the stylesheet can
          // own it. See the note at the top of positionCyEl.
          f.style.top = f.style.left = f.style.width = f.style.height = '';
          // A musical Output is a shallow strip at the foot — which is where a
          // collage will put it, so View shows it where it will live.
          body.classList.add('view-has-module');
          if (getModuleKind(moduleId) === 'music') body.classList.add('view-music');
          // ALL THREE, not just outputOnly, and the reason is RULE 3's
          // receivers-first discipline. outputOnly IMPLIES the other two
          // inside a module that knows it — but a module that has not been
          // taught the flag yet would show its FULL interface in View, which
          // is the silent failure this project keeps meeting. Sending the
          // stronger set means such a module degrades to "controls hidden, no
          // chrome": not the Output, but not broken either. Every one of the
          // three is a true statement about what BD is doing here.
          tellModuleOutputOnly(f);
          if (tp) tp.hidden = true;
          // No Speak over a module: a music one has its own sound and a visual
          // one has no text to read.
          const sb = document.getElementById('bd-view-speak');
          if (sb) { sb.hidden = true; sb.classList.remove('speaking'); }
        } else {
          // No module: present the node's PROSE — the same strip Browse uses,
          // so View is Browse at size rather than a second idea of what the
          // text of a node is. Formatting arrives after the merge button, so
          // there is deliberately none here.
          const bodyEl = document.getElementById('bd-view-text-body');
          const refEl  = document.getElementById('bd-view-text-ref');
          if (bodyEl) bodyEl.textContent = nodeProse(text) || name || '(this node has no text)';
          // Dim grey, for keeping track of WHICH node this was so the
          // collage's Merge can name it later. Not for reading.
          if (refEl) refEl.textContent =
            [name, node && node.data('url')].filter(Boolean).join('   ·   ');
          if (tp) tp.hidden = false;
          bdViewProse = (bodyEl && bodyEl.textContent) || '';
          const sb = document.getElementById('bd-view-speak');
          if (sb) sb.hidden = !bdViewProse;
          syncViewSpeakBtn();   // the word from the REAL speech state on entry — Speak unless reading is running
          // ── READ IT, IF SPEAK IS TICKED (author, 2026-10-14) ───────────
          // For consistency with a collage's text, which now reads itself as it
          // comes on screen: *"yes it should for consistency work that way for
          // plain text in View."* Speak being ticked is also where the voice
          // download was consented to, so there is nothing to ask here.
          //
          // The Speak BUTTON stays, as the way to hear it again.
          if (speakEnabled && bdViewProse.trim()) {
            try {
              speak(bdViewProse, { interrupt: true });
              if (!speechActive()) {
                console.log('[view] Speak is on but no speech started — ' +
                            'audio may not be unlocked yet');
              }
            } catch (e) { console.warn('[view] speaking the node threw: ' + e.message); }
          }
        }
        // ── NO TITLE OVER A COLLAGE (author, 2026-10-14) ────────────────
        // *"There is no point in having the one module node title in the top
        // line of Viewer. Better none at all as there may be too many to
        // accommodate."* Right on both counts: the name shown was whichever
        // node you happened to be standing on, which is not what the collage
        // IS, and a collage can name more modules than a single line can hold.
        //
        // The element stays, and must: it doubles as the speech status line
        // ("preparing…", the first-use download progress), which is the only
        // place that can report in View. With `bdViewTitleText` empty, a message
        // still shows and the line simply returns to blank when it clears.
        bdViewTitleText = collage ? '' : (name || moduleId || '');
        if (title) title.textContent = bdViewTitleText;

        // ── HOW TO REACH THE CONTROLS, FROM BROWSE ONLY (2026-10-20) ────
        // In Create the Back button lands on the card with the steppers
        // already there, so the hint would be noise — the author's call, and
        // right: guidance that is sometimes unnecessary is guidance people
        // stop reading.
        //
        // "Back, THEN Create", not "Back | Create". The pipe reads as a
        // choice and this is a sequence. And "Create" without "press",
        // because it is a RADIO in a pair with Browse, not a button — a
        // reader sent hunting for a Create button will not find one.
        const hint = document.getElementById('bd-view-hint');
        if (hint) {
          const fromBrowse = !document.body.classList.contains('edit-active') &&
                             !document.body.classList.contains('player-active');
          // AND ONLY WHERE THERE IS SOMETHING TO CONTROL (2026-10-26). Text
          // nodes became View-able from Browse in the same change; a plain
          // passage has no steppers, so "To control: Back, then Create" would
          // send its reader to look for controls that do not exist. `moduleId`
          // is the test because it is what decides whether View shows a module
          // at all, a few lines above.
          const show = fromBrowse && !!moduleId;
          hint.textContent = show ? 'To control: Back, then Create' : '';
          hint.hidden = !show;
        }
        if (bar) bar.hidden = false;
        body.classList.add('view-active');
        console.log('[view] entered — ' +
          (moduleId ? moduleId + ' (' + (getModuleKind(moduleId) || 'visual') + ')' : 'text') +
          (name ? ' — ' + name : ''));
      }

      // ══ COLLAGE v2 STEP 3 — THE BUTTON'S LABEL, AND NOTHING ELSE YET ══
      // Inert on purpose: this step proves the type lookup and the three-state
      // machine with no behaviour to go wrong. Pressing it says so in the log
      // and does nothing. Plan: CollageV2Plan_2026-10-11.md §6.3, §7.2 step 3.
      //
      // The three states exist because one press does one of three things, and
      // a button that does not say which is a button you have to press to find
      // out.
      // ── WHERE THE COLLAGE CARD IS, NOT JUST WHETHER ONE EXISTS ────────
      // `topLocalCard()` answers "the newest local card in the MODEL". The
      // user's "top card" is a PLACE: the first card in the Current pane. The
      // two agree until a card is relegated to History, and that divergence is
      // the whole of this round's fault — the collage went on being updated
      // perfectly correctly where it lay, several screens down in History, so
      // the syncing it exists to show could not be watched.
      //
      // So this reports BOTH: the newest collage card wherever it lies, and
      // whether it is the one on screen. The press uses the text from either
      // and writes to a NEW top card when the old one has been relegated.
      function collageTopCard() {
        try {
          // ── THE CARD ON SCREEN IS ASKED FIRST (2026-10-13) ──────────────
          // Not merely a tidier order. ↓ writes a SNAPSHOT of the top card
          // straight into History, and `cards.push` makes that snapshot the
          // newest local card in the model — so asking `topLocalCard()` first
          // would answer with the snapshot while the live collage sat in
          // Current, and an edit made after the snapshot would be read back
          // stale. Asking the screen first cannot go wrong that way round.
          const first = currentStackEl && currentStackEl.querySelector('.card');
          const fb    = first && first.querySelector('.card-body');
          if (fb && typeof getCardText === 'function') {
            const t = getCardText(fb) || '';
            if (parseCollage(t)) return { body: fb, text: t, onTop: true };
          }
          const topC = (typeof topLocalCard === 'function') ? topLocalCard() : null;
          if (!topC || !topC.body) return null;
          const txt = (typeof getCardText === 'function') ? (getCardText(topC.body) || '') : '';
          if (!parseCollage(txt)) return null;
          return { body: topC.body, text: txt, onTop: false };
        } catch (e) {
          console.warn('[collage] collageTopCard threw: ' + e.message);
          return null;
        }
      }
      // The collage the user can actually see, '' when there is none there.
      function collageCurrentText() {
        const t = collageTopCard();
        return (t && t.onTop) ? t.text : '';
      }
      // ── CENTRE THE BLOCK BEING WORKED ON (2026-10-11) ──────────────────
      // The author's request: the collage should scroll so the module currently
      // being worked on is in the middle, "not forgetting when returning from
      // View". The TEXTAREA scrolls — the panes are left alone, by the author's
      // correction — which is right anyway: a local card body is a fixed-height
      // textarea (min-height 8.5em, resize:none) with its own overflow, so it
      // is already the scroll container.
      //
      // MEASURED, NOT COMPUTED. Multiplying a line count by a line height is
      // wrong the moment a line wraps, and in a collage the text block wraps
      // constantly. A hidden mirror with the same content width, font metrics
      // and wrapping gives the real pixel offset.
      //
      // NOT `setSelectionRange`/`focus`, which is the obvious way to scroll a
      // textarea to a position and would steal the caret and raise the iOS
      // keyboard. Nothing here touches focus.
      function collageCentreBlock(body, moduleId) {
        if (!body || body.tagName !== 'TEXTAREA' || !moduleId) return false;
        // Never under a live caret: a redraw that moves the view while someone
        // is typing in it is the same fault autoWrite refuses for the same
        // reason.
        if (document.activeElement === body) {
          console.log('[collage] centring skipped — the caret is in the card');
          return false;
        }
        const text = body.value || '';
        if (!parseCollage(text)) return false;
        const lines = text.split('\n');
        const esc = String(moduleId).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re  = new RegExp('^%%bd_module[ \t]+' + esc + '[ \t]*$');
        let at = -1;
        for (let i = 0; i < lines.length; i++) { if (re.test(lines[i])) { at = i; break; } }
        if (at < 0) { console.log('[collage] centring: no ' + moduleId + ' block'); return false; }
        let end = lines.length;
        for (let i = at + 1; i < lines.length; i++) {
          if (/^%%bd_module[ \t]/.test(lines[i])) { end = i; break; }
        }

        const cs   = getComputedStyle(body);
        const padT = parseFloat(cs.paddingTop) || 0;
        const inner = body.clientWidth - (parseFloat(cs.paddingLeft) || 0)
                                       - (parseFloat(cs.paddingRight) || 0);
        if (!(inner > 0)) return false;              // not laid out yet
        const mirror = document.createElement('div');
        const st = mirror.style;
        st.position = 'absolute'; st.visibility = 'hidden';
        st.left = '-9999px'; st.top = '0'; st.height = 'auto';
        st.width = inner + 'px';
        st.padding = '0'; st.border = '0'; st.boxSizing = 'content-box';
        st.whiteSpace = 'pre-wrap';
        ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight',
         'letterSpacing', 'wordSpacing', 'textTransform', 'textIndent',
         'tabSize', 'overflowWrap', 'wordBreak'].forEach((k) => { st[k] = cs[k]; });
        document.body.appendChild(mirror);
        let top = 0, blockH = 0, one = 0;
        try {
          const h = (str) => { mirror.textContent = str; return mirror.getBoundingClientRect().height; };
          // A ZERO-WIDTH SPACE ON THE TARGET LINE, then one line taken off.
          // A trailing newline's empty line box is not rendered identically
          // across engines, so measuring "everything above" directly is not
          // dependable; measuring "everything above plus one real line" is, and
          // the line's own height is measured too rather than parsed out of
          // `line-height`, which can be the keyword `normal`.
          one    = h('\u200b');
          top    = (at === 0) ? 0
                 : (h(lines.slice(0, at).concat(['\u200b']).join('\n')) - one);
          blockH = h(lines.slice(at, end).join('\n'));
        } finally {
          try { document.body.removeChild(mirror); } catch (_) {}
        }

        const view = body.clientHeight;
        const max  = Math.max(0, body.scrollHeight - view);
        // ── TWO AND A HALF LINES DOWN, NOT CENTRED (author, 2026-10-11) ──
        // *"Please centre the text so that the top line of the relevant module
        // is approximately two or three lines below the top — this will enable
        // the user to see where in the whole script the module script fits."*
        //
        // Better than centring on both counts. Centring a SHORT block put it in
        // the middle of the window with nothing useful either side, and a block
        // taller than the window could not be centred at all and needed its own
        // case — which this rule removes, because a header two and a half lines
        // down is visible whatever the block's height. What the lead buys is
        // CONTEXT: the tail of the block above, so the position in the whole
        // script is legible rather than having to be remembered.
        const LEAD_LINES = 2.5;
        let want = padT + top - (LEAD_LINES * one);
        want = Math.max(0, Math.min(max, Math.round(want)));
        body.scrollTop = want;
        console.log('[collage] scrolled to ' + moduleId + ' — block top ' + Math.round(top) +
                    'px, ' + Math.round(blockH) + 'px tall, window ' + view +
                    'px, lead ' + Math.round(LEAD_LINES * one) +
                    'px, scrollTop ' + want + ' of ' + Math.round(max));
        return true;
      }

      // Put the collage back where it can be seen and worked on. It writes a
      // NEW top card only when the collage has been relegated, leaving the
      // relegated copy as the snapshot it became; and either way it centres the
      // block named by `centreOn`, so "reinstated" and "already there" look the
      // same to the eye. Two callers — the button's press and the way out of
      // View — and they must not be allowed to differ on what it means.
      function collageReinstate(reason, centreOn) {
        const t   = collageTopCard();
        const txt = (t && t.text) || collageRemembered;
        if (!txt) return false;
        let body = (t && t.onTop) ? t.body : null;
        let made = false;
        if (!body) {
          const card = createCard({ kind: 'local' });
          body = card && card.body;
          if (!body) { console.warn('[collage] reinstate: no card to write into'); return false; }
          setCardText(body, txt);
          collageRemembered = txt;
          if (currentStackEl) currentStackEl.scrollTop = 0;
          made = true;
          console.log('[collage] reinstated as the top card — ' + reason);
          try { refreshCollageBtn(); }
          catch (e) { console.warn('[collage] refresh threw after reinstate: ' + e.message); }
        }
        if (centreOn) collageCentreSoon(body, centreOn);
        return made;
      }

      // ══ A PASTED SCRIPT IS AN INSTRUCTION TO MAKE A COLLAGE ══════════
      // Plan §8. The question it answers: what should happen when a pasted
      // module is incompatible with the node you are standing on? A collage is
      // the one document in BD that is ALLOWED to name a module the current
      // node does not have, so the question dissolves instead of needing an
      // answer. The module frame stays the node's; the paste becomes a slot.
      //
      // THE `paste` EVENT, NOT `input`. A script typed by hand would otherwise
      // be rewritten under the keyboard the moment the module id became
      // resolvable, mid-word. A paste is one act with one intention; typing is
      // a hundred acts, and only the last of them is a script.
      function collageFromPaste(body, incoming, before) {
        if (!body) return;
        // ── WHERE THE TEXT COMES FROM DEPENDS ON THE BODY ─────────────────
        // Not a detail. A local card is a <textarea>: a paste there keeps its
        // newlines, and it may be one block among several already in the card,
        // so the CARD is the source. A node's reading card is a contenteditable
        // div built from .chunk-text elements, and a browser paste into it
        // arrives as <div>/<br> markup that getCardText cannot read back — the
        // first attempt produced `bd_V_Kolam3D%%bd_p_symmetry`, a module id with
        // the next line welded onto it, which is exactly what the log reported.
        // So for a built card the CLIPBOARD is the source and the card is never
        // read at all.
        const editable = body.tagName === 'TEXTAREA';
        const cardText = editable ? (getCardText(body) || '') : (incoming || '');

        // AND A BUILT CARD IS NOT WHERE A COLLAGE GOES. Writing one into the
        // node's reading card would overwrite the node's own text with the
        // user's document and leave readChunkBody nothing to read back, so the
        // collage goes to a new local card — which is where §4.4a says a
        // collage belongs anyway, and the reading card is left as it was.
        let dest = editable ? body : null;
        const madeCard = !dest;
        if (!dest) {
          const card = createCard({ kind: 'local' });
          dest = card && card.body;
          if (!dest) { console.warn('[paste] no card to write the collage into'); return; }
          if (currentStackEl) currentStackEl.scrollTop = 0;
        }

        // ── A MODULE PASTED INTO AN EXISTING COLLAGE IS A SLOT FOR IT ───
        // (2026-10-13.) The obvious thing to try, and before this it did
        // nothing visible: the card already held `%%bd_collage 1`, so the adopt
        // branch below claimed it and the pasted module was left lying in the
        // text as an unordered extra block. A paste is an instruction (§8), and
        // the instruction into a collage that already exists is "put this
        // module in it" — which is `collageAddOrReplace`, so it replaces a slot
        // of the same kind IN PLACE and lands in canonical order.
        //
        // Merged into `before`, the collage as it stood when the paste began.
        // The card now holds both and cannot be the base.
        const baseCollage = editable ? parseCollage(before || '') : null;
        if (baseCollage && !parseCollage(incoming || '')) {
          const add = extractFirstModuleScript(incoming || '');
          if (add) {
            let slotText = add.script;
            if (add.kind === 'visual') {
              slotText = collageSetDirective(slotText, 'opacity', COLLAGE_GRAPHIC_OPACITY);
            }
            const sameB  = collageSlots(baseCollage, add.kind);
            const prevB  = sameB.length ? sameB[sameB.length - 1] : null;
            const merged = collageLastStepHolds(collageAddOrReplace(before, {
              kind: add.kind,
              text: collageStampTimeline(slotText, add.kind, prevB && prevB.script)
            }));
            setCardText(body, merged);
            collageRemembered = merged;
            if (merged === before) {
              console.log('[paste] nothing added — that exact ' + add.kind +
                          ' block is already the last of its kind');
              return;
            }
            const mergedC = parseCollage(merged) || { blocks: [] };
            const mineP = (mergedC.blocks || []).filter((b) => b.kind === add.kind);
            if (mineP.length) collageStepSet(add.kind, mineP.length - 1);
            console.log('[paste] ' + add.moduleId + ' added as ' + add.kind + ' ' +
                        mineP.length + ' of its kind — slots now ' +
                        (mergedC.blocks || []).map((b) => b.kind).join(','));
            try { refreshCollageBtn(); }
            catch (e) { console.warn('[paste] refresh threw: ' + e.message); }
            collageCentreSoon(body, add.moduleId);
            return;
          }
          console.log('[paste] the card is a collage but the pasted text has no ' +
                      'properly parsed module — left as it arrived');
        }

        // Already a collage: ADOPT it, rewrite nothing. A collage pasted from
        // elsewhere is the finished article, and the only thing it needs is for
        // the rest of the machinery to know it is here.
        if (parseCollage(cardText)) {
          if (madeCard) setCardText(dest, cardText);
          collageRemembered = cardText;
          collageStepReset();                 // someone else's arrangement

          const c = parseCollage(cardText);
          console.log('[paste] adopted a pasted collage — slots ' +
                      c.blocks.map((b) => b.kind).join(',') +
                      (madeCard ? ' (into a new card)' : ' (in place)'));
          try { refreshCollageBtn(); }
          catch (e) { console.warn('[paste] refresh threw: ' + e.message); }
          const v = collageSlot(c, 'visual') || collageSlot(c, 'music');
          if (v) collageCentreSoon(dest, v.moduleId);
          return;
        }

        const first = extractFirstModuleScript(cardText);
        if (!first) {
          console.log('[paste] no properly parsed module in ' + cardText.length +
                      ' chars — left as text');
          return;
        }

        // ── DIMMED HERE TOO, AND IT MATTERS MORE HERE (§4.4e) ───────────
        // The same reason as the Collage button: a figure at full opacity
        // swamps the words over it. More necessary on this path, not less —
        // the pasted module is NOT on screen, so there is no stepper to reach
        // for, and an undimmed paste would give an unreadable View whose only
        // remedy is editing the script by hand. Nothing is pushed to a module
        // because there is no module of this slot loaded; there is therefore
        // also nothing announcing over it.
        let slotText = first.script;
        if (first.kind === 'visual') {
          const dimmed = collageSetDirective(slotText, 'opacity', COLLAGE_GRAPHIC_OPACITY);
          if (dimmed !== slotText) {
            slotText = dimmed;
            console.log('[paste] graphic opacity set to ' + COLLAGE_GRAPHIC_OPACITY +
                        ' in the pasted slot (no module of it is loaded to push to)');
          }
        }
        collageStepReset();                   // a new arrangement
        let next = collageAddOrReplace(COLLAGE_PREAMBLE,
                      { kind: first.kind,
                        text: collageStampTimeline(slotText, first.kind, null) });
        // ── THE NODE'S PROSE IS FOLDED IN (author, 2026-10-11) ──────────
        // *"I think it should fold it in — after all it can always be
        // replaced."* Which is the argument entire: a slot is one press from
        // being replaced, so presuming is cheap, and leaving it out costs a
        // press every single time. Skipped when the node has no prose — a
        // module node's text may be directives and nothing else.
        // ── THE WORDS ARE THE CARD'S OWN FIRST, THE NODE'S SECOND ───────
        // The author typed "This is my own text" into a new card, pasted a
        // Kolam script under it, and got the NODE's passage in the text slot.
        // Wrong, and obviously so once seen: words typed into this card a
        // moment ago are a deliberate act, and the node's prose is only a
        // sensible DEFAULT for a card that has none of its own.
        //
        // nodeProse reads both, and it is the right reader for the card too:
        // it strips %%bd_ lines and bracket-block bodies, so what it returns
        // from the card is exactly the prose extractFirstModuleScript ignored.
        const cardProse = (nodeProse(cardText) || '').trim();
        const n = bdViewNode();
        const nodeOwn   = n ? (nodeProse(n.data('text') || '') || '').trim() : '';
        const prose     = cardProse || nodeOwn;
        const proseFrom = cardProse ? "the card's own words"
                                    : (nodeOwn ? "the node's prose" : 'nowhere');
        if (prose) {
          next = collageAddOrReplace(next, {
            kind: 'text',
            text: collageStampTimeline(
                    '%%bd_module text\n%%bd_text [\n' + prose + '\n%%bd_]', 'text', null)
          });
        }
        setCardText(dest, next);
        collageRemembered = next;
        console.log('[paste] ' + first.moduleId + ' pasted — ' +
                    (madeCard ? 'a new top card is' : 'the card is') + ' now a collage, slots ' +
                    (parseCollage(next) || { blocks: [] }).blocks.map((b) => b.kind).join(',') +
                    (prose ? ' (text slot from ' + proseFrom + ')'
                           : ' (no prose in the card or on the node — no text slot)'));
        try { refreshCollageBtn(); }
        catch (e) { console.warn('[paste] refresh threw: ' + e.message); }
        collageCentreSoon(dest, first.moduleId);
      }

      document.addEventListener('paste', (e) => {
        const el = e && e.target;
        // `closest`, NOT `classList.contains`. The first cut tested the event
        // target itself, which is right for a <textarea> and wrong for a
        // contenteditable card, where the target is the inner .chunk-text div.
        // So a paste into a node's reading card returned here, logged nothing,
        // and "it did not convert to a collage" was indistinguishable from "the
        // listener never attached" — which is the third time a silent guard has
        // cost a round on this feature.
        const body = (el && el.closest) ? el.closest('.card-body') : null;
        if (!body) return;
        let incoming = '';
        try {
          incoming = (e.clipboardData && e.clipboardData.getData('text/plain')) || '';
        } catch (err) {
          console.warn('[paste] could not read the clipboard: ' + err.message);
        }
        // Cheap test on what is ARRIVING, so an ordinary paste of prose costs
        // nothing at all.
        if (!/^%%bd_module[ \t]+\S+/m.test(incoming)) return;
        const editable = body.tagName === 'TEXTAREA';
        console.log('[paste] module script, ' + incoming.length + ' chars, into ' +
                    (editable ? 'an editable card'
                              : 'a built card (' + (el.className || el.tagName) + ')'));
        // REFUSED into a built card, so the node's reading text is not
        // overwritten and the markup a browser paste would create never has to
        // be read back. collageFromPaste writes a new local card instead.
        if (!editable) { try { e.preventDefault(); } catch (_) {} }
        // WHAT THE CARD HELD BEFORE, read SYNCHRONOUSLY — the only moment it
        // is still available. A module pasted into an existing collage has to
        // be merged into the collage as it was, and by the time the timeout
        // runs the card holds both, with the new block already appended by the
        // browser; adding it again from there would leave two of it.
        const before = editable ? (getCardText(body) || '') : '';
        setTimeout(() => {
          try { collageFromPaste(body, incoming, before); }
          catch (err) { console.warn('[paste] collage from paste threw: ' + err.message); }
        }, 0);
      });

      // ONE FRAME LATER, because a card created in this tick has no layout yet
      // and `clientWidth` would be 0 — which the measurement treats as "not
      // ready" and declines. Wrapped so the two callers cannot disagree about
      // the delay, and logged if it throws rather than swallowed.
      function collageCentreSoon(body, moduleId) {
        requestAnimationFrame(() => {
          try { collageCentreBlock(body, moduleId); }
          catch (e) { console.warn('[collage] centring threw: ' + e.message); }
        });
      }

      let collageBtnLast = '';
      function refreshCollageBtn() {
        const btn = document.getElementById('collage-btn');
        const out = document.getElementById('collage-slots');
        if (!btn) { console.warn('[collage] #collage-btn not in the DOM'); return; }
        const n = bdViewNode();
        const type = n ? collageTypeOf(n.data('text') || '') : null;
        // ── NEVER DISABLED (2026-10-11) ────────────────────────────────────
        // This was `btn.disabled = !type`, and it is how the button came to do
        // nothing in silence: the label is refreshed from EVENTS, so a moment
        // when no node has been read yet left it greyed, a press produced no
        // click event at all, and there was nothing in the log because the
        // handler never ran. Disabling a control from cached state that can be
        // stale turns a stale label into a dead button.
        //
        // The press decides for itself now, at the moment it happens, and says
        // what it decided. A label that is briefly out of date is a cosmetic
        // fault; a button that cannot be pressed is not.
        btn.disabled = false;
        // ── THE LABEL IS ALWAYS "Collage" (2026-10-11) ───────────────────
        // It used to read "Replace Graphic" / "+ Text". Dropped at the
        // author's instruction, and the reason is worth keeping: the type is
        // DERIVED, so the label was asserting something the code had worked
        // out and could get wrong, about a thing the user already knows — they
        // chose the node. A label that can be wrong about the obvious buys
        // nothing and costs trust in the one that matters.
        //
        // The slot readout is gone from the bar too (author, 2026-10-11): iOS
        // will be tight for width once the pairing buttons are showing, and
        // three characters of status are the cheapest thing in the row to give
        // up. The state is not lost — it moves to the button's own `title`,
        // which costs no space, and it is still on every `btn:` log line.
        btn.textContent = 'Collage';
        // The readout follows the collage WHEREVER it lies — relegating it to
        // History must not blank the one display that says what it holds.
        const t = collageTopCard();
        const current = (t && t.text) || collageRemembered || '';
        const c = current ? parseCollage(current) : null;
        const have = new Set(c ? c.blocks.map((b) => b.kind) : []);
        const slots = (have.has('text')   ? 'T' : '.') +
                      (have.has('visual') ? 'G' : '.') +
                      (have.has('music')  ? 'M' : '.');
        // T G M in fixed positions, a full stop for an empty slot, so the
        // three characters never move as the contents change.
        // COUNTS, not just presence: with adding rather than replacing, how MANY
        // of a kind there are is the thing a user can no longer see anywhere
        // else, and a second identical-looking slot is exactly what they would
        // want to know about.
        const counts = c
          ? ['text', 'visual', 'music']
              .map((k) => ({ k, n: c.blocks.filter((b) => b.kind === k).length }))
              .filter((x) => x.n > 1)
              .map((x) => x.n + ' ' + x.k)
              .join(', ')
          : '';
        btn.title = c ? ('Collage holds ' + slots + (counts ? ' (' + counts + ')' : '') +
                         ' — press to ADD what you are looking at')
                      : 'Add what you are looking at to the collage';
        // The span is gone from the bar; the guard stays because a build that
        // still has one should keep working rather than throw.
        if (out) { out.textContent = slots; out.hidden = !c; }
        // Logged on CHANGE, so the state can be read back without watching —
        // and so "the button is greyed out" is visible in the log rather than
        // only on screen.
        const say = btn.textContent + ' | disabled ' + btn.disabled +
                    ' | type ' + type + ' | slots ' + slots +
                    ' | collage ' + (!t ? 'none' : (t.onTop ? 'on top' : 'relegated'));
        if (say !== collageBtnLast) { collageBtnLast = say; console.log('[collage] btn: ' + say); }
      }

      const collageBtnEl = document.getElementById('collage-btn');
      console.log('[collage] v2 button ' + (collageBtnEl ? 'found, click handler attached' : 'NOT FOUND in the DOM'));
      // REFRESHED ON pointerdown AS WELL AS ON EVENTS. The label depends on the
      // node being read and on what the top card holds, and an event-driven
      // refresh is only as current as the last event that fired. Pressing is
      // the one moment it has to be right, so it is recomputed then.
      if (collageBtnEl) collageBtnEl.addEventListener('pointerdown', () => {
        try { refreshCollageBtn(); } catch (e) { console.warn('[collage] refresh threw: ' + e.message); }
      });
      // ── COLLAGE IS A CREATE-MODE ACTION (author, 2026-10-20) ─────────
      //
      // The same test the stylesheet uses to hide #chat-panel, because it is
      // the same question: is there a visible card? Collage writes into the top
      // CARD, and in Browse the card stack is not on screen — so a press there
      // succeeded and modified something the author could not see, with no
      // feedback at all. Worse than a button that fails, which at least says
      // something; it would be discovered later in Create, with nothing to
      // explain where the collage came from.
      //
      // HIDDEN *AND* GUARDED, as the author asked: "take out the collage
      // button in browse mode or make it non functional and hidden". The CSS
      // is what you see and this is what protects the card — a rule that only
      // hides is one stale pointer event or one overridden selector away from
      // firing anyway, and every other authoring control in that row
      // (#chat-send-btn, #chat-new-card-btn, #sr-mic-btn, the arrows) is
      // gated in CSS alone because none of them WRITES on a single press.
      // 2026-11-14 — CREATE ONLY, whatever the layout (author agreed). It also
      // allowed `player-active`, so in Browse with a module node open the
      // button reappeared and wrote into the card stack: an authoring action
      // offered to a reader. The stylesheet rule beside #collage-btn says the
      // same; both change together.
      const collageModeOk = () => document.body.classList.contains('edit-active');

      if (collageBtnEl) collageBtnEl.addEventListener('click', () => {
        if (!collageModeOk()) {
          // EVERY EXIT SAYS SO — the file's own rule, and the third silent
          // guard here cost a round.
          console.log('[collage] v2 press declined: Collage is a Create-mode ' +
                      'action. Switch to Create first.');
          return;
        }
        // ══ COLLAGE v2 STEPS 4 AND 5 — ONE PRESS, FIVE THINGS ════════════
        // Plan §6.4. Nothing navigates and no module is reloaded: the steppers
        // stay exactly where they are, which is the point of making this an
        // action rather than a mode.
        // EVERY EXIT SAYS SO. The first cut returned silently when there was
        // no node, so a press that did nothing left nothing in the log and
        // "pressing Collage did not change the top script" could not be told
        // apart from "the handler never ran". That is the third time a silent
        // guard has cost a round here.
        const n = bdViewNode();
        console.log('[collage] v2 press — node ' + (n ? n.id() : 'NONE') +
                    ', type ' + (n ? collageTypeOf(n.data('text') || '') : '-') +
                    ', label "' + collageBtnEl.textContent + '"' +
                    ', disabled ' + collageBtnEl.disabled);
        if (!n) { console.warn('[collage] v2 press: no node is being read — nothing to add'); return; }
        if (parseCollage(n.data('text') || '')) {
          console.warn('[collage] v2 press: this node IS a collage — a collage is not a slot');
          return;
        }
        let block = collageBlockFor(n);
        if (!block) {
          console.warn('[collage] v2 press: collageBlockFor returned null — ' +
                       'type ' + collageTypeOf(n.data('text') || '') +
                       ', text length ' + (n.data('text') || '').length);
          return;
        }

        // ── DIM THE PICTURE, AND TELL THE MODULE (2026-10-11) ────────────
        // See COLLAGE_GRAPHIC_OPACITY. The push to the module is not a nicety:
        // the echo merges the module's announced values into the matching slot
        // about once a second, so a card-only change is undone before it can be
        // read — the module would go on saying opacity 1 and win every time.
        // Setting the control is also exactly what the author was doing by
        // hand, which is the thing being automated.
        if (block.kind === 'visual') {
          const dimmed = collageSetDirective(block.text, 'opacity', COLLAGE_GRAPHIC_OPACITY);
          if (dimmed === block.text) {
            console.log('[collage] graphic opacity already ' + COLLAGE_GRAPHIC_OPACITY);
          } else {
            block = { kind: block.kind, text: dimmed };
            if (avNodeId === n.id() && visualIframe && visualIframe.contentWindow) {
              try {
                visualIframe.contentWindow.postMessage(
                  { type: 'bd_script_update', script: dimmed }, '*');
                console.log('[collage] graphic opacity set to ' + COLLAGE_GRAPHIC_OPACITY +
                            ' and pushed to the module');
              } catch (e) {
                console.warn('[collage] opacity push to the module failed: ' + e.message);
              }
            } else {
              // SAID OUT LOUD, because the card would be right and the picture
              // would not, and the echo would then quietly undo the card.
              console.warn('[collage] opacity set in the card but NOT pushed — the module ' +
                           'frame is on ' + avNodeId + ', not ' + n.id());
            }
          }
        }

        // 1. REINSTATE — AND BRING IT BACK WHERE IT CAN BE SEEN.
        //    The collage card is found wherever it lies, so no edit is lost;
        //    but it is only WRITTEN IN PLACE while it is still the card on
        //    screen. Once a wander has relegated it to History the update goes
        //    to a NEW top card, and the relegated copy stays as the snapshot it
        //    became. Plan §4.2, and the author's requirement: the collage has
        //    to be the top card for the syncing to be watchable at all.
        const t0 = collageTopCard();
        const inPlace = !!(t0 && t0.onTop);
        let base = (t0 && t0.text) || collageRemembered;
        const started = !base;
        // A NEW arrangement starts at the beginning. Not reset on a replace:
        // swapping the figure of step 2 should not throw the sequence back to
        // step 1.
        if (started) { base = COLLAGE_PREAMBLE; collageStepReset(); }
        // The timeline directives, carrying forward whatever this slot already
        // said. See collageStampTimeline — a hand-edited duration has to
        // survive a press.
        const prevC   = parseCollage(base);
        const blockId = parseModuleId(block.text) || (block.kind === 'text' ? 'text' : null);
        // Does THIS MODULE already have a block? Per module, not per kind: a
        // collage holding a Kolam and a Kolam3D has a step boundary for each.
        const mine0 = prevC ? prevC.blocks.filter((b) => b.moduleId === blockId) : [];
        const prev  = mine0.length ? mine0[mine0.length - 1] : null;
        // The module's state NOW, with the timeline directives carried forward.
        const live  = collageStampTimeline(block.text, block.kind, prev && prev.script);

        // 2 and 3. ADD IF IT IS NEW; otherwise SEAL. See collageSealed.
        //
        // ── TEXT ALWAYS ADDS (2026-10-14) ──────────────────────────────
        // The seal-then-grow rule leans on the ECHO to grow the next block: you
        // press, the block is sealed, and the next deliberate change to the
        // module appends a fresh one. Text has no module and therefore no
        // announcements, so sealing it left no way on earth to add a second
        // passage — the press would have found the existing text block and done
        // nothing. The rule that covers both: **a kind with nothing to announce
        // can only grow by pressing.**
        //
        // Pressing twice on the same passage is still refused, by the identity
        // guard in collageAddOrReplace rather than by anything here.
        const noEcho = (block.kind === 'text');
        let next = base, sealedOnly = false;
        if (!mine0.length || noEcho) {
          next = collageAddOrReplace(base, { kind: block.kind, text: live });
          if (next === base) {
            console.log('[collage] nothing added — that exact ' + block.kind +
                        ' block is already the last of its kind');
            return;
          }
        } else {
          sealedOnly = true;
        }
        // Sealed either way: a press means "this step is finished".
        if (blockId) collageSealed[blockId] = true;
        // Only the last graphic holds — re-established after any add.
        next = collageLastStepHolds(next);

        // 4. COMMIT — to the card on screen if the collage is already there,
        //    to a fresh top card otherwise, and to the remembered string
        //    either way.
        let body = inPlace ? t0.body : null;
        if (!body) {
          const card = createCard({ kind: 'local' });
          body = card && card.body;
          if (currentStackEl) currentStackEl.scrollTop = 0;
        }
        if (!body) { console.warn('[collage] no card to write into'); return; }
        setCardText(body, next);
        collageRemembered = next;

        const nextC = parseCollage(next) || { blocks: [] };
        const mine  = (nextC.blocks || []).filter((b) => b.kind === block.kind);
        // No step is set: collageStepOf defaults to the LAST of a kind, which is
        // the one being worked on. A sequencer will set it explicitly.

        const kinds = (nextC.blocks || []).map((b) => b.kind).join(',');
        console.log('[collage] ' + (started ? 'STARTED' : (inPlace ? 'added in place' : 'REINSTATED as the top card')) +
                    ' — ' + (sealedOnly
                      ? (block.kind + ' step SEALED (' + blockId + ') — the next change starts a new step')
                      : (block.kind + ' added, now ' + mine.length + ' of its kind')) +
                    '; slots now ' + kinds);
        // 5. STAY PUT. The label has to catch up, though — and the card is
        //    scrolled to the block that has just changed, which in a
        //    three-block collage is otherwise off the bottom of the window.
        try { refreshCollageBtn(); } catch (_) {}
        collageCentreSoon(body, block.kind === 'text' ? 'text' : parseModuleId(block.text));
      });
      // The label depends on the node being read and on what the top card
      // holds, so it is refreshed wherever either can change.
      // A LOGGED catch, not a swallowed one. The first cut was
      // `catch (_) {}`, so if the refresh threw there was no second `btn:`
      // line and no way to tell that from the event never firing — which is
      // exactly the ambiguity that cost this round.
      document.addEventListener('bd:node-read', () => {
        try { refreshCollageBtn(); }
        catch (e) { console.warn('[collage] refresh threw on node-read: ' + e.message); }
      });
      // ── A HOOK FOR CODE THAT CANNOT SEE THIS BLOCK ────────────────────
      // The ↑ and ↓ handlers live at init()'s own level and this block is
      // nested deeper, so they cannot call refreshCollageBtn directly — deeper
      // sees shallower, not the reverse. An event rather than a hoisted
      // reference, so the dependency is one line at each end and visible from
      // both.
      document.addEventListener('bd:cards-changed', () => {
        try { refreshCollageBtn(); }
        catch (e) { console.warn('[collage] refresh threw on cards-changed: ' + e.message); }
      });
      try { refreshCollageBtn(); }
      catch (e) { console.warn('[collage] refresh threw at init: ' + e.message); }

      const bdViewExitBtn = document.getElementById('bd-view-exit');
      if (bdViewExitBtn) bdViewExitBtn.addEventListener('click', bdViewExit);

      const bdViewSpeakBtn = document.getElementById('bd-view-speak');
      if (bdViewSpeakBtn) bdViewSpeakBtn.addEventListener('click', (ev) => {
        // ── A POINTER PRESS MUST NOT LEAVE THE BUTTON FOCUSED ─────────────
        // Reported as *"the space bar restarts the speech when it has been
        // turned off"*. Nothing in BD binds the space bar: the button simply
        // KEEPS KEYBOARD FOCUS after being clicked, so space re-presses it —
        // and because this handler ticks the Speak box when speech is off, a
        // stray space turns speech back on and starts reading again.
        //
        // `detail > 0` means the click came from a pointer; a keyboard
        // activation reports 0. So the blur fires for a mouse or a tap and
        // never for someone operating BD from the keyboard, who needs the focus
        // to stay where they put it.
        if (ev && ev.detail > 0) { try { bdViewSpeakBtn.blur(); } catch (_) {} }
        syncViewSpeakBtn();   // on screen now, so this pins the width while it still reads Speak
        // ── A TOGGLE (the author, 2026-11-13) ──────────────────────────────
        // Pressed while speech is running — queued, synthesising or audible —
        // it STOPS; pressed while silent it starts from the top. It used to
        // restart from the top on every press, so there was no way to stop
        // reading in View short of leaving it. "Running" is the same test the
        // poll below uses to take the highlight off, so the button's look and
        // its action cannot disagree.
        if (speakQueue.length > 0 || speakBusy) {
          stopSpeech();           // calls syncViewSpeakBtn itself
          if (bdViewSpeakPoll) { clearInterval(bdViewSpeakPoll); bdViewSpeakPoll = null; }
          const t = document.getElementById('bd-view-title');
          if (t && t.textContent === 'preparing…') t.textContent = bdViewTitleText;
          console.log('[view] Speak pressed while speaking — stopped');
          return;
        }
        if (!bdViewProse) return;
        // ── INDEPENDENT OF THE SPEAK BOX (the author, 2026-11-13) ─────────
        // This used to TICK the box in BD and dispatch its change event, to
        // reach the consent dialog without copying it — so one press in View
        // left speech switched on for all of BD afterwards. The consent now
        // lives in prepareVoice(), shared, and this press only reads THIS text:
        // speak(..., force) passes the box without changing it.
        if (!prepareVoice()) return;      // declined at the dialog
        // interrupt:true clears anything left over before starting from the
        // top. (A press while speaking never reaches here — see the toggle.)
        speak(bdViewProse, { interrupt: true, force: true });
        syncViewSpeakBtn();   // from the state: speak() can decline (suppressed, empty text)
        // stopSpeech() empties the queue and clears speakBusy, and so does
        // reaching the end naturally — so one condition covers both the user
        // pressing again and the reading simply finishing.
        if (bdViewSpeakPoll) clearInterval(bdViewSpeakPoll);
        // ── "preparing…" IS DRIVEN BY THE POLL, NOT BY THE PRESS ──────
        // A first cut set it once, before speak(). It never appeared, and the
        // log said why: on a first use the CONSENT path runs first and
        // speechProgress claims the bar with "Downloading voice (about 31
        // MB)…", so the one-shot guard correctly declined — and then, when the
        // download finished and speechProgress cleared the bar, the first
        // synthesis ran for 5,850 ms against an EMPTY bar. Measured on iOS,
        // not imagined.
        //
        // Driving it from the poll makes it order-independent: whenever there
        // is queued work and nothing yet audible, it says so; whatever
        // speechProgress is saying wins while it is saying it. One rule
        // instead of a guess about which message arrives first.
        if (bdViewSpeakPoll) clearInterval(bdViewSpeakPoll);
        bdViewSpeakPoll = setInterval(() => {
          const t = document.getElementById('bd-view-title');
          if (!t) return;
          const own = t.textContent === bdViewTitleText || t.textContent === 'preparing…';
          const working = speakQueue.length > 0 || speakBusy;
          // AUDIBLE IS NOT speakBusy, and that was the bug. speakBusy goes true
          // the moment an utterance is TAKEN OFF THE QUEUE (viewer.js:1856) —
          // before synthesis has even begun — so it means "the speech machine
          // is working", not "sound is coming out". `working && !speakBusy`
          // could therefore never be true, and the message never appeared.
          // Reported twice as "no preparing message", and both times I had
          // reasoned about the flag instead of reading where it is set.
          //
          // The audio element is the honest signal: it is paused until play()
          // actually starts. Read directly rather than through speakElement(),
          // which CREATES one if none exists — a probe must not have side
          // effects.
          const audible = !!(speakEls && speakEls[0] && !speakEls[0].paused);
          if (working && !audible && own) {
            // Queued or synthesising, nothing yet coming out — the wait worth
            // naming, and on a first use it is nearly six seconds.
            t.textContent = 'preparing…';
          } else if (audible && t.textContent === 'preparing…') {
            t.textContent = bdViewTitleText;
          }
          if (!working) {
            syncViewSpeakBtn();
            if (t.textContent === 'preparing…') t.textContent = bdViewTitleText;
            clearInterval(bdViewSpeakPoll);
            bdViewSpeakPoll = null;
          }
        }, 300);
      });

      jumpToBtn.addEventListener('click', () => {
        // ── VIEW IS IN-PAGE NOW (2026-10-08) ─────────────────────────────
        // Everything below this return is the WINDOW route, RETIRED AND NOT
        // DELETED — the same treatment #copy-link-to-ext-btn got in September.
        //
        // Why it was retired: on iOS window.open gives a TAB, so BD goes to
        // the background and Safari suspends its Web Audio and throttles the
        // timers that sequence speech. Documented at the top of this file from
        // when the same throttling broke the angle sync.
        //
        // What it cost: this route opened a window BESIDE BD so you could
        // watch while working the controls, and in-page gives that up. The
        // preview is where you adjust and View is where you look. The
        // other-screen case was never this button's — that is Device, which
        // is untouched and is what the relay exists for.
        bdViewEnter();
        return;

        bdModeBeforeView = bdViewMode;   // restored by av_return
        // ── Synchronous section. Do not introduce an await above window.open. ──

        const { url, payload } = buildExternalWebsiteUrl();
        const moduleId   = parseModuleId(payload.script);

        // Already open FOR THIS TYPE? Focus it rather than opening a second
        // one. A viewer of a DIFFERENT type may also be open and is left
        // exactly alone — it is showing its own kind of thing, and the server
        // will not deliver this script to it.
        const existing = moduleId ? avWindows.get(moduleId) : null;
        if (existing && !existing.closed) {
          try { existing.focus(); } catch (_) {}
          // Refresh it. On iOS you leave a viewer by switching tabs rather than
          // closing it, so the window is usually still open — and while it was
          // in the background iOS may have suspended it and dropped its socket,
          // losing anything sent meanwhile.
          answerAVStateRequest();
          console.log('[AV] ' + moduleId + ' viewer already open — focused and refreshed it');
          return;
        }
        if (existing) avWindows.delete(moduleId);   // it was closed; forget it

        // 2026-09-24 — all three modules now have a viewer.
        //
        // This read `moduleId === 'bd_V_Kolam'`, so View on a Fractal or ABC
        // node fell back to the STANDALONE — a full editor with its own
        // steppers and copy buttons. That is what "the viewers for Fractal and
        // ABC behave differently" was: they were not viewers.
        //
        // The list mirrors AV_RENDERERS in AV/kolam.html. Two lists is one
        // more than ideal, but the viewer has to choose a renderer before any
        // script reaches it, and BD has to decide whether to open a viewer at
        // all before minting — neither can ask the other in time.
        const AV_VIEWER_MODULES = new Set(['bd_V_Kolam', 'bd_V_Kolam3D', 'bd_M_ABC', 'bd_M_Fractal', 'bd_M_DroneFrac']);
        const wantViewer = (AV_VIEWER_MODULES.has(moduleId) && window.bdRequestModuleToken);
        if (moduleId && !AV_VIEWER_MODULES.has(moduleId)) {
          console.log('[AV] no viewer page for ' + moduleId + ' yet — falling back to the standalone');
        }

        // Claim the window HERE, in the click, and park it on about:blank. The
        // token cannot be minted without an await, so the window has to be won
        // first and navigated second. Getting this backwards is what produced
        // the observed "three presses, three tokens in the server log, no
        // viewer ever connecting".
        const w = wantViewer ? openViewerWindow() : null;

        // 2026-09-29 — SEED THE VIEWER'S SCRIPT HERE.
        //
        // A viewer is fed by pushScriptToAV, which until today was only ever
        // reached from autoWrite — i.e. from the module ANNOUNCING. That was
        // invisible while View could only be pressed in Player, where a module
        // was always loaded and announcing, so avLastPushed was permanently
        // warm. Pressed from Browse there is no module loaded, nothing
        // announces, nothing pushes: the viewer connected, asked av_hello, and
        // answerAVStateRequest had `avLastPushed || avLastState` — both null.
        // A viewer with no script draws nothing, which is exactly what was
        // reported.
        //
        // payload.script is the right text and already correct: it comes from
        // buildExternalWebsiteUrl, which falls back to the NODE when the card
        // carries no module — and in Browse the card holds prose. pushToAV sets
        // avLastPushed before it looks at the socket, so this is recorded even
        // though the viewer has not connected yet, and the av_hello answer
        // carries it.
        if (wantViewer && payload && payload.script) {
          pushScriptToAV(payload.script, false);
        }

        (async () => {
          // The ternary short-circuits when there is no window, so the no-viewer
          // fallback below never awaits — it is still inside the gesture and can
          // still open the standalone. Only the path that ALREADY holds a window
          // gives up the gesture, and it no longer needs it.
          const token = w ? await window.bdRequestModuleToken(moduleId) : null;

          if (!token) {
            console.log('[AV] no viewer (' + (moduleId || 'no module') +
                        (wantViewer && !w ? ', popup blocked' : '') +
                        ') — falling back to the standalone');
            if (typeof window.bdStopMedia === 'function') window.bdStopMedia();
            if (w) { try { w.location.replace(url); } catch (_) { w.close(); window.open(url, '_blank'); } }
            else   { window.open(url, '_blank'); }
            return;
          }

          // The token is the ONLY thing in the URL. Everything else arrives
          // over the socket, so this link has no size problem and no payload
          // to leak — and it is useless to anyone else, being single-use.
          // The node id rides along so the viewer can echo it back when asked
          // what it is showing — BD then VERIFIES an answer is about the node
          // it asked about, instead of assuming the viewer is where it was
          // left. Not a secret and not load-bearing: the viewer never
          // interprets it.
          const avUrl = window.location.origin + '/AV/kolam.html?t=' +
                        encodeURIComponent(token) +
                        (moduleId ? '&m=' + encodeURIComponent(moduleId) : '') +
                        (avNodeId ? '&n=' + encodeURIComponent(avNodeId) : '');
          console.log('[AV] opening viewer');
          // 2026-09-26 — BD's media player is NOT stopped here any more.
          //
          // The call was right when this button jumped to the STANDALONE: you
          // were handing over to a page carrying the same state, which could
          // play the same audio, and leaving a second source running in a tab
          // with no visible transport was the fault it was written for. That
          // path still stops the player, a dozen lines above.
          //
          // A viewer is not a hand-over. BD stays exactly where it is and the
          // viewer opens beside it, so silencing BD's player has nothing to do
          // with opening one — and reported as what it is: "the music cuts out,
          // which breaks the mood".
          //
          // A music viewer cannot start sound on its own — audio needs a
          // gesture in the document that makes it — so two sources can only
          // ever happen because someone pressed Play there, having left BD's
          // player running. That is a choice, and both have a pause button.
          // The window is already ours (claimed in the gesture above); just
          // point it at the viewer. replace() rather than assignment so the
          // blank page does not become a back-stack entry.
          avWindows.set(moduleId, w);
          try { w.location.replace(avUrl); }
          catch (err) { console.warn('[AV] could not navigate the viewer', err); }

          // NO opening push. The viewer asks (av_hello) the moment it connects,
          // and BD answers with the module's LIVE script.
          //
          // The timed volley that used to live here was the cause of the
          // "flashes back to the previous trip" fault: payload.script comes
          // from the focused CARD, not from the module, so 900 ms after the
          // handshake had delivered the right figure these timers overwrote it
          // with an older one. A guess racing an answer, and winning.
          // No poller: the renderer announces itself (bd_av_state), handled
          // below. Polling would have meant BD_REQUEST_UPDATE, whose BD_UPDATE
          // reply rewrites the focused card — several times a second.
        })();
      });
    }

    // ── Copy Link to External Website (MM3) ────────────────────────────
    // Writes the same URL to the clipboard. Three-rung strategy (async
    // Clipboard API → error path → visible fallback textarea) preserved
    // from the previous #copy-link-btn (removed from #action-bar in the
    // same commit).
    const copyLinkToBtn = document.getElementById('copy-link-to-ext-btn');
    if (copyLinkToBtn) {
      copyLinkToBtn.addEventListener('click', () => {
        withUpdatePrompt(() => {
          const { url } = buildExternalWebsiteUrl();
          copyLinkText(url).then(() => {
            const original = copyLinkToBtn.textContent;
            copyLinkToBtn.textContent = 'Copied!';
            setTimeout(() => { copyLinkToBtn.textContent = original; }, 1500);
          }).catch((err) => {
            console.warn('Copy Link to External Website: clipboard write failed, showing fallback', err);
            showFallback(url);
          });
        });
      });
    }

    // ── BD-self Copy Link (2026-07-15) ─────────────────────────────────
    // Reuses the EV Copy Link payload shape { script, node_url,
    // source_text, title } but points the URL back at BD's own origin
    // ("/") instead of the standalone /bd_V_Kolam/preview.html. On the
    // receiving side, handleReturnFromStandalone decodes ?data=, finds
    // the node by node_url, overwrites its .text with the payload
    // script, force-creates a visible N=1 card populated with the
    // script, and (currently, always) engages Player mode via the
    // enabled Player radio. Auto-Player behaviour may want a smarter
    // gate later (only if parseModuleId(script) is non-null) — deferred.
    // RETIRED NOT DELETED (2026-10-23) — no longer reachable from any button.
    // The author retired the state link as a user-facing product; its RECEIVER
    // (handleReturnFromStandalone) stays regardless, for links already in the
    // wild and for V_Kolam/preview.html's "Enter BD" return leg, so the codec
    // this builds against is still load-bearing in one direction.
    function buildBdSelfUrl() {
      // Reuse buildExternalWebsiteUrl's payload builder by extracting
      // just the payload, then re-encoding for the BD-origin URL.
      const { payload } = buildExternalWebsiteUrl();
      const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
      // Same shared codec as the outbound leg. This button also copies plain
      // TextNodes, whose text is prose rather than directives — encode()
      // returns null for those and the envelope is used, automatically.
      const moduleId = parseModuleId(payload.script);
      const jsp = moduleId
        ? buildJspUrl(`${window.location.origin}/`, payload.script, payload.node_url, moduleId)
        : null;
      const url = jsp || `${window.location.origin}/?data=${encodeURIComponent(encoded)}`;
      if (jsp) console.log('[JSP] BD self-link ' + jsp.length + ' chars (envelope would be ' +
                           (window.location.origin.length + 7 + encodeURIComponent(encoded).length) + ')');
      return { url, payload };
    }


    // Shared by both Copy Link buttons: the divergence question belongs to the
    // LINK, not to whichever button produced it. The graph-side button is the
    // less acute case (Create shows the script) but is just as silent about it.
    const noticeIfDiverged = (payload) => {
      try {
        if (!payload || !payload.node_url) return;
        const n = cy.nodes().filter(x => x.data('url') === payload.node_url).first();
        const stored = (n && n.length) ? (n.data('text') || '') : '';
        if (!scriptsDiffer(payload.script, stored)) return;
        showCopyScopeNotice({
          isModule: !!parseModuleId(payload.script),
          inView:   document.body.classList.contains('view-active'),
        });
      } catch (err) { console.warn('[copy-scope] divergence check failed', err); }
    };
    const copyLinkBtn = document.getElementById('copy-link-btn');
    if (copyLinkBtn) {
      // Cache the original innerHTML (contains <br>) so the "Copied!"
      // flash can restore it. textContent would collapse the <br> to a
      // space and break the two-line layout after the flash.
      const originalLabel = copyLinkBtn.innerHTML;

      // ── COPY LINK GIVES THE PERMANENT NODE URL (2026-10-23) ───────────────
      //
      // It used to give a STATE BLOB — buildBdSelfUrl, the whole script and the
      // top card base64'd into the query — and the author retired that as the
      // thing a user button produces, because it is unreliable at exactly the
      // moment it is used. MEASURED in DeepLinking.md: Apple's data detector,
      // which governs any link CLICKED in Messages, Mail or Notes, matches at
      // most 659 characters, and BD's state links run to a median of 1,042
      // (mean 1,090, longest 2,708). Past the ceiling the detector returns 57
      // characters, stopping before the `=`, so the payload is silently gone
      // and the page opens the default script. The symptom we chased for a week
      // — "the link opens the default script" — was this, and it was never the
      // #data= move: ?data= truncated identically at the same length.
      //
      // A node URL is ~70 characters. There is nothing in it to lose, it cannot
      // go stale against an edited script, and it is the thing the info site
      // already promises: "every node is assigned a permanent, stable public
      // URL". ?view=1 rides along when the graphic is on screen, so what you
      // copy is what you are looking at.
      //
      // withUpdatePrompt is GONE from this button, and that is not a trim: it
      // existed only to ask the module to sync its live script into the card
      // BEFORE the link was built. With no script in the link there is nothing
      // to sync and the dialog is pure friction.
      //
      // buildBdSelfUrl is kept, RETIRED NOT DELETED — the receiving half
      // (handleReturnFromStandalone) must stay regardless, for links already in
      // the wild and for V_Kolam/preview.html's "Enter BD" return leg.
      copyLinkBtn.addEventListener('click', () => {
        const { payload } = buildExternalWebsiteUrl();
        const url = canonicalUrlFromStored(payload && payload.node_url,
                      { view: document.body.classList.contains('view-active'),
                        create: bdViewMode === 'create' });
        if (!url) {
          // A node with no `url` cannot be linked at all. The corpus has 218 of
          // 218 TextNodes covered, so this is the 84 label-less orphan edge
          // endpoints or something newly created — say so on the button rather
          // than copying a broken link or appearing to do nothing.
          console.warn('[copy-link] this node carries no url — nothing permanent to copy');
          copyLinkBtn.textContent = 'No URL';
          setTimeout(() => { copyLinkBtn.innerHTML = originalLabel; }, 1800);
          return;
        }
        console.log('[copy-link] ' + url + '  (' + url.length + ' chars, ceiling 659)');
        copyLinkText(url).then(() => {
          noticeIfDiverged(payload);
          copyLinkBtn.textContent = 'Copied!';
          setTimeout(() => { copyLinkBtn.innerHTML = originalLabel; }, 1500);
        }).catch((err) => {
          console.warn('Copy Link: clipboard write failed, showing fallback', err);
          showFallback(url);
        });
      });
    }

    // ── COPY, IN THE VIEW BAR (2026-10-23) ──────────────────────────────────
    //
    // View hides the whole action bar, so #copy-link-btn cannot be pressed from
    // there and the only route to a View link was knowing to reach for the
    // address bar. On a headset there may be no visible address bar at all.
    //
    // Wired HERE, beside Copy Link, because this is the scope holding
    // copyLinkText, showFallback and buildExternalWebsiteUrl. At init()'s block
    // level it would have needed a second clipboard implementation, and a
    // mechanism written twice is a mechanism fixed once.
    //
    // The flag is READ from view-active rather than hardcoded, even though this
    // button only exists inside View: one place decides what a canonical URL
    // looks like, and that place is canonicalUrlFromStored.
    const viewCopyBtn = document.getElementById('bd-view-copy');
    if (viewCopyBtn) {
      // Cache innerHTML, not textContent — the label is two lines carrying a
      // <br>, and a textContent round-trip collapses it to "CopyLink" on one
      // line after the first flash. Exactly the trap #copy-link-btn documents
      // a few lines above; same label shape, same precaution.
      const viewCopyLabel = viewCopyBtn.innerHTML;
      viewCopyBtn.addEventListener('click', () => {
        const { payload } = buildExternalWebsiteUrl();
        const url = canonicalUrlFromStored(payload && payload.node_url,
                      { view: document.body.classList.contains('view-active'),
                        create: bdViewMode === 'create' });
        if (!url) {
          console.warn('[view-copy] this node carries no url — nothing to copy');
          viewCopyBtn.textContent = 'No URL';
          setTimeout(() => { viewCopyBtn.innerHTML = viewCopyLabel; }, 1800);
          return;
        }
        console.log('[view-copy] ' + url + '  (' + url.length + ' chars, ceiling 659)');
        copyLinkText(url).then(() => {
          noticeIfDiverged(payload);
          viewCopyBtn.textContent = 'Copied!';
          setTimeout(() => { viewCopyBtn.innerHTML = viewCopyLabel; }, 1500);
        }).catch((err) => {
          console.warn('[view-copy] clipboard write failed, showing fallback', err);
          showFallback(url);
        });
      });
    }
  }

  const userCountPanel = document.getElementById('user-count-panel');

  // 2026-08-18 — general BD status pane. The "N connected" label area is
  // reused as a horizontally-scrollable status strip: the connection count
  // always shows FIRST (most important), then the latest relayed message
  // (module errors / progress). Modules post {type:'BD_STATUS', text} up
  // through the iframe-chain wrapper — retiring the unreadable in-module
  // corner text. Empty text clears the extra slot (connection stays).
  let bdConnStatus  = '';
  let bdExtraStatus = '';
  const renderBdStatus = () => {
    const parts = [];
    if (bdConnStatus)  parts.push(bdConnStatus);
    if (bdExtraStatus) parts.push(bdExtraStatus);
    userCountPanel.textContent = parts.join('    ·    ');
    userCountPanel.classList.toggle('active', parts.length > 0);
  };
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d || d.type !== 'BD_STATUS') return;
    bdExtraStatus = (typeof d.text === 'string') ? d.text.trim() : '';
    renderBdStatus();
    userCountPanel.scrollLeft = 0;   // keep the connection message in view
  });

  // Attach the 'msg' dispatch BEFORE firing the initial requests. Under
  // ws-based transport this ordering was tolerable because the browser
  // buffered incoming messages during script parsing; under Socket.IO,
  // events sent before a listener is attached are dropped by the client
  // socket. Server also broadcasts user_count on new connection, which
  // used to be lost the same way.
  ws.on('msg', msg => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'user_count') {
      bdConnStatus = `${msg.count} connected`;
      renderBdStatus();
      console.log('[pair-debug] user_count =', msg.count);
      return;
    }
    if (msg.type === 'media_files') {
      mediaFilesList = msg.files;
      // Media bar is now persistently open (not gated on Settling
      // navigation). User picks a track or dismisses via ✕ if they want
      // it out of the way; refreshing the page brings it back.
      if (mediaFilesList.length > 0) {
        const defaultTrack =
          mediaFilesList.find(f => /^D_/i.test(f.name))?.name ||
          mediaFilesList[0]?.name || '';
        if (defaultTrack) toggleMediaBar('media', defaultTrack);
      }
      return;
    }
    if (msg.type === 'wait_state') {
      console.log('[pair-debug] ← wait_state received');
      pairStatus.textContent = 'Waiting...';
      pairingState.waiting = true;
      updateJoinButtonLabel();
    } else if (msg.type === 'paired') {
      console.log('[pair-debug] ← paired received, buddyId=', msg.buddyId);
      resetBuddyBar();
      pairStatus.textContent = 'Paired';
      pairingState.active = true;
      pairingState.waiting = false;
      updateJoinButtonLabel();
      updateSendBtn();
      // Tell them where we already are. Without this neither side speaks until
      // it navigates, so the remote rings appear on one screen and not the
      // other until both have moved.
      try { publishCurrentPosition(); } catch (err) { console.warn('[pair] publish failed', err); }
    } else if (msg.type === 'gn_mark' || msg.type === 'explore_denied') {
      // A relayed message type needs THREE sites: the sender, the server relay
      // whitelist, and THIS receive whitelist. Missing this one dropped gn_mark
      // silently on arrival — the wire was fine, the relay logged delivery and
      // the handler was correct, so the only symptom was the mark appearing on
      // one side. Two of three fails without a word.
      try { handleExploreMsg(msg); } catch (err) { console.warn('[explore] handler failed', err); }
    } else if (msg.type === 'buddy_disconnected') {
      console.log('[pair-debug] ← buddy_disconnected received');
      // Partner left (either their WS closed or they pressed Leave). Under
      // the opt-in pairing model (2026-07-15) we do NOT auto re-queue —
      // user returns to solo state and must press Join again to look for
      // a new partner.
      pairingState.active = false;
      pairingState.waiting = false;
      // 2026-08-28 — nothing to stand down. There is no session to end: the GN
      // stack is a RECORD of convergences that happened, and those still
      // happened whether or not the partner is still connected. It survives the
      // pair ending, which is the point of a record.
      buddyCy.nodes().addClass('buddy-gone');
      // 2026-08-20 — the enlarged copy dims with the trail it mirrors rather
      // than vanishing; where they got to still matters after they leave.
      // §2 — the Blue Node dims with the trail rather than vanishing: where
      // they got to is still worth seeing, and still tappable.
      // bnGone and renderMarks belong to setupInteractions, NOT to init().
      // Assigning to them here threw a ReferenceError under module strict
      // mode, so everything below this line silently never ran — the Join
      // button stayed on "Leave" and the pair only half-dissolved on the
      // side that did not initiate it.
      try { markBuddyGone(); } catch (err) { console.warn('[BN] markBuddyGone failed', err); }
      pairStatus.textContent = '';
      updateJoinButtonLabel();
      updateSendBtn();
    } else if (msg.type === 'pair_denied') {
      // Server rejected pairing. Two known reasons today:
      //   code_required — arriver needs curation code entered in #dev-code.
      //                   User adjusts the code and presses Join again.
      //   same_device   — MM3 revised: another BD tab on this browser is
      //                   already in the wait queue. Server refuses to
      //                   pair two ws with the same bd_device_id cookie
      //                   (prevents same-device self-pair). User closes
      //                   the other tab / uses it instead, then presses
      //                   Join to retry.
      // Under the always-on chat model (2026-07-15) neither reason closes
      // chat — the panel stays active for solo composition / bot dialogue
      // / system status; only the pair state resets.
      // Drop the rejected code so the dialog offers the field again next time.
      // Leaving a bad code in storage looks exactly like the gate being broken:
      // the button appears, the press fails, and nothing says why.
      if (msg.reason === 'code_required') { forgetPairCode(); forgetCurationCode(); }
      const reasonMessage =
          msg.reason === 'code_required' ? 'That pairing code was not accepted — reload to enter another'
        : msg.reason === 'same_device'   ? 'Another BD tab on this device is already waiting to chat — close that tab or use it instead'
        :                                  `Pair denied: ${msg.reason || 'unknown'}`;
      pairStatus.textContent = reasonMessage;
      pairingState.active = false;
      pairingState.waiting = false;
      updateJoinButtonLabel();
      updateSendBtn();
    } else if (msg.type === 'buddy_breadcrumb') {
      appendBuddyChip(msg.data);
    } else if (msg.type === 'buddy_card') {
      // communications.md §1 — one inbound path, one rendering rule.
      if (typeof msg.text !== 'string') return;
      if (msg.channel === 'system') {
        prependSystemCard(msg.text);
      } else if (msg.channel === 'partner') {
        prependPartnerCard(msg.text);
      }
    } else if (msg.type === 'buddy_card_ack') {
      handleBuddyCardAck(msg);
    } else if (msg.type === 'chat_ready') {
      handleChatReady();
    } else if (msg.type === 'av_return') {
      // The viewer's way-back button. BD decides the destination — the node it
      // believes the viewer is on — so the viewer cannot steer navigation.
      //
      // Raising this window is attempted but not relied on: browsers largely
      // refuse to bring another window forward on a page's say-so, and when
      // BD and the viewer sit side by side a successful raise looks like
      // nothing anyway. Landing on the right NODE is the part that shows.
      try { window.focus(); } catch (_) {}
      // Restore the mode View was pressed from. Without this the fresh-open
      // below re-lands you on the module node and, in Create, raises the module
      // layout — so a View pressed from Browse would come back to Create.
      if (bdModeBeforeView) { setViewMode(bdModeBeforeView); bdModeBeforeView = null; }
      // Say that it arrived.
      //
      // The viewer can only report that it SENT — which is not the same
      // thing, and from another device it is all the sender would otherwise
      // ever know. At this end the node changes under you with nothing
      // explaining why. Two seconds beside View answers both.
      // Through the window handle. The note is declared inside a nested block
      // of init(); this dispatcher is a level out, and a function declared in
      // a block is not visible outside it. The direct call was a
      // ReferenceError — and because it threw here, BEFORE the lines below,
      // it took the whole av_return path with it: no note, no navigation,
      // nothing. That is what "no sync appearing" actually was.
      if (typeof window.bdFlashSyncNote === 'function') window.bdFlashSyncNote();
      // Take the viewer's state BEFORE opening the node, so the open reads it.
      //
      // loadModuleForNode consults explorationByNode on its way in, so seeding
      // the cache first means the node opens ALREADY at the viewer's state.
      // Doing it the other way round would open at BD's stale state and then
      // correct it — a visible jump back and forth, and on a phone over
      // Cloudflare a slow one.
      //
      // BD picks the node; the viewer only supplied the values. Merging
      // happens in loadModuleForNode, values-only onto the saved text, so a
      // viewer still cannot introduce a directive or touch the score block.
      if (typeof msg.script === 'string' && msg.script && avNodeId) {
        explorationByNode.set(avNodeId, msg.script);
        console.log('[AV] return: took the viewer\'s state for ' + avNodeId);
      }
      if (avNodeId) {
        const n = cy.getElementById(avNodeId);
        if (n && n.length) {
          // Is BD already showing this node in the Player?
          //
          // Pressing View does not change BD's mode, so coming straight back
          // usually finds it exactly as it was left — right node, right card,
          // Player already up. There is nothing to do but be looked at.
          //
          // 2026-09-18: it re-opened regardless, and `fresh` clears
          // readingState, so advanceOrNavigate built a NEW card from the
          // node's stored text — pushing the edited one down into history and
          // showing the node's script instead. With `auto` unticked, where the
          // card is the thing the user has been editing, that threw their work
          // away. Reported as "behaving PARTIALLY like a new click".
          //
          // `fresh` is still right for what it was added for: BD wandered off,
          // or left the Player with Local, and a re-arrival really does need a
          // card and the Player re-engaged.
          const readingIt = (typeof getLastReadNodeId === 'function') &&
                            getLastReadNodeId() === avNodeId;
          const inPlayer  = document.body.classList.contains('player-active');
          if (readingIt && inPlayer) {
            console.log('[AV] return: already showing ' + avNodeId + ' — left as it is');
          } else {
            openNodeAsTap(n, { fresh: true });
            console.log('[AV] return: opened ' + avNodeId);
          }
        } else {
          console.log('[AV] return: node ' + avNodeId + ' is not on the graph');
        }
      } else {
        console.log('[AV] return: no node recorded for the viewer');
      }
    } else if (msg.type === 'av_state_report') {
      applyAVStateReport(msg);
    } else if (msg.type === 'cluster_rel_saved' || msg.type === 'cluster_rel_deleted') {
      handleClusterRelMsg(msg);
    } else if (msg.type === 'cluster_cloned') {
      handleClusterCloned(msg);
    } else if (msg.type === 'edit_save' || msg.type === 'edit_delete' ||
               msg.type === 'edit_clone_cluster') {
      // The FAILURE replies for the three cluster-editor writes. Success comes
      // back under a different name (cluster_rel_saved / cluster_rel_deleted /
      // cluster_cloned, handled above), so before 2026-09-15 nothing listened
      // for these at all and every error — including a refused write — was
      // dropped in silence. That was survivable while the server refused
      // almost nothing; now that it checks the curation code it is not, since
      // the commonest outcome of a stale code would have been a button that
      // did nothing and said nothing.
      if (msg.error) {
        if (msg.error === 'bad_code') forgetCurationCode();
        devStatus(msg.error === 'bad_code' ? 'code rejected — re-enter it'
                                           : msg.error);
      }
    }
  });

  // Initial requests fire AFTER the 'msg' handler is attached above, so
  // the responses can be received. Under Socket.IO (unlike the ws layer)
  // events sent before a listener is attached are dropped by the client.
  ws.emit('msg', { type: 'get_user_count' });
  ws.emit('msg', { type: 'get_media_files' });

  // 2026-07-15 — Chat panel is always on from boot; user no longer has to
  // press Chat to enter chat mode. Human pairing is a separate opt-in via
  // the Join / Leave button (togglePair). This means:
  //   - chatPanel + chatBtn get the .active class immediately
  //   - enter_chat fires now (was previously on Chat press) → server
  //     sends how-to + status system cards + chat_ready; chat_ready
  //     handler creates the visible N=1 local card above them
  //   - Nodes / Player radios are enabled from the start (previously
  //     gated on chat-active); EV invite panel activates the moment
  //     the user picks Player, no pair needed
  //   - Copy Down is enabled from the start (Copy Up still waits for a
  //     Copy Down press — that gate is independent)
  //   - Pair-toggle button starts labelled "Pair"; togglePair + the
  //     pair-state message handlers below keep the label in sync
  //     (Pair ↔ Unpair, per updateJoinButtonLabel)
  chatPanel.classList.add('active');
  chatBtn.classList.add('active');
  chatBtn.textContent = 'Pair';
  // Enable the Nodes radio unconditionally; Player is gated by
  // updateSendBtn on top-card content (2026-07-17) — starts hidden
  // + disabled in the HTML, becomes visible only when a %%bd_module
  // directive appears in the top card.
  const browseRadioBoot = document.querySelector('#view-mode-toggle input[value="browse"]');
  if (browseRadioBoot) browseRadioBoot.disabled = false;
  // Listen for the bd:force-nodes-mode event that updateSendBtn
  // dispatches when the top card loses its module while Player is
  // active — setViewMode is in this scope, updateSendBtn isn't.
  // 2026-09-29 — clears the LAYOUT and keeps the mode. It used to force the
  // whole way back to Nodes, which now would also throw away Create.
  document.addEventListener('bd:force-nodes-mode', () => setModuleLayout(false));
  const copyDownBtnBoot = document.getElementById('copy-down-btn');
  if (copyDownBtnBoot) copyDownBtnBoot.disabled = false;
  // ── `auto` IS ALWAYS ON NOW (author, 2026-10-21) ──────────────────────
  // The control is retired and hidden — see the note in style.css — and the
  // four `box.checked` guards are left in place reading a constant true.
  //
  // FORCED HERE RATHER THAN TRUSTED TO THE `checked` ATTRIBUTE, because a
  // browser may restore form state across a reload or a back/forward step:
  // Firefox and Safari both do in some cases. An unticked box that nothing
  // can now reach would strand the coupling off with no control to turn it
  // back on, and the symptom would be "the steppers stopped talking to the
  // card" with nothing on screen to explain it.
  const autoBoxBoot = document.getElementById('auto-echo-box');
  if (autoBoxBoot && !autoBoxBoot.checked) {
    autoBoxBoot.checked = true;
    console.log('[auto] the retired tick box came back unchecked from a ' +
                'restored form state — forced on');
  }
  ws.emit('msg', { type: 'enter_chat' });
  requestAnimationFrame(() => {
    positionCyEl();
    // 2026-08-14 v3 — authoritative post-boot re-fit for the initial-root
    // view. Necessary because:
    //   1) The synchronous cy.fit(root) up in setupCy ran BEFORE chat-panel
    //      became .active. At that point default-panel (34dvh) was the last
    //      visible panel; chat-panel (25dvh) took over during boot but
    //      cytoscape's internal container rect stayed cached at the taller
    //      pre-boot size, so root ended up placed in the lower portion of
    //      the settled cy area.
    //   2) positionCyEl above just stamped the correct cy.style.top for the
    //      settled layout — cy.resize() forces cytoscape to re-read.
    // Only re-fit if root is still the only visible node (very-first-view
    // state). If the user tapped something in the rAF window we don't want
    // to snap them back to root.
    const rootNode = cy.nodes('[type="root"]').first();
    const visibleCount = cy.nodes(':visible').length;
    if (rootNode && rootNode.length && rootNode.visible() && visibleCount === 1) {
      cy.resize();
      cy.fit(rootNode, fitPadding(cy, 120));
      if (cy.zoom() > 1.5) {
        cy.zoom({ level: cy.zoom() * ROOT_INITIAL_ZOOM_FACTOR, position: rootNode.position() });
        cy.center(rootNode);
      }
    }
  });

  // MM1 (2026-07-05) — Return-from-standalone flow. When the URL carries a
  // #data= (or legacy ?data=) <base64 JSON> payload (produced by the
  // standalone player's "Enter ButterflyDreaming" / "Copy BD Link"
  // buttons), decode it, find
  // the originating node by url match, engage Chat + Player modes, and
  // populate the top local card with the (possibly edited) script from the
  // payload. Locally overwriting node.data('text') means Player mode's
  // auto-load in setViewMode('player') will push the edited script (not
  // the DB copy) into the iframe.

  // A fragment-only navigation does NOT reload the document — the browser
  // fires hashchange and nothing else. So pasting a fresh #data= link into a
  // tab already showing this page kept whatever script was already loaded,
  // which reads as "the deep link gave me the default script". ?data= never
  // had this failure mode: changing a query string is always a full
  // navigation. Restore that behaviour explicitly. Loop-safe — nothing in
  // this file ever assigns location.hash. (2026-09-11, with the ?data= ->
  // #data= move. See DeepLinking.md.)
  window.addEventListener('hashchange', () => {
    if (window.location.hash.startsWith('#data=')) window.location.reload();
  });
  // ARRIVING BY A PERMANENT NODE URL — /n/<uuid>.
  //
  // The counterpart to syncAddressBar: that writes the bar, this reads it. BD
  // holds the WHOLE corpus in cy from boot (no simulated edges — navigation is
  // pure hide/show), so by the time this runs the node is either resident or
  // does not exist, and no fetch is needed to tell which.
  //
  // Runs BEFORE handleReturnFromStandalone and stands aside when a payload is
  // present: /n/<uuid>?data=... is a state blob that names its own node AND
  // carries a possibly-edited script, which is strictly more specific than a
  // path naming the node alone.
  // THE ADDRESS BAR FOLLOWS VIEW, both ways.
  //
  // advanceOrNavigate is the choke point for OPENING A NODE and is not involved
  // in a View toggle at all, so without this the bar would only ever gain the
  // flag by arriving with it. Wired as two extra listeners on the existing
  // buttons rather than inside bdViewEnter/exit, which sit well below init()'s
  // block level and are not reachable from here.
  //
  // Deferred one frame because the class is what is being read: on the press
  // itself view-active has not been toggled yet, so reading it now would give
  // the state we are leaving rather than the one we are entering. This also
  // covers the ?view=1 arrival, which presses the same button.
  // The Browse/Create radio changes the link too (?mode=create), so it
  // re-syncs the bar the same way. A switch made by CODE rather than the radio
  // (Join presses Create) is not caught here; Copy Link reads the live state,
  // so what is copied is right regardless, and the next node tap fixes the bar.
  document.querySelectorAll('#view-mode-toggle input[type="radio"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      requestAnimationFrame(() => {
        try {
          const n = cy.getElementById(getLastReadNodeId() || '');
          if (n && n.length) syncAddressBar(n);
        } catch (err) { console.warn('[/n] could not re-sync the bar for the mode', err); }
      });
    });
  });
  ['jump-to-ext-btn', 'bd-view-exit'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('click', () => {
      dismissCopyScopeNotice();
      requestAnimationFrame(() => {
        try {
          const n = cy.getElementById(getLastReadNodeId() || '');
          if (n && n.length) syncAddressBar(n);
        } catch (err) { console.warn('[/n] could not re-sync the bar for View', err); }
      });
    });
  });

  (function handleNodeIdArrival() {
    if (!NODE_URL_UUID) return;
    try {
      const q = new URLSearchParams(window.location.search);
      if (q.get('data') || q.get('j') ||
          String(window.location.hash || '').startsWith('#data=')) {
        console.log('[/n] ' + NODE_URL_UUID + ' — standing aside, the URL also carries a payload');
        // Standing aside still RETURNS, and the overlay is being held for this
        // uuid — so hand it to the payload flow uncovered rather than leaving
        // the reader behind a curtain nothing will lift but the timeout.
        overlay.classList.remove('active');
        return;
      }
    } catch (_) { /* fall through and open the node */ }

    const target = cy.nodes().filter(n => nodeUuid(n) === NODE_URL_UUID).first();
    if (!target || !target.length) {
      // SAY SO ON SCREEN, not only in the console. A permanent URL is the one
      // kind of link that outlives what it points at — a node deleted, or a
      // corpus reimported without it — and someone who followed one is owed an
      // explanation rather than a silent Root that looks like a broken app.
      console.warn('[/n] no node carries uuid ' + NODE_URL_UUID + ' — showing Root');
      try {
        prependSystemCard('That link points to a node this ButterflyDreaming does not ' +
                          'hold. You are at Root instead.');
      } catch (err) { console.warn('[/n] could not post the not-found card', err); }
      // This branch RETURNS, so it never reaches the dismissal below. A link to
      // a node BD does not hold must not leave the reader behind a curtain.
      overlay.classList.remove('active');
      return;
    }
    // RECORD ROOT AS A REAL STEP FIRST, so the route the system believes in is
    // "Root pressed -> this node clicked" and the Local button has a trail to
    // walk. Without it restoreState() finds an empty history and does nothing,
    // which would make this arrival's OWN card a lie — ROOT_ARRIVAL_MESSAGE
    // tells the visitor to press Local to reach Root. Same reason and the same
    // call as the ?data= arrival's step 2b below.
    //
    // jumpToNode marks, dispatches by type and saves state but creates NO
    // card, which is what is wanted: an arriving visitor should see the node
    // they were sent to, not the panel history of a visit they never made.
    try {
      const rootForTrail = cy.nodes().filter(n => n.data('type') === 'root').first();
      if (rootForTrail && rootForTrail.length && rootForTrail.id() !== target.id()) {
        jumpToNode(rootForTrail);
      }
    } catch (err) {
      console.warn('[/n] could not record Root as a step', err);
    }

    console.log('[/n] arriving at ' + (target.data('name') || target.id()));
    openNodeAsTap(target, { fresh: true });

    // ?mode=create — PRESS the Create radio, as ?view=1 presses View below, so
    // the arrival takes the same path as a person's press (a module node brings
    // its module up beside the script). Before View, so a link carrying both
    // opens View from Create and Back returns to Create.
    if (NODE_URL_CREATE) {
      const cr = document.querySelector('#view-mode-toggle input[value="create"]');
      if (cr && !cr.checked) {
        console.log('[/n] ?mode=create — pressing Create');
        cr.click();
      } else if (!cr) console.warn('[/n] ?mode=create — no Create radio to press');
    }

    // ?view=1 — ARRIVE WITH THE GRAPHIC SHOWING, and only then. A bare node
    // link is always text in Browse; the flag is the opt-in.
    //
    // PRESSED rather than called: bdViewEnter is nested well below init()'s own
    // block level and is not reachable from here, and a press goes through the
    // identical path a user's press takes — including the module load that View
    // itself triggers. Two frames, so the card and the radio have settled
    // first; View reads the node and the card on screen, and neither exists
    // until the open above has finished.
    // THE CURTAIN COMES DOWN HERE, not when the graph finished loading. Two
    // frames plus a moment: the frames let the card and the radio settle, and
    // the delay covers the text-to-View switch for a ?view=1 link so the reader
    // does not see the prose flick past on the way to the graphic.
    //
    // The module's own first paint may land just after this. That is accepted:
    // the complaint is about BD's load screens, and holding the overlay until a
    // module reports ready would mean reaching into loadModuleForNode's nested
    // onReady from here, for a few milliseconds of polish.
    const dropCurtain = (why) => {
      if (!overlay.classList.contains('active')) return;
      overlay.classList.remove('active');
      console.log('[/n] arrival complete, overlay dismissed (' + why + ')');
    };

    if (NODE_URL_VIEW) {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const vb = document.getElementById('jump-to-ext-btn');
        if (vb) { console.log('[/n] ?view=1 — pressing View'); vb.click(); }
        else console.warn('[/n] ?view=1 — no View button to press');
        setTimeout(() => dropCurtain('view'), 320);
      }));
    } else {
      requestAnimationFrame(() => requestAnimationFrame(() => dropCurtain('text')));
    }

    // AND A DEAD MAN'S HANDLE. An overlay that fails to lift is a black screen,
    // which is worse than the flash it was added to hide — so it lifts anyway,
    // whatever happened above, including a throw before either branch ran.
    setTimeout(() => dropCurtain('safety timeout'), 6000);

    // ROOT STILL OWES THIS VISITOR ITS OPENING — the development notice and the
    // speech offer both live on Root, and a link bypasses them. Armed AFTER the
    // open, because the markRead inside it is what clears the flag: armed
    // earlier it would be set and cleared in the same breath.
    rootIntroPending = true;
  })();

  (function handleReturnFromStandalone() {
    const params = new URLSearchParams(window.location.search);

    // Payload transport (2026-09-11): prefer #data= over ?data=
    // A URL fragment is never put into the HTTP request, so a static host's
    // ~8 KB request-line limit (GitHub Pages answers 414 URI Too Long) simply
    // does not apply to it. Measurements + rationale in DeepLinking.md.
    // ?data= is still accepted, for links already in the wild.
    // NOTE: location.hash is NOT percent-decoded the way URLSearchParams.get()
    // is — decode explicitly, or %2B reaches atob() and throws, which surfaces
    // as a silent fall back to DEFAULT_SCRIPT.
    const hashData = window.location.hash.startsWith('#data=')
      ? decodeURIComponent(window.location.hash.slice(6))
      : null;
    const dataParam = hashData || params.get('data');

    // A ?j= return from a standalone — the compact form, same shared codec as
    // the outbound leg (module_wire_tables.js). It yields script + node_url,
    // which is all this flow reads: source_text and title were never used
    // here, because BD already holds the node.
    const jspParam = params.get('j');
    if (!dataParam && !jspParam) return;

    // Strip the payload from the URL bar unconditionally, even on failure
    // paths, so a browser refresh doesn't re-fire this flow. Assigning
    // pathname drops query AND fragment, so this still covers #data=.
    const cleanUrl = () => {
      try { history.replaceState({}, '', window.location.pathname); } catch (_) {}
    };

    let payload;
    if (jspParam) {
      const d = window.BD_JSP && window.BD_JSP.decode(jspParam);
      if (!d) {
        console.warn('[MM1] return-from-standalone: ?j= present but undecodable');
        cleanUrl();
        return;
      }
      payload = { script: d.script, node_url: d.node_url,
                  source_text: null, title: null, name: null };
      console.log('[MM1] return-from-standalone: ?j= (JSP), ' + d.script.length + ' chars');
    } else {
      try {
        payload = JSON.parse(decodeURIComponent(escape(atob(dataParam))));
      } catch (err) {
        console.warn('[MM1] return-from-standalone: failed to decode ?data payload:', err);
        cleanUrl();
        return;
      }
    }
    if (!payload || typeof payload !== 'object') { cleanUrl(); return; }

    const nodeUrl = typeof payload.node_url === 'string' ? payload.node_url : null;
    const script  = typeof payload.script   === 'string' ? payload.script   : null;

    // Locate the target node — two fallbacks.
    //
    // Primary: match on node.data('url') === payload.node_url. `url` is
    // 'butterflydreaming.org/n/<uuid>' set at node creation (see
    // migrate_mm1.js / apply_mm.js) — the project's durable UUID-based
    // identity, stable across DB reimports. Node.js elementId is
    // DELIBERATELY NOT used as the identity — it's DB-instance-scoped
    // and regenerates on reimport.
    //
    // Fallback (MM2, 2026-07-11): structural default via hasModuleScript
    // + min(seq). Meaningful when there's no node_url AND the payload
    // script carries a %%bd_module directive — standalone was launched
    // from a direct URL, not from BD.
    //
    // KNOWN COVERAGE GAP: the `url` property is only present on nodes
    // created by the MM1+ migration scripts. Legacy corpus TextNodes
    // predate the UUID convention and have no url — BD-self deep links
    // to those nodes currently fail through to the module fallback and
    // often no-op. Backfilling url on the legacy corpus is a data-side
    // task (migration script), not a viewer.js change.
    let target = null;
    if (nodeUrl) {
      target = cy.nodes().filter(n => n.data('url') === nodeUrl).first();
      if (!target || !target.length) {
        console.warn('[MM1] return-from-standalone: no node matches url', nodeUrl);
        target = null;
      }
    }
    if (!target) {
      // MM2 (2026-07-11) — structural default lookup. Previously
      // `moduleId + '_1'` name-match; that broke the moment the DB naming
      // scheme changed (e.g. `_1` → `_001`). Structural rule: find any
      // TextNode carrying this module's script, pick the one with lowest
      // seq. Preferred key: `hasModuleScript` property (post-MM2 migration);
      // fallback: parse the module id from the node's text (pre-MM2 corpus).
      // Filters out gateway nodes so we land on a real content node.
      const moduleId = script ? parseModuleId(script) : null;
      if (moduleId) {
        const candidates = cy.nodes().filter(n => {
          if (n.data('type') !== 'TextNode' || n.data('gateway')) return false;
          if (n.data('hasModuleScript') === moduleId) return true;
          // Backward-compat pre-MM2: derive from text.
          return parseModuleId(n.data('text')) === moduleId;
        });
        if (candidates.length) {
          let winner = null;
          let winnerSeq = Infinity;
          candidates.forEach(n => {
            const s = n.data('seq');
            if (typeof s === 'number' && s < winnerSeq) {
              winner = n;
              winnerSeq = s;
            }
          });
          target = winner || candidates.first();
          if (target && target.length) {
            console.log(`[MM1] return-from-standalone: no node_url; using default via hasModuleScript+min(seq): ${target.data('name') || target.id()}`);
          }
        } else {
          console.warn(`[MM1] return-from-standalone: no TextNode found with hasModuleScript='${moduleId}' or %%bd_module ${moduleId}`);
          target = null;
        }
      } else {
        console.warn('[MM1] return-from-standalone: payload has no node_url and no parseable %%bd_module — nothing to navigate to');
      }
    }
    if (!target || !target.length) {
      cleanUrl();
      return;
    }

    // Is the target a module node? Determines whether we trust the
    // payload script at all.
    //
    // 2026-07-15 threat model: users typing free text into a producer
    // (BD chat card, EV script textarea before Op 2) → Copy Link →
    // receiver's cards populated with unchecked prose. Not a technical
    // security issue (no eval / no DOM injection), but a content-
    // moderation one: the corpus is curated, chat cards / scripts
    // should not leak arbitrary text through the link surface.
    //
    // Mitigation is asymmetric by target type:
    //   - MODULE targets  → payload.script is trusted. The producer's
    //     UI (EV, once Op 2 lands) constrains it to slider-derived
    //     changes to a %%bd_ directive template — structured, bounded,
    //     safe by construction. Shadow node.text, populate cards,
    //     auto-Player. This is the intended slider-tweak share flow.
    //   - NORMAL targets  → payload.script is IGNORED. BD's chat cards
    //     accept free-text typing (that's their whole point), so no
    //     equivalent producer-side constraint exists. Receiver falls
    //     back to the node's own DB text — same as if they'd tapped
    //     the node normally.
    //
    // Detection: `hasModuleScript` property (post-MM2 nodes) OR the
    // target's own text carries a `%%bd_module` directive (pre-MM2
    // backward compat).
    const isModuleTarget = !!(target.data('hasModuleScript') || parseModuleId(target.data('text')));

    // 1. Snapshot the target's current DB text BEFORE we (maybe) overwrite
    //    it, so we can also place that original on a chat card (see 5a).
    //    Also used as the card content for the normal-node case (5b non-
    //    module branch). The DB isn't touched by any of this —
    //    target.data('text', …) mutates only Cytoscape's local copy.
    const originalDbScript = target.data('text');

    // 2. (module-only) Shadow the local node's text so Player mode's
    //    auto-load sends the slider-tweaked script instead of the DB
    //    copy. Not persisted — a refresh without ?data= restores the
    //    DB text.
    if (isModuleTarget && script !== null) target.data('text', script);

    // 2b. Record Root as a real step FIRST, so the route the system believes in
    //     is "Root pressed -> this node clicked".
    //
    //     jumpToNode marks, dispatches by type and saves state — but creates NO
    //     card, which is exactly what is wanted: an arriving visitor should see
    //     the node they were sent to, not the panel history of a visit they
    //     never made. Root's card appears only if they press Local and actually
    //     go there, which is ordinary behaviour from that point on.
    //
    //     Without this the arrival pushed NOTHING onto the back-stack — there is
    //     no saveState anywhere in this flow — so Root was never a step, and the
    //     earliest thing Back could reach was the boot landing view.
    try {
      const rootForTrail = cy.nodes().filter(n => n.data('type') === 'root').first();
      if (rootForTrail && rootForTrail.length && rootForTrail.id() !== target.id()) {
        jumpToNode(rootForTrail);
      }
    } catch (e) {
      console.warn('[MM1] return-from-standalone: could not record Root as a step', e);
    }

    // 3. Navigate to the node (sets lastReadNodeId + activeNodeId + expands).
    enterNode(target);

    // 3a. Seed the breadcrumb bar (2026-07-15) with Root → target so a deep-
    //     link arrival doesn't leave the trail empty. The arriving user gets
    //     visible provenance (they're at `target` because they came in via
    //     the site's root) and a chip they can tap to jump back to Root.
    //     The Root→target edge gets the .deep-link-hop class → renders as a
    //     modest upward arc rather than a straight line, signalling "we
    //     jumped here, we didn't walk step by step". Subsequent chips added
    //     by normal tapping chain onto `target` with straight edges as usual.
    //     Skipped if Root isn't in cy for any reason (defensive).
    try {
      const rootNode = cy.nodes().filter(n => n.data('type') === 'root').first();
      if (rootNode && rootNode.length) {
        addYouChip(rootNode);
        addYouChip(target);
        const lastEdge = youCy.edges().last();
        if (lastEdge && lastEdge.length) lastEdge.addClass('deep-link-hop');
      }
    } catch (e) {
      console.warn('[MM1] return-from-standalone: breadcrumb seed failed', e);
    }

    // 4. (was: engage Chat mode) — 2026-07-15 removed. Chat is on from
    //    boot; no auto-Join. The user opts into pairing manually via the
    //    Join button after arriving.

    // 5. Force the visible N=1 local card into existence NOW — normally
    //    handleChatReady is deferred until the server's chat_ready message,
    //    but that's async and setChatText below would otherwise have no
    //    visible card to land in. Calling it here is idempotent — when
    //    the server's chat_ready later arrives, the same handler no-ops
    //    because top is already visible.
    if (typeof handleChatReady === 'function') handleChatReady();

    // 5a. (module-only) Preserve the original DB script on N=1 and
    //     create a fresh N=2 above it for the incoming payload script.
    //     Result (newest-on-top):
    //         N=2  ←  incoming (slider-tweaked) payload script
    //         N=1  ←  original DB script  (session-only access)
    //     Skipped when the two are identical (unedited return) to
    //     avoid a redundant duplicate card.
    //     Not run for normal-node arrivals — see 5b below.
    if (isModuleTarget) {
      const hasOriginal = typeof originalDbScript === 'string' && originalDbScript.length > 0;
      const originalDiffers = hasOriginal && originalDbScript !== script;
      if (originalDiffers && typeof setChatText === 'function') {
        setChatText(originalDbScript);
        if (typeof createCard === 'function') createCard({ kind: 'local' });
      }
    }

    // 5b. Populate the (now-topmost) local card.
    //   - MODULE target  → sender's payload script (slider-tweaked).
    //   - NORMAL target  → the node's OWN DB text. Mirrors the effect
    //     of a manual tap (routeNodeText → setChatText), so the
    //     arriving user sees the node's curated content in their chat
    //     panel without needing to tap. Sender's payload.script is
    //     deliberately NOT used here — see isModuleTarget block above.
    if (typeof setChatText === 'function') {
      if (isModuleTarget) {
        if (script !== null) setChatText(script);
      } else if (typeof originalDbScript === 'string' && originalDbScript.length > 0) {
        setChatText(originalDbScript);
      }
    }

    // 6. (module-only, 2026-07-15) Engage Player mode via the radio +
    //    setViewMode. setViewMode('player') calls loadModuleForNode
    //    (lastReadNodeId), which reads node.data('text') — now the payload
    //    script (shadowed in step 2) — and posts it to the iframe (fast
    //    path if same module, src swap + BD_READY otherwise).
    //    Non-module deep links stay in Nodes mode — no Player flash.
    if (isModuleTarget) {
      // Same pair as the auto-transition: the module surface is Create's.
      setViewMode('create');
      setModuleLayout(true);
    }

    // 7. Re-fit the graph. enterNode shows the neighbourhood but nothing in
    //    this flow calls runLayout, which is what normally ends in a fit, so
    //    the viewport kept whatever zoom it had at boot. Measured at
    //    1440x1000: 30 elements drawing 704x458 inside a 243px canvas, i.e.
    //    overflowing top and bottom — the graph looked half-size and high, and
    //    snapped right on the first click only because that made cytoscape
    //    re-render.
    //
    //    Skipped for module targets, which switch to Player and manage their
    //    own layout.
    if (!isModuleTarget) fitVisibleWhenSettled(cy, 'arrival');

    // 8. Arm the Local button's one-off "go to Root" behaviour. Set HERE, at
    //    the end, because enterNode above already called markReadNode — which
    //    is what clears this — so setting it earlier would arm and disarm in
    //    the same breath. The visitor's next navigation clears it again, so
    //    carrying on into the graph restores ordinary Back behaviour rather
    //    than leaving the button jumping to Root forever.
    rootIntroPending = true;

    cleanUrl();
  })();
}

window.addEventListener('DOMContentLoaded', init);

// iOS Safari bfcache: when the user presses the browser back button, Safari may
// restore a frozen JS snapshot (an earlier graph state) rather than navigating away.
// Force a reload in that case so the browser back button behaves normally.
window.addEventListener('pageshow', event => {
  if (event.persisted) window.location.reload();
});
