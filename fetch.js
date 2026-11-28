#!/usr/bin/env node
'use strict';
// Daily job pull. Cron fires every hour (or twice, an hour apart, to cover daylight saving); this only
// proceeds when the local hour in config.timezone is the morning hour and it has not run today.
// A second, Indeed-only pull runs at the afternoon hour, because most Indeed postings appear
// during the day and the morning pull finds few of them. --afternoon forces that mode.
// Flags: --force (skip the clock check), --source=linkedin (one board only),
//        --keyword="Project Manager" (one title only), --dry (don't save, print mapped samples),
//        --noscore (skip the AI scoring step that normally follows).
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { open, insertJob, appliedKeys, dismissedKeys } = require('./lib/db');
const { runActor, usage } = require('./lib/apify');
const fs = require('node:fs');
const { mapItem, withinLast24h, repostKey } = require('./lib/normalize');
const { SOURCES, KEYWORDS, TITLE_RE, EXCLUDE_RE } = require('./lib/sources');
const { blockReason } = require('./lib/filters');
const { config } = require('./config');

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const only = (args.find((a) => a.startsWith('--source=')) || '').split('=')[1];
const oneKw = (args.find((a) => a.startsWith('--keyword=')) || '').split('=')[1];

const local = (d = new Date()) => new Intl.DateTimeFormat('en-US', {
  timeZone: config.timezone, hour: 'numeric', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit',
}).formatToParts(d).reduce((o, p) => ((o[p.type] = p.value), o), {});

const log = (...a) => console.log(new Date().toISOString(), ...a);

// Apify's account-level monthly usage is the true bill; the per-run usageTotalUsd we log lags and
// under-reports. Never lets a lookup problem affect the pull.
async function monthlySpend() {
  try {
    const u = await usage();
    return { used: u.current.monthlyUsageUsd, limit: u.limits.maxMonthlyUsageUsd, cycleEnd: u.monthlyUsageCycle.endAt };
  } catch (e) { log(`spend lookup failed: ${e.message}`); return null; }
}

async function main() {
  const db = open();
  const now = local();
  const today = `${now.year}-${now.month}-${now.day}`;
  const hour = Number(now.hour) % 24;
  const afternoon = flag('afternoon') || (!flag('force') && config.afternoonHour != null && hour === config.afternoonHour);
  if (!flag('force') && !flag('afternoon')) {
    if (hour !== config.morningHour && hour !== config.afternoonHour) return log(`Local hour is ${now.hour}, not ${config.morningHour}${config.afternoonHour != null ? ` or ${config.afternoonHour}` : ''}. Skipping.`);
    const ymd = (d) => { const c = local(d); return `${c.year}-${c.month}-${c.day}`; };
    const recent = db.prepare(`SELECT started_at, detail FROM runs WHERE status != 'failed' AND started_at >= ?`)
      .all(new Date(Date.now() - 36 * 3600 * 1000).toISOString())
      .filter((r) => ymd(new Date(r.started_at)) === today)
      // The afternoon run only has Indeed in its detail; the morning run has every board.
      .filter((r) => (Object.keys(JSON.parse(r.detail || '{}')).join() === 'indeed') === afternoon);
    if (recent.length) return log(`Already ran ${afternoon ? 'the afternoon Indeed pull' : 'today'} (local date). Skipping.`);
  }

  const spendBefore = flag('dry') ? null : await monthlySpend();
  const runId = flag('dry') ? 0 : Number(db.prepare(`INSERT INTO runs (started_at) VALUES (?)`).run(new Date().toISOString()).lastInsertRowid);
  const detail = {};
  const seenQ = db.prepare(`SELECT 1 FROM jobs WHERE (source = ? AND source_id = ?) OR dedupe_key = ? LIMIT 1`);
  const seenJob = { get: (s, id, key) => seenQ.get(s, id, key) };
  const applied = appliedKeys(db); // reposts of jobs you already applied to are not saved
  const dismissed = dismissedKeys(db); // ...nor reposts of jobs you removed as not a fit
  let added = 0, failures = 0;
  for (const src of SOURCES.filter((s) => (afternoon ? s.name === 'indeed' : !only || s.name === only))) {
    const d = (detail[src.name] = { fetched: 0, kept: 0, added: 0, usd: 0, errors: [] });
    for (const input of src.inputs(oneKw ? [oneKw] : KEYWORDS)) {
      const label = (JSON.stringify(input.keywords || input.title || input.searches || input.queries) || '').slice(0, 80);
      try {
        const { items, usd } = await runActor(src.actor, input, { maxChargeUsd: src.maxChargeUsd });
        d.fetched += items.length;
        d.usd += usd || 0;
        const cands = [];
        for (const item of items) {
          const job = mapItem(src.name, item);
          if (flag('dry')) log(JSON.stringify({ src: src.name, rawKeys: Object.keys(item).slice(0, 40), mapped: job && { ...job, description: (job.description || '').slice(0, 60) } }));
          if (!job || !job.remote || !TITLE_RE.test(job.title) || EXCLUDE_RE.test(job.title) || !withinLast24h(job._posted)) continue;
          d.kept++;
          cands.push(job);
        }
        // Second, cheaper-than-always step: full text only for jobs we do not already have.
        const fresh = cands.filter((j) => !seenJob.get(j.source, j.sourceId, j.dedupeKey));
        if (src.enrich && fresh.length && !flag('dry')) {
          try {
            const full = await runActor(src.enrich.actor, src.enrich.input(fresh.map((j) => j.url)), { maxChargeUsd: src.maxChargeUsd });
            d.usd += full.usd || 0;
            const byKey = new Map(full.items.map((it) => [mapItem(src.name, it), it]).filter(([m]) => m).map(([m, it]) => [m.dedupeKey, m]));
            for (const j of fresh) {
              const m = byKey.get(j.dedupeKey);
              if (!m) continue;
              j.description = m.description || j.description;
              if (m.salaryText) Object.assign(j, { salaryMin: m.salaryMin, salaryMax: m.salaryMax, salaryText: m.salaryText });
            }
            log(`${src.name}: full text for ${byKey.size}/${fresh.length} new jobs`);
          } catch (e) { log(`${src.name} full-text step failed (keeping snippets): ${e.message}`); }
        }
        for (const job of cands) {
          if (applied.has(repostKey(job.company, job.title)) || dismissed.has(repostKey(job.company, job.title))) { d.skippedApplied = (d.skippedApplied || 0) + 1; continue; }
          const why = blockReason(job);
          if (why) { d.blocked = (d.blocked || 0) + 1; log(`blocked ${job.company} | ${job.title}: ${why}`); continue; }
          if (!flag('dry') && insertJob(db, job, runId)) { d.added++; added++; }
        }
        log(`${src.name} ${label}: ${items.length} fetched, $${(usd || 0).toFixed(3)}`);
      } catch (e) {
        failures++;
        d.errors.push(`${label}: ${e.message}`);
        log(`${src.name} ${label} FAILED: ${e.message}`);
      }
    }
  }
  const status = failures === 0 ? 'ok' : failures >= 3 && added === 0 ? 'failed' : 'partial';
  if (!flag('dry')) {
    db.prepare(`UPDATE runs SET finished_at=?, status=?, new_jobs=?, detail=? WHERE id=?`)
      .run(new Date().toISOString(), status, added, JSON.stringify(detail), runId);
  }
  log(JSON.stringify(detail));
  if (spendBefore) {
    await new Promise((r) => setTimeout(r, 60000)); // let Apify's billing catch up
    const after = await monthlySpend();
    if (after) {
      const delta = after.used - spendBefore.used;
      const rec = { at: new Date().toISOString(), run: runId, before: +spendBefore.used.toFixed(4), after: +after.used.toFixed(4), delta: +delta.toFixed(4), limit: after.limit, remaining: +(after.limit - after.used).toFixed(4), cycleEnd: after.cycleEnd };
      fs.appendFileSync(path.join(__dirname, 'logs', 'spend.jsonl'), JSON.stringify(rec) + '\n');
      log(`Apify spend: this run ~$${delta.toFixed(3)} (may lag); month $${after.used.toFixed(2)} of $${after.limit} ($${rec.remaining.toFixed(2)} left, cycle ends ${after.cycleEnd.slice(0, 10)})`);
    }
  }
  log(`Run ${runId} ${status}: ${added} new jobs (${today})`);
  if (status === 'failed') process.exitCode = 1;
  // Drop jobs whose listing has closed since they were saved. A check problem never fails the pull.
  if (!flag('dry')) spawnSync(process.execPath, [path.join(__dirname, 'linkcheck.js')], { stdio: 'inherit' });
  // Rank the new jobs against the resume. A scoring problem never fails the pull.
  if (!flag('dry') && !flag('noscore') && added > 0) {
    const r = spawnSync(process.execPath, [path.join(__dirname, 'score.js')], { stdio: 'inherit' });
    if (r.status !== 0) log(`Scoring step exited with ${r.status}; jobs are saved and will be scored next time.`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
