'use strict';
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  kids.forEach((k) => k !== '' && k != null && n.append(k));
  return n;
};
const SOURCES = { linkedin: 'LinkedIn', indeed: 'Indeed', ziprecruiter: 'ZipRecruiter' };
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
const REC = 70; // score at or above this counts as AI recommended

// theme
const root = document.documentElement;
const saved = localStorage.getItem('jr-theme');
if (saved) root.dataset.theme = saved;
else if (matchMedia('(prefers-color-scheme: light)').matches) root.dataset.theme = 'light';
$('theme').addEventListener('click', () => {
  const next = root.dataset.theme === 'light' ? 'dark' : 'light';
  root.dataset.theme = next; localStorage.setItem('jr-theme', next);
});

const tier = (s) => (s >= 85 ? 't-top' : s >= REC ? 't-rec' : s >= 50 ? 't-mid' : 't-low');

function ring(score, big = false) {
  const r = el('div', { className: `ring ${score == null ? 't-low' : tier(score)}${big ? ' lg' : ''}` }, el('b', { textContent: score == null ? '–' : String(score) }));
  // animate the fill after paint
  requestAnimationFrame(() => requestAnimationFrame(() => r.style.setProperty('--p', score || 0)));
  return r;
}

function timeAgo(iso) {
  if (!iso) return '';
  const d = new Date(iso); if (isNaN(d)) return iso.slice(0, 10);
  const h = (Date.now() - d) / 36e5;
  if (iso.length <= 10) return iso;
  return h < 1 ? 'just now' : h < 24 ? `${Math.floor(h)}h ago` : `${Math.floor(h / 24)}d ago`;
}

const payNum = (j) => { const m = (j.salary_text || '').replace(/,/g, '').match(/\d+/g); return m ? Math.max(...m.map(Number)) : 0; };

function details(j) {
  const box = el('div');
  if (j.summary) box.append(el('p', { className: 'why', textContent: j.summary }));
  if (j.matches.length || j.gaps.length) {
    const tags = el('div', { className: 'tags' });
    j.matches.forEach((m) => tags.append(el('span', { className: 'tag m', textContent: '✓ ' + m })));
    j.gaps.forEach((g) => tags.append(el('span', { className: 'tag g', textContent: '△ ' + g })));
    box.append(tags);
  }
  return box;
}

function meta(j, latestRunId) {
  const m = el('div', { className: 'meta' });
  if (j.run_id === latestRunId) m.append(el('span', { className: 'pill new', textContent: 'NEW' }));
  m.append(el('span', { className: `pill src-${j.source}`, textContent: SOURCES[j.source] || j.source }));
  if (j.salary_text) m.append(el('span', { className: 'pill pay', textContent: j.salary_text }));
  if (j.posted_at) m.append(el('span', { className: 'pill', textContent: timeAgo(j.posted_at) }));
  return m;
}

function actions(j) {
  const a = el('div', { className: 'actions' }, el('a', { className: 'btn apply', href: j.url, target: '_blank', rel: 'noopener noreferrer', textContent: 'Open job ↗' }));
  a.append(el('button', { type: 'button', className: 'btn ghost applied-btn', textContent: '✓ Applied', title: 'Hide this job and any reposts',
    onclick: (e) => markApplied(j, e.target.closest('.card, .topcard')) }));
  a.append(el('button', { type: 'button', className: 'btn ghost nofit-btn', textContent: '✕ Not a fit', title: 'Hide this job and tell the AI why',
    onclick: (e) => pickReason(j, e.target.closest('.card, .topcard')) }));
  const site = j.company_website || j.company_profile;
  if (site) a.append(el('a', { className: 'site', href: site, target: '_blank', rel: 'noopener noreferrer', textContent: j.company_website ? host(site) : /linkedin/.test(site) ? 'LinkedIn page' : 'Company page' }));
  return a;
}

// ---- Applied: hide the job (and its reposts) and keep a record on the History page
let toastTimer;
function toast(text, undo) {
  const t = $('toast');
  t.replaceChildren(el('span', { textContent: text }));
  if (undo) t.append(el('button', { type: 'button', className: 'toast-undo', textContent: 'Undo', onclick: undo }));
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 8000);
}
async function setApplied(id, applied) {
  const r = await fetch(`api/applied/${id}`, { method: applied ? 'POST' : 'DELETE', headers: { 'X-Requested-With': 'pmjobtracker' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
}
async function markApplied(j, node) {
  try {
    await setApplied(j.id, true);
    node.classList.add('leaving');
    setTimeout(load, 280);
    toast(`Marked applied: ${j.title} at ${j.company}`, async () => { await setApplied(j.id, false); $('toast').hidden = true; load(); });
  } catch (e) { toast(`Could not save that (${e.message}). Try again.`); }
}

// ---- Not a fit: pick a reason, the job (and its reposts) is hidden, and the AI learns from the reason
const REASONS = [
  ['travel', 'Requires travel'], ['degree', 'Needs a degree I lack'], ['experience', 'Experience I lack'],
  ['role', 'Wrong type of role'], ['industry', 'Wrong industry'], ['pay', 'Pay too low'],
  ['dead_link', 'Link is dead / closed'], ['other', 'Something else'],
];
function pickReason(j, node) {
  closeReason();
  const note = el('input', { type: 'text', className: 'nofit-note', placeholder: 'Optional: add a few words (helps the AI learn)', maxLength: 200 });
  const sheet = el('div', { className: 'nofit', id: 'nofit', role: 'dialog', 'aria-label': 'Why is this not a fit?' },
    el('p', { className: 'nofit-head', textContent: `Why is "${j.title}" not a fit?` }),
    el('div', { className: 'nofit-chips' }, ...REASONS.map(([key, label]) => el('button', { type: 'button', className: 'chip', textContent: label,
      onclick: () => dismiss(j, node, key, note.value.trim()) }))),
    note,
    el('button', { type: 'button', className: 'btn ghost', textContent: 'Cancel', onclick: closeReason }));
  document.body.append(el('div', { className: 'nofit-back', id: 'nofit-back', onclick: closeReason }), sheet);
}
function closeReason() { ['nofit', 'nofit-back'].forEach((id) => { const n = $(id); if (n) n.remove(); }); }
async function setDismissed(id, on, body) {
  const r = await fetch(`api/dismiss/${id}`, { method: on ? 'POST' : 'DELETE', headers: { 'X-Requested-With': 'pmjobtracker', 'Content-Type': 'application/json' }, body: on ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
}
async function dismiss(j, node, reason, note) {
  closeReason();
  try {
    await setDismissed(j.id, true, { reason, note });
    node.classList.add('leaving');
    setTimeout(load, 280);
    toast(`Removed: ${j.title} at ${j.company}`, async () => { await setDismissed(j.id, false); $('toast').hidden = true; load(); });
  } catch (e) { toast(`Could not save that (${e.message}). Try again.`); }
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeReason(); });

function topCard(j, latestRunId) {
  return el('div', { className: 'topcard' }, el('div', { className: 'topinner' },
    ring(j.score, true),
    el('div', {}, el('span', { className: 'ribbon', textContent: '★ Top pick' }),
      el('h2', { className: 'title' }, el('a', { href: j.url, target: '_blank', rel: 'noopener noreferrer', textContent: j.title })),
      el('p', { className: 'company', textContent: j.company }), meta(j, latestRunId), details(j)),
    el('div', { className: 'aside' }, el('div', { className: 'star-slot' }), actions(j))));
}

function card(j, i, latestRunId) {
  const c = el('article', { className: `card${j.score >= REC ? ' rec' : ''}${j.score != null && j.score < 50 ? ' low' : ''}` },
    ring(j.score),
    el('div', {}, el('h3', { className: 'title' }, el('a', { href: j.url, target: '_blank', rel: 'noopener noreferrer', textContent: j.title })),
      el('p', { className: 'company', textContent: j.company }), meta(j, latestRunId), j.score >= REC ? details(j) : ''),
    actions(j));
  c.style.animationDelay = `${Math.min(i, 14) * 40}ms`;
  return c;
}

let state = { source: '' };
async function load() {
  const p = new URLSearchParams();
  if ($('q').value) p.set('q', $('q').value);
  if (state.source) p.set('source', state.source);
  if ($('days').value) p.set('days', $('days').value);
  if ($('min').checked) p.set('min', REC);
  $('csv').href = 'api/export.csv?' + p;
  const rows = $('rows');
  if (!rows.children.length) for (let i = 0; i < 4; i++) rows.append(el('div', { className: 'skeleton' }));
  const [{ jobs, latestRunId, unscored, hiddenApplied }, runs] = await Promise.all([
    fetch('api/jobs?' + p).then((r) => r.json()), fetch('api/runs').then((r) => r.json()),
  ]);
  const sort = $('sort').value;
  const list = jobs.slice();
  if (sort === 'new') list.sort((a, b) => String(b.posted_at || b.first_seen).localeCompare(String(a.posted_at || a.first_seen)));
  if (sort === 'pay') list.sort((a, b) => payNum(b) - payNum(a));

  const last = runs[0];
  const recs = jobs.filter((j) => j.score >= REC).length;
  const best = jobs.reduce((m, j) => Math.max(m, j.score || 0), 0);
  $('status').textContent = (last ? `Last scan ${new Date(last.started_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} · ${last.status}` : 'No scans yet')
    + (unscored ? ` · ${unscored} awaiting AI score` : '')
    + (hiddenApplied ? ` · ${hiddenApplied} hidden as applied` : '');
  $('s-shown').textContent = jobs.length;
  $('s-rec').textContent = recs;
  $('s-top').textContent = best || '–';
  $('s-new').textContent = last ? last.new_jobs : '–';

  const topJob = sort === 'score' && jobs.length && jobs[0].score >= REC ? jobs[0] : null;
  const top = $('top');
  top.replaceChildren(); top.hidden = !topJob;
  if (topJob) top.append(topCard(topJob, latestRunId));
  rows.replaceChildren();
  $('empty').hidden = jobs.length > 0;
  list.filter((j) => j !== topJob).forEach((j, i) => rows.append(card(j, i, latestRunId)));
  // hand the data to the 3D layer (fx.js); it may load after this first render
  window.__jrDetail = { jobs, latestRunId, topId: topJob ? topJob.id : null };
  document.dispatchEvent(new CustomEvent('jr:render', { detail: window.__jrDetail }));
}

let t;
const later = () => { clearTimeout(t); t = setTimeout(load, 250); };
$('q').addEventListener('input', later);
for (const id of ['days', 'min', 'sort']) $(id).addEventListener('change', load);
$('filters').addEventListener('submit', (e) => e.preventDefault());
$('sources').addEventListener('click', (e) => {
  const b = e.target.closest('.chip'); if (!b) return;
  state.source = b.dataset.source;
  $('sources').querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === b));
  load();
});
document.addEventListener('keydown', (e) => {
  if (e.key === '/' && document.activeElement !== $('q')) { e.preventDefault(); $('q').focus(); }
});
load();
