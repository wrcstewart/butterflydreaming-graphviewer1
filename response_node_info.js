// What the server tells a page about the node it has just opened.
//
// 2026-12-19, increment 1. Kept apart from server.js so the rule can be
// tested without a database or a socket.
//
//   settings    the frozen settings from response_settings.js.
//   curationOk  true when this message carried the right curation code.
//   node        what the database holds for the address, or null (nothing):
//               { top, closed, isText, gateway, sectionTitle, underInformation, hasText },
//               Only `top` and `closed` decide (2026-12-24); the rest are kept for the record.
//               all booleans. See buildNodeInfo for what each decides
//               (hasText is carried but decides nothing since 2026-12-20).
//   uuid        the node's uuid, already checked for shape by the caller.
// Returns the `node_info` message. It carries switches and numbers only,
// never text.
'use strict';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(s) { return typeof s === 'string' && UUID.test(s); }

// CURATOR ONLY. While `responses.curator_only` is true (the default), every
// response switch applies only to a connection that presents the curation
// code. That is how the author tries each step on the live site before any
// reader can see it.
function switchesFor(settings, curationOk) {
  const r = settings.responses;
  const open = !r.curator_only || curationOk === true;
  return {
    box:     open && r.box,
    sending: open && r.sending,
  };
}

function buildNodeInfo(settings, curationOk, node, uuid) {
  const sw = switchesFor(settings, curationOk);
  // WHICH NODES TAKE A RESPONSE.
  //
  // THE RULE SINCE 2026-12-24 (the author): "all nodes under top levels
  // should have the same array of buttons as otherwise they jump about. so
  // respond view device on all except top layers". So EVERY node takes a
  // response except:
  //   - the TOP LAYERS: Root, and the Entry nodes that are not information
  //     pages (Arriving, Settling and what hangs from it, Paths, Gateways,
  //     and Information itself). `node.top` says so.
  //   - a "Responses" HUB and a support text (`node.closed`): a hub is the
  //     place responses hang from, not a thing to answer.
  // That takes in the families and sub-families, the clusters, a work's
  // gateway and title page, every passage, every information page (with or
  // without text yet), and a published response, so a tree can grow.
  //
  // THE RULE BEFORE (2026-12-19/20), for the record: only a passage, an
  // information page or a response; the circles, ovals and clusters were
  // "strictly for nav", and a gateway and a title page were signposts.
  const n = node || {};
  const accepts = !!node && n.top !== true && n.closed !== true;
  return {
    type:    'node_info',
    node:    uuid,
    accepts: accepts,
    box:     sw.box && accepts,
    sending: sw.sending && accepts,
    // The reflective pause, in seconds: how long the notice shows before its
    // confirm button works. A number, never text.
    pause:   settings.timing.notice_pause_seconds,
    // Increment 3. Numbers and one switch, for the page's own courtesy
    // checks; the server enforces each of them itself.
    //   wait         seconds this node must be open before Send works
    //                (0 for a curator who is exempt from the limits).
    //   per_visit    sends allowed in one visit.
    wait:        (settings.limits.curator_exempt && curationOk === true)
                   ? 0 : settings.limits.min_seconds_on_node,
    per_visit:   settings.limits.per_session,
  };
}

// WHOSE NAMES ARE SAFE TO LEAVE IN A RESPONSE (the author, 2026-12-20).
//
// The cheap checks leave in any capitalised word that BD's own texts contain.
// "BD's own texts" means the nodes for which this returns true:
//   - any node that is NOT a published response (a seed text, an information
//     page, a navigation node), and
//   - a published response the curator has admitted, by setting
//     names_allowed: true on it.
// So the list does not grow by itself with every response published; it is
// extended one node at a time, by hand.
//   node  { source, names_allowed } as the database holds them.
// RELIES ON: publishing (increment 8) always writing source: "response".
function countsForNames(node) {
  const n = node || {};
  // A hub's text is the server's own sentence about its parent: never a source of names.
  if (n.source === 'response_hub') return false;
  return n.source !== 'response' || n.names_allowed === true;
}

module.exports = { buildNodeInfo, switchesFor, isUuid, countsForNames };
