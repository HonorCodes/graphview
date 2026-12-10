#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")" && pwd)
web="$root/work/t3code/apps/web"

fail() {
  printf '\ntest.sh: %s\n' "$*" >&2
  exit 1
}

command -v vp >/dev/null 2>&1 || fail "vp (Vite+) was not found. See ./build.sh for how to install it."
if [ ! -f "$web/src/components/graph/GraphViewPage.tsx" ] || [ ! -d "$web/node_modules" ]; then
  fail "work/t3code is missing or has no GraphView build. Run ./build.sh first."
fi

browsers=${PLAYWRIGHT_BROWSERS_PATH:-}
if [ -z "$browsers" ]; then
  case "$(uname -s)" in
    Darwin) browsers="$HOME/Library/Caches/ms-playwright" ;;
    *) browsers="$HOME/.cache/ms-playwright" ;;
  esac
fi
if [ -z "$(find "$browsers" -name 'chrome-headless-shell*' -type f -print -quit 2>/dev/null)" ]; then
  cat >&2 <<EOF
The browser tests run in Playwright's headless Chromium, which was not found
in $browsers. Install it with the Playwright version that T3 Code pins:

  (cd "$web" && vp exec playwright install --only-shell chromium)

On Linux, Playwright may also ask for system libraries; see
https://playwright.dev/docs/browsers#install-system-dependencies
Then run ./test.sh again.
EOF
  exit 1
fi

cd "$web"
vp test run --passWithNoTests --project unit --project browser src/components/graph "$@"
