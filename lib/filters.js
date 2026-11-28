'use strict';
// Guardrails applied to every job before it is saved. blockReason() returns a short
// reason string when the job should be skipped, or null when it is fine to keep.

const { config } = require('../config');

const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Travel wording that means the job requires it. Each mention of "travel" is judged on the
// text right around it, so a "no travel" line does not hide a separate "travel required" one
// (and posts with no punctuation between sentences still work).
const TRAVEL_NEED = /\b(required|requirement|expected|necessary|needed|up to|as needed|as required|may|must|will|able|ability|willing|willingness|occasional(ly)?|frequent(ly)?|regular(ly)?|extensive|some|periodic(ally)?|domestic|international|overnight|\d{1,3}\s?%)\b|\d{1,3}\s?%/i;
const NO_TRAVEL = /\b(no|not|non|without|minimal|little|rarely|zero|none|never)\b[^.\n]{0,15}$|^[^.\n]{0,15}\b(not required|is not|isn'?t|none|minimal|rare|unlikely)|\b0\s?%/i;
const SITE_VISIT = /\b(on-?site|site|client|customer) visits?\b/i;

// Board text often runs sections together ("RequirementsBachelor's", "projects.PM"), which hides
// words from \b matching. Put a space at those joins before judging the text (a space, not a newline,
// so a "(Preferred)" right after the join still counts as the same line).
function spaced(text) {
  return String(text || '')
    .replace(/([a-z])([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-z0-9)\]][.!?:;])([A-Z])/g, '$1 $2');
}

// "Remote with Travel", "Remote + Travel": the arrangement line itself says travel is part of the job.
const ARRANGEMENT_TRAVEL = /\b(remote|hybrid|arrangement|location)\b[^.\n]{0,25}(\bwith|\band|[+&/])\s*$/i;

function travelHit(text) {
  const t = spaced(text);
  const re = /\btravel(l?ing|s)?\b/gi;
  let m;
  while ((m = re.exec(t))) {
    const before = t.slice(Math.max(0, m.index - 60), m.index);
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 60);
    if (NO_TRAVEL.test(before.split(/[.\n]/).pop()) || NO_TRAVEL.test(after.split(/[.\n]/)[0])) continue;
    if (ARRANGEMENT_TRAVEL.test(before.split(/[.\n]/).pop())) return (before + m[0] + after).replace(/\s+/g, ' ').trim();
    if (TRAVEL_NEED.test(before.split(/[.\n]/).pop() + ' ' + after.split(/[.\n]/)[0])) return (before + m[0] + after).replace(/\s+/g, ' ').trim();
  }
  const v = t.match(SITE_VISIT);
  return v ? t.slice(Math.max(0, v.index - 40), v.index + 60).replace(/\s+/g, ' ').trim() : null;
}

// Degree guardrail (off by default, see filters.bachelorsRequired): a post that makes a bachelor's
// degree a requirement is dropped. "Or equivalent experience", "preferred", "a plus", an
// associate's alternative, or a years-of-experience alternative all keep the job.
const DEGREE = /\bbachelor['’]?s?\b|(?<!post[- ])\bbaccalaureate\b|\b(four|4)[- ]year (college |university )?degree\b|\b(college|university|undergraduate) degree\b|\bB\.?A\.?\s?\/\s?B\.?S\.?\b|\bB\.?S\.?\s?\/\s?B\.?A\.?\b/gi;
const DEGREE_OK = /\b(or|and\/or)\s+(an?\s+)?(equivalent|comparable|commensurate|combination|(related|relevant|similar|additional)\s+(work\s+|professional\s+)?(experience|education))|equivalent\s+(work\s+|professional\s+|practical\s+|related\s+)?(experience|education|combination)|in lieu of|absence of (a |the )?degree|without (a |the )?degree|associate['’]?s?\b|\bor\s+(at least\s+|a minimum of\s+|minimum\s+)?(\d+\+?|(one|two|three|four|five|six|seven|eight|nine|ten|twelve)( \(\d+\))?)\s*(\w+\s+){0,2}years|\b(preferred|desired|desirable|a plus|\\(plus\\)|nice to have|bonus|ideal|ideally|advantageous|beneficial|helpful|not required)|(equivalent|experience)\s+(may|can|will)\s+(be\s+)?(substitut|accept|consider)/i;
const PREFERRED_HEAD = /\b(preferred|nice[- ]to[- ]have|bonus|desired|desirable|additional|extra credit)\b[^.\n]{0,25}(qualifications|skills|requirements|experience)\b|\bnice to haves?\b|\bbonus points\b/gi;
const REQUIRED_HEAD = /\b(required|minimum|basic|must[- ]have|essential|mandatory)\b[^.\n]{0,25}(qualifications|skills|requirements|experience)\b|\b(qualifications|requirements)\b\s*:|\bwhat you['’]?ll need\b|\bwhat we['’]?re looking for\b/gi;

function lastIndexOfRe(re, str) {
  let last = -1, m;
  re.lastIndex = 0;
  while ((m = re.exec(str))) last = m.index;
  return last;
}

function degreeHit(text) {
  const t = spaced(text);
  const re = new RegExp(DEGREE.source, 'gi');
  let m;
  while ((m = re.exec(t))) {
    const lineStart = t.lastIndexOf('\n', m.index) + 1;
    let lineEnd = t.indexOf('\n', m.index + m[0].length);
    if (lineEnd < 0) lineEnd = t.length;
    // Judge only the clause around the match: stop at ';' or the end of a sentence, so a "preferred"
    // belonging to the next requirement does not excuse this one.
    const lead = t.slice(Math.max(lineStart, m.index - 60), m.index).split(/;|\.\s+(?=[A-Z])/).pop();
    let tail = t.slice(m.index, Math.min(lineEnd, m.index + m[0].length + 160)).split(/\.\s+(?=[A-Z])/)[0];
    const semi = tail.indexOf(';');
    if (semi >= 0 && !/^;\s*(or\b|and\/or|in lieu|in the absence|without|equivalent|(four|4|two|2|bachelor|associate|master|high school)\b)/i.test(tail.slice(semi))) tail = tail.slice(0, semi);
    const ctx = lead + tail;
    if (DEGREE_OK.test(ctx)) continue;
    const before = t.slice(Math.max(0, m.index - 600), m.index);
    if (lastIndexOfRe(PREFERRED_HEAD, before) > lastIndexOfRe(REQUIRED_HEAD, before)) continue;
    return ctx.replace(/\s+/g, ' ').trim();
  }
  return null;
}

// `opts` defaults to config.json; tests pass their own.
function blockReason(job, opts = config.filters) {
  const title = job.title || '';
  const text = `${title}\n${job.description || ''}`;
  for (const term of opts.blockedTerms || []) {
    const re = new RegExp(`\\b${escapeRe(String(term).trim())}\\b`, 'gi');
    if (re.test(title) || re.test(job.company || '')) return `blocked term: ${term}`;
    if ((text.match(re) || []).length >= 2) return `blocked term: ${term}`;
  }
  if (opts.travel) {
    const t = travelHit(text);
    if (t) return `travel: "${t.slice(0, 140)}"`;
  }
  if (opts.bachelorsRequired) {
    const d = degreeHit(text);
    if (d) return `degree: "${d.slice(0, 140)}"`;
  }
  return null;
}

module.exports = { blockReason, travelHit, degreeHit, spaced };
