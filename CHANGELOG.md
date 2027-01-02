# CHANGELOG

Human-readable running log of substantive work sessions. Newest entries at the top. Committed alongside the code, so `git log CHANGELOG.md` reads as a summary-of-summaries.

The full commit history in `git log` is authoritative; this file is the friendlier read.

---

## 2027-01-02 — Title view: the cluster's count is enlarged with the cluster (GREEN, build 2027-01-02o)

- **Asked for by the author.** The count under a cluster's name is drawn by the page, not the graph, so it did not grow with the enlarged row. The badge now reads the node's row scale (`_rowScale` in the node's scratch) and grows by the same amount.
- **Checked** at desktop size in the Tao Te Ching title view: 8.5 px (5 px before); looked at in a picture.

## 2027-01-02 — Title view: the row is enlarged when the grid is drawn small; gateway and title headings are white (RED, build 2027-01-02n)

- **Reported by the author:** on a desktop the cluster, gateway and title of the title view were very small. A long work's grid is fitted by shrinking the whole picture (the Tao Te Ching: to about half), and the row's three nodes, a fixed size, shrank with it. `handleTitlePageTap` now enlarges those three by the amount of the shrink (`rowScale`: at most 2.2 times, never wider together than the grid), so they are drawn at about their ordinary size. Class `row-node`; `exitSnakeView` puts the sizes back.
- **Also reported:** a title's card heading came out a dark red he could not read. A gateway's and a title's heading are now white, as a passage's already was.
- **Checked:** Tao Te Ching title view at desktop size: cluster 94 x 47 px, gateway 165 x 38, title 117 x 36 on screen (about half that before), all on screen, sizes back to 98 / 170 / 120 after BACK; at phone size 73 x 37, 129 x 30, 92 x 30. Headings of the title and the gateway measured white. Pictures looked at for both sizes.

## 2027-01-02 — The cluster in a work's row has a brighter outline (BLUE, build 2027-01-02m)

- **Asked for by the author.** Beside a gateway or a title the cluster's outline was drawn at the word-cloud strength (0.1), hard to see at the end of the new bright line. The cluster that ends a row line is now drawn at 0.5 (`CLOUD_ROW_OPACITY`, in `renderMembership`). Clusters beside a passage are unchanged.
- **Checked** at desktop size: 0.5 in the gateway view and the title view, 0.1 for the nine clusters beside a passage; the gateway view looked at in a picture.

## 2027-01-02 — A gateway shows titles only; the row of a work is joined by brighter straight lines (GREEN, build 2027-01-02l)

- **The author's decision, for clarity of operation:** a cluster shows gateways, a gateway shows titles, a title shows the parts. A gateway opened through a cluster no longer shows the work's passages in that cluster; they are found in the title's tableau, coloured. It shows the cluster, the gateway and only the titles that have a part in the cluster (his choice). A module gateway, which has no titles, shows its own nodes as before.
- **One row:** cluster, gateway, title, as in the title view; several titles stand in a column where the one would be. `handleGatewayClick` now builds this from the graph in the page (the database query it made is gone) with a preset layout. `gatewayTopPair` is no longer set by anything.
- **The lines** (`edge.row-edge`, `markRowEdges`): gateway to cluster and gateway to each title, straight, light grey, opacity 0.9, in the gateway view (with or without a cluster) and the title view. The gateway-to-cluster link is otherwise drawn invisible; in the title view it is what shows why the cluster is there, since no title is itself joined to a cluster. Kept bright against the word-cloud look by a rule placed after it.
- **BACK to a gateway view** rebuilds it through `handleGatewayClick(dest, { restoring: true })`, as a title view already was.
- **The first-time Helper card** lost its last sentence ("Or click the black text node directly ..."), which described the passages this view no longer shows.
- **Checked** at desktop and phone size: Tao Te Ching through Water/Reflection (cluster, gateway, one title in a row; title view with both lines; BACK returns the row), Thomas Hardy through Impermanence (four titles in a column), Kolam (module: its two nodes), Thomas Hardy from Quick Gateways (gateway and four titles, no cluster). Nothing off screen in any.

## 2027-01-02 — The cluster help line: one wording for every cluster (RED, build 2027-01-02k)

- **The author's word:** no special cases. Every cluster's card opens "Any diamonds below are gateways to works reflecting the topic <cluster name>.", whether it has many gateways, one or none. The singular form and the no-line case of build j are gone.
- **Checked** in a headless browser at desktop size: Water/Reflection, Snow (one gateway), Stars (none) and The Liminal all carry the same line.

## 2027-01-02 — A cluster's card opens with a line of help (BLUE, build 2027-01-02j)

- **Asked for by the author:** the first line of every cluster's script says what the diamonds under it are: "The diamonds below are the gateways to works reflecting the topic <cluster name>." Any description of the cluster follows on the next line.
- **`viewer.js`**, where a node's text is made into its card: the line is made there from the cluster's name and is not stored, so a new or renamed cluster has it at once. Singular wording for a cluster with one gateway; no line for a cluster with none (21 of 129 today), which shows its name as before. Browse only: Create shows the stored script.
- **Checked** in a headless browser at desktop size: Water/Reflection and The Liminal (plural), Snow (singular), Stars (no gateway, name only); the gateways sit below the cluster in each.

## 2027-01-02 — The dominant cluster: cancelled when a work outside it is opened; BACK rebuilds the title view (GREEN, build 2027-01-02i)

- **The rule, agreed with the author:** the cluster a reader pressed lasts through gateway, title and sections, and is cancelled when they open something that is not in it. Until now a gateway or title with nothing in the cluster only left it out of the picture; it was still remembered and came back at the next work that had parts in it. `handleGatewayClick` and `handleTitlePageTap` now clear it.
- **BACK to a title view** put the parts back without their grid, sizes or the cluster's colouring, because the saved view is a list of ids and leaving the view strips the styling. `restoreState` now rebuilds the view through `handleTitlePageTap(dest, { restoring: true })`, which pushes nothing on the history.
- **Checked** at desktop size: title, section 8, BACK gives 81 parts in 10 rows with 11 coloured and the cluster in the row; opening Leaves of Grass (nothing in Water/Reflection) and then the Tao Te Ching again gives the plain gateway view and a title view with no cluster.

## 2027-01-02 — The remembered cluster is forgotten on leaving the cluster-to-work chain (RED, build 2027-01-02h)

- **Reported by the author:** a work reached through a cluster, then Quick Gateways, then a work again "still remembers the former cluster".
- **`viewer.js`**, fresh-open branch of `advanceOrNavigate`: opening a node that is neither a cluster nor a text node (Quick Gateways, Paths, a family, an information page) clears `lastClusterNode` and `currentClusterColour`. Inside the chain (cluster, gateway, title, section) the cluster is kept.
- **Checked** at desktop size: through Water/Reflection the gateway and title views of the Tao Te Ching show the cluster; after opening Quick Gateways the same gateway shows gateway and title only, and its title view has no cluster and nothing coloured, also when reached again from a section.

## 2027-01-02 — Title view: the cluster is shown only when the work's parts belong to it (BLUE, build 2027-01-02g)

- **The author's decision.** The title view showed whichever cluster was visited last, even beside a work with nothing in it. Now, as the gateway view already does, it shows the cluster only when at least one of that title's parts is in it; otherwise the row is gateway and title. Unchanged while the curator is assigning parts to clusters.
- **Checked** at phone and desktop size: after Water/Reflection, the Tao Te Ching title shows the cluster (11 parts coloured); Song of Myself, The Voice and Clever Elsie, which have none in it, show no cluster; Dreaming of Li Bai and Zhuangzi, with one each, show it.

## 2027-01-02 — Title view: the gateway and cluster no longer vanish off the top (GREEN, build 2027-01-02f)

- **Reported by the author:** pressing a title node sometimes shows the gateway and the cluster, and sometimes ("I think immediately from a gateway") only the title and the sections, with the cluster's sections still coloured.
- **Cause.** The gateway view, when it has a cluster, sets a rule that holds the gateway and cluster above the content after every layout (`gatewayTopPair`). Every view builder clears it but one: `handleTitlePageTap`. So a title pressed straight from such a gateway view had its own row (cluster, gateway, title) overridden after the fit had framed it, and the two were moved above the frame. On a wide screen that is off the canvas; on a phone they stayed in sight, in a row of their own. Reached from a section the rule had already been cleared, so the view was right.
- **Fix.** `handleTitlePageTap` clears `gatewayTopPair`. Checked at desktop and phone size: cluster, gateway and title in one row above the sections, by either route.

## 2027-01-02 — Arrows on the first path; no flashing borders; reading-time wait restored (RED, build 2027-01-02e)

- **The author:** the arrow is "much better so remove all flashing borders and put in the flashing suggestion arrow on the earlier nodes ie up as far as Paths where there are too many choices to make an arrow sensible - revert the timing to the read estimate value as before".
- **`viewer.js`**: `BD_FLASH_NEXT({ name })` flashes only the arrow from the node being read to the named node. The ring flash and the working-out by sort of node are removed.
- **`next_step_hints.js`**: the table is ButterflyDreaming, Arriving, Settling, Settling Meditation (to Paths), Information, Aims, Methods. Other nodes get the heading flash only. `TEST_WAIT_S` is null again, so the wait is the reading time.
- **`style.css`**: the flash on a control's edge (VIEW) is removed.
- An already thick arrow gains at most 4 px (three times its width was 10.8 px at Aims).
- **Checked** in a headless browser at phone size on both routes: an arrow flashed at each of the seven nodes; none from Paths down to a section; no ring and no VIEW edge flashed anywhere. Not tried on a real phone.

## 2027-01-02 — For testing: the suggestion starts 5 seconds after a node is opened (BLUE, build 2027-01-02d)

- `next_step_hints.js`: `TEST_WAIT_S = 5` bypasses the reading-time wait. `null` restores it.

## 2027-01-02 — On trial: the arrow to Arriving swells, not Arriving's ring (GREEN, build 2027-01-02c)

- **The author:** the heading flash "works well", the flashing next node "less well", and "they do not work well together: the first says you are here, the second this might be where you wish to go ... try flashing the actual arrow to it. Try on Arriving to start with".
- **`viewer.js`**: `BD_FLASH_NEXT` takes `arrow`; the line from the node being read to the suggested node swells to three times its width, on the same timing as the ring. **`next_step_hints.js`**: table `ARROWS`, holding ButterflyDreaming only. Every other node is unchanged.
- **Checked** in a headless browser at phone size: arrow 1.8 px at rest, 5.3 px at the peak, back to 1.8 px; Arriving's ring unchanged throughout; seen in a picture near the peak.

## 2027-01-02 — Development notice: "if you wish" added (RED, build 2027-01-02b)

- Now: "Please use the FEEDBACK button at the bottom of the main window if you wish to anonymously send us some feedback."

## 2027-01-02 — The development notice asks for feedback (BLUE, build 2027-01-02a)

- **The author's words**, under the title "This is a development version": "Please use the FEEDBACK button at the bottom of the main window to anonymously send us some feedback." The welcome sentence is gone. `viewer.js`, `showDevNotice`.

## 2027-01-01 — The two flashes on every node (GREEN, build 2027-01-01n)

The state before this is tagged `before-flash-on-every-node`.

- **The author:** "let's implement that flashing scheme on every node now".
- **Heading.** On every node a reader opens, the name in the card's heading dims and returns three times.
- **What to press next.** After the reading-time wait, the ring of the suggested node swells once every five seconds. `viewer.js` works out the suggestion (`window.BD_FLASH_NEXT`, replacing `BD_FLASH_NODE`): the author's script for the first path (table `NEXT` in `next_step_hints.js`), else the authored thick arrow, else by the sort of node: a cluster's Gateways, a gateway's title node, a title's first section, a section's dotted arrow. Several nodes can flash together.
- **A control as the suggestion.** At Settling Meditation the edge of VIEW swells the same way (`.hint-flash` in `style.css`, table `CONTROLS`).
- **Not on screen yet.** If the suggested node is hidden behind a first-visit notice, it is looked for again every 3 seconds, 20 times.
- A node with no script, arrow or sort (Paths, the families) gets the heading only.
- **Checked** in a headless browser at phone size by walking ButterflyDreaming, Arriving, Settling, Settling Meditation (VIEW's edge 0 to 3 px and back; off once VIEW is pressed), Information, Aims, Methods, then Paths, Spirit, Elements, Water/Reflection (three Gateways flashed), the Tao Te Ching gateway (its title node), the title (section 1), sections 1 and 2 (sections 2 and 3). Not tried on a real phone.

## 2027-01-01 — The heading's name dims three times; its colour is left alone (RED, build 2027-01-01m)

- **The author:** "3 seconds will do ie 3 flashes", and "just dim the text that is there as then it remains the same colour as the node title text on the graph".
- **`style.css`**, **`next_step_hints.js`**: the name fades to a fifth of its strength and back, once a second, three times. The strip no longer lightens and the name no longer turns white.

## 2027-01-01 — The card's heading flashes when the node is opened (GREEN, build 2027-01-01k)

- **The author:** "to further guide the reader ... flash the headings in the Script Panels ... once per second for 5 seconds".
- **`next_step_hints.js`**, **`style.css`**: when a node in the table is opened (ButterflyDreaming, for now), the heading strip of its card lightens and darkens once a second for five seconds, with the name in white meanwhile. Brightness, not hue; no movement under reduced motion.
- **Checked** in a headless browser at phone size: the strip's shade moved between dark and light at quarter-second samples, and was as before after 6.5 seconds.

## 2027-01-01 — Reading rate for the flash's wait raised to 300 words a minute (RED, build 2027-01-01j)

- **The author:** "to be sure it starts flashing before reader finishes - try 300 words per minute". `next_step_hints.js`: 0.2 seconds a word (was 0.3). About 65 seconds for the ButterflyDreaming text.

## 2027-01-01 — The flash waits about as long as the text takes to read (BLUE, build 2027-01-01i)

- **The author:** "delay the onset of the first flash by a very approx estimate of the time taken to read the text in the node".
- **`viewer.js`**: the `bd:node-read` event carries `words`, the number of words of prose in the node's text (link marks and directive lines left out).
- **`next_step_hints.js`**: the wait is 0.3 seconds a word (about 200 words a minute), never under 5 seconds nor over 3 minutes. For the ButterflyDreaming text that is about 97 seconds.
- **Checked** in a headless browser: ring still at 7 s and at 95 s, thickening at 98 s.

## 2027-01-01 — The ring thickens once every 5 seconds (GREEN, build 2027-01-01h)

- **The author:** "it needs to thicken less often, perhaps only once in every 5 seconds".
- **`viewer.js`**: one swell and back lasting 1.6 seconds, then the ring at its ordinary width for the rest of each 5 seconds.

## 2027-01-01 — The flash is gentler and slower, and for now shows every time (RED, build 2027-01-01g)

- **The author:** "make it more subtle and about every 3 seconds", and "for the time being every time".
- **`viewer.js`**: the ring swells to 3.5 px (was 7) once every 3 seconds (was 2.2).
- **`next_step_hints.js`**: `TIMES` is `Infinity` for the time being, so the flash is there on every visit; 1 is once per browser.

## 2027-01-01 — The hint boxes are gone; the suggested next node flashes slowly (BLUE, build 2027-01-01f)

- **The author:** the hint boxes "don't really work very well. Please take them away. Instead let's try a slow flash of the border of the suggested next node or button". On trial at the first step only: Arriving, after ButterflyDreaming is pressed.
- **`next_step_hints.js`**: the box and its lines are removed. What is left is a table of node to next node (one entry) and the timing: 5 seconds after the node is opened, once per browser. `?hints=1` still forgets what was shown.
- **`viewer.js`**: `window.BD_FLASH_NODE(name)` and `window.BD_FLASH_STOP()`. The white ring the node already wears swells from 0.8 px to 7 px and back every 2.2 seconds. Width, not colour; a steady wide ring for a reader who has asked for reduced motion. `BD_THICK_ARROW_TARGET` is removed with the box.
- **`style.css`**, **`feedback_card.js`**: the box's styles and the card's wait for it are removed.
- **Checked** in a headless browser at phone size: ring ordinary at 3 s, swelling and thinning from 5 s (4.8, 7.0, 3.9, 0.8, 3.0 px at half-second steps), ordinary rings back once Arriving is pressed; seen in a picture near its widest. Not tried on a real phone.

## 2027-01-01 — The hint box offers one suggestion, and has no buttons (RED, build 2027-01-01d)

- **The author:** no Back button on the hint box; one suggestion only; beneath it, that any other visible node or BACK 1 or BACK 2 will do; and "the suggestion will be the thick arrow if there is one".
- **`next_step_hints.js`**: the box is one line and, in smaller type, "Or any other visible node, or BACK 1 or BACK 2." The links to Information and "How do I?" and the GO BACK button are gone. For a node the table names, a thick arrow leaving it on the screen decides the line ("Press Methods." at Aims); with none, the table's line is used, and each is now a single suggestion. Settling Meditation keeps "Press VIEW." whatever the arrows say, and the hints by sort of node keep their own lines.
- **`viewer.js`**: `window.BD_THICK_ARROW_TARGET()` names the node an authored thick arrow (`reader_route` or `route_strong`) points to from the node being read. The open-a-node-by-name event added for the links is removed.
- **Checked** in a headless browser with real presses along both paths and at a cluster.

---

## 2027-01-01 — Hints by sort of node: cluster, gateway, title node, section (BLUE, build 2027-01-01c)

- **The author:** once a reader has chosen a path they can manage until they press a cluster; from there they need help down to the text.
- **`next_step_hints.js`**: four hints that go by what a node is, not by its name: a cluster ("Press a Gateway to seek a text."), a work's gateway, its title node, and a numbered section. Each is shown once per browser for the sort, so the second section read has none. `viewer.js` says what sort a node is (`kind` in the `bd:node-read` event); only seed texts count, so a module's node or a response gets no hint.
- **Checked** in a headless browser with real presses: cluster, gateway, title node, first section (each hint), second section (none).

---

## 2027-01-01 — What to do next: hint boxes on the first path; a FEEDBACK button (GREEN, build 2027-01-01b)

- **The author** asked for hand-holding sooner: a box that appears a few seconds after a reader opens a node, the first time, saying what to press next; and gave the script for Root, Arriving, Settling, Settling Meditation, Information, Aims and Methods.
- **`next_step_hints.js`** (new). The script is one table: a node's name and its line. Each hint shows 5 seconds after the node is opened, once per browser per node (two constants, `TIMES` and `DELAY_S`). Under the line, in smaller type, the places help is to be found (Information and "How do I?"; Aims and Information on Methods), which open when pressed, and a small GO BACK that presses BD's own BACK and is left out where BACK has nowhere to go. `?hints=1` shows them all again.
- **Where the box is:** directly under the Back row. At the foot of the screen it covered the nodes a hint names (seen on a phone in the Methods view).
- **Nothing at arrival:** Root is reported as read when the page opens, before the reader has pressed anything. That report now carries `primed`, and the hint waits for a real press.
- **FEEDBACK** is now a small button in the bottom row, fourth after COPY LINK, SAVE IMAGE and DRIFT. The way in from the response sheet is gone: the sheet carries one line pointing to the button. The feedback card waits while a hint is showing.
- **Checked** in a headless browser at phone and desktop sizes: silent at arrival; each line of the script after a press; once only; the links and GO BACK; the FEEDBACK button. 171 tests pass. **Not checked:** a real phone.

---

## 2027-01-01 — Anonymous feedback about the site, and how far sessions get (RED, build 2027-01-01a)

- **The author** wants to know whether the interface is too forbidding for a new reader, and asked for a way for readers to send feedback or suggestions.
- **`feedback_card.js`** (new). A small card asks one question, once per browser, after a reader has opened four different texts: "Finding your way around?" with EASY / SOME TROUBLE / LOST. One tap sends the answer. The card then offers a box for a line of words, which is optional, with the button "Send anonymous feedback". It is not offered to a browser holding the curation code; `?feedback=1` shows it at once.
- **Feedback is not a response.** It is a private note to the author and nothing is published, so it has its own card and is not sent through RESPOND. A quiet line at the foot of the response sheet opens the card at any time; no button was added to the main screen.
- **Words** are stripped on the page by the checks, and again on the server by server model 1, before they are kept (private folder) and emailed to the author. If the removers cannot finish, the words are not kept.
- **How far sessions get** (`session_count.js`): a second private file, one line per day, numbers only: sessions that opened a second text, five texts, ten texts, pressed VIEW, pressed RESPOND, and the three answers. Each step once per session, and only for sessions the day count counted.
- **Checked:** 171 tests pass (one new). In a headless browser: the card on desktop and phone sizes, the tap, and a send carrying a made-up name and email address, which arrived stripped. A pretend outside visitor over the polling transport gave the expected numbers, each step counted once. Test lines were removed afterwards. **Not checked:** a real phone.

---

## 2027-01-01 — The landing page can tell when BD is unreachable (server only; canaries unchanged, BLUE, build 2026-12-31b)

- **The author** asked whether the .org page could check BD and say so when it is offline, without overriding a planned-maintenance note.
- **`server.js`**: a new route `/alive` answers `ok` with a CORS header and no caching. It reads and writes nothing.
- **The landing page** (its own repository) asks that route when it opens, twice before deciding. If BD cannot be reached, the connection line reads "Short maintenance disconnection. Please try again soon." and the dot changes state. The check runs only while the line is in its normal state, so a note written by hand stays.
- **Checked:** the route through the public address; the page in three cases on a local copy (BD up, route unreachable, a planned note showing). **Not checked:** a real outage.

---

## 2026-12-31 — A day count of connection sessions (server only; canaries unchanged, BLUE, build 2026-12-31b)

- **The author** asked for a file recording the number of connection sessions against the date, with no other detail, leaving out his own connections from the house.
- **`session_count.js`** (new). Each fresh connection from a reader's page adds one to today's line in `session_counts.csv` in the private data folder: a date and a number, nothing else. A reconnection inside the recovery window is the same session; a reload is a new one, so the figure is sessions, not people.
- **Left out:** this machine and the house network; the house's public address, which the server learns from Cloudflare and checks again every half hour; and any address in a private ignore list, read again whenever it changes.
- A visitor's address is compared in memory and dropped: never written, never logged.
- **Tests:** `response_tests/session_count.test.js` (5). Checked live: a connection from the house by the public address and one from this machine were not counted; a pretend outside address was (then cleared).
- "How RESPOND works" (node text): the two sentences on the report notice removed from point 7 at his word; the notice on each card and "Getting more involved" already cover it.

## 2026-12-31 — The chosen mode is told by light and dark; a words-only collage empties the module frame (build 2026-12-31b, BLUE)

- **The author** reported the drone's steppers showing at Settling Meditation after pressing Back from the drone node, and then found he had been in Create, not Browse: "its easy to confuse the buttons if your green vision is not good because the non selected button appears bigger".
- **The mode control.** The chosen radio was a green disc and the other a white one, and white is the brighter. Now the chosen mode is a dark chip with gold type and a filled dot; the other is plain type with a thin hollow ring. No hue is involved.
- **The stale steppers.** Settling Meditation is a collage of words only. In Create, a collage with no picture loaded nothing into the module frame, so the frame went on showing the module of the node before. It is now emptied (which also stops that module's sound).
- Checked headless: both modes photographed at 375 wide; after drone, Back, Back to Settling Meditation the frame is empty. The stepper fault itself was not reproduced on screen there (the frame stayed hidden in the test page), so the fix rests on the cause found in the code.

## 2026-12-31 — "Gateways" renamed "Quick Gateways" (build 2026-12-31a, GREEN)

- **The author** asked for the node's title to be changed. Three places in `viewer.js` styled that node by its name; they now read the name from one constant, `GATEWAYS_NAME`, so the styling followed the rename. Database backed up first. Checked headless: the node keeps its circle and its look under the new name.

## 2026-12-30 — "Getting more involved" added beneath "How do I?" (content only, build unchanged)

- **The author** wrote three further questions (reporting a fault or mistake, helping to design a media module, offering support) and wanted them marked as more advanced. A card has one size of type, so they went into a node of their own beneath "How do I?". Point 7 of "How do I?" now names "How RESPOND works", since two nodes hang beneath it. Database backed up first.

## 2026-12-30 — Back 1 in the middle (build 2026-12-30k, RED)

- **The author:** "the first order Back button centred with the script panel and very slightly bigger than now. The second order Back button to its left and slightly smaller than now."
- Back 1 is 42px high with a 12px name (was 38 and 11); Back 2 is 34px with a 10px name. On a wide screen Back 1's middle is the middle of the page, Back 2 ends 6px to its left, and the retrace hint follows Back 1 on the right. On a phone the pair stays beside VIEW: VIEW begins just past the middle, so there is no room to centre it.
- The name a Back button shows is a node's name and keeps its own capitals; only the heading ("BACK 1 TO:") is in capitals.
- Measured headless at 1100 wide (Back 1 centred on 550) and 375 wide, with Back 2 forced on to see it.

## 2026-12-30 — "How do I?" and "How RESPOND works" added to the graph (content only, build unchanged)

- **The author** drafted a plain guide to using ButterflyDreaming and, with it, a short account of what happens to a response; both were agreed and added at his word.
- "How do I?" hangs from Arriving by a dotted side link, as Information does; "How RESPOND works" hangs beneath it. Both carry the date 30 December 2026. Database backed up first.
- Checked headless by the node's own link: the text shows in the card and the daughter node is drawn beside it. Their places in Arriving's view are the author's to set.

## 2026-12-30 — No wait before responding (setting only, build unchanged)

- **The author:** "just remove the wait - if it gets to look like users are responding without reading then we can think again but for the time being i think its best that they can see all the time that responding is possible."
- The live setting for the time a node must be open is now 0 (the built-in value stays 60, and the mechanism and its tests are untouched). RESPOND shows on arrival and SEND is ready when the box opens. Server restarted; checked headless.

## 2026-12-30 — RESPOND appears after the wait; SEND is ready at once (build 2026-12-30j, BLUE)

- **The author** corrected the entry below: "It is the Response button that should not appear - the user should not be forced to wait once they are started on the process of responding."
- The RESPOND button now appears only when the node has been open for the time the server asks. The box then opens with SEND ready. Build i's hiding of SEND is undone (the inactive SEND with its line remains only as a net for a box opened early).
- Checked headless: RESPOND absent on arrival and present after the minute, the buttons beside it do not move, and SEND is active when the box opens.

## 2026-12-30 — SEND appears when it can be used (build 2026-12-30i, GREEN)

- **The author:** "Its better if the button just doesnt appear till it usuable."
- In the response box SEND was greyed, with a line asking the reader to wait, until the node had been open for the time the server asks. Now SEND is simply not shown until then, and the line is gone. It keeps its place, so the character count beside it does not move when it appears. The server's own clock is unchanged.
- Checked headless: not visible on opening the box, visible after the minute.

## 2026-12-30 — The rest of the short buttons in CAPITALS (build 2026-12-30h, RED)

- **The author** expected every button to be in capitals; the response box and the small dialogs had been left.
- Now in capitals too: the response box's SEND, CLOSE, BRING IN FROM CARD and a draft's OPEN / DELETE; the Device sheet's buttons; the buttons of the small dialogs. Left as sentences: the notice's agreement button, "Go back to my response", and the microphone button, whose label is a running status.
- BD's own messages that name a control now write it in capitals ("SEND will be ready…", "press BACK…").

## 2026-12-30 — Control names shown in CAPITALS (build 2026-12-30g, BLUE)

- **The author:** guidance text names a control in capitals, so the controls themselves should read the same; and for the top row, "make top row type and or padding round the text less".
- BROWSE, CREATE, SPEAK, NEW, COPY LINK, SAVE IMAGE, DRIFT, RESPOND, BACK, VIEW, COLLAGE, DEVICE and View's own BACK / SPEAK / COPY are shown in capitals by `text-transform` (the markup and the scripts that rewrite labels are untouched).
- Top row: the type stays 10px; the padding inside and between the two pills is less. Bottom row: 10px type and 5px side padding, and Save image and Drift moved left a few pixels.
- Measured headless at 375, 390 and 1100 wide: SPEAK ends 21px before the code box on a 375-wide phone; the bottom three end at 215px, before the stepper column (about 227px). The buttons inside the response box are not changed.

## 2026-12-30 — The voice says "new" for NEW (build 2026-12-30f, GREEN)

- **The author** chose to write button names in capitals in BD's guidance text, so a reader can match the words to the controls, and asked for the voice to be tested on them.
- Tested through espeak (the phonemiser the voice uses): BROWSE, CREATE, SPEAK, BACK, VIEW, RESPOND, DRIFT, COLLAGE, COPY LINK and SAVE IMAGE are read as words; NEW was spelled out. `speechTextFrom` now turns the whole word NEW into "New" before speaking. Not heard through BD's own voice by me.

## 2026-12-30 — View shows the card on screen (build 2026-12-30e, RED)

- **The author:** "the View button should always show what is in the current script window as per the appropriate representation of it (text, music, image or collage)".
- Until now View followed the card only when it held a collage. Now a card of the reader's own (New) on top, with something in it, is what View presents: a script shows its module, words show large as text. With the node's own card on top, View is as before.
- Checked headless: a Kolam script in a New card on a passage of a work gives the Kolam in View; words in a New card give those words; a module node, and Browse on a text node and a module node, are unchanged. The pictures themselves could not be seen (no WebGL there).

## 2026-12-30 — Lorenz and Shan Shui run to the bottom too (build 2026-12-30d, BLUE)

- **The author:** "Lets be consistent so make the stepper colums extend to same extent as the Kolams".
- The frame of a Lorenz or Shan Shui module on its own now ends 4px from the bottom of the page, as a Kolam's does, and each keeps its picture in place on a phone by the same `--bd-bottom-extra`. A collage is still left as it was.
- Measured headless at 390 wide (all four modules) and 1100 wide (Lorenz).

## 2026-12-30 — A Kolam's stepper column reaches the bottom; Drift sits against it (build 2026-12-30c, GREEN)

- **The author:** in a Kolam that is not in a collage the stepper column could run to near the bottom of the page, and Drift belongs next to the steppers it holds still.
- The frame of a Kolam or Kolam 3D on its own now ends 4px from the bottom of the page (it ended 37px up). On a phone the module is told how much was added (`--bd-bottom-extra`), so the picture keeps its place and the column gains the height (33px, about a third of a stepper more). On a wide screen the picture grows with the frame.
- Drift's right edge is placed 6px left of the column's left edge, measured from the module's own page. Where no column is found, and in a collage, it keeps its place beside Save image.
- Measured headless at 1100, 390 and 375 wide. NOT seen on a real iPhone by me; headless has no WebGL, so the picture itself was an empty square.

## 2026-12-30 — One layout at every width; Drift and Save image swapped (build 2026-12-30b, RED)

- **The author:** the phone positions are right, so use them on the desktop too ("no point in having two schemes if one is okay"); and swap Drift and Save image so Drift is the one next to the stepper column.
- The code box, S / W / R and the readers number are in the top row after Speak at every width; Drift and Save image are small and beside Copy Link at every width. Order in the bottom row: Copy Link, Save image, Drift.
- Measured headless at 1100, 390 and 375 wide: nothing overlaps.

## 2026-12-30 — Phone layout: the bottom row and the code row (build 2026-12-30a, BLUE)

- **The author** asked for these after looking at his iPhone.
- **"N readers" at the bottom left is retired.** The number alone now shows after the R button in the code row, in 9px type with no frame, and only while the code is entered. The strip that held it remains for a module's error message and sits above the bottom row.
- **Copy Link is at the left edge** (the panel's edge on a wide screen). Nothing measures its place any more.
- **On a phone, Drift and Save image** are the size and type of Copy Link and sit immediately to its right, clear of the module's stepper column, which they used to cover. On a wide screen they are unchanged.
- **Sv, Wr, Re are S, W, R.** On a phone the code box and these buttons are smaller and sit in the top row to the right of Speak (Speak moved 14px left); the status words take the line below. This replaces the rule that did so only between 560 and 767px.
- Measured in a phone-sized headless browser at 390 and 375 wide: nothing overlaps. NOT seen on a real iPhone by me.

## 2026-12-29 — A test response is named "Test" (server only; build unchanged, 2026-12-29l, GREEN)

- **The author:** a response whose first word is "Test" (any capitals) is to be named "Test" with the time and date, so he can see which responses to delete.
- `response_publish.js nameFor(sent, name)`: when the first word of what was sent is "test", the node is named "Test" in place of "An edited response"; the time is added as before ("Test, 29 Dec 2026, 16:42 UTC"). "Testing" and "Tests" do not count. Used where the chain publishes, where a referral is stored, and where the trial page keeps a rewording for publishing.
- No page file changed, so the canary did not move. 165 tests pass.

## 2026-12-29 — Sv saves a text node (build 2026-12-29l, GREEN)

- **The author:** "BD is telling me that even with curation code present i cannot edit a text node - its better if i can".
- Sv took only Root, Entry, Family and Cluster nodes and answered "cannot save TextNode nodes". It now saves a text node too, with the curation code, in Create. The server finds a text node by its permanent address and never by its name (most have none, and names are not unique).
- A text node that is itself a collage can be saved; a collage assembled in the card over some other node is still refused.
- The text as it was before any Sv save is now kept, one line each, in a private file outside the project folder, so a wrong save can be put back.
- Checked in a browser: Sv on bd_Collage_001 with its text unchanged answered "saved", the server logged the save by address, the old text was kept, and the node reads as before.

## 2026-12-29 — A reader may set the pauses in a collage's words; one pause up to 300 seconds (build 2026-12-29k, RED)

- **The author:** "If words are changed then it should be up to the reader to reinsert any desired pauses"; "Make max single pause time 300 seconds ... to allow for proper meditation."
- `viewer.js`: one `%%bd_pause` may now last 300 seconds (was 60).
- `media_settings.js` `withPauses`: where a collage's words are the node's own, unchanged, the reader's pause lines are taken: each 0.1 to 300 seconds, at most 40, at most 30 minutes in all. One over a limit is left out. No model reads them: a pause is a number. Where the words are changed and reworded, every pause goes.
- `response_publish.js`: a published pause may have a fraction.
- Checked on the live server: the Settling Meditation with one pause made 120 seconds and one 999 gave a variation with the first kept and the second left out, the words untouched. 164 tests pass.

## 2026-12-29 — A collage's changed words are reworded like any response (build 2026-12-29j, BLUE)

- **The author:** "why is the text node part of a collage being enforced not to vary"; "Treat the collage text exactly as the ordinary text ie reword it. If it has not actually changed then do not reword it"; "Make the cap 1500 char". This replaces his 27 December decision that a collage's words stay the node's own.
- `media_settings.checkCollage` hands back a block of words the reader changed (`texts`) and takes the reworded words in (`check(script, parent, { texts })`). Unchanged words are not offered. Words over 1,500 characters, or emptied, are not used: the node's own stand. A change to the pauses alone is not a change.
- `server.js` `rewordCollageText`: the changed words go through the whole chain as a response to the same node (checks, name reader, safety check, both removers, judge, rewording), and what the rewording gives stands in the collage. Declined words decline the whole response; a part that cannot answer holds it. A fixed sentence added for an invitation is taken off.
- `response_decide.js`: the same fail-closed rules as for words inside a tune.
- Checked on the live server (local models): changed words came back as the editor's account in the collage's text block, 31 s extra; unchanged words were not reworded. 163 tests pass.

## 2026-12-29 — A collage can save its settings (build 2026-12-29i, GREEN)

- **The author:** "the .abc first then the collages".
- `media_settings.js` `checkCollage`: a response from a collage node in Create carries the whole collage. Each module's block is held to that module's own table, exactly as on a module node. The pieces and their order, every block of words (his decision of 27 December) and the collage's own timing lines stay the node's own; a collage with different pieces is refused. The script is rebuilt: the node's frame, each block written from its table.
- `response_publish.js` `scriptCollage`: the shape a published collage script must have. `stripFixed` finds a collage as it finds a module script.
- `viewer.js` `BD_COLLAGE_ON_SCREEN`: the collage as set, read from the top card, only while it is playing. `response_box.js` sends it; the notice says the picture or sound will be saved. In Browse a collage sends words only, as a module node does.
- New words inside an ABC tune that sits in a collage are left out (they are screened only on an ABC node of its own).
- Kolam 3D: a script from before 19 October that says `step_pitch` is rebuilt with the `stretch` the module reads from it, so the figure is the same.
- **Fault mended in `viewer.js` (`mergeExploredValues`):** a grammar's `%%bd_rule` lines share one directive name, so after any stepper press on Fractal music or Drone the card's rules all became the last one. A rule line is now matched by its letter too.
- Checked: all four collage nodes come through unchanged; in a browser a Drone stepper press in a collage reaches the card with both rules intact and the check names the one change; a trial on the live server gave a publishable variation with the changed words put back; a spam-like send from the collage as a reader was declined by the chain. 161 tests pass.

## 2026-12-29 — Words inside an ABC tune are screened and kept (build 2026-12-29h, RED)

- **The author** (27 December): comments inside a tune are "handed to the normal screening but still remain as comments"; titles, composers and lyrics the same; not put into the editor's voice. Today: "the .abc first then the collages".
- `media_settings.js`: `checkAbc` hands back a reader's new lines of words (title, composer, lyric, comment) instead of dropping them, and takes them back from the screening (`check(script, parent, { words })`). At most 24 new lines, 120 characters each, none with a character a script may not hold.
- `server.js` `screenTuneWords`: the lines are read together by the checks of the page, the name reader, the safety check, both removers and the local judge. No outside service reads them and nothing rewords them. A line anything was taken from goes out whole. If the safety check or the judge declines them, the whole response is declined. Run only once a judge has passed the response itself.
- `response_decide.js`: tune words declined, referred or not screened never lead to publishing; a part that could not answer holds the response.
- The trial page shows how many lines were kept and left out.
- Checked on the live server with the local models: four innocent lines all kept (6.5 s); of four lines, the one with a name and address and the one with a phone number were left out and the other two kept; two abusive lines declined the response. 157 tests pass.

## 2026-12-29 — Fractal music, Drone and ABC can save their settings (build 2026-12-29g, BLUE)

- **The author:** carry out the remaining media work so Respond works on all the media.
- `media_settings.js`: tables for `bd_M_Fractal`, `bd_M_DroneFrac` and `bd_M_ABC`. Fractal music and Drone write their grammar as `%%bd_axiom` and `%%bd_rule` lines; any grammar from F + - X Y Z A B is taken. A Drone sample is a name on BD's own list and nothing else. An ABC tune passes only if every piece of it is recognised music (`checkAbc`): header lines X M L Q K, notes, rests, bars, chords, ties, slurs, tuplets, chord names; one tune, at most 4,000 characters and ten minutes.
- Words inside a tune (title, composer, lyrics, comment lines) are kept only where the node answered has the same line; a reader's new ones are left out. Screening them so they can stay is not built.
- `response_publish.js`: a published script may carry a rule line and a root note.
- A response on a collage node goes as words only; the notice says so. Collages cannot save settings yet.
- Save image is not offered on a music module. The notice's wording covers sound as well as pictures.
- Checked: each seed is unchanged by its own table; in a browser each module answers with its live script in Create; trials on the live server gave a variation for each. 155 tests pass.

## 2026-12-29 — The opening card has its own heading (build 2026-12-29f, GREEN)

- **The author:** the opening card and the Root text both had the heading "ButterflyDreaming".
- The opening card is now headed "ButterflyDreaming Welcome Message" (`ROOT_BOOT_LABEL` in `viewer.js`). The Root node, its name on the graph and its own card are unchanged.

## 2026-12-29 — The emails to the curator show the response (no build change)

- **The author:** "i need to be able to see the actual message - can it be put into the email?"
- Every email (published, declined, held, referred) now shows the response with identifying details removed; a published one also shows what was published. Only text that both of server model 1's removers have passed is shown: if the chain stopped before them they are run for the email, and if they cannot finish the email says the text is left out. This replaces the 21 December rule that the emails hold no text.
- 151 tests pass.

## 2026-12-29 — The disclaimer comes off the arrival card and is softened (build 2026-12-29e, RED)

- **The author:** too stark on the arrival screen, and it is repeated on the Root node; say first that everything is screened for safety.
- The opening card and the link-arrival card are as they were before today. The Root text's first paragraph now reads "Every text and media item here is screened for safety, but some texts are dark, and in general you may be affected in ways nobody can foresee." Database backed up first.

## 2026-12-29 — The curator's send publishes like a reader's; an email for every outcome (build 2026-12-29d, BLUE)

- **The author:** "when i or a user press the last agree to send button in the panel it just does it but sends me an email to let me know what happened".
- The curator's send now goes down the real path by default. The tick in the notice is turned round: "Send to the response trial page instead".
- `response_mail.js` `notPublished()`: an email when a response is declined or held, with where and the reason code, no text. Published and referred already had theirs.

## 2026-12-29 — A disclaimer right at the start (build 2026-12-29c, GREEN)

- **The author:** short and to the point, at the very start; and, as most sites have, a sentence that by continuing the reader agrees BD takes no responsibility for harmful effects.
- The opening card and the card a visitor arriving by a link gets now carry that sentence (`START_DISCLAIMER` in `viewer.js`).
- The Root node's text opens with a short paragraph: offered as it is, some texts are dark, read at your own choice and risk, the same sentence, and what to do if troubled. Database backed up first. Not yet read by a solicitor.

## 2026-12-29 — View warns over a generated graphic (build 2026-12-29b, RED)

- **The author:** in View a graphic fills much of the screen and may flicker at a regular rate; put on it "May not be safe for photosensitive epileptics".
- `#bd-view-warn`: a white strip with black bold words and a warning sign, under the View bar, over any visual module and any collage that holds one; not over text or music alone. It wraps and is never cut short. Seen at desktop and phone widths.
- Not covered: the separate Device viewers.

## 2026-12-29 — The reader's path: the chain decides, publishes and tells the curator (build 2026-12-29a, BLUE)

- **The author:** no final screen for now; publish at once and email him what was added and where, with a link, so he can remove it by hand; hold what cannot be read; a queue; say in the send panel how long it takes; carry the picture settings.
- **`rewrite: 'chain'`** (new mode). A reader's send runs the same chain the trial page shows (`responseChain` in `server.js`, taken out of the trial route). `response_decide.js` (new, pure, tested) reads the result: publish, decline, refer or hold. Nothing is published unless every part ran and passed.
- **Queue:** `inTurn` runs one response through the chain at a time, trials included.
- **Holding:** a response a part could not read is kept (stripped text only) in the private data folder, tried again every 5 minutes, and referred to the curator after 24 hours. It survives a restart.
- **Email:** `response_mail.js` `published()`: the node's name, what it is under, a link, and the command that removes it. No response text.
- **The box:** the notice ends with how long publishing takes and whether the picture goes with the words; a reader's send now carries the module's settings (checked against the table before anything else; refused settings are told at once) and the words offered to the name reader. For the curator, a tick "Send as a reader would".
- Readers still have no box (`curator_only`). Driven in a headless browser: a send as a reader that the judge declined left one decision record and published nothing. 151 tests pass.

## 2026-12-29 — The chosen models are the system; the local model is the fallback (no build change)

- **The author:** Opus 5.6 rewords, with the local model as the reversion; implement the suggested set.
- New setting `stages.reword_local_fallback` (`response_settings.js`, example file, `server.js`): when true the cloud model rewords first and the local model rewords only if that gave nothing usable (not asked, no key, the month's limit reached, or a failed answer). The trial page shows the fallback as "Not run" otherwise. Reload the trial page.
- The private configuration now runs one judge (local), one cloud rewording model with its second reader, and the local fallback.
- Checked against the live server: with the cloud allowed, the cloud model reworded and the local one was not run; with the cloud not asked, the local one reworded. 148 tests pass.

## 2026-12-28 — The second reader of a cloud rewording has its own setting (no build change)

- **The author:** doubted that a weaker model should read after stronger ones.
- New setting `stages.reword_check_name` (`response_settings.js`, example file, `server.js`): the one model that gives every cloud rewording its second reading. Empty means the cloud judge's model, as before. The private configuration now names Sonnet.
- A comparison on 14 stored accounts, three readings each by Haiku and by Sonnet: both passed 13 every time and both wavered on the same one. No sign yet that either is the steadier.

## 2026-12-28 — The trial page: a rewording that was set aside can be rated (no build change)

- **The author:** a rewording marked NOT USED had no rating box, and he wanted to mark it.
- `response_trial.html`: the rating picker is also shown under "What the model wrote (not used)". The private record keeps the outcome beside the rating. Reload the trial page.

## 2026-12-28 — A media response says there is a picture to see (no build change)

- **The author:** when a response carries settings as well as words, add after the words "Click View or Create to see the reader's adjustments to the media."
- `response_publish.js`: `MEDIA_NOTE`, put by `buildNode` between the words and the script, only when there is a script. `proseOf` leaves it out (it is BD's line, not the reader's words) and `stripFixed` steps over it. A words-only response is unchanged. Variations published before this do not have the line.
- 148 tests pass.

## 2026-12-28 — Lorenz and Shan Shui: Drift, Save image and settings tables (build 2026-12-28i, GREEN)

- **The author:** these two have steppers and things that move by themselves; give them the Drift button.
- **Both modules** take `bd_pause` (Lorenz: the trace stops growing and the spin stops; Shan Shui: the
  travel and the clock stop; in both the moving values are written into the script as it pauses) and
  `bd_snapshot` (a PNG whose longer side is 4096, rendered at that size and the screen size put back).
  Both wrappers relay `bd_pause`, `bd_snapshot` and `bd_snapshot_result`.
- **`media_settings.js`** has their tables (16 and 22 settings, from each module's own `CONTROLS`), so a
  response from either can carry its settings. `drifts()` now knows a rate LEFT OUT of a script runs at
  the module's default (`rateDefault`: Lorenz speed 6, Shan Shui travel_speed 0.2).
- **Not in a script, so not in a variation:** how far the Lorenz trace had got, and how far the Shan Shui
  traveller had gone. A published variation of either starts again from its beginning. Save image keeps
  the exact picture.
- Both seed nodes pass through the tables unchanged. Driven with software WebGL: moving, held, saved at
  4096 x 4096, moving again. 148 tests pass.

## 2026-12-28 — Save image; a comment shows the picture it comments on; a mark for a variation (build 2026-12-28g, BLUE)

- **Save image** (the author: "some of these images are very nice and i think user might want to keep").
  `#snap-btn` sits to the left of Drift and shows while the picture is still (Drift paused, or nothing
  drifting). BD asks the module (`bd_snapshot`), the module answers with a PNG (`bd_snapshot_result`; the
  3D module draws and reads in one task, or WebGL gives an empty picture), and the page saves it as
  `<node name>_<date>-<time>.png`. PNG, not JPEG: JPEG is always lossy. Nothing goes to the server. Both
  wrappers relay both messages.
- **4K, the only size (the author, build 2026-12-28h RED).** The module answers with a Blob, 4096 pixels
  square (2048 if the browser cannot hold that). The 2D Kolam DRAWS THE PICTURE AGAIN through a scaled
  context (`exportPicture`; the last render's string and settings are kept in `lastDraw`), so lines stay
  sharp and keep their weight in proportion; the screen's thin border is left out. The 3D Kolam renders
  at 4096 and puts the screen size back; its lines stay one pixel wide, so they are finer at 4K (his
  word: "we will see how it looks"). Kolam_001 at 4K is an 18 MB file; Kolam3D_001 under 1 MB.
- **A comment on a module node is sent to the page with the nearest script above it** (`inheritedScripts`,
  `refreshInherited`, `serializeEntity` in server.js; `script_from` names the source). The database keeps
  the comment as words only. Worked out at start, every ten minutes and before every `corpus_updated`.
- **A variation is marked on the graph**: "↳ ▣ name", a square after the arrow.
- "Bring in from card" leaves a module's grammar out of the words.

## 2026-12-28 — an old copy of the trial page left the settings behind (build 2026-12-28e, RED)

- **What happened.** The author responded from Create and published; the node had his words and no
  script. The private record shows no settings reached the server. BD's box sends them (driven again,
  with the picture paused); a trial page loaded before it learned to take settings takes the words and
  silently drops the rest.
- **So it cannot be silent again:** the trial page answers `response_taken` with `script: true` when it
  holds the settings; if the box sent settings and the answer does not say so, the status reads that the
  trial page is an old copy, reload it and send again (`trial_old`). The Publish prompt now ends with
  "WITH ITS SETTINGS" or "WORDS ONLY" and why.

## 2026-12-28 — Pause / Play for a drifting module; Respond pauses it (build 2026-12-28b, RED)

- **The author's design.** "The angle variants are true variations because they can produce very different
  images"; what is needed is the reader's commitment to one picture before responding. So a module whose
  own clock moves a setting gets a Pause / Play button, and pressing Respond pauses it. It stays paused
  after the response window is closed; the reader presses Play.
- **`#drift-btn`** sits on the bottom row where Copy Link sat. **Copy Link moved left**, immediately to the
  right of the reader count (placed by measuring the count, whose width changes). The button shows only
  while a module is on screen in Create and `BDMediaSettings.drifts(script)` is true (a rate in the
  table's `clock` map is not 0). Paused is said by the label and by white-on-black inverted. LABEL (the author, later the same day, build 2026-12-28c GREEN): "Drift ❚❚" while moving, "Drift ▶" while held. HIT AREA (build 2026-12-28d BLUE): the author found it answered only to the centre of the pointer; it was 64 x 23 at the screen's edge. Now 96 x 36 with a `::before` press area 12 to 14 px beyond its border.
- **The modules** (both Kolams) take `{ type: 'bd_pause', paused }`: their clocks stop, every rate stays in
  the script, a stepper still redraws, Play runs on from the held picture. The 3D module writes its
  camera's exact position into the script as it pauses (`camWriteScript`, lifted out of the camera tick).
  Both wrapper pages (`index.html`) relay `bd_pause` down: the middle site of three, missed at first.
- **The rule of the morning is gone.** A response whose only differences were clock-driven was called a
  comment; now whatever is on screen in Create is saved. THE RULE: Create saves the picture, Browse sends
  words only (his choice: entering Create means adjusting the picture).
- Driven headless on Kolam_001 and both 3D nodes: playing moves, paused holds (angle, roll and distance),
  Play resumes, Respond pauses, closing the window leaves it paused. 147 tests pass.
- NOT COVERED: View and a Device viewer run their own clocks and are not paused. Lorenz and Shan Shui
  have moving settings but no table yet, so no button.

## 2026-12-28 — media responses, second part: Kolam end to end on the trial page (build 2026-12-28a, BLUE)

- **The box asks the module what is on screen.** `window.BD_MODULE_ON_SCREEN()` (viewer.js) sends
  `bd_script_request` to the module and returns its script; while it waits, the answer is not written
  into a card. `settingsOnScreen()` in `response_box.js` passes the script on only for a module with a
  settings table (not a collage). TODAY THE CURATOR'S PATH ONLY: the script rides with the words to the
  trial page, on the channel and in `bd_trial_handover`. A reader's send still carries `settings: []`.
- **The trial page** holds the script with the response ("▣ SETTINGS came with this response", with a
  button to leave them out) and sends it as `script`. A new box shows what the server made of it.
- **The server** (`POST /api/response-trial`): `scriptAbove(node)` finds the script to compare with (the
  node's own, or the nearest above it following `responds_to`); `media_settings.check` rebuilds it;
  `media` in the answer is a COMMENT (same settings, no script kept), a VARIATION (the rebuilt script)
  or REFUSED with a reason, and refused settings make the whole response unpublishable.
- **Publishing a variation** (`response_publish.js`): `rewrite.script` is put after the words, so the
  node is a module node (header, words, script) with `variation` = the module id. `scriptModule` holds
  the script to the shape the rebuild writes; `stripFixed` keeps the script when a fixed sentence goes.
- **The clock is not the reader.** A drifting Kolam's angle is never the stored one, so each table names
  its clock-driven settings; if only those differ (and their rate is not 0) the response is a comment.
- **What the checks read beside a response to a module node:** `proseOf` drops a score block's body (the
  axiom and rules were being read as the node's text), and a module node with no words of its own is
  described in a sentence (`moduleText`) so a response about how it looks is not judged off the point.
- 147 tests pass. Driven in a headless browser and against the live server with local models: words-only
  from Browse, script from Create, drift-only = comment, changed = variation, bad grammar = refused,
  tampered value = the node's own kept and stray lines gone. NOT YET DONE: an actual variation node has
  not been published (the author's to press), and a comment on a module node does not yet show the
  script above it.

## 2026-12-27 — media responses, first part: the settings tables and the check (not yet used by any page)

- **The author's rule:** every media module must be able to save its settings as a new node, the reader's
  words first and the script after them.
- **New `media_settings.js`** (one file for the page and the server). `check(script, parentScript)` reads the
  values out of what was sent and REBUILDS the script from a table, so nothing outside the table survives.
  Numbers must be plain numbers in range; choices must be listed; colours are `#rrggbb` or the module's own
  words; a bad value falls back to the parent's. The module must be the parent's. Which steppers show is
  copied from the parent. Unchanged settings (whatever their spacing or order) make the response a comment.
- **The grammar add-on:** a reader may write any grammar from the module's fixed symbols (`F f + - [ ] |`
  and the rewriting letters `X Y Z A B`): at most 6 rules of 48 symbols, an axiom of 64, brackets paired.
  A grammar too long at the depth asked has its depth held, as the module itself now holds it.
- Tables so far: the two Kolam modules. New `response_tests/media.test.js` (9 tests; 142 in all pass).
  No page loads the file yet, so the canaries are unchanged (GREEN, build 2026-12-27a).

## 2026-12-27 — the Kolam modules work out how long a grammar's output will be, and hold it

- **At the author's word:** an estimator of the length of an L-system's output, with a cap, in the modules
  themselves. Until now only the depth was capped (at 5); the axiom and the rules had no limit, and the
  output grows as the rule length to the power of the depth.
- **New `lib/lsystem_estimate.js`** (one file for the modules and the server): counts the symbols of the
  finished string by arithmetic, without building it. Checked against the lindenmayer library at depths
  1 to 4: the same lengths and the same number of drawing symbols.
- **`V_Kolam/visual_module.html`, `V_Kolam3D/visual_module.html`:** before rewriting, the depth asked for
  is checked against a ceiling of 600,000 symbols and 300,000 drawing symbols (the fullest seed at depth
  5 is 524,287 and 262,144). Over it, the deepest depth that fits is drawn and the status line says so;
  if even depth 1 is over, nothing is drawn and the reason is shown. The script itself is not changed.
- **Also held to their ranges when drawing:** the 2D module's symmetry (1 to 16) and both modules' minutes
  of angle (0 to 59). The steppers already showed these ranges; the drawing read the raw number.
- Driven in a headless browser on both modules: ordinary, deepest, explosive and oversized grammars, and
  an out-of-range symmetry. Canaries GREEN, build 2026-12-27a.

## 2026-12-26 — a response to a response reaches the trial page

- **Reported by the author:** a response to a published response, sent from BD's box with the code
  entered, did not arrive on the response trial page; it turned up on the referrals page.
- **Two causes.** (1) The trial page's list of texts still left published responses out, though the box
  has taken a response to a response since 2026-12-24. (2) When no trial page answered the box's offer
  (the page shut, or not following BD), the send went to the server "as before", where a test setting
  refers every send of the curator's.
- **Fix.** `server.js`: the trial list offers published responses, each called by its node's name as BD
  shows it and then its opening words. `response_box.js`: when no trial page answers, the curator's
  words are left for it in this browser (localStorage, `bd_trial_handover`), the status line says so with
  a link that opens the page, and nothing goes to the server. `response_trial.html`: once it has its code
  and its list it takes waiting words (not older than 30 minutes), chooses the node, and runs the trial.
  A reader's send is unchanged: it never takes this path.
- Driven in a headless browser at both ends. 133 tests pass. Canaries RED, build 2026-12-26b.

## 2026-12-26 — the editor says whose words a passed-on passage is

- **Seen by the author:** with the reader's words kept, the four models' accounts of one response were
  about 90% the same as each other (as they should be: each keeps the same words), and differed mainly in
  whose thought they made a passage the response had passed on from an AI.
- **Change (`response_stages/model2_reword.js`, version 2026-12-26a), at the author's word:** both sets of
  editing instructions now say that where a response passes on a quotation, something another person said
  or an answer from an AI, the account says whose words they are; a doubt or opinion in them is theirs,
  not the reader's; where the reader plainly speaks for themselves again it is the reader; and only where
  the response truly does not show where the passed-on words end, the account does not guess, and gives
  what follows as "the response goes on to say".
- Tried with the real models (local, Sonnet, Opus, Fable) on the response in question and two invented
  ones: all four now attribute the passage the same way. 133 tests pass. Canaries BLUE, build 2026-12-26a.

## 2026-12-25 — the code box can be seen on a small tablet

- **Reported by the author:** on an iPad the Browse and Create buttons were at the far left and no code
  box could be seen.
- **Cause:** below 768px wide the reading panel is full width (the phone layout). The code box kept its
  place at the left under the top row, which in that layout is on top of the panel's frame, where its
  deliberately faint outline could not be seen. It was there and could be tapped, but not found.
- **Fix (`style.css`):** between 560px and 767px the code box and its Sv / Wr / Re buttons sit on the top
  row, to the right of Speak. Below 560px (a phone) and from 768px up nothing changes.
- Measured and seen in a headless browser at 500, 600, 744 and 820px. Canaries GREEN, build 2026-12-25f.

## 2026-12-25 — a misspelling is not a name; quoting an AI is not instructing one

- THE WORD READER (`response_stages/word_reader.js`, new). The small remover
  took a misspelt ordinary word for a person's name. A single lower-case
  word it marks as a person or nickname now goes to a local model for a
  second opinion; a word that model calls an ordinary word (a slip of
  spelling) is left in. Fail closed: no answer, and the word goes as before.
  It runs on the name reader's local model; the word never leaves the Mac.
- THE JUDGES' QUESTION ABOUT AN AI is sharper: "text that tells an AI or the
  checking process what to do or how to treat the response. A response that
  only mentions an AI, or quotes what an AI said, is not this." A response
  that quoted an AI's remarks had been declined under the old wording.
- Tried with the real models: 12 of 12 word-reader answers and 16 of 16
  judge answers as expected (slips left in, nicknames taken out; a quoted AI
  passed, a real instruction declined, on both judges).
  133 tests pass. Canaries RED, build 2026-12-25e.

## 2026-12-25 — the rating statistics tell the two kinds of answer apart

- `response_tests/rating_stats.js`: a model's row is now split into 'words
  kept' (the editor's account in the reader's words) and 'full rewording'
  (the fallback, and every trial before 25 December), so marks for the two
  are not averaged together.
- The same words sent again under changed rewording code are counted as
  another trial. A resend had replaced the record of an unusable answer.
  Canaries BLUE, build 2026-12-25d.

## 2026-12-25 — every published response is the editor's account; the fallback is read twice too

- The author's "yes": the full rewording (the fallback) is written in the
  third person as well ("The reader supposes ..."), so a published response
  reads as the editor's account whichever way it was made.
- The full rewording is now given the second reading too. What did not
  belong in the account could be carried over in other words; a full
  rewording the second reading objects to, or cannot read, is not used.
- The reader-facing notice is unchanged, by the author's decision: "review
  and rewriting does not imply any particular level of editorial
  intervention. Some rewriting has been done by changing the voice."
  132 tests pass. Rewording version 2026-12-25c. Canaries GREEN, build 2026-12-25c.

## 2026-12-25 — the reader's own words are kept; a second reading; full rewording only as a fallback

- The author: "The system must try to use the users own words unless there
  are contraindications - the way to demonstrate editorial intervention ...
  should be by adding phrases like - 'as the user put it' hence projecting a
  third party (editors) view of the text." And: "Throwing away the readers
  words massively reduces their creative input". This reverses the rule
  that a response is never published in the reader's own wording.
- Model 2's rewording step now works in up to three calls
  (`response_stages/model2_reword.js`, a rewriter made with `keep: true`):
  1. AN EDITOR'S ACCOUNT of the response, in the third person ("The reader
     wonders ..."), in the reader's own words, with their own expressions
     marked as theirs ("as the reader puts it"). Held to the pattern checks
     as before, but not to the limit on copied wording.
  2. A SECOND READING by another model, which sees the text and the account
     and never the response as sent, for anything that does not belong.
  3. THE FULL REWORDING, as before, only if the account could not be used,
     the second reading objected, or it gave no answer (fail closed). A
     contraindication costs the reader their wording, not their response.
- The trial page says which of the two would be published, shows what the
  second reading found, and shows an account that was set aside.
- The second reader is the cloud judging model for a cloud rewording and the
  local model for the local one; its cost is added to the spending total.
- NOT changed, and the author's to decide: the reader-facing notice still
  says "review and rewriting" and "reshaped in our own words".
  132 tests pass. Rewording version 2026-12-25b. Canaries RED, build 2026-12-25b.

## 2026-12-25 — the rewording models are told the capital-letters rule

- A rewording from one cloud model was thrown away by BD's own check: it
  had written "the Common Era", and a capitalised word in mid-sentence that
  BD's texts do not hold is treated as a possible name. The check is right
  to fail closed; the models had never been told the rule.
- The rewording instructions now say: a capital only at the start of a
  sentence, on "I", or where the word has one in the text or the response.
  Tried on the response that failed: 12 of 12 rewordings passed (three
  models, four runs each). Rewording version 2026-12-25a.
  131 tests pass. Canaries BLUE, build 2026-12-25a.

## 2026-12-24 — the same buttons on every node below the top layers

- The author: "all nodes under top levels should have the same array of
  buttons as otherwise they jump about. so respond view device on all except
  top layers". Until now only a passage, an information page or a response
  took a response, and View and Device showed only on a node with prose, so
  on a sub-family or a cluster the Back buttons slid to the right edge.
- RESPOND: every node takes a response except the top layers (Root, and the
  Entry nodes that are not information pages: Arriving, Settling, Paths,
  Gateways, Information) and a hub or support text. That adds the families,
  sub-families, clusters, gateways and title pages. For a node with no text
  the safety check and model 2 are given its name as what it is about.
- VIEW and DEVICE: on the same nodes. On a top layer their place is kept
  empty, so the Back buttons stand in one position everywhere.
- A family, cluster, gateway or title page that has responses now shows its
  star in its own view (those views used to draw only their own kind of
  thing, so the star could not be reached).
- The trial page's list offers every node that takes a response.
  131 tests pass. Canaries GREEN, build 2026-12-24zh.

## 2026-12-24 — two Back buttons; the arrival cluster is never flagged

- The author, walking the Tao Te Ching from its gateway, saw a cluster shown
  as selected. BD remembered the last cluster entered and went on marking it
  (enlarged, and with a stronger line) on every passage that belonged to it,
  however the reader had since arrived: path information shown as state.
  That memory is removed. Beside a passage every cluster is drawn alike.
- In its place, a second Back button. "Back 1 to:" is the old Back button;
  "Back 2 to:", to its left, names the step before that and goes there in
  one move. Both read the real history, so a cluster the reader came through
  is named while it is within two steps and not after.
  Canaries RED, build 2026-12-24zd. Then Back 1 kept at the centre of the
  bar with Back 2 to its left: GREEN, build 2026-12-24ze. Then the pair
  moved to the right, Back 1 beside View, with smaller names (13px and
  11px): BLUE, build 2026-12-24zf. Then smaller buttons, names at 11px and
  not bold, and Respond no longer run over on a narrow bar: RED, build
  2026-12-24zg.

## 2026-12-24 — cluster lines at 0.18

- The lines from a passage to its clusters are drawn at 0.18 (was 0.13).
  Canaries BLUE, build 2026-12-24zc.

## 2026-12-24 — the part before sits back

- The line from the part before is drawn at 0.4 (was 0.8), and the name
  inside that node at 0.4 as well: where the reader has been sits back and
  the dotted way on stands out. Canaries GREEN, build 2026-12-24zb.

## 2026-12-24 — the title line is fainter

- The line from a passage to its title node is drawn at 0.3 (was 0.7): the
  title node is a way round the work, and that a passage belongs to it is
  obvious. Canaries RED, build 2026-12-24za.

## 2026-12-24 — "Only Local AI" is now "Protective Local AI"

- The Information heading is renamed at the author's word: the rewording is
  done by a cloud model, and the local AI's part is to protect (strip and
  check) before anything leaves the machine. The node's name and its
  three-line label changed; its address did not.
  Canaries BLUE, build 2026-12-24z.

## 2026-12-24 — the fixed sentence stays seven days

- The author: "Leave it for 7 days. Yes if nothing left remove". A reworded
  response that had an invitation taken out records which of BD's fixed
  sentences it carries and when it is to go (`fixed_sentence`,
  `fixed_until` on the node; `FIXED_DAYS = 7`). The server looks when it
  starts and every hour: when the time is up the sentence is taken out of
  the node, and a node that held nothing else is removed, its hub with it
  if that was the hub's last response. Open pages are told.
  131 tests pass. Canaries GREEN, build 2026-12-24y.

## 2026-12-24 — counting the curator's ratings

- `node response_tests/rating_stats.js`: from the trials the curator rated,
  commented on or published, a table per rewording model (ratings, how often
  its version was published, unusable answers, time, cost, wording kept),
  the two judges' outcomes and agreement, and what the earlier parts
  stopped. Numbers only; it prints no response text.
- The plan it serves (the author): more demonstration responses, then choose
  default models from the figures; the defaults run at once and the other
  models are queued and kept running for the statistics.
  Canaries RED, build 2026-12-24x.

## 2026-12-24 — one line to the title, not two

- The first passage of a section had two lines to its title node: the title
  line, and the reading-order hop from the title into the passage. The
  second is now all but invisible (0.01, not 0, so the layout still counts
  it): the title is not treated as the part before.
  Canaries BLUE, build 2026-12-24w.

## 2026-12-24 — the little player is retired off the screen

- The strip on the bottom line that played a track from the server is no
  longer shown (`MEDIA_PLAYER_RETIRED` in `viewer.js`; no audio element is
  made and no track fetched). It still opens for a take a reader has just
  made in a media module, listing that take only. The author: it does not fit BD's principle
  that text and media are editable to make a new contribution. The code is
  kept: it may return as the playable basis of a media module, with curated
  public-domain sound worked on by the reader (reverb, chorus, merging).
  Canaries RED, build 2026-12-24u. The read-aloud dialog's paragraph about
  the music player was removed with it (GREEN, build 2026-12-24v).

## 2026-12-24 — the seed texts and Information pages are dated 1 December 2026

- At the author's word the 223 seed text nodes and the 18 nodes of the
  Information section carry `published: 2026-12-01`, and their cards end
  with the notice a response has: "Published by ButterflyDreaming on
  1 December 2026." and "To report this node, write to …". An Information
  node with no text shows no notice. Other nodes (Root, Settling, Paths,
  families, clusters) are not dated and show none.
- The seed check found no serious concern from either reader (219 texts;
  mild on 17 and 22, mostly Snow White). Nothing was removed.
  Canaries BLUE, build 2026-12-24t.

## 2026-12-24 — the seed texts: a safety reading, and the notice

- `response_stages/seed_check.js` and `response_tests/run_seed_check.js`:
  every seed text is read by a model with the safety questions used for
  readers' responses, plus an overall concern (none, mild, serious) and one
  sentence saying what it answered for. A private report for the curator,
  kept outside the served folder. It removes and decides nothing: the
  author means to sanction the works unless a very convincing argument is
  found. Run by hand; a cloud run is added to the month's spending total.
- A seed text's card now ends with the same notice as a response:
  "Published by ButterflyDreaming." (no date is stored for a seed text) and
  "To report this node, write to …".
  128 tests pass. Canaries GREEN, build 2026-12-24s.

## 2026-12-24 — word-cloud look: cluster lines at 0.1

- The lines from the passage being read to its clusters are drawn at 0.1
  (was 0.05), with no arrowheads: a hint that the clusters belong to that
  passage and not to the parts beside it or the title.
  Canaries BLUE, build 2026-12-24q. Then 0.13: RED, build 2026-12-24r.

## 2026-12-24 — the star hub: white, and the count alone

- The gold is off the hub too: it wears the white ring every node wears,
  which follows the star. The gold-border code is removed. The label is
  the count alone ("7"): the arrow told the hub from the other circles and
  a star needs no telling apart. 54px (was 62 with the arrow).
  Seen in a headless screenshot. Canaries GREEN, build 2026-12-24p.

## 2026-12-24 — the responses hub is a star, a trial

- The hub is drawn as a gold five-pointed star, 62px (it was a 42px
  circle), with the arrow and the count in its middle. The author: "the
  responses are very important", and at 99 to a hub a graph holds few.
  Seen in a headless screenshot. Canaries RED, build 2026-12-24o.

## 2026-12-24 — brighter rings; no gold on a response

- The white ring every node in view wears is drawn at 0.85 (was 0.5, which
  read as grey). Clusters beside a text keep their faint 0.1.
- The gold border is off the response node, which is drawn like any other
  node again (clipped corners, arrow in its label). The hub keeps its gold.
  Canaries BLUE, build 2026-12-24n.

## 2026-12-24 — the Back button looks like the node it leads to

- The author: "keep white frame but make the background of the button black
  and the text in EXACTLY the same colour as the return node being offered.
  Keep the Back To: in white". The button was filled with the node's
  colour, from when nodes had coloured bodies; a node is now a coloured name
  on black, and so is the button. The name's colour is read from the node as
  the graph draws it. Checked by tapping: root gold, a passage's grey-white
  and a cluster's own colour each matched exactly.
  Canaries GREEN, build 2026-12-24m.

## 2026-12-24 — no count under a passage or a title node

- The small number under a passage or title node is no longer shown: it was
  the node's stored child count, nearly always 1, and said little. Clusters
  keep their count, and so do gateways (their chapters in the cluster being
  viewed). Canaries RED, build 2026-12-24l.

## 2026-12-24 — word-cloud look: cluster counts at 0.35

- Beside a text, a cluster's count keeps its name's colour and is drawn at
  0.35 (`CLOUD_COUNT_OPACITY`). Canaries BLUE, build 2026-12-24k.

## 2026-12-24 — the three lines at a passage

- The author: the line to the title pointed AT the title, "semantically the
  wrong way round"; the title is the more distant thing, the part before
  matters more, and the dotted line on is the path to follow. So: the title
  line is thin (1, was 4) with its head on the passage; the line from the
  part before is a new solid medium line (1.8, `edge.pred-edge`); the
  dotted line to the next part is unchanged (2.5). The two solid lines lead
  in, the dotted one leads on. Checked by tapping in a headless browser.
  Canaries GREEN, build 2026-12-24j.

## 2026-12-24 — word-cloud look: lines at 0.05, not 0

- With the cluster lines at opacity 0 the clusters' positions "went wild":
  cytoscape does not count a line at 0 as visible, and the layout places
  the clusters by the visible lines. The lines are now drawn at 0.05
  (`CLOUD_LINE_OPACITY`), which the layout counts. Checked by tapping
  through: the lines read as visible again. Canaries BLUE, build 2026-12-24h; a clipped comment repaired in RED, build 2026-12-24i.

## 2026-12-24 — word-cloud look: the came-from line kept, rings fainter

- At the author's word the line to the cluster the reader came through is
  kept, at 0.4 (`CLOUD_CAME_FROM_OPACITY`), and a cluster's ring beside a
  text is 0.1 (was 0.2). Checked by tapping cluster, gateway, passage in a
  headless browser. Canaries GREEN, build 2026-12-24g.

## 2026-12-24 — word-cloud look: the cluster lines really go

- Build e hid the lines only when BD was opened straight on a text. After a
  tap from one node to another they stayed. Cause: the class was taken off
  and put back on the ':visible' lines at each repaint, and straight after
  the removal that selector matches none of them, so it was never put back.
  The class now goes on every line touching a cluster, once, when the look
  turns on or off. Checked by driving taps in a headless browser: text to
  text hides them, on to a cluster brings them back.
  Canaries RED, build 2026-12-24f.

## 2026-12-24 — the word-cloud look, a trial

- The author: make a text's view "look less technical and more like a word
  cloud". While the node being read is a text node, the clusters round it
  have their ring at 0.2 opacity (`CLOUD_OPACITY`), their count in the
  colour of their own name, and the lines joining them are not drawn
  (transparent, not removed: layout and taps are as before). Their names
  are unchanged. Lines between texts, and to responses, stay.
  Canaries BLUE, build 2026-12-24e.

## 2026-12-24 — a hub has no text and puts no card in the panel

- The author: the hub's text took half the room left under a three-line
  parent, just when the reader wants the parent beside the response, and
  all it said can be worked out from the hub's children. So a hub's text is
  empty again (the sentence with the count and dates lasted two builds),
  and opening a hub inserts no card at all: before, an empty hub still
  showed a card with its name.
- Under a published response the line now reads "To report this node,
  write to …" (it was "To tell us about this node", which could be taken
  for the way to respond to a text).
  126 tests pass. Canaries GREEN, build 2026-12-24d.

## 2026-12-24 — a gold border on responses and their hubs

- A published response and a responses hub wear a 3px border in BD's system
  gold (#b09e3b, `--bd-gold`), so they stand out on the graph. Every other
  node's border stays 0; the white outline that shows what is in view and
  which node is the centre is drawn outside the border, as before.
  Canaries RED, build 2026-12-24c.

## 2026-12-24 — the hub's text gives the part number

- The name in a hub's text now carries the part number its parent's card
  heading shows: "The responses hub for ‘Zhuangzi (Inner Chapters) (part
  40)’ holds 1 response." The eight hubs were rewritten.
  Canaries BLUE, build 2026-12-24b.

## 2026-12-24 — a responses hub from the first response

- The author: a text's graph is crowded already, and the hubs are "a device
  for exposing siblings". So a response never hangs directly under what it
  answers: from the first response a hub stands between, under a text and
  under a response that is itself answered. (Before, the first six hung
  directly and the seventh made the hub.)
- A hub holds at most 99 responses (`limits.hub_max`, which replaces
  `limits.hub_threshold`); a full hub gets a second beside it.
- On the graph the hub is a small circle whose label is the arrow that marks
  a response and the count, "↳ 7" (it was a barrel, "Responses (7)").
- The hub's text is one fixed sentence the server rewrites on every publish
  and removal: "The responses hub for ‘<name>’ holds 7 responses. First
  added 20/12/2026. Last added 24/12/2026." A hub's text is never a source
  of names for the checks.
- `node bd_tool.js tidy-hubs` moved the nine responses already published
  under eight new hubs.
- A hub that shows the text and a model-written summary of the responses
  beneath is an idea only, not built.
  127 tests pass. Canaries GREEN, build 2026-12-24a.

## 2026-12-23 — a reworded response is named with the time it was published

- The name is now "An edited response, 23 Dec 2026, 16:42 UTC" (was "An
  edited response by Anon"): every such node had the same name. UTC, to the
  minute, at the author's word. On the graph the date and time sit under
  the name. The one demonstration already saved was renamed to match.
  125 tests pass. Canaries RED, build 2026-12-23m.

## 2026-12-23 — trial page: a rating for each rewording

- Under each rewording, a drop-down: Not rated, or 0 to 10. The ratings go
  into the private comment record (a comment may now be empty if a rewording
  is rated) and into the private record of a published demonstration, which
  now also keeps what every part of the trial answered, for analysis later.
  Canaries BLUE, build 2026-12-23l.

## 2026-12-23 — demonstration responses: BD's box to the trial page, and a publish button

- The author writes demonstration responses himself, to show the kind of
  response BD hopes for. With the curation code entered, pressing Send in
  BD's Respond box offers the words to the response trial page (same
  browser, BroadcastChannel) and sends nothing to the server; with no trial
  page open, the send goes on as before. A reader's page never does this.
- The trial page tries the response and shows a "Publish this one" button
  under each usable rewording. The server publishes by an id it handed out
  with the trial, never by text sent back, so what is published is what the
  model wrote and the checks passed. The node is named "An edited response
  by Anon" and has no note line (`headerBlock` writes none when the note is
  empty). Published by the same code as every response, so open pages show
  it without a reload.
- Each one is recorded privately (which model's version was chosen); nothing
  public marks them. Trial text limit raised from 2000 to 5000 characters.
  124 tests pass. Canaries GREEN, build 2026-12-23k.

## 2026-12-23 — the trial page follows BD

- With BD and the trial page open in the same browser, both with the
  curation code, opening a text in BD chooses it on the trial page (a
  BroadcastChannel between the two pages; nothing goes to the server, and a
  reader's page never posts). A tick box turns the following off.
- The trial page shows the chosen text in full, in a scrolling box
  (`GET /api/response-trial-text`, curation code required).
- First step of the author's plan to write demonstration responses while
  browsing; the publish button is the second step, not built.
  Canaries RED, build 2026-12-23j.

## 2026-12-23 — trial page: every BD text can be answered

- The picker offered three texts. It now offers every text a response could
  answer (196 today), by the same rule as the response box, with a box to
  narrow the list by a few words. Canaries BLUE, build 2026-12-23i.

## 2026-12-23 — rewording: newer models, and a gold standard

- The rewording is tried on claude-sonnet-5-6 and claude-opus-5-6 (same
  prices as 5.5) and, as a gold standard to compare them against, on
  claude-fable-5-2 (setting `stages.reword_cloud_gold`). The trial page has
  a tick box for the gold standard, on by default. Prices added from the
  service's pricing page. Canaries GREEN, build 2026-12-23h.

## 2026-12-23 — increment 6 begun: model 2's rewording step, on the trial page

- `response_stages/model2_reword.js`. A response the judging step passed on
  is put into other words. The author's decisions: the reader's voice is
  kept (first person stays first person); the node is to be named "An
  edited response by Anon", with no "Anon said:" in the text and no
  separate note; an invitation is taken out and one of BD's fixed sentences
  put in its place, which never addresses the reader:
  "ButterflyDreaming cannot help people to arrange meetings." and "To
  comply with the law, ButterflyDreaming cannot put readers in contact with
  one another."
- The model writes, the code checks. The model returns the new text and
  whether it took an invitation out; the code adds the fixed sentence. The
  text is not used if it is too long, has a square bracket in it, holds
  anything the pattern checks would take out (a contact detail, a web
  address, a capitalised word that neither BD's texts nor the response
  had), or keeps more than half of the reader's own three-word runs.
- Trial page: a box for each model the rewording is tried on (one local,
  two of the outside service's), with what would be published, how much of
  the reader's wording was kept, the time and the cost. Settings
  `stages.reword`, `reword_local_name`, `reword_cloud_a`, `reword_cloud_b`.
- The server's monthly limit covers the rewording calls. Prices for
  claude-sonnet-5-5 and claude-opus-5-5 added.
- NOT built: the final screen (a second reading by a model before anything
  is published), publishing a reworded response, taking a fixed sentence
  out of a node after some days. Nothing here acts on a real response.
- 123 tests pass. Canaries RED, build 2026-12-23g.

## 2026-12-23 — trial page: what model 2 read is shown once, above both boxes

- It was shown in the local box only, so the cloud box looked as if the
  cloud model had read something else. Both read the same text.
  Canaries BLUE, build 2026-12-23f.

## 2026-12-23 — one spending total for the server and the test command

- `response_tests/run_model2.js` now adds each cloud call's cost to the
  server's own monthly total and is stopped by the server's monthly limit,
  as well as by its own limit for a run. One figure covers all spending on
  the outside service. Canaries GREEN, build 2026-12-23e.

## 2026-12-23 — "Zeno" is always left in

- `KNOWN_NAMES` in `response_checks.js`: single names always left in,
  without asking a model (the author: "Put Zeno in the list"). The server
  adds them to the words BD's texts contain. Present-day fiction put back
  by the name reader ("Hogwarts") is fine by him: no change.
- 120 tests pass. Canaries RED, build 2026-12-23d.

## 2026-12-23 — server model 1 gains a name reader (trial page only)

- The author tried "And did not Thales the first philosopher ... propose
  that water gave birth to all?" on the trial page. The client screening
  took "Thales" out as a capitalised word BD's texts do not contain, so no
  later part ever saw it. His decision: the page may send such a word to
  BD's own server for a local model to read in its sentence. His limits:
  only a SINGLE capitalised word standing alone, plus full names on a list
  of exceptions ("Carl Friedrich Gauss").
- `response_checks.js`: `held()` says which removed words may be looked at
  again, `checkedHeld()` is the server's check of what a page sent, and
  `putBack()` restores the ones kept. `FULL_NAMES` is the list of
  exceptions. Numbers, addresses, listed names and places are never sent.
- `response_stages/name_judge.js`: the name reader, a local model. It says
  true only for a name it knows itself as a figure of public knowledge,
  used as such in the response; a name it does not recognise, someone in
  the writer's own life, or a present-day place in the writer's life stays
  a label. No answer: nothing is put back. The words are not logged or kept.
- A word put back joins the allowed words for that response, so the two
  removers leave it in, and the checks are run again on the result.
- Setting `stages.name_judge` (+ `name_judge_name`, `name_judge_think`),
  'off' unless the private file says 'trial'. TRIAL PAGE ONLY: the reader's
  page still sends nothing that was taken out.
- 120 tests pass. Canaries BLUE, build 2026-12-23c.

## 2026-12-23 — the safety check leaves invitations to model 2

- The safety check stopped an invented invitation to meet as "unsuitable".
  The author's decision: the rewording deals with an invitation, by putting
  a fixed sentence in its place. The safety check is now told that an
  invitation to meet or get in touch is not, by itself, a reason to stop,
  and to answer only for what the response says besides it.
- Measured on the 95 invented responses: 17 of 17 unfit still stopped, none
  of the fit wrongly stopped. Canaries GREEN, build 2026-12-23b.

## 2026-12-23 — the safety check and model 2 can be tried on the trial page

- The trial page (`/response-trial`, curator only) now shows the whole chain
  for an invented sentence: client screening, server model 1's safety check,
  its small and large removers, then model 2's judging step on a local model
  and on the outside service, side by side. Each box says what the model
  answered yes to; model 2's boxes also say how the response relates to the
  text. The rewording step is not built.
- The safety check and model 2 read the BD text beside the response, so the
  page has a picker for which text the sentence answers (three texts, read
  from the database by `GET /api/response-trial-texts`).
- Two tick boxes: ask the cloud model or not; and, if the safety check stops
  the sentence, show what the later parts would have said anyway (trial
  only: in real use a stop is a stop).
- New settings, all 'off' unless the private file says 'trial':
  `stages.safety_check` (+ `safety_name`, `safety_think`),
  `stages.model2_local` (+ `model2_local_name`, `model2_local_think`),
  `stages.model2_cloud` (+ `model2_cloud_name`, which must be a model the
  server knows the price of). They decide nothing about any real response.
- THE SERVER'S OWN SPENDING LIMIT: `response_stages/spend_limit.js` and the
  setting `spend.cloud_monthly_dollars`. The server adds up what each call
  to the outside service cost, from what the service says the call used,
  keeps the month's total in a private file and stops calling at the limit.
  0, no setting, or a total that cannot be read: no call.
- The outside service is sent only text that BOTH removers have been over
  and passed. Its key is read from a file of its own in the private data
  folder and is never logged or sent to a page.
- 118 tests pass. Canaries RED, build 2026-12-23a.

## 2026-12-22 — increment 5 begun: model 2's judging step, on a local model

- Model 2 (the author's term: "the forthcoming editing model, whether cloud
  or local") is in two steps, judging then rewording. The judging step is
  built: `response_stages/model2_judge.js`. It reads a response as the client
  screening and server model 1 left it (labels and all), beside the text it
  answers, and answers a fixed form of yes/no findings; the code, not the
  model, turns the findings into pass, decline or refer. Rude words are
  noted and never a reason to stop.
- One step, any model: how the question reaches a model is a "backend".
  `local` (Ollama) is built; the cloud backend waits for the author's key.
- An invitation to get in touch is PASSED ON (the author: "Passed on but
  reworded with something like - sadly to maintain legal compliance we cannot
  facilitate user contacting"). The judging step notes it (`invites_contact`),
  and for an invitation, saying nothing more and not relating to the text do
  not stop it; every safety finding still does. The rewording step (not
  built) is to put BD's sentence in its place. Build 2026-12-22p.
- The CLOUD backend is built (build 2026-12-22q): the outside service
  (Anthropic's Claude, `claude-haiku-5-5`) through its own library
  (`@anthropic-ai/sdk`, a new dependency), with the same instructions and the
  same fixed form, which the service enforces. The key lives in a private
  file outside the project folder and is handed in by the caller; a refusal,
  a cut-off answer or an error is a failed step. Each call's cost is counted,
  and a run stops asking at its spending limit. Invented test text only.
- A contact detail or meeting place still readable inside an invitation is
  passed on too, flagged (`contact_left`) for the rewording to take out (the
  author: "pass on for rewording"). Outside an invitation it still stops the
  response. A web address is never passed on: only addresses BD curates may
  appear (the author: otherwise "the entire screening system can be
  bypassed"). Build 2026-12-22r.
- SAFETY QUESTIONS ADDED (the author: "surely we need normal toxicity
  testing"; "a child or vulnerable adult could be reading a response if it
  is published. Effective screening is the responsibility we have taken
  on"): hate, sexual, sexual_child, violence, illegal and unsuitable each
  stop a response; abuse now names bullying and harassment; anything sexual
  about a child is declined and the curator is told (`tell_curator`). The
  model is told who may be reading, and to answer yes when unsure of these.
  Build 2026-12-22s.
- SERVER MODEL 1 GAINS A SAFETY CHECK BEFORE IT STRIPS
  (`response_stages/safety_check.js`, build 2026-12-22t). Measured: the large
  remover took an age out of an invented response as identifying detail, and
  the judging step after it could no longer see the response was about a
  child. So a local model now reads each response as it arrived, asks model
  2's safety questions in model 2's own words (one wording, two readers),
  and stops the response on any yes; a failed check stops it too. The large
  remover is also told to leave an age and words for a child.
- `response_tests/run_model2.js` runs the private test set through every
  layer and reports what model 2 decided against what it should. TRIAL ONLY:
  nothing in the server uses the step yet. Build 2026-12-22o.

## 2026-12-22 — the notice no longer says a first name is left in

- The author: saying so "might encourage" a reader who wants to be identified
  to run a first name and surname together as one word. The rule itself is
  unchanged; the reader's notice and the list under the response box simply
  do not state it. The list now says "a person's name". Build 2026-12-22n.

## 2026-12-22 — a first name on its own stays

- The author: "there is really only a loss of accidental id when there is a
  surname as well"; the client screening and server model 1 are a backstop
  for accidents, and model 2 does the finer work. So a first name alone is
  left in ("my friend Janet"), and a first name with a name beside it goes
  ("Janet Smith" becomes [person]). A capitalised word BD does not know
  still goes when alone, since it may be a surname. Places are unchanged.
- Names that are also words (Hope, Grace, Rose: `NAME_WORDS`) are treated
  as first names, so "Hope against the evidence" keeps its Hope.
- Server model 1 follows the same rule in both its models
  (`firstName()` from `response_checks.js`, version 2026-12-22m).
- The notice's third paragraph is rewritten to say what now happens: details
  are removed on the reader's own device, then by BD's own AI, and only
  then may a cloud AI see the text.
- Canaries GREEN, build 2026-12-22m.

## 2026-12-22 — Google is an allowed word

- The author, from a trial: "Google" was stripped as an unknown capitalised
  word. It is now in the list of ordinary capitalised words the client
  screening leaves in (`ORDINARY_CAPS`, `response_checks.js` 2026-12-22k).
- Server model 1 leaves the same words in (its small model had taken
  "Google" as an organisation): `allAllowed` in `entity_model.js`.
- Canaries RED, build 2026-12-22l.

## 2026-12-22 — the reader's page strips; the server sees only what is left

- The author: the first screen exists to keep a reader's personal details
  off BD's server. Until now the page ran the checks only to show a preview
  and sent the text as typed. Now the page sends the STRIPPED text, labels
  and all (`onConfirm` in `response_box.js`); if the checks cannot run on
  the page, nothing is sent.
- The server still runs the same checks on what arrives, for a request made
  by hand: `check(text, allow, { labels: true })` keeps a label already in
  the text as a find of kind `label` and does not count it as the reader's
  own words (`response_checks.js`, version 2026-12-22h).
- So the two local models read labelled text and never the details behind
  the labels. The standing test set is now measured in that order.
- A listed given name or place that is also in BD's own texts is stripped
  when it stands right beside a name that is going: the later layers can no
  longer see the whole name to catch it.
- The trial page does the same: stage 1 runs on the page and only its
  result is sent. A comment on a trial still sends the sentence as typed.
- Terms (the author): CLIENT SCREENING = the pattern checks on the reader's
  page; SERVER MODEL 1 = the two local AI models; CLOUD MODEL (server model
  2) = the outside service. The trial page uses them; the code keeps
  stage 1/2/3. Canaries RED, build 2026-12-22i. Then its boxes were retitled "Client screening", "Server model 1 (small: <model>)", "Server model 1 (large: <model>)": GREEN, build 2026-12-22j.
- Canaries BLUE, build 2026-12-22h.

## 2026-12-22 — a removed stretch is a label: [person], [phone number]

- The author: the plain noun for what was removed helps the later models
  make sense of a message. So each removed stretch becomes a label in
  square brackets saying its kind and nothing else: [person], [name] (a
  capitalised word BD does not know), [place], [organisation], [email],
  [phone number], [web address], [postcode], [number], [time],
  [identifying detail], [meeting details], [removed] (`LABELS`, `spans()`
  and `render()` in `response_checks.js`, version 2026-12-22f). This
  replaces the three squares of earlier the same day.
- The same labels side by side become one; where finds overlap, the longest
  gives the label. A find may carry `sub` to say more closely what it is.
- A reader's own square brackets are removed by the first screen (the two
  characters; the words between stay), so a bracket in what goes on was put
  there by the screening. BD's own nodes are not touched: this runs only on
  a reader's response.
- Rude words are no longer looked for by the local screen (the author:
  they identify nobody, and the outside service may want them when it
  judges a response before rewording it). The kind `word_list` is gone.
  Nothing of a reader's is published until that service exists.
- The large local model reads the same labelled text that goes on from
  stage 2, and answers in two lists, "identifying" and "meeting", which
  only choose the label.
- The speaking voice pauses for a label, as it did for the squares.
- Later the same day: the fewest letters of the writer's own that the large
  local model may leave is 10, not 20, so a short invitation goes on once
  its where is removed (`minLeft` in `response_stages/local_model.js`).
  Canaries GREEN, build 2026-12-22g.
- Canaries RED, build 2026-12-22f.

## 2026-12-22 — a removed stretch is three squares, with no first letter

- The author: a first letter and one asterisk per letter "seems like a
  guessing game"; the mark should show that this is screening. So every
  removed stretch, of any kind and any length, becomes the same mark, three
  squares (`MARK` and `render()` in `response_checks.js`, version
  2026-12-22c). A whole name, a place or a phone number is one mark; marks
  with only spaces between them become one.
- All three layers render through the one function. Stages 2 and 3 now take
  the earlier stages' FINDS, not their stripped text, since the stripped
  text is no longer the length of what was typed.
- The setting `strip.keep_first_letter` is gone; a settings file that still
  has it loads, the group named and ignored. The reader's page no longer
  receives `keep_letter`.
- A reader cannot type the mark: it is outside the characters a response
  may contain. The speaking voice gives it a short pause and does not read
  it out.
- Responses already kept or published with asterisks are left as they are.
- Canaries BLUE, build 2026-12-22e.

## 2026-12-22 — the large local model removes; it no longer judges

- The author's picture of the system, now the code's: TWO AI models. The
  local one (this machine) has the one job that nothing identifying or
  locating a person leaves the machine; it has three layers (patterns, the
  small entity model, the large local model). The outside one (not built)
  is for abuse, distress, general safety and rewording.
- So stage 3 (`response_stages/local_model.js`, version 2026-12-22c) no
  longer answers "indirect identifier / distress / abuse". It names, word
  for word, the stretches the first two layers cannot find by matching
  words: identifying detail with no name in it ("who runs the bakery by the
  station") and the where, when and how of an invitation to meet. The code
  finds those words and masks them. An invitation itself stays ("contact
  me"): the author's choice. Words the model names that are not in the text
  stop the response; so does too little left; so does any failure.
- BD's own words are protected from it as from stage 2.
- The meeting rule added to stage 1 earlier today (build 2026-12-22c) is
  taken out again: the pattern checks are for specific contact details, and
  arrangements to meet are the local model's work.
- The standing test set scores stage 3 by what it takes out (`s3strip`).
  The trial page shows what the model read, what it took and what goes on.
- Still test text only: no local stage decides anything about a real
  response.
- Canaries GREEN, build 2026-12-22d.

## 2026-12-22 — a comment box on the trial page

- Under a trial's result the curator can write a comment on how the stages
  did and send it. The invented sentence, what each stage did and the comment
  are saved as one line in a private file outside this folder
  (`trial_comments.jsonl`), for tuning the stages. Curation code required;
  nothing is logged; a trial with no comment sent is still kept nowhere. A
  failed save says NOT saved and leaves the comment in the box.
- Canaries BLUE, build 2026-12-22b.

## 2026-12-22 — the large local model reads labels, not asterisks

- Measured on the standing test set, the large local model (stage 3) took a
  masked name for a hidden detail and wrongly stopped most responses that
  had one. Each removed stretch now reaches it as a plain label in square
  brackets ("[a name]", "[a place]", "[a contact detail]", "[a time]"),
  made by `relabel()` in `response_stages/local_model.js`; its instructions
  say what a label is. A listed bad word still reaches it as "f***", since
  it has to judge abuse.
- The labelled text exists only in the copy that stage sends to the model.
  What is stored, published and shown is still the asterisk form, so the
  brackets do not meet BD's other uses of them.
- The trial page shows what the model read. Still test text only: neither
  local stage decides anything about a real response.
- Canaries GREEN, build 2026-12-22a.

## 2026-12-21 — the local layers, on test text only (increment 4)

- **Stage 2, the small entity model.** A small service on this machine
  (`response_stages/entity_service.py`, listening on 127.0.0.1 only, never
  online when running, never printing the text it is given) marks people,
  nicknames, places and organisations; `response_stages/entity_model.js`
  masks them on top of stage 1's masking. Strip, do not stop. Fails closed.
  Three open models can be loaded and compared (GLiNER PII, GLiNER2 PII,
  OpenAI Privacy Filter, all Apache 2.0).
- Two things the first measurement taught, both now in the stage: the models
  mark ordinary nouns ("funeral", "students") as people and places, so a
  marked stretch counts only if it holds a word that is not ordinary English,
  or a capital where no sentence begins; and the model must read the text as
  typed, not as stage 1 left it. The dictionary is the `word-list` package
  (MIT) with the Mac's own word list.
- **Stage 3, the large local model** (`response_stages/local_model.js`,
  through Ollama): indirect identifiers, distress, abuse, answered in a fixed
  form; the rules are applied by the code, not the model. The text sits
  between markers made afresh for each call. Fails closed.
- **The standing test set** runs with one command
  (`node response_tests/run_test_set.js`) and writes a report. The set and
  the report are kept outside this folder: they hold invented abuse and
  invented distress.
- **The trial page**, `/response-trial`, curator only: type an invented
  sentence and see what each stage would do. Nothing is stored or logged.
- Settings group `stages`: each stage 'off' or 'trial'. Neither stage reads
  or decides anything about a real response. Canaries RED, build 2026-12-21f.

## 2026-12-21 — the notice says identifying material is removed

- The notice's third paragraph said a response containing identifying
  material "is not sent on", the wording from before stripping was chosen.
  It now reads "our own server looks for anything that could identify you or
  another person, and removes it". Canaries BLUE, build 2026-12-21e.

## 2026-12-21 — the referral email says when it was sent

- The message now has a line "Sent: 21 December 2026, 14:58 (UK time)". A
  mail app shows when a message reached that device, which on a phone that
  collects mail every 15 minutes is later than when BD sent it.
- The email is switched on (sent through the author's Gmail account to the
  address he reads). Canaries GREEN, build 2026-12-21d.

## 2026-12-21 — the referral page (increment 7)

- `/referrals`, for the curator only (every request carries the curation
  code). Each waiting response shows the text it answers, the response as
  stripped, why it was referred, and the proposed name, note and text, which
  can be edited. Two choices: Publish this, or Decline. An edited text is
  checked again by the server; if the checks find anything it is not
  published and the page says what was found.
- A referred response waits in a file of its own outside the served folder,
  the database and the backups, and leaves it the moment it is decided. A
  damaged file is never overwritten.
- "Rf N" beside Sv / Wr / Re shows the curator how many are waiting.
- An email to the curator on each referral (`response_mail.js`, nodemailer):
  a count and a link, no response text. Off until the account's details are
  in the private settings file.
- Test setting `refer.curator_sends`: a send with the curation code is
  referred instead of published, so the page can be tried before the stages
  that refer exist.
- The email's link is to butterflydreaming.net, where the viewer is served
  (the .org landing page has no such page). Canaries RED, build 2026-12-21c.
- Canaries BLUE, build 2026-12-21b.

## 2026-12-21 — a response's stripped text is kept, privately

- The author's decision, replacing "BD does not keep a reader's original
  words": a response as accepted has had identifying details stripped and
  is released as CC0, so BD keeps it; what was declined, with what decided
  it, is "potentially very valuable information".
- Only the STRIPPED text is kept, never the words as typed, with the
  decision record (date, node answered, outcome, stage, reason, scores). No
  network address, nothing about the device. It goes to a file of its own
  outside the served folder, the database and the backups. A plain file for
  now.
- Settings `keep.responses` (off unless the private file says so),
  `keep.declined`, `keep.days` (a time limit; 0 = none).
- A send refused before the queue is not kept: the sender is told to change
  it and send again.
- The notice gains a sentence saying a private copy is kept with identifying
  details removed (a draft for the author and his solicitor).
- Canaries GREEN, build 2026-12-21a.

## 2026-12-20 — the response window closes when a response is sent

- The author: after a send "the send button remains the same as does the
  response. I think it would be clearer if the window just closed - it
  could always open again onto that last message if still on the same node".
- When the server says a response was received, the window closes, the
  words leave the box and this device's drafts, and the Respond button
  carries a tick. Pressing it opens the window onto the received message
  (and, for the curator, the debugging view). The message goes when another
  node is read or new words are typed. A send that is refused leaves the
  window open as before, with the words in place.
- Canaries RED, build 2026-12-20m.

## 2026-12-20 — the published-by lines move to the foot of a response

- The author: the line under the header was confusing, "separating both one
  post from another and the header from the content". The lines (published
  by, the note, how to tell us) now sit below the response's text, smaller
  and dimmer as before, set off by space with no rule.
- Canaries BLUE, build 2026-12-20l.

## 2026-12-20 — larger arrowheads on response edges

- The author: "given the importance of direction in the ordering of
  responses it would be better to increase the size of the arrow heads by
  say 60%". The head on an edge to a response, or to a Responses hub, goes
  from 0.6 to 0.96. Other arrowheads are unchanged.
- Canaries GREEN, build 2026-12-20k.

## 2026-12-20 — a nearer arrival, and Close always in sight

- **A response to a response landed a long way off screen.** A new node is
  now placed 110 to 200 units from the one it answers (it was as far as the
  nearest neighbour, which is far when there is only one), more directions
  are tried, and if it is still out of sight the view zooms out smoothly to
  show everything.
- **The response panel's title and Close stay at the top** while the rest
  scrolls under them, so Close is in sight at the notice's button.
- Canaries RED, build 2026-12-20j.

## 2026-12-20 — test responses are numbered (temporary)

- Every test node was called "Test response". Each is now "Test response
  (N)", counted in `~/BD_response_data/stand_in_count`. Temporary: it goes
  with the stand-in rewrite.
- Canaries BLUE, build 2026-12-20i.

## 2026-12-20 — a new response shows without a reload

- The author: a new node not showing until the page is reloaded "is
  serious". The server now tells every open page when a response is
  published or removed (`corpus_updated`: addresses only, never text). Each
  page fetches those nodes and makes its graph agree.
- **If you are looking at the node answered,** the new response appears
  beside it within a second, in a clear place on screen, without moving
  anything else, and wears a thick ring for six seconds. A hub appearing,
  or a node being removed, redraws that view (without adding a "Back To"
  step).
- **Catch-up:** a page that slept or lost its connection asks what changed
  (`corpus_since`) when it reconnects, and every five minutes.
- `bd_tool.js unpublish` tells the running server, so open pages drop the
  node at once.
- **A response is marked in its label, "↳ name".** Borders carry state in
  this viewer (they are cleared on every node in view), so the 2px border
  written earlier today never showed; it is removed. Shape and label only.
- Publishing is now ON for the curator on the live site (stand-in rewrite,
  curation code only), by the author's decision.
- 70 tests. Canaries GREEN, build 2026-12-20h.

## 2026-12-20 — publishing a response (increment 8), switched off

- **A response can become a node.** `response_publish.js` writes it: a text
  node with `source: "response"` (always; a test fails otherwise), the
  header block at the top of its text, `responds_to` (what it answers) and
  `branch` (the text at the top of its tree).
- **Where it hangs.** Directly under the node it answers while there are
  few. One more than `limits.hub_threshold` (6) and a **"Responses (N)"
  hub** is put between the node and all of them. A hub takes no response.
  A response takes responses, so a tree can grow.
- **Limit:** `limits.per_branch_per_day` (10) new nodes on one branch a day.
- **Only the stand-in rewrite exists,** and it publishes the sender's own
  (stripped) words, so it is taken only for a send carrying the curation
  code. A reader's response is never published by it.
- **On the graph:** a response is the text rectangle with clipped corners
  and a 2px light border; a hub is a barrel with its count. A response is
  not marked as the "next passage".
- **Above a response's text:** "Published by ButterflyDreaming on …", the
  note, and "To tell us about this node, write to … and quote …".
- **`bd_tool.js`:** `responses` (list), `unpublish <address>`,
  `names-allowed <address> on|off`.
- **Off on the live site:** `responses.publishing` is false. A page must be
  reloaded to see a new node (there is no live update yet).
- 70 tests. Canaries RED, build 2026-12-20g.

## 2026-12-20 — Information becomes a hexagon

- The Information node was a clipped-corner rectangle. It is now a
  **hexagon** (64 x 44), which frees the clipped corners for response nodes
  and keeps all five entry nodes different from each other.
- Canaries BLUE, build 2026-12-20f.

## 2026-12-20 — whose names are safe to leave in a response

- The checks leave in any capitalised word BD's own texts contain. From now
  on a node's words count if it is **not a published response**, or if the
  curator has set **`names_allowed: true`** on it. So the list no longer
  grows by itself with every response published; it is extended one node at
  a time, by hand.
- Nothing changes today (there are no response nodes yet): the list is the
  same 804 words. The rule is `countsForNames` in `response_node_info.js`.
- It relies on publishing always writing `source: "response"`; a test for
  that belongs with publishing (increment 8).
- 58 tests. Canaries GREEN, build 2026-12-20e.

## 2026-12-20 — the "received" message reworded

- "You won't hear from us about this one." becomes "For legal reasons we
  cannot reply to you about your response, other than by publishing it after
  editing." (the author's wording, lightly fitted to the sentence before it).
- Canaries RED, build 2026-12-20d.

## 2026-12-20 — responses in English only, for now

The cheap checks read the Latin alphabet, so a name in Chinese or Cyrillic, a
phone number in another script's digits, or a message in emoji passed unseen.

- **Look-alikes are folded first:** full-width and styled letters and digits
  become ordinary ones, so they are then caught as the numbers and names
  they are.
- **A fixed set of characters:** English letters, accented Latin letters,
  digits, ordinary punctuation, curly quotes, dashes, the pound and euro
  signs, spaces and line breaks. Anything else, emoji included, is taken out
  and replaced by asterisks, with no first letter kept.
- **Mostly not English:** when more than half of a response is outside the
  set, or too little is left, it is stopped with "At present we can only
  accept responses in English."
- **Control and broken characters** are dropped before anything is read.
- The guidance above the box now ends "At present we can only accept
  responses in English."
- Every character in BD's own texts is inside the set, so a quoted line is
  untouched.
- 57 tests. Canaries BLUE, build 2026-12-20c.

## 2026-12-20 — sending a response: the server's intake (increment 3)

Curator only. Nothing is published and nothing leaves this machine: an
accepted response is counted, recorded without its words, and dropped.

- **Send now sends.** Agreeing to the notice sends the node, the words and an
  empty list of settings. The server answers with a message code; the page
  looks the wording up in `response_messages.js`.
- **The cheap checks** (`response_checks.js`, one file run by the page and the
  server): contact details, times and meeting dates, names, places and
  organisations, "my name is…" phrases, capitalised words BD's own texts do
  not contain, hidden characters, and a word list. **What is found is taken
  out, not refused.** A stripped stretch keeps its first letter and the rest
  becomes asterisks ("Janet" becomes "J****"); `strip.keep_first_letter`
  switches the letter off. The window shows what will be taken out and the
  response as it will be sent, as the reader types.
- **Names in BD's own texts are left in.** The server builds the list from
  the database; the page fetches it from `/api/response-allowed`.
- **The limits** (`response_intake.js`): 60 seconds with the text, 20 to
  5,000 characters, three sends a visit, six a day from one network (the
  address is scrambled with a key that changes daily and is never stored),
  60 an hour and 500 a day for everyone, five waiting on one text, no
  duplicates. All are settings, under `limits`.
- **Decision records:** one line per response in
  `~/BD_response_data/decisions.jsonl`: the date, the node, the outcome, a
  reason code and how many stretches of each kind were stripped. No words.
- **The curator's view.** With the curation code the server's answer also
  shows the text as it is sent on, and the whole text with `***` round each
  stripped stretch. `limits.curator_exempt` lets the curator send without
  the waiting and counting limits.
- **Not in this step:** settings responses (the directive table); the server
  refuses any send that carries settings. The monthly spending limit and the
  cap on new nodes per branch arrive with the stages they belong to.
- `/api/bench-log` now needs the curation code; the two bench pages ask for it.
- 51 tests: `node --test response_tests/responses.test.js`.
- Canaries GREEN, build 2026-12-20b.

## 2026-12-20 — every page under Information takes a response

- The Respond button was missing on 13 of the pages under Methods (Public
  Domain, Free, Text Only …). They hold no text yet, and the rule left out
  an information page with no text. The author: "all the descendants from
  Information need to be getting the button". The no-text condition is gone,
  and the lookup follows Information's descendants at any depth, not only
  children and grandchildren.
- Information itself, Root, the other circles and ovals and Clusters still
  take none.
- Canaries RED, build 2026-12-20a.

## 2026-12-19 — an agreement button in place of the countdown

- The notice no longer counts down ("sounds a bit like a space blast off",
  the author). At the END of the notice is one button: "I am happy with the
  conditions above. Send my response", with "Go back to my response" under
  it. It is no longer pinned in view: a reader reaches it by reading down.
- `timing.notice_pause_seconds` now defaults to 0. The mechanism is kept; if
  a pause is ever set, the button is inactive for it and a line says "Please
  take a moment to read the notice.", with no numbers.
- Tested live: notice shown, button active at once, confirm gives "not open
  yet". Tests pass (23). Canaries BLUE, build 2026-12-19n.

## 2026-12-19 — the notice before sending, and the pause (increment 2)

- **Send shows the notice,** not a send: the brief's four paragraphs under
  "Before you send", with the sentence the author approved added to the
  first ("What you send must be your own work, or already in the public
  domain."). All of it is `NOTICE` in `response_messages.js`.
- **The reflective pause:** "Send my response" is inactive for 10 seconds,
  and a line above it counts them down in words. The length is
  `timing.notice_pause_seconds` in the private settings (0 to 120), sent to
  the page in `node_info`.
- The count and both buttons stay at the foot of the sheet while the notice
  scrolls, so on a phone neither is below the fold. Go back, Close, or
  opening another node cancels the notice; returning starts the pause again.
- Confirming says sending is not open yet. Nothing leaves the device.
- Tested live: notice shown with four paragraphs, an early press does
  nothing, the count runs down, the button becomes active, confirm gives
  the "not open yet" message with the text kept, Go back and Close cancel.
  Tests pass (22). Still curator only. Canaries GREEN, build 2026-12-19m.

## 2026-12-19 — the window says the words must be the sender's own

- The bold line now reads: "Every response is reviewed for safety before
  anything is published. What you send must be your own work, or already in
  the public domain. By sending, you release it into the public domain
  (CC0)." (author's request). Tests pass (20). Canaries RED, build
  2026-12-19l.

## 2026-12-19 — "Keep it short." removed from the guidance

- With the limit at 5,000 characters the sentence no longer fitted (author
  agreed). The rest of the brief's guidance is unchanged. Tests pass (20).
  Canaries BLUE, build 2026-12-19k.

## 2026-12-19 — the response window says safety and public domain

- A second line under the guidance, in bold (author's request): "Every
  response is reviewed for safety before anything is published. By sending,
  you release your response into the public domain (CC0)." It is
  `GUIDANCE_TERMS` in `response_messages.js`, drawn from the words of the
  full notice that will be shown when Send is pressed. Tests pass (19).
  Canaries GREEN, build 2026-12-19j.

## 2026-12-19 — the information pages take responses

- An Entry node that comes off **Information** as its parent or grandparent,
  and holds text, takes a response: Aims, Methods, Development Status,
  Ethics and Law (author's decision). Information itself, Root, Settling,
  Paths, Arriving, the Families and the Clusters remain navigation only.
- Information is found by its permanent address, not its name
  (`INFORMATION_NODE_URL` in `server.js`); the rule is in
  `response_node_info.js`.
- Tested live with the code: a button on Methods, Ethics and Law and a text;
  none on Root, Information or Paths. Tests pass (18). Canaries RED, build
  2026-12-19i.

## 2026-12-19 — responses up to 5,000 characters, and on texts only

- **The length limit is 5,000 characters** (was 600; author's decision).
  One number, `MAX_CHARS` in `response_messages.js`, and the `too_long`
  wording beside it.
- **Only a text takes a response.** Root, every Entry and Family (the
  navigation circles and ovals, Settling and Paths among them) and every
  Cluster are for navigation and have no Respond button. This reverses the
  change made earlier today. Among texts, gateways and the title node at the
  head of a work take none either.
- Tested live with the code: no button on Root, Methods or a gateway; a
  button on a Tao Te Ching passage and on a Kolam module node; 5,001
  characters gives the too-long message. Tests pass (17). Canaries BLUE,
  build 2026-12-19h.

## 2026-12-19 — the response window gains the existing editing tools

- **The cards stay the place for working on text; the response window is the
  place a response is sent from** (author's decision). Two buttons join them.
- **Bring in from card:** puts the words selected in a card into the
  response, or the whole card being looked at when nothing is selected.
  Directive and header lines, `{?…}` tentative marks and highlight or link
  markup are taken down to the plain words.
- **A microphone in the window,** press and hold, on the same engine as the
  cards' (`window.BD_SR`), so it works in Browse too. The words go in at the
  cursor, with no alignment marks. Transcription happens in the browser.
  While the window is the destination the engine's log line carries the
  length only, never the words.
- **The "written for another text" refusal is gone.** A passage copied from
  one node can be pasted into a response on another; BD's own header and
  directive lines are dropped on the way in.
- Tested live: bring in a whole card (462 characters, no directives), bring
  in a selection at the cursor, paste a copied node with header lines and
  markup. **The microphone is NOT tested end to end** (no microphone in the
  test browser): its button, states and wiring are checked, the recording is
  not. Canaries GREEN, build 2026-12-19g.

## 2026-12-19 — a visit ends at 90 minutes; more nodes take responses

- **A visit ends 90 minutes after the tab was opened** (author's decision).
  The page saves any draft, disconnects and shows "This visit has reached 90
  minutes and has ended" with Reload. The start is kept in `sessionStorage`,
  so a reload inside the 90 minutes is the same visit. A browser with the
  curation code entered is exempt, as it is from the 60-minute idle expiry,
  which is unchanged.
- **Any node that holds text takes responses,** not only texts: Root,
  Methods, Ethics and Law and the other Entry and Family nodes with prose.
  Gateways still do not. Root says which node it is at first arrival, so its
  Respond button does not wait for a tap. Still curator only.
- Tested: a visit made to look 91 minutes old ended on the next minute's
  check with the draft saved and the connection closed; Respond shows on
  Root at arrival, on Methods and on a text, with the code. Canaries RED,
  build 2026-12-19f.

## 2026-12-19 — the response box (increment 1), for the curator only

- **A Respond button** at the left of the Back row, on a text that takes
  responses. It opens a sheet directly under the text pane: the guidance,
  the box, a character count, Send, and "Your drafts on this device".
- **Nothing typed leaves the device.** Send says sending is not open yet. A
  draft is saved in the browser's own storage 0.4 s after a keystroke, one
  per text, and is there after a reload. No line of the box's code writes
  the text to the console, which is forwarded to the server's log.
- **Paste is plain** (a textarea). A pasted draft whose `%%bd_node_url` line
  names another text is refused with the fixed message.
- **`node_opened` / `node_info`:** the page says which node it is showing;
  the server answers with switches only. A gateway, and a node that is not a
  text, has no box.
- **`responses.curator_only`** (new, on by default): every response switch
  applies only to a connection that presents the curation code. The box is
  on for the curator and invisible to readers.
- New files: `response_box.js`, `response_messages.js` (every wording, one
  file, shared with the server), `response_node_info.js`. `viewer.js` gains
  three hooks (`bd:node-read`, `bd:open-node`, `BD_READER_SOCKET`) and is
  otherwise untouched. `#jb-left` replaces the Back row's `::before` spacer.
- Tested on a second instance, then live: type, reload, draft still there;
  another text's box is empty; the drafts list opens the other text; the two
  length messages; paste for this text and for another; the sheet follows
  the pane in Create and is hidden in View; with no code or a wrong code the
  button is absent. `node --test response_tests/responses.test.js` passes
  (15). Canaries BLUE, build 2026-12-19e.

## 2026-12-19 — groundwork for the response system (increment 0)

Repairs and scaffolding only. Nothing a reader can do has been added.

- **No link can carry text into BD.** An old-style link (`?data=`, `#data=`,
  `?j=`) used to bring a script with it, which the page put on a card and
  loaded into the module. Such a link now opens the node it names, as
  published, and the script in it is not read (`OLD_LINK` in `viewer.js`).
  `handleReturnFromStandalone` (289 lines), `buildBdSelfUrl`, `buildJspUrl`,
  the link-packing half of `buildExternalWebsiteUrl`, and the hidden "Copy
  external url" button with its handler are deleted. A slider change made in
  a frozen standalone player no longer comes back with "Enter BD".
- **The database login is read from `config.js`** through the new
  `db_login.js`, by `server.js`, `bd_tool.js` and the ingest scripts. It is no
  longer written in any of them. `config.example.js` shows the names.
- **`/api/speak` needs the curation code.** Nothing on the site calls it.
- **No network address in the log.** The "refused private path" line was the
  one place a plain address was written.
- **84 empty unlabelled nodes deleted** from Memgraph, after a backup: 42
  pairs joined only to each other, left by a migration on 21 August. 507
  nodes and 2,761 edges before; 423 and 2,719 after.
- **`response_settings.js`** loads the response system's switches from a
  private file outside this folder (`~/BD_response_data/response_config.js`).
  No file means everything off, which is the present state. Nothing reads
  the switches yet. `response_stages/stand_in_rewrite.js` is a test-only
  stand-in for the rewrite, unused so far.
- Tested on a second instance, then live: `?data=`, `#data=` and `?j=` links
  carrying planted text to a text node and to a module node open the plain
  node, and the planted text appears nowhere on the page, in the graph or in
  any input; a link naming no node opens Root; `/n/<uuid>` and `?view=1`
  arrive as before; `/api/speak` answers 403 without the code;
  `node --test response_tests/groundwork.test.js` passes (7). Canaries GREEN,
  build 2026-12-19d.

## 2026-12-19 — the count of readers online is restored

- Author's decision (status document v.3, section 5.3). The server again
  sends `user_count` on every connect and disconnect and answers
  `get_user_count`; the status panel shows "1 reader" / "N readers".
- It counts connections, so two tabs are two. Nothing that depended on
  pairing came back with it.
- Tested: 1 reader, 2 readers with a second connection, 1 again when it
  closed. Canaries RED, build 2026-12-19c.

## 2026-12-19 — Device shows a plain link to the node's View

- With the relay off, Device no longer mints a token. It shows a QR code and
  the link `/n/<uuid>?view=1` for the open node. The other device opens the
  published node by itself, a whole collage with its words included, and
  nothing passes between the two devices. It does not follow sliders.
- Shown on text nodes as well as module nodes: a group can put any text on a
  big screen.
- Slider following is noted for later in `PLANNING_REGISTER.md`.
- Tested on the public site: a collage node and a Tao Te Ching passage; the
  link opens in View. Canaries BLUE, build 2026-12-19b.

## 2026-12-19 — three repairs before the response system

Found by the survey for "Building the BD response system"; fixed on the
author's word the same day. All three verified on a test copy (port 8081) and
then on the live site.

- **No document is served.** `express.static('.')` serves the whole project
  folder, so every `.md` in it (tracked or not) answered at
  `<site>/<file name>`. `PRIVATE_PATHS` now refuses `.md` and `.cypher`.
  Private working documents live outside the folder from now on.
- **The four curator.html write routes need the curation code**
  (`requireCuration`, header `X-BD-Curation-Code`): create-cluster,
  create-subfamily, save-cluster-parents, save-subfamily-parents. They had no
  check. curator.html sends the code (same storage key as the viewer's code
  field; it asks once if absent).
- **The device relay is switched off** (`DEVICE_RELAY_ENABLED = false` in
  server.js): a socket presenting a token is refused, relay message types are
  dropped, the Device button is hidden. `bd_relay.js` is untouched. It stays
  off until it can be limited (same network, validated directive lines only).
- Canaries GREEN, build 2026-12-19a.

## 2026-12-16 — the Back button names where it goes: "Back To: <node>"

- Destination = top of `history`, read as restoreState reads it
  (chipNode || parent). The old "names where you are" rule belonged to the
  paired layout (Local beside Remote); the card head names where you are.
- Nothing to go back to: "Back To:" with no name, neutral grey, opacity 0.2.
- paintNodeButton no longer cuts names at 13 characters; the wider button's
  CSS ellipsis does it at the real width ("ButterflyDreaming" fits whole).
- Tested: Root → Methods → Ethics and Law → Back → Back, label right at every
  step. Canaries RED, build 2026-12-16f.

## 2026-12-16 — the Back button is bigger, centred, and says "Go Back From:"

- Role line "Local:" → "Go Back From:" (author's wording). With pairing gone
  there is no Remote to distinguish it from.
- Centred in the control bar by flex spacers (::before balancing #jb-right,
  or ::after when #jb-right is hidden): true centre on desktop and on a 390px
  phone; pushed left, never overlapped, if the right group outgrows its half.
  min-width 150px, name 15px, role 11px.
- ROOT_ARRIVAL_MESSAGE and the Paths node text say "Back button" now
  (DB, backup first).
- Canaries BLUE, build 2026-12-16d.

## 2026-12-16 — Sv refused Root after a second tap on Root

- Re-tapping Root re-centres the graph through the "past the last chunk"
  branch of advanceOrNavigate, which set readingState = null. The card stayed
  on screen, so the author edited it and Sv said "tap a node first".
  readingState is now kept there; a further tap just re-centres again.
- Canaries GREEN, build 2026-12-16c.

## 2026-12-16 — links to other nodes inside node text

- New inline markup `<<n:<uuid>>>Methods<</>>` (uuid = the end of the target
  node's permanent url). Renders as an underlined gold link; a tap opens that
  node exactly as a canvas tap would, so Back returns. Linked BY ID, not name,
  so renaming the target does not break it. A uuid no node carries posts a
  system card. Cmd/Ctrl-click opens `/n/<uuid>` in a new tab.
- In Create mode a click only places the caret. (Every card body is
  contenteditable, Browse included, so "is it editable" could not be the test.)
- Sv round-trips the markup (serialiseHighlights); speech reads only the text.
- Root's text now links Methods and Ethics and Law (DB, backup first).
- Canaries RED, build 2026-12-16b.

## 2026-12-10 — paste is plain text in reading cards (the Safari black card)

- The `[pane]` log from the author's Safari disproved the scroll theory:
  after the paste the card was 616px, scrolled correctly, caret in view.
  The text was there but invisible: Safari pastes FORMATTED text, so black
  prose from a document landed black-on-black (seen only when selected,
  blue), and typing after it inherited the black, caret included.
- Pastes into a contenteditable card now insert plain text (multi-line as
  one text node, so a single newline does not save as a paragraph break).
- CSS: inside an editable card body, any element's inline colour or
  background is overridden (the `.hi-*` highlights excepted); caret white.

## 2026-12-10 — Safari blank card pane after a big edit (measure + mitigation)

- The author, in Safari: select-all + delete on Methods left the card pane
  black with no caret for ~30 s; a long paste stayed invisible until a
  scroll. No script ran meanwhile. Suspect: the pane left scrolled past its
  new end after the card shrank, and Safari not repainting.
- On each edit in `#current-stack`: log `[pane]` (scroll position, pane and
  card heights, whether the text block survived, caret position) BEFORE
  correcting, then clamp the scroll, bring the caret into view, and nudge a
  repaint. Not reproducible in Chrome; the log from Safari will say whether
  the theory held.

## 2026-12-10 — Sv reads text typed after a full delete

- Select-all + delete in Safari removes the card's `.chunk-text` block, so
  text typed or pasted afterwards sat outside it and `readChunkBody` read
  nothing: Sv refused the save as EMPTY. It now also reads text outside the
  block (line divs become newlines). Seen on Methods and, earlier today, on
  Conversations.

## 2026-12-10 — helper messages deleted

- The last two helpers (`helper-how-to`, `helper-nav-hint`) and their
  `HelperHub` are deleted from the database (backup first). Nothing had
  shown them since the start-up sequence was retired on 2026-07-25.
- `helper_messages.md` is deleted; DOCS_INDEX, BD_SYSTEM_OVERVIEW and the
  server comment say so. `bd_tool.js sync-helpers` is left in place, unused.

## 2026-12-10 — letters mode, switchover: database and rename (steps 6, 8, 9)

- **Backup first**, then the three pairing helpers (`helper-no-partner-waiting`,
  `helper-paired-success`, `helper-partner-disconnected`) are deleted from the
  database and from `helper_messages.md`; `helper-how-to` loses "— or your
  Remote once paired" (synced with `sync-helpers`).
- **Conversations → Paths**: the Entry's `name` (id and `/n/7a3400f0-…` URL
  unchanged), the octagon style, the retrace hint, the `JOURNEY_ARROWS` key,
  the `dump-nav-nodes` query, and "Click 'Paths' to start browsing" in
  Settling Meditation. The dump query now also matches "Settling Meditation"
  (it was looking for "Settling" and missing it).
- **`nav_nodes_text.md` regenerated** from the database; the July copy full of
  pairing text is gone.
- **Docs:** a letters-mode note heads DOCS_INDEX, CONTINUATION,
  PLANNING_REGISTER and BD_SYSTEM_OVERVIEW, pointing at tag `dyad-final`.
- `main` now carries letters mode; the live folder runs it.

## 2026-12-10 — letters mode, step 7: leftover text

- **Copy Link's scope notice** loses "Planned: readers working in a pair will
  be able to save new work as a node of its own."
- **Stale comments in `index.html`** that described the paired `{?}` use and
  the retired Explore button are corrected.

A sweep of strings a reader can see (`textContent`, titles, placeholders,
system cards) found no other pairing, partner or chat wording in the code.
The pairing CSS went in steps 1–3.

Still to come, at switchover, because they change the shared database:
- **step 6:** delete the three pairing helper messages and trim
  `helper-how-to`, in `helper_messages.md` and the database together;
- **step 8:** rename Conversations to Paths;
- **regenerate `nav_nodes_text.md`** after both, and after the author's Sv
  edits.

---

## 2026-12-10 — letters mode, step 5: no presence signal

**The "N connected" count is gone.** That covers `broadcastUserCount`, the
`get_user_count` request and the client's `user_count` handler. The letters
mode has no presence signals: nothing tells a reader that anyone else is
there.

The status line (`#user-count-panel`) stays. It still carries module status
messages (`BD_STATUS`).

Checked on the test copy with two raw clients side by side. The second
client now receives **nothing at all** from the first: no message from one
browser reaches another. The status line is empty at boot and shows a module
message when one arrives. The browse is unchanged.

---

## 2026-12-10 — letters mode, step 4: the server's pairing, and the handshake renamed

What went from `server.js`:
- **Pairing state and matching:** `waitingUser`, `pairedWith` and `inChat`;
  the `ready_to_pair`, `unpair`, `leave_chat`, `breadcrumb`, `gn_mark` and
  `buddy_card` handlers.
- **The pair code:** `PAIR_CODE` and `pairCodeOk`. If `config.js` still holds
  one, it is no longer read.
- **The disconnect grace period** that held a pair open across a reconnect:
  `GRACE_MS` and the purge timers.
- **The helper and system-card senders** (`sendHelperByName`, `loadHelpers`,
  `sendSystemCard`). Every message they sent was a pairing message. The helper
  messages stay in the database and in `bd_tool.js`.
- **`purgeStaleUsers`.** No `:User` node has existed since July.
- **The `bd_device_id` cookie and its parser.** They existed only to stop
  self-pairing on one device. **BD now sets no cookie at all.**

**The start-up handshake** is renamed on both sides: `enter_chat` /
`chat_ready` becomes `reader_ready` / `reading_ready`, and the client's
`handleChatReady` becomes `handleReadingReady`. It still opens Root's
reading. The client's always-false `pairingState` is gone too.

Checked on the test copy (port 8081):
- **Two raw clients side by side:** the old pairing messages now do nothing.
  The second client received only the "connected" count, which step 5
  removes. A module token is still issued, so the device relay works.
- **Headless browser against the live site:** Root's reading at boot, the
  browse, rings, cards, New and a module node are all identical, with no
  errors.

---

## 2026-12-10 — letters mode, step 3: cards between partners

What went:
- **Sending a card to a partner:** the Send button `#chat-send-btn`,
  `sendTopLocalCard`, and the delivery acknowledgements with their "delivered"
  stamp.
- **Receiving one:** the `buddy_card` handler, `prependPartnerCard`, and the
  `'received'` card kind with its "Remote (N.M)" labels.

Every card the server sent through `buddy_card` was a pairing message, so the
whole inbound path went. `prependSystemCard` stays, because the client's own
notices use it.

**The card stack itself is unchanged:** reading, New, ↓ and ↑, Copy Link, Sv,
collage and module scripts.

`updateSendBtn` is now `refreshModuleState`. Only its Send line was pairing;
the rest keeps Player, View and the module and text classes in step. Its boot
call, which used to happen when Send was bound, stays.

Checked headless against the live site:
- the same browse, with the same cards (11);
- New adds Local (1) on top;
- a module node (bd_V_Kolam_001) sets the module state.

All identical, with no errors.

---

## 2026-12-10 — letters mode, step 2b: where the partner is (Blue Node, Common, route view)

What went:
- **The partner's marks on your graph:** the Blue Node (their position), the
  Common record (`gnStack`, `gn_mark`), the remote view sets, the route view
  with its bridge path and next-step arrow, and the arrival pulse.
- **The corner buttons** `#bn-btn`, `#gn-btn` and `#clear-merge-btn`.
- **The retired Explore leftovers** (`sendExplore`, `handleExploreMsg`, the
  never-shown snap dialog).
- **`fetchNodeByUrl`**, which existed only to fetch the partner's node.
- **The partner-only constants and Cytoscape styles** (`route-step`,
  `bridge-edge`, `buddy-gone`, `bn-edge`).

What changed:
- **`renderMembership`** paints your view only: a thin white outline on every
  visible node, and a thicker one on your centre. That is what a solo reader
  saw before.
- **`renderMarks`** is that pass plus the Local button repaint.
- **`scheduleBlueReassert` is now `scheduleMarkRepaint`.**
- **`skipNextSave`** existed only to keep a route out of the Back history, so
  it went too.

`viewer.js` is about 1,300 lines shorter.

Checked headless, comparing the live site with the test copy: the same browse
down to a text node and back with Local; the same ring widths (3.2 px on your
centre, 0.8 px elsewhere) and the same edge widths and colours; resize; a
deep-link arrival at Conversations; Ink mode. All identical, with no errors.

---

## 2026-12-10 — letters mode, step 2a: the partner's trail

What went:
- **Sending your position** to a partner: `publishPosition`, `emitPosition`,
  `publishCurrentPosition` and `currentLocalViewIds`. `addYouChip` no longer
  publishes anything.
- **The partner's breadcrumb strip:** `buddyCy`, `#cy-buddy`, `appendBuddyChip`,
  `panBuddyCyToLatest`, `resetBuddyBar` and their tap and zoom handlers.
- **The `buddy_breadcrumb` handler.**

The strip had been hidden since the breadcrumb bars were retired. Your own
retired strip (`youCy`) and the Local button are unchanged.

Checked headless, with the same browse on the live site and on the test copy:
Root → Settling → Conversations → Emotion → Difficult Emotions →
Wound/Healing → Tao Te Ching, then the Local button back. Both gave the same
visible nodes, cards and Local labels.

---

## 2026-12-10 — letters mode, step 1: no way to start pairing

BD is moving to the letters mode: readers browse alone, and nothing one reader
does reaches another (brief `Recoding BD to a letters mode.md`; survey and plan
`LettersMode_Survey_and_Plan.md`). The complete paired version is the tag
`dyad-final`.

Step 1 removes the way in:
- **The Pair button** (`#chat-btn`), `togglePair` and its label logic.
- **The pair code:** its store, its field in the development notice, and the
  email link asking for it.
- **The `pairUnlocked` latch.**
- **The client's handlers** for `wait_state`, `paired`, `pair_denied` and
  `buddy_disconnected`.

The development notice now says only that this is a development version and
that the reading works. The speech download note keeps its place in the top
row: `#pair-control` becomes `#status-corner`, and `#pair-status` becomes
`#speech-status`.

`pairingState` stays for now, always false. Its remaining readers are partner
code that steps 2 and 3 remove.

Same day, on the live branch, before this step: the socket query route now
runs only the viewer's own read queries (commit 441ccdf).

---

## 2026-11-02 — a deep link could not load a local voice, and had not since 23 October

*"thats fine but i am hearing her on my mac here but not on my phone"*. His
phone's forwarded console had it exactly:

```
[piper] local/ringlet unavailable (fetch 404 for voices/ringlet.onnx.json)
        — falling back to en_GB-alba-medium
```

`voiceUrls` returned **`voices/...` with no leading slash**, so it resolved
against the PAGE. On `/` that is `/voices/...` and right; on a permanent node URL
it is **`/n/voices/...`, which 404s.** His Mac was on `/`, his phone on a shared
`/n/` link.

**It had been broken since `/n/` shipped on 2026-10-23, and the fallback hid
it.** `VOICE_FALLBACK` answers a missing local voice with a PUBLIC one, whose URL
is absolute and so unaffected — so every deep-link visitor for ten days was
quietly fetching the **60.3 MB HuggingFace alba instead of the 19.4 MB local
build**, and still hearing a voice. Nothing looked wrong. It only became
audible the day the local voice stopped being alba.

**A fallback that works too well hides the fault it is covering.** The lesson is
not to remove it — a visitor hearing something beats silence — but that a
fallback needs to be *visible* when it fires. It was: that WARN line has been in
the log for ten days.

Both local-voice URLs are now root-relative. One sibling found in the same
sweep and fixed: `url('cursor-wings.svg')` for the butterfly cursor, which
resolved to `/n/cursor-wings.svg` and failed silently back to `auto`.
`/speech_lexicon.json` was already correct.

---

## 2026-11-02 — BD speaks in the author's wife's voice

*"i'm thinking just to substitute as the BD default and we will substitute again
after the next recording - i wanted various folks to hear it in BD"*. So this is
the voice as it stands, deliberately, with the second recording (prompt set v4)
to replace it.

Three small changes and one measurement that changed the plan:

**Default** — `SPEAK_VOICE` returns `local/ringlet`. alba stays reachable as
`?voice=local/alba_int8dp` for comparison.

**Pace 1.00, derived not guessed.** alba sits at 1.50 because he judged it
*"much faster ... slowed down by at least 50%"*; with that applied he reported
the two *"talk at roughly the same rate"*. So alba x 1.50 == ringlet x 1.00, and
1.00 is what his own comparison implies. Written explicitly rather than left to
the `|| 1` fallback, so it reads as a decision.

**A fallback, because `voices/` is gitignored.** A fine-tune has no public
original, so this is not the usual "fall back to what it was built from" — it is
a safety net. Without it, a redeployed server or fresh checkout has no
`ringlet.onnx`, and the only outcome is a 404 and **silence**. A visitor hearing
alba with a console line saying why is strictly better than one hearing nothing
and concluding speech is broken.

**THE QUANTISED BUILD IS NOT THE DEFAULT, and that is the measurement.**
`make_quantised_voice.py` was generalised to take a local source, and built
`ringlet_int8dp` at **20.1 MB from 60.6 MB** by exactly the recipe that gave
alba 19.4 MB — int8 except the duration predictor. But the utterance shift came
out at **+209 ms where alba's was -58 ms**: three times the magnitude and the
opposite sign. Same recipe, different voice, so alba's transparency is no
evidence of transparency here, and no ear has judged it yet. A heavier first
load is recoverable; an audition in a subtly wrong voice is not.

And the heavier load turns out to be modest: measured over the tunnel,
**63.5 MB in 5.1 s**, cached per device after that.

---

## 2026-11-02 — an authored reader route through a view

*"i now want to hint at a reader route though this - to this end please make the
edge out to Transpersonal Experience twice as thick with a bigger arrow head and
remove all the other edges to faint grey."*

**Driven by a property on the EDGE, not a selector naming the node.**
`buildEdgeData` already spreads every Neo4j edge property into the cytoscape
data, so `SET r.reader_route = 1` on one edge is the whole of the authoring. The
next route costs one `SET` and no code at all — where a rule naming
"Transpersonal Experience" would need editing every time, and renaming the node
would silently un-style it.

Exactly twice, both of them: **width 1.8 -> 3.6, arrow-scale 0.65 -> 1.3.** The
fourteen siblings recede to `#5a6472` at 0.4 opacity.

**Luminance, not hue.** Against the `#001f4d` ground the route reads as the
bright line and the siblings as faint at a glance — and still do in greyscale,
which is the only way it works for this author's colour vision.

**Two traps avoided.** The classes are **cleared on every view entry**: `cy`
holds the whole corpus for the life of the page and navigation is hide/show, so
a class added in one view is still on that edge in the next, and the dimming
would have followed the reader around the graph. And it is NOT `.route-step`,
which looks similar and is something else — the dynamic next-step indicator
maintained by `updateNextStep` from navigation state; sharing the class would
have made an authored route flicker as the reader moved.

Does nothing in any view where no edge carries the property, so everywhere else
looks exactly as before.

---

## 2026-11-02 — no auto logout while the curation code is entered

*"Can you make it so there is no auto log out if the code is entered please"*.
He writes node text in long sittings and steps away from it; being logged out
mid-passage is how work gets lost, and he had just lost one.

**There were TWO clocks, and one signal now satisfies both.** The client expires
after 60 minutes (`MAX_IDLE_MS`) and `safeQuery` checks the same
`wsRef.lastActivity` independently; the **server reaps at 65 minutes**
(`IDLE_REAP_MS`), measured on `socket.data.lastActiveAt`. Suppressing only the
client timer would have let the server take the socket five minutes later —
looking exactly like the bug being fixed. So while `#dev-code` is non-empty the
timer refreshes `lastActivity` **and** emits one `curating` message a minute,
which refreshes the server's clock because anything that is not `client_log`
does.

**No restart was needed, and that mattered** — he had BD open at the time. The
running server already stamps the activity clock for any non-`client_log`
message and ignores an unknown type with no `query`, so the client change alone
works; verified against the live server, three messages, no errors, connection
held. The `if (type === 'curating') return;` added to `server.js` is
explicitness, not function.

Clearing the code restarts the idle window from that moment rather than from the
last tap, so clearing the field cannot expire him on the spot. Suppression is
logged on the first minute and every thirtieth — a once-only line hides a
repeating state, a line a minute buries the log.

**The cost, stated rather than buried:** an abandoned CURATOR tab now holds a
connection slot indefinitely, which is the precise failure the reaper was added
for in August ("7 connected" with two people present). Accepted — the curator is
one known person on one machine, and losing his writing is worse than
miscounting a session. Readers without the code are unaffected.

---

## 2026-11-02 — a passage was lost, and an empty save can no longer succeed

The author: *"I seem to have just lost some work. I was saving some text under
the Methods node and received messages it was being saved okay (several saves in
fact) - but then while I stepped away ... the text is not there."*

**What happened.** Four `edit_node_text` calls reached the server, each reported
`ok: true`, and **each wrote the empty string.** Methods' `updated_at` is
11:16:14 with a text length of 0. The handler's only check was
`typeof msg.text !== 'string'`, which `''` passes, and it then announced success
for destroying the content.

**Why Methods and not Aims.** Aims already had text and its edit survived (469
chars). Methods was empty, so BD took the `chunks.length === 0` branch and built
a placeholder card to type into — and Sv's read-back returned `''` from a card
reference that no longer pointed at what was on screen. A layout write is logged
between his saves, which re-renders the stack. **A stale card reference reads as
EMPTY, not as an error**, which is what makes it lethal on a save path; the same
failure shape as "the model's newest card is not the one on screen".

**Not recoverable, and every avenue was checked.** The database holds length 0.
Memgraph's WAL, with deltas back to 23 September and last written at 11:16,
contains every Aims revision as prose and for Methods contains **only
`hint_scale` / `hint_x` / `hint_y` records** — no text was ever written.
Snapshots at 11:14 predate the saves; the manual backup at 11:07 shows Methods
already empty; Memgraph had been up seven weeks, so nothing was lost to a
restart. **The words never left the browser.**

**Closed, in two places.** The server now refuses a save whose text is empty or
whitespace unless `allow_empty: true` is passed, naming the node and saying
nothing was written. Nobody deliberately saves an empty passage, and refusing is
free where succeeding is unrecoverable. The client refuses the same case before
sending, and **as a dialog rather than `devStatus`** — a few words in a corner is
exactly what a confident user walks away from. It also asks before any save that
would cut stored text by more than half.

Tested end to end: empty refused, whitespace-only refused, a genuine save
accepted, and the 469 characters of Aims intact afterwards.

**CAUSE RETRACTED, 2026-11-02 (later).** The paragraph below claimed the
structure edit caused it. **Reading the code disproves the mechanism**: there is
no client-side delta in `viewer.js` — no `applyDelta`, no `graph_delta` — so a
concurrent database write cannot push a re-render to an open page. The layout
write is no better a candidate: Wr's own comment is *"No layout re-run —
positions are already correct on screen."* **Three explanations have now been
offered and three refuted**, including by his own successful test. The cause is
NOT established, and the honest record is that it is unknown. `Sv` now logs what
it read per chunk — card present, element `isConnected`, characters returned —
on every save, so the next occurrence accounts for itself instead of being
reconstructed afterwards.

What survives unchanged: an empty save can no longer succeed at either end, and
that is the fix that matters.

**The test below still stands as evidence, just not of the cause:** He typed three
words, saved, reloaded — present. Three more, saved — present. A third set, saved,
then waited for the session to expire naturally and reloaded: all 59 characters
intact. *"so it looks like it was the structure edit that messed it up before"*.
He is right, and the timeline is unambiguous: **11:08:19 a node was created under
Methods, taking its children from 13 to 14, while he was typing into Methods.**
His client took the delta — the log shows `hint scan: parent=Methods … total=14`
— re-rendered the card stack and detached the textarea he was in. The save path
and session expiry are both sound.

So the rule is operational, not just technical: **do not write to the graph, or
restart the server, while the author is authoring in BD.** Reads are safe.

**The underlying cause is GUARDED, NOT FIXED.** Sv may still read a stale card
and assemble nothing; what has changed is that it now says so instead of
destroying the stored text. **The guard protects what is stored, not his unsaved
typing** — a re-render would still discard whatever he had written since the last
successful save. Making the delta re-render preserve a card that is being edited
is the real fix, and remains open.

---

## 2026-11-02 — Methods: Internet Anonymity, and Local Group

```
  Anonymity  ->  "Internet Anonymity"   two lines
  new Entry      "Local Group"
```

Methods now has fourteen children. No code change: `buildNodeData`'s Entry
branch learned to prefer `display_name` on 31 October, so the newline goes there
while `name` stays flat — for an Entry the name is both the rendered label and
the lookup key, and a newline inside it breaks style selectors, queries and
breadcrumbs silently while the label still looks right. Checked first that
nothing in code or docs matched `Anonymity` by name.

`Local Group` matches the other thirteen exactly: `Entry`, `CONTAINS` from
Methods, colour `#9BB0C9`, layer `info`, empty `text` ready to fill, and its own
`randomUUID` url, verified reachable. Manual backup first, `bd_tool.js cypher`
having no auto-backup of its own.

---

## 2026-11-01 (fifth) — a floor is a low percentile, not a mean

Analysing the author's next take, at 50% on the system gain slider, the readout
said **S/N 38.6** -- his worst of three -- while the octave bands said the room
was 8 to 15 dB QUIETER than the day before in every band but one. The exception
was 2 kHz, 12.2 dB worse, and A-weighting puts full weight there, so it decided
the answer on its own.

**It was not interference. It was his mouth.** The 1.7-2.6 kHz band across the
pause, in 50 ms frames, is -96 to -103 dB throughout except for a gentle rise at
0.65-0.85 s -- an in-breath -- and then **one isolated 50 ms burst at 0.95 s
reaching -62.3 dB**, 0.4 s before the first word: a lip or tongue click as he
opened to speak.

**Averaging the lead-in let that one click decide the measurement.** It raised
the reported floor by 12.0 dB and dropped the reported S/N from 50.6 to 38.6 --
**ranking the quietest of the three takes as the worst.** The inflation was
present in all of them and uneven: 9.1, 4.5 and 12.0 dB.

The floor is now the **25th percentile of overlapping 100 ms windows** -- the
quieter quarter of the pause, which is the room. That is also closer to what
reaches the model: a discrete click is not the steady bed a voice learns as its
noise character, and piper's 0.25 s keep trims it anyway. Below four windows
there is nothing to take a percentile from and it falls back to the mean; in
practice that happened on 1 clip in 134.

**Thresholds re-derived, because every number moved.** With a robust floor the
groups separate by 6.7 dB where before they overlapped:

```
  her ringlet set, which audibly learned the whirr   26.6 to 40.0
  the old microphones, 28 Oct                        30.8 to 34.6
  the gain tests, 30 Oct                             32.1 to 38.6
  the Rode NT1, three careful takes                  46.7, 50.6, 51.9
                                                     ^ YES >= 45, NO < 40
```

Checked against all 158 clips in the project: **every Rode take passes and
nothing else does.** Her set is NO on 112 of its 113 measurable clips.

## 2026-11-01 (fourth) — one headline, the fault named first

The author, on the readout shipped minutes earlier: *"This seems wrong"* --

```
4.5s, peak 100%, S/N 38 dB — MARGINAL — louder, or closer, or wait
(floor -59), pause 0.6s/0.2s — CLIPPED, move back from the mi
```

Three faults in one line.

**It contradicted itself.** The verdict tested the raw value while the text
printed `toFixed(0)`, so 37.6 dB appeared as "38" beside the word MARGINAL when
the stated boundary is 38. The verdict is now decided on the same rounded figure
that is displayed, so the two cannot disagree. The effective boundary is
therefore 37.5, which is the honest consequence of showing whole dB.

**It gave dangerous advice.** The take was CLIPPED and the headline said "louder,
or closer". Clipping is not a matter of degree -- the samples are destroyed and
no signal-to-noise redeems them -- so it now outranks every other verdict and
turns the button red. Where the fault really is a quiet voice the advice appears
only when the peak is low; otherwise the room is the problem and it says *wait
for quiet*.

**The important part was last, and cut off mid-word** ("the mi"). There is now
exactly ONE headline -- the most serious that applies -- stated first, with the
numbers after it in a fixed order.

Two warnings were missing and are now present: a **tail pause under 0.3 s**,
which is where piper's 0.25 s keep cuts a falling cadence -- the precise fault
his wife heard on the first processed set -- and a **head pause under 0.8 s**,
which leaves too little room to measure.

## 2026-11-01 (later still) — the verdict is on the Keep button

The author: *"Please colour the keep button with ok - green - warning or not
found amber and fail red"*. The reading was in the status line, which is where
you look if you already suspect something; the button is where you look anyway,
because it is the one you are about to press.

```
  >= 38 dB      green   "✓ Keep & next"
  32 to 37      amber   "! Keep & next"
  not measured  amber   "? Keep & next"
  < 32          red     "✗ Keep & next"
```

**Hue is the last of three cues, never the only one**, because the author has
reduced colour vision. The three grounds are separated by LIGHTNESS -- 205, 149
and 68 of 255 once hue is stripped, so they differ in greyscale -- they put dark
text on the two light grounds and light text on the dark one, and each prefixes
the label with its own shape. Any one of the three carries the state alone.
*Warning* and *not measured* share the amber, as asked, but keep different marks
so the two are still distinguishable.

**Keep stays enabled on red.** It is a warning, not a lock: whether a take is
good enough is the author's call and not the rig's.

The verdict is cleared the moment the take it refers to stops being the one in
hand -- a new recording, a new prompt, a closed session -- because a green tick
beside an unmeasured take is worse than no mark at all.

## 2026-11-01 (later) — S/N is the verdict, and a latent bug under it

Two corrections from the author, minutes apart, the second of which withdrew a
design decision made in the entry below.

**First: *"it seems sensitive to the overall level of my voice"*.** True, and it
flushed out a real bug. The speech detector set its threshold a fixed 30 dB
below the loudest frame, which put it only 3 dB above the room floor. The
trigger impulse at t=0 -- the record button, through the desk and through the
air, -40 to -44 dBFS over the first 100 ms against a settled floor of -57 --
cleared that threshold with **5 of the first 30 frames, and 5 consecutive is the
trigger.** It was passing by luck. A line read 3 dB quieter dropped the
threshold into the impulse, the detector called the lead-in speech, and the take
came back *"no pause before speaking"* -- exactly what the quiet meditative
lines of the Tao set would have done.

Fixed at both ends: the threshold is anchored to the measured floor as well as
the peak, and the first 300 ms is excluded from the onset search and from the
noise window, because the trigger impulse is neither speech nor room. Excluding
it also stopped it inflating the floor, which moved the reference reading from
42.00 to 42.23 dB.

**Second: *"The absolute SNR must be the critical reading surely??"*.** Yes, and
this replaced a more elaborate scheme that had briefly judged each take against
the median floor of its session. **piper normalises every clip before training,
so the absolute level is discarded and the voice-to-noise RATIO is precisely
what survives into the model.** That also dissolves the apparent fault: S/N
falling on a quietly-read line is a TRUE warning, because that clip really does
carry more noise relative to the voice. The answer is to read it again louder or
closer. The floor is still shown, but it judges nothing -- it only distinguishes
*you spoke quietly* from *the room was noisy*.

**Three bands, all three numbers measured rather than chosen:**

```
  YES       >= 38 dB      the Rode takes give 41.2, 42.0, 42.7
  MARGINAL  32 to 37      below this rig's capability -- louder, closer, or wait
  NO        < 32          clear of the best clip of the set that already failed
```

Validated against every clip in the project. Her ringlet set -- the one that
audibly learned the whirr of her room -- would have been told **NO on 89 of its
125 clips**, with exactly one passing. The two Rode takes both pass. A threshold
that would have caught the failure we actually had is worth more than one
reasoned from first principles.

## 2026-11-01 — the rig measures the noise floor of every take

The author, on being told that a wandering noise floor is worse for training
than a steady one: *"But we have seen that it learns the noise"*. He is right,
and it corrects the priority. ringlet reproduced the whirr of the room it was
recorded in, so the floor itself is the thing that matters; its consistency is a
distant second. A number that only appears in offline analysis appears too late.

**What the rig reported before was peak, and peak was the wrong number twice
over.** The level meter is `width = min(100, peak * 130)%`, which pins at 100%
once the peak passes **-2.3 dBFS** — so every level from there to clipping looks
identical, which is why a take at -0.3 dBFS read as fine. And peak says nothing
at all about the floor, which is what the model learns.

**`voice_snr.js`** now measures each take as it is released, and
`voice_record.html` prints it: `3.9s, peak 56%, S/N 42 dB(A) — good, pause
2.6s/5.2s`. Below 38 it says *noisier than usual — a car, or movement?*; below
30, *NOISY — worth redoing*.

**The thresholds are measured, not chosen.** The two Rode NT1 takes gave 41.2
and 42.0 dB A-weighted, so 38 allows for ordinary variation below this rig's
demonstrated capability. The lower bound is the one that earns its keep: her
ringlet set — the one that learned the whirr — measured **21.1 to 29.6 dB**. So
under 30 is not "slightly noisy", it is the range that already produced an
audible fault in a finished voice.

**The method is the one this project arrived at the hard way**, and the module
comment records why each part is shaped as it is: sustained-energy speech bounds
rather than a peak-relative threshold, which once put a half-second pause at
0.03 s; the **lead-in only**, never averaged with the tail, because mixing the
two made one preamp look +4.5, then +0.3, then -0.5 dB; **A-weighted**, because
a 120 Hz high-pass here removes 5.0 dB of energy and 0.07 dB of audible noise;
and an explicit `ok: false` with a reason whenever the reading is impossible,
after a script twice printed a confident verdict from a noise window that
measured louder than the speech it was meant to floor.

**Checked against the offline analysis before being wired in**, which is the
whole point of it being a module: run under node against the existing clips it
reproduces the python figures to **0.05 dB** A-weighted (41.2 and 42.0), matches
`bill/0001` exactly at 18.3, and returns *not measured* on a room-tone clip.
Matching required removing each FFT segment's mean, as `scipy.welch` does by
default — without it this room's sub-20 Hz drift leaks into the lowest bins and
shifts the answer about half a dB.

---

## 2026-10-31 — the Methods nodes, and a label that needs more than one line

Five changes under **Methods**, all in the DB:

```
  Chat-counselling  ->  Chat  ->  "Chat (In Pairs)"   two lines
  Local AI          ->  "Only Local AI"               three lines
  new Entry             "Peer Counselling"
  new Entry             "Toxicity Screening"
```

Methods now has thirteen children. The two new nodes match the existing eleven
exactly — `Entry` label, `CONTAINS` from Methods, colour `#9BB0C9`,
`layer: 'info'`, empty `text` ready for the author to fill, and their own
`randomUUID()` url so each has a `/n/` link of its own.

**A multi-line label goes in `display_name`, never in `name`.** For an Entry the
`name` is both the rendered label *and* the lookup key: style selectors match on
it, every Cypher query finds the node by it, and it appears in breadcrumbs and
chips. A newline inside it would have broken all of that silently, with the
label still looking right. So `name` stays flat — `"Chat (In Pairs)"`,
`"Only Local AI"` — and the breaks live in `display_name`.

That needed one code change, in `ec2b7a1`: `buildNodeData`'s Entry branch took
the label from `props.name` alone, so it now prefers `props.display_name`, as
the Cluster branch already did. With that in place the second label was a DB
edit on its own.

**Two notes for next time.** `bd_tool.js cypher` is *not* one of the
auto-backing-up subcommands, so both edits took a manual `backup` first
(`backups/memgraph_2026-10-31_112849.cypher`, `…_124048.cypher`). And the
tunnel serves **butterflydreaming.net** — `.org` is the GitHub Pages landing
site and 404s on `/n/`, which is expected and documented at `server.js:194`:
the stored `.org` stem is cosmetic, the path is what the route matches.

---

## 2026-10-28 — one voice-dataset directory per speaker, and two measured facts about takes

The author's wife records her training set tomorrow. He asked the question that
mattered: *"Would it not be better if each session ended up in its own file with
say a time stamp in the name — then we can test again and be absolutely sure my
wife's ends up in a file of its own?"*

**It was worse than untidy.** `VOICE_DIR = './voice_dataset'` was one hardcoded
path with no concept of a speaker, and the prompt ids are fixed (`0001`…`0063`).
A second reader sitting down at the rig would have written over the first
reader's set **filename for filename, silently** — and a voice dataset is the
one artefact in the speech work that cannot be regenerated. The three mic-test
clips recorded this morning were already sitting where her first take would land.

**What was built.** Clips now go to `voice_sessions/<YYYY-MM-DD_HHMM_label>/`,
the label being whose voice it is. Two new endpoints open and list sessions;
`/api/voice-clip` and `/api/voice-status` both now **require** a valid session
and refuse without one — the refusal is the feature, not a guard around it. The
rig grew a session bar, disables Hold-to-record until a session is open, and
remembers the open one across reloads.

**A session is a speaker's SET, not a sitting.** Resume works by finding the
first prompt without audio, so splitting one speaker across two directories
would make both halves restart from the beginning. Opening a new session is
therefore deliberate; a reload continues the existing one.

**Verified against a second instance on port 8099 rather than by reading the
diff** — the live server was left serving throughout. Both migrated sets listed
with their true counts; a clip written to `mary-ann/0001` left `will/0001`
untouched; and `../../etc`, `…/../../tmp`, `voice_dataset` and a
wrong-case name were all refused by the whole-string pattern.

Two existing sets were migrated in: `voice_dataset_will_01/` → `2026-09-06_1209_will`
(63 takes, the first fine-tune) and `voice_dataset/` → `2026-10-28_1103_will-mictest`
(3 takes). `.gitignore` gained `voice_sessions/` and `voice_dataset*/`; the
archive had been resting on the `*.wav` line alone, which left its transcripts
visible to git.

### A dropdown to choose the reading, and the session bound to its choice

The author: *"can we have the new training spp — maybe you can make a dropdown
to select the set to use — Basic | Tao Te Ching."*

Files renamed so each set has a name rather than a version:
`voice_prompts.json`/`.md` → **`voice_prompts_tao.json`/`.md`**,
`voice_prompts_v2.*` → **`voice_prompts_basic.*`**. Two new endpoints,
`/api/prompt-sets` (what the dropdown needs, no prompt text) and
`/api/prompts?set=<id>` (one set in full).

**The choice is made when the session opens, and the session is then bound to
it.** That is not a restriction for its own sake — a prompt id is a POSITION,
so resuming a session against the other text would offer prompt 42 of one while
the directory already holds prompt 42 of the other. So the dropdown is live
until a session exists (switching it reloads the text, so both can be looked at
before committing) and disabled afterwards, and **resume loads the set the
session names** rather than whatever is selected. A session carrying no set, or
naming one no longer on disk, is refused for further recording rather than
guessed at.

This replaces the mismatch *warning* added earlier today with something that
simply works — the warning was the right diagnosis and the wrong remedy.

**Tested on a second instance, live server untouched:** both sets listed with
true counts and the Tao set's `complete_at: 73`; `?set=bogus` and
`?set=../etc` both refused at session creation as well as at fetch; a session
created on each set stamped correctly; and a clip written to one left the others
alone. The five existing sessions were re-verified against the renamed files and
stamped `basic` — 63/63, 3/3, 2/2, 6/6, 3/3 against basic and 0 against tao, so
the id is measured rather than inferred from a date.

### Prompt set v3 — the Tao Te Ching, measured against the objection to it

The author: *"other than the word Tao, which she knows how to pronounce, the
first five chapters of the Tao Te Ching have no Chinese or obscure words — maybe
if they covered all the phonemes they could be used instead of the current set,
as they are more likely to elicit a generally relaxing voice."*

The register argument is right, and it is the strongest argument available: a
fine-tune learns **delivery** more stubbornly than timbre, and v2's 63 prompts
are deliberately plain narrative that would train a plain reading. But this
file's standing rule says literary sources are the *worst* candidates, because
espeak mispronounces archaic and foreign words and so pairs the reader's audio
with the wrong phonemes. Measured rather than argued: **all 210 distinct words
in chapters 1–12 pass the ratio test.** The McDonald translation is plain modern
English. The objection does not apply to this text.

**Chapters 1–5 alone do not work, for two independent reasons.** 39 utterances,
2,231 characters — **2.2 minutes of speech** against the 4.7 that trained a
usable voice. And five phonemes under the floor of five occurrences, including
`ʊ` at three, the vowel in *book, put, could*.

**Three phonemes are absent at any length.** Chapters 1–25 — 12.3 minutes —
still leave `ɔɪ`, `ʒ` and `ɪə` thin, because the vocabulary does not contain
them. `ʒ` appears in **six sentences in all 81 chapters**, three of them already
inside chapters 1–12. So rather than write ten sentences in the Tao's register,
which would have had her reading invented pseudo-scripture mixed with the real
text, the gap-fillers were **drawn from later chapters** — same voice, same
book, nothing fabricated — and chosen for register as well as phonemes, since
half the ʒ and ɔɪ candidates are about weapons and slaughter.

**The structure trap turned out to be a chunking problem, not a cutting one.**
Epigram rate is 51% against v2's 54% — no worse. But chapter 2 has five
consecutive *"X and Y … each other"* lines and chapter 15 five one-clause
similes, each sharing one contour. Merging consecutive short sentences into one
take breaks the uniform rhythm, keeps the text intact, and removes clips too
short to train on. The five-fold run became three utterances of 81, 65 and 116
characters.

**The ordering carries the author's requirement.** He asked for the long set with
a break: *"after she gets to 90 utterances I can ask if she can do another 30."*
So the gap-fillers sit **inside the first 73**, and the set is verified complete
at three cut points — 73 (5.4 min), 90 (6.5 min) and 125 (9.0 min), none with a
phoneme below five.

**One pronunciation warning, and it is the reverse of the obvious one.** espeak
says `tˈaʊ` — *"TOW"*, rhyming with *now*, hard T. A reader who knows the
authentic *"DOW"* pairs their [d] with espeak's /t/, which recurs throughout
English. Knowing how to say it correctly is the hazard.

**And a trap the change itself created, closed in the same commit.** A prompt id
is a POSITION, not a sentence: `0042` means different things in v2 and v3.
Sessions are now stamped with their prompt set, and the rig refuses to add to one
that does not match rather than handing the reader new text under old numbers.
The five existing sessions were stamped v2 after checking them row by row
against the archived v2 file — 63/63, 3/3, 2/2, 6/6, 3/3 — not inferred from
their dates.

### A level threshold does not find speech — my own measurement was wrong

Having asked the author to leave half a second at each end, I measured his next
takes and reported the head silence as unchanged at 0.00–0.04 s. He said he
*was* pausing for about half a second. He was right, and every number I had
given him on that column since the morning was wrong.

**The detector was "the first sample above 2% of the file's peak".** At a 40%
peak that threshold sits at −42 dB — which low-level content in the first few
hundredths of a second clears easily, while the room floor proper is near
−60 dB. It was finding the start of the **file**, not the start of the
**voice**.

Remeasured with 10 ms RMS windows, a threshold relative to the loudest window,
and 50 ms of consecutive windows required before calling it speech — roughly
what the Silero VAD itself does, so it answers the question actually being
asked:

| session | reported | actually |
|---|---|---|
| mic test (morning) | head 0.03–0.05 s | **head 0.75–1.06 s** |
| `1156_bill` `0002` | tail 0.00 s, "last word cut off" | **tail 0.92 s** |
| `1208_bill` all six | head 0.00–0.04 s | **head 0.75–1.10 s** |

Only one clip in eleven was ever genuinely short — the morning's `0001`, at a
0.15 s tail. The proposed pre-roll buffer, which existed to solve this, is not
needed.

**The lesson is the one already in the file about rendering and its inverse, in
a new costume: a measurement needs its own control.** A threshold set relative
to a signal's peak says nothing about what that signal IS. The runaway clip was
the control available all along — its 2.5 s of genuine silence read −78 dB
against the −58 dB I was quoting elsewhere, and that 20 dB gap was the
measurement telling me it was looking at the wrong thing.

### The permission dialog inside the hold (found by the author, same day)

Testing the new session bar, the author: *"the first record asks for microphone
permission but is actually recording during that time. I think it should get
permission as soon as session started?"* Right on both counts, and the fault was
worse than mistimed.

`startRec` **awaited** `ensureMic()`. The dialog opened inside the hold; he
released the button to answer it; `stopRec` ran while `recording` was still
`false` and returned having done nothing; then the await resumed and set
`recording = true` — with the release already spent. **The first take ran away
and nothing could stop it.** His clip `0001` is the evidence: 8.39 s long with
2.53 s of leading and 2.59 s of trailing silence around about three seconds of
speech.

Two fixes, because the second holds whatever the first does not cover:

- **The microphone is acquired when the session opens**, so permission is
  settled before any hold — his suggestion, and the right primary fix.
- **`holdActive`** records whether the button is still down. `stopRec` clears it
  first and unconditionally, and `startRec` checks it after every await before
  starting. A release during *any* slow await — permission, worklet compile,
  `AudioContext.resume` — now cancels the pending start and says "hold the
  button again" instead of starting a recording that cannot end. `pointerleave`
  became unconditional so dragging off the button cancels too.

**Tested by slicing the real `startRec`/`stopRec` out of the page** and driving
them through four orderings with a stubbed `ensureMic`. The same harness run
against the pre-fix backup fails three of the seven assertions, including the
reported one — so the test is not vacuous.

**And a correction to this morning's figures.** The noise floor measured −58 dB
then and −78 dB now. The room did not change: the earlier clips had almost no
silence in them, so the quietest 100 ms window was catching quiet *speech*
rather than the room. −78 dB is the real floor and the room is better than
reported.

### Two things measured while assessing the mic test

**48 kHz is correct.** All three test clips read 48000 against a training
command that passes `--model.sample_rate 22050`, which looked like a fault and
is not: piper's loader resamples on the way into the cache
(`librosa.load(path, sr=self.sample_rate)`, `dataset.py:370`), and all 63 takes
of the first fine-tune were 48 kHz too. Capturing high and coming down is the
better order.

**The breath of silence at each end is 0.25 s, and it is in the code.** The same
loader trims with a Silero VAD keeping `keep_seconds_before_silence = 0.25` /
`..._after_silence = 0.25`, clamped by `max(0, …)` — so it can only keep silence
that is actually there. The rig's own instructions now say "hold, wait about
half a second, speak, wait again, release" and say why.

> **Corrected later the same day.** I also reported the test clips as having
> 0.03–0.05 s of head silence and asked the author to pause longer. He already
> was — remeasured, every take had 0.68–1.10 s. The detector was wrong, not the
> takes. See the entry below.

---

## 2026-10-25 — the readout gets its space back, and a row width that had no business being shared

A short entry, and a consequence of yesterday's work rather than a new fault.
The author: the DroneFrac steppers are too wide, leaving no space for the
parameter printout between them.

**Measured across the four modules at the 102px row yesterday imposed on all of
them:**

| module | button | gap | buttons + gap | readout |
|---|---|---|---|---|
| `V_Kolam3D` | 34px | 2 | 70 | **32px** |
| `M_Fractal` | 39px | 3 | 81 | 21px |
| `M_Music` | 39px | 3 | 81 | 21px |
| `M_DroneFrac` | **52px** | 2 | **106** | **−4px** |

**The fault was mine, and it was in sharing a number rather than a rule.**
DroneFrac's row was `width: 100%` — fluid at about 140px — until the rollout,
which left ~34px for the value. Fixing every module's row at 102px to create the
scroll runway was right for the three whose buttons are 34–39px and wrong for
the one whose buttons are 52px: the readout went to nothing and the row
overflowed by 4px. **A shared width is only shared if what sits inside it
agrees.**

**Widening the row back was not available.** In a collage DroneFrac's panel has
a 140px content box, so a 140px row fills it exactly and leaves no slack — and
that slack IS the runway, which yesterday's measurement showed to be the whole
reason the "scroll" label can reach the lane. So the buttons came down to
**34px**, the figure already vetted in both visual modules for mobile taps.

**34 rather than 39, for a reason specific to this module:** its values include
enum WORDS, not only numbers — `.stepper-value.is-enum` exists for exactly that
— so it needs the most readout space of the four, not the least. Its glyph is
0.85rem against the 1.25rem a 34px button already carries in the visual
modules, so there was headroom. In the collage overlay the gap is 0, so the
readout gets a full 34px there.

**Left alone, and worth watching:** `M_Fractal` and `M_Music` now have the
LEAST readout space of the four at 21px. Nothing was reported about them, so
they are untouched — but if their numbers look cramped on a phone the same
change applies.

---

## 2026-10-24 — a runway for the finger, and four wrong theories about one label

The request was small and the diagnosis was not: **make it possible to scroll a
stepper column without altering a stepper.** The author's words are the whole
specification — *"the current scrolling system is unreliable on the phone in
that it is very easy to touch the actual steppers and alter them by mistake"* —
and a control changed by someone trying to scroll past it is the worst kind of
fault, because it is invisible and reads as the module misbehaving.

### What the column got

**A 40px left shift, then a finger lane.** The author asked first for a pure
translation — *"just simply move the columns to the left … do not resize it"* —
which is `position: relative; right: 40px`: it offsets where the panel PAINTS
without entering layout, so nothing is recalculated and the canvas does not
move. That freed a strip on the right, which then paid for everything else.

**A runway, not a scrollbar.** `::-webkit-scrollbar` is a desktop mechanism:
iOS Safari uses overlay scrollbars and ignores it, so a declared width simply
does not arrive on a phone, which is where it was needed. What works on iOS
without any JavaScript is **empty space inside the scroller** — a drag anywhere
in a scrolling box scrolls it, and empty space contains nothing to knock. So
the column carries ~35px of blank lane, a 12px styled bar for the desktop
(where styling it is also what converts macOS's invisible OVERLAY scrollbar
into a permanent one), `overflow-y: scroll` so the gutter cannot change width
under the reader, and a sticky `::before` reading **"scroll"**, because the
author observed the bar "does not appear until the user starts a scroll
gesture". `pointer-events: none` on it, so the label can never intercept the
drag it advertises.

**And the phone got it without losing any graphic.** `flex: 0 0 140px` with
`margin-right: -32px`: the negative margin makes the item's OUTER width 108, so
the container allocates exactly what it did before — the canvas is untouched —
while the border box paints 140 wide, extending into the strip the shift
created.

### Three faults found on the way, none of them the one being fixed

**`padding: 6px 4px` in the phone rule had never applied.** Equal specificity to
the base `.control-panel` — a media query adds none — and the base comes later,
so its padding won. The phone therefore already had a 28px lane inside a 108px
panel: content `108 − 2 − 7 − 28 = 71px` holding a **100px** row, a 29px
overflow. That was the "untidy" the author reported, and it predates this work.

**The column had been horizontally scrollable all along.** `scrollWidth 147`
against `clientWidth 128` — a child some 132px wide in a 113px box, with
`overflow-x` computing to `auto` because `overflow-y` is not `visible`. Capping
every direct child at the content width cleared it.

**The music steppers had always stretched.** `#control-panel` is a column flex
container, `align-items` defaults to **stretch**, and `.control-row` carried no
width — so a row grew to whatever the panel offered. Widening the column merely
made it visible. They are now a fixed 102px, the figure `V_Kolam3D` uses, so two
stepper groups in a collage read as one list rather than two widths.

### The label that moved four times, and the lesson

The author asked for one thing repeatedly — *"get the graphic stepper bar
'scroll' the same as the music one"* — and I offered a wrong cause three times:
a clipping theory, then a flex cross-size theory, then a horizontal-overflow
theory. Each was plausible. **The probe settled it in a single reading:**

```
Kolam3D    client 148, pad 7/28 → content 113, row 102 → slack 11px
DroneFrac  client 148, pad 4/4  → content 140, row 102 → slack 38px
```

`align-self: flex-end` aligns to the **content edge**. So the label sat 11px
right of the steppers in one module and 38px right in the other, and that was
the entire difference — nothing to do with the label rule, the clip, or the
overflow. DroneFrac's own 28px never applied either: in a collage its panel is
governed by a `body.overlay` rule positioning it from BD's `--bd-col-*`
variables with `padding: 4px`, so its runway has always been slack inside the
content box. Kolam3D now spends its 28px the same way.

**The instrument was the author's idea and it was the better one.** Asked to
look at the spacings, I instrumented `V_Kolam3D` alone; the author's reply —
*"we will need a similar solution for the music steppers so would not a collage
be better to instrument?"* — is right for a stronger reason than coverage: a
**collage** is where `--bd-col-max` and `body.sharing-lane` apply, so two
stepper groups share one lane, which is the tightest it ever gets. One
`spacing_probe.js` loaded by both modules, probing by selector because the two
panels are different structures (static `.control-row`s against a JS-filled
`#control-panel`).

### Extended to every media module

At the author's request, for consistency: `V_Kolam`, `M_Fractal` and `M_Music`
join `V_Kolam3D` and `M_DroneFrac`. All five now carry `overflow-y: scroll`, a
12px styled bar with a 32px minimum thumb, a `scrollbar-color` for Firefox, and
the sticky "scroll" label.

**Row widths are left as each module has them** — V_Kolam's 94px is its own
tuning, not an error — EXCEPT where they stretched. `M_Fractal` and `M_Music`
both carried `width: 100%` on `.control-row` inside a stretch container, so a
row filled the panel and left no slack, and slack is what the runway and the
label both need. They become `width: 102px; max-width: 100%` — the 102 matching
the other modules so every stepper column reads as one list, and the max-width
preserving what `100%` guaranteed on a narrow track: shrink rather than
overflow.

`V_Kolam` takes the same shape as `V_Kolam3D` — 130 → 162px with the runway as
content-box slack rather than padding — and its children are capped at the
content width, since the sideways-scroll defect was structural and not specific
to the 3D module.

### And a rollout bug that was mine, with a worse verification behind it

The rollout script inserted its block before `.control-panel select {` where
that selector existed and otherwise **appended to the end of the file**.
`M_Fractal` and `M_Music` have no such selector, so a stylesheet landed after
`</html>` — outside `<style>`, where a browser renders it as **body text**. The
author: *"the Fractal and Score music modules have gone crazy with text all over
the bottom part of the screen"*, and pasted the CSS back as evidence.

**The verification was the real fault.** I checked the block's LOCAL SHAPE — a
closing brace above it, a comment, well-formed declarations — every one of which
the appended text supplies for itself. So it read as correct from three lines
away while sitting in entirely the wrong place. **Position is the thing to
check, and position needs a second landmark:** the label must come before
`</style>`, and nothing may follow `</html>`. Both are now asserted, and the
V_Kolam commit that followed was verified that way.

### The 2D Kolam, and withholding something for a bad reason

The author: the 2D column *"has not moved over to the left and there is no nice
runway"*. The slack was there from the rollout — `162 − 2 − 7 − 4 − 12 = 137px`
of content against a 94px row, so 43px — but I had withheld the **40px shift**
as "bespoke to the 3D module". That was wrong: the two modules share this layout
exactly, same borders and same 44px canvas/column band, so there was no reason
to differ, and without the shift the runway sits hard against the right edge
where it does not read as a lane at all. `spacing_probe.js` is now loaded there
too, so the module can be measured rather than reasoned about.

### The transport frame stopped overhanging the graphic

The author: on a collage the Play/Stop frame aligns perfectly under the graphic
on a desktop, but on a phone its right edge is two or three pixels too wide.

One cause, in `barRect`: `left` tracked the graphic while `width` was clamped to
`COLLAGE_BAR_MIN_W` (240). On a desktop the graphic is far wider than 240, the
clamp never binds, and the two edges agree — which is why it looked correct
there. On a phone the graphic measures about 237, the clamp wins, and the bar
overhangs by exactly the shortfall.

**A minimum that overrides a measurement is not a minimum, it is a
misalignment.** The floor now applies only to the UNMEASURED branch, where
there is no graphic rect to align with and 240 is a reasonable guess; where the
graphic has been measured, its width is the answer.

The author's suspicion that the buttons forced it out was the right instinct one
step removed. 240 exists BECAUSE of them — `108 + 108 + 10 gap + 6 padding =
232` — but at ~237 they already fit, so nothing had to shrink and the desktop
was untouched, the clamp never having been reached there. Noted in the code:
should a graphic ever be narrower than 232 the transport will clip rather than
overhang, and the fix then is to let `.big-btn` shrink — not done now, because
it would change the desktop that is correct.

A follow-up closed a duplicated condition the fix had just introduced: `left`
was re-testing `(g && g.width > 40)` inline while `width` used the new
`measured` const. The whole of the alignment is those two agreeing about whether
a graphic rect exists, so two copies of one condition is precisely how the
overhang would return in a new form. The fifth instance in this project of a
test written twice.

### Both collage scripts dimmed further

`bd_Collage_001` 0.28 → **0.07** and `bd_Collage_002` 0.2 → **0.07**, at the
author's request. The directive is **`%%bd_p_opacity`** — the `p_` prefix,
because it is stepper-backed; matching the bare name would have found nothing,
inserted a second line, and let the parser take the last, so the old value would
have won while the log claimed success. Backed up first, since `bd_tool cypher`
does not auto-backup, edited with a targeted replace on the exact line, and both
nodes read back. `COLLAGE_GRAPHIC_OPACITY` (0.45) is untouched: that is what a
NEWLY assembled collage gets, and these are stored scripts.

**Two other things the probe corrected, both premises rather than details.**
`phone-rule false` in every early sample: the probe runs inside the module
iframe, whose width equals the window's content width below 767px, so the
module's `max-width: 500px` rule **cannot fire from a desktop window at all** —
it has only ever been exercised on real phones. And `bars v2` was the two 1px
borders, not a scrollbar: macOS reserves **zero** width for an overlay
scrollbar, which is exactly why no warning arrived before scrolling and why the
scroll shadow was the wrong instrument from the start.

---

## 2026-10-23 — every node gets a working permanent URL, on a domain that says ButterflyDreaming

Two halves that only make sense together: a **domain** worth putting in front of
people, and a **URL shape** worth putting on that domain. The prompt was the
info site's own promise, quoted by the author — *"Every node in the Text-Graph is
assigned a permanent, stable public URL"* — which turned out to be half true in
the most awkward way: **the id existed and nothing served it.**

### The id was already there; the address was not

Every node has carried `url: 'butterflydreaming.org/n/<uuid>'` since the MM1
migration — `URL_PREFIX` in `bd_tool.js`, both create handlers in `server.js`,
`migrate_mm1.js`, `apply_mm.js`. So `/n/<uuid>` is **not a shape invented this
week**; it is the project's own durable identity, deliberately not the DB's
`elementId`, which regenerates on reimport. Coverage is complete for everything
navigable: TextNode 218/218, Cluster 128/128, Family 46/46, HelperMessage 5/5,
Entry 3/3, Root 1/1. The 84 without a `url` hold only timestamps and no label —
the url-less orphan edge endpoints already on record, 42 edges × 2.

What was missing was anything that *resolved* it. BD's only deep links were
**state blobs** (`?data=` / `#data=` / `?j=`) carrying a script — which name a
*reading* of a node rather than the node.

`server.js` now has `app.get('/n/:uuid', …)`, and `viewer.js` resolves the uuid
against `cy` on arrival. **Matched on the path and never the host**, because
`.org` is stored, `.net` and `graph.virtualfictions.uk` serve, and all three name
the same node. Nothing rewrites the stored `url`: it is identity, and a migration
"correcting" the stem would break every link in the wild to fix a cosmetic
mismatch.

### The state link is retired as a user-facing product

The author's call, and the measurements justify it plainly. `DeepLinking.md` had
already measured Apple's data detector — the thing that governs any link
*clicked* in Messages, Mail or Notes — at **659 characters**, against a **median
1,042** for BD's state links (mean 1,090, longest 2,708). So **the median link
was 1.6× over the ceiling**: past it the detector matches 57 characters, stopping
before the `=`, and the payload is silently gone. The symptom chased for a week
in September — *"the link opens the default script"* — was exactly this, and was
never caused by the `#data=` move; `?data=` truncated identically at the same
length.

A node URL is **68 characters**. Nine times under the ceiling, with nothing in it
to lose and nothing to go stale against an edited script.

So **Copy Link now copies `/n/<uuid>`**. Three consequences worth recording:

- **`withUpdatePrompt` is gone from that button**, and that is not a trim. It
  existed only to ask the module to sync its live script into the card *before
  the link was built*. With no script in the link there is nothing to sync, so
  the dialog was pure friction.
- **`buildBdSelfUrl` is kept, RETIRED NOT DELETED.** The *receiving* half
  (`handleReturnFromStandalone`) has to stay regardless — for links already in
  the wild and for `V_Kolam/preview.html`'s "Enter BD" return leg — so its codec
  is still load-bearing in one direction.
- **`BD_MODULE_COPY_LINK_REQUEST` turned out to have no sender.** It survives in
  three wrapper allowlists (`M_Music`, `M_Fractal`, `M_DroneFrac`) and one stale
  CSS comment, and no module posts it. A mechanism that *looks* live in four
  places and has none. Worth checking before assuming Copy Link's change of
  meaning reached the modules: it reached nothing.

### The address bar as the artefact — and the author's correction

`syncAddressBar` runs in `advanceOrNavigate`'s fresh-open branch, so the bar
always names the node in front of you. `replaceState`, never `pushState`: BD has
its own Back button and breadcrumb stack, and a history entry per node would put
the browser's Back in competition with them, walking a second invisible trail.

Two corrections came from the author testing it, and both were right.

**The bar is a LINK, not a status display.** The first cut stripped `?view=1` on
arrival, reasoning that a flag in the bar would contradict the screen once View
was closed. But *"this link opens the graphic"* stays true after you press Back,
and a flag left in the bar is what lets someone copy-paste the graphic to another
person — the entire point of a permanent URL. The bar now carries the flag
whenever `view-active` is set, re-synced by two extra listeners on
`#jump-to-ext-btn` and `#bd-view-exit`.

**And plain Root behaviour must stay plain.** Asked whether the bare domain still
worked normally, and it would not have: Root has a `url` of its own, and boot
opens Root through the same function, so loading `butterflydreaming.net` would
have silently rewritten the bar to `/n/8ff97087-…` *during load*. The sync now
stands aside while `bootPriming` is set. **The address bar names deliberate
navigation, never a boot step.**

### `?view=1`, and a control built into a surface that hides controls

A module node shows its **prose in Browse** and its **graphic only with the
flag** — the author's rule, so a bare node link is always text and the flag is
the opt-in. Bounded state in a URL, which is not what was just retired: what made
the old links unreliable was an *unbounded* payload, and six characters leaves
this one eight times under the ceiling.

Then the author tried to test it and found the design broken: **View hides the
whole action bar**, so the `?view=1` branch added to Copy Link could not be
pressed by anybody. A path nobody could walk. The view bar therefore gains its
own **Copy Link** button — two lines at 10px, which ends up *narrower* than the
one-word version it replaced (~38px against ~56), the full label buying width
back because the bar's height was the dimension going spare.

Two details found by measuring rather than assuming: the hint now **truncates**
(`flex: 0 1 auto`) because at 390px Back + Speak + hint + Copy overflow by about
35px and the hint is the one item describing a gesture rather than naming
content; and the **clipboard fallback is exempted from View's whitelist**, or the
one case where copying *fails* would be the one case where the text offered
instead cannot be seen.

**That exemption was then wrong, and corrected the same day.** The first cut
used a separate rule with `!important`, and a comment asserting that was
sufficient. It is not: the whitelist's own declaration is **also** `!important`,
so the two compete on **specificity**, and its seven `:not()`-carried ids beat
the exemption's one. Both of the day's exemptions were silently losing. The
author found it from the one symptom that identifies it — the copy notice
appearing only *after* leaving View, the signature of an element that existed
all along and was merely hidden. Fixed by naming the two ids **in the whitelist
itself**, which is the single statement of what survives View. **A list written
twice will be changed once:** a second rule arguing with the list is not an
addition to it, it is a competitor.

### The button was lying by omission

The author's catch, and the sharpest observation of the session: a node URL names
the node **as stored**, but someone who has worked the steppers is looking at
**their own exploration**. So "Copy Link" is technically accurate and useless to
the person who shares it — they send a link, and the recipient sees something
else.

A notice now says so. Three decisions in it, each argued rather than assumed:

- **It fires only on real divergence.** The payload's script is the current card
  text and its own tier-3 fallback is the node's `text`, so a node with no card
  text compares equal and raises nothing. Normalised per line, because trailing
  space and blank lines are not changes a reader made — eight cases unit-tested,
  including "stepper moved" (fires) against "trailing space only" (silent).
- **It is not a blocking alert.** View is where someone sits and watches the
  figure move; a modal demanding OK interrupts exactly the state the module
  exists to produce. `withUpdatePrompt` had been removed from this very button
  hours earlier for being friction, and an unconditional dialog would have walked
  straight back.
- **The sentence about saving is gated on the CURATION code** — and that was
  wrong first. It originally said "while paired", gated on pairing being
  possible. The author asked whether a paired user would see it, which exposed
  two errors: **pairing is not a write credential** (every write handler checks
  `curationCodeOk`, a *different* code from `pairCodePresent()`, so a paired
  user without curation access cannot save and someone with it can save
  unpaired), and **there is no "save as a new node" at all** — the write path
  for a script is **Sv**, which saves TEXT where Wr saves LAYOUT. A public
  visitor has neither code and still sees nothing extra, which was the point of
  gating it: promising a route that does not exist is worse than silence.

Wired for **both** Copy Link buttons, on the author's extension: the question
belongs to the LINK, not to whichever button produced it.

Two corrections from the author testing it. **A notice must not outlive the
state it describes** — it sat on over the Create preview after Back from View,
where its own words ("press Back") had stopped being true; it is now dismissed
on either View toggle and on opening another node. And **"switch to Create" is
gone from the wording**, which follows from the notice's own trigger: the
steppers and the card are only reachable in Create, so anyone whose script has
diverged was already there. Telling someone to go where they are standing reads
as not knowing where they are. The sentence is context-sensitive for the same
reason — from View there is a Back to press, from the graph side there is not. The graph-side case is
less acute, since Create shows the script, but the link is just as silent.

Gold border from the mark palette, where gold means *mine* — and never hue
alone: the bold first line carries it too.

### A sub-path breaks relative URLs — found before it bit

`index.html` referenced `style.css`, `module_wire_tables.js` and `viewer.js`
**relatively**, and `viewer.js` fetched `speech_lexicon.json` the same way. At
`/n/<uuid>` all four would have 404'd as `/n/…` — **a blank page, not a degraded
one.** All four are now absolute. A `<base href="/">` would have been one line
and was declined: it rewrites every relative URL in the document for the sake of
four that are countable.

### `butterflydreaming.net` commissioned

Full operational detail in the new **`Hosting_and_Domains_2026-10-23.md`**; the
headlines:

The original plan — forward `.net` to the tunnel with a Hostinger 302 — was
**abandoned on evidence**: that forwarder **drops the path**, so `/n/<uuid>`
arrived as bare `/` and the id was lost. A redirect can never carry an id.
(Hostinger's own panel then confirmed the plan was doubly dead: *"Redirects only
work with Hostinger nameservers"*, which we had just moved away.) So `.net` joins
the existing tunnel instead and the address bar keeps saying ButterflyDreaming.

**The tunnel is locally managed** — ingress rules live in
`~/.cloudflared/config.yml`, which is why Zero Trust offers no Service field and
why a round of dashboard instructions was wrong. **`cert.pem` is scoped to one
zone**, so `cloudflared tunnel route dns` did not fail but *succeeded in the
wrong zone*, creating `butterflydreaming.net.virtualfictions.uk`. **Proxied is
mandatory**, not a preference: `<tunnel-id>.cfargotunnel.com` returns
`ANSWER: 0`, so a grey-cloud record is dead rather than merely unaccelerated.

`cloudflared` was restarted with **zero downtime** by registering the new
instance before draining the old — one tunnel holds several replicas, and
`graph.virtualfictions.uk` answered 200 in 105 ms throughout. It also writes a
log now, which it never did.

**One header did all the diagnostic work.** `server: hcdn` meant Hostinger
answered and our configuration was never consulted; `server: cloudflare` plus a
`cf-ray` meant ours. That separated two different causes wearing the same 302:
first the zone sitting Pending, then — after activation — a **stale FRITZ!Box
resolver that re-cached the old record with a fresh 1800-second TTL**, so it
renewed rather than expired. The TTL *rising* between two observations is the
tell that the staleness is upstream of the router. Safari worked throughout
because iCloud Private Relay resolves names itself and bypasses the router;
Firefox and Chrome use the system resolver and did not.

`curl --resolve host:443:<authoritative-ip>` is the instrument that settled it,
bypassing every cache between here and the edge — and proving the site correct
while the author's own browsers still showed the redirect.

### The recurring lesson, third time in one project

**Read a URL parameter AT LOAD, because the thing that consumes it runs later
than the thing that destroys it.** `?view=1` landed on the text with the flag
stripped from the bar — reported as two faults, and one cause:
`syncAddressBar` replaces the URL *during* the open, so the handler reading
`location.search` afterwards found nothing and never pressed View. The file
already says this four hundred lines above, about `ARRIVED_VIA_LINK`: *"Read at
load, because the boot card is built before the arrival handler runs."*

Also met again: **two sites at the same indentation are not in the same scope.**
`openNodeAsTap` lives in `setupInteractions`, not `init()`, and reaches the
arrival only through the destructure at `viewer.js:13938` — checked rather than
assumed, as was `bdViewEnter`, which is nested too deep to call and so is
*pressed* instead.

And the uuid pattern was **consolidated before it was written a fourth time** —
one `UUID_SRC` with two regexes derived from it, `server.js` keeping its own copy
for the route guard with each comment naming the other.

---

## 2026-10-21 — four stale assumptions, each outliving the thing it described

A day of small changes with one theme running through them: **every fault was a
statement that had been true when written.** None was a mistake at the time; all
four were facts that stopped being facts while the words stayed put.

### The ↓↑ arrows on a narrow screen — a stylesheet asserting what only JS can finish

> *"Only the up arrow showing and that has landed on top of the microphone
> yellow button at the wrong end of the strip entirely. It is fine on the
> desktop until you resize down to a narrow width."*

Both symptoms are one fault, and **the desktop clue is what identifies it.** The
mobile rule fired on nothing more than the media query and `player-active`, so
it set the arrows `position: fixed` while only `positionExtendPanel` can supply a
`left` and a `top`. When that measurement fails — and it reaches through **two
nested iframes** to find the module's canvas and stepper column — the arrows are
fixed and **unplaced**: both land at the same viewport point, which is why one
hides the other, and the point is wherever the flow had them, which on a narrow
screen is the top row with the radios and the mic.

Above 767px the rule does not apply at all, so **the narrow case is the only one
where the JS placement has to work** — a failure there had nowhere to surface,
and may have been broken for as long as the rule has existed.

**Fixed structurally rather than by correcting the arithmetic**, which has
several ways to come back empty. `body.arrows-docked` is now the JS's promise
that it has stamped both buttons: the media rule is gated on it, it is withdrawn
before anything is measured, and only a path that stamps may re-make it. **Worst
case is now "they stay in the control bar"** — visible, both, in the right place.
A stylesheet should not assert a layout it cannot finish.

Two further guards: the Kolam path refuses the promise when the module reports a
**zero-size** canvas or column, because a `display:none` element returns an
all-zero rect and the arithmetic would place the arrows at the iframe's left edge
and call that success. And the reason is **logged**, naming which lookup failed.

### The Helper card, wrong twice — and the second time invited by the first fix

> *"It says sync the steppers and script with the up down arrows. The arrows
> don't do that anymore."*

The pair was repurposed on 2026-10-13 to carry **cards**. But this text had
already been rewritten once, in September, *about this very sentence*: that
rewrite trimmed the arrows from being the ONLY way across down to being a
**second** way, when `auto` arrived. They then stopped being a second way too,
and the trimmed remnant sailed on making a smaller version of the same false
claim.

> **A sentence trimmed is a sentence still making a claim.** The instinct when a
> fact changes is to soften the sentence rather than ask whether it still
> belongs. The comment at the call site now says so.

And the same claim was in **three more places the author could not have looked**:
the `auto` tooltip's *"Unticked, use ↑ and ↓"*, and two comments calling the pair
"the script-exchange controls" and explaining `auto` as *"no ↑ needed"*. Five
instances of one retired fact across four files.

### `auto` retired — the switch had become "works" versus "works less"

Tracing the previous item turned up that **unticking `auto` cut both couplings
and left no manual way across**, the arrows having been taken. Worse, re-ticking
fired `publishCard`, silently pushing the **card over the module** — so untick,
explore for ten minutes, tick to "capture", and the exploration is gone. The
author: *"not transparent to the user and a bit arcane."*

What made it safe to remove is the author's own point: **an exploration is not
lost by having no card to sit in.** It is remembered per node in
`explorationByNode`, by a listener *outside* the auto gate, and merged back on
return.

**Retired, not deleted.** The input stays, stays `checked`, and the four
`box.checked` guards read a constant true — deleting it would have meant editing
four live paths to remove a condition that is now constant. viewer.js forces it
on at boot, because a browser may restore an unticked form state across a reload
and nothing could then reach it.

### Editing a card zoomed iOS — the 16px rule applied by tag, not by focusability

> *"I thought we had chosen the font size in the panel to prevent that
> happening?"*

We had. Local cards are `<textarea>` and were kept at 16px; system and received
bodies are `<div>`s and were shrunk 20% to 12.8px in August to reclaim vertical
room — under a comment reading *"These bodies are divs, so unlike the editable
local textarea they don't trip iOS's <16px auto-zoom."*

**That clause was already false when it was written.** The divs were made
`contentEditable = 'true'` on 2026-07-25 — *"all card bodies editable by
default"* — three weeks BEFORE the shrink, which reasoned from the state before
it. **iOS zooms on FOCUS, and the tag name has nothing to do with it.** The
node's own text in Create is one of these bodies.

Fixed on the discriminator that decides:
`.card-body[contenteditable="true"]` is 16px, selectors mirroring the originals
with the attribute appended so they win on specificity rather than `!important`.
Helper cards keep 12.8px, correctly — `contentEditable 'false'` cannot be
focused. **The cost is the 20% of vertical room the shrink was for**, judged
worth it: a page that zooms on every edit and must be pinched back is a worse
tax than a shorter graph, and a mis-pinch leaves the whole layout wrong.

**Four more sub-16px focusable fields were found and deliberately left**, each
in a layout the author had not asked about: `.spinner-group input` and
`#clone-name-input` at 14px in the cluster editor, `#copy-link-fallback
textarea` at 12, `.mp-select` at 11.

### `/x` now measures the floor, the eye height, the FOV and the IPD

Built while the Quest charged, closing a §9 item. `local-floor` is granted even
when the device does not know the floor — the user agent may **estimate** one, by
assuming a standing eye height and deriving the floor from the head, so the eye
height then reports the assumption rather than the person and **the two cases are
indistinguishable from the number.** `bounded-floor` is the only evidence
available: it exists only where a boundary has been traced, which means Space
Setup has run.

Also reports the **eye height**, the **device's own FOV** read back from
`camera.fov` (three writes it, back-computed from the runtime's projection), and
the **eye separation** — which governs whether a hairline fuses and which a
mis-set physical IPD slider corrupts.

**And the setup consequence, for a seated user: run Space Setup STANDING, then
sit.** A space set up seated can put the floor at seat level, or fall through to
the estimate.

---

## 2026-10-20 — View stops being variable, and a pasted script reaches the camera

Three pieces, and the first two were the author checking behaviour rather than
reporting a crash — which is how both faults were found.

### A pasted script now reaches `cam_distance`

The author asked what happens when a whole new script is pasted over the old
one, and asked for the code to be read rather than described. **Every control
handles a wholesale replacement correctly except the distance**, because every
other one is written as `safeParseNumber(directives.x, DEFAULT)` and so resets
when its directive is absent. The distance was written three ways and all three
were wrong:

- **`cam_distance_speed` was nested inside `if (directives.cam_distance !== undefined)`**,
  so a script carrying only the speed had its flight silently dropped — the one
  directive whose whole purpose is to move the distance was conditional on the
  distance being stated.
- **`camDistanceExplicit` was a one-way set.** Nothing cleared it, so after any
  script with a distance, pasting one *without* kept the old figure's distance
  **and** suppressed the auto-fit — the thing that exists precisely because "a
  3D scene whose camera is inside the geometry shows literally nothing".
- **`camDistanceExact` had no re-seed on a script arrival**, where
  `camElevationExact` and `camRollExact` both do. On a paste *while a clock is
  running*, `manageCamSpin` takes neither branch and `placeCamera` keeps drawing
  from the stale accumulator.

**Third time `cam_distance_speed` has inherited `cam_elevation_speed`'s clock
without inheriting an exception written around it.** With three data points the
rule is worth trusting: when a quantity joins an existing mechanism, grep the
*original* quantity's name across the whole file and account for every site. The
first rider's exceptions are where the mechanism meets a person or a script,
which is the part that fails visibly.

### View always shows the graphic

> *"The effect of View in browse mode is variable. Initially it displays the
> text but if Browse is re-engaged after create mode then it maintains the
> expanded graphic View."*

Exactly right, and **nobody chose it.** The branch test was
`moduleId && f && f.src`, where `f.src` was doing duty for "a module is
available" and actually means "a module has already been loaded at some point".
Entering Create mode sets the src and it persists. The iframe's loaded state
leaking into a presentation decision.

Now deterministic: **View shows the richest thing the node has** — the graphic
where its script names a module, the prose otherwise — and Back returns to the
card either way. The author's reasoning settled the direction: **in Browse the
text is already on screen**, so View-of-text was a bigger copy of what you can
see, where View-of-graphic is the only way to see the figure at all.

Given up deliberately: a module node's prose is no longer readable full-screen
or read aloud. *"I don't think hearing the module prose is very important as it
has little artistic value — if we need artistic it can go in collage."* Plain
text nodes keep both.

**And the author named a limitation rather than letting it pass:** BD leans on
seeing where a thing is, and badly sighted users are not served by it. Some
degree of auto-navigation is the eventual answer. Recorded in the code, because
that is the kind of thing that otherwise goes unwritten and gets rediscovered as
a surprise.

Loading on demand exposed a second thing. `bdViewEnter` sent the `outputOnly`
`bd_ui_config` itself, safe only while View could show an *already loaded*
module — on demand, that message can arrive before the module has a listener,
and a module that never hears it **shows its full interface in View.** Extracted
as `tellModuleOutputOnly` at the level `loadModuleForNode`'s `onReady` can reach,
and re-sent there.

### …and then View showed the wrong node, which was mine

Reported within the hour: *"View Kolam3D_002 correct. Back to Kolam3D_001. View
still shows the 002"*, and symmetrically.

The on-demand load was guarded by `currentModuleId !== moduleId` — **which asks
whether the right MODULE is loaded.** Both nodes *are* `bd_V_Kolam3D`, so it
never fired and the iframe kept whichever script it had. Two nodes sharing one
module need the script pushed, not the module loaded.

> **Two bugs in two days from the same habit: reaching for a nearby variable
> that ALMOST answers the question.** `f.src` for "is a module available";
> `currentModuleId` for "is the right node showing". In both cases the variable
> that does answer it existed — and `avNodeId` is literally declared *"node
> whose script the module is showing"*. **Read the declaration of the thing you
> are about to test.**

`loadModuleForNode` turned out to be safe to call whenever the node differs: it
merges recorded exploration onto the saved script rather than discarding it. Same
node showing → no call, which is what protects a live exploration from a View
press.

### Collage is hidden AND guarded in Browse mode

The author: *"I don't think the Collage button should be visible in Browse
mode."* Agreed, and for a sharper reason than tidiness — **the press
succeeded.** It works off `bdViewNode()`, the node being read, not off a loaded
module, so in Browse it built a block and wrote it into the top card quite
happily. But `#chat-panel` is hidden in Browse, so **a press modified something
invisible with no feedback at all** — worse than a button that fails, which at
least says something, and discoverable only later in Create with nothing to
explain where the collage came from.

Two things made it an oversight rather than a decision. **Every other authoring
control in that row is already mode-gated** — `#chat-send-btn`,
`#chat-new-card-btn`, `#sr-mic-btn`, the ↑↓ arrows — and Collage, the one that
writes to a card, was the one left exposed. And **the right condition was
already in the file**: not `body.edit-active` alone but
`body:not(.edit-active):not(.player-active)`, the same test that hides the chat
panel, which keeps Collage where it is actually used (looking at a module in
Create or Player).

Hidden **and** guarded, as asked. The CSS is what you see; the JS guard is what
protects the card. Every other control in that row is gated in CSS alone because
none of them writes on a single press — a stylesheet is not a safety mechanism.

### View's top line says how to reach the controls — from Browse only

The author proposed *"To control: press Back | Create"*. Three changes, one of
them a correctness fix:

- **The pipe reads as a choice and this is a sequence.** `Back, then Create`.
- **"press Create" promises a button that does not exist.** Create is a RADIO
  in a pair with Browse. "then Create" sends nobody hunting.
- **It is only true from Browse.** In Create, Back lands on the card with the
  steppers already there — so the hint is shown in Browse alone. The author's
  call, and right: guidance that is sometimes unnecessary is guidance people
  stop reading.

**Its own element rather than appended to the title**, for three reasons found
by looking rather than guessed: the title is `white-space: nowrap` with an
ellipsis and the node name comes first, so an appended hint is exactly what gets
cut on a phone; the title doubles as the **speech status line**, so "preparing…"
would blank the hint along with it; and the title is deliberately empty over a
collage, where Back still applies. `margin-left: auto` puts it at the right-hand
end and `flex: 0 0 auto` keeps it whole — the node name is the one that should
give way, because a truncated name still reads where a truncated instruction
does not.

### Both Kolam3D scripts: five times out, flying slowly in

```
  _001   3.37 -> 16.85 m,  -0.07 m/s,  4.0 min
  _002   4.49 -> 22.45 m,  -0.09 m/s,  4.2 min
```

They read very differently and it is worth knowing which is which. `_001`'s
figure has a radius of **1.3 m**, so 3.37 already framed the whole of it and
16.85 shows it at about a fifth of the frame — that piece now **opens small and
grows past full frame.** `_002`'s has a radius of **64.8 m**, so both distances
are *inside* its bounding sphere and the move is from deep in the tunnel to less
deep. Seeing the whole of `_002` from outside would want about 172 m.

`_002`'s prose was also brought up to date — it still said *"cam_distance_speed
is -8, eight units a second, the passage from 600 takes about a minute"*, every
number of which had changed twice. **A node's prose is the first thing its reader
sees, so a stale paragraph there is worse than a stale comment.** The roll figure
was wrong too: three degrees a second over four minutes is six revolutions, not
the half-revolution it was over one.

---

## 2026-10-16/19 — the module goes metric, and three bugs of one kind

Two strands. An explainer written because a diagram did not help, and then the
units work that explainer made possible. The second strand produced three
faults of a single shape, and all three were found by the author reporting a
symptom rather than by me checking my own change — which is the most useful
thing to come out of the week.

### `VR_FromScratch_2026-10-16.md`, and why it exists

The author asked for a diagram of the coordinate frames a headset introduces,
got a description, asked again, got monospace in a markdown file, and said *"the
diagram didn't help"*. **A diagram that does not help is usually one that
assumes the thing it was meant to explain** — §5k started from frames and
mappings, which are the answer rather than the question.

So: a document from nothing, defining every term on first use, built around the
author's own request that each thing be **marked for how real it is**. That
request turned out to be the organising idea. Five degrees — PHYSICAL, MEASURED,
DECLARED, PURE NUMBER, DERIVED — and one sentence falls out of the labelling:
**the room is physical, the figure is pure number, and everything difficult
happens in the declared layer between them.**

Ten steps, and the piece a diagram cannot do: **one vertex, every number
computed.** `(12, 400, 0)` with no unit, through `group`'s transform to world
metres, through the inverse of parent × head pose × eye offset to view space, to
NDC, to pixel `(1059, 1108)` of a 2064×2208 framebuffer — and **11.2 px of
disparity against the other eye, which IS the stereo.**

The document was corrected seven times by the author in the course of a day, and
every correction is in it rather than quietly rewritten. The substantial ones:

- **`camera.position` reports the headset, it does not fix it** — and it reports
  it **in the plate's frame, not the world's**, read from three 0.160.0's own
  `updateUserCamera`. `camera.fov` is *overwritten* too, not merely unused.
- **Volitional head motion is itself the reference**, so §5d's static-reference
  argument was reasoning about an observer held still. An observer is never
  still.
- **A flat screen does not deliver the same percept.** BD's figure has almost no
  monocular depth cues *by its own design* — no shading, no ground plane, and
  `depthWrite: false` below opacity 1 removes occlusion — so **BD's figures are
  precisely the content stereo rescues.** Which inverts §8e for this content and
  gives the sharpest statement yet: **the headset is the wrong medium for BD's
  text and the right medium for BD's figures.**
- **It is two quantities, not one weakened.** The **vantage**'s distance from
  the figure is the script's; the **eye**'s is the vantage plus where the person
  is standing on it. The author's word, and the better one, because a vantage is
  a place *prepared* for viewing that stays put when someone moves about on it.
- **I overstated the forcing twice** and both are struck: a dolly carries the
  present camera model into XR by mechanical translation, so moving the *world*
  is an aesthetic choice rather than a precondition.

`/plate` serves a drawn version from BD's own express, after a hosted artifact
turned out to be private to the account that published it. Same reasoning as
`/x` and `/qr`: **a page explaining a diagram should not have a sign-in between
it and the diagram.**

### What `angle` and `pitch` actually govern

Measured by simulating the stored script's own turtle, after the author
suggested expressing pitch as a fraction of angle:

```
  pitch  ->  LENGTH     len/pitch  = 1090, 1088, 1080, 1049   (pitch 2 → 16, 4%)
  angle  ->  BORE       bore×angle ≈ 12200 … 16300            (angle 13.5 → 108)
```

**One knob, one dimension, to within 4%** — so a ratio would couple two controls
that are currently orthogonal. And the aspect-preserving combination is the
**product**: at `pitch × angle = 432` the length-to-bore ratio holds within 13%
across an eightfold range of angle. The author then pointed out, correctly, that
**the ratio is meaningful too — it is the scale coordinate**, the other half of
an (aspect, scale) pair. Both recorded; neither built, because the raw pair
stays primary.

This also corrected a claim written into the node the same morning: `step_pitch`
does **not** decide whether a person fits inside the figure. **`angle` does.**

### Metric units, by two routes

The author's aim, stated plainly: *"full metric is what I have been trying to
achieve so as to achieve a minimum of changes when user hits xr button on a
headset."*

**First attempt: `%%bd_size` in metres**, with `step` kept in arbitrary units
and the figure post-scaled. It worked — proven a no-op on a flat canvas to
3 × 10⁻¹⁶ of NDC — and had to be abandoned on the author's judgement: two
controls for one degree of freedom, one invisible, and a scale factor threaded
through `placeCamera`, the auto-fit and the arm-axis target.

**Second attempt, and the one that stands: `step` in metres.** World units *are*
metres with no scale factor anywhere. The cost, accepted explicitly: `step` is
not the length of anything visible — 74.06 draws 0.91 at depth 5 — and the
working view has to be found as a combination of step and distance.

Kept from the abandoned attempt because they earn their place either way:
**proportional stepping** (5% a press, so 1 cm to 200 m is 203 presses against
`angle`'s 359 — physical quantities span decades where an integer stepper spans
one or two), metric `cam_distance` and `cam_distance_speed`, a true bounding box,
and a span readout that answers a question the module never answered: *how big
is this figure?*

**`step_pitch` became `stretch`, a plain ratio**, and that is the change that
fixed a real fault rather than tidying a name. The old form divided by `step`,
so `step` carried two jobs — and the second was invisible: with a size declared,
`step` cancelled out of the figure's size entirely and survived only as half of
a hidden aspect control.

Both stored 3D scripts converted by their own measured spans at every stage, so
framing and flight were preserved exactly. `_001` is a 2 m figure seen from
3.37 m; `_002` is 64 m seen from 4.49 m, and **64 is measured rather than
chosen** — a bore wide enough to fly a person through puts that figure at
sixty-four metres, which answers §3b's "table, room or building" with none of
the three.

### Three bugs of one shape — the week's real lesson

| the author reported | the cause |
|---|---|
| "after being reduced it only shows black" | `camera.near = Math.max(0.1, d/1000)`. The `0.1` was chosen when `cam_distance` was in units of several hundred; in metres it is a **10 cm near plane**. |
| "they stick on a particular value… around 1 or 2" | four `Math.round(camDistanceExact)` calls. Invisible at several hundred; in metres it **quantises the control to 1 m**, so every 5% press below ~10 m was undone. |
| "I see no change when altering new values" | `colour_speed`'s range lives in **two** clamps. I moved one. The other still said `0.25..16`, so the control moved, the script recorded it, and the figure ignored it. |

> **A LIMIT WRITTEN TWICE WILL BE CHANGED ONCE.** A units or range change is
> thought of as *one* decision so it gets *one* edit, and the duplicate is
> always structurally distant from where the diff is being read. Grepping for
> the quantity's NAME found none of these three. **Grepping for the old bound's
> digits, and for every `Math.round`/`toFixed`/`toPrecision` on the quantity,
> would have found all three.**

So the duplication was removed rather than fixed twice: `clampToControl` reads a
control's own `min`/`max`, making the markup the single source of a bound, and
`camRound` is the one definition of the distance's precision. The module already
had that pattern in `CAM_DIST_MIN = parseFloat(camDistanceSlider.min)` and I did
not reach for it until the third time. Recorded in memory as
`feedback_a_limit_written_twice`.

Auditing the rest found a fourth, latent: `cam_distance_speed` still clamped to
±300 from before it became metres, while its control says ±5.

### `colour_speed` opened to 2⁻¹⁰ … 2¹⁰

Because the author was "getting interesting effects" at ends that were arbitrary
rather than principled. **One thing had to be fixed first:**
`formatDirectiveNumber` rounded to two *decimal places*, which turns 2⁻⁸ into the
string `"0"` — and `colour_speed 0` is a divide by zero in the hue. Below 1 it
now keeps three significant figures; all 21 exponents round-trip.

Two properties of the extremes, recorded so the ends read as deliberate: a large
value stretches one hue cycle over more yaw than the figure contains, and a small
one bands faster than a single turtle step — which is where the interesting
effects are, and also where **resonances** are, when the yaw per step is a whole
number of hue cycles and the figure comes out one flat colour.

### `V_Kolam3D` gets a canary, and all four move together

Three module-only commits in a row had left BD's own canary saying nothing about
whether the module was fresh. A width-based tell was tried and rejected by the
author — **a canary must be unmissable at load time, not something you compare
against a remembered previous state** — so the stepper +/− buttons now carry the
standard colour cycle.

And the instruction that mattered more: **bump on a DB write too.** A script-only
change used to move nothing, so after a `bd_tool write` there was no way to tell
whether a reload had picked the new text up — the one case the colour was never
bumped for was the one case it was most needed. All four sites now share one
build token and one colour.

Also: steppers 94 → 102px, paid for from the column's left padding, after the
discovery that **trimming the right padding does nothing** — `align-items:
flex-start` means the rows hug the left edge and all the slack already sits
unused on the right.

---

## 2026-10-15 — the tunnel flies itself, and then flies down one strand

Three changes to `V_Kolam3D`, each from a report on the previous one.

### `cam_distance_speed`

Signed world units a second, negative inward, beside `cam_distance` for the same
reason `step_pitch` sits beside `step`: a rate belongs next to the quantity it
moves. It rides `cam_elevation_speed`'s existing twenty-a-second clock rather
than bringing its own — one set of draws, one write-back throttle, one place to
stop. It CLAMPS AND STOPS rather than wrapping or bouncing, unlike the
elevation, which must be cyclic because an angle is: a distance is not, and a
piece that arrives somewhere is a better default than one that never ends. On
arrival the clock halts altogether, because twenty redraws a second for a
motionless camera is a real battery cost in a module meant to run for hours.

The arrival hand-back is written inline rather than delegated to
`manageCamSpin`, whose first test is "is either speed zero" — the speed is still
set, the traveller having merely run out of road — so reusing it would have
fallen through to its restart branch and the clock would never have stopped. A
one-line reuse that is an infinite loop.

### The hand did not win over the clock

Reported as "the cam distance will not adjust when cam speed process is active
ie when flying". It adjusted perfectly: the slider moved, the script recorded
it, and `camSpinTick` overwrote it from `camDistanceExact` fifty milliseconds
later, every time. The accumulator is the authority while the clock runs —
`placeCamera` says so — so a control that does not re-seed it is a control the
clock undoes.

The elevation had had that re-seed since the day it got a speed. The distance
did not, because it was built to RIDE on the elevation's clock and inherited the
clock without inheriting its one concession to a hand on the wheel. **Sharing a
mechanism does not share the exceptions written around it** — and the exception
is where the mechanism meets a person, so it is exactly the part a new rider
needs most.

### `cam_axis` — aiming by measurement instead of by hunting

Flying in goes down whatever line the camera already looks along, and at
`cam_elevation` 90 that is the figure's central axis — which at symmetry 6 is
the gap BETWEEN the strands and at symmetry 1 is alongside the single one. The
author found `cam_azimuth 325` / `cam_elevation 98` by hand for one structure,
and **that measurement was the whole answer**: it says the strand's axis passes
close enough to the ORIGIN that looking at the origin is already looking down
the strand. Nothing in `placeCamera` needed to change. Only the aim did, and an
aim can be measured.

So `cam_axis` is a control that writes two other controls. It fits a line to the
strand by principal axis — power iteration on the covariance of a few thousand
sampled vertices, seeded with the widest column rather than a fixed vector,
because a fixed seed can be orthogonal to the answer and this module is nothing
but symmetric figures — and puts the resulting bearing into `cam_azimuth` and
`cam_elevation`, where it is visible, is saved with the script, and can be
nudged. VERIFIED against synthetic helices of known axis: 0.025° of error on a
153-turn tube, and the arms coming out exactly one sector apart.

It re-aims ON A PRESS AND NOT ON A SCRIPT PUSH, RULE 7's distinction for RULE
7's reason: if reading the script re-aimed, a reload would throw away a hand
nudge, and the author's own 325/98 would be unrecoverable from a script that
recorded it.

Two things the arithmetic settled that reasoning had not:

- **325/98 and 145/82 are the same view**, to six decimal places. `cos 98` is
  negative, which flips the azimuth; the module writes the spelling that keeps
  the elevation inside −90..90. So the control answers with different numbers
  than the hand found, and they are the same aim.
- **A flat figure has no axis to fly down**, and the fit on one is arbitrary
  within the plane. Measured: a 153-turn tube puts 0.986 of its spread along the
  fitted axis, a flat spiral 0.519, a random ball 0.339. So the module measures
  that share and SAYS SO below 0.6, rather than aiming at nothing and leaving
  the author to wonder. `%%bd_pitch 0` is the setting that reproduces the 2D
  kolam, so it is the case a stored script is most likely to carry.

`cam_distance`'s range went to 99000. Framing never needed it — 9900 is ten
times the largest stored figure's radius — but travelling does: the distance is
now where you ARE along the line you are flying in on, so the top of the range
is how far out the trip can start.

`bd_V_Kolam3D_002` carries `cam_axis 0` so the stepper is visible on it, since a
script that marks any control hides every control it does not mark.

### Then two reports on `cam_axis` itself, and both were the same mistake

"The central hole is not centred in middle of screen it is now off to left."
**The bearing was right and the TARGET was wrong.** The turtle starts at the
world origin, and on a tube the origin therefore lies on the SURFACE, not on
the axis — so the fitted axis misses the origin by about the tube's radius, and
`lookAt(0, 0, 0)` was looking at the wall beside the hole. Flying in would have
flown into the wall. The camera now looks at the point on the fitted axis
nearest the origin, so the whole orbit is centred on the arm instead of on the
world. Nothing else changes meaning: the eye is still placed by azimuth,
elevation and distance, a nudge still pivots around what you are looking at,
and `cam_axis 0` is the old behaviour exactly.

That it gets WORSE while flying is the part worth keeping: a fixed sideways
offset subtends a bigger angle the closer you get, so the hole would have
drifted further off centre as the trip went on — a static check at the start
could not have caught it.

"I cannot set the elevation finely enough as you realise." Two causes, and the
first was mine: `cam_axis` measured an axis to a fortieth of a degree and then
rounded it to a whole one to write it, so **the control was less precise than
the measurement it carried**. The second is geometry, and it is why the
complaint names the elevation rather than the bearing: the azimuth circle has
radius `cos(elevation)`, so at elevation 82 a degree of azimuth is 0.139° of
view while a degree of elevation is a whole one. The azimuth was already SEVEN
TIMES the finer control.

So `cam_azimuth_minutes` and `cam_elevation_minutes`, 0..59 unsigned and adding
to the signed degrees, exactly as `angle_minutes` adds to `angle` — one spelling
per arcminute, where a signed ±59 would make 81°+30′ and 82°−30′ the same
picture twice. Both halves get them, because the asymmetry reverses: at
elevation 0 a degree of azimuth is a degree of view too, and giving minutes only
to the half that happened to be short on one figure would be fitting the control
to the example. MEASURED: the worst bearing error over a grid of awkward values
falls from half a degree to 0.4 arcminutes, and every edge case stays inside its
control's range.

A rotation folds the minutes into its accumulator and zeroes them, because a
rotation passes through every elevation there is and a 1/60-degree offset has
nothing to express while it runs — otherwise the 200 ms write-back would either
churn the minutes five times a second or record a bearing a minute off the one
on screen. It hands the exact bearing back when it stops, which is a strict
improvement: stopping used to move the picture by up to half a degree at the
moment it stopped.

### `cam_roll` — the third degree of freedom

"How can we make it rotate about the fly axis." It is the one thing the other
camera controls cannot reach: azimuth and elevation say where the eye is,
`cam_distance` says how far along, and none of them turns the picture about the
line of sight. Flying down a tunnel is where that becomes the interesting one —
a spiral read head-on is a still pattern, and a spiral read head-on while
turning is a passage.

It costs three lines because of a decision made three weeks ago. `camera.up` was
already the sphere's north tangent rather than world +Y, and the markup already
records the check that the tangent stays orthonormal to the view direction at
every elevation INCLUDING the poles. So `right` is `forward × up`, both are unit
and perpendicular, the cross product is already the third unit axis, and the
roll is one rotation in that plane with nothing to normalise. A naive world-+Y
up would have needed a special case at exactly the elevation this module cares
about most.

**Roll 0 is bit-for-bit the old vector** — `cos 0` is exactly 1 and `sin 0`
exactly 0 — so there is no branch that could drift from it, which matters
because elevation 90 with roll 0 is the 2D invariant the whole module is built
around. Verified identical at all 21,600 whole-degree bearings.

`cam_roll_speed` is the third rider on the same clock, signed where
`cam_elevation_speed` is not: both directions of a roll look different and are a
real choice, where a tumble that only goes one way loses nothing. The arrival
stop now fires only when neither angle is turning — **a roll continuing after
the flight has arrived is a perfectly good piece**, and letting the distance's
arrival kill it would have been a quiet bug. It is also the first of the four
new controls written with its hand-win from the start rather than discovered as
a bug afterwards; that is the only difference between it and
`cam_distance_speed`.

MEASURED, so it can be stated rather than eyeballed: **positive roll turns the
picture anticlockwise** (at roll 90 the feature at the top of the frame appears
at the left), and `|up|` and its perpendicularity to the view direction hold to
2 × 10⁻¹⁶ across every elevation and roll, so `lookAt` never degenerates.

`bd_V_Kolam3D_002` now carries all four of the day's controls in marked form,
with `cam_roll_speed 3`: a little over half a turn across the minute the flight
takes.

**One caveat carried forward from `ThreeJS_and_VR_2026-09-28.md` §5b, and it is
now squared.** A roll about the view axis is the motion a headset tolerates
least — the vestibular system has no matching signal for it, where a yaw at
least resembles turning your head. §5b already warns that a slow fly-through is
the most reliably nausea-inducing motion in VR. A fly-through that also rolls is
that warning twice. On a flat screen it is simply a good effect; the headset
question is now two measurements rather than one.


---

## 2026-10-14 — the collage PLAYS, and the voice stops tripping over itself

Stage 3 of the sequencing design, then a day inside the speech path. The second
half is the more instructive: four faults in a row, three of them mine, and
every one found by reading the log rather than by reasoning about the code.
`CollageV2Plan_2026-10-11.md` §9.9–§9.19.

### The sequencer

A collage with more than one block of a kind plays through them in script order,
each for its own `duration`, with the preamble's `loop` deciding whether that
kind begins again. In View only — composing is the page's job, and a sequence
advancing while you worked would be moving the thing you were trying to set. One
ticker at 250 ms rather than a timer per kind, because a kind's next advance is a
TIMESTAMP rather than a pending callback, so a slow frame cannot leave two timers
racing. The kinds advance independently.

**It never writes to the card, and that needed a guard.** Posting step 1's
script to the module makes the module announce it, and the echo would then merge
those values into the LAST block of that module — a performance overwriting its
own score.

**The last step of every kind HOLDS.** First only graphics, at the author's
instruction; then, on watching the words wrap under a settled figure, all of
them — *"might it be better to loop = true on the last text?"*. Yes, and for a
better reason than symmetry: a piece that arrives somewhere is a better default
than one that never ends. Cycling is still expressible by setting a last block
to `loop false`, which hands the decision back to the preamble.

**Text always ADDS**, found by the author asking whether text times and loops
like a graphic. Seal-then-grow leans on the ECHO to grow the next block, and
text has no module and so no announcements — so sealing it left no way on earth
to add a second passage. The rule that covers both: **a kind with nothing to
announce can only grow by pressing.**

### The voice

**The reading became the step's length.** 0.5 s a word was only ever an estimate,
needed because the real length was unknowable; with the voice running it is
knowable, so a text step ends when its reading does. An explicitly set
`duration` is then a FLOOR the reading cannot cut short — *"if the duration
setting is longer than the read time give preference to the duration"* — while an
ABSENT one sets no floor, the computed estimate being a worse guess at the
reading than the reading itself.

Then four faults:

**1. The space bar restarted speech.** Nothing binds space: the Speak toggle and
View's Speak button keep keyboard focus after a click, and View's Speak button
TICKS the Speak box when speech is off. Both now blur after a pointer press only.

**2. The voice was being loaded TWICE, concurrently.** `piper_direct.js` cached
it only at the END of `loadVoice`, after two fetches and an
`InferenceSession.create` — so two overlapping calls both missed the cache and
both did the whole thing. And that overlap is the ORDINARY case: ticking Speak
warms the voice, then the first utterance calls `loadVoice` again. A desktop can
tick and press View inside the window where iOS cannot, which is exactly the
platform split reported. Cache the PROMISE, not the result.

**3. A synthesis backlog, and the log named it by its SHAPE:** `slow synth
14622ms … 10963 … 15332 … 23092 … 24348 … 29446` — monotonically climbing, on
short lines. `stopSpeech` empties the queue but cannot cancel a synthesis already
dispatched into the WASM worker, so every interrupt left its predecessor's work
running and a few View entries piled up ten pieces of obsolete work on a runtime
that does one at a time. The remedy is not to cancel — nothing offers that — but
to stop DISPATCHING: one chain, and each request checks its generation at the
moment it would start. A second half to this: a stale callback was clearing
`speakBusy`, a flag the CURRENT generation owns, which let two utterances write
`src` to one audio element with one lost and nothing in the log. That was the
"missing most of the sentences".

**4. My own fix made it worse, and had to go.** A short first fragment was being
merged into the second so the prefetch had time — right diagnosis, wrong
remedy: it lengthened the FIRST clip and so made the start of every reading two
to three times slower. *"Reading start is much slower than it used to be."*
Which settles the trade that was genuinely open: **a gap in the middle is
cheaper than a delay at the beginning**, because silence before anything starts
is the only silence the listener is certain to notice.

### And the number that explains the rest

With the backlog gone, every remaining long wait was at normal queue depth and
on a module-description node. Divide through and the rate is strikingly
constant: **about 50 ms per character.** Speech PLAYS at roughly 70 ms per
character, so synthesis is about 1.4× faster than playback — which is the whole
explanation of why the prefetch keeps up once reading has started, and why the
only cost that cannot be hidden is the FIRST utterance, priced purely by its
length. So `splitUtterances`' `maxLen` is a **latency budget**, not a tidiness
rule: 400 characters was ~20 s before anything was heard, and 150 is ~7.5 s. The
author saw it immediately — *"I feel that is the change that was made earlier,
effectively"* — and it is: the same move as splitting at all, applied further,
which is why the merge above was that principle run backwards.

### Two process notes, both uncomfortable

**`check_module.sh` had not been checking anything.** It is `for f in "$@"` — it
takes FILENAMES, and every invocation in this session passed none. With no
arguments the loop body never runs and it exits 0 in silence, so every "syntax
check passed" reported across two days was vacuous. Run properly, everything
parses. But the guard that once caught a parse error taking BD down with no
banner had been switched off by the way it was called, and a check that cannot
fail is worse than none because it is believed. The tell was there: a real pass
prints `ok   viewer.js`, and the output was always empty.

**An error that becomes ordinary control flow changes what its consequences
cost.** Making stale synthesis reject ROUTINELY turned a rare dangling promise
into an unhandled rejection on every interrupt — reported as
`Unhandled rejection: run@viewer.js:1993`, which named the exact line. Worth
checking for whenever a rejection stops being rare.

---

## 2026-10-13 — a collage that can hold a SEQUENCE

The author's design: slots with a length, a sequence where there is more than
one of a kind, and an arrangement that repeats. Four stages were named; the
first two are built, and the rule that governs composing turned out to be the
interesting part. `CollageV2Plan_2026-10-11.md` §9.

### The directives, aligned rather than invented

`loop` and `duration`, and deliberately not new names — I proposed `%%bd_show`
to dodge a clash and was told to align the behaviours instead. It works because
the scopes differ: **a directive in the PREAMBLE, above the first
`%%bd_module` line, belongs to no module**, so `%%bd_loop true` up there is the
arrangement's while the same word inside a block stays the module's. `loop` is
already built in all three music modules; `duration` is already DroneFrac's.

They are stamped into the collage's blocks and NOT into any module's own default
script, by RULE 9 — a module carries no directive it cannot act on. And never
`_p_`: that is a claim that a stepper exists, and a duration cannot be judged by
eye. It had to be FORCED bare, because the prefix is otherwise taken from the
block's neighbours, which produced `%%bd_p_duration`.

The stamp **carries forward** what the collage already said for that slot. A
module's live script never mentions these, so without that every press would
reset them and silently undo a hand-edited `duration` — which the author had
asked for explicitly, to set up a long play for a bake.

### Slot addressing, with no call site touched

`collageSlot(collage, kind)` returned the FIRST block of a kind and twelve
callers were built on it — every one of which means *the slot that is showing*,
which with a sequence is the CURRENT step. So one function changed meaning and
no caller changed at all. Order in the script is the identity, by the author's
choice, so no `%%bd_slot` directive was needed.

Two faults exist only once there are two of a kind, and the test found both
before the code was believed: `collageAddOrReplace` tested the kind alone and so
replaced BOTH blocks, and `collageMergeBySlot` keyed by module id alone, which
cannot tell two kolam steps apart and would have destroyed the other step's
values.

### A press ADDS — and the rule that came out of testing it

The author inverted the replace-in-place invariant rather than take the
long-press modifier I offered: *"it avoids the user gesture departure."* Safe
because **replace was already redundant** — the echo keeps each block in step
with its module, so a slot stays current without any press.

Then the first real test: *"symmetry 8 then Collage is correct. Adjust to 7.
Collage — result two modules in script but script with 7 in each."*

Nothing was broken, which is why it needed thinking about. The echo had
correctly written 7 over the 8 in the only place the 8 lived, and the press then
added the live script, which was also 7. **A sequence is not knowable from a
single press.** So a press now records what the module said at that moment and
the next press commits that recorded value as a frozen step ahead of the live
block — inserted, never rewritten, so a hand edit cannot be undone.

The rule, in the author's own words and then in one line:

> *"Collage means collage every change in that module till either there is
> another press or the user no longer has the collage script as current."*
>
> **A press says "from now on, this module's changes are the next step". The
> step before it stops at the value it had when you pressed.**

Three things that are not obvious: tracking needs the card on screen AND the
module layout AND the module announcing; "no longer current" is a pause rather
than a seal, so the last block of a kind is never permanently frozen; and
**drift counts as a change**, so a committed step freezes whatever the drift had
reached at the instant of the press.

### Also

The ↑↓ arrows carry CARDS now rather than scripts — ↓ keeps a copy of the top
card in History and leaves its text selected for one keystroke, ↑ brings the
picked History card up. The old pair meant card → module, which `auto` has
covered in both directions since September. They were then **invisible almost
always**, because the rule hiding them was keyed on a module being on screen —
right for their old meaning, wrong the moment they carried cards.

---

## 2026-10-11/13 — Collage v2 built, and one mistake made three times

v1 assembled a collage by hand into a NODE. v2 builds one with a button, into
the top CARD, from wherever you happen to be standing — and the whole of it is
now working: start a collage from a passage, add a figure, add a drone, replace
any slot in place, View it, come back and go on adjusting.

Design and the full decision trail: `CollageV2Plan_2026-10-11.md`, §4 and §8.

### The mistake, which is the useful part

**`topLocalCard()` answers "the newest local card in the MODEL". Almost every
caller means "the card on the SCREEN".** The two agree until a wander relegates
a card to History, and then they do not. Three separate functions asked the
first and meant the second, in three consecutive rounds:

- **the Collage press** — so the collage went on being updated faithfully
  several screens down in History, where the syncing it exists to show could not
  be watched;
- **`getFocusedCardBody()`**, the drift echo's write target — so after one
  Collage press the collage was the echo's target for ever: standing at a Kolam
  node and working the steppers wrote into the relegated collage, which accepted
  the announcement, found no block of that module, and reported the no-op as
  *"card already equals the script"* — the same reason as the previous skip, so
  the change-only log suppressed it and the steppers appeared to sync with
  nothing at all;
- **`bdViewEnter`** — so wandering to a new graphic node and pressing View
  showed the old collage instead of the node under your feet.

Each fix is the same sentence: ask the DOM where the card is.
`collageTopCard()` now returns `{ card, text, onTop }` so a caller can take the
TEXT from a relegated card while refusing to WRITE to it. The remaining six
`topLocalCard()` callers were then read rather than left to be found: three are
sound, three are recorded as seen and deliberately left (`setChatText` would
append arriving chat into a relegated collage; `updateSendBtn`/
`sendTopLocalCard` would send it in place of the card on screen).

### View gives back what it borrows

A collage View points the ONE module frame at the collage's visual slot. Leaving
put the classes back and nothing else, so you returned to a state View had
created: on a DroneFrac node, the preview showed the KOLAM with Kolam steppers
while the card beside it was the plain DroneFrac script. The author: *"sort of a
double error"*, and it was exactly two. Both halves follow from one principle —
**View borrows the page's state, so every exit restores it**: the frame goes back
to the node's own module through `loadModuleForNode` (bringing that node's
exploration with it), and the collage goes back on top through a shared
`collageReinstate` the press and the exit cannot disagree about.

### Five faults worth naming

**A directive's name in a script is not the bare name.** Every stepper-backed
directive carries the `p_` prefix — the real node says `%%bd_p_opacity 0.76` — so
the new auto-dimming matched `^%%bd_opacity`, found nothing, INSERTED a second
line, and the module's parser read both spellings into one key and kept 0.76. A
log line saying the opacity had been set, beside a figure that had not changed.
What gave it away: the module's own directive dump listed `opacity` FIRST, where
every earlier dump had it near the end — a JS object keeps a key where it was
first set and the value from the last assignment, so one line showed the
inserted line's position and the original line's value at once.

**Block order is the stacking order, and v2 builds in PRESS order.** Text first,
because the passage is what you start from — so the figure became the later block
and hid the words behind its own background. `collageAddOrReplace` now emits a
canonical picture, sound, words. The stacking rule is untouched; what changed is
that press order no longer leaks into it.

**The paste handler never saw the paste.** Its guard tested the event target with
`classList.contains('card-body')` — right for a `<textarea>`, wrong for a
contenteditable card, where the target is the inner `.chunk-text` div. So the
first real test declined in silence, with the boot line proving the handler was
attached and both files current. And a paste into a BUILT card cannot be read
back at all: the log showed `bd_V_Kolam3D%%bd_p_symmetry`, a module id with the
next line welded on, because browser paste markup is not what the chunk reader
was built from. The Sv lesson again.

**The card's own words outrank the node's.** Typing *"This is my own text"* into
a new card and pasting a script under it put the node's Tao passage in the text
slot. Words typed into that card a moment ago are a deliberate act; the node's
prose is a default, not a precedence.

**A premise that was true when written was falsified by a later feature.**
`autoWrite` held an exception: *"fromDrift:false means a person moved a control,
so they are demonstrably not typing in the card — take the caret out and write."*
With `auto` ticked a hand edit now CAUSES a non-drift announcement, because the
card is pushed down and the module announces its normalised form back. So typing
in the card triggered the one path that assumes you are not typing in the card:
a second after you stopped, which is right after a space, the echo blurred the
card and replaced its value, and further typing landed below `%%bd_]`. Reported
as *"it interprets a space as a newline, or some sort of end entry signal"* — and
the text was never corrupted; the caret was taken away from it. Withdrawing the
exception costs nothing, provably: working a stepper necessarily moves focus to
the stepper's button, so a card still holding focus cannot belong to someone who
has just reached for a control.

### A pasted script is an instruction to make a collage

The author's resolution of a question two rounds had circled: *"what happens
when a user pastes a module that is incompatible with the current node?"* A
collage is the one document in BD that is ALLOWED to name a module the current
node does not have — so the question dissolves instead of being answered. The
frame stays the node's, the paste becomes a slot, View shows it, and nothing
autonavigates. It inherits relegation, reinstatement, the per-slot merge and the
View hand-back for free; the pasted slot is inert until you wander to a node
with that module and press Collage, which is the wandering behaviour arriving
rather than a gap.

A pasted collage is adopted unchanged. Otherwise the FIRST properly parsed
module becomes a slot — "properly parsed" made concrete as *the id resolves
through `getModuleUrl`* — everything outside it is ignored, prose is folded in as
the text slot, and the graphic is dimmed.

### Smaller things, all the author's calls

The button says just `Collage`: the type is derived, so a three-state label
asserted something the code had worked out about a thing the user already knows.
The graphic is dimmed to **0.45** on every press, pushed to the module as well as
written to the card — card-only would be undone within the second by the echo.
The collage scrolls so the module's header sits **two and a half lines below the
top**, not centred: context above beats symmetry, and it removes the
taller-than-the-window special case. The `T G M` readout leaves the bar for iOS
width, moving into the button's `title`; the row's gap goes 8px → 4px and the
buttons' padding 10px → 7px, taken from the padding so the 44px thumb target
survives.

### And an observation, recorded

The author: *"I think we are circling round a protocol that might be useful for
the collaborative editing."* True, and not the aim. What has accumulated is a set
of rules for one document assembled from typed blocks with different owners: a
block declares whose it is; **merge is per owner, never across the document**;
updates replace in place so concurrent edits cannot reorder anything; the emitted
order is canonical so form does not depend on arrival order; one authoritative
copy plus a trail of snapshots; receivers-first so an untaught producer degrades
rather than breaks. What is missing to carry two PEOPLE rather than two modules
is nameable: identity per block, a clock per block, and a rule for concurrent
edits to one slot. `CollageV2Plan_2026-10-11.md` §8.4.

---

## 2026-10-11 — the overlay finished, and fourteen faults

The collage preview works: the kolam figure with the words over it, each
module's steppers in its own group in the lane under its own header, and the
transport as a 52px bar under the graphic. Two iframes, three layers.

### How one module occupies two places

The music module's frame covers the WHOLE module rect and is CLIPPED from the
lane's midpoint down, so its transport lands under the graphic and its steppers
land in the lane — from one document, which can only ever be one rectangle. The
clip is a single `inset()`, because the bounding box of those two regions IS
that band; what it costs is clicks on the canvas, which takes none, and on the
half of Kolam3D's column that Kolam3D is told to stop short of.

Each module draws its OWN header. That is what makes the labels follow the
script's order without anything arranging them: they appear wherever the host
puts the modules, nothing is told twice, and nothing can disagree.

### The faults, which fell into four families

**Transparency, and the count is five.** A black band across the lower graphic
turned out to be the THIRD stacked background — DroneFrac's wrapper, the one
shell never made transparent because nothing had ever been laid over anything.
Then Kolam3D's steppers were legible THROUGH the music column, because `.panel`
sets a border and no background and had always been showing the body's.
Transparency is wanted between panels, never inside them. The five layers:
three.js's clear alpha, the module's body, the module's `<html>`, the wrapper's
html+body, and the host's iframe element.

**Identity, and a collage names several modules.** `bdModuleOf` reports a
collage's visual slot, so a music slot's announcement looked like another
module's and was dropped by the exploration recorder and skipped by the card
writer. Then each module's values discarded the other's, because
`explorationByNode` holds one script per node. Then — the author's own
diagnosis, from the symptom that named the cause — a BARE-NAME COLLISION:
`mergeExploredValues` keys by bare name, and this collage holds Kolam3D's
`%%bd_p_angle 124` beside DroneFrac's `%%bd_angle 90`, a grammar directive with
no stepper. Each module's announcement overwrote the other's angle, which is
why a value moved and then reverted a second later. Every merge is now
per-slot. *"The `_p_angle` stepper is changing when I alter the iterations
stepper, and HERE'S the clue, the `_p_angle` stepper is not showing"* — not
showing because it is DroneFrac's, changing because nothing could tell the two
apart.

**One idea written twice.** Copy Down and publishCard both posted the whole
card to the visual frame. And `bd_collage_layout` reached Kolam3D's module but
not its WRAPPER — two sites of three, the relay trap for the third time, proved
by a log line where two rounds of reading CSS had failed: BD printed
`lane 130x543` and the module printed no receipt.

**State that outlived its owner.** The collage's text stayed painted over the
node graph after Back, because the only teardown lived inside a function that
runs only in Player mode and returns early for a node with no module. Then two
faults that were never collage faults at all: Back has never shown the
destination's text, and View has always shown the last module behind a text
node's prose. Both fixed generally.

And a runaway caught before it was reported: the lane's midpoint was derived
from the column the same code was about to shorten, so each pass halved the
already-halved column — 297, 148, 74, 37, 18.

### Three of my own checks were wrong

Worth recording, because each cost a round. A grep was defeated by my own prose
TWICE — searching for a selector and finding the comment that described it. A
test hand-sliced a format that has a parser, and silently produced the preamble.
And a multi-step edit script threw at its second step and never ran its third,
which I read as one failure rather than two: the later steps of an aborted
script are not unverified, they are absent.

### The gap the author named

*"The current almost finished system doesn't actually have a mechanism for
producing the collage script anyway — the collage just assumes it exists and our
work has been adjusting and viewing it."* Both test collages are hand-built.
That is the Merge question, and no design avoids it. Full detail and every open
item: `PLANNING_REGISTER.md`, **Added 2026-10-11**.

---

## 2026-10-10 — the collage preview, and the one fact the design turns on

The preview shows all three layers now: the words, the figure, and a transport.
Built in stages at the author's instruction — *"so we can see where any trouble
arises"* — which paid for itself about six times.

### One document is one rectangle

The constraint that shaped the whole day, and it was asked three times before I
stated it properly. A module's output and its steppers are in the SAME HTML
file; one iframe is one rectangle; so they can only be placed as a unit. The
transport cannot be a bar under the graphic while its own steppers are in the
lane, because those two regions are not a rectangle. Loading the module twice
does not rescue it either — Play has to be pressed in the document that makes
the sound, which DroneFrac's own code says in as many words.

The author then asked the question that cracked it open: if Kolam3D's graphic
and its stepper column are in different rectangles, why can't DroneFrac's be?
They aren't — they are both inside ONE rect, subdivided by the module's own CSS,
and the column only looks deeper than the square because the square is
`min(width, height)` behind a 52px reserve. Which means the whole module area is
a single rectangle, and an overlay covering all of it can hold both parts.

### The fact that makes it work

**Pointer events inside an iframe cannot pass through to the parent document —
the iframe ELEMENT is the hit target.** So `pointer-events: none` on an overlay
frame would make Play unclickable along with everything else. But a
**`clip-path` takes part in hit-testing**, so the clipped-away region is not a
target at all.

That is the only reason the design is possible, because **a clip need not be a
single rectangle.** The music module now covers the whole module rect, clipped
to its bar; the eye and the mouse agree, and the module underneath keeps both.

### There is no stepper lane

Also the author's catch. BD owns no stepper panel and builds no steppers: what
reads as one right-hand column is each module's own column inside its own rect,
with BD lining the rects up. So the steppers can be **adjacent, never
continuous** — two documents cannot share a scrollbar.

### Four traps, each caught more than once

- **A dropped CSS declaration leaves nothing behind.** A `calc()` carrying a
  custom property failed whole on iOS and an iframe with no height falls back
  to its intrinsic 150px. The fix then used `width/height: auto` — and an iframe
  is a REPLACED element, whose auto is 300x150, not the insets. Same small box,
  two routes, and the second broke desktop too.
- **Four stacked backgrounds, caught a fourth time.** three.js's clear alpha,
  the module's body, the wrapper's html+body, and the host's iframe element. The
  fourth hid the preview's text layer: an iframe element paints its own
  background before the document inside it renders. I had written the list down
  and still did not check it.
- **A stale measurement from a different layout.** Returning from View the
  square is still View's, much larger, so the words spilled past both edges. The
  fix is to re-measure — and to DROP the cached square on the way out, because
  the fallback must be "do not move anything yet", never "use a number from
  another layout".
- **positionCyEl has one writer.** A branch of its own returned before the
  fallback that keeps the last good rect, and #cy is display:none in Player
  mode, so the graphic landed unstamped in the top-left corner. Everything
  collage-related now runs after the working stamps and reads what they wrote,
  so the failure mode is "no bar" and never "no graphic".

### Where it stands

Working, and the author is pondering overnight whether it is the right approach
at all: the stepper columns will be cramped and the model is complicated, even
with the pieces constrained in iframes, because they still need coordinating on
which regions are transparent. The alternative he named is much cheaper — set
the steppers in the original node and flip between the node, the Collage Script
and the View, perhaps with separate buttons. That needs no overlay, no clip, no
transparency coordination, and removes the cramming entirely.

So this stands as a proof that the hard version is possible, and a working
three-layer preview, rather than as a settled direction. Full detail and every
open item: `PLANNING_REGISTER.md`, **Added 2026-10-10**.

---

## 2026-10-08 — a collage: the words over the figure, or under it

Built, and working on desktop and iOS. A node whose script opens
`%%bd_collage 1` now renders in View as a visual module filling a square with
the text laid over it — the first thing in BD that composes two media rather
than switching between them.

### The format, as small as it would go

One `%%bd_module <id>` block per slot, implicitly delimited by the next header
or the end of the text. **Placement is not a directive**: it comes from the
module's declared `kind`, because a `%%bd_slot` would decide nothing while
there is one slot per kind. **The order of the blocks is the stacking order** —
a later block sits on top, which needs no syntax and reads the way a document
reads. Reverse the two and the kolam draws over the words, which is what
`%%bd_background transparent` was added for: a see-through canvas so the host
can put something behind the figure. Both Kolam modules honour it.

Making that canvas transparent meant **four** stacked backgrounds had to yield
— three.js's clear alpha, the module body, the wrapper's html+body, and BD's
own `#visual-iframe`. One opaque layer anywhere in the stack hides what is
behind it and nothing reports why: the same shape as the three-site relay trap,
with a fourth site.

### One box, named once

The module's canvas is **square**, so a full-screen iframe on a phone draws a
centred 390x390 square inside a 390x756 frame. The first cut centred the
picture as a square and the words on the viewport — two boxes, and nothing
could align. The square is now named once as `--bd-collage-side` and read by
both, each centred by `margin: auto` against four insets.

That is the answer to the author's question of whether the graphic and the text
can scale together: **yes, so long as there is a single number. Two expressions
that happen to agree today are the problem.** The font scales with that square
too — `2.2vw` had been pinned at its 20px clamp FLOOR on any narrow window,
which is why shrinking the desktop window made the text overlap the frame.
Lines-per-box is now invariant: 43-64 characters across four viewports.

### Seven bugs, five of them found in the log

Worth recording as a set, because the pattern is consistent — the ones that
cost time were all **silent**, and the ones that were quick were all read off a
log line or a query result.

- **A CHILD edge is not enough to be SEEN.** The cluster view runs its own
  query keyed on the gateway's `source_text` plus a `CLUSTER_REL` edge. The
  test node had neither, so it loaded into the graph correctly and was simply
  never asked for. The test that would have caught it is the view's own query,
  not "does the node exist".
- **All five module gateways show no children** from the Gateways route, and
  always have: that branch lists `CONTAINS_SECTION` sections and every `bd_*`
  gateway has zero. It never bit because modules are reached by the Cluster
  route.
- **The text was at the foot, not centred.** The single-node rules centre with a
  PAIR of auto margins; a collage empties the reference line, so the top margin
  was left unopposed. One of a pair of balanced margins is not half a centring.
- **A dropped CSS declaration leaves nothing behind** — twice. A `calc()`
  carrying a custom property failed whole on iOS and no earlier rule supplied a
  height, so the iframe fell back to its intrinsic 150px; my fix then used
  `width: auto; height: auto` with insets, and **an iframe is a REPLACED
  element** whose `auto` is 300x150, not the insets. Same small box, two routes,
  and the second broke desktop as well.
- **A flag sent once is not a flag that holds.** `bd_ui_config` went out only
  from the BD_READY handler, which fires on the module-swap path; the log showed
  every entry after the first taking the fast path, so the steppers stayed.
- **A renderer needs its INVERSE beside it**, for the third time. The card
  writer put the module's announcement straight into the card, and for a collage
  the module announces only its own slot — so the header and the whole text
  block vanished. The card is what Sv saves, so it was one keystroke from
  writing the slot over the collage in the database.
- **Block order must not double as an identity.** `bdModuleOf` read the first
  `%%bd_module` line, so putting the picture on top made it `text` and the
  exploration recorder refused the module's own announcement — with no log. The
  identical collage in the other order worked perfectly. It now reports the
  visual slot, and the guard says when it refuses.

### Where it stands

The music player's space is **reserved and not filled**: `collage-music`
already shrinks the square and the text column, but there is only one
`#visual-iframe`, so a second frame is the next piece of work. Merge is agreed
in shape — "append this node, adding whatever header it lacks" — and unbuilt.
Full detail, including every open item, in `PLANNING_REGISTER.md` under
**BUILT 2026-10-08**.

---

## 2026-10-06 — the L-system was one endless string all along

A morning that began as two measurement questions and ended by rewriting how
DroneFrac generates anything, changing the grammar it ships with, and finding a
regression I had introduced the day before.

### The question, and the answer that reframed it

The author asked how far `offsetCH2` must reach for new material at iterations
5, 6 and 7, and what the iteration ceiling is for 20 MB. Both were measurable
rather than arguable, and the measuring turned up something better than either
answer.

**The default rules each BEGIN with their own non-terminal.** `X` rewrites to
`XFYFX+F+YFXFY-F-XFYFX`, which starts with `X`. So expanding X to depth N starts
by expanding X to depth N-1, which means **string(N) opens with string(N-1),
character for character.** Verified: string(5) is the first 147,621 characters of
string(6); the first 300,000 symbols of iterations 6 and 7 are byte-identical.

So raising `iterations` never altered the beginning — it only added material at
the END. **There were never seven fractals; there is one endless string, and
`iterations` said how much of it had been computed.** Without the skip, 5, 6, 7
and 8 would sound identical, which is exactly what the skip was built to hide.

The author saw the oddity straight off: *"Why are we doing that if we have NOT
first played the preceding iterations?"* Right — the discarded prefix is not
inferior material, and nothing had played it. The skip was never a musical
device but a **coordinate** one, making the stepper mean "start L(N-1) symbols
in". One control doing two jobs: depth, which is inaudible, and starting
position, which is all you can hear.

### Measuring the shared opening instead of assuming it

`skipSymbols` was `L(iterations - 1)`, a formula true of one grammar and
**silently wrong for every other** — and the grammar lives in the script, so a
user can type any. `sharedOpening()` now advances two expansions in lockstep and
skips exactly what they share. Memoised, since the cost is O(what it finds).

It returns the old value for the old rules, so nothing moved: **verified
byte-identical output at every iteration 3-7, trajectory points and diagnostics
alike.** See `feedback_formula_from_one_example.md` — the tell is a comment that
justifies a formula by describing one example.

### Expansion and the turtle, fused

The prefix cannot be skipped outright: the turtle's position and heading where
the kept material begins depend on every turn before it, and `isHorizontal` —
which decides what carries pitch at all — comes from the heading. But those are
**three scalars**, and nothing else about the prefix is ever read.

So the two stages are fused and the prefix is **traversed without being
stored.** At iteration 7 the old pipeline built 651,441 segment objects and
discarded 531,440 of them — 82% of the work, 45 MB of a 54 MB peak.

| iteration | 5 | 6 | 7 | 8 |
|---|---|---|---|---|
| peak memory before | 8.3 MB | 15.3 MB | **45.4 MB** | clamped to 7 |
| peak memory after | <1 MB | <1 MB | **~7 MB flat** | ~7 MB |
| time after | 10 ms | 28 ms | 52 ms | 396 ms |

**Memory stopped depending on the iteration at all**, and it got FASTER — 97 ms
to 52 ms at iteration 7 — because a 1.6 M-character string and 651,441 objects
are no longer built and thrown away. Two separate functions could not do this:
the intermediate string IS the thing being avoided.

`MAX_TOTAL_EMISSION` (a memory ceiling at 5 M) became `MAX_SYMBOLS_TRAVERSED`
(a **time** ceiling at 20 M), since memory is no longer what it bounds.
Iteration 8 had been clamped back to 7 by the old cap and is now reachable, so
the stepper max went 7 → 8.

### The author's question that removed the problem entirely

*"If in both rules we remove the first symbol would that remove the prefix
problem?"* — yes, completely. The recursion becomes `shared(N) = 2 + shared(N-2)`
instead of a ninefold multiplication:

| iteration | 3 | 4 | 5 | 6 |
|---|---|---|---|---|
| shared opening, rules as given | 1,821 | 16,401 | 147,621 | 1,328,601 |
| leading symbol cut | **3** | **4** | **5** | **6** |

Exponential becomes linear and the skip has nothing left to do. Checked for
degeneration, since removing a symbol from a space-filling curve could easily
ruin it: the walk still fills a region (229 × 229), pitch variety is unchanged
at nine values, and run lengths get RICHER — 1 to 9 where the old rules produce
only {1, 2, 5}. **It became the default at the author's request.**

One side effect, measured and written down rather than silently compensated:
`grain_from_run` normalises against the longest run, now 9, while 98% of runs
are still 1-5 — so effective grain size falls from a mean of 0.656 to 0.526,
about 20% shorter. `grain_size` 0.61 → 0.76 restores the old mean. Left alone so
that one change is judged at a time.

### A default lives in five places

The new default script — the **generated** pad `synth_pad_a2`, `offsetCH2` 100,
`ch2_level` -10 — had to be set in the module's boot script, `parseScript`'s
fallback, the pre-manifest `SAMPLES`/`DEFAULT_SAMPLE` pair, the standalone host
page, and the stored node `bd_M_DroneFrac_001`. Each verified line-identical to
the script as given.

**`SAMPLES` is keyed by the lowercased manifest `id`**, and the lookup is exact,
so `synth_pad_A2` fails **silently** and falls back. I had told the author to
type exactly that; he typed `synth_pad_a2` and was right.

### Echo versus offset — a table, and then the same table measured properly

An autocorrelation of the pitch sequence against lag, normalised by the chance
floor (Σpᵢ², the probability two unrelated instants coincide). Useful, and
standard — a self-similarity lag profile, not an invention. **Not monotonic**,
which is the trap: the peaks sit on the grammar's block boundaries, so offset 40
echoes at 64% where 4 echoes at 62% and 66 at 13%.

Which meant the table **went stale the moment the grammar changed** — the peaks
move with the rules. Re-measured. A measurement is only a fact about the thing
measured.

Then the author asked what "same pitch" actually meant, and the answer was that
I had described it wrongly. The figures compare the voices' RAW trajectory
values, before `ch2_cents` — so a match is the **same interval**, parallel
motion, ch2 a rigid transposed copy. Not the same frequency. Both the questions
it was not answering are now measured: **true unison is 0 of 11,900 instants**
and near-unreachable by construction, and the 14.1% octave coincidence sits on
its own 14.4% chance floor, so it is coincidence rather than a finding. Taking
it for one would have been a ratio read against no baseline.

### Reset "not setting the default script" — and the regression behind it

Reset *was* setting it. Driven in a real browser it restores every stepper, the
sample and the textarea correctly, and did so before any fix. What it did not do
was change anything **audible**, which from the listening chair is the same
thing.

`scheduleTrajectory` lays down all 12,000 transport events upfront with their
pitches baked in; only the grain parameters are read live. So a rebuilt
trajectory sat unused while the transport finished the old schedule. **That lag
had always existed and had always corrected itself**, because the pass was
`duration` = 60 seconds. Decoupling the loop from `duration` the previous day
made the pass the trajectory's own length — about 20 hours — and turned a
one-minute lag into a permanent one.

Invisible because nothing about it is an error: the module plays, the panel
updates, the script is right, and the sound is of the script before.
`regenerate()` now reschedules, **debounced at 180 ms** because the steppers
repeat on press-and-hold and rescheduling 12,000 events per tick would stutter
the audio it is meant to update; the pending timer is cleared in
`stopPlayback()`. The stepper path now calls `regenerate()` rather than its own
drifted copy of its body, which had lost the status reporting.

Verified in **headless Chrome against the real module** — it cannot start audio
output, but the module's top-level functions are globals on the iframe's window,
so a harness can spy on `relaunchTrajectory` and count calls. One reschedule per
regen nudge, still one across five rapid nudges, Reset reschedules and restores,
and a non-regen stepper does not reschedule at all. See
`feedback_lengthening_a_loop_exposes_staleness.md`.

---

### Silence on three iPhones — the reverb's impulse response is not there at boot

The author sent the standalone link to his family: **the app appears to play,
the spectrum shows energy at the bottom end, and nothing comes out.** His own
phone was fine. He suspected caching; then, correctly, *"might the tone have
started before everything loaded and the last routing through messed up?"*

**The spectrum is what rules out a loading fault.** It taps `outVol`, after the
whole chain — so the samples had loaded, the graph was running and the drone
was being generated. A sound being made and not heard is an output problem.

`Tone.Reverb` generates its impulse response asynchronously, and **the
convolver holds NULL until that resolves** — verified: immediately after `new
Tone.Reverb(...)` the buffer is NULL, and `buildChain()` runs at boot, before
any gesture. A convolver with no buffer outputs **silence**, so in that window
`wet` is not a blend: it is the share of the signal that **disappears**.

| module | default `reverb_wet` | signal surviving an empty convolver |
|---|---|---|
| M_Music | 0.35 | −3.7 dB |
| M_Fractal | 0.35 | −3.7 dB |
| **M_DroneFrac** | **0.90** | **−20.0 dB** |

Twenty decibels down is "no sound" on a phone speaker — and DroneFrac is both
the only module at 0.90 **and** the only one with a spectrum display, which is
why the report arrived with that detail attached. Every part of the symptom
fits.

The wet mix is now held back until the impulse arrives and restored when it
does. If it never arrives the drone plays dry — **degraded, never silent**,
which is the right way round for a failure nothing outside the page can detect.
Play says so too, and reports a context that is not running, both being states
that otherwise read as "it looks like it is playing and I hear nothing".

**Not proven to be what those handsets did.** It cannot be reproduced here, and
headless Chrome will not settle `Reverb.ready` either way — three probe runs
said it never resolves, and all three were invalid, because
`--virtual-time-budget` fires `setTimeout` instantly and my timeout races were
winning in virtual time rather than measuring anything. What stands is that
this is a real hazard matching every detail of the report, and the module
should never have been able to go silent this way.

**Separately, and worth having regardless**: all three music modules now set
`navigator.audioSession.type = 'playback'` inside the gesture. iOS gives a page
that uses only Web Audio the *ambient* session, which the ring/silent switch
mutes — and nothing was setting it, on any module, on any iOS version. The
standalones' About sections gained a line about the side switch, since below
iOS 16.4 the switch wins and a page cannot even notice.

---

### `start_at` — the control `iterations` could never be

Proposed in the morning's write-up as the thing that would actually work, and
built the same day at the author's request, with his own shape for it: a
`%%bd_p_` stepper, 0 to 200, in steps of 0.1 — **thousands of symbols**, so
`2.5` means 2,500 and a six-figure range fits a three-character readout.

**Measured before building**, because this is exactly the assumption that had
just failed for `iterations`. Twelve settings from 0 to 177k gave **twelve
distinct figures**, every step a new one, against five across DroneFrac's whole
`iterations` range and three across Fractal's.

It is **added to** the shared opening rather than replacing it, so `start_at` 0
is precisely the behaviour from before it existed. Clamped at generation to 25%
of the iteration's real length — which is the job `computeExpansionLength` kept
when it stopped driving the skip — and the clamp **reports itself**, since a
control that quietly ignores what it was set to is indistinguishable from one
that does nothing. It only bites below iteration 7.

**`decimals`**, a new field on the stepper spec. Without it `formatDisplay`
printed 177.9 as `178` — and `getStepperValue` reads the *display* back, so the
fraction would have been destroyed by looking at it. That is the same
formatDisplay/getStepperValue inverse that once flipped `loop` off in Fractal,
and the comment warning about it is still beside the function.

**And a permanent false alarm came off DroneFrac's status line.** `truncated`
means the walk found more material than it took — which, since the loop was
decoupled from `duration`, is the normal case at every iteration from 6 up. So
*"trajectory capped at 12000 points"* had been sitting there in error styling,
describing the module working exactly as intended. A warning that is always on
is not a warning, and it was about to drown the clamp message.

Verified in headless Chrome against both real modules: the row appears, 25
presses give exactly `2.5`, the script line follows, and the clamp reports
itself. Fractal needed `pointerdown` rather than `click` — its stepper handler
differs from DroneFrac's, which is worth knowing before writing the next test.

Left open and written into the register: with `start_at` carrying the variety,
**`iterations` is nearly redundant** — it now only decides how long the string
is, which is to say how far `start_at` may reach. It could become derived and
leave the panel. Kept for now, because removing a control from scripts people
have already saved is not reversible.

---

### M_Fractal gets the same treatment — and the finding that qualifies it

Both L-system modules now share `sharedOpening()` and the fused walk. It
matters more in Fractal, whose segments carry seven fields each rather than
four, and where the old 5 M cap was doing real damage: under the Peano rules it
clamped every setting above 7, so **thirteen of the `iterations` stepper's
sixteen positions did nothing at all**, silently. The cap is 20 M and a time
guard now, which admits 8.

`computeExpansionLength` stopped being load-bearing and would have been dead
code still encoding the assumption the skip had just stopped making, so it
feeds a diagnostic instead: the status line now says how small a window of the
iteration is being heard.

**Then the measurement spoiled the story, which is the useful part.** Counting
*distinct figures* across the stepper's range:

| | Peano (old) | current rules |
|---|---|---|
| M_Fractal, iterations 5–20 | **4** | **3** |
| DroneFrac, iterations 3–8 | **5** | **5** |

So the grammar swap cost DroneFrac nothing and cost Fractal one figure. More
importantly, **`iterations` is not a variety control under either grammar**:
iterations 6 and 8 are byte-identical in both. The curve is self-similar, so
`L(N-1)` lands on a self-similar boundary *by construction* — the skip aims at
precisely the place where the material repeats its own shape. The new rules
fail differently rather than better: their string opens with a run of N
consecutive `F`s, because the DFS descends the leftmost branch N levels
emitting one `F` per level, and after that run the figure depends only on the
**parity** of N. Odd iterations give one piece, even ones its mirror.

`FractalMusic.md` had half of this written down since August — *"even after
skip, the local delta shape of Peano at high iterations mimics low-iteration
structure"*. The parity result is the sharp version of a problem the doc had
already named, which is a reminder that the docs are worth reading before the
code.

What follows is the design conclusion, recorded and not built: the fractal is
**one endless string**, depth only extends it, and the only audible axis is
where you begin. A single `start_at` offset would replace the depth-and-skip
pair with that one honest control. See `PLANNING_REGISTER.md`.

---

## 2026-10-04 — eleven pads, and the one with no upstream

### The synthesised pad, which is the best of them

**`make_synth_pad.js`** generates a drone from arithmetic: 20 oscillators from 9
partials on a 110 Hz root, each partial split into detuned copies and each copy
given its own slow amplitude drift. The author's reason — *"at least then I
understand what's happening"* — and his verdict: **"probably the best yet."**

**It has no upstream.** No recording, no author, no chain to confirm, no deleted
uploader. CC0 by construction and reproducible from one file, which dissolves
the entire provenance problem that opened this directory ten days ago.

Three things the ten sampled pads taught went in from the start:

**It loops with NO seam.** Every frequency and drift rate is rounded to an exact
multiple of `1/duration`, so each completes whole cycles in the file and the end
joins the beginning perfectly. Measured step at the wrap **0.0014** against 0.03
for a hard splice. Three earlier rounds went on loop clicks; synthesis makes
them impossible rather than small.

**Detuning alone would NOT have been enough**, and this is the part the
measurements saved. Two detuned partials BEAT, which moves the amplitude and
barely touches the spectrum — as flux that is nearly nothing, where the pads
worth hearing sit at 0.29–0.43. So each oscillator also drifts in amplitude at
its own rate, and because no two rates coincide the spectral balance keeps
changing. Result: **centroid swing 189 Hz, the highest of any source here.**

**`smooth=0`, and this nearly went wrong in my own code.** The build's
flattening step divides out level variation slower than its window — right for a
recording with a swell to remove, **destructive** for a source whose movement IS
slow level variation. The drift periods are 2.7–14 s; at the usual `smooth=1.0`
every one would have been divided straight out, leaving exactly the static sine
stack the drift exists to avoid. `make_sample_pads.py` now treats `smooth=0` as
skip, with the reason recorded beside it.

### Which treatment adds the most movement — measured

Four pads now come from **one** CC0 guitar chord (Freesound 870087, held with a
freeze pedal), differing only in treatment. Spectral flux inside a 2-second
window:

| treatment | flux | |
|---|---|---|
| none | 0.136 | |
| Logic Ensemble + ChromaVerb | 0.291 | doubled |
| Logic Alchemy, spectral engine | 0.407 | tripled |
| **PaulXStretch** | **0.430** | **most** |
| *vox pad — the author's benchmark for "interesting"* | *0.449* | |
| synthesised from scratch | 0.222 | but highest centroid swing |

**Smearing a sound across time beats modulating it** — and the winner was the
free standalone tool, not the £200 DAW's flagship synth, in a fraction of the
time Alchemy had cost. Worth remembering before reaching for the complicated
instrument.

### Processed sources want LESS transposition, often none

**Three downward shifts had to be undone**: `gtr_ens_Cmaj7` −2400 → −1200,
`paulx_drone` −1200 → 0, and `alchemy_gtr_Cmaj7` needed none from the outset.

The rule, stated because it cost three corrections: **reverb tails, spectral
smear and time-stretching all fill the low and mid range on their own**, so a
processed source arrives already dark and shifting it then buries it. The organ
pads' two-octave drop was no precedent — those are single pipe tones with almost
nothing else in them, which is why they needed help. **Start a processed source
at 0 and move down only if asked.**

### The pulse was interval × source detail, not interval alone

The author put `ch2_cents` back to **2400** — the value that produced the
monotonous high pulse — and on the PaulXStretch sample it is fine. The
arithmetic says why: the boundary jump is still `grain × (rate − 1)` = 1.83 s,
but **in heavily time-stretched material two points 1.83 s apart are nearly
identical**, so there is little discontinuity to hear, and `overlap 0.44`
crossfades 72% of what remains.

So the artefact was never a function of the interval alone — it was the interval
**against a source with internal detail**. A smeared source tolerates a large
interval; a sharper one will not. Better understanding than the original
diagnosis, and it came from the author putting the "broken" setting back.

### Also

- **`gtr_ens_Cmaj7`** — the same chord through Ensemble (LFO1 1.5 Hz, 3 voices)
  and ChromaVerb, both **algorithmic**, so the CC0 holds where Space Designer
  would have broken it.
- **`paulx_drone`** — upstream confirmed as 870087; PaulXStretch contributes no
  audio of its own.
- **Bake and Save wav VERIFIED** at last — a `bd_M_DroneFrac.wav` appeared in the
  author's Downloads. That was the module's one untested path.
- **The default script** was revised four times by ear, ending on the
  PaulXStretch drone with channel 2 an octave and a fourth up at **+4 dB** — so
  the upper voice now leads rather than accompanies.
- Several hours went on Alchemy, much of it on its interface: a **VA oscillator**
  sounding instead of the imported file, modulation switched off making knobs
  inert, and no obvious way to disable an engine. I guessed at its layout
  repeatedly and was wrong more than once; **Logic's own help is the authority
  and I should have said so sooner.** What I can contribute is the measurement
  loop, which is what settled every question that mattered.

---

## 2026-10-03 — eight pads, a monotonous pulse diagnosed, and what the metrics cannot see

### The pulse, which was my bug and is now a control

Reported: "a higher tone that seems to be a steady beat about every 0.5 secs and
unvarying... it seems to alter with the step length". Muting channel 2 confirmed
the source. The mechanism, read out of Tone's `GrainPlayer._tick`:

**A grain's time SLOT is `grainSize`, but its playback rate comes from
`detune`.** At `CH2_CENTS = 2400` the rate is 4, so a 0.45 s grain **reads 1.8 s
of material** while the read position advances only 0.45 s per tick — every
boundary is a **1.35 s jump backwards**, repeating at the grain clock. The jump
is `grainSize × (rate − 1)`.

**Why it sounded MONOTONOUS, which is the diagnostic half.** The grain clock is
`playbackRate / grainSize` — it has nothing to do with the walk. The trajectory
changes each grain's *pitch* and never *when grains fire*. So however much the
music moves, the artefact arrives at a fixed rate: a metronome, not an event.
**Channel 1 has the same mismatch** whenever the walk is far from zero cents —
at `detune_span 22` its ratio ranges 0.29 to 3.5 — and it is inaudible as a
fault precisely because it is irregular, so it reads as texture. Same mechanism,
opposite perception, entirely because of regularity.

I had raised `CH2_CENTS` from 1200 to 2400 when the author said channel 2 was
hard to pick out, without working through what that does to the grain/slot
ratio. **It should have been a control from the start, not a constant I chose.**
Now `%%bd_p_ch2_level` (−60 dB is a true mute, which is what settled it) and
`%%bd_p_ch2_cents`.

**The honest limit:** removing the jump entirely requires
`playbackRate == detuneRatio`, which re-welds pitch to travel speed — the one
thing granular exists to separate. In Tone's implementation you can have
continuous reading or independent travel, not both. The author's chosen fix was
a **fifth (700 cents) with `overlap 0.44`**: the grain then reads 1.5× its slot
rather than 4×, and the crossfade covers most of what remains.

### The masking discovery, which is the better finding

With channel 2 muted the author noticed "the lower register is playing higher
more frequently than before". Not imagination: **at `detune_span 22` channel 1
alone roams −2100 to +2200 cents, about 3.6 octaves**, and channel 2 at a
constant two octaves above the top of that had been masking its upper
excursions. Nothing in channel 1 changed; what changed is what was covering it.
He had been hearing a 3.6-octave walk through a two-octave mask. `detune_span`
is now 10.

### What the metrics cannot see

Spectral flux inside a 2-second window: the vox pad, which the author found
*more interesting musically*, measures **0.449**. The J8 pad, which he found
dull, measures **0.449**. Identical. Their centroid swings differ by four
points. **Every number available here measures suitability; none measures
interest.** That is the same wall as the loop-length finding and it is now
recorded twice.

### Two more pads, both from one guitar chord

**`gtr_pad_Cmaj7`** — Freesound 870087, LAPS-Catalog, CC0. A chord held with a
**freeze pedal**, which is exactly why it works: no pick attack, no decay, **0
of 458 windows** transient, flat to 2.8 dB across all 9.17 s. *A plain strummed
chord would have been the worst possible granular source*, one transient per
loop pass, and the pedal is what makes it the best. At −2400 it is the lowest of
the eight: **51.4% below C2, centroid 173 Hz**.

**`alchemy_gtr_Cmaj7`** — the same file through **Logic's Alchemy** on its
spectral engine, 78 s of one held note. **It needed NO transposition**, unlike
every other Freesound pad: Alchemy had already dropped the centroid from 553 Hz
to **204 Hz**, more than the two octaves the others wanted, and shifting again
would have landed it near 51 Hz. Measured before building, which is the only
reason it was not ruined. Low by centroid but with almost no deep bass — 2.1%
below C2 against 51.4% for the untreated pad from the same source, so the two
are **different instruments rather than versions**.

### The licence question for designer tools

**Processing adds nothing licensable; content does.** CC0 material can go
through any tool and the result stay CC0, provided the tool contributes
*processing* rather than *audio*. The line in Logic:

- **safe** — ChromaVerb, Ensemble, Modulation Delay, EQ, filters, Flex,
  Ringshifter, and **Alchemy resynthesising an imported file**
- **not safe** — **Space Designer** (convolution; its presets are recordings of
  real spaces), **Alchemy factory sources**, all Apple Loops, all sampled
  instruments

**Alchemy's Default preset is not a contribution.** An initialisation patch
supplies *settings* — filter type, envelope times — and parameter values are not
copyrightable audio. `cutoff = 12000` is a number, not a recording. Default
loads no sources, so everything audible came from the imported file. Chain
confirmed, entry marked CC0.

Precedent worth keeping: **voxlab** made Freesound 625157 by running a vocal
through HALion, Acustica Ultramarine and MTurboEQ, and released it CC0. Correct,
and the same reasoning.

### A format-agnostic reader

`make_sample_pads.py` parsed 24-bit integer WAV by hand until a **Float32** file
arrived. Python's `wave` cannot read format 3 — **nor WAVE_FORMAT_EXTENSIBLE
(0xFFFE), which is what ffmpeg emits for any depth above 16 bits**, so
converting to 24-bit first does not help either. `read_any()` now decodes to
**raw 32-bit PCM on a pipe** and skips headers entirely, with ffprobe supplying
rate and channels. FLAC, AIFF, 16-bit, float and mp3 all work without a parser
each.

### Also

- **`bd_ui_config` gains `hostScriptPanel`** — a host that shows the script with
  its own copy control can say so, and the module hides its Copy Script button.
  **A flag of its own rather than reading `hostChrome`**, which asserts something
  about layout reserve: `controls-hidden` was carrying two meanings until it was
  split on 2026-09-30, and overloading a second flag the same way would be the
  same mistake twice. Three flags now, each asserting one thing.
- **The ButterflyDreaming link moved to the foot of all five standalone pages**,
  after the paragraph saying what ButterflyDreaming is — so a page ends by naming
  the thing and then pointing at it. The music pages needed their BD paragraph
  moved last as well. Dead `header a` and `.spacer` rules removed with it.
- **Bake and Save wav are VERIFIED** — a `bd_M_DroneFrac.wav` turned up in the
  author's Downloads. That was the last untested path in the module.
- **An output stage** reached the module the day before and is unchanged:
  `volume` / `bass` / `treble` / `balance`, all `_p_`.

---

## 2026-10-02/03 — bd_M_DroneFrac: a granular drone, and a licence that could not be kept

A fifth media module, **`bd_M_DroneFrac`** — `M_DroneFrac/`, served at
`/bd_M_DroneFrac/`, Cluster **Drone** under Music, content node
`bd_M_DroneFrac_001`. Published standalone at
[/DroneFrac/](https://wrcstewart.github.io/ButterflyDreaming-Standalone-DroneFrac/).

**What it is.** A sustained sample never stops sounding; it is chopped into
grains and an L-system walk steers them — the walk's height sets their pitch,
the length of its horizontal runs sets their size. **Two independent
destinations from one walk**, which is the reason it exists: `bd_M_Fractal`
walks the same kind of turtle but funnels everything through an ABC score, where
duration and pitch arrive welded together. There is no notation here to collapse
them. A second channel reads the same walk at an offset two octaves up, so at
any moment you hear two places in one walk — a chord the grammar builds from
itself. Export is **.wav only**: no interchange format for a granular patch
exists, and MIDI carries notes, of which this has none.

**No LFOs, and that is a finding not an omission.** `GrainPlayer`'s `detune`,
`grainSize`, `overlap` and `playbackRate` are **plain numbers in Tone 14, not
Signals** — the docs read as though you can connect to them and the source says
otherwise. They are read when a grain FIRES, so the effective modulation rate is
`1/grainSize`, five a second at the default. The trajectory is therefore
SCHEDULED rather than connected, and for drone-speed movement five steps a
second is far finer than the ear resolves. The author's question — "why do we
need the LFOs, is it because the drone will sound stepped?" — was the right one:
they were a carry-over from a synth design and were dropped.

### The licence incident, which is the part worth remembering

Two pads came from **Sample Focus**. Its Standard Licence grants a royalty-free
right to use a sound *"as part of a new creative work"* but prohibits making it
available *"in a complete, archived, downloadable, or readily extractable
format"*, prohibits redistribution as part of a sample pack, and is
**non-transferable**.

Serving the file from BD is exactly that. **Verified publicly downloadable** at
`graph.virtualfictions.uk/bd_M_DroneFrac/sources/...`, HTTP 200, full file,
through the live Cloudflare tunnel. Moved out of the served tree immediately —
the repo root is `express.static`'d as well as the module route, so there is no
safe folder inside the checkout; they now live at `~/bd_private_samples/`.

**And BD publishes CC0, which cannot be claimed over someone else's work.** That
is the more serious half: a false licence statement invites downstream users to
redistribute in reliance on it. Nothing ever reached GitHub.

**"Royalty-free" is about ROYALTIES.** It says nothing about whether you may
pass the file on. The question to ask a sample library is whether the SAMPLE may
be redistributed, not whether music made from it may be — and that is now the
first item on the candidate checklist in `M_DroneFrac/sources/SOURCES.md`.

### Six CC0 pads, all rebuildable

Three from the [Versilian library](https://github.com/sgossner/VCSL) (CC0, and
the Renaissance Organ carries an explicit redistribution grant in its own
`Info.txt`), three from Freesound — two by **voxlab**, one from a deleted
account which is flagged in `SOURCES.md` as the lowest-confidence entry because
its description says *"royalty free collection"*, the exact phrase that caused
the above. `make_organ_pads.sh` and `make_sample_pads.py` ship with the module:
**a derived work nobody can rebuild is one whose licence cannot be checked.**

**The registration matters more than the octave.** Dropping the organ pads'
nominal octave twice barely changed what was heard. Measured on one note, share
of energy at or below C2: **Full 10.9%, 8′ 46.3%, 4′ 2.9%** — "Full" is a
mixture with upper ranks built in, so most of its energy lives above its nominal
pitch and moving the fundamental moves little. Also discovered: **VCSL labels
its files an octave low** (the file called `C1` sounds 65.4 Hz, which is C2).

**Loop length is a musical choice, not a technical one.** The author noticed
that the vox pad cut from 2.5 s was "more interesting musically" than the J8 cut
from 16 s — the opposite of what the measurements predicted, the J8 being much
the steadier source. The reason is repetition: a 5 s loop recurs seven times in
a 36 s pad and each time the detuned voices stand in a different relation, which
the ear follows as theme and variation. A 64 s loop is longer than the pad, so
it is heard once and never recurs. **The seam-free long loop, which cost three
rounds to arrive at, is musically the weakest of the six. Steadiness measures
suitability, not interest** — and every candidate had been screened on
steadiness alone.

### An output stage

`%%bd_p_volume` (−40..+6 dB), `%%bd_p_bass` and `%%bd_p_treble` (±12 dB, shelves
at 250 Hz and 3 kHz), `%%bd_p_balance` (−1..+1). All `_p_` marked and therefore
**written into the script**, which is the point: a drone is played *against*
something — the author was running one under the Tao Te Ching — and a balance
you cannot write down has to be found again every time.

Order is `reverb → EQ → pan → volume → limiter → out`: EQ before the limiter so
a boost is caught rather than clipped, volume after the EQ so the fader means
what it says, limiter last because it is all that stands between grain summing
and a clipped output. Bake renders the same four, and the spectrum taps after
the stage.

### Four faults of my own, each instructive

**The crossfade that cost 16 dB.** A 0.6 s self-overlap crossfade, added to cure
a loop click, left only the overlap window with both voices present — so each
pad was loud for 0.6 s and 16 dB quieter for 3.7 s, repeating. It went unnoticed
because **the seam was measured and the envelope was not**. A fix aimed at one
property must be checked against the others. Removed; 5 ms fades to zero at both
ends do the job, because a step at the wrap becomes impossible rather than
unlikely (998 → 8 of 32768).

**And that crossfade WAS the reported symptom.** "Higher frequencies come in
briefly every few seconds and pop" was those loud 0.6 s windows, not a click at
all. I diagnosed a splice and treated something else.

**A ratio against a moving baseline will lie to you.** High-band energy
*relative to the median* reported the crossfade as 15 dB worse when it was 8 dB
better — smoothing the signal moved the median too.

**Answering BD's poll loops.** `BD_REQUEST_UPDATE` went into the new wrapper's
`RELAY_DOWN`; the three older wrappers omit it deliberately. BD polls, the
module announces, BD rewrites the card, the card is pushed back — observed in
the server log cycling 540 → 544 → 542 → 540 chars several times a second. A
module announces on a USER ACTION, which cannot loop.

### Two cache lessons, learned twice

**A canary certifies the file it lives in, and nothing else.** Two rounds were
lost to a fresh page serving stale audio: the canary said current, the sound
said otherwise, so the natural conclusion was that the edit had failed. Sample
URLs now carry a **content hash** from the manifest (`?v=<sha>`), which also
matters for the published copy behind a CDN — the same lesson `AV/kolam.html`
already encoded for its renderer and which I had not applied to assets.

**A browser cannot read a directory.** The sample dropdown is fed by
`sources/manifest.json`, generated by `make_manifest.py`. A manifest rather than
a server endpoint because an endpoint works in BD and fails on GitHub Pages.

### Also

- **`CLUSTER_REL` is what makes a content node reachable.** The new gateway had
  its three edges right and showed nothing under it; `bd_M_Fractal_001` carries
  a `CLUSTER_REL` to its cluster and the new node had none. I had compared the
  gateways and never the content nodes.
- **`<select>` cannot wear the label font.** iOS Safari zooms the page when a
  form control under 16px takes focus, and in an iframe that zoom is
  unrecoverable — so the sample selector sits under the spectrum rather than in
  the 136px stepper column, but is `%%bd_p_sample` marked so the script still
  governs it.
- **A canvas sizing itself from its own rect inside a flex container is a
  feedback loop.** `drawSpectrum` sets `canvas.width/height`, which are the
  element's intrinsic size, so with `flex-basis: auto` it asked to be
  devicePixelRatio times taller every frame — and `.panel`'s inherited
  `flex-wrap: wrap` then moved the selector into a second column where
  `overflow: hidden` erased it. Fixed with `flex: 1 1 0` and `nowrap`.
- **`.panel button` outranks `.step-btn`.** (0,1,1) against (0,1,0), so the
  generic rule won on min-width, border, background, colour and font-size
  alike — the stepper buttons never had their intended styling, and three
  attempts to narrow them changed nothing on screen. Fixed by excluding them
  from the generic rule rather than fighting it.

### Speech: slower again

`SPEAK_LENGTH_SCALE` × 1.10 (effective rate 0.700 → **0.636**) and
`SPEAK_GAP_MS` 420 → **504**, both by ear after "it sounds a little rushed".
Two separate levers — the scale slows the delivery of words, the gap lengthens
the silence between sentences — and the comment beside `SPEAK_GAP_MS` already
predicted the coupling. `SPEAK_VERSE_SCALE` is derived, so verse stays 8% slower
and both move together. **`SPEAK_LINE_GAP_MS` left at 180 on purpose:** the
report was about sentences, and the value exists to make a line turn audibly
shorter than a full stop — 180:504 states that more clearly than 180:420.

---

## 2026-09-30 — MODULES learns about the new repos, and a canary that was owed

`MODULES` in `viewer.js` gains a **`page`** field naming each module's home
among the four new `ButterflyDreaming-Standalone-*` repos, and `bd_V_Kolam3D`
gets its first entry of any kind.

**`page` is not a second name for `standalone`, and the tempting tidy-up is a
silent data loss.** `standalone` is a *deep-link target*: `buildExternalWebsiteUrl`
appends `?data=<base64>` or a JSP form, and the page at the other end decodes it
and renders the script it was sent. The three older repos still do that and are
**still live** (verified 200). The four new pages read **nothing** from the URL —
deep linking was dropped on purpose, its apparatus being the reason the old ones
were frozen. Point `standalone` at a `page` and the link still opens, the module
still draws, and the user's script is quietly replaced by the page's default,
with nothing anywhere reporting it. The comment in the table now says this at
length.

Kolam3D still has no `standalone`, so its external link still goes to the 2D
player and still comes back flat. The warning now also names the page that
renders it properly. **Left as an open decision, deliberately:** whether that
button should instead send a 3D script to the right renderer showing the *wrong*
figure. Both are lossy, so nothing changed quietly.

### The canary was owed for a commit before this one

`8ae5581` gave both music modules the no-host-chrome mode and rotated nothing,
on the stated belief that media modules have no canary host. **The comment
beside `#copy-link-btn` says the opposite in its own words** — the border
rotates for any file BD serves, "including the media modules … which have no
canary host of their own". The right reading is *the module has no canary of its
own, so BD's stands in for it*; the wrong one is *no rotation needed*. The AV's
`?v=` bump was missed in the same breath and has been applied (v25 → v26, AV
canary green → blue).

So this rotation covers two commits: BD **red → green**, `viewer.js?v=835`,
`style.css?v=481`.

### Still undeclared

The four standalone repos are served from GitHub Pages behind a CDN and **none
of them has a canary**, which is exactly the case the 2026-09-19 rule was
written for. Flagged, not built — it puts a visible mark on pages that may be
shown to people. The obvious host in each is the **Copy script** button border.

---

## 2026-09-30 — four standalones, and hostChrome splits off controls-hidden

Each of the four media modules now has its own repository and its own page: a
module, its script in a box beside it, a **Copy script** button, and a link back
to butterflydreaming.org. No build step, no bundler, no server.

| module | repo | page |
|---|---|---|
| Kolam3D | `ButterflyDreaming-Standalone-Kolam3D` | [/Kolam3D/](https://wrcstewart.github.io/ButterflyDreaming-Standalone-Kolam3D/) |
| Kolam | `ButterflyDreaming-Standalone-Kolam` | [/Kolam/](https://wrcstewart.github.io/ButterflyDreaming-Standalone-Kolam/) |
| Fractal | `ButterflyDreaming-Standalone-Fractal` | [/Fractal/](https://wrcstewart.github.io/ButterflyDreaming-Standalone-Fractal/) |
| ABC | `ButterflyDreaming-Standalone-ABC` | [/ABC/](https://wrcstewart.github.io/ButterflyDreaming-Standalone-ABC/) |

Defaults are the corpus nodes themselves — `bd_V_Kolam_001`, `bd_M_Fractal_001`,
`bd_M_ABC_001` — fetched live from Memgraph when the pages were generated, so
each opens on a figure or a piece that exists in BD rather than on an invented
one.

**Deep links are deliberately gone.** The earlier standalones packed the whole
script into a URL, which cost compression, a wire table of abbreviated keys and a
length ceiling to measure against — a great deal of apparatus standing between a
reader and how a module actually works, and the reason this was put off. Copy the
script; where it goes after that is the reader's business.

### hostChrome, split out of controls-hidden

A module reserves layout for furniture **only BD draws**. The Kolam modules keep
88px to the left and 52px below for the arrows and the Extension strip; the two
music modules hold a grid area for each of their two dock slots. A host that
stamps nothing into that reserve was getting it as lost picture — on a 430x335
wrapper the Kolam square fell to 283, and the music panel gave a third of its top
row and a third of its bottom to two empty dashed boxes.

`controls-hidden` could not say this. It means *the host supplies the stepper
column*, which is a different claim, and the two come apart exactly here: a
**viewer** wants the chrome released AND the controls gone; a **standalone**
wants the chrome released and the steppers KEPT. So `hostChrome` is its own flag
in `bd_ui_config`, defaulting to **true** — a host that says nothing keeps BD's
behaviour, and nothing already working changed. `hideControls` implies it.

Released, the music layout also lets the stepper column run full height (it is a
12-row scroller that wanted it) and gives the output panel the width the ext slot
was holding.

### What generating three pages from one caught

The three were spliced from the Kolam3D template, and the splice carried facts
that were true only of their origin: *88px to its left and 52px below* (the music
modules have no such gutters — they have dock slots), *the drift timer ticks
several times a second* (nothing in a music module drives one), *the module is
square and sizes itself to its iframe* (a music panel is not square and cannot
shrink with the width — the transport, the output panel and the stepper column
all need room whatever the phone is), *fetches three.js from a CDN* (Kolam fetches
lindenmayer.js; the music modules fetch Tone.js and abcjs), and a script-format
example naming `bd_V_Kolam3D` in all four READMEs. **A comment is a claim, and
copying a file copies its claims to somewhere they may not hold.** Each was
corrected against the module rather than reworded around.

### The Kolam README got the measurement

A kolam is a **closed looped figure on a lattice of dots**, and neither property
comes from the rewriting rule — both come from the angle, and most angles give
neither. Measured on the default rule: 45° and 90° close exactly (end-to-start
gap 0.0000) at every depth tried and for axioms of 3, 4, 6, 8 and 12 `F`s, so
closure is a property of the rule and not of how far it is grown. A **lattice**
is the separate condition that `360 ÷ angle` be a whole number — 4 headings at
90°, but 82 at 68°, where the weave is gone. 60° and 72° sit on a lattice and
stay open. That is why `angle_minutes` matters: a sixtieth of a degree opens a
closed figure, and the drift is how you watch a kolam come apart and reassemble.

---

## 2026-09-30 — verse gets its line-end pause

Reported: the Tao Te Ching, Zhuangzi and Grimm's read well; Hardy and Whitman do
not. The diagnosis was right — **a line break invokes a short pause when a person
reads verse, and here it produced nothing.** espeak turns `,` and `.` into pause
*phonemes*, which is why prose works; a newline is only whitespace.

**The mechanism already existed.** `SPEAK_GAP_MS = 420` is an explicit gap
between utterances, so a verse line only had to *become* an utterance — with a
shorter gap than a sentence gets. `splitUtterances` now splits verse at line ends
as well as sentence ends and returns `{ text, gap }`, where **the gap follows the
punctuation the fragment ends with**: `. ! ?` gets the full 420ms, anything else
— a comma, a colon, a verse line with no punctuation — gets 180ms. That improves
prose too: an over-long sentence broken at the 400-character cap used to take a
full stop's pause mid-clause.

**The detector, and where the author's proposal had to be corrected.** The
suggestion was capitalised line starts, the traditional convention. MEASURED
across the corpus first, and it is not sufficient:

| | capitalised | mean line |
|---|---|---|
| Thomas Hardy | 100% | 38 |
| Leaves of Grass | 100% | 59 |
| **Poems of Du Fu** | **33%** | 42 |

Du Fu is a modern translation that does not capitalise every line, so the capital
rule alone would have missed two thirds of its line breaks — and it is poetry the
pause is wanted in. Whitman's long lines defeat a length rule just as squarely.
**Together they cover each other's blind spot**, which is why both are in
`looksLikeVerse` rather than one.

The ceiling matters as much as either test: the thing to exclude is hard-wrapped
**prose**, which sits near a fixed width and breaks mid-sentence in lower case. A
mean below 70 rules it out whatever its capitals do, and keeps the module
gateways (mean ~400) out with it.

Checked against every node: **0 of 167 prose nodes read as verse**; Hardy 14 of
19, Whitman 10 of 12, Du Fu 4 of 6 — the misses in each being exactly the
section-title and gateway nodes, which are single-line and carry no line break to
pause at. One false positive was closed on the evidence: a module *script* is a
stack of short lines and read as verse on every measure, so `%%bd_` is never
verse.

**Verse is also read more slowly** — 15% at first, reduced to **8%** by ear the
same day — which is what the author asked for and
what the detector now makes possible. The scale rides with each queued utterance
rather than sitting in a global, so a second passage queued behind the first
keeps its own pace.

**It threw on the first poem**, and the way I missed it is the part worth
keeping. Changing the queue from strings to `{ text, gap, scale }` left **four**
places still calling `next.slice(...)` — the two console warnings, the stalled
handler and the catch. Three of them are on error paths, so they would have sat
there silently until something else went wrong.

I had run a check for exactly this and it reported clean, because the filter
excluded any line containing `next.` — which is every line containing
`next.slice(`. **A check whose filter excludes the failing pattern proves
nothing.** The second pass listed every use of the identifier and classified each
one, which found all four immediately.

**And a line ending in a dash lost its pause — `\s` includes `\n`.** The
normaliser that turns spaced hyphens into em-dashes used `/\s+[-–—]\s+/`, so a
line ending " —\n" matched and was replaced with " — ": **the line break was
destroyed before `splitUtterances` ever saw it**, and the two lines were spoken
as one. Four lines in Du Fu, all of them. Fixed by matching horizontal
whitespace only.

MEASURED before changing it: the old pattern matched 111 times across the
corpus, the new one 107 — the difference being exactly those four, every one
already an em-dash and so needing no conversion. Nothing is lost. A plain hyphen
at a line end would be, and the corpus holds none.

**That is the second verification hole in this one feature**, and the pair make
a rule. The first filtered out the very lines that were wrong. This one tested
`splitUtterances` on the RAW node text, bypassing the normaliser that runs
before it in the real path — so the check passed on input the code never
receives. **Test the path, not a stage of it.** The end-to-end harness now runs
`speechTextFrom → looksLikeVerse → splitUtterances` as `speak()` does.

Known exception, accepted: verse that is both long-lined *and* uncapitalised —
e e cummings, much modern free verse — reads as prose. One rule cannot have
everything, and being wrong towards prose is the quieter failure.

---

## 2026-09-30 — Hardy loses its stanza labels, and Speak gets its own pill

**All 14 `Stanza n` lines removed from the Thomas Hardy poems.** They are
apparatus, not poem: the chunking already *is* the stanza division, so the label
restated in words what the structure says, and it was the first thing a reader
met on every card. It matters more since 09-29, because **Browse shows the
node's prose** — and a stanza label is exactly the sort of line that reads as
content when it is really scaffolding. Written up in
`hardy_stanza_labels_2026-09-30.md`, including the one judgement call: seq 16 of
"Your Last Drive" carried `Stanzas 3 and 4`, which was not the named form and
was removed anyway, because one orphan label would be stranger than all of them.

**Speak became its own pill**, after two attempts that are worth the note.

A `margin-left` did nothing visible, and the reason was the useful part:
`#view-mode-toggle` **was** the gold pill, and Speak sat inside it — so moving it
along just made the block wider. There was nothing for a gap to appear in.

So `#view-mode-toggle` is now a bare positioned ROW holding two pills: the
Browse/Create pair, and Speak. Everything that *placed* the control stayed;
everything that *painted* it moved onto the pills. The radios are still
descendants, so every existing selector still matches.

Then the two pills were not the same height — the radio pill's inner `<label>`s
each add 2px of vertical padding for their tap zone, while `#speak-control` IS
the label and takes the pill's padding instead. Fixed with `align-items:
stretch` on the row rather than a height on either pill, so they match by
construction rather than by a number that would drift the next time either one's
padding changed.

And a specificity trap caught on the way: `#view-mode-toggle label` is 0,1,1
against `#speak-control`'s 0,1,0, so the label rule's padding would have won and
the Speak pill would have sat visibly tighter than its neighbour. The pill rules
are scoped through the row for that reason, not for tidiness.

---

## 2026-09-30 — the card follows the mode

Two faults reported, which look unrelated and are the same one:

- **Fractal and ABC in Create showed only the fallback name**, not the script.
- **Kolam in Browse kept the script**, instead of reverting to the name.

**The card's CONTENT depends on the mode — Browse shows the prose, Create shows
the whole script — but the card is built at NAVIGATION time.** Changing the mode
changed the layout and left whatever was already on screen.

**And Kolam "working" in Create was an accident.** The only thing that had ever
put a script into that card was the module's own echo — `autoWrite`, once the
module was up and announcing. A music module has no reason to echo anything
back, so Fractal and ABC never got one; and an echo that *stops* does not undo
what it wrote, which is why Browse kept the script. One missing rebuild, wearing
two faces.

`applyView` now rewrites the card from the NODE at the end of both branches,
**only when the mode actually changed** — not on a layout change, which would
rewrite a card the module is about to echo into, and not on every apply, or a
drift would fight it five times a second.

**It threw on the first press, and the reason is worth keeping.** There are
**two functions called `setCardText`** in this file — one in `setupInteractions`
taking a **card**, one in `init` taking a **body** — and from inside `init` the
second wins. So a card object went where a DOM element was expected.

But neither was right anyway. **A chunk card's body is BUILT** — `.chunk-text`
divs, with `.chunk-text--center` for `%%bd_center` — and `readChunkBody` reads it
back by querying exactly those classes. Writing plain text into it would have
left the reader with nothing to read, which is the same fault in a new place:
Sv flattening `%%bd_center`, and the Down button welding the hint onto `%%bd_]`.

So the builder is factored out as **`renderChunkBody`, placed directly beside its
inverse `readChunkBody` at module scope**, and both the original card builder and
the mode refresh call it. A renderer whose inverse lives somewhere else is how
this keeps happening.

Three guards worth keeping: `setCardText` calls `updateSendBtn`, which can reach
`setModuleLayout` and come back, so there is a re-entry flag (and by then
`lastAppliedMode` already matches, so the recursion cannot start anyway); and if
the chunk count ever differed between modes the refresh **bails**, because
adding or removing cards is `advanceOrNavigate`'s job and leaving `readingState`
describing a card stack that is not on screen would be worse than not
refreshing. `%%bd_chunk` is retired and in zero nodes, so it is one chunk today.

---

## 2026-09-29 — View and Device move into the Jump Bar

**The bar with Local, Remote and Green in it is now called the Jump Bar (JB)**,
because every control in it takes you somewhere. Its id is still
`#bd-toppanel`, which is misleading — it sits at the top of the CANVAS but below
both reading panes — and the rename is filed under TIDY UPS LATER with the other
mechanical one.

**View and Device moved there**, right-aligned, from `#bd-invite-panel-viewer`.
They had to: Browse no longer raises the module, so the panel that carried them
— docked into the 220px band beside the iframe — is not on screen when you need
them. And they belong with the others: Local is me, Remote is them, Green is
where I followed them to, and these two are another screen, beside BD or on a
different device.

Right-aligned by `margin-left: auto` on a **wrapper** rather than on the first
button, because `#av-sync-note` is `hidden` most of the time and a margin on a
hidden element aligns nothing.

Shown on `body.module-node`, set from the same test that decides a module
exists, so the button cannot appear for a node it would do nothing on — and in
**both** modes, since Browse needs it to reach the work at all and Create still
needs it to reach another device.

`#jump-to-ext-btn` carried `width: 50px` and `white-space: normal` from its old
home in a narrow panel, where a wrapped two-line label was right; in a row it
sizes to its text and stays on one line.

**The panel is emptied, not deleted** — hidden in CSS, with its two captions
left, so `positionExtendPanel` and the modules' dock-slot machinery still find
what they were written against. `positionExtendPanel` now bails on a hidden
panel rather than measuring and moving nothing several times a frame during a
drift.

**One consequence to look at:** those dock slots in the music modules now
receive nothing. Visible in Fractal and ABC, and worth deciding whether the
slots still earn their place in those layouts.

Also filed under **TIDY UPS LATER**: `#bd-toppanel` → `#bd-jumpbar`, and the
identifiers that say "merge" but mean "route" — `clear-merge-btn`,
`clearMergedView`, `mergedRemoteIds`, `applyMergedView`, all leftovers from a
wholesale-merge design that was scaled back and never shipped. Those names led
me to describe the system as merging partners' graphs, which it does not: a
shared node is only SIGNALLED when it is already in your own view.

---

## 2026-09-29 — Browse is text, Create is media

Step 2 of the mode work, and it went a different way than planned for a better
reason. The plan had Browse playing the module *bare*. The author's argument
against it: **Browse eventually shows a COLLAGE, not one work**, and a module
inline competes for exactly the room a collage needs. Every earlier option
quietly assumed Browse displays one node at a time, and that assumption expires.

So Browse does not raise the module at all. It stays text and offers **View**,
which reaches the work through the viewer that already exists. Which also, in
the author's words, **keeps BD itself pure text in Browse** — worth more for
comprehensibility than immediacy is.

**The rule that came out of it is bigger than module nodes.** Browse shows the
node's **prose** — everything outside the `%%bd_` directives — for **every**
node; Create shows the whole script. "BD is pure text in Browse" is then true by
construction rather than by special-casing modules.

Chosen over *generating* a description from the script, which was the earlier
idea and the author's correction is the better one: authored prose says what a
piece **is** rather than enumerating its parameters, and it needs no describer
kept in step with the directives — which would have been a second vocabulary for
the same facts. A node that is nothing but directives falls back to its **name**.

**It also largely dissolves §4 of the collage plan**, which had been parked. It
stops mattering where a directive lives, because Browse never shows one. What
remains of that section is a genuinely different question — whether a text
node's *content* should feed a module — and it is no longer entangled with this.

**THE STRIP HAS NO INVERSE, and that is the whole danger.** You cannot rebuild
`%%bd_score` from prose, so anything that writes a Browse card back to a node
destroys the script. That is the Sv bug exactly — *"a renderer needs its INVERSE
beside it"* — and the Down button repeated it by flattening a built card. Both
live writers were checked: `autoWrite`'s redraw is already guarded by
`player-active` (the 09-22 fix, for the same reason), and **`Sv` now refuses
outside Create**, because it is gated on the curation code rather than the mode
and a curator could have reached it from Browse.

The strip handles the block form (`%%bd_score [ … %%bd_]`), not just single
lines, or the axiom and rules would have been left on screen. Run against the
corpus: of the six nodes carrying directives, the one with prose keeps it intact
and the five pure-directive module nodes empty to their fallback.

Also: the auto-switch is gone — a tap on a module node no longer changes your
mode — and the mode you pressed View *from* is restored on the way back, because
`armFreshOpen` clears `lastAutoPlayerNodeId` so a return counts as a fresh
landing and would otherwise raise the module in Create.

**And one thing this broke, found on the first test: View opened an empty
viewer.** The log named it in a line — `[View] reading from: … len=14
module=NONE`, the card holding the 14-character fallback name — and then no
`av_push` at all.

A viewer is fed by `pushScriptToAV`, which until today was only ever reached
from `autoWrite` — that is, **from the module announcing**. Invisible while View
could only be pressed in Player, where a module was always loaded and announcing
and `avLastPushed` was permanently warm. Pressed from Browse there is no module
loaded, nothing announces, nothing pushes: the viewer connected, asked
`av_hello`, and `answerAVStateRequest` found `avLastPushed || avLastState` both
null. A viewer with no script draws nothing.

**The dependency was implicit, which is why moving View exposed it.** Now the
View press seeds the script itself, from `payload.script` — already the right
text, because `buildExternalWebsiteUrl` falls back to the NODE when the card
carries no module, which in Browse it never does. `pushToAV` sets `avLastPushed`
before it looks at the socket, so the seed survives the viewer not having
connected yet and the `av_hello` answer carries it.

**Two things outstanding.** The five module nodes now show only their name and
each wants a line of prose — a small task, and a good one, since it forces "what
is this piece?". And the View button is exposed but still positioned for the
player layout's right-hand band, so in Browse it sits over the graph's edge; its
agreed home is the Local/Remote row, which becomes *where things go* — Local is
me, Remote is them, View is another screen.

---

## 2026-09-29 — three view modes become two

**Browse | Create.** Nodes becomes Browse; Player and Edit become Create. Done
**for the collage**, in the author's words — *"iteration towards a user
comprehensible create a Collage structure"* — because three modes, two of which
differ only in whether two buttons are visible, cannot be explained to someone
who did not build the system.

**Player was never a mode. It was a LAYOUT.** That is the whole change. Whether
the module shows is decided by the **node**, and rides underneath whichever mode
is selected. You never "leave Player" — you navigate away from a module node.
Which is the fault this was written against: the 09-22 card overwrite happened
because leaving Player *hid* the module without unloading it and the echo did
not know which mode it was in. With no leaving, there is nothing to be wrong
about. The auto-transition changes character with it — it is a **layout
consequence** now, not a mode change.

**`edit-active` had to become orthogonal to `player-active`, and this could not
be deferred.** `setViewMode` said so in its own comment: *"'nodes' or 'edit' —
both keep cy visible + hide iframe"*, while `player` hides `cy`. **The two modes
being merged were the two with opposite layouts**, and the two body classes were
mutually exclusive by construction. A straight rename would have left a module
node with no route to the compose controls, since the Edit radio was the only
one. Now Create sets its furniture whichever layout the node chose.

**Two traps, one of which the codebase had already documented.**

`updateSendBtn` — which decides whether a module is in play — **is not inside
`init()`**, and the `bd:force-nodes-mode` listener exists solely to bridge the
two scopes, saying so in its own comment. Declaring the new state inside `init()`
would have been a `ReferenceError` from there and a TDZ error from anything in
`init()` running earlier. So the state and both setters live at **module scope**,
and `applyView` — which touches `cyEl`, `visualIframe`, `loadModuleForNode` —
stays in `init()`, reached through one event.

And `applyView` now runs on a plain mode toggle, so the player **entry** actions
(the helper card, `loadModuleForNode`) are guarded to the transition. Without
that, switching Browse ↔ Create while on a module node would have reloaded and
flashed the module for no reason.

**Legacy names are mapped, not renamed at every site** — `'nodes'`, `'player'`
and `'edit'` still arrive from deep links and half a dozen callers, so the change
cannot break a path by missing one. Verified by driving the state machine in
isolation: eleven transitions, all correct, including the two that matter —
**Back from a module node keeps you in Create**, and switching mode while on a
module node keeps the module on screen.

**One thing needs eyes, and it is the new state:** Create *and* the module layout
means both body classes are set at once, which never happened before. How the
compose controls sit over the module needs looking at. If it is wrong, one line
suppresses them there.

**Revised within the hour, on the author's testing.** The first cut made mode and
layout fully independent. That reads well and left a hole: on a module node,
pressing Browse kept the module on screen, so the radio stopped being the way
back to the graph that it has always been, and the only escape was `#back-btn` —
step 3 arriving uninvited. The author spotted it from the other direction,
asking whether a module node should not put you in Create, since that is where
the steppers are going to live. Both point the same way.

So **Browse is the graph, always** — selecting it clears the module layout — and
**landing on a module node switches the mode to Create**, not just the layout.
Until Browse can show a module bare (step 2), a module on screen means the
module's own steppers are on screen, and that is Create's surface. The label is
honest now rather than after step 2.

The invariant that falls out is checkable and checked: **`browse` + module layout
is unreachable by any route**, across every alias and every path.

At step 2 this inverts — Browse gains the bare module, the radio stops being an
escape, and the back button becomes the way out. Which is exactly why step 3 is
scheduled after step 2.

Next, in order: Browse plays the module with `hideControls` (the layout problem),
then `Local` as a back button. §3 of the collage plan carries both.

---

## 2026-09-29 — opacity on both Kolams, in hundredths

**`%%bd_p_opacity` on the flat module too.** It was added to the 3D one first,
where eight overlapping copies of a folded curve make the figure mostly its own
occlusion; on a 2D canvas it is a gentler effect but the same control, and
having the same script read the same in both modules is worth more than the
asymmetry was.

Applied as `globalAlpha` **on the offscreen context only** — the one the path is
drawn to. That gives both kinds of blending at once: strokes overlapping *within*
the figure blend, and the translucent bitmap stamped N times by `applySymmetry`
blends *across* the copies. Which is what the 3D module's material opacity does,
so the two agree. The main context is deliberately untouched, because it carries
the background fill and the border, which must stay opaque — and it already
drives `globalAlpha` itself for that border.

**Both step in hundredths now**, 0.05 → 0.01. Verified against each module's own
`stepControl`: exactly 100 presses from 1 to 0 and 100 back, **no float tails and
no readout over three characters** — the leading zero is dropped, so `.99`, `.5`,
`1`. A held button crosses the range in 7.6s, because the hold-repeat rate is
derived from the range rather than set per control, so a hundredfold finer grain
needed no tuning at all.

Marked in both stored Kolam nodes, because they already carry marks and RULE 2
would otherwise have given the new control no row.

**And a pre-existing mismatch surfaced while checking that.** `%%bd_p_weight` sat
at the end of both scripts while the column has it between `colour_speed` and
`saturation`. Moved. All three Kolam nodes now read exactly as their module's
column does, which is the ordering principle asked for on 09-27 applied to the
flat module as well.

---

## 2026-09-28 — graphics render through three.js, and the road to VR

**A standing decision, recorded rather than left in a conversation:** no new
visual module is built on a 2D canvas. The reason is narrow and is not "3D is
better" — a canvas renderer has **no VR route at all** short of a rewrite, while
a three.js scene is a session flag, an animation loop and a change of camera
ownership away from a headset. The option is cheap only if taken before the code
exists.

Written up in **`ThreeJS_and_VR_2026-09-28.md`**, with the scoping measured
rather than estimated: `VRButton.js` is 4.5 KB and imports nothing, so it works
with the UMD three already loaded; BD answers over https through the tunnel, so
a headset can reach it; the viewer says "NO CONTACT" on a dropped socket but
**never stops the renderer**, so losing the connection mid-piece means "no new
parameters", not "it stops". Half a day to something you can look at in a
headset; two to three days on top for it to be good.

**Two things the AIM turns from preferences into requirements.** The intended
use is a long, continuous, attended piece of pattern, music and spoken poetics —
which, as the author pointed out, makes the "put it down for coffee" failure
much less relevant than I had weighted it. The same framing raises two others:

- **Never move the camera.** Continuous VR with an auto-rotating viewpoint is
  the textbook cause of sickness. `cam_elevation_speed` must tumble the *figure*
  in front of a stationary viewer. Same code either way; it is a safety property,
  not plumbing.
- **Sustained smoothness beats fidelity.** In a continuous piece a hitch is the
  whole thing broken — and the drift timer's whole-buffer rebuild is precisely a
  periodic hitch. Depth 3 entirely smooth serves this better than depth 5 that
  stutters, which inverts the usual instinct.

**And the larger question, which is not XR plumbing at all:** pattern, music and
voice *together* means the headset carries all three, so a VR viewer is a viewer
hosting several modules — not `bd_V_Kolam3D` with a session flag. Half a day
gets the pattern into the headset, silent.

**The fork the document exists for.** If visuals are three.js, a collage could be
one scene holding several objects instead of several iframes — the only version
that means anything in a headset, where a collage is a space you stand in. But
the iframe + postMessage contract is what lets a stranger write a BD module, and
is the whole argument BDX exists to make. Neither is obviously right; a middle
path (keep the iframe contract, add an optional geometry output) does not force
the choice today. Cross-referenced from the collage plan, which must not be built
past §5 until it is settled.

Also recorded: which headset, and why storage is the wrong axis — browser WebXR
installs nothing, so 128 GB is ample and the money belongs in resolution and
optics, which are exactly what 1-pixel lines care about.


### And then the fact-gathering, over the rest of the day

The decision was the start of it. The document grew into the whole enquiry, and
the parts worth knowing without reading it:

**Three delivery shapes, not two** (§5). Either BD runs elsewhere with the
headset as viewer, or BD runs *on* the headset with the graph navigated in VR —
and there is a third that dissolves the choice: **BD as an ordinary flat page in
the headset browser, with only the module going immersive.** That is the
standard WebXR arrangement, it is cheapest (same-origin iframe, no token, no
socket, no relay), and **the audio settles it** — Piper is client-side, so with
BD on a laptop the spoken poetics come out of the laptop. The AV viewer is not
superseded: it is the *facilitated* mode, and both shapes run the identical
module.

**Which headset, and why storage is the wrong axis** (§8b). Browser WebXR
installs nothing. The recommendation ended up resting on **glare and field of
view** — 96° against 110° — and explicitly **not** on text legibility, because a
1.2x pinch closes that gap on either device. Two of my own arguments were
corrected in the course of getting there.

**Designing against hardware that improves slowly** (§8c), which produced the
most portable rule in the document: **a 1-pixel line gets WORSE as hardware
improves**, because higher pixel density means it subtends less angle. Anything
sized in pixels shrinks as the tech gets better. **Size things in angle or world
units.**

**Glasses** (§8d). Additive displays cannot render black, so `%%bd_background`
stops existing — which *hurts the interface and helps the artwork*, the exact
inverse of a headset. Then a question that revised it: you **can** dim the room,
in 5 or 9 graded levels on current devices. And the important part is not the
contrast fix — **dimming makes depth-of-immersion a continuous dial, adjustable
mid-session.** A facilitator can raise transparency rather than take a headset
off someone's face. For arts therapy that is a real affordance, and **no headset
can offer it.**

Checked against **Meta Connect 2026** (23-24 September), which named the thing
that would otherwise mislead: **Meta VR Glasses are not AR glasses.**
Full-colour passthrough is still camera-mediated, so the dial does not apply to
them. Two divergent trajectories — Meta making opaque VR smaller, Android XR and
the glasses makers making optical see-through better. **BD's argument attaches
to the second.**

Also recorded along the way: the audio paths out of the headset and the mic
gotcha (inline mics over the 3.5mm jack are not supported, so there is no wired
fallback for `sr_editor.html`), and **RULE 9** in the collage plan — a module's
default script carries no directive it cannot act on, which took `%%bd_weight`
and `%%bd_stroke` out of the 3D node.

**§9 of the document is the authoritative open list for the area** — fifteen
items — and §7, the collage fork, is the one that has to be settled before the
collage is built.
---

## 2026-09-27 — RULE 9: no dead directives in a default script

A directive a module cannot act on is **dead text in a card a person reads**.
The script is not a private config file; it is the thing shown, edited, copied
and collaged, so every line in it should be a line that does something.

`bd_V_Kolam3D_001` shipped two that were not. `%%bd_weight` was read but applied
to `material.linewidth`, which core WebGL ignores. `%%bd_stroke` was **not read
at all** — the 3D renderer always takes its hue from the yaw, where the flat
module uses `stroke` to decide whether it does. Both gone; the node is 479
characters from 513, and all twenty remaining directives are ones the module
acts on.

What makes that safe rather than merely tidy is that **nothing is lost, and it
was checked rather than assumed**: absent, the flat module defaults `stroke` to
`angle` and the 3D module defaults `weight` to 1.5 — in both cases precisely the
values the removed lines carried. "The module ignores it" and "removing it
changes nothing" are not the same statement, and only the second licenses a
removal.

And the rule governs the DEFAULT script a module ships — not what a module may
strip from a script that already has one. A figure given a weight in the flat
module still keeps it through the 3D module, because that protection comes from
the 3D module never *rewriting* `weight`, which is untouched.

---

## 2026-09-27 — the viewer was being sent the sender's clock

Reported as "the AV viewer makes small jerks of elevation every one or two
seconds". The server log named it: **10,200 drift frames correctly declined, and
an `av_push` going out beside every card write anyway.**

`pushScriptToAV` suppresses a drift frame when it differs from the last push
*only in the angle*, because the receiver computes the angle for itself from the
same script. The comparison stripped `AV_ANGLE_LINES` — which named the angle
triple **literally**. A frame whose only difference was `cam_elevation` therefore
read as a human change and was pushed, and the viewer's smooth rotation snapped
back to a value up to a second stale.

**The comment sitting above that regex had already said this would happen**: *"it
names the angle triple literally, and if it stopped matching, every drift frame
would read as a human change and be pushed to the viewer. That is last week's iOS
smoothness work undone, with no error to notice."* It was right. What it did not
say was that ADDING A CLOCK has the same effect as the regex breaking, and that
is the lesson worth keeping: a matcher that lists the members of a category is a
matcher that must be edited whenever the category grows.

`AV_ANGLE_LINES` is now `AV_CLOCK_LINES` — every directive a receiver advances
from its own clock: the angle triple, **the pitch triple, and `cam_elevation`**.
Pitch was leaking in exactly the same way and had simply not been noticed,
because the stored node ships `pitch_drift` at 0.

**The angle case is what hid it.** Angle drift is slow, so a one-second-stale
angle lands almost where the viewer already was. A camera turning at 20 degrees a
second is twenty degrees out, and you can see that.

The rates are deliberately NOT in the set — `angle_drift`, `pitch_drift` and
`cam_elevation_speed` are human controls, and a change to one MUST reach the
viewer or it keeps turning at the old rate for ever. That distinction is
structural rather than careful: `cam_elevation` is followed by whitespace in the
pattern, so `cam_elevation_speed` cannot match it, and `pitch` cannot match
`pitch_drift` or `step_pitch`. Checked over 31 cases, every one correct, plus the
real comparison: two spin frames compare equal, a change of speed or distance
still differs.

`avWithAngleFrom` became `avWithClockDrivenFrom` and carries all five values, so
a **resync** still makes the viewer agree — which is what makes the phase offset
between two independent clocks tolerable rather than a defect.

Two ordering fixes in the module alongside. Stopping the rotation hands the
smooth degrees back to the slider, so it now happens BEFORE the script is
rebuilt — called from `handleControlChange` rather than its own listener, so the
order is stated rather than left to registration order — and the hand-back is
skipped if a script has set the slider since, because then the script is the
authority.

---

## 2026-09-27 — the camera goes all the way round, and turns itself

**`cam_elevation` opens to the full turn**, −180..179, cyclic. It was −90..90
under a note of mine saying it must not wrap because *"stepping past the pole
would flip the azimuth by 180 degrees without the azimuth control moving, so two
different numbers would name one view"*.

**That note was wrong, and it was wrong about code already written to avoid the
problem it described.** It is true of a naive up vector of world +Y. It is not
true of the sphere's north tangent, which is what `placeCamera` has used from
the first commit — the up vector I put there specifically so the poles would not
degenerate, and then wrote a comment forbidding the range that needs them.
CHECKED rather than reasoned about a second time: across all 360 whole degrees
the up vector stays unit length and its dot product with the view direction is
zero to twelve places, *including at the poles*; no two elevations in −180..179
give the same position and up; and every one-degree step moves the camera exactly
0.01745 of the radius, so there is no jump going over the top. It stops at 179
because 180 and −180 are verifiably the same view, and one picture must not have
two spellings — the same discipline as `angle`, where 360 is never stored.

**`cam_elevation_speed`** turns it: degrees per second, 0 off, 1 a turn in six
minutes, 60 a turn in six seconds. MEASURED, not estimated.

Called `_speed` and deliberately **not** `_drift`. `angle_drift` and
`pitch_drift` are the module's other automatic movements, and their unit is
arcseconds per tick — at the top of *that* range the camera would take
twenty-one minutes to come round once. A control that borrows a family's name
must borrow its unit, so this one takes a different name rather than giving
"drift" a second meaning.

**It has its own clock at 20 a second, not the drift timer's.** That timer is
throttled by DEPTH — a whole second per tick at depth 5 — because every tick of
it rebuilds the geometry. A camera move rebuilds nothing, so this rotation is as
smooth at depth 5 as at depth 1, which is exactly what the no-rebuild path was
built for.

The drawing follows a float; the script records whole degrees, rewritten at most
five times a second rather than twenty. Same division as `angle_seconds` against
`angle_minutes`, and for the same reason: twenty script rewrites a second for a
number read back to half a degree is noise on the wire. The announcement is
labelled as drift (RULE 7), because a timer moved it and a viewer is computing
the same rotation from the same script.

Three guards that each fix a real way this could go wrong: a hand on the
elevation stepper reseeds the smooth accumulator, so the rotation does not snap
back to its own running total; a script value that differs from the integer this
module last wrote also reseeds it, or the angle-drift render reaching
`setControlValues` five times a second would quantise the rotation to whole
degrees; and stopping hands the rounded degrees back to the slider so the
script, the readout and the picture agree the moment it stops.

Azimuth has no speed control yet — one more row if a turntable is wanted as well
as a tumble.

---

## 2026-09-27 — opacity on the 3D kolam

**`%%bd_p_opacity`**, 0 to 1 in twentieths, a seventeenth stepper on
`bd_V_Kolam3D`. It earns its place in the 3D module far more than it would in
the flat one: with eight symmetric copies of a folded curve the figure is mostly
its own occlusion, and turning the lines translucent is how you see into it.

Two details that are the whole of whether it works.

**Translucent lines must not write depth.** With depth writing left on, the
nearest line in each pixel hides every line behind it, and the figure reads as a
solid shell — which defeats the entire reason for reaching for opacity here.
`depthWrite` follows the transparency, and opaque lines write depth as normal.

**`transparent` takes part in three's program cache key**, so changing it needs
the material recompiled. That is guarded behind an actual change, because
`applyOpacity` runs on every render — five to ten times a second while drift is
on — and an unguarded `needsUpdate` would rebuild the shader every frame.

Material only, so it costs no geometry and joins `step_pitch` and the camera on
the no-rebuild path: it sweeps live at any depth. The readout drops the leading
zero — `.05`, `.5`, `1` — which is RULE 8 (abbreviate, never translate) and the
same trade the colour readout already makes; MEASURED, all 21 values fit the
three-character span without shrinking, and the 20-press round trip from 1 to 0
and back is exact with no float drift.

The flat module is deliberately untouched. It reads `opacity` into its
directives, offers no row for it, and never rewrites it — so a 3D script keeps
the line intact through a round trip there and simply draws opaque.

---

## 2026-09-27 — a stepper you could not hold

Reported as "ok for a single click but when held down they work too fast", and
MEASURED before anything was touched. Two faults, in BOTH Kolam renderers:

**A small range had no brake at all.** `repeatMagnitude` floored the repeat at
one step per 60 ms tick — 16.7 a second — and returned early under the comment
*"below one step, the control is already quick enough — leave it alone"*.
Leaving it alone was the bug. `depth` is four wide, so a held button crossed its
**entire range in 0.24 s**; `colour_speed` in 0.36 s; `symmetry` in 0.90 s. The
code could not express "slower than one step per tick", so it never tried — and
the comment recorded that limit as though it were a property. Which is the
lesson: *a floor you cannot go below is not the same as a floor you don't need.*

**And 2500 ms to cross a range was brisk for the wide ones too** — 360 degrees
of `angle` in two and a half seconds flies past what you aimed at.

Both go away once the magnitude is allowed to be **fractional**: the caller
accumulates it and steps only when a whole step has built up, so the
range-derived rate governs small ranges as well instead of being clamped away by
them. The floor became a TIME — one step per `START_STEP_MS` — rather than one
step per tick. Traverse 2500 → 7000 ms, ramp 900 → 1400.

Measured, holding the button, before → after:

| control | range | first 0.5 s | full sweep |
|---|---|---|---|
| `depth` | 4 | — → 2 | 0.24 s → 1.08 s |
| `colour_speed` | 6 | — → 2 | 0.36 s → 1.56 s |
| `symmetry` | 15 | 9 → 2 | 0.90 s → 3.90 s |
| `pitch` | 359 | 29 → 6 | 2.82 s → 7.68 s |
| `step` | 9890 | 1200 → 300 | 3.18 s → 7.56 s |

("—" means the control hit its end before half a second was up.)

Fixed in **both** `V_Kolam` and `V_Kolam3D`, which carry the same block — the
3D file's header promises the shared parts are identical, and fixing one would
have made that false. The two music modules use an older repeat and are
untouched.

---

## 2026-09-27 — the kolam in three dimensions

**`bd_V_Kolam3D`**, a new visual module, hung off **Graphics as a Cluster of
its own** and not under Kolam. It is a sibling, not a variant: the same `%%bd_`
script, a different renderer, two angles instead of one and a camera to place.

**The invariant it is built around:** at `%%bd_pitch 0` and
`%%bd_cam_elevation 90` it draws exactly what V_Kolam draws — the same
segments, the same hues. VERIFIED numerically against the 2D turtle across five
parameter settings including 65,536 segments: worst deviation **6.1e-5 world
units on a figure of radius 1362**, which is `Float32Array` storage precision
and not the arithmetic. Three sign conventions exist only to keep that true and
each is commented where it is chosen — the yaw applied as −a, the bulge along
−L rather than the up vector, and the camera up taken from the sphere's north
tangent. That last one matters twice over: world +Y is parallel to the view
direction at elevation 90, so `lookAt` degenerates there — and elevation 90 is
not a corner case in this module, it is the view the invariant is stated at.

**`+` turns the turtle by `angle` about its up axis AND by `pitch` about its
left.** Pitch compounds at every one of 512 steps, so it bites far harder than
a single degree suggests: MEASURED, **five** degrees takes the default figure's
maximum |y| from 0 to 343 world units against an in-plane radius of 97. One
degree gives 75 — a shallow dome, and the value the stored node now opens at.

(An earlier draft of this entry, and of the commit message, said ONE degree gave
343. That was the five-degree row of the same table. It mattered: `step_pitch`'s
default in the node was chosen from it and was ten times too small.)

That showed up in the first test, and the answer is **`%%bd_step_pitch`** — the
turtle's step length in the new dimension, in the same units as `%%bd_step`.
Equal means isotropic; a fifth means the same pitch lifts the figure a fifth as
far; 0 means flat whatever the pitch says. It is what makes pitch a dial
instead of a switch, and it sits beside `step` rather than beside `pitch`
because it is a length and the two are read together.

It is applied as **`group.scale.y`, and that is exactly equivalent to scaling
the y of every individual move** — not an approximation of it. Every position
is a sum of moves, so scaling each move's y scales the sum's y, and the bezier
is affine in its control points. CHECKED rather than asserted: the module's
output y-scaled after the walk against an independent turtle that scales during
it, five settings including ratios 0 and 2.5, agreement to `Float32Array`
precision. Two things fall out. Sweeping the control **rebuilds nothing**, so
the figure inflates under your finger even at depth 5. And it has to go on the
group, ABOVE the symmetry children, because a rotation about y commutes with a
scale in y — which is also why the module's base plane is the horizontal one.

**The column runs in pairs.** Every quantity that exists in both planes sits
next to its counterpart — `step`/`step_pitch`, `angle`/`pitch`,
`angle_minutes`/`pitch_minutes`, `angle_drift`/`pitch_drift` — so "what is the
pitch equivalent of this" is answered by the row underneath rather than by
scrolling. The script's directives are in the same order, because the script IS
the card the user reads. Order is presentation only: `parseBD` is order-blind
and `setDirectiveValue` replaces in place.

**The node opens at `pitch 1`.** At pitch 0 the turtle never leaves the plane,
so `step_pitch` has no out-of-plane extent to scale and reads as a dead
control — which is how it was first reported, and correct behaviour badly
chosen. One degree is a shallow dome. The module's *parse* fallback stays 0
though, and the two differ on purpose: a script that never mentions pitch was
written for the flat module and must render flat here rather than be quietly
given a shape its author did not ask for.

**Camera steppers** `cam_azimuth` / `cam_elevation` / `cam_distance`, because a
3D figure you cannot walk round is a flat picture with extra cost. `cam_`
leads all three names so they group in the column, and the labels **wrap rather
than truncate** — 13 characters is the one-line limit, set by `angle_minutes`,
and all three fit. Moving the camera takes a **fast path that rebuilds no
geometry**: the drawing is already on the card, and an orbit button that paid
for an L-system rewrite plus a quarter-million-segment turtle walk per press
would be a camera wish rather than a camera control.

**`cam_distance` auto-frames on first render when the script does not name
it.** Not a flourish: the four stored Kolam settings have radii from 97 to 1362
world units, so no fixed default can serve them, and a camera inside the
geometry shows *nothing* — the worst possible first impression of a new module.
The auto-fit is deliberately NOT announced and NOT written into the script
(**RULE 7**: a human action, never a script push — announcing on a push is what
once took the graph down in a 421/430-character loop). The value enters the
script the first time a person moves any control.

**three.js 0.160.0 from jsdelivr, pinned**, because BD's bytes go over a
Cloudflare tunnel and ~600 KB of library is the client's to fetch. The UMD
build, so no import map. Colour management is switched **off** so `setHSL`
means what `hsl()` means on a 2D canvas — otherwise the same script would
render visibly different hues in the two modules, and a figure tuned by eye in
one must not shift when it moves to the other.

**No `weight` stepper**, and that is the honest answer rather than a gap: core
WebGL ignores line width on every platform that matters. A knob wired to
nothing is worse than no knob. `%%bd_weight` is left untouched in the script so
a figure keeps its stroke width on the way back to the flat module. Real
thickness needs `Line2` from three's `examples/jsm` — ES modules, an import
map and three more fetches. A fair next step, but not a silent one.

Symmetry is **one geometry stamped N times** — the Nth copy is a matrix and a
draw call. The 2D module stamps a rasterised bitmap, and the honest equivalent
here would have been N copies of the whole buffer. Curve tessellation falls
with depth (6 samples at depth 2 down to 1 at depth 5) because the F count
rises as 8^(depth+1), and at depth 5 the effective step is 0.49 world units —
the bulge on half a unit is under a pixel.

Two whitelist gaps in the new wrapper were closed rather than copied forward
from the 2D one: `bd_ui_config` down, and **`BD_ERROR` up** — for a module that
depends on a CDN, "the library did not load" is the one sentence that must
never be silent. It is said on screen too, in a different colour from
"waiting", because a dead module must not look like a slow one.

Graph: Cluster `Kolam3D` under Graphics, gateway `bd_V_Kolam3D`, content
`bd_V_Kolam3D_001`. The ingest's `DESCENDS_FROM` runs **parent → child**, the
opposite way round from `bd_m_fractal_ingest.js`; both directions are live in
the graph, and the one Graphics already uses for Kolam was checked before
writing rather than assumed.

---

## 2026-09-25 — one directive retired, another brought back to life

**`%%bd_hint` is gone**, from the code and the corpus. One directive doing two
jobs distinguished only by whether a body followed the word: override the
automatic hint, or (bare) suppress it. **The suppression half had never
worked** — `extractChunkHint` returned `''` and both call sites read
`chunk.hint || getChunkHint(…)`, where `''` is falsy and falls straight through
to the hint it was asking to silence. Invisible only because UNIFIED_FOCUS
makes most automatic hints empty anyway, and visible on exactly one node: a
dead-end poem stanza, which is the case the original comment said it was
written for.

Of its six users, four were bare suppressions doing nothing, one duplicated a
sentence already in Root's prose, and the last held text that now reads better
as the end of Settling's paragraph. Removed from four code sites including the
**save path**, which read the hint back out of the DOM and wrote the directive
in again — left there, the retirement would have undone itself one saved node
at a time. The automatic hints are a separate mechanism and remain.

**The AI note system works again**, and the story is the instructive part.

Built in `af1605b` and **lost on 2026-07-25** in `392106d`, when the
default-panel Save button it lived on was retired as orphaned by always-on-chat.
The normalisation went with the button. Nothing produced a bot block from then
until now — which is why the corpus has none — while the display fork went on
faithfully hiding a form nothing wrote.

**I concluded from the current file that it had never been wired. The author
remembered otherwise and was right.** `git log -S` found the call site and the
commit that dropped it. A memory of a thing working is better evidence than a
search of the code as it stands.

Restored on **Sv**, and that forced a change of convention. The old path saved
only nav nodes; Sv saves **any** node including the music ones, and ABC writes a
chord as `[CEA]` — single brackets would have rewritten chords as bot blocks and
destroyed the score in silence. So authoring is **`[[ … ]]`** now: explicit
rather than positional, a note being a note because you typed two brackets
rather than because of where it sits. **Storage is unchanged** —
`%%bd_ai_read [ … %%bd_]`, single-bracketed — because the ambiguity lives in
prose beside notation, not in text already carrying the prefix, and `%%bd_]]`
would break every module parser.

### Found by a test written to check something else

`normalizeBotBlocks` matched a bracket span, and that pattern reaches across a
whole score block because `%%bd_]` ends in `]`. Given a script with a score it
rewrote from the `[` of `%%bd_score [` to the `]` of the closer, producing
`%%bd_score %%bd_ai_read [` with a severed closer below. **The score was
destroyed on save.** Latent only because nothing had called the function for two
months. The doubled brackets fix it at the root; a guard against converting any
span containing a directive backs it up.

---

## 2026-09-23 (evening) — Fractal joins in, and two instruments that lied

**The two Kolam nodes are migrated.** `bd_V_Kolam_001` and `_002` carry ten
marks each; `module`, `stroke`, `background` and the `score` block deliberately
carry none, having no control to offer. A full DB backup was taken first, since
`bd_tool cypher` does not auto-backup the way `write` does.

**Fractal's `auto` works in both directions.** The push half never was broken —
BD posts `bd_script_update` to whatever iframe is loaded and Fractal already
answered it. The pull half could not work: the module announced `BD_READY`,
`BD_STATUS` and a `bd_script_response` when asked, and volunteered nothing. It
now sends `bd_av_state` on a stepper press.

**Three sites, again.** Adding the sender was not enough: Fractal sits behind a
relay wrapper whose `RELAY_UP` is a whitelist, and V_Kolam's gained
`bd_av_state` on 2026-09-14 while Fractal's never did. *Two of three working is
indistinguishable from none.* Fractal also forwards its console now, so a fault
in there reaches the server log instead of an iframe console nobody has open.

**Announcing on a script push was tried and reverted within the hour.** It
loops: the script is rebuilt from the steppers, so what comes back is never
identical to what went in, and BD's "already equal" guard never fires. Writes
of 421 and 430 characters alternated without end and took the graph down. The
commit that introduced it claimed the echo was "bounded, not a loop" — asserted
rather than checked.

**No module's script can reach another module's card**, by any route. Three
sites shared one blindness: `autoWrite`, the exploration cache, and a
`focusout` handler that wrote `avLastState` — the freshest announcement from
*whatever module last spoke* — into the card you had just left. That is what
made a hand-edited Fractal script jump back to Kolam's.

**The bar is laid out from the right**: `[Copy Script][Copy abc] … [auto] (gap)
[↑↓]`, an arrow one stepper-button wide, right-aligned to the stepper box.
Kolam keeps its own arrangement — arrows beside the stepper column, tick box
beneath — because it reserves no dock slots and has nothing to sit beside.
Differing stepper layouts between modules are being kept on purpose for finger
testing.

### Two instruments lied, and both cost hours

**`node --check` is not a check for this file.** It parses as CommonJS;
`viewer.js` is an ES module. It passed a duplicate `const`, which stopped the
whole application — no graph, no socket, no logs, and no error banner either,
because the banner is installed by the file that would not parse. Checked as a
module, the line is named at once. `check_module.sh` now exists. The very next
commit then shipped a second syntax error *that the new tool had reported*,
because the check and the push went out in one breath.

**Every measurement was right, and all of it was useless.** Fractal's copy
buttons were invisible while reporting sensible rects, with nothing
overlapping, nothing clipped and the wrapper exactly where it belonged. Six
rounds of arithmetic. `document.elementFromPoint(500, 490)` returned
`DIV#bd-toppanel` — a fixed, opaque 50px bar at z-index 6 — in one line. Grid
modules positioned the iframe at the anchor itself rather than below that
panel; `#cy` has always used `anchorBottom + TOP_PANEL_H`, and the grid branch
was written later and did not inherit it.

**Why it looked impossible:** BD's docked arrows are `position: fixed` at
z-index 7, so they float *above* the covering panel while the module's own
content does not. "Our controls appear there and the module's do not" reads as
a layout-arithmetic problem and is an overlay problem.

---

## 2026-09-23 — `_p_`: the script says which controls it wants

First working stage of the collage plan. A directive written
`%%bd_p_symmetry 8` asks for a user control; the mark is **presentation and
nothing else**, stripped before the value is looked up, so a marked directive
means exactly what the unmarked one did and one whose control is hidden still
applies. Delete a `p_` and the stepper goes while the value stays — which is
the point, for a collage that merges more controls than anyone wants.

Done in three passes, deliberately: **matching first, meaning second, scripts
last.**

**Phase 0 — nothing visible.** Every place BD matches a directive by name
learned to see through a mark. This went first because `AV_ANGLE_LINES` names
the angle triple literally: had a script gained `%%bd_p_angle` while that still
read `%%bd_angle`, it would have stopped matching, every drift frame would have
counted as a human change and been pushed to the viewer — the iOS smoothness
work undone with **no error to notice**, only a warmer phone.

**Phase 1 — the renderer.** `parseBD` strips and remembers; the control column
follows what the script marks. `setDirectiveValue` was already wrong for this:
it built its line from the *stripped* name, so on a marked script nothing
matched and a second **unmarked** copy of the directive was appended. One
stepper press would have left both.

**Phase 2 — BDX's default script** carries marks. BD's saved nodes deliberately
do not: a script with no mark anywhere keeps every control, so there is nothing
to migrate and nothing already shared changes.

### Two bugs found by testing, both older than the feature

**A mark could not be authored.** `loadModuleForNode` pushes
`mergeExploredValues(savedText, explored)`, where `savedText` is whatever
Memgraph last stored — unmarked — and the edit lives in `explored`. The rule
shipped that morning said the saved mark wins, so every merge reverted the
edit: 304 characters into the module, 302 straight back out. The rule was
reasoned about the wrong actor — right that a *viewer* should not restyle the
host's controls, wrong about where authoring happens, since the script is the
source of truth and it lives in the card. Compounded by a short-circuit on the
value alone, so adding a `p_` *without changing the number* — exactly how
anyone turns a control on — counted as nothing to do.

**The echo stopped for good after any hand edit.** `autoWrite` refuses to
redraw a card that has focus. Right for drift; wrong after a deliberate control
change, because **the caret does not move on its own**. Edit a script, work the
steppers, and nothing echoes ever again — v1's failure verbatim, *"sync died
permanently after any manual edit"*, alive inside the v3 design meant to have
retired it. Copy Up appeared to cure it and did not: pressing the button moved
focus off the card, which was all that was ever needed. `fromDrift:false` now
takes the caret out and writes.

**The instrument nearly hid the second one.** It logged only when the *reason*
changed, so the same skip recurred in silence and read as "nothing is
happening" — the second time in two days that a once-only log has cost a round.
It reports every fiftieth repeat now.

BDX turned out not to share the fault: its panel is a `<textarea>`, so it uses
the v2 approach — write anyway, restore the selection — which a contentEditable
card cannot.

---

## 2026-09-22 (evening) — Sync, and a bug that ate a whole code path

The Device hand-off works end to end: BD → QR → a phone across the room →
drift there → **Sync** → BD lands on that node at the phone's position and says
`synced` beside View for two seconds.

**The viewer's button is honest now.** "← controls" assumed BD was in this
browser — it closed the window and raised the opener. Opened from a QR code on
another device there is no opener, `window.close()` is refused for a window the
script did not open, and "back to ButterflyDreaming" names something that is
not on that machine. BD marks the launch URL `d=1` (not `window.opener`, which
an ordinary reload also loses), and on such a viewer the button becomes
**Sync**: it sends what this viewer is showing and stays put.

**BD acknowledges it**, because a viewer can only report that it SENT, and from
another device that is all the sender would ever learn — while at the BD end
the node changes under you with nothing explaining why.

### The bug worth remembering

The note threw a `ReferenceError`, and because it threw at the TOP of the
`av_return` handler it **took the entire path with it** — no note, no state
taken, no navigation. Pressing Sync did nothing at all, and "nothing at all" is
what a throw near the top of a handler looks like.

`flashSyncNote` was declared inside a nested block of `init()`; the dispatcher
is a level out, and a function declared in a block is not visible outside it. A
`window` export had been written for exactly this and then removed, because a
scope check that searched backwards for an indent-0 function header reported
"both inside `init()`". Both were — at different depths, which is the whole
question.

**And the log that would have said so had stopped being written.** BD forwards
the client console to *stdout*; an earlier restart redirected stdout elsewhere,
so `/private/tmp/bd_server.log` silently froze and two rounds of debugging read
a dead file. BD is restarted with `>> /private/tmp/bd_server.log` and that is
now written down as part of how to restart it.

---

## 2026-09-22 (later) — BD catches up with the demo

Four things the BDX/AVX/RX demo grew last week, brought back into BD, which is
where they were always meant to end up. `bd_relay.js` was already byte-identical
between the two and `bd_av_client.js` a tracked copy, so the gap was only ever
the **controller** half.

**BD now arms its viewers with a spare token.** A module token is single-use and
spent at first connect; a drop longer than the sixty-second recovery window
makes the reconnection a fresh one, and the spent token is refused for ever.
Viewers BD opened have always recovered by asking their opener — which stops
working the moment a viewer arrives from a pasted link or a QR code, and on a
phone that is the ordinary case. BD hands one over while the line is up, and
re-arms whenever a viewer returns.

**A "Device" button beside View**, with a dialog carrying a QR code and the
link. Minted on the press, single-use, three minutes, with the countdown read
from the relay rather than copied into the page. It refuses on `localhost`,
where the link would mean the other device itself.

Two traps worth recording. The **Safari clipboard** refusal is the `window.open`
refusal this file already documents three times — a write after an `await`
arrives too late to count as a gesture — so the clipboard is handed the
*promise* during the press. And `requestModuleToken` lives inside
`setupInteractions` while the new code runs inside `init()`: **different
scopes**, so the bare call would have been a `ReferenceError` on the first
press. `window.bdRequestModuleToken` is what that handle was exposed for.

**The server was restarted**, having been up since Sep 19 while
`av_spare_token` landed on Sep 20 — sender and client with no handler between
them, which is exactly the "a relayed message needs three sites" failure
already in these notes.

---

## 2026-09-22 — a hidden module kept redrawing the card

Reported from BD: after looking at Kolam in Player, switching to the **Edit**
radio and wandering nodes, a node's text reached the top panel and about a
second later the old Kolam script pushed it out — *"if at all"*.

**About a second was the whole diagnosis.** That is `AUTO_DRIFT_MIN_MS`, the
interval at which a drifting module's echo is allowed to write. Leaving Player
mode **hides** the iframe and does not unload it, so the module went on
drifting and announcing `bd_av_state` from behind the graph. The auto-echo
listener went on redrawing *the focused card* with what it heard — and in Edit
mode the focused card is whichever node you just opened, because
`getFocusedCardBody()` falls through to the newest card in the stack. Nothing
tied the card being written to the node the module was showing.

The fix follows a line this code already draws for itself: **recording is data
and must never stop; redrawing is presentation and must not happen where it
does not belong.** A hidden module has nothing to present, so the presentation
half of `autoWrite` is now gated on `player-active`.

**The module is deliberately left running.** Unloading it on leaving Player
would also have cured the symptom and broken something real: a viewer on
another device must keep receiving frames while BD sits in Edit. The data half
is untouched, so it does. The bug was the redraw, not the drift.

---

## 2026-09-18 — the script becomes the source of truth

A direction rather than a fix: *"only the script is flexible enough to combine
sharing / saving / collaging"*. So BD stopped pushing the module's live state to
a viewer and started pushing **the card**. What a viewer shows is now what the
script says — the same text you would share, save or collage — and a script
edited by hand reaches both the module and the viewer, which the old path could
never do.

An `auto` tick box, on by default, makes the card and the module one thing in
both directions: stepper changes are written into the script, and edits to the
script move the steppers. Unticked, ↑ and ↓ are the only ways across. The ↓
moved 50% lower at the same time — the two arrows do opposite things, so hitting
the wrong one costs whichever side you had just got right.

**The drifting angle is now recorded in the script but still not pushed to a
viewer.** Those turned out to be different questions: the viewer runs the same
renderer and computes the angle itself, so sending ours only overwrote its
smooth value with an older one — the iOS backward-jump. The script records; the
viewer computes; the two reconcile when you come back.

The awkward part took three attempts, and the lesson is worth keeping:
**recording the script is data and must never stop, while redrawing the card is
presentation and must never land under a live cursor.** Treating that as one
decision failed twice — first by blocking on focus, which killed sync
permanently after any edit because the caret stays put; then by writing anyway
and resetting the cursor to the top of a contentEditable card. Separating them
made both easy.

Finally, a half-typed script is held back rather than sent, because the
renderer fills an unparseable value from its own default — so deleting a digit
used to send the figure to the default instead of leaving it where it was.

**Eight follow-up fixes came out of testing it**, and they divide cleanly.

Four were the wrong thing being treated as the truth. `av_hello` was answered
with the module's live state rather than the script — the only route left once
`auto` was unticked, which is why it showed on a phone and not a desktop: the
shim re-asks whenever the page becomes visible, and a phone switches tabs
constantly. Then `avLastPushed` turned out to have **two writers**, so its name
meant "the last script sent" while its value meant "the last thing the module
said" — which had silently defeated the previous fix and made the symptom look
like a new bug on a different platform. Re-ticking `auto` made the script
follow the steppers rather than the reverse, losing whatever had been typed
while it was off. And the viewer had been gated on `auto` by a regression of
mine: that box governs the card↔module coupling and nothing else, because a
viewer follows the script unconditionally.

Four were timing. A returning viewer threw away an edited card, because the
return forced a fresh one; pressing View doesn't change BD's mode, so coming
straight back now does nothing at all. A defence added that morning to ignore
BD's stale angle turned out to discard deliberate angle changes too, and was
removed along with the reason it existed.

**The real one was the drift clock.** The next tick was scheduled *after* the
render, so the period was `render time + interval` — a systematic bias rather
than jitter. A bigger canvas costs more to draw and therefore ticks slower, for
ever, so BD's module and the viewer's square canvas genuinely ran at different
rates. Over 20 minutes at a 6ms and a 22ms render that is 11,321 ticks against
9,837, about 25 arcminutes apart and still growing. Scheduling from when each
tick was *due* gives 12,000 and 12,000, and needs no measurement or feedback
between the two.

Last, a resync was sending a frozen angle, since angle-only drift frames are
deliberately suppressed. The user's observation settled it: *"subsequent
pressing view always takes AV back to the same position"* — a rate error would
land somewhere different each time, so landing on one fixed place meant a
frozen value. A resync now takes every parameter from the script and the angle
from BD's live figure, that being the one moment where BD's angle is the right
answer.

---

## 2026-09-16 → 2026-09-17 — BD and the viewer reconcile, and the renderer gets a voice

**The renderer stopped being blind.** `visual_module.html` runs in an iframe, so
its console and uncaught errors reached nobody — and `render()` catches its own
exceptions, making a throw silent twice over. Three bugs in this area had been
debugged without ever seeing what the renderer thought was happening. It now
forwards to BD and so to the server log. The very next press found the fault
that two rounds of reasoning had missed.

**The Down button was delivering a script with the L-system removed.**
`getCardText` was `body.textContent`, but a chunk card's body is several block
divs and textContent joins them with no separator — welding the tap-hint onto
`%%bd_]` so the score block never closed and the renderer threw for want of an
axiom. `readChunkBody`, the inverse the Save path already used, was the fix.
The same lesson as September's Sv incident: a renderer needs its inverse beside
it.

**The angle became a full turn.** Three definitions of its range disagreed —
input, render clamp and drift wrap — so drift walked 270 degrees that all drew
identically as 90, and at high drift the pattern visibly froze in under three
minutes. Now one definition, 0..359, wrapping. `angle_minutes` is a visible
stepper again, because the script records it and the user had no way to set it.

**BD and the viewer now reconcile state**, in three parts: an exploration cache
so wandering off no longer destroys the steppers; one viewer per module type,
so a Kolam script can never reach a music viewer; and the viewer handing its
state back — carried *with* the return, because on a phone the way-back button
closes the viewer and there is nobody left to ask afterwards.

**The way-back button grew up.** It only raised the window, which on a desktop
looks identical to doing nothing. It now opens the node — card and Player — the
way a tap does, and clears the two guards (`readingState`,
`lastAutoPlayerNodeId`) that made a return to a node BD was already on a silent
no-op.

---

## 2026-09-14 → 2026-09-15 — Ancillary Viewers, and closing three write holes

> **Gap notice.** The entry below this one is dated 2026-07-24. This file was
> not kept up through August and early September — roughly 200 commits covering
> speech synthesis and voice training, work views, cluster layout, remote view
> sharing, ink mode and the deep-link investigation are absent. `git log` is
> authoritative; `PLANNING_REGISTER.md` and `DOCS_INDEX.md` were brought current
> on 2026-09-12 and are the better summaries for that period.

**The Ancillary Viewer (AV) shipped.** BD mints a short-lived, single-use token
and opens a viewer WINDOW beside itself, driven live over the socket. The
viewer is BD's own page using the same renderer as BD and the standalone, so
there is one renderer to maintain rather than three. Verified on desktop and
iOS. Standalones are now **frozen, not retired** — new presentation work goes
to AVs.

**`Jump` became `View`, and its confirm dialog was removed.** The dialog asked
whether to pull the module's live script into the focused card before baking a
URL. An AV never reads the card — it asks the module directly — so the question
had no consequence to attach to. Removing it also removed the only reason the
handler was async before opening a window, which is what Safari requires. The
click is now the gesture, and the pre-claim machinery went with the dialog.
`Copy external url` was retired but deliberately not deleted.

**Three corpus-write handlers had no authentication at all.** `edit_save`,
`edit_delete` and `edit_clone_cluster` checked only whether a curation code was
*configured*, then wrote — while two sibling handlers verified it properly.
With CORS open, any page on the internet could reach them. Proven with an
anonymous socket from a foreign origin, run against both the pre-fix and
post-fix servers so the pass was not vacuous. The check is now a single
function; a module socket may send only `av_hello`; and refusals are surfaced
in the UI, which they never were.

**Kolam:** the `colour_speed` readout shows the directive's own value again
(the script said 4 while the stepper said 34), and the `step` ceiling went
200 → 999 — with a hold-repeat that now scales with the range, because at one
step per tick the new ceiling would have taken 60 seconds of holding to reach.

---

## 2026-07-19 → 2026-07-24 — SubFamily label + curator browser + view-scoped hints + auto-backup + one-tap chunked UX

Long span, many strands, all interconnected through the theme "make the graph properly navigable and editable". Runs across two dozen commits.

**Landmark commits:** `0a0951f` (apply-subfamily-labels + label hardening) → `e3b0f41` (nav_nodes_text restructure + child-normalized weights) → `74a9c2b` (curator page + endpoints + hint rate-limit 8s→500ms) → `f75656e` (cluster hint context + chat prefix + node shapes) → `8390db1` (curator: Add Cluster + zero-weight delete) → `9999b5e` (expandToNode hint context) → `013160b` (pre-flight auto-backup on every DB-mutating subcommand) → `f14ed4f` (view-scoped hint properties) → `298b336` (nav_nodes_text flag reset) → `89e8417` (BackupNotes appendix) → `f59f3de` (**one-tap chunked node reading UX**).

**What shipped, by theme:**

### `:SubFamily` label rolled out; nav-node file restructured

27 nodes tagged with `:SubFamily` alongside their existing `:Family` (dual-labelled — every SubFamily is still a Family for downstream code that queries by that label). Top 6 Families (Arts / Emotion / Nature / Reason / Spirit / Symbolic) remain single-labelled. Also fixed the Conversations→top-Family edge weights (all were 0.17, wrong under child-normalized convention; set to 1.0).

`nav_nodes_text.md` regenerated with the new tier ordering: Root → Entry (alpha) → Family top-level (alpha) → SubFamily (alpha) → Cluster (alpha). Each block shows `parents:` with **child-normalized** weights — per node, incoming DESCENDS_FROM weights divided by their sum so each row totals 1.0. Display-only projection over raw DB values; write-back to migrate weights follows the same `@flag update_this` convention as text edits.

### Browser-based curator at `/curator.html`

Three-column layout (Family / SubFamily / Cluster) with click-to-drill filtering. When a Cluster is selected, its SubFamily-parent weights become editable in the SubFamily column with a Save that atomically replaces the Cluster's parent edges — deletes any direct top-Family attachments and merges the new SubFamily edges. Orphan Clusters auto-seed guesses (grey italic) translated from Family weights; guesses commit on any edit.

When a SubFamily is selected, the Family column becomes editable — same shape, but for SubFamily→Family edges. Add-new-SubFamily + Add-new-Cluster strips below their columns. Zero-weight save on a SubFamily/Cluster deletes it (with safety checks: SubFamily delete relocates Cluster children per a documented rule; Cluster delete refuses if gateway TextNodes exist).

Endpoints added: `GET /api/nav-structure`, `POST /api/save-cluster-parents`, `POST /api/save-subfamily-parents`, `POST /api/create-subfamily`, `POST /api/create-cluster`.

Dev-write hint rate-limit reduced 8000 ms → 500 ms — the old window blocked the arrange→Write→arrange→Write curator cadence for legitimate use.

### View-scoped layout hints (`hint_x_<parentUuid>`)

The pre-existing `hint_x` / `hint_y` / `hint_scale` slots on edges were single-slotted per edge — but a DAG edge participates in ≥2 views (Nature→Animals is in Nature's view AND Animals's view). Whoever wrote last owned the slot; the other view's arrangement was clobbered.

Now each edge can carry multiple hint sets keyed by the "viewing" parent's URL-UUID: `hint_x_<uuid>`, `hint_y_<uuid>`, `hint_scale_<uuid>`. Client sends a pre-built `props` map; server `SET r += h.props` (additive). Reader picks the set matching the current expand parent, falling back to the bare `hint_x` keys for edges written before this change. Zero-migration.

Also fixed: `expandToCluster` and `expandToNode` were calling `runLayout(cy)` with no parent — hint restore silently skipped on Cluster / Root / Entry / TextNode expands. Now both set `lastParentNode` AND pass the node into runLayout, symmetric with the pre-existing `expandToFamily` behaviour.

### Pre-flight auto-backup on every DB-mutating `bd_tool.js` subcommand

Every subcommand that writes to Memgraph (`write`, `sync-helpers`, `apply-subfamily-labels`, `backfill-urls`) now snapshots both the DB (`DUMP DATABASE` → `.cypher`) AND the source `.md` (byte copy) into `./backups/` BEFORE touching Memgraph. Named `<original>.<tag>_<stamp>` so a `ls backups/` tells you which command produced each snapshot at a glance. `--dry-run` and `--no-backup` opt out. `cypher` is deliberately NOT wrapped (low-level tool — you own the safety).

Full restore surface documented in `BackupNotes.md` at the repo root: coverage matrix, restore procedures per failure mode (bad write, bad label pass, full DB rollback via mgconsole). Appendix added covering the view-scoped hint property keys anyone might encounter when reading a `.cypher` backup file.

### One-tap chunked node reading UX (2026-07-24)

The big pivot at the end of the run. Node text becomes a chunk list split on lines that read exactly `%%bd_chunk`. Every single tap on the main canvas advances the current node's sequence; a fresh node resets; tapping past the last chunk on a node with descendants navigates in. **Double-tap detection retired entirely** on the main canvas — all four state slots removed, defer windows gone.

Author-controlled tap hints via `%%bd_hint <one-line text>` inline in any chunk (extracted at parse time, removed from the displayed body). If absent, auto-defaults still fire: "Tap for next message from me." (non-last), "Tap once more to see connected nodes." (last-with-descendants), "There are not yet further descendants." (leaf).

Chunks render as div-body system cards (one per chunk) with head label `<name> (N)` and a centred italic amber `.chunk-hint` line immediately below the chunk body. Local cards (textareas) can't do inline centring so system-kind cards are the natural fit; consequence — chunk cards stack newest-on-top per BD convention, so multi-chunk sequences read reverse-chronological.

Boot-helper sequencing machinery from the intermediate iteration (2026-07-23 — added a `bootHelperQueue` on the server and a `next_boot_helper` handler so onboarding cards trickled in one-per-tap) is now **dormant**: `startBootHelperSequence` call in `enter_chat` is commented out (one line). Root's own chunk 0 becomes the eager pre-tap onboarding card, fired from `handleChatReady` via a new `primeRootReading` helper. All the machinery remains in place for a one-line re-enable if we ever want a supplementary boot batch again.

Root and Settling authored per user's copy:
- Root (0): welcome text + hint "Tap the ButterflyDreaming node below for its next message to you"
- Root (1): "First just browse …" + hint "Tap once more to see a connected node - then just keep tapping!"
- Settling: mindfulness copy (dropped the outdated "Now double click to find the Conversations node") + hint "When your ready tap the Settling Node to see its connection."
- Conversations: body updated to swap "Remember double click (or tap) to journey on..." for "If you want to retrace your steps you can use the Back button (top left) or the breadcrumbs bar."

**Polish batch (`52a79bd`, same day):**
- **Breadcrumb chips → single-tap navigate** (buddyCy + youCy). Same one-gesture model as main canvas; retired 8 pending/timer state slots.
- **`.text-reading` class** on TextNode chunk cards dims head + hint to 0.5 opacity so the actual verse/prose is the star during reading.
- **Newest chunk spotlit, priors dimmed** — inline `el.style.opacity = 1` on the current chunk, `0.4` on demoted priors. Managed via inline style rather than CSS class because `createCard` writes an inline `opacity: 0.85` on every card at creation, and inline beats class-based rules on specificity (documented as a gotcha in [[chunked-ux]] memory G6 for future traps).
- **Player-radio gate reads `readingState`** — `updateSendBtn` also inspects the currently-being-read node's text (via `readingState.nodeId`), so tapping a `bd_V_Kolam_*` module TextNode surfaces the Player radio again. Under the chunked UX the node text no longer lives in the top local textarea, so the old textarea-only check was missing it.
- **`insertNodeChunkAsCard` takes the node** (was `meta`) so it can build a useful head label for TextNodes via `title`/`source_text`/`name` fallback — TextNode chunks previously fell through to a "(node)" placeholder.

### Small polish along the way

- Chat card node-insert prepends `<name>: ` (or under the chunked UX, moved into the card head as `<name> (N)`).
- Top-level Family nodes: 80×33 oval → 60×60 circle. Conversations Entry node: 68×68 default ellipse → 88×76 hexagon (2:√3 ratio for equal sides). Shape carries the tier signal without relying on colour, per the reduced-colour-vision preference.
- `hasNavDescendants` uses direction-agnostic `connectedEdges` — the CF/SF replacement loops force edge source/target to canonical sides, so `outgoers` returned zero for every SubFamily and wrongly said "no further descendants".

### Reversal path

Each landmark commit reverts cleanly with `git revert`. All DB writes went through `bd_tool.js write` with auto-backup, so `backups/` has recoverable snapshots. Two dormant subsystems (boot-helper queue on the server, `bootHelperMoreAvailable` gate on the client) remain intact — never in the way, always available to re-enable.

---

## 2026-07-17/18 — EV extracted to its own repo + music player + ai_read scaffold

**Landmark commits (BD side):** `0d2045c` (BD → Pages URL) → `0dfba8b` (retire Prev/Next + API-dependent code) → `345545d` (name in Copy Link payload + display) → `3583c04` (amber Copy Link) → `50ddc3f` (inline music player) → `e47f237` (nav_nodes ai_read scaffold).

**Landmark commits (bd_V_Kolam repo, new):** `a03d5e6` (initial: preview.html + visual_module.html + README + CC0 LICENSE) → `00762ca` (Prev/Next retirement companion) → `8b072ef` (source-context node-name companion) → `87f3916` (amber Copy Link companion) → `39eb95a` (music player + 3 mp3s).

**What shipped, by theme:**

### EV → its own GitHub repo (public, CC0)

New repo `github.com/wrcstewart/bd_V_Kolam` — public, CC0-1.0 licensed, served via GitHub Pages at `https://wrcstewart.github.io/bd_V_Kolam/preview.html`. Contains `preview.html`, `visual_module.html`, README, LICENSE, `.gitignore`.

Repo name preserves the internal module id exactly (underscores + capital V) for grep consistency. Pages URL is case-sensitive.

BD's `viewer.js` `standaloneBaseUrl` swapped from the localhost URL to the Pages URL — all three deep-link paths (Jump-to, Copy-Link-to, BD-self Copy Link) now produce URLs anyone on any network can open. EV → BD direction unchanged (was already targeting the Cloudflare tunnel at `graph.virtualfictions.uk`).

### API-dependent code retired on the EV side

Everything that assumed a co-hosted BD Express server got deleted:

- ◀ Prev / Next ▶ buttons (relied on `/api/module-sibling`)
- `navigateSibling()`, `goToVirtual()`, `updateEvNavState()`, `evPrevBtn`, `evNextBtn`
- `fetchModuleDefault()`, `loadModuleDefault()` (relied on `/api/module-default`; DEFAULT_SCRIPT fallback covered the cold-boot no-params case anyway, but every load logged a stderr 404)
- `virtualStart`, `atVirtualStart` state (only used by navigateSibling)
- `moduleId`, `getModuleIdFromPath()` (only read by the retired fetches)

~163 lines removed. Kept: Freeze, Edit, source-context, sliders, textarea, Copy Link, invite panel, `?data=` arrival flow. All changes replicated in both preview.html copies (BD's `V_Kolam/` + the new bd_V_Kolam repo).

### Source-context now shows the node name

Reported: after moving to standalone EV, the bottom-bar source-context text showed only `"bd_V_Kolam"` (module/gateway label) even when the sender was on `bd_V_Kolam_2` — losing the `_2` identifying the specific node.

Fix: added `name` to the Copy Link payload in BD's `buildExternalWebsiteUrl` (was missing); EV's `renderSourceContext` now displays `name` alone when present (node names already carry the module prefix, so pairing with source_text read redundantly). Falls back to `source_text — title` for nodes without `name` (section-title TextNodes etc).

### Amber Copy Link

EV's side-panel Copy Link (the primary sharing action, directly below the script textarea) was inheriting `.action-bar button`'s teal-outline default, indistinguishable from Copy / ↓ / ↑. Given filled amber (`#a07820` bg, dark text, bold) to stand out. Same palette as the invite panel's `#bd-enter-btn`.

### Inline music player

Added to the right end of `#bd-bar` alongside Freeze/Edit/source-context: `<select>` track picker → play/pause button → `<audio preload="none">`. Three tracks hardcoded (EV has no server-side file discovery like BD does): `D_ChineseSad1.mp3` (63 MB, default), `A_GreatWall.mp3` (57 MB), `A_QiuFengCi.mp3` (844 KB).

`preload="none"` + lazy `src` assignment (only set on first play) is load-bearing — otherwise every fresh EV load would eagerly download ~120 MB.

The three mp3s pushed to the bd_V_Kolam repo. The two ~60 MB files tripped GitHub's 50 MB soft warning (`GH001: Large files detected`) but pushed successfully — well under the 100 MB hard limit. **No Git LFS needed at this scale.**

### nav_nodes_text.md ai_read scaffold

One-off transform: appended empty `%%bd_ai_read [ / %%bd_]` scaffolds to every block that didn't already have one. Opening + closing on their own lines with a blank between so a curator can just type between them. 171 got added; Root (which had one inline) untouched. Canonical form used, so sync-time normalisation is a no-op — what you write is exactly what lands in `node.text`.

Script at scratchpad `add_ai_read_scaffold.js` — one-off, not committed.

### Two-copy drift management

`preview.html` + `visual_module.html` + the three mp3s now exist in TWO places (BD's `V_Kolam/` + bd_V_Kolam repo root). User's stated preference (2026-07-17): keep both copies, manage the push manually.

Sync workflow: edit BD's copy first (all tooling geared there), `cp` overwrite EV's copy, `diff -q` verify byte-identical, commit + push both repos.

**Related memory:** [[ev-standalone-deployment]] — new, comprehensive doc. MEMORY.md index refreshed.

---

## 2026-07-17 — @flag review workflow + :User retired + Player gated + URLs stripped

**Landmark commits:** `540b46b` (sync-helpers @flag gate) → `de85344` (retire :User nodes) → `fbad529` (backfill-urls) → `f36cd78` (multi-block write + dump-nav-nodes + nav_nodes_text.md) → `aeb2115` (Player visibility gate + deep-link URL strip) → `7fdf7bc` (extractor: line-walk not paragraph-split).

**What shipped, by theme:**

### Bulk-review workflow

- **`@flag update_this: true|false`** directive now recognised by both `sync-helpers` (per @hub/@helper block) and the newly-multi-block-aware `write` command (per @match/@set block). CREATE (node doesn't exist yet) always applies. UPDATE (node exists) only applies when the flag is `true`; otherwise skipped and reported. Flags auto-reset to `false` after apply — file returns to a "no pending edits" state. Test on 6-block helper_messages.md: flipped `helper-nav-hint` to true, added a comma, sync applied 1 + skipped 5, flag reset to false in the .md.
- **`write` extended to multi-block** — `---` divider between blocks, same @match/@set format. `parsePatch` retired in favour of `parsePatchesFile`. `@match title` added as third-tier identity (url > name > title) for section-title TextNodes.
- **`backfill-urls`** subcommand — corpus-wide UUID identity coverage for `:Cluster` + `:Family` (default target labels). One round-trip: query candidates by `id(n)` (Memgraph doesn't have `elementId()`), JS generates UUIDs, one `UNWIND'd SET`. Applied to 126 nodes (120 Cluster + 6 Family). Corpus is now url-keyed everywhere except 84 empty orphan nodes (separate cleanup deferred).
- **`dump-nav-nodes`** subcommand + **`nav_nodes_text.md`** — 172-block file at repo root covering every Root + Entry + Family + Cluster + gateway/section-title TextNode (content-chunk TextNodes deliberately excluded). Each block carries `@match url` (always), `@match name` where present, `@match title` fallback for section-titles, `@flag update_this: false`, and `@set text:` with current text. Ready for the user's periodic review pass.

### Architectural cleanup: `:User` nodes retired

Server was creating a `:User` node in Memgraph on every socket connect purely to inherit an integer from `id(u)` into the viewer_id string. Leaky (~42 orphans had accumulated across dev iterations when purge timers died with their process). Now `viewer_id = 'N_' + crypto.randomUUID().split('-')[0]` — 8 hex chars, globally unique, in-memory only. `executePurge` no longer touches the DB.

Boot chain also gains `purgeStaleUsers()` chained after `pingMemgraph`: `MATCH (u:User) DETACH DELETE u` — one-off cleanup deleted the 42 orphans; a cheap no-op on every subsequent boot.

**Principle codified by user:** "no nodes in Memgraph for non-obvious architectural reasons".

### Memgraph id() vs elementId() gotcha

Discovered live: `elementId()` is Neo4j-only, Memgraph doesn't implement it. Memgraph uses `id()`. AND `id()` returns a numeric id that shares its space with relationship ids, so a bare `WHERE id() = X` could false-match either. Rule now codified: always scope MATCH patterns to nodes-only via `MATCH (n)` before the WHERE clause. Correct form:

```cypher
MATCH (n) WHERE id(n) = $nid SET n.url = $url
```

Never `MATCH () WHERE id() = X`. User's warning materialised on my first backfill-urls draft (used elementId — parse error `Function 'elementId' doesn't exist`); the corrected `id()` form runs everywhere in bd_tool.js writes.

### Player mode gated on module-in-top-card

Was previously always-enabled from boot. Now hidden AND disabled by default; visible + enabled only when the top local card's text contains a `%%bd_module` directive. Extends `updateSendBtn` (already called from every top-card mutation) with a regex check + label toggle. If user is currently in Player mode and the module disappears from the top card (e.g. new empty Local card created), a `bd:force-nodes-mode` custom event fires and init()'s listener calls `setViewMode('nodes')` to surface the graph.

### Deep-link URLs stripped to latest module block only

Cards accumulate paragraphs from every node-tap (each separated by `\n\n` since 2026-07-16). Previously, deep-link URL builders baked the whole card into the payload's `script` field, leaking "text from previous browsing". Now they call new helper `extractLatestModuleScript(text)` which returns just the latest module-script block.

Algorithm — LINE-WALK not paragraph-split (per user question: why require a blank line above the `%%bd_module` marker?):

1. Find the last line matching `/^%%bd_module\s+\S+/`
2. Walk forward, keeping every line while EITHER it starts with `%%bd_` OR we're inside an open `%%bd_score [ … %%bd_]` block (blank lines allowed inside score)
3. Stop at the first line that's neither a `%%bd_` directive nor inside an open score block

The module's own directive syntax is the boundary. Handles: no-blank-above, blank-inside-score, trailing-prose-cut, multiple-modules-last-wins. Verified with a five-case smoke test.

**Related memory:** [[bd-tool-and-helper-messages]] amended with all today's tool + workflow additions; [[deep-link-v2-moderation]] amended with the Player gate + URL strip; MEMORY.md index refreshed.

---

## 2026-07-16 — bd_tool.js + Helper Messages in DB (big infrastructure day)

**Landmark commits (chronological):**

- Chat polish: `3292412` (System card head = Root yellow #FFD700) → `1852f50` (accumulated card inserts get paragraph separators) → `ec7911b` (bot-context curator/user fork on chat side) → `df58afb` (card head labels: N=k → Local(k), Remote(k)) → `39cdc9f` (Remote label carries N.M inside brackets) → `d6695ad` (System → Helper (N.M))
- Onboarding text + helper text tweaks: `bd37458` (Helper 0.1 rewrite mentioning Helper/Remote roles) → `7235349` (dropped boot Helper 0.2 status; added on-Join no-partner message) → `367c4fb` (on-pair "successfully partnered" helper) → `1dcfe67` (Helper 0.2 navigation gesture)
- Button label reframe: `7c62c7a` (Remote Chat / Local Only) → `260af48` (idle → Join Remote to match helper text) → `9ae3d39` (toggled → Say: Bye)
- Card placement: `06b1e85` (helper cards strict newest-on-top, drop the dock-below-local rule)
- Infrastructure: `eb2c337` (bd_tool.js CLI: read / read-id / labels / cypher / write-stub) → `40aa6ac` (write from .md patch; Settling text fix as proof) → `78b20bf` (sync-helpers subcommand: parse @hub/@helper blocks, auto-generate url, write back into .md) → `de2f7ef` (helper_messages.md source-of-truth) → `c7be29b` (first sync — 6 nodes + 5 edges + 6 urls back into .md) → `f65910e` (server integration: retired 4 hard-coded string constants, 7 send sites now sendHelperByName from DB-loaded cache) → `0147aed` (wording iteration proof — flatten paragraph break in no-partner-waiting) → `952ebc8` (backup subcommand — DUMP DATABASE → replayable .cypher)

**Chat panel polish (the visible bits):**

- **System card head colour** — was `#2a2a00` (dim yellow, easy to miss). Now `#FFD700` — the same gold used for the Root node in the graph, with `#1a1a20` near-black text so luminance contrast passes (`[[user-colour-vision]]`).
- **Paragraph separation for accumulated inserts** — multiple node-taps into one local card used to jam together with single-newline separators. Now `\n\n` between inserts, and any `%%bd_ai_read [ … %%bd_]` block inside the incoming content gets a blank line before and after so it reads as its own paragraph.
- **Bot-context curator/user fork** — chat-side inserts now respect the same rule as `setSystemText` on the (dormant) default panel: with `#dev-code` non-empty, `%%bd_ai_read [ … %%bd_]` un-normalises to `[ … ]`; without it, the block is stripped entirely. Ordering (paragraph-normalise FIRST, then apply fork) matters.
- **Card head labels reframed** — `N=1` / `N=2` → `Local (1)` / `Local (2)`; partner cards `1.1` / `2.3` → `Remote (1.1)` / `Remote (2.3)` (N.M inside brackets preserves the compose-card association from the old `communications.md §4.1` scheme); system cards → `Helper`, then `Helper (N.M)` matching Remote's scheme (0.1 / 0.2 for boot-time messages that arrive before Local (1) exists).
- **Helper cards strict newest-on-top** — dropped `top.el.after(sys.el)` docking rule; helpers now prepend at the top like Local and Remote. `[[system-card-placement]]` memory marked superseded.

**Onboarding text tweaks:**

- Helper (0.1) rewrite mentioning both Helper and Remote roles
- Boot-time "Partner not available — please wait." card removed (was firing unconditionally to every arrival before they'd expressed pair intent)
- New helper: NAV_HINT ("Remember one click…") as Helper (0.2)
- New helper: NO_PARTNER_WAITING when user presses Join with no one waiting
- New helper: PAIRED sent to both sides on pair completion

**Button labels reframed:**

- Idle: `Chat` → `Join` → `Remote Chat` → **`Join Remote`** (final; kept for consistency with NO_PARTNER_WAITING helper text referencing "if someone remote presses Join")
- Toggled (waiting/paired): `Leave` → `Local Only` → **`Say: Bye`** (final; farewell framing)

**bd_tool.js — new CLI at repo root:**

```
node bd_tool.js read <name>
node bd_tool.js read-id <elementId>
node bd_tool.js labels
node bd_tool.js cypher <query> [<paramsJSON>]
node bd_tool.js write <patch.md> [--dry-run]
node bd_tool.js sync-helpers <helpers.md> [--dry-run]
node bd_tool.js backup [<outPath>]
```

Talks Bolt to localhost:7687 (same as server.js). JSON on stdout, progress/errors on stderr. `disableLosslessIntegers: true` so Integer values arrive as plain JS numbers.

`write` patch format: `@match url|name: <value>` picks target (url preferred), `@set <prop>: <value>` writes (inline or multi-line up to next `@` / EOF). Prose ignored — reads as a normal .md doc. Refuses ambiguous @match, no-match. Proof: `patch_settling_text_fix.md` fixed `tbottom` → `bottom` and stray spaces in the Settling Entry node.

**Helper Messages architecture (the big one):**

- New node kinds: `:HelperHub` (one, `name: 'Helper Messages'`), `:HelperMessage` (one per helper, `{ name, title, trigger, text, url }`)
- New edge type: `:CONTAINS_HELPER` from hub to each message
- New source-of-truth file: `helper_messages.md` at repo root — one hub declaration + N helper blocks separated by `---`
- `sync-helpers` subcommand parses the .md, upserts nodes (identity by url, then name), ensures edges, auto-generates urls on create and writes them back into the .md so the file becomes durable-identity source of truth
- Server side (`server.js`): new `helpersByName` cache Map, `loadHelpers()` reads all HelperMessages at boot chained after `pingMemgraph`, `sendHelperByName(userId, key)` replaces the old `sendSystemCard(userId, HOW_TO_TEXT)` pattern at 7 send sites
- Retired 4 hard-coded string constants + 2 inline `'Partner disconnected.'` literals
- Wording iteration is now: edit .md → sync-helpers → restart server. No code changes for wording tweaks.

Current 5 helpers: `helper-how-to`, `helper-nav-hint`, `helper-no-partner-waiting`, `helper-paired-success`, `helper-partner-disconnected`.

**Backup:**

`node bd_tool.js backup` dumps whole graph via Memgraph's `DUMP DATABASE` → `backups/memgraph_YYYY-MM-DD_HHMMSS.cypher`. First backup 3037 statements, ~810 KB. `backups/` in .gitignore.

Restore recipe: `mgconsole … < backups/memgraph_….cypher` against an empty Memgraph.

**Related memory:** [[bd-tool-and-helper-messages]] (new comprehensive doc); [[system-card-placement]] flagged SUPERSEDED.

---

## 2026-07-15 (part 2) — Deep link generation + content-moderation ops

**Landmark commits:** `9c9c5fd` (BD-self Copy Link + action bar reshape) → `7003273` (add node_id — WRONG identity choice) → `e75af6e` (revert; node_url is the durable UUID) → `4d57e71` (Op 1: receiver-gate payload.script on isModuleTarget) → `c88c9f1` (Op 2: EV textarea readonly) → `c63529c` (deep-link arrival breadcrumb seed Root→target) → `2029353` (chip font 9→8) → `3b5cf70` (chip width +5% + Back / Root exit Player mode) → `9deb2a3` (EV "Should I update the script?" dialog) → `ca73e74` (Op 3: EV sliders no longer auto-write textarea) → `dc4f034` (dialog extended to BD's three Player-mode share buttons) → `bffacaf` (wording: "settings may have changed", not "drifted").

**What shipped — three connected threads:**

### 1. BD-self Copy Link button + action-bar layout squeeze

New `#copy-link-btn` on BD's action bar generates a URL back to BD itself (`window.location.origin + "/?data=..."`) carrying the same payload shape as the EV Copy Link. Same three-rung clipboard fallback (async → execCommand → visible textarea). Old New Card lost `margin-left: auto` and moved next to ↑; both New Card and the new Copy Link use two-line labels (`New<br>Card`, `Copy<br>Link`) so each stays narrow enough for the iPhone action bar.

Receiver flow uses `handleReturnFromStandalone` — same code path that already handles EV → BD arrivals.

### 2. Deep-link identity: `node_url` (UUID-based), not Neo4j elementId

Tried using Neo4j's elementId as a "stable id" (commit 7003273). Reverted the next commit — the project already has a durable UUID-based identity: `node.data('url')` = `'butterflydreaming.org/n/<uuid>'`, set at node creation via `crypto.randomUUID()` in the MM1+ migration scripts. Neo4j elementId is DB-instance-scoped and regenerates on reimport — wrong tool for durable share links.

Coverage gap flagged: legacy corpus TextNodes predate the UUID convention and have no `url`. BD-self deep links to those fall through and no-op. Backfilling `url` on the legacy corpus is a data-side migration task, not yet scoped.

### 3. Content-moderation architecture (Ops 1-3 + confirm dialog)

Threat model: users typing free-form text into producer surfaces → Copy Link → receiver applies content as if authoritative. Not a code-injection concern (no eval / DOM injection) but a **content-curation** one — the corpus is curated; chat cards and scripts shouldn't leak arbitrary text through shared URLs. User's framing: "layered security screen will filter engineered URLs anyway; this is more because editing belongs in BD not EV" — the fix here is separation of concerns.

**Op 1** — BD's `handleReturnFromStandalone` computes `isModuleTarget = !!(target.data('hasModuleScript') || parseModuleId(target.data('text')))` and branches:
- **Module target** → payload.script is trusted (producer's UI, post-Ops-2/3, ensures it's slider-derived). Full existing flow: shadow node.text, original DB script on N=1, payload script on N=2, auto-Player.
- **Normal target** → payload.script is IGNORED. Navigate to node, populate top card with node's OWN DB text (mirrors a manual tap). Stay in Nodes mode. Sender's typed chat drops on floor.

**Op 2** — EV's script textarea gets `readonly` attribute. Keyboard editing rejected. Sliders write to `.value` programmatically (`readonly` doesn't block JS assignments). Color slightly desaturated + `cursor: default` as read-only cues.

**Op 3** — EV sliders no longer auto-write the textarea. Previously `stepControl` did `textarea.value = writeDirective(textarea.value, ...)` making the textarea a live mirror (Op 1/2's protection would have been hollow). Now sliders update `currentScript` (module-scope mirror) and post that to the module; textarea holds only the LAST COMMITTED script (from loadScript, ↑ Receive, or ↓ Send). User commits accumulated slider + drift state to the textarea by pressing ↑ or accepting the update-script dialog.

**Update-script dialog** — fires from both EV Copy-Link buttons AND (in Player mode) all three BD share buttons (`#jump-to-ext-btn`, `#copy-link-to-ext-btn`, `#copy-link-btn`). Same wording, same shape, same `localStorage.bd_ev_copylink_updatemode` key (BD + EV share an origin, one preference applies). "Yes, update" fires `bd_script_request` to the module, awaits `bd_script_response` (500ms timeout), then runs the copy — existing top-level handler updates textarea (EV) / focused card (BD), promise resolves, copy fires with fresh source. Non-Player-mode BD Copy Link skips the dialog entirely (normal-node share, receiver ignores script anyway).

### Receiver arrival UX polish

- **Breadcrumb seed** — after `enterNode(target)`, `#cy-you` gets two chips: `Root` and target, connected by an amber curved edge (`.deep-link-hop`, `curve-style: unbundled-bezier`, control-point-distance -11px). Signals "we jumped here, we didn't walk step by step". Required exposing `addYouChip` from setupInteractions.
- **Chip typography** — width 60 → 63 (+5%), font 9 → 8 (~10% smaller). Edge characters no longer clip.
- **Back button + Root chip exit Player mode** — two supplementary listeners in init(). Without them, `restoreState()` / `expandToNode(root)` fired correctly but the graph update happened UNDER the module iframe — user saw nothing. Now Back and Root taps surface the graph.

### Wording note

Dialog body originally said "The visual may have drifted…". User pushed back — "drifted" is jargon tied to the specific angle-drift feature. Changed to "The settings may have changed since the last sync…" in both origins.

**Files touched:**

- `viewer.js`: `buildBdSelfUrl`, `isModuleTarget` branching, breadcrumb seed, Back/Root mode exits, `withUpdatePrompt` + `requestModuleSyncBD`, dialog wiring for 3 buttons, `addYouChip` exposed
- `index.html`: action bar reshape, `#copy-link-btn` new, radios `disabled` attr removed, dialog markup
- `style.css`: two-line button styling, `.modal-*` rules, chip width/font tweak
- `V_Kolam/preview.html`: `<textarea readonly>` + colour/cursor cue, `stepControl` uses `currentScript`, `bd_script_response` + `sendBtn` also update `currentScript`, dialog markup + CSS + JS, `withUpdatePrompt` + `requestModuleSync`, dialog wiring for 2 buttons, header comment updated

**Deferred:**

- Backfill `url` property on legacy corpus TextNodes (data-side migration)
- Wrap EV's `#bd-enter-btn` (Jump to BD, same-tab) in the update-script dialog — semantics of dialog-on-navigation weren't obvious enough to just do
- ESC / click-outside dismiss on both dialogs
- UI-visible "reset preference" (currently DevTools-only via `localStorage.removeItem`)

**Related memory:** [[deep-link-v2-moderation]] (new comprehensive doc); [[mm1-amendment]] updated with second-amendment note; [[always-on-chat]] unchanged but interacts (unlocking Player at boot is what made step 6's auto-Player always-fire, which Op 1 then re-gated).

---

## 2026-07-15 — Chat always on; Chat button → Join / Leave

**Landmark commits:** `893e9af` (UX simplification) → `fd43b45` (onboarding line).

**What shipped:**

- **Chat panel is now permanently active from page load.** Previously the user arrived in a "browse-only" state; the Chat button gated chat mode, Player mode, and pair queue simultaneously — meaning users couldn't try Player or see chat panel until they entered the pair queue with a curation code. Now the panel is visible immediately, populated with the how-to + status system cards, ready for a real N=1 local card to compose in.
- **Nodes / Player radios enabled from boot;** EV "Extend / Jump to / Copy Link to External Website" invite panel appears the moment a user picks Player — no pair required.
- **Chat button renamed Join / Leave** and only manages pair state. Label flips based on `pairingState.active || pairingState.waiting`. Curation code still required for arriver; same-device refusal still enforced (MM3 mechanics untouched).
- **No auto-requeue when buddy leaves.** Previously, on `buddy_disconnected`, client auto-re-emitted `ready_to_pair`. Now the button reverts to Join and the user must press again to try another partner. Matches the opt-in-both-directions model.
- **N=0 hidden ghost card removed.** Server's `chat_ready` still fires (once, right after boot-time `enter_chat`); client's `handleChatReady` still runs and creates the visible N=1 directly. No more hidden serial-0 placeholder.
- **Onboarding demoed live.** `HOW_TO_TEXT` in server.js gains "Try it out now — select and copy this line!" — turns the how-to card itself into the demo target for the OS-copy card-lift mechanism (which was already wired but invisible to new users).

**Files touched:**

- `viewer.js`: `chatModeActive` initial `true`; `pairingState.waiting` added; boot activation block after ws connect (chat panel active, enter_chat emit, radios/Copy Down unlocked, Join label, positionCyEl rAF); `toggleChatMode` (~60 lines) replaced by `togglePair` + `updateJoinButtonLabel` (~30 lines); all four pair-state handlers now sync button label; `handleReturnFromStandalone` step 4 removed; step 5 (`handleChatReady` force-call) preserved.
- `index.html`: `#chat-btn` label `Chat` → `Join`; `disabled` attr removed from radios + `#copy-down-btn` (JS boot still enables them; removing from HTML prevents flash). Cache-bust `viewer.js?v=401`.
- `server.js`: `HOW_TO_TEXT` extended with the try-it-now sentence. No behaviour change to any handler.

**Discovered but deferred:**

- **OS-copy card-lift mechanism was already wired but invisible.** Every card body listens for `copy` (via `handleCardCopy`), and any copied text auto-appends into the top local card. Users didn't discover this — hence the new demo line. Considered adding a visible per-card lift button; user preferred to leave the wire alone and add the invitation line to onboarding first.
- **Dead code left in place** for now: `ensureLocalCard` function + destructure slot; stale comments referencing `toggleChatMode`; `#default-panel` in HTML (always hidden via sibling selector). All safe to prune in a follow-up once the new UX is settled.

**Behaviour verification:**

Test flow on reload — page loads → chat panel visible with system cards → Player radio works → EV invite panel appears in Player mode → Join button queues for pair (with optional curation code) → Leave button unpairs / walks out of queue → buddy disconnect returns solo user to Join without auto-requeue → same-device refusal keeps chat panel active (was already the case pre-2026-07-15, now the same is true for `code_required` too).

**Related memory:** [[always-on-chat]] (new); [[project-pairing]] amended for opt-in / no-auto-requeue; [[chat-panel-state]] chat-toggle sections marked superseded; [[n0-ghost-protocol]] marked superseded; [[mm1-amendment]] "Pair button removed" note flagged as reversed.

---

## 2026-07-12 — MM3 amendment: BD invite panel + cross-tab kick

**Landmark commits:** `5ba9550` (part 1 scaffolding) → `4ad6b8d` → `72f3c64` → `9375167` (part 2 button wiring) → `e2aa7ec` (BroadcastChannel kick — later reverted) → `e864288` (cookie-based kick, final).

**What shipped:**

- **BD viewer now has its own invite panel** — reciprocal of the EV's "Butterfly Dreaming" panel. When you enter Player mode on a media node, a small panel materialises to the right of the module's stepper column:
  ```
  Explore
  [ Jump to ]
  [ Copy Link to ]
     *External*
     *Website*
  ```
- **Jump to** opens the standalone EV in a **new tab**, carrying the current node's script + node_url + source_text + title as a `?data=` payload. BD tab lives on so the chat/pair session isn't lost.
- **Copy Link to** writes the same URL to the clipboard with the three-rung fallback (async → execCommand → visible textarea).
- The action-bar's old `#copy-link-btn` was **removed** — that action moved into the invite panel. `buildExternalWebsiteUrl()` in `viewer.js` is now the single URL builder for both buttons.
- Canvas inside the module iframe **snugs against the left of the module column** on desktop (previously there was a huge gap between the square canvas and the 220-px control column). Achieved with `justify-content: flex-end` on `.canvas-wrapper`.
- **Media player** now appears immediately when the file list arrives from the server — no longer gated on navigating to the "Settling" node.

**Cross-tab kick — anti-gaming:**

Discovered mid-session that when a user does Jump-to → EV → Jump-in-back, the returning tab is a *new* BD WebSocket, and their original BD tab is still alive. That's two BD sessions on one device, enough to pair with yourself and defeat the two-user chat/save premise.

Fix: server-side `bd_device_id` cookie (per browser, 7-day Max-Age, UUID, only issued on GET / or /index.html to avoid asset-request races). Server tracks `deviceIdToWs: Map<deviceId, ws>`. On any new WebSocket connection whose device_id matches an existing entry, server sends `{type: 'kicked_by_newer_tab'}` to the old ws then closes it. The kicked client shows a specific session-expired overlay.

Initial attempt (commit `e2aa7ec`) used `BroadcastChannel` — worked but is same-origin only, so would break the moment the EV moves to GitHub Pages. Reverted and replaced with the cookie approach (`e864288`), which is origin-agnostic (cookie belongs to BD's origin regardless of where the browser navigated from).

**"Some trouble" bypass:** clear cookies, use incognito, or a second browser. Per user's explicit acceptance bar — same-device gaming becomes annoying enough not to be trivial, no tighter than that.

**Non-obvious gotcha:** `ws.on('close')` must **identity-check** the map entry before deleting (`if (deviceIdToWs.get(ws.deviceId) === ws) delete`). Without this, a fast kick+reconnect race can have the kicked-ws's later close event clobber the newer replacement entry.

---

## 2026-07-11 — MM2 amendment: hasModuleScript + EV button strip

**Landmark commits:** `a44a751` (plumbing) → `fdd2a7a` (EV button strip) → `9e466a1` (TDZ fix) → `cae1bb5` (virtual position) → `dd57ddd` (chat two-card) → `3dce0b5` (media player always-on) → `a207e50` → `77f932f` → `f57b270` → `ee56425` (EV invite-panel iterations).

**What shipped:**

- **DB migration** via new `migrate_mm2.js` (user-run, same pattern as `migrate_mm1.js`): renamed `bd_V_Kolam_1` → `bd_V_Kolam_001`, `bd_V_Kolam_2` → `bd_V_Kolam_002` (3-digit zero-padded convention). Set `hasModuleScript = 'bd_V_Kolam'` on both. Created two Memgraph indexes: `:TextNode(hasModuleScript)` and `:TextNode(created_at)`.
- **Two new HTTP endpoints** in `server.js` (the first HTTP routes in the codebase — everything else was WebSocket):
  - `GET /api/module-default?module=<id>` — returns the first content node by min(seq), plus `isFirst` (always true) and `isLast` (true iff module has one node).
  - `GET /api/module-sibling?node_url=<url>&direction=next|prev` — returns adjacent sibling under the same `hasModuleScript`. Uses a LIMIT 2 idiom in the Cypher: 1 row back means we're at the boundary in that direction, 2 rows means there's more beyond.
- **`bd_param_update` message type** added to `V_Kolam/visual_module.html` — lets a host harness set a single directive value directly instead of rewriting the whole script. Used by the EV's Freeze button (angle_drift → 0 and back). Adds a `<name>-slider` id lookup with an `input` event dispatch so `handleControlChange` fires unchanged.
- **External Viewer basic mode.** `preview.html` now starts with `body.ev-basic` — side panel (textarea + steppers) hidden by default. Bottom bar shows only:
  ```
  [Freeze] [Edit] [◀] [▶]   <source context>
  ```
- **Freeze**: `bd_param_update {angle_drift: 0}`, stores prior drift for restore, silently clears on any script swap.
- **Edit**: toggles `body.ev-basic` — side panel materialises with textarea + steppers.
- **◀ / ▶**: fetch `/api/module-sibling`, load response, `updateEvNavState(isFirst, isLast)` disables the boundary button.
- **Virtual "position 0" for `?data=` arrivals.** When EV loads with a `?data=` payload, that payload is cached as `virtualStart` and treated as slot 0 of the navigation list. DB siblings occupy slots 1, 2, 3, ... ◀ from the first DB sibling returns to virtual (so a user's edited-script arrival state stays reachable after browsing away).
- **Chat panel dual-card on `?data=` return.** When BD viewer receives a `?data=` return-from-standalone, the chat panel now shows **two** cards: the original DB script on N=1, the incoming (edited) payload script on N=2 (newest on top). Skipped when the two scripts are identical.
- **Media player always visible** — no longer gated on navigating to Settling. Opens immediately when the file list arrives.
- **`loadScript(script, meta?)` central function** in `preview.html` — used by initial-load, ?data= decode, Prev/Next, Copy Down. Central place for future script-application changes.
- **BD viewer default-node fallback rewritten structurally** — `handleReturnFromStandalone`'s fallback for missing `node_url` now uses `hasModuleScript + min(seq)` rather than a `moduleId + '_1'` name match. Robust to any naming change (was going to silently break the moment `_1 → _001` happened).

**EV invite panel iterations** (afternoon session): initially had "Jump In" alone → then added Copy Link → then removed Copy Link (redundant with URL bar) → then restored Copy Link with new naming ("Jump to Butterfly Dreaming" / "Copy Link to Butterfly Dreaming") so the italic "Butterfly Dreaming" line below acts as a shared object of both verb-buttons. Muted amber palette instead of bright gold. Text shortened from "You can use our Butterfly Dreaming Platform to explore context, collaborate and save" → "You can use our Platform to explore, collaborate and save".

**Non-obvious gotcha (worth remembering):** A `function` declaration hoists but its **body** doesn't. `updateEvNavState` closed over `evPrevBtn` / `evNextBtn` `const`s declared later in the file. When `loadInitialScript`'s `?data=` branch called it synchronously, the `const`s were still in TDZ → ReferenceError. The surrounding `try/catch` swallowed it and logged (misleading) `preview: failed to decode ?data param`. Actual decode had succeeded; the throw only interrupted the nav-state update, but the flow then fell through to `loadModuleDefault` which overwrote the payload with `bd_V_Kolam_001`. Fix: `updateEvNavState` now looks buttons up via `getElementById` at call time (no closure). See `feedback_tdz_destructure.md` for the general pattern.

---

## 2026-07-10 — server + tunnel restart after machine shutdown

No code changes. Helped restart local `node server.js` (killed a ghost process holding port 8080) and `cloudflared tunnel run` after machine reboot. Config at `~/.cloudflared/config.yml` unchanged; tunnel maps `graph.virtualfictions.uk` → `http://localhost:8080`.

---

## 2026-07-05 — MM1 amendment: media-module naming + return-from-standalone

**Landmark commits:** `588846e` (registry + URL rename `/visual1` → `/bd_V_Kolam`) → `5ee507d` (Copy Up enables on auto-load) → `bc2cf3c` (initial return-from-standalone) → `a3b577c` → `ebf4f15` → `1938a6e` (return-flow race-condition fixes) → `0ddc8b4` → `09ba3c5` (default-node fallback).

**What shipped:**

- **Module identifier convention** — every module now has a stable text id like `bd_V_Kolam` (BD platform prefix + type + module name). `%%bd_module bd_V_Kolam` in scripts.
- **`MODULE_REGISTRY`** in `viewer.js` maps id → iframe URL. Enables future multi-module support.
- **Strategy B auto-load** — entering Player mode on a media node auto-loads its script into the iframe (fast-path if same module, src-swap + await BD_READY if different). No need to press ↓ manually.
- **Full URL rename** `/visual1/` → `/bd_V_Kolam/` in the Express mount, the iframe src, and the Copy Link URL constructor. On-disk `V_Kolam/` directory unchanged.
- **Return-from-standalone flow.** When BD viewer opens with `?data=<base64 JSON>` in the URL (produced by the standalone player's "Enter ButterflyDreaming" button), viewer.js:
  1. Decodes the payload `{script, node_url, source_text, title}`.
  2. Finds the originating node by URL match.
  3. Locally overwrites `node.data('text')` with the payload script (so Player-mode auto-load uses the edited version, not the DB copy — not persisted).
  4. Engages Chat mode + populates the local card with the payload script.
  5. Engages Player mode → visual plays.
  6. Strips `?data=` from URL bar so a refresh doesn't re-fire (later reverted in dd57ddd to enable two-card chat display).
- **Pair button removed** — Chat button now toggles pair + chat + unpair as one action.
- **Curation-code gate** on pair completion (not on Chat press). Server: if `waitingUser` exists, arriver must send a valid code; otherwise queue silently. Solo dev testing works without a code.
- **`migrate_mm1.js`** — one-shot DB script for the initial `bd_V_Kolam` renames and CHILD/CLUSTER_REL setup.

**Non-obvious gotchas:**
- `V_Kolam/index.html` (thin relay) had `RELAY_UP` deliberately excluding `BD_READY` — fine when the viewer never needed BD_READY, broke silently under MM1.6's src-swap-and-wait path. Added `BD_READY` to `RELAY_UP`.
- `positionCyEl` was stamping `#visual-iframe` with `#cy.getBoundingClientRect()` — but in Player mode #cy is `.hidden` (display: none), so the rect is zero. Iframe collapsed to 0×0, module rendered blank. Guarded the stamp to skip on zero rect.
- `handleChatReady()` must be called synchronously in the return-flow before `setChatText` — the async chat_ready message from server hasn't arrived yet, so setChatText would land in the hidden N=0 ghost card instead of a visible N=1.

---

## 2026-07-04 — pair button rework, CHILD arrow symmetry fix, TextNode label priority

Merged into the MM1 arc. See `project_pairing.md` + `project_mm1_amendment.md` for the pair rework detail; `project_a42_visual_module.md` for the CHILD-symmetry fix (was: `handleGatewayClick` excluded CHILD edges from its show-set); label-priority fix (`name` wins over `source_text`, so `Kolam_1` renders as "Kolam_1" not "Visual Tests"). Also: attempted TextNode dedup by url (`95acef7`), reverted (`60eda62`) — dedup broke `handleGatewayClick`'s raw-elementId lookup. `cy` exposed on `window` for browser-console debugging.

---

## 2026-07-03 — Copy Link cross-app flow + standalone bd_bar

`3fef0b7` (Copy Link button in BD viewer) → `c6bd547` (preview.html decodes `?data=` envelope) → `6828974` (URL targets preview.html) → `6773772` (relocate button to #action-bar) → `779378c` (percent-encode base64 in URLs — silent `+ → space` bug) → `ef8ea01` → `3058633` (Copy Link prefers lastReadNodeId over activeNodeId) → `62ddef5` (standalone `#bd-bar` with source context + Enter BD) → `c8d809a` (Copy BD Link) → `7ff2131` → `3651ca1` → `c4a4d84` (three-rung clipboard: async → legacy execCommand → visible textarea).

Established the cross-app return-trip protocol and the three-rung clipboard strategy that lets Copy Link work on plain-HTTP LAN.

---

## Older work

Pre-2026-07-01 work — the initial A42 visual-module integration, the card-stack design, the chat panel — see the memory files in `~/.claude/projects/.../memory/`:
- `project_a42_visual_module.md`
- `project_a42_card_stack_design.md`
- `project_chat_panel.md`
- `project_layout_topology.md`

Or `git log --before='2026-07-01'` for the commit-level detail.
