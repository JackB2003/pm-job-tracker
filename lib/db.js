'use strict';
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const { repostKey } = require('./normalize');

const DB_PATH = process.env.JOBS_DB || path.join(__dirname, '..', 'data', 'jobs.db');

function open(file = DB_PATH) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS runs (
      id INTEGER PRIMARY KEY,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      status TEXT NOT NULL DEFAULT 'running',
      new_jobs INTEGER NOT NULL DEFAULT 0,
      detail TEXT
    );
    CREATE TABLE IF NOT EXISTS jobs (
      id INTEGER PRIMARY KEY,
      source TEXT NOT NULL,
      source_id TEXT NOT NULL,
      dedupe_key TEXT NOT NULL,
      title TEXT NOT NULL,
      company TEXT NOT NULL,
      company_website TEXT,
      company_profile TEXT,
      location TEXT,
      description TEXT,
      url TEXT NOT NULL,
      posted_at TEXT,
      first_seen TEXT NOT NULL,
      run_id INTEGER,
      UNIQUE (source, source_id),
      UNIQUE (dedupe_key)
    );
    CREATE INDEX IF NOT EXISTS jobs_posted ON jobs (posted_at DESC);
  `);
  const cols = db.prepare(`PRAGMA table_info(jobs)`).all().map((c) => c.name);
  for (const [name, type] of [['salary_min', 'INTEGER'], ['salary_max', 'INTEGER'], ['salary_text', 'TEXT']]) {
    if (!cols.includes(name)) db.exec(`ALTER TABLE jobs ADD COLUMN ${name} ${type}`);
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS scores (
      job_id INTEGER PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
      score INTEGER NOT NULL,
      summary TEXT,
      matches TEXT,
      gaps TEXT,
      resume_hash TEXT,
      scored_at TEXT NOT NULL
    );
  `);
  if (!cols.includes('repost_key')) db.exec(`ALTER TABLE jobs ADD COLUMN repost_key TEXT`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS applied (
      job_id INTEGER PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
      applied_at TEXT NOT NULL,
      repost_key TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS applied_repost ON applied (repost_key);
  `);
  const fill = db.prepare(`UPDATE jobs SET repost_key = ? WHERE id = ?`);
  for (const r of db.prepare(`SELECT id, company, title FROM jobs WHERE repost_key IS NULL`).all()) fill.run(repostKey(r.company, r.title), r.id);
  db.exec(`
    CREATE TABLE IF NOT EXISTS dismissed (
      job_id INTEGER PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
      reason TEXT NOT NULL,          -- travel | degree | role | industry | pay | dead_link | other | (auto) requirements
      note TEXT,
      dismissed_at TEXT NOT NULL,
      repost_key TEXT NOT NULL,
      auto INTEGER NOT NULL DEFAULT 0   -- 1 = hidden by the app, 0 = you pressed Not a fit
    );
    CREATE INDEX IF NOT EXISTS dismissed_repost ON dismissed (repost_key);
  `);
  for (const [name, type] of [['link_status', 'TEXT'], ['link_checked_at', 'TEXT']]) {
    if (!cols.includes(name)) db.exec(`ALTER TABLE jobs ADD COLUMN ${name} ${type}`);
  }
  const scoreCols = db.prepare(`PRAGMA table_info(scores)`).all().map((c) => c.name);
  if (!scoreCols.includes('model')) db.exec(`ALTER TABLE scores ADD COLUMN model TEXT`);
  return db;
}

// Returns true when the row was new. A job already seen (same board id, or the
// same company+title from another board) is silently skipped.
function insertJob(db, job, runId) {
  const r = db.prepare(`
    INSERT OR IGNORE INTO jobs
      (source, source_id, dedupe_key, title, company, company_website, company_profile,
       location, description, url, posted_at, first_seen, run_id, salary_min, salary_max, salary_text, repost_key)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(job.source, job.sourceId, job.dedupeKey, job.title, job.company, job.website || null,
    job.profile || null, job.location || null, job.description || null, job.url,
    job.postedAt || null, new Date().toISOString(), runId,
    job.salaryMin || null, job.salaryMax || null, job.salaryText || null, repostKey(job.company, job.title));
  return r.changes === 1;
}

// Applied: the job and any repost of it (same company and role, ignoring level words and codes) leave the
// main list and move to History. Undo puts them back.
function markApplied(db, jobId) {
  const job = db.prepare(`SELECT id, repost_key FROM jobs WHERE id = ?`).get(jobId);
  if (!job) return false;
  db.prepare(`INSERT OR IGNORE INTO applied (job_id, applied_at, repost_key) VALUES (?, ?, ?)`)
    .run(job.id, new Date().toISOString(), job.repost_key || '');
  return true;
}

function unmarkApplied(db, jobId) {
  return db.prepare(`DELETE FROM applied WHERE job_id = ?`).run(jobId).changes === 1;
}

// Not a fit: hides the job (and any repost of it) and keeps the reason. auto = hidden by the app itself.
function dismissJob(db, jobId, reason, note = '', auto = 0) {
  const job = db.prepare(`SELECT id, repost_key FROM jobs WHERE id = ?`).get(jobId);
  if (!job) return false;
  db.prepare(`INSERT OR REPLACE INTO dismissed (job_id, reason, note, dismissed_at, repost_key, auto) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(job.id, String(reason).slice(0, 40), String(note || '').slice(0, 300), new Date().toISOString(), job.repost_key || '', auto ? 1 : 0);
  return true;
}

function undismissJob(db, jobId) {
  return db.prepare(`DELETE FROM dismissed WHERE job_id = ?`).run(jobId).changes === 1;
}

function dismissedKeys(db) {
  return new Set(db.prepare(`SELECT repost_key FROM dismissed WHERE repost_key != ''`).all().map((r) => r.repost_key));
}

function appliedKeys(db) {
  return new Set(db.prepare(`SELECT repost_key FROM applied WHERE repost_key != ''`).all().map((r) => r.repost_key));
}

module.exports = { open, insertJob, markApplied, unmarkApplied, appliedKeys, dismissJob, undismissJob, dismissedKeys };
