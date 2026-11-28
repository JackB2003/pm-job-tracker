#!/usr/bin/env node
'use strict';
// Fills a fresh database with made-up jobs so you can look around the app without any API keys.
//   npm run demo
// Every company, link and score here is fictional. Nothing is fetched and no AI is called.
const path = require('node:path');
process.env.JOBS_DB = process.env.JOBS_DB || path.join(__dirname, '..', 'data', 'demo.db');
const fs = require('node:fs');
fs.mkdirSync(path.dirname(process.env.JOBS_DB), { recursive: true });
if (fs.existsSync(process.env.JOBS_DB)) fs.rmSync(process.env.JOBS_DB);

const { open, insertJob, markApplied, dismissJob } = require('../lib/db');
const { repostKey } = require('../lib/normalize');
const db = open();

const now = Date.now();
const ago = (h) => new Date(now - h * 3600e3).toISOString();
const run = db.prepare(`INSERT INTO runs (started_at, finished_at, status, new_jobs, detail) VALUES (?, ?, 'ok', ?, ?)`);
const lastRun = Number(run.run(ago(2), ago(2), 9, JSON.stringify({ linkedin: { added: 5 }, indeed: { added: 3 }, ziprecruiter: { added: 1 } })).lastInsertRowid);
const oldRun = Number(run.run(ago(26), ago(26), 4, JSON.stringify({ linkedin: { added: 3 }, indeed: { added: 1 } })).lastInsertRowid);

const JOBS = [
  ['linkedin', 'Senior Technical Project Manager', 'Northwind Labs', 'Remote, United States', '$135,000 - $155,000 a year', 3, 92,
    'Leads enterprise web and platform delivery with Agile and PMO governance, a close match for the resume.', ['Agile/Scrum', 'PMO governance', 'Budget forecasting', 'Jira'], []],
  ['linkedin', 'Project Manager, Digital Delivery', 'Fabrikam Digital', 'Remote, United States', '$110,000 - $130,000 a year', 5, 84,
    'Agency-style delivery role: scope, schedule and budget for client websites and eCommerce builds.', ['Agency delivery', 'eCommerce', 'Change control'], ['Shopify Plus depth']],
  ['indeed', 'Remote Project Manager (Software)', 'Contoso Software', 'Remote', '$100,000 - $120,000 a year', 6, 78,
    'Software delivery role with sprint planning and stakeholder reporting; some tools differ from the resume.', ['Scrum', 'Stakeholder reporting'], ['Azure DevOps']],
  ['indeed', 'Project Support Specialist', 'Tailspin Systems', 'Remote', '$70,000 - $82,000 a year', 8, 54,
    'Coordinator-level scope, below the seniority on the resume.', ['Scheduling', 'Status reporting'], ['Junior scope']],
  ['linkedin', 'Implementation Project Manager', 'Adventure Works Cloud', 'Remote, United States', '', 12, 73,
    'SaaS implementations from kickoff to go-live, strong overlap with web delivery experience.', ['Onboarding projects', 'Client communication'], ['SaaS implementation background']],
  ['ziprecruiter', 'IT Project Manager', 'Woodgrove Services', 'Remote', '$95,000 - $115,000 a year', 14, 66,
    'IT project role with a heavier infrastructure focus than the resume shows.', ['Risk management', 'Vendor management'], ['Infrastructure projects']],
  ['linkedin', 'Project Manager, Marketing Technology', 'Litware Media', 'Remote, United States', '$105,000 - $125,000 a year', 20, 81,
    'Martech platform projects for a media company; matches web platform and CMS work.', ['CMS projects', 'Agile', 'Stakeholder management'], []],
  ['indeed', 'Program Delivery Lead', 'Proseware Partners', 'Remote', '$125,000 - $145,000 a year', 22, 69,
    'Leads several projects at once; asks for more portfolio-level experience than the resume shows.', ['Portfolio coordination'], ['Portfolio scale']],
  ['ziprecruiter', 'Project Manager II', 'Alpine Ski House', 'Remote', '', 25, null, null, [], []],
];

const added = [];
for (const [source, title, company, location, salaryText, hoursAgo, score, summary, matches, gaps] of JOBS) {
  const id = `demo-${added.length + 1}`;
  const job = { source, sourceId: id, dedupeKey: `${repostKey(company, title)}|${source}`, title, company, location, description: `${title} at ${company}. Fully remote. No travel required.`,
    url: `https://example.com/jobs/${id}`, postedAt: ago(hoursAgo), salaryText: salaryText || undefined };
  insertJob(db, job, hoursAgo > 24 ? oldRun : lastRun);
  const row = db.prepare(`SELECT id FROM jobs WHERE source_id = ?`).get(id);
  added.push(row.id);
  if (score != null) {
    db.prepare(`INSERT INTO scores (job_id, score, summary, matches, gaps, resume_hash, scored_at, model) VALUES (?, ?, ?, ?, ?, 'demo', ?, 'demo')`)
      .run(row.id, score, summary, JSON.stringify(matches), JSON.stringify(gaps), ago(1));
  }
}
// Make each scan's counts match the jobs it actually saved.
for (const id of [lastRun, oldRun]) {
  const by = {};
  for (const r of db.prepare(`SELECT source, COUNT(*) n FROM jobs WHERE run_id = ? GROUP BY source`).all(id)) by[r.source] = { added: r.n };
  const total = Object.values(by).reduce((n, v) => n + v.added, 0);
  db.prepare(`UPDATE runs SET new_jobs = ?, detail = ? WHERE id = ?`).run(total, JSON.stringify(by), id);
}
// One applied job and one removed job, so the History page has something to show.
markApplied(db, added[2]);
dismissJob(db, added[3], 'role', 'Too junior');
console.log(`Demo data written to ${process.env.JOBS_DB} (${added.length} fictional jobs).`);
