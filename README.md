<div align="center">

# PM Job Tracker

**A daily scan of remote project manager jobs, scored against your resume.**

Pulls fresh postings from LinkedIn, Indeed and ZipRecruiter, removes duplicates and jobs you would never take, and uses Claude to rank what is left by how well each one fits you. Runs on your own machine. Your resume and your job list never leave it, except for the text sent to the two services you choose to use (see [Privacy](#privacy)).

[![CI](https://github.com/JackB2003/pm-job-tracker/actions/workflows/ci.yml/badge.svg)](https://github.com/JackB2003/pm-job-tracker/actions/workflows/ci.yml)
![Node 22.13+](https://img.shields.io/badge/node-%3E%3D22.13-3c873a)
![Dependencies: none](https://img.shields.io/badge/runtime%20dependencies-none-2ea44f)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

<img src="docs/images/jobs.png" alt="The PM Job Tracker main page: summary counters, filters, and a top-pick job card with a 92 match score" width="880">

</div>

> The screenshots use made-up companies and jobs from the built-in demo data.

## What it does

- **Daily scan.** Once a day (and once more in the afternoon for Indeed) it searches for remote *Project Manager*, *Project Support* and *Project Management* roles posted in the last 24 hours.
- **Strictly remote, no repeats.** Hybrid and on-site posts are dropped. The same job on two boards, or a repost of one you already handled, shows up once.
- **Guardrails you control.** Optionally skip jobs that require travel, require a bachelor's degree, or mention terms you never want (for example "construction"). See [Configuration](#configuration).
- **AI match score.** Claude reads each new job against your resume and gives a 0 to 100 score, a one-line reason, what matches and what is missing. A cheap first pass (Haiku) rules out clear misses so the closer read (Sonnet) only sees plausible jobs.
- **Hard requirements are checked.** If a post states a requirement your resume clearly fails (a required certification, a clearance), the job is moved to *Removed jobs* with the reason, and you can bring it back.
- **Learns from your "Not a fit" clicks.** Your last removals and the reasons you gave are passed to the scorer as guidance.
- **Dead links are hidden.** LinkedIn listings that have closed are detected and removed from the list.
- **CSV export, applied history and a 3D radar view** (the radar is optional and can be switched off with the ✦ button).

<table>
  <tr>
    <td><img src="docs/images/history.png" alt="History page showing applied jobs, removed jobs with reasons, and the scan log" width="520"></td>
    <td><img src="docs/images/jobs-mobile.png" alt="The main page on a phone" width="220"></td>
  </tr>
</table>

## Quick look (no accounts needed)

```bash
git clone https://github.com/JackB2003/pm-job-tracker.git
cd pm-job-tracker
npm run demo
```

Open <http://127.0.0.1:3024>. The demo fills a separate database with fictional jobs. It does not call Apify or Claude, and it does not touch any real data.

## Setup

You need **Node 22.13 or newer** (the app uses the built-in `node:sqlite`, so there is nothing to `npm install`). To fetch real jobs you also need:

| For | You need | Cost |
| --- | --- | --- |
| Job pulls | An [Apify](https://apify.com) account and API token | Pay per use. In my own use it came to roughly $10 a month for LinkedIn, Indeed and ZipRecruiter once a day. Check your own usage and set a monthly limit in Apify's billing settings. |
| AI scoring (optional) | [Claude Code](https://docs.claude.com/en/docs/claude-code) installed and signed in | Uses your Claude plan. Without it the jobs are still fetched, just not ranked. |

1. **Save your tokens.** Put your Apify token in `secrets/apify-token` (or set `APIFY_TOKEN`). The folder is git-ignored. Restrict it: `chmod 700 secrets && chmod 600 secrets/*`.
2. **Save your resume as plain text** in `secrets/resume.txt` (or set `RESUME_FILE`). Remove your phone number, email and street address first, since the text is sent to Claude for scoring.
3. **Optional: configure.** `cp config.example.json config.json` and edit it ([Configuration](#configuration)).
4. **Start the page:** `npm start`, then open <http://127.0.0.1:3024>.
5. **Run a pull** to see it work: `node fetch.js --force`. Add `--source=linkedin` to try one board, or `--dry` to print what would be saved without saving it.
6. **Schedule it.** Add an hourly cron entry: `0 * * * * /path/to/pm-job-tracker/run-fetch.sh`. The script only pulls at the hours set in `config.json`, and only once per day, so running it hourly is safe and handles daylight saving.

To use a Claude token instead of your interactive login (useful on a server), run `claude setup-token` and save the result in `secrets/claude-token`.

## Configuration

`config.json` is optional. Anything you leave out keeps its default (see [`config.js`](config.js)).

| Setting | Default | Meaning |
| --- | --- | --- |
| `timezone` | `America/Chicago` | Time zone used to decide when the daily pull may run. |
| `morningHour` / `afternoonHour` | `8` / `15` | Local hours for the full pull and the Indeed-only pull. Set `afternoonHour` to `null` to disable the second one. |
| `keywords` | Project Manager, Project Support, Project Management | Titles searched on every board. |
| `filters.travel` | `true` | Skip posts where travel is part of the job. |
| `filters.bachelorsRequired` | `false` | Skip posts that make a bachelor's degree a hard requirement. Turn on only if you do not have one. |
| `filters.blockedTerms` | `[]` | Skip a job when a term is in its title or company, or appears twice in the post. |
| `candidateNotes` | empty | Facts your resume does not say, read by the scorer. |
| `models` | haiku / sonnet | Claude models for the first pass and the closer read. |

## Commands

| Command | What it does |
| --- | --- |
| `npm start` | Start the web page on `127.0.0.1:3024` (`PORT` to change). |
| `npm run demo` | Start the page on fictional demo data. |
| `node fetch.js [--force] [--dry] [--source=linkedin] [--keyword="Project Manager"] [--noscore]` | Pull jobs now. |
| `node score.js [--limit=N] [--rescore] [--dry]` | Score jobs that have no score yet. |
| `node recheck.js [--dry]` | Apply today's guardrails to jobs already saved. |
| `npm test` | Run the tests (no network, no AI calls). |

## How it works

```
cron ─▶ fetch.js ─▶ Apify actors (LinkedIn, Indeed, ZipRecruiter)
                      │  map to one shape, strict-remote check, last 24 h, duplicates dropped
                      ▼
                   guardrails (lib/filters.js) ─▶ SQLite (data/jobs.db)
                      │
                      ▼
                   linkcheck.js (closed LinkedIn listings)  ─▶  score.js ─▶ Claude (headless, no tools)
                                                                     │
                       server.js + public/  ◀── scores, reasons ─────┘
```

- **Plain Node, no runtime dependencies.** SQLite through `node:sqlite`, HTTP through `node:http`. The page is vanilla JavaScript. The 3D radar uses [three.js](https://threejs.org), pre-built into `public/fx.js` (source in `tools/`, see [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)).
- **Claude gets no tools.** Scoring runs `claude -p` with tools disabled, so nothing inside a job post can make it read files or run commands. Job posts are also marked as untrusted data in the prompt.
- **Costs are bounded.** Each Apify run has a per-run spend cap, ZipRecruiter full text is only fetched for new jobs that already passed every filter, and the Haiku first pass keeps Sonnet usage down.

## Privacy

- Job data and your decisions stay in a local SQLite file under `data/`.
- Your **resume text** and the **job posts** are sent to Claude for scoring. Job search terms are sent to Apify. Nothing else is sent anywhere.
- No analytics, no accounts, no telemetry.

## Security

The page binds to `127.0.0.1` only and has no login, because it is meant for one person on their own machine. Do not expose it to the internet as is. If you put it behind a reverse proxy, add authentication there and set `ALLOWED_HOSTS` to your domain. Details, and how to report a problem, are in [SECURITY.md](SECURITY.md).

## Project layout

```
fetch.js · score.js · linkcheck.js · recheck.js   command-line jobs
server.js · public/                                web page and JSON API
lib/                                               sources, normalizing, filters, scorer, database
config.js · config.example.json                    settings
demo/seed.js                                       fictional demo data
test/                                              node:test suites
tools/                                             source for the 3D radar bundle
```

## Limitations

- Indeed and ZipRecruiter block automated link checks, so only LinkedIn listings are checked for closure.
- Board scrapers change. If a board returns nothing, check the actor named in `lib/sources.js` on Apify.
- Scores are a guide, not a verdict. Read the job.

## License

[MIT](LICENSE). Third-party notices are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
