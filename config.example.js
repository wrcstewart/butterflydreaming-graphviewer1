// Copy this file to config.js and fill in your own values.
// config.js is gitignored and will never be committed.
//
// The database login is read from here by db_login.js (server.js, bd_tool.js
// and the ingest scripts all use it). A new Memgraph Docker container starts
// with user and password both 'memgraph'.
module.exports.NEO4J_USER     = 'memgraph';
module.exports.NEO4J_PASSWORD = 'your-memgraph-password-here';

// The curation code: write access to the corpus. Leave it out and curation
// is disabled; the site still works for readers.
module.exports.CURATION_CODE  = 'choose-your-own';
