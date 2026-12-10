# Letters mode: survey and plan for removing pairing (2026-12-10)

This responds to the brief `Recoding BD to a letters mode.md`. It has two parts:
- **Part 1** lists everything that implements pairing, sorted into **Remove**,
  **Simplify** and **Ask**;
- **Part 2** is the plan for removing it, one step at a time.

**Nothing has been removed yet.** The work waits for William's approval.

Line numbers are for the tag `dyad-final` (commit 61e0a13), and they will
drift as steps land. The survey was done by three read-only searches (server,
client, text and data), and their key claims were then checked by hand.

## Where things stand

- **Live branch:** `remote-graph-view`. `main` stopped on 28 August and is an
  ancestor of the live branch, so it can be moved forward with nothing lost.
- **Archive:** tag `dyad-final`, pushed to GitHub. It holds the complete paired
  version.
- **Work:** branch `letters-mode`, in a second working folder,
  `/Users/williamstewart2/bd-letters`. The live site is untouched until William
  approves a switch.
- **Decided to stay:**
  - the device relay (`bd_relay.js`: Ancillary Viewer, and BD View's Device);
  - Copy Link, including links that carry text a reader wrote;
  - the whole curation path.

## Three facts that shape the work

1. **Pairing leaves nothing in the database.** There is no `:User` node and no
   session, partner or pairing property. All pairing state lives in the
   server's memory. So the data work is text only: helper messages and node
   wording.
2. **Much is already switched off.** Both breadcrumb strips, the partner's and
   your own, have been hidden since `BREADCRUMB_BARS = false`. `#buddy-latest`
   is already gone. "Local breadcrumbs" now means the **Local button** and its
   history, which stay.
3. **Three things a solo reader needs pass through pairing code**, so each needs
   a solo version rather than deletion:
   - **The "you are here" rings** (`renderMembership` / `renderMarks`): keep the
     local branch only.
   - **The Local button** (`updateBackBtn`): remove the Pair-button block inside it.
   - **The start-up handshake.** The client sends `enter_chat`, and the server
     replies `chat_ready`. That reply opens Root's reading for every reader.

---

# Part 1: the survey

## REMOVE: exists only for pairing

### Pair button and the pairing flow
- **The Pair control:** `#pair-control` and `#chat-btn` (index.html 329–337), and
  `togglePair` / `updateJoinButtonLabel` (viewer.js 14374–14439). Also the boot
  lines that show the button (18898–18899).
- **The pair code:**
  - client: `PAIR_STORE_KEY`, `storedPairCode`, `rememberPairCode`,
    `forgetPairCode`, `pairCodeToSend`, `pairCodePresent` (viewer.js 12187–12219);
  - server: `PAIR_CODE` and `pairCodeOk` (server.js 19–46);
  - the `PAIR_CODE` entry in `config.js` (on this machine only).
- **`pairUnlocked`:** a latch that is set when a reader reaches Conversations
  (viewer.js 1581–1593, 9082–9083).
- **`pairingState`:** a flag that tells about 25 places whether a pair is
  active (viewer.js 12731). With no pairing it is always false.
- **Client handlers** for `wait_state`, `paired`, `pair_denied` and
  `buddy_disconnected` (viewer.js 18687–18762), and their messages to readers.

### The partner's trail (remote breadcrumbs)
- **Sending your position:** `publishPosition`, `emitPosition`,
  `publishCurrentPosition` and `currentLocalViewIds` (viewer.js 8342–8429).
  Also the call at the top of `addYouChip` (8432).
- **The partner's strip:** `buddyCy`, `appendBuddyChip`, `panBuddyCyToLatest`,
  `resetBuddyBar` and their tap and zoom handlers (8617, 8698–8837, 12714–12729),
  plus `#cy-buddy` (index.html 29).
- **Server:** the `breadcrumb` message only forwards to the partner, through
  `sendToBuddy` (server.js 1577–1582, 2050–2053). Nothing logs it or records the
  journey.

### Where the partner is: Blue Node, Common, route view
- **The partner marks:** the whole Blue Node / Common / route-view block in
  `setupInteractions` (viewer.js 6735–7757, 7890–8055, 11353–11383,
  11973–11984).
- **The buttons:** `#bn-btn`, `#gn-btn` and `#clear-merge-btn`
  (index.html 265–279).
- **Partner-only node fetch:** `fetchNodeByUrl` / `addFetchedRows`
  (12124–12170). The only caller fetches a node for the partner.
- **Constants** for remote rings, halos and routes (viewer.js 1233–1305).
- **Leftovers of the retired Explore control:**
  - `sendExplore`, `handleExploreMsg`, and the `gn_mark` / `explore_denied`
    branch (7602–7638, 18704–18710);
  - the never-called `showSnapDialog` (8177–8207).
- **Server:** `gn_mark` (server.js 2125–2165).

### Cards between partners
- **Receiving:**
  - the `buddy_card` and `buddy_card_ack` handlers (viewer.js 18765–18773);
  - `prependPartnerCard` and the `'received'` card kind (9638–9672).
- **Sending:**
  - the Send button `#chat-send-btn` (index.html 69);
  - `sendTopLocalCard`, `fmtDeliveredAt` and `handleBuddyCardAck` (9906–9941).
- **Server:** `buddy_card` (2166–2189) and `sendSystemCard` (1601–1606). Every
  system card the server sends is a pairing message, for example "Partner
  joined" or "Partner not available".

### Server matching and state
- **Pairing state:** `waitingUser`, `pairedWith` and `inChat` (server.js 1504–1506).
- **The match:**
  - `ready_to_pair`, with its queue, code gate and same-device check
    (1960–2041);
  - `unpair` (2102–2124) and `leave_chat` (2086–2094, which no client sends).
- **Disconnect grace:** the period that holds a pair open after a disconnect.
  `GRACE_MS`, `schedulePurge`, `cancelPurge` and `executePurge`
  (1697–1766, 1904, 1858).
- **Device cookie:** `deviceId`, used only by the same-device check (1840–1847).
- **Helper sending:** `sendHelperByName`, `helpersByName` and `loadHelpers`
  (1520, 1616–1676). These are only used to send the three pairing helpers.
  The helper messages themselves stay in the database and the tools.
- **Already-dead code:**
  - `statusTextFor` has no callers;
  - `purgeStaleUsers` clears old `:User` nodes at boot, and none exist now.

### Text and styles
- **Helper messages that are entirely about pairing:**
  - `helper-no-partner-waiting`
  - `helper-paired-success`
  - `helper-partner-disconnected`

  They are in the database and in `helper_messages.md` (69–109).
- **Text shown to readers:**
  - "Your partner is not connected just now…" (viewer.js 7633);
  - "Your partner has moved…" (7679);
  - the 'Remote:' / 'Common:' labels;
  - 'Remote (N.M)';
  - the pair-denied messages.
- **CSS used only by the above:**
  - `#cy-buddy`, `#pair-control`, `#chat-btn`, `#bn-btn`, `#gn-btn`,
    `#clear-merge-btn` and `bn-alert-flash`;
  - `.card.received` and `.card-delivered`;
  - `#chat-send-btn`.

  Plus the Cytoscape styles `route-step`, `bridge-edge`, `buddy-gone` and
  `bn-edge`.

## SIMPLIFY: shared with solo use; the solo version is described

| what | solo version |
|---|---|
| `renderMembership` / `renderMarks` (viewer.js 7432–7578) | keep only the local branch: a white outline at `RING_LOCAL` on visible nodes, thicker on your centre |
| `scheduleBlueReassert` (called from 7 places) | a coalesced `renderMarks()`, renamed `scheduleMarkRepaint` |
| `updateBackBtn` (Local button, 10042+) | delete the Pair-button block (10066–10083); the rest stays |
| `restoreState` | drop its `exitRouteView()` call |
| `paintNodeButton` | it uses `bnBaseColour`, which lives in the Blue Node block: **move** the function, don't delete it |
| `refitBars`, `markReadNode`, `reassertMarks`, the `layoutstop` handler, `applySeqSignals` | drop the partner halves |
| `updateSendBtn` (9717–9902) | only line 9720 is pairing; the rest is module and View logic. Rename it, e.g. `refreshModuleState` |
| the dev-code input listener (11420) | keep `rememberCurationCode`; drop the `updateBackBtn()` call that exists to show Pair |
| `#pair-status` | it also shows the voice-download progress, so it **stays**, renamed `#speech-status` |
| **the card stack ("chat panel")** | **stays whole.** It carries reading, Sv, collage, module scripts, deep links and helpers. Only the partner parts listed under Remove go |
| server `sessions` map | stays (relay, idle reaper, corpus broadcasts); only its "Pairing state" heading changes |
| server `connectionStateRecovery` | stays (the relay needs it); drop the re-pair lines in the recovery branch |
| **the start-up handshake** `enter_chat` → `chat_ready` | the server just replies; drop `inChat` and "Partner joined". See Ask 7 for the names |

**Not tied to pairing:**
- **`sr_module.js` and `sr_editor.html`.** "Pairing" there means aligning
  words with audio.
- **The `{?}` / `{?✓}` markers** stay. Only a comment mentions a partner.
- **The "save flow reachable only when chat is inactive"** in the memory
  snapshot is dead code with no callers (`routeNodeText`, `setSystemText`).
  It is not pairing, so it is left alone. The real curator save is Sv, which
  does not depend on chat or pairing.

## ASK: William to decide

1. **"N connected" (`user_count`).** This is the count of readers online, shown
   in the status line. It is a presence signal, not pairing. Remove it? The
   status line itself stays, because modules write to it.
   **Recommend: remove.**
2. **The development notice (`showDevNotice`).** Its second paragraph is about
   pairing, and it has a pair-code field and a "request the pairing code"
   email link. Should it be deleted, or kept as one line saying "This is a
   development version"? **Recommend: keep the one line.**
3. **The copy-scope sentence** "Planned: readers working in a pair will be
   able to save new work…" (viewer.js 1093–1143). Delete it, or rewrite it for
   the letters mode in the future tense, e.g. "Readers will be able to write a
   response…"?
4. **The retired local breadcrumb strip** (`youCy` and related code). It has
   been switched off since the bars were retired, and it is not pairing.
   **Recommend: leave it**, because general clean-up is outside this work.
5. **Node wording that belongs to you.** Nothing will change without your say:
   - Entry **"Chat (In Pairs)"** under Methods. Its text is empty, its name
     implies pairing, and its siblings are Peer Counselling, Internet Anonymity,
     Toxicity Screening and Local Group.
   - The **Methods** text, which says "…restrict to anonymous session
     pairs…".
   - **Aims**, which says "between relaxed chat and peer counselling".
   - **Emotion**, which says "the emotions in the conversation".
   - **Symbolic**, which says "your conversational journey".
6. **"Settling Meditation"** says "Click 'Conversations' to start browsing". It
   has to change with the rename (to "Click 'Paths'…"). May I change those
   two words when the rename happens?
7. **The start-up handshake names** `enter_chat` / `chat_ready`. The brief says
   to avoid "chat" in new names. Should they be renamed on both sides, e.g. to
   `reader_ready` / `reading_ready`? It is a small, safe change.
8. **`helper-how-to`.** It says "…or your Remote once paired." Should I cut
   that clause from the database and from `helper_messages.md`?
9. **`nav_nodes_text.md`.** It is an old copy of the menu-node text from 21 July,
   full of pairing wording, and switching on one of its "write" flags would
   put that text back. Should I regenerate it from the database (there is a
   `bd_tool.js dump-nav-nodes`) or delete it? **Recommend: regenerate.**

## Useful for the letters mode later (kept, not deleted)

- **The card stack and its text entry.** This is the obvious place for writing
  a response.
- **`client_log`**, which forwards browser messages to the server log. It could
  carry response submissions.
- **The helper-message machinery** (`:HelperMessage`, `sync-helpers`). It is
  how the save notice could be written and kept.
- **`curationCodeOk`.** The curator's approval step for publishing a response
  could use the same check.
- **`sendHelperByName` and `sendSystemCard`.** These are removed, but they are
  in `dyad-final` if a server-sent notice is ever wanted again.

## Separate and urgent: not part of this work

The server runs any database query sent by any browser (server.js 2499–2506).
That includes queries that write or delete data. Reported to William on
2026-12-10, with a proposed fix on the live branch first.

---

# Part 2: the plan

**Every step:**
- is one commit on `letters-mode`;
- rotates the canaries;
- is pushed;
- is tested on the test server, then checked by William against the live site.

**Steps 1–4 and 7 change code only. Steps 5 and 6 change the database.** Their
Cypher is shown, and they run on the test database first.

**Switchover:**
1. `main` moves to `letters-mode`;
2. the live folder checks out `main`;
3. the database steps run on the live database (after a backup);
4. the server restarts at a time William chooses.

## Step 0: test set-up (no behaviour change)

- **Settings for the test server:** `server.js` gets two optional settings,
  `BD_PORT` (default 8080) and `BD_BOLT` (default `bolt://localhost:7687`), so
  a test server can run on **8081** against a **test database**.
- **The test database** is a second Memgraph container on port **7688**,
  restored from a fresh backup. It needs William's OK: it is new, and it uses
  memory.
- **Before anything is removed,** record how the app behaves now. This is the
  brief's check list plus:
  - the reading chunks;
  - Sv, Wr and Re;
  - collage;
  - module players, plus BD View and Device;
  - deep links;
  - speech;
  - Ink mode;
  - the journey arrows and the retrace hint.

## Step 1: no way to start pairing (client)

Remove the Pair control, the pair code, `pairUnlocked`, the Pair block in
`updateBackBtn`, and the `wait_state` / `paired` / `pair_denied` handlers.
Rename `#pair-status` to `#speech-status`.

- **Files:** viewer.js, index.html, style.css.
- **Check:** no Pair button; the Local button behaves as before; the voice
  download note still shows.
- **Undo:** git revert.

## Step 2a: the partner's trail (client)

Remove position sending, `buddyCy` and the partner's strip.

- **Check:** browsing, the Local button and Back behave as before. The server
  log shows no `breadcrumb` messages.

## Step 2b: Blue Node, Common, route view; rings to local only (client)

This is the largest step:
- remove the partner marks and their buttons;
- make the ring painter local only;
- move `bnBaseColour`;
- rename `scheduleBlueReassert`.

**Check:**
- the white rings on visible nodes and the thick ring on your centre;
- the thickened selected edge, the theme colours and the shapes;
- the journey arrows;
- Ink mode;
- a deep link arrival.

## Step 3: cards between partners (client)

Remove `buddy_card` handling, the `'received'` kind, the Send button and the
delivery acknowledgements. Trim `updateSendBtn`.

**Check:**
- reading cards, New, ↓ and ↑;
- Copy Link;
- Sv saves text;
- collage;
- module scripts and the Ancillary Viewer.

## Step 4: the server's pairing (server, needs a restart)

**Remove:**
- `waitingUser` / `pairedWith` / `inChat`;
- `ready_to_pair`, `unpair`, `leave_chat`, `breadcrumb`, `gn_mark` and
  `buddy_card`;
- the disconnect grace and purge;
- `deviceId`;
- `PAIR_CODE`;
- the helper sender and the system-card sender;
- `statusTextFor` and `purgeStaleUsers`.

**Change:** `enter_chat` just replies (renamed if Ask 7 says so).

**Check:**
- all of the above;
- the relay: BD View, Device and the AV;
- that no message reaches one browser from another (two browsers side by side).

**Undo:** git revert, then restart.

## Step 5: presence (if Ask 1 is yes)

Remove `user_count` and `get_user_count` on both sides; the status line keeps
module messages. **Check:** the status line still shows module status.

## Step 6: data (test database first; live database at switchover, after a backup)

The text changes depend on the Ask answers. The Cypher to be run:

```cypher
// remove the three pairing helpers
MATCH (h:HelperMessage) WHERE h.name IN
  ['helper-no-partner-waiting','helper-paired-success','helper-partner-disconnected']
DETACH DELETE h;
```

The `helper-how-to` change (Ask 8) is made in `helper_messages.md` and applied
with `bd_tool.js sync-helpers`, so the file and the database stay the same.
The node-text edits (Ask 5) are made only as William directs, with the
`bd_tool.js` write path (which backs up first).

**Undo:** restore the backup taken first.

## Step 7: text and styles

Remove dead CSS, the copy-scope sentence and the development-notice text (per
Asks 2 and 3), and regenerate `nav_nodes_text.md` (Ask 9).

## Step 8: Conversations → Paths

This is independent and can go at any point, as long as code and data change
together:

```cypher
MATCH (e:Entry {name:'Conversations'}) SET e.name = 'Paths' RETURN e.url;
```

- **What changes with it:**
  - viewer.js 5100 (octagon style), 5830 (retrace hint) and 5863 (journey
    arrows table);
  - `bd_tool.js` 899;
  - the Settling Meditation wording (Ask 6).
- **What stays:**
  - `display_name` and `label` are empty on this node, so only `name` changes;
  - the id and URL (`/n/7a3400f0-…`) are unchanged, so links keep working;
  - William's body text is left as it is.

The code and the database must switch together, so on the live site this
lands at switchover.

## Step 9: documents

- **`DOCS_INDEX.md`:** a short note at the top recording that pairing was
  removed, and that `dyad-final` holds it.
- **`CHANGELOG.md`:** one entry per step.
- **Docs that would mislead:** `PLANNING_REGISTER.md`, `CONTINUATION.md`, and the
  memory files (then the snapshot re-sync). Only what would mislead changes;
  old handover notes stay as the record.

## What the socket is still for afterwards

1. the device relay;
2. the start-up handshake;
3. the media file list;
4. browser log forwarding and the curator keepalive;
5. curation writes and their update broadcasts;
6. graph loading, through the query route (see the urgent item above).

Plain HTTP could replace 2, 3 and 6. It cannot easily replace 1 (devices
pushing to each other) or the broadcasts in 5. So the socket stays, and
moving to HTTP is not part of this work.
