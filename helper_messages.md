# Helper Messages — source of truth

All server-sent Helper cards, one .md file. Sync into Memgraph with:

    node bd_tool.js sync-helpers helper_messages.md

Idempotent — safe to run repeatedly. On the first sync each message
gets a fresh `url` (UUID) auto-inserted below its other directives;
that url then becomes the durable identity for future updates.

## Format

Blocks are separated by `---` on a line by itself. Each block is
either the single **hub** declaration or one **helper** message.
Non-directive lines outside blocks (like this prose) are ignored,
so the file reads as a normal markdown doc.

Inside a helper block:

    @helper name:    kebab-case-unique-id      (required, upsert key)
    @helper title:   Short human heading       (required)
    @helper trigger: loose English description (required; server-integration step maps to a code point)
    @helper url:     butterflydreaming.org/n/<uuid>  (auto-generated on first sync; leave off for new messages)
    @flag   update_this: false                 (2026-07-16: gate on UPDATE only.
                                                 Set true to push this block's edits
                                                 to the DB; sync auto-resets to false
                                                 after apply. CREATE for a new block
                                                 is always applied regardless.)

    Message body text — every non-directive line in the block is body.
    Blank lines become paragraph breaks in the rendered card.

## Hub

@hub name: Helper Messages
@hub url: butterflydreaming.org/n/40bc1c0c-17e1-4a55-9af9-a05e5c674bc8
@flag update_this: false

---

## how-to

@helper name: helper-how-to
@helper title: How-to
@helper trigger: boot — sent immediately on reader_ready as the FIRST card of the boot-helper sequence (see startBootHelperSequence). Root single-taps advance the sequence via `next_boot_helper`.
@helper url: butterflydreaming.org/n/254bc69a-89b6-4bf8-9780-64c699f93139
@flag update_this: false

Tap a node to search for inspiration for a possible conversation and edit if you wish. Organise on new cards if you wish. Select text and copy will insert it on a new card. Send your top card to the system's Helper for comment.

Tap for next message from me.

---

## nav hint

@helper name: helper-nav-hint
@helper title: Navigation gesture
@helper trigger: boot — sent as the LAST card of the sequence when the user single-taps Root after the how-to. (2026-07-24: double-tap gesture retired. 2026-09-01: the tap-again rhythm retired outright — under UNIFIED_FOCUS a node opens its text and its connections on ONE tap, so the old trailing "Tap once more to choose next node" exit cue described a gesture that does nothing. Replaced with the Local-button retrace line.)
@helper url: butterflydreaming.org/n/a50dbc87-45d8-4356-9bbd-54fc6597ff6b
@flag update_this: false

Every tap on a node opens its text and shows what it connects to, together. There is no second tap to make.

To retrace your steps, click the Local button above the graph.
