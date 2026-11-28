'use strict';
const fs = require('node:fs');
const path = require('node:path');

const BASE = 'https://api.apify.com/v2';
const TOKEN_FILE = process.env.APIFY_TOKEN_FILE || path.join(__dirname, '..', 'secrets', 'apify-token');

function token() {
  const t = process.env.APIFY_TOKEN || (fs.existsSync(TOKEN_FILE) ? fs.readFileSync(TOKEN_FILE, 'utf8').trim() : '');
  if (!t) throw new Error(`No Apify token. Put it in ${TOKEN_FILE}`);
  return t;
}

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`Apify ${method} ${url.replace(BASE, '')} -> ${res.status} ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

// Runs an actor and returns its dataset items. maxChargeUsd caps spend for the run.
async function runActor(actor, input, { maxChargeUsd = 0.5, timeoutSecs = 600 } = {}) {
  const started = await api('POST', `${BASE}/acts/${actor}/runs?maxTotalChargeUsd=${maxChargeUsd}&timeout=${timeoutSecs}`, input);
  const runId = started.data.id;
  const deadline = Date.now() + (timeoutSecs + 60) * 1000;
  let run = started.data;
  while (!['SUCCEEDED', 'FAILED', 'ABORTED', 'TIMED-OUT'].includes(run.status)) {
    if (Date.now() > deadline) throw new Error(`Apify run ${runId} still ${run.status} after ${timeoutSecs}s`);
    await new Promise((r) => setTimeout(r, 5000));
    run = (await api('GET', `${BASE}/actor-runs/${runId}`)).data;
  }
  if (run.status !== 'SUCCEEDED' && run.status !== 'ABORTED') throw new Error(`Apify run ${runId} ${run.status}`);
  const items = await api('GET', `${BASE}/datasets/${run.defaultDatasetId}/items?clean=true&format=json`);
  return { items, usd: run.usageTotalUsd };
}

async function usage() {
  return (await api('GET', `${BASE}/users/me/limits`)).data;
}

module.exports = { runActor, usage };
