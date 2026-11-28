'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { open, markApplied, unmarkApplied, dismissJob, undismissJob } = require('./lib/db');

const PORT = Number(process.env.PORT || 3024);
// Hosts the page may be reached under. Anything else (DNS rebinding) is refused. Add your domain with
// ALLOWED_HOSTS=jobs.example.com when serving behind a reverse proxy.
const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', ...String(process.env.ALLOWED_HOSTS || '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean)]);
const PUBLIC = path.join(__dirname, 'public');
const db = open();
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
const HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
};

function query(url) {
  const p = url.searchParams;
  const where = [], args = [];
  if (p.get('q')) {
    where.push('(j.title LIKE ? OR j.company LIKE ?)');
    const q = `%${p.get('q')}%`; args.push(q, q);
  }
  if (p.get('source')) { where.push('j.source = ?'); args.push(p.get('source')); }
  if (p.get('days')) { where.push('j.first_seen >= ?'); args.push(new Date(Date.now() - Number(p.get('days')) * 864e5).toISOString()); }
  // Applied jobs and their reposts live on the History page, not the main list.
  where.push(`j.id NOT IN (SELECT job_id FROM applied)`);
  where.push(`(j.repost_key IS NULL OR j.repost_key NOT IN (SELECT repost_key FROM applied WHERE repost_key != ''))`);
  // Not-a-fit jobs (and reposts of them) and links known to be dead are hidden too; they stay under Dismissed on History.
  where.push(`j.id NOT IN (SELECT job_id FROM dismissed)`);
  where.push(`(j.repost_key IS NULL OR j.repost_key NOT IN (SELECT repost_key FROM dismissed WHERE repost_key != ''))`);
  where.push(`COALESCE(j.link_status, '') != 'dead'`);
  const limit = Math.min(Number(p.get('limit')) || 500, 5000);
  if (p.get('min')) { where.push('s.score >= ?'); args.push(Number(p.get('min')) || 0); }
  // Best AI match first; jobs not scored yet follow, newest first.
  const order = 's.score IS NULL, s.score DESC, COALESCE(j.posted_at, j.first_seen) DESC, j.id DESC';
  const sql = `SELECT j.id, j.source, j.title, j.company, j.company_website, j.company_profile, j.location, j.url,
                      j.posted_at, j.first_seen, j.run_id, j.salary_text, s.score, s.summary, s.matches, s.gaps
               FROM jobs j LEFT JOIN scores s ON s.job_id = j.id
               ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT ${limit}`;
  const parse = (s) => { try { const v = JSON.parse(s); return Array.isArray(v) ? v : []; } catch { return []; } };
  const web = (u) => (/^https?:\/\//i.test(u || '') ? u : null);
  return db.prepare(sql).all(...args).map((r) => ({ ...r, url: web(r.url), company_website: web(r.company_website), company_profile: web(r.company_profile), matches: parse(r.matches), gaps: parse(r.gaps) }));
}

const SOURCE_NAMES = { linkedin: 'LinkedIn', indeed: 'Indeed', ziprecruiter: 'ZipRecruiter' };
// Cells that start with = + - @ would run as formulas in Excel or Sheets, and job text comes from the web.
const csvCell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};
function toCsv(rows) {
  const head = ['Date Posted', 'Role', 'Source', 'Company Name', 'Company Website', 'Salary', 'AI Match Score', 'Link'];
  const lines = rows.map((r) => [r.posted_at, r.title, SOURCE_NAMES[r.source] || r.source, r.company, r.company_website || r.company_profile, r.salary_text, r.score, r.url].map(csvCell).join(','));
  return [head.map(csvCell).join(','), ...lines].join('\r\n');
}


const REASONS = new Set(['travel', 'degree', 'experience', 'role', 'industry', 'pay', 'dead_link', 'other']);
const readBody = (req) => new Promise((resolve, reject) => {
  let b = '';
  req.on('data', (d) => { b += d; if (b.length > 4096) { reject(new Error('too big')); req.destroy(); } });
  req.on('end', () => { try { resolve(b ? JSON.parse(b) : {}); } catch (e) { reject(e); } });
});

const json = (res, data) => { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };

http.createServer(async (req, res) => {
  for (const [k, v] of Object.entries(HEADERS)) res.setHeader(k, v);
  const host = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
  if (!ALLOWED_HOSTS.has(host)) { res.writeHead(421); return res.end('Unknown host'); }
  const url = new URL(req.url, 'http://x');
  try {
    const d = url.pathname.match(/^\/api\/dismiss\/(\d+)$/);
    if (d && (req.method === 'POST' || req.method === 'DELETE')) {
      if (req.headers['x-requested-with'] !== 'pmjobtracker') { res.writeHead(403); return res.end('Forbidden'); }
      let ok;
      if (req.method === 'POST') {
        const body = await readBody(req);
        const reason = REASONS.has(body.reason) ? body.reason : 'other';
        ok = dismissJob(db, Number(d[1]), reason, body.note);
      } else ok = undismissJob(db, Number(d[1]));
      if (!ok) { res.writeHead(404); return res.end('Not found'); }
      return json(res, { ok: true });
    }
    const m = url.pathname.match(/^\/api\/applied\/(\d+)$/);
    if (m && (req.method === 'POST' || req.method === 'DELETE')) {
      // Changes need this header, which a cross-site page cannot send without our say-so.
      if (req.headers['x-requested-with'] !== 'pmjobtracker') { res.writeHead(403); return res.end('Forbidden'); }
      const ok = req.method === 'POST' ? markApplied(db, Number(m[1])) : unmarkApplied(db, Number(m[1]));
      if (!ok) { res.writeHead(404); return res.end('Not found'); }
      return json(res, { ok: true });
    }
    if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
    if (url.pathname === '/api/jobs') {
      const lastRun = db.prepare(`SELECT id FROM runs WHERE new_jobs > 0 ORDER BY id DESC LIMIT 1`).get();
      const unscored = db.prepare(`SELECT COUNT(*) c FROM jobs j LEFT JOIN scores s ON s.job_id = j.id WHERE s.job_id IS NULL`).get().c;
      const hiddenApplied = db.prepare(`SELECT COUNT(*) c FROM jobs j WHERE j.id IN (SELECT job_id FROM applied)
        OR j.repost_key IN (SELECT repost_key FROM applied WHERE repost_key != '')`).get().c;
      return json(res, { latestRunId: lastRun ? lastRun.id : null, unscored, hiddenApplied, jobs: query(url) });
    }
    if (url.pathname === '/api/history') {
      const applied = db.prepare(`SELECT j.id, j.source, j.title, j.company, j.url, j.location, j.posted_at, j.salary_text, s.score, a.applied_at
                                   FROM applied a JOIN jobs j ON j.id = a.job_id LEFT JOIN scores s ON s.job_id = j.id
                                   ORDER BY a.applied_at DESC`).all();
      // Jobs hidden only because they repost an applied role (not applied to themselves).
      const reposts = db.prepare(`SELECT j.id, j.source, j.title, j.company, j.url, j.posted_at, j.first_seen
                                   FROM jobs j WHERE j.id NOT IN (SELECT job_id FROM applied)
                                   AND j.repost_key IN (SELECT repost_key FROM applied WHERE repost_key != '')
                                   ORDER BY j.first_seen DESC`).all();
      const dismissed = db.prepare(`SELECT j.id, j.source, j.title, j.company, j.url, j.posted_at, x.reason, x.note, x.auto, x.dismissed_at
                                     FROM dismissed x JOIN jobs j ON j.id = x.job_id ORDER BY x.dismissed_at DESC LIMIT 300`).all();
      const deadLinks = db.prepare(`SELECT id, source, title, company, url, posted_at, link_checked_at FROM jobs WHERE link_status = 'dead'
                                     AND id NOT IN (SELECT job_id FROM dismissed) ORDER BY link_checked_at DESC LIMIT 100`).all();
      const runs = db.prepare(`SELECT * FROM runs ORDER BY id DESC LIMIT 60`).all();
      return json(res, { applied, reposts, dismissed, deadLinks, runs });
    }
    if (url.pathname === '/api/runs') return json(res, db.prepare(`SELECT * FROM runs ORDER BY id DESC LIMIT 30`).all());
    if (url.pathname === '/api/export.csv') {
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="jobs.csv"' });
      return res.end(toCsv(query(url)));
    }
    const file = path.join(PUBLIC, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname).replace(/^(\.\.[/\\])+/, ''));
    if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    console.error(e); res.writeHead(500); res.end('Server error');
  }
}).listen(PORT, '127.0.0.1', () => console.log(`PM Job Tracker on http://127.0.0.1:${PORT}`));
