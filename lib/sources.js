'use strict';

const { config } = require('../config');

// Titles searched on every board (set `keywords` in config.json).
const KEYWORDS = config.keywords;

// Keep results whose title is really one of these roles (boards return loose matches),
// and drop program-manager style roles even when a title also mentions "project".
const TITLE_RE = /project (manager|support|management)/i;
const EXCLUDE_RE = /program (manager|management|coordinator)/i;

// One entry per board. `inputs(keywords)` returns the Apify run inputs to execute.
// Prices are Apify free-tier rates, chosen to keep a daily run inside the $5/month credit.
const SOURCES = [
  {
    name: 'linkedin',
    actor: 'valig~linkedin-jobs-scraper',
    maxChargeUsd: 0.5,
    // LinkedIn's own remote filter is not honoured by any scraper, so we bias the search with
    // "remote" and drop anything not clearly remote afterwards (see isRemote in normalize.js).
    // r86400 = past 24 hours.
    inputs: (kws) => kws.map((kw) => ({
      keywords: `remote ${kw}`, location: 'United States', datePosted: 'r86400', limit: 40,
      urlParam: [{ key: 'f_WT', value: '2' }],
    })),
  },
  {
    name: 'indeed',
    actor: 'valig~indeed-jobs-scraper',
    maxChargeUsd: 0.5,
    inputs: (kws) => kws.map((kw) => ({ country: 'us', title: kw, location: 'remote', datePosted: '1', limit: 40 })),
  },
  {
    name: 'ziprecruiter',
    actor: 'silentflow~ziprecruiter-scraper-ppe',
    maxChargeUsd: 0.5,
    // Search results only carry a short snippet. Full text costs about 10x more per job, so it is
    // fetched in a second step (`enrich`) only for new jobs that already passed every filter.
    inputs: (kws) => [{ searches: kws, location: 'Remote', postedWithin: 'today', sort: 'date', maxItems: 120, maxPages: 3, includeDetails: false }],
    enrich: { actor: 'silentflow~ziprecruiter-scraper-ppe', input: (urls) => ({ startUrls: urls.map((url) => ({ url })), includeDetails: true }) },
  },
];

module.exports = { SOURCES, KEYWORDS, TITLE_RE, EXCLUDE_RE };
