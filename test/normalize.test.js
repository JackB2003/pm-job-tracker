'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parsePosted, withinLast24h, mapItem, dedupeKey } = require('../lib/normalize');
const { open, insertJob } = require('../lib/db');

const now = new Date('2026-11-03T14:00:00Z');

test('parsePosted handles ISO, date-only and relative text', () => {
  assert.deepStrictEqual(parsePosted('2026-11-03', now), { iso: '2026-11-03', precise: false });
  assert.strictEqual(parsePosted('5 hours ago', now).precise, true);
  assert.deepStrictEqual(parsePosted('Today', now), { iso: '2026-11-03', precise: false });
  assert.deepStrictEqual(parsePosted('2 days ago', now), { iso: '2026-11-01', precise: false });
  assert.strictEqual(parsePosted('garbage-text', now), null);
});

test('withinLast24h', () => {
  assert.ok(withinLast24h(parsePosted('3 hours ago', now), now));
  assert.ok(!withinLast24h(parsePosted('2026-11-03T10:00:00Z', new Date('2026-11-05T10:00:00Z')), new Date('2026-11-05T10:00:00Z')));
  assert.ok(withinLast24h(parsePosted('2026-11-02', now), now));
  assert.ok(!withinLast24h(parsePosted('2026-11-01', now), now));
  assert.ok(withinLast24h(null, now));
});

test('mapItem maps each board shape', () => {
  const li = mapItem('linkedin', { id: '1', url: 'https://www.linkedin.com/jobs/view/1', title: 'Project Manager', companyName: 'Acme',
    companyUrl: 'https://www.linkedin.com/company/acme', postedDate: '2026-11-03', description: '<p>Hi</p>' }, now);
  assert.strictEqual(li.website, undefined);
  assert.strictEqual(li.profile, 'https://www.linkedin.com/company/acme');
  assert.strictEqual(li.description, 'Hi');
  const ind = mapItem('indeed', { id: 'a', url: 'https://www.indeed.com/x', positionName: 'IT Project Manager', company: 'Beta',
    postedAt: 'Today', description: 'd', companyInfo: { companyWebsite: 'beta.com' } }, now);
  assert.strictEqual(ind.website, 'https://beta.com');
  assert.strictEqual(mapItem('indeed', { error: 'FOUND_NO_RESULTS' }, now), null);
});

test('Indeed nested description object is read as text', () => {
  const j = mapItem('indeed', { key: 'k', url: 'https://x.com/3', title: 'Project Manager', employer: { name: 'B' },
    description: { text: 'Fully remote role. Pay $90,000 - $110,000 per year.' } }, now);
  assert.ok(j.description.startsWith('Fully remote'));
  assert.ok(j.remote);
  assert.strictEqual(j.salaryText, '$90,000 – $110,000/yr');
});

test('salary: structured fields and text', () => {
  const m = (o) => mapItem('x', { id: '1', url: 'https://x.com/1', title: 'Project Manager', company: 'A', ...o }, now);
  assert.strictEqual(m({ baseSalary: { min: 30, max: 55, unitOfWork: 'HOUR' } }).salaryMin, 62400);
  assert.strictEqual(m({ salaryMinAnnual: 90000, salaryMaxAnnual: 100000 }).salaryText, '$90,000 – $100,000/yr');
  assert.strictEqual(m({ description: 'Budgets of $1 - $5 million' }).salaryText, undefined);
});

test('strict remote check', () => {
  const m = (o) => mapItem('linkedin', { id: '1', url: 'https://x.com/1', title: 'Project Manager', companyName: 'A', ...o }, now);
  assert.ok(m({ description: 'Fully remote role, work from home.' }).remote);
  assert.ok(!m({ description: 'Hybrid: 3 days in office.' }).remote);
  assert.ok(!m({ title: 'Project Manager (Hybrid)', description: 'remote friendly' }).remote);
  assert.ok(m({ location: 'United States', description: 'Lead projects.' }).remote);
  assert.ok(!m({ location: 'Austin, TX', description: 'Lead projects.' }).remote);
  assert.ok(m({ isRemote: true, location: 'Austin, TX' }).remote);
  assert.ok(!m({ isRemote: false, description: 'remote' }).remote);
  assert.strictEqual(mapItem('indeed', { key: 'k', url: 'https://x.com/2', title: 'PM', employer: { name: 'B' },
    location: { city: 'Austin', admin1Code: 'TX' } }, now).location, 'Austin, TX');
});

test('title+company duplicates are caught despite formatting', () => {
  const k = dedupeKey;
  assert.strictEqual(k('Acme Inc.', 'Project Manager (Remote)'), k('ACME, LLC', 'Project Manager - Remote'));
  assert.strictEqual(k('The Acme Company', 'Project Manager'), k('Acme', 'project manager'));
  assert.notStrictEqual(k('Acme', 'Project Manager (Water)'), k('Acme', 'Project Manager (Wastewater)'));
  assert.notStrictEqual(k('Acme', 'Project Manager'), k('Acme', 'Senior Project Manager'));
  assert.notStrictEqual(k('Acme', 'Project Manager'), k('Beta', 'Project Manager'));
});

test('same job from two boards is stored once', () => {
  const db = open(':memory:');
  const mk = (source, sourceId) => ({ source, sourceId, dedupeKey: dedupeKey('Acme, Inc.', 'Project Manager (Remote)'),
    title: 'Project Manager (Remote)', company: 'Acme, Inc.', url: 'https://x/' + sourceId });
  assert.ok(insertJob(db, mk('linkedin', '1'), 1));
  assert.ok(!insertJob(db, mk('linkedin', '1'), 2));   // same board id
  assert.ok(!insertJob(db, mk('indeed', 'zzz'), 2));   // same company+title on another board
});

test('scorer keeps only well-formed results for known ids', () => {
  const { parseReply } = require('../lib/scorer');
  const jobs = [{ id: 1 }, { id: 2 }];
  const reply = 'Here you go:\n[{"id":1,"score":82.4,"summary":"Good","matches":["Agile",3],"gaps":[]},{"id":2,"score":150},{"id":9,"score":50}]';
  const out = parseReply(reply, jobs);
  assert.deepStrictEqual(out.map((r) => [r.id, r.score]), [[1, 82]]);
  assert.deepStrictEqual(out[0].matches, ['Agile']);
  assert.throws(() => parseReply('no json here', jobs));
});

test('midnight-Central stamps (Indeed) count as day-only, so yesterday still passes the 8am run', () => {
  const run = new Date('2026-11-16T14:01:00Z');
  const p = parsePosted('2026-11-15T06:00:00.000Z', run);
  assert.deepStrictEqual(p, { iso: '2026-11-15', precise: false });
  assert.ok(withinLast24h(p, run));
  assert.ok(!withinLast24h(parsePosted('2026-11-13T06:00:00.000Z', run), run));
  assert.strictEqual(parsePosted('2026-11-15T18:25:00.000Z', run).precise, true);
});

test('repostKey ignores level words, numbers and brackets', () => {
  const { repostKey } = require('../lib/normalize');
  assert.strictEqual(repostKey('Acme, Inc.', 'Sr. Project Manager II (REQ-1234)'), repostKey('Acme', 'Project Manager - Remote'));
  assert.notStrictEqual(repostKey('Acme', 'Project Manager'), repostKey('Other Co', 'Project Manager'));
  assert.notStrictEqual(repostKey('Acme', 'Project Manager'), repostKey('Acme', 'Project Support'));
});

test('applied job and its repost are hidden from the list query', () => {
  const { markApplied, unmarkApplied, appliedKeys } = require('../lib/db');
  const db = open(':memory:');
  const mk = (src, id, title) => ({ source: src, sourceId: id, dedupeKey: dedupeKey('Acme', title), title, company: 'Acme', url: `https://x/${id}` });
  insertJob(db, mk('indeed', 'a', 'Project Manager'), 1);
  insertJob(db, mk('linkedin', 'b', 'Senior Project Manager II'), 1);
  insertJob(db, mk('linkedin', 'c', 'Project Support'), 1);
  assert.ok(markApplied(db, 1));
  assert.strictEqual(appliedKeys(db).size, 1);
  const hidden = db.prepare(`SELECT id FROM jobs j WHERE j.id IN (SELECT job_id FROM applied)
    OR j.repost_key IN (SELECT repost_key FROM applied WHERE repost_key != '') ORDER BY id`).all().map((r) => r.id);
  assert.deepStrictEqual(hidden, [1, 2]);
  assert.ok(unmarkApplied(db, 1));
  assert.strictEqual(appliedKeys(db).size, 0);
});
