#!/usr/bin/env node
'use strict';
// Runs today's guardrails (travel, degree, blocked terms) over jobs already saved and moves
// any that now fail into Removed jobs (reason kept, can be brought back). Flags: --dry (print only)
const { open, dismissJob } = require('./lib/db');
const { blockReason } = require('./lib/filters');

const dry = process.argv.includes('--dry');
const db = open();
const rows = db.prepare(`SELECT id, title, company, description FROM jobs WHERE id NOT IN (SELECT job_id FROM dismissed)`).all();
const kind = (why) => (why.startsWith('travel') ? 'travel' : why.startsWith('degree') ? 'degree' : 'role');
let n = 0;
for (const r of rows) {
  const why = blockReason(r);
  if (!why) continue;
  n++;
  console.log(`${dry ? 'would remove' : 'removed'} ${r.company} | ${r.title}: ${why}`);
  if (!dry) dismissJob(db, r.id, kind(why), why, 1);
}
console.log(`${n} of ${rows.length} jobs ${dry ? 'would be' : 'were'} removed`);
