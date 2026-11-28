#!/usr/bin/env node
'use strict';
// Scores every job that has no score yet against secrets/resume.txt.
// Flags: --limit=N (max jobs this run), --rescore (ignore existing scores), --recommended (with --rescore: only jobs
// currently scored 70+), --dry (print, don't save)
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { open, dismissJob } = require('./lib/db');
const { scoreBatch, SCREEN_MODEL, MODEL } = require('./lib/scorer');

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const limit = Number((args.find((a) => a.startsWith('--limit=')) || '').split('=')[1]) || 200;
const BATCH = 8;
// Haiku scores below this are final (clear misses); anything at or above goes to Sonnet. Kept low on purpose:
// Haiku is noisier, so it should only rule out jobs that are obviously far from a fit.
const SCREEN_MIN = Number(process.env.SCREEN_MIN || 40);
const log = (...a) => console.log(new Date().toISOString(), '[score]', ...a);

async function main() {
  const resumeFile = process.env.RESUME_FILE || path.join(__dirname, 'secrets', 'resume.txt');
  if (!fs.existsSync(resumeFile)) throw new Error(`No resume at ${resumeFile}`);
  const resume = fs.readFileSync(resumeFile, 'utf8');
  const hash = crypto.createHash('sha256').update(resume).digest('hex').slice(0, 12);
  const db = open();
  // Jobs you already removed are not worth scoring. Your most recent removals (with reasons) teach the AI what to avoid.
  const jobs = db.prepare(`
    SELECT j.id, j.title, j.company, j.location, j.description, j.salary_text FROM jobs j
    LEFT JOIN scores s ON s.job_id = j.id
    WHERE j.id NOT IN (SELECT job_id FROM dismissed) ${flag('rescore') ? (flag('recommended') ? 'AND s.score >= 70' : '') : 'AND s.job_id IS NULL'}
    ORDER BY j.id DESC LIMIT ?`).all(limit);
  const feedback = db.prepare(`SELECT j.title, j.company, x.reason, x.note FROM dismissed x JOIN jobs j ON j.id = x.job_id
    WHERE x.auto = 0 ORDER BY x.dismissed_at DESC LIMIT 20`).all();
  log(`${feedback.length} past rejections included as guidance`);
  log(`${jobs.length} jobs to score`);
  const save = db.prepare(`INSERT OR REPLACE INTO scores (job_id, score, summary, matches, gaps, resume_hash, scored_at, model) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  let done = 0, failed = 0, screened = 0, escalated = 0;
  const store = (r, title, model) => {
    if (flag('dry')) log(JSON.stringify({ ...r, model, title }));
    else {
      save.run(r.id, r.score, r.summary, JSON.stringify(r.matches), JSON.stringify(r.gaps), hash, new Date().toISOString(), model);
      // A hard requirement the resume fails: hide it (kept under Removed jobs on History, with the reason).
      if (r.dealbreaker) { dismissJob(db, r.id, 'requirements', r.dealbreaker, 1); log(`removed ${title}: ${r.dealbreaker}`); }
    }
  };
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const toSonnet = [];
  let authFail = false;
  // Pass 1: Haiku screens every job. Clear misses keep Haiku's score; the rest (and anything
  // Haiku failed to return) go on to Sonnet for the real score.
  for (let i = 0; i < jobs.length && !authFail; i += BATCH) {
    const batch = jobs.slice(i, i + BATCH);
    let results = [];
    try { results = await scoreBatch(resume, batch, SCREEN_MODEL, feedback); }
    catch (e) {
      log(`screen batch ${i / BATCH + 1} failed (sending to ${MODEL}): ${e.message}`);
      if (/authenticate|login|expired|limit/i.test(e.message)) authFail = true;
    }
    const got = new Map(results.map((r) => [r.id, r]));
    for (const j of batch) {
      const r = got.get(j.id);
      if (r && r.score < SCREEN_MIN) { store(r, j.title, SCREEN_MODEL); screened++; done++; } else toSonnet.push(j);
    }
  }
  log(`screen: ${screened} clear misses kept at ${SCREEN_MODEL} scores, ${toSonnet.length} go to ${MODEL}`);
  // Pass 2: Sonnet scores the plausible jobs.
  for (let i = 0; i < toSonnet.length && !authFail; i += BATCH) {
    const batch = toSonnet.slice(i, i + BATCH);
    try {
      const results = await scoreBatch(resume, batch, MODEL, feedback);
      for (const r of results) store(r, byId.get(r.id).title, MODEL);
      done += results.length; escalated += results.length;
      if (results.length < batch.length) log(`batch ${i / BATCH + 1}: ${batch.length - results.length} jobs missing from reply, will retry next run`);
    } catch (e) {
      failed += batch.length;
      log(`batch ${i / BATCH + 1} failed: ${e.message}`);
      if (/authenticate|login|expired|limit/i.test(e.message)) { log('Claude sign-in or usage-limit problem, stopping.'); break; }
    }
  }
  log(`scored ${done}, failed ${failed}`);
  if (failed && !done) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exit(1); });
