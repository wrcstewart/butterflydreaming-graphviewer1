// What the server tells a page about the node it has just opened.
//
// 2026-12-19, increment 1. Kept apart from server.js so the rule can be
// tested without a database or a socket.
//
//   settings    the frozen settings from response_settings.js.
//   curationOk  true when this message carried the right curation code.
//   node        what the database holds for the address:
//               null (no TEXT there), or { gateway, sectionTitle } booleans.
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
  // A RESPONSE HANGS FROM A TEXT, AND ONLY A TEXT (the author, 2026-12-19:
  // "don't allow comment on root, Settling etc., Paths, or any navigation
  // circles or ovals or Clusters - they are strictly for nav").
  //
  // So the caller looks up TextNodes only: Root, every Entry and Family (the
  // circles and ovals) and every Cluster give node === null here. Among
  // TextNodes two kinds are signposts too and take none: a gateway into a
  // cluster, and the title node at the head of a work.
  const accepts = !!node && node.gateway !== true && node.sectionTitle !== true;
  return {
    type:    'node_info',
    node:    uuid,
    accepts: accepts,
    box:     sw.box && accepts,
    sending: sw.sending && accepts,
  };
}

module.exports = { buildNodeInfo, switchesFor, isUuid };
