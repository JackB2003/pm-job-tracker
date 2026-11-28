#!/usr/bin/env node
'use strict';
// Re-checks that saved jobs' "Open job" links are still live and hides the ones that are gone.
// Only LinkedIn can be checked from this server (see lib/linkcheck.js); other boards stay "unknown".
// Flags: --all (ignore the 12-hour re-check guard), --dry (print, don't save)
const { open } = require('./lib/db');
const { checkMany } = require('./lib/linkcheck');

const flag = (n) => process.argv.slice(2).includes(`--${n}`);
const log = (...a) => console.log(new Date().toISOString(), '[linkcheck]', ...a);

async function main() {
  const db = open();
  const since = new Date(Date.now() - 12 * 3600 * 1000).toISOString();
  const rows = db.prepare(`SELECT j.id, j.url, j.title, j.company FROM jobs j
    WHERE j.source = 'linkedin' AND COALESCE(j.link_status, '') != 'dead' AND j.id NOT IN (SELECT job_id FROM dismissed)
      AND j.first_seen >= ? ${flag('all') ? '' : 'AND (j.link_checked_at IS NULL OR j.link_checked_at < ?)'}`)
    .all(...[new Date(Date.now() - 21 * 864e5).toISOString(), ...(flag('all') ? [] : [since])]);
  log(`${rows.length} LinkedIn links to check`);
  const save = db.prepare(`UPDATE jobs SET link_status = ?, link_checked_at = ? WHERE id = ?`);
  const byId = new Map(rows.map((r) => [r.id, r]));
  let dead = 0, unknown = 0;
  for (const r of await checkMany(rows)) {
    if (r.status === 'dead') { dead++; const j = byId.get(r.id); log(`dead: ${j.company} | ${j.title} (${r.why})`); }
    if (r.status === 'unknown') unknown++;
    // 'unknown' keeps any earlier 'ok' so one blocked request never changes a job's status.
    if (!flag('dry') && r.status !== 'unknown') save.run(r.status, new Date().toISOString(), r.id);
  }
  log(`done: ${rows.length - dead - unknown} ok, ${dead} dead, ${unknown} could not be checked`);
}

main().catch((e) => { console.error(e); process.exit(1); });
