'use strict';
// Settings you are likely to change. Copy config.example.json to config.json (git-ignored) and
// override only what you need; anything you leave out keeps the default below.
const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = {
  // IANA time zone used to decide when the daily pull is allowed to run.
  timezone: 'America/Chicago',
  // Local hours (0-23) at which a cron-triggered run proceeds. The morning run searches every
  // board; the afternoon run searches Indeed only. Set afternoonHour to null to turn it off.
  morningHour: 8,
  afternoonHour: 15,
  // Job titles searched on every board.
  keywords: ['Project Manager', 'Project Support', 'Project Management'],
  // Guardrails applied before a job is saved.
  filters: {
    // Drop posts that say travel is part of the job ("no travel" and "minimal travel" are kept).
    travel: true,
    // Drop posts that make a bachelor's degree a hard requirement ("or equivalent experience",
    // "preferred" and similar are kept). Turn this on only if you do not have one.
    bachelorsRequired: false,
    // Drop a job when one of these words is in its title or company, or appears twice in the post.
    blockedTerms: [],
  },
  // Free text the AI scorer reads next to your resume, for things a resume does not say.
  // Example: "I have an associate's degree, not a bachelor's. I live in the US and can work here."
  candidateNotes: '',
  // Claude model names used for scoring (a cheap first pass, then a closer read).
  models: { screen: 'haiku', score: 'sonnet' },
};

function load() {
  const file = process.env.JT_CONFIG || path.join(__dirname, 'config.json');
  let user = {};
  if (fs.existsSync(file)) {
    try { user = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (e) { throw new Error(`Could not read ${file}: ${e.message}`); }
  }
  return {
    ...DEFAULTS, ...user,
    filters: { ...DEFAULTS.filters, ...(user.filters || {}) },
    models: { ...DEFAULTS.models, ...(user.models || {}) },
  };
}

module.exports = { config: load(), DEFAULTS, load };
