// What the server tells a page about the node it has just opened.
//
// 2026-12-19, increment 1. Kept apart from server.js so the rule can be
// tested without a database or a socket.
//
//   settings    the frozen settings from response_settings.js.
//   curationOk  true when this message carried the right curation code.
//   node        what the database holds for the address:
//               null (no node there that holds text), or { gateway: boolean }.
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
  // A response hangs from ANY NODE THAT HOLDS TEXT (the author, 2026-12-19):
  // a text, and also Root, Methods, Ethics and Law and the other Entry and
  // Family nodes that carry prose. The caller's lookup decides what "holds
  // text" means. A gateway is a signpost into a cluster, not something to
  // respond to.
  const accepts = !!node && node.gateway !== true;
  return {
    type:    'node_info',
    node:    uuid,
    accepts: accepts,
    box:     sw.box && accepts,
    sending: sw.sending && accepts,
  };
}

module.exports = { buildNodeInfo, switchesFor, isUuid };
