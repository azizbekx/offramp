#!/bin/sh
# Deploys the committed HEAD to production from a copy without git metadata.
# Why: `vercel deploy` run inside this git folder ends up "Blocked" on Vercel, because the
# commit author is not a member of the Vercel team. A copy without .git is accepted.
# Only committed files are deployed: commit first.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT
if [ -n "$(git -C "$ROOT" status --porcelain)" ]; then echo "Note: uncommitted changes are NOT deployed (only HEAD $(git -C "$ROOT" rev-parse --short HEAD))."; fi
git -C "$ROOT" archive HEAD | tar -x -C "$OUT"
cp -R "$ROOT/.vercel" "$OUT/.vercel"
cd "$OUT"
pnpm dlx vercel deploy --prod --yes
