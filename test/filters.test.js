'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { blockReason: block } = require('../lib/filters');

// Every guardrail on, so these tests do not depend on a local config.json.
const ALL = { travel: true, bachelorsRequired: true, blockedTerms: ['construction', 'data center', 'datacenter'] };
const blockReason = (j) => block(j, ALL);

const job = (title, description = '', company = 'Acme') => ({ title, description, company });

test('blocks jobs that match a blocked term', () => {
  assert.match(blockReason(job('Construction Project Manager')), /blocked term: construction/);
  assert.match(blockReason(job('Project Manager', 'Lead data center migrations across every data center.')), /blocked term: data center/);
  assert.match(blockReason(job('Project Manager', 'Own a datacenter buildout, then run the datacenter.')), /blocked term: datacenter/);
});

test('blocks jobs that require travel', () => {
  assert.match(blockReason(job('PM', 'Ability to travel 25% is required.')), /travel/);
  assert.match(blockReason(job('PM', 'This role may require travel to client sites.')), /travel/);
  assert.match(blockReason(job('PM', 'Remote with occasional on-site visits.')), /travel/);
});

test('keeps remote jobs that say no travel', () => {
  assert.strictEqual(blockReason(job('Senior Project Manager', 'Fully remote. No travel required. Lead web projects.')), null);
  assert.strictEqual(blockReason(job('Project Manager', 'Minimal travel. Agile delivery.')), null);
  assert.strictEqual(blockReason(job('Project Manager', 'Lead software delivery with Jira.')), null);
});

test('a no-travel line does not hide a separate travel requirement', () => {
  assert.match(blockReason(job('PM', 'No travel for the first year. Ability to travel 30% after.')), /travel/);
});

test('blocks jobs that require a bachelor\'s degree', () => {
  assert.match(blockReason(job('PM', 'Qualifications\n- Bachelor’s degree (required)\n- 8+ years experience')), /degree/);
  assert.match(blockReason(job('PM', "Bachelor's degree in business, computer science, or related discipline.")), /degree/);
  assert.match(blockReason(job('PM', 'Requirements: BA/BS in a technical field and 5 years of PM work.')), /degree/);
  assert.match(blockReason(job('PM', 'Must hold a four-year degree.')), /degree/);
});

test('keeps jobs where the degree is optional or replaceable', () => {
  assert.strictEqual(blockReason(job('PM', "Bachelor's degree or equivalent experience.")), null);
  assert.strictEqual(blockReason(job('PM', "Bachelor's degree (preferred)")), null);
  assert.strictEqual(blockReason(job('PM', "Bachelor's degree or 8 years of related experience.")), null);
  assert.strictEqual(blockReason(job('PM', "Associate's or bachelor's degree.")), null);
  assert.strictEqual(blockReason(job('PM', "Bachelor's degree in a related field, or equivalent work experience, is a must.")), null);
  assert.strictEqual(blockReason(job('PM', 'Required Qualifications\n- 5 years PM\nPreferred Qualifications\n- Bachelor’s degree in CS')), null);
  assert.strictEqual(blockReason(job('PM', 'Lead web projects with Jira.')), null);
});

test('a degree line after the old 3500-character cutoff is still caught', () => {
  assert.match(blockReason(job('PM', 'x '.repeat(3000) + "\nBachelor's degree required.")), /degree/);
});

test('keeps degree wording that is glued to the next sentence or offers an experience alternative', () => {
  assert.strictEqual(blockReason(job('PM', 'Two-year college degree required; four-year degree preferredExperience with Jira')), null);
  assert.strictEqual(blockReason(job('PM', "Minimum Bachelor's degree or at least five years of related experience.")), null);
  assert.strictEqual(blockReason(job('PM', 'Bachelors Degree, or four (4) additional years of related experience.')), null);
  assert.strictEqual(blockReason(job('PM', 'An undergraduate degree from an accredited college; in the absence of a degree, related job experience.')), null);
  assert.match(blockReason(job('PM', "Bachelor's degree or higher in Project Management, IT, Business.")), /degree/);
});

test('catches "Remote with Travel" arrangement lines', () => {
  assert.match(blockReason(job('PM', 'Annual Salary: $130,000 + Incentives\nWork Arrangement: Remote with Travel\nSuccessful projects need...')), /travel/);
  assert.match(blockReason(job('PM', 'Location: Remote + Travel')), /travel/);
});

test('sees degree and travel wording in text with sections run together', () => {
  assert.match(blockReason(job('PM', "Lead delivery.RequirementsBachelor's degree in Engineering, Computer Science, Systems, Business, or a related technical discipline from an accredited college or university recognized by the U.S. Department of Education.Demonstrated exposure to AI tools.")), /degree/);
  assert.match(blockReason(job('PM', 'Own the plan.TravelUp to 25% travel required.')), /travel/);
  assert.strictEqual(blockReason(job('PM', 'Lead delivery.RequirementsBachelor\'s degree or equivalent experience.')), null);
});

test('joined-up "(Preferred)" and post-baccalaureate years do not block', () => {
  assert.strictEqual(blockReason(job('PM', "Education High School / GED(Required) Bachelor'sDegree (Preferred) Certification (Preferred): CAPM")), null);
  assert.strictEqual(blockReason(job('PM', 'Minimum of fifteen years post-baccalaureate experience, or twenty years total relevant experience.')), null);
});

test('"preferred" on the next requirement does not excuse a required degree; "2 plus years" is not "a plus"', () => {
  assert.match(blockReason(job('PM', "Bachelor's degree required; advanced Excel skills and procurement experience preferred.\nAbout us")), /degree/);
  assert.match(blockReason(job('PM', "Who we're looking for Bachelor’s degree or above At least 2 plus years of relevant project management experience")), /degree/);
  assert.strictEqual(blockReason(job('PM', "Requirements High School diploma or GED. Preferred Bachelor's degree. Epic certification.")), null);
});

test('guardrails are off unless switched on', () => {
  const off = { travel: false, bachelorsRequired: false, blockedTerms: [] };
  assert.strictEqual(block(job('Construction PM', "Bachelor's degree required. Travel 50% required."), off), null);
});
