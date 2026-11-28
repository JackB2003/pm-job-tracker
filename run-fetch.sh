#!/bin/bash
# Cron entry point. Logs to logs/fetch.log.
#   0 * * * * /path/to/pm-job-tracker/run-fetch.sh
# fetch.js checks the local hour in config.json itself, so running it hourly is safe:
# it only pulls at the morning (and optional afternoon) hour, once per day.
cd "$(dirname "$0")" || exit 1
mkdir -p logs
exec node fetch.js "$@" >> logs/fetch.log 2>&1
