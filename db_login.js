// The database login, read from the private config.js (never committed).
//
// 2026-12-19 — the user name and password used to be written in server.js,
// bd_tool.js and the ingest scripts, all of which are in the public
// repository. Memgraph listens on this machine only, so they were not usable
// from outside, but a login does not belong in public code. One place now.
//
// Environment variables win, so a different machine needs no file at all:
//   BD_DB_USER, BD_DB_PASSWORD
//
// THROWS when neither source supplies a login. A server that cannot reach its
// database should say why at once, not start and fail on the first query.
'use strict';

function dbLogin() {
  let cfg = {};
  try { cfg = require('./config'); } catch (_) { /* no config.js */ }
  const user     = process.env.BD_DB_USER     || cfg.NEO4J_USER;
  const password = process.env.BD_DB_PASSWORD || cfg.NEO4J_PASSWORD;
  if (!user || !password) {
    throw new Error('No database login. Add NEO4J_USER and NEO4J_PASSWORD to ' +
                    'config.js (see config.example.js), or set BD_DB_USER and ' +
                    'BD_DB_PASSWORD.');
  }
  return { user, password };
}

module.exports = { dbLogin };
