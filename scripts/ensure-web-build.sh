#!/bin/sh
set -eu

dist=apps/web/dist
marker=$dist/.build-version
version=dirty
if head=$(git rev-parse --verify HEAD 2>/dev/null) &&
   changes=$(git status --porcelain --untracked-files=normal -- apps/web packages/core package.json package-lock.json tsconfig.base.json) &&
   [ -z "$changes" ]; then
    version=$head
    if [ -f "$dist/index.html" ] && [ -f "$marker" ] && [ "$(cat "$marker")" = "$version" ]; then
        exit 0
    fi
fi

rm -f "$marker"
npm run build
test -f "$dist/index.html"
printf '%s\n' "$version" > "$marker"
