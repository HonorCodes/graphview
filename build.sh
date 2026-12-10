#!/usr/bin/env bash
set -euo pipefail

T3CODE_TAG=v0.1.16-nightly.20261208.5927
T3CODE_COMMIT=8a2ae443ffc0ebe8389447dba4631fe20f9e70d7
T3CODE_URL=https://github.com/pingdotgg/t3code

root=$(cd "$(dirname "$0")" && pwd)
work="$root/work"
checkout="$work/t3code"
patch="$root/patches/t3code-${T3CODE_TAG#v}.patch"
output="$root/dist/graphview-frontend"

usage() {
  cat <<EOF
Usage: ./build.sh [--clean] [--t3code <path>]

Downloads T3 Code $T3CODE_TAG from $T3CODE_URL, adds GraphView to it
and builds the web frontend into dist/graphview-frontend/.

  --clean           Delete work/ and dist/ first and start over.
  --t3code <path>   Take T3 Code from an existing clean checkout of
                    $T3CODE_TAG instead of downloading it.
  -h, --help        Show this help.
EOF
}

fail() {
  printf '\nbuild.sh: %s\n' "$*" >&2
  exit 1
}

step() {
  printf '\n==> %s\n' "$*"
}

clean=0
source_repo=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --clean) clean=1 ;;
    --t3code)
      [ "$#" -ge 2 ] || fail "--t3code needs a path"
      source_repo=$2
      shift
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      usage >&2
      exit 2
      ;;
  esac
  shift
done

step "Checking prerequisites"
missing=0
if ! command -v git >/dev/null 2>&1; then
  missing=1
  cat >&2 <<EOF
git was not found. Install it from https://git-scm.com/downloads
or with your system's package manager.
EOF
fi
if ! command -v vp >/dev/null 2>&1; then
  missing=1
  cat >&2 <<EOF
vp (Vite+) was not found. T3 Code installs its dependencies and builds with
Vite+, which also provides the Node.js version that T3 Code pins. Install it
as T3 Code's development guide describes:

  https://viteplus.dev/guide/
  https://github.com/pingdotgg/t3code/blob/$T3CODE_TAG/docs/operations/00_development.md

  macOS and Linux:     curl -fsSL https://vite.plus | bash
  Windows PowerShell:  irm https://vite.plus/ps1 | iex

Then open a new terminal, so that vp is on your PATH, and run ./build.sh again.
EOF
fi
[ "$missing" -eq 0 ] || exit 1
printf 'git: %s\nvp:  %s\n' "$(git --version)" "$(vp --version 2>/dev/null | head -n 1)"

if [ "$clean" -eq 1 ]; then
  step "Removing work/ and dist/"
  rm -rf "$work" "$root/dist"
fi

if [ -n "$source_repo" ]; then
  [ -d "$source_repo" ] || fail "$source_repo is not a directory"
  source_repo=$(cd "$source_repo" && pwd)
  head=$(git -C "$source_repo" rev-parse --verify --quiet 'HEAD^{commit}') \
    || fail "$source_repo is not a git checkout"
  [ "$head" = "$T3CODE_COMMIT" ] \
    || fail "$source_repo is at commit $head, not $T3CODE_TAG ($T3CODE_COMMIT). Check out $T3CODE_TAG there first."
  [ -z "$(git -C "$source_repo" status --porcelain --untracked-files=no)" ] \
    || fail "$source_repo has uncommitted changes. Use a clean checkout of $T3CODE_TAG."
fi

if [ -d "$checkout/.git" ] && git -C "$checkout" cat-file -e "$T3CODE_COMMIT^{commit}" 2>/dev/null; then
  step "Reusing T3 Code in work/t3code"
else
  rm -rf "$checkout"
  mkdir -p "$work"
  git init --quiet "$checkout"
  if [ -n "$source_repo" ]; then
    step "Copying T3 Code $T3CODE_TAG from $source_repo"
    git -C "$checkout" fetch --quiet --depth 1 --no-tags "file://$source_repo" HEAD \
      || fail "could not copy T3 Code from $source_repo"
  else
    step "Downloading T3 Code $T3CODE_TAG from $T3CODE_URL"
    git -C "$checkout" fetch --depth 1 --no-tags "$T3CODE_URL" "refs/tags/$T3CODE_TAG" \
      || fail "could not download $T3CODE_TAG from $T3CODE_URL"
  fi
  fetched=$(git -C "$checkout" rev-parse --verify 'FETCH_HEAD^{commit}')
  [ "$fetched" = "$T3CODE_COMMIT" ] \
    || fail "$T3CODE_TAG resolved to commit $fetched, expected $T3CODE_COMMIT. Refusing to build."
fi

step "Resetting work/t3code to $T3CODE_TAG"
git -C "$checkout" checkout --quiet --force --detach "$T3CODE_COMMIT"
git -C "$checkout" clean --quiet -d --force
[ "$(git -C "$checkout" rev-parse HEAD)" = "$T3CODE_COMMIT" ] || fail "work/t3code is not at $T3CODE_COMMIT"
printf 'T3 Code commit: %s\n' "$T3CODE_COMMIT"

step "Adding GraphView"
cp -R "$root/overlay/." "$checkout/"
if ! git -C "$checkout" apply --check "$patch"; then
  fail "the GraphView patch does not apply to this T3 Code source. This version of GraphView
matches T3 Code $T3CODE_TAG only; check that work/t3code is that version, or run ./build.sh --clean."
fi
git -C "$checkout" apply "$patch"

step "Installing dependencies (vp i)"
(cd "$checkout" && vp i)

step "Building the web app (vp build in apps/web)"
(cd "$checkout/apps/web" && vp build)
[ -f "$checkout/apps/web/dist/index.html" ] || fail "the build did not produce apps/web/dist/index.html"

rm -rf "$output"
mkdir -p "$root/dist"
cp -R "$checkout/apps/web/dist" "$output"

cat <<EOF

Done. The GraphView frontend is in:

  $output

To load it:
  1. Open the T3 Code desktop app, version ${T3CODE_TAG#v}.
  2. Choose View > Use Custom Frontend...
  3. Select the folder above and choose Trust and Use.

If the menu bar is hidden (Linux), quit T3 Code and add this key to
desktop-settings.json in the T3 Code user-data folder (~/.t3/userdata/ by default):

  "customFrontend": { "directory": "$output" }

To go back, choose View > Restore Bundled Frontend, or remove that key.
EOF
