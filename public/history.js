'use strict';
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  kids.forEach((k) => k !== '' && k != null && n.append(k));
  return n;
};
const SOURCES = { linkedin: 'LinkedIn', indeed: 'Indeed', ziprecruiter: 'ZipRecruiter' };
const when = (iso) => (iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '');

// theme (same switch as the main page)
const root = document.documentElement;
const saved = localStorage.getItem('jr-theme');
if (saved) root.dataset.theme = saved;
else if (matchMedia('(prefers-color-scheme: light)').matches) root.dataset.theme = 'light';
$('theme').addEventListener('click', () => {
  const next = root.dataset.theme === 'light' ? 'dark' : 'light';
  root.dataset.theme = next; localStorage.setItem('jr-theme', next);
});

let timer;
function toast(text) {
  const t = $('toast'); t.textContent = text; t.hidden = false;
  clearTimeout(timer); timer = setTimeout(() => { t.hidden = true; }, 5000);
}

async function restore(j) {
  const r = await fetch(`api/applied/${j.id}`, { method: 'DELETE', headers: { 'X-Requested-With': 'pmjobtracker' } });
  if (!r.ok) return toast(`Could not undo that (HTTP ${r.status}).`);
  toast(`Back on the main list: ${j.title}`);
  load();
}

const REASON_LABELS = { travel: 'Requires travel', degree: 'Needs a degree', experience: 'Experience lacking', role: 'Wrong role', industry: 'Wrong industry',
  pay: 'Pay too low', dead_link: 'Link dead / closed', requirements: 'Requirements not met', other: 'Other' };

async function undoDismiss(j) {
  const r = await fetch(`api/dismiss/${j.id}`, { method: 'DELETE', headers: { 'X-Requested-With': 'pmjobtracker' } });
  if (!r.ok) return toast(`Could not undo that (HTTP ${r.status}).`);
  toast(`Back on the main list: ${j.title}`);
  load();
}

function dismissedRow(j) {
  const meta = el('div', { className: 'meta' }, el('span', { className: `pill src-${j.source}`, textContent: SOURCES[j.source] || j.source },),
    el('span', { className: 'pill', textContent: REASON_LABELS[j.reason] || j.reason }),
    el('span', { className: 'pill', textContent: `${j.auto ? 'Removed by the app' : 'You removed'} ${when(j.dismissed_at)}` }));
  if (j.note) meta.append(el('span', { className: 'pill note', textContent: j.note }));
  return el('article', { className: 'hist-row repost' },
    el('div', {}, el('h3', { textContent: j.title }), el('p', { className: 'muted', textContent: j.company }), meta),
    el('div', { className: 'actions' }, el('a', { className: 'btn ghost', href: j.url, target: '_blank', rel: 'noopener noreferrer', textContent: 'Open job ↗' }),
      el('button', { type: 'button', className: 'btn ghost', textContent: '↩ Bring back', onclick: () => undoDismiss(j) })));
}

function row(j, applied) {
  const meta = el('div', { className: 'meta' }, el('span', { className: `pill src-${j.source}`, textContent: SOURCES[j.source] || j.source }));
  if (j.score != null) meta.append(el('span', { className: 'pill', textContent: `Score ${j.score}` }));
  if (j.salary_text) meta.append(el('span', { className: 'pill pay', textContent: j.salary_text }));
  meta.append(el('span', { className: 'pill', textContent: applied ? `Applied ${when(j.applied_at)}` : `Seen ${when(j.first_seen)}` }));
  const actions = el('div', { className: 'actions' }, el('a', { className: 'btn ghost', href: j.url, target: '_blank', rel: 'noopener noreferrer', textContent: 'Open job ↗' }));
  if (applied) actions.append(el('button', { type: 'button', className: 'btn ghost', textContent: '↩ Not applied', onclick: () => restore(j) }));
  return el('article', { className: `hist-row${applied ? '' : ' repost'}` },
    el('div', {}, el('h3', { textContent: j.title }), el('p', { className: 'muted', textContent: j.company }), meta), actions);
}

function sources(detail) {
  try {
    const d = JSON.parse(detail || '{}');
    return Object.entries(d).map(([k, v]) => `${SOURCES[k] || k}: ${v.added || 0} new` + (v.errors && v.errors.length ? ' (error)' : '')).join(' · ');
  } catch { return ''; }
}

async function load() {
  const { applied, reposts, dismissed, runs } = await fetch('api/history').then((r) => r.json());
  $('status').textContent = `${applied.length} applied · ${dismissed.length} removed · ${runs.length} scans on record`;
  $('dismissed').replaceChildren(...dismissed.map(dismissedRow));
  $('dismissed-empty').hidden = dismissed.length > 0;
  $('applied').replaceChildren(...applied.map((j) => row(j, true)));
  $('applied-empty').hidden = applied.length > 0;
  $('rp-title').hidden = reposts.length === 0;
  $('reposts').replaceChildren(...reposts.map((j) => row(j, false)));
  $('runs').replaceChildren(...runs.map((r) => el('div', { className: 'run-row' },
    el('span', { textContent: when(r.started_at) }),
    el('span', { className: r.status === 'ok' ? '' : 'bad', textContent: r.status }),
    el('span', { className: 'detail muted', textContent: `${r.new_jobs} new jobs${sources(r.detail) ? ' · ' + sources(r.detail) : ''}` }))));
}
load().catch((e) => { $('status').textContent = `Could not load history (${e.message})`; });
