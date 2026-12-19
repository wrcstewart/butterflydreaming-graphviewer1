// THE STAND-IN REWRITE. TEST ONLY.
//
// 2026-12-19 — the author asked for "some trivial test alteration" so the path
// from Send to a published node can be exercised before the outside service is
// connected. It puts one fixed line in front of what was sent and changes
// nothing else.
//
// IT PUBLISHES THE SENDER'S OWN WORDS, which is exactly what the real rewrite
// exists to prevent. So whatever calls this must first have checked that the
// send carried the curation code. It is never the path for a reader, and
// `rewrite: 'stand_in'` in the settings does not change that.
//
//   nodeUuid  the uuid of the node being responded to (the last part of its
//             permanent address, /n/<uuid>).
//   text      the response as sent.
// Returns { text, name, note }, the same three things the real rewrite will
// return. Throws on a uuid of the wrong shape or an empty response, so a
// mistake in the caller cannot publish a malformed node.
'use strict';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function standInRewrite(nodeUuid, text) {
  if (typeof nodeUuid !== 'string' || !UUID.test(nodeUuid)) {
    throw new Error('stand-in rewrite: not a node uuid');
  }
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('stand-in rewrite: empty response');
  }
  const id = nodeUuid.toLowerCase();
  return {
    text: 'BD is able to add the following response to node ' + id + ':\n\n' + text.trim(),
    name: 'Test response',
    note: 'A test of the response path. Not a rewritten response.',
  };
}

module.exports = { standInRewrite };
