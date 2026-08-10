#!/usr/bin/env node
'use strict';

const { main } = require('../src/cli');

main().catch((err) => {
  // Top-level safety net — interactive flows also catch per-command.
  console.error(err && err.message ? `Error: ${err.message}` : err);
  process.exit(1);
});
