'use strict';

const DAY_MS = 24 * 3600 * 1000;

function pick(item, keys) {
  for (const k of keys) {
    const v = k.split('.').reduce((o, p) => (o == null ? undefined : o[p]), item);
    if (v !== undefined && v !== null && String(v).trim() !== '') return v;
  }
  return undefined;
}

// Turns "2026-11-03", "2026-11-03T14:00:00Z", "Today", "3 hours ago", "1 day ago"
// into { iso, precise }. precise=false means only the day is known.
function parsePosted(value, now = new Date()) {
  if (value === undefined || value === null) return null;
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return { iso: s, precise: false };
  if (/^\d{4}-\d{2}-\d{2}T/.test(s) || /^\d{10,13}$/.test(s)) {
    const d = new Date(/^\d+$/.test(s) ? Number(s.length === 10 ? s + '000' : s) : s);
    if (isNaN(d)) return null;
    // Boards that only know the day stamp it at midnight: 00:00Z, or 05:00Z / 06:00Z (midnight US Central, which
    // Indeed uses). Treat those as day-only, otherwise a job posted "yesterday" looks 32+ hours old at the 8am run.
    return /T(00|05|06):00:00\.000Z$/.test(d.toISOString())
      ? { iso: d.toISOString().slice(0, 10), precise: false } : { iso: d.toISOString(), precise: true };
  }
  const t = s.toLowerCase();
  if (/^(today|just posted|new|active today)/.test(t)) return { iso: now.toISOString().slice(0, 10), precise: false };
  if (t === 'yesterday') return { iso: new Date(now - DAY_MS).toISOString().slice(0, 10), precise: false };
  const m = t.match(/(\d+)\s*(minute|min|hour|hr|day|week|month)s?\s*ago/);
  if (m) {
    const n = Number(m[1]);
    const unit = { minute: 6e4, min: 6e4, hour: 36e5, hr: 36e5, day: DAY_MS, week: 7 * DAY_MS, month: 30 * DAY_MS }[m[2]];
    const d = new Date(now - n * unit);
    return unit < DAY_MS ? { iso: d.toISOString(), precise: true } : { iso: d.toISOString().slice(0, 10), precise: false };
  }
  const d = new Date(s);
  return isNaN(d) ? null : { iso: d.toISOString(), precise: true };
}

// Under 24h. Day-only dates count if they are today or yesterday (UTC), since the
// boards don't give a time of day. Unknown dates are kept: the actor-side filter
// already restricted the search to the last day.
function withinLast24h(posted, now = new Date()) {
  if (!posted) return true;
  if (posted.precise) return now - new Date(posted.iso) <= DAY_MS + 36e5;
  const today = now.toISOString().slice(0, 10);
  const yesterday = new Date(now - DAY_MS).toISOString().slice(0, 10);
  return posted.iso === today || posted.iso === yesterday;
}

const clean = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const COMPANY_NOISE = /\b(inc|llc|ltd|lp|llp|plc|corp|corporation|co|company|the)\b/g;
const TITLE_NOISE = /\b(remote|hybrid|us|usa|u s)\b/g;

// Same title at the same company counts as one job, whichever board it came from.
// "Remote"/"hybrid" wording, punctuation, and company suffixes (Inc, LLC...) are ignored when
// comparing; other bracketed text such as "(Water)" still tells two postings apart.
function dedupeKey(company, title) {
  const t = clean(title).replace(TITLE_NOISE, ' ');
  const c = clean(company).replace(COMPANY_NOISE, ' ');
  return `${c.replace(/\s+/g, ' ').trim()}|${t.replace(/\s+/g, ' ').trim()}`;
}

// Looser than dedupeKey: also ignores seniority/level words, numbers and requisition codes, so
// "Sr. Project Manager II (REQ-1234)" and "Project Manager" at the same company count as the same role.
// Used to hide reposts of a job you already applied to.
const LEVEL_NOISE = /\b(sr|senior|jr|junior|lead|principal|staff|associate|contract|contractor|temporary|temp|full time|part time|i|ii|iii|iv|v)\b/g;
function repostKey(company, title) {
  const t = clean(String(title || '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')).replace(TITLE_NOISE, ' ').replace(LEVEL_NOISE, ' ').replace(/\d+/g, ' ');
  const c = clean(company).replace(COMPANY_NOISE, ' ');
  return `${c.replace(/\s+/g, ' ').trim()}|${t.replace(/\s+/g, ' ').trim()}`;
}

function stripHtml(s) {
  return String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+\n/g, '\n').replace(/[ \t]{2,}/g, ' ').trim();
}

function asUrl(v) {
  if (!v) return undefined;
  const s = String(v).trim();
  if (/^https?:\/\//i.test(s)) return s;
  return /^[\w-]+(\.[\w-]+)+(\/|$)/.test(s) ? `https://${s}` : undefined;
}

const REMOTE_YES = /\b(remote|work(ing)? from home|telecommut\w*|work from anywhere|distributed team)\b/i;
const REMOTE_STRONG = /fully remote|100% remote|remote[- ]first|this is a remote|remote position|remote role|remote,? (us|u\.s\.|usa|united states)/i;
const NOT_REMOTE = /\bhybrid\b|\bon-?site\b|in[- ]office|in the office/i;

// Strictly remote. Trust a board's own flag; otherwise read the title, location and the
// start of the description. Hybrid / on-site wording rejects unless the post also says
// plainly that it is fully remote.
function isRemote(item, job) {
  if (item.isRemote === true) return true;
  if (item.isRemote === false) return false;
  const head = [job.title, job.location].join(' ');
  if (NOT_REMOTE.test(head)) return false;
  const body = String(job.description || '').slice(0, 2000);
  if (NOT_REMOTE.test(body) && !REMOTE_STRONG.test(body)) return false;
  if (REMOTE_YES.test(head) || REMOTE_YES.test(body)) return true;
  return /^(united states|usa?|remote)$/i.test(String(job.location || '').trim());
}

function locationText(v) {
  if (!v || typeof v === 'string') return v;
  return [v.city, v.admin1Code].filter(Boolean).join(', ') || v.countryName || undefined;
}

const HOURS = 2080;
const annualize = (v, unit) => (unit === 'hour' ? v * HOURS : unit === 'week' ? v * 52 : unit === 'month' ? v * 12 : v);
const unitOf = (u) => (/hour|^hr/i.test(u) ? 'hour' : /week|^wk/i.test(u) ? 'week' : /month|^mo/i.test(u) ? 'month' : /year|^yr|annum/i.test(u) ? 'year' : null);

// Annual USD range from text such as "$90,000 - $110,000", "$45-$55/hr", "$90k-$110k".
function parseSalaryText(text) {
  const s = String(text || '').replace(/\u00a0/g, ' ');
  const m = s.match(/\$\s?(\d[\d,]*(?:\.\d+)?)\s*(k)?\s*(?:(?:\/|per\s*|an?\s*)\s*(yr|year|hr|hour|annum|mo|month|week|wk))?\s*(?:-|–|—|to)\s*\$?\s?(\d[\d,]*(?:\.\d+)?)\s*(k)?\s*(?:(?:\/|per\s*|an?\s*)\s*(yr|year|hr|hour|annum|mo|month|week|wk))?/i);
  if (!m) return null;
  let lo = parseFloat(m[1].replace(/,/g, '')), hi = parseFloat(m[4].replace(/,/g, ''));
  if (m[2]) lo *= 1000; else if (m[5] && lo < 1000) lo *= 1000;
  if (m[5]) hi *= 1000;
  const unit = unitOf(m[3] || m[6] || '') || (hi < 400 ? 'hour' : 'year');
  return finishSalary(lo, hi, unit);
}

// Rejects nonsense (project budgets like "$1 - $5 million", reversed ranges).
function finishSalary(lo, hi, unit) {
  const min = Math.round(annualize(lo, unit)), max = Math.round(annualize(hi, unit));
  if (!(min >= 20000 && max <= 1500000 && min <= max)) return null;
  return { min, max };
}

function salaryFromItem(item, description) {
  const zMin = Number(item.salaryMinAnnual), zMax = Number(item.salaryMaxAnnual);
  if (zMin || zMax) { const r = finishSalary(zMin || zMax, zMax || zMin, 'year'); if (r) return r; }
  const b = item.baseSalary;
  if (b && typeof b === 'object' && (b.min || b.max)) {
    const r = finishSalary(Number(b.min || b.max), Number(b.max || b.min), unitOf(b.unitOfWork || b.unit || '') || 'year');
    if (r) return r;
  }
  for (const t of [item.salary, item.salaryText, item.salaryInfo && [].concat(item.salaryInfo).join(' - ')]) {
    const r = parseSalaryText(t);
    if (r) return r;
  }
  return parseSalaryText(String(description || '').slice(0, 6000));
}

const money = (v) => '$' + v.toLocaleString('en-US');
const salaryLabel = (s) => (s ? (s.min === s.max ? money(s.min) : `${money(s.min)} – ${money(s.max)}`) + '/yr' : undefined);

const isLinkedIn = (u) => /linkedin\.com/i.test(u || '');

// Each board returns different field names; try the known ones in order.
function mapItem(source, item, now = new Date()) {
  if (!item || item.error) return null;
  const title = pick(item, ['title', 'positionName', 'jobTitle', 'name']);
  const company = pick(item, ['companyName', 'company', 'employer.name', 'company.name', 'hiringCompany']);
  const url = asUrl(pick(item, ['url', 'jobUrl', 'link', 'applyUrl', 'externalApplyLink']));
  if (!title || !company || !url) return null;
  const sourceId = String(pick(item, ['id', 'jobId', 'job_id', 'listingKey', 'key']) || url);
  const site = asUrl(pick(item, ['companyWebsite', 'company.website', 'company.websiteUrl', 'companyInfo.companyWebsite',
    'companyInfo.website', 'employer.corporateWebsite', 'employer.websiteUrl', 'employer.website', 'website', 'company_url', 'companyDomain']));
  const profile = asUrl(pick(item, ['companyUrl', 'companyLink', 'company.url']));
  const posted = parsePosted(pick(item, ['postingDateParsed', 'postedDate', 'datePublished', 'publishedAt', 'datePosted', 'postedAt', 'postedTimeAgo', 'date_posted',
    'posted_at', 'listedAt', 'date', 'scrapedAt']), now);
  let desc = pick(item, ['description', 'descriptionText', 'jobDescription', 'snippet', 'descriptionHtml', 'descriptionHTML']);
  if (desc && typeof desc === 'object') desc = desc.text || desc.html || desc.markdown || ''; // Indeed nests it
  const job = {
    source, sourceId, title: String(title).trim(), company: String(company).trim(),
    website: site && !isLinkedIn(site) ? site : undefined,
    profile: profile || (site && isLinkedIn(site) ? site : undefined),
    location: locationText(pick(item, ['location', 'formattedLocation', 'jobLocation'])),
    description: stripHtml(desc),
    url, postedAt: posted ? posted.iso : undefined, _posted: posted,
    dedupeKey: dedupeKey(company, title),
  };
  job.remote = isRemote(item, job);
  const sal = salaryFromItem(item, desc);
  if (sal) { job.salaryMin = sal.min; job.salaryMax = sal.max; job.salaryText = salaryLabel(sal); }
  return job;
}

module.exports = { repostKey, parseSalaryText, salaryFromItem, salaryLabel, isRemote, pick, parsePosted, withinLast24h, dedupeKey, mapItem, stripHtml };
