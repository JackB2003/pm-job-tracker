'use strict';
// Checks that a job's "Open job" link still leads to a live post. Only LinkedIn can be checked from this
// server: Indeed and ZipRecruiter answer bots with a block page (401/403), so those come back 'unknown'
// and the job is kept. A job is only ever marked 'dead' on clear evidence (404/410 or "no longer
// accepting" wording), never on a timeout or block.
const DEAD_TEXT = /no longer accepting applications|this job (is )?no longer (available|active)|job (has )?(expired|been (filled|removed|closed))|position (has been )?(filled|closed)|posting (has )?(expired|been removed)|this (job|position|posting) (is )?(closed|expired)|no longer available/i;
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

async function checkLink(url, { timeoutMs = 15000, fetchImpl = fetch } = {}) {
  let host;
  try { host = new URL(url).hostname; } catch { return { status: 'unknown', why: 'bad url' }; }
  if (!/(^|\.)linkedin\.com$/.test(host)) return { status: 'unknown', why: 'site blocks automated checks' };
  try {
    const res = await fetchImpl(url, { redirect: 'follow', signal: AbortSignal.timeout(timeoutMs), headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' } });
    if (res.status === 404 || res.status === 410) return { status: 'dead', why: `HTTP ${res.status}` };
    if (!res.ok) return { status: 'unknown', why: `HTTP ${res.status}` };
    const body = (await res.text()).slice(0, 400000);
    const m = body.match(DEAD_TEXT);
    return m ? { status: 'dead', why: m[0] } : { status: 'ok', why: '' };
  } catch (e) { return { status: 'unknown', why: e.message }; }
}

// Checks a list of {id, url} rows politely (one at a time, short pause) and returns [{id, status, why}].
async function checkMany(rows, { pauseMs = 700, ...opts } = {}) {
  const out = [];
  for (const r of rows) {
    out.push({ id: r.id, ...(await checkLink(r.url, opts)) });
    if (/linkedin\.com/.test(r.url)) await new Promise((res) => setTimeout(res, pauseMs));
  }
  return out;
}

module.exports = { checkLink, checkMany, DEAD_TEXT };
