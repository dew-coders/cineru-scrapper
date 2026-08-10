'use strict';

const { Cineru, parseDownloadPanel } = require('./src/cineru');
const { fetchJson, fetchText } = require('./src/http');

/**
 * cineru-scrapper — Cineru.lk movie scrapper (by Hansa Dewmina · Dew Coders).
 *
 * Usage:
 *   const { cineru } = require('cineru-scrapper');
 *   const res = await cineru.search('avatar');
 */
const cineru = new Cineru();

module.exports = {
  cineru,
  Cineru,
  parseDownloadPanel,
  fetchJson,
  fetchText,
};
