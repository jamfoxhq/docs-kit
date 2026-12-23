#!/bin/sh
# Everything CI checks, as a contributor runs it: formatting, the lint, and the tests, which build
# projects with the packed kit and load them in headless Chromium. It needs Node 24 and npm on PATH,
# and Playwright's Chromium, which `npx playwright install chromium` fetches.
set -eu
cd "$(dirname "$0")"

npm ci --no-audit --no-fund
./node_modules/.bin/prettier --check .
./node_modules/.bin/oxlint --deny-warnings
# Each test is given ten minutes at most, far more than any needs, so that one that hangs fails.
ASTRO_TELEMETRY_DISABLED=1 node --test --test-timeout=600000 "test/**/*.test.ts"
