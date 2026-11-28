# Security

## Reporting a problem

Please use GitHub's **Report a vulnerability** option on the Security tab of this repository (private reporting), rather than opening a public issue. I will reply as soon as I can.

## Design notes

PM Job Tracker is a single-user tool that runs on your own machine.

- **Local only.** The server binds to `127.0.0.1` and refuses requests whose `Host` header is not `localhost`, `127.0.0.1` or something you list in `ALLOWED_HOSTS` (this blocks DNS-rebinding attacks from other websites).
- **No login.** There is deliberately no authentication. If you expose it beyond localhost, put authentication in front of it.
- **State changes need a custom header,** which a page on another site cannot send, so other sites cannot mark jobs as applied or removed.
- **Job text is untrusted.** It is rendered with `textContent` only, links are limited to `http` and `https`, and CSV export neutralizes cells that start with `=`, `+`, `-` or `@` so a malicious posting cannot run as a spreadsheet formula. A strict Content-Security-Policy is sent with every response.
- **AI scoring has no tools.** `claude -p` runs with tools, MCP servers, slash commands and settings disabled, in an empty temporary directory.
- **Secrets stay out of git.** `secrets/`, `config.json`, `data/` and `logs/` are git-ignored. Tokens are never logged.
- **No runtime dependencies,** so there is no dependency tree to audit. The only bundled third-party code is three.js (MIT) in `public/fx.js`.

## What you should do

- Keep `secrets/` readable only by you (`chmod 700 secrets && chmod 600 secrets/*`).
- Remove contact details from your resume before saving it as text.
- Set a monthly spending limit in your Apify account.
