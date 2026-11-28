'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { checkLink } = require('../lib/linkcheck');

const reply = (status, body = '') => async () => ({ status, ok: status >= 200 && status < 300, text: async () => body });

test('LinkedIn 404 and closed wording are dead; a normal page is ok', async () => {
  const u = 'https://www.linkedin.com/jobs/view/x-123';
  assert.strictEqual((await checkLink(u, { fetchImpl: reply(404) })).status, 'dead');
  assert.strictEqual((await checkLink(u, { fetchImpl: reply(200, '<div>No longer accepting applications</div>') })).status, 'dead');
  assert.strictEqual((await checkLink(u, { fetchImpl: reply(200, '<h1>Project Manager</h1> Apply now') })).status, 'ok');
});

test('blocks, errors and unsupported sites are unknown, never dead', async () => {
  assert.strictEqual((await checkLink('https://www.linkedin.com/jobs/view/x', { fetchImpl: reply(429) })).status, 'unknown');
  assert.strictEqual((await checkLink('https://www.linkedin.com/jobs/view/x', { fetchImpl: async () => { throw new Error('timeout'); } })).status, 'unknown');
  assert.strictEqual((await checkLink('https://www.ziprecruiter.com/k/abc')).status, 'unknown');
  assert.strictEqual((await checkLink('https://www.indeed.com/viewjob?jk=1')).status, 'unknown');
});
