#!/bin/sh
set -eu

ensure=$PWD/scripts/ensure-web-build.sh
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
export PATH="$work:$PATH"
cat > npm <<'MOCK'
#!/bin/sh
set -eu
test "$*" = "run build"
test -z "${FAIL_BUILD:-}"
mkdir -p apps/web/dist
echo built >> builds
cp packages/core/source apps/web/dist/index.html
MOCK
chmod +x npm
mkdir -p packages/core
echo first > packages/core/source
marker=apps/web/dist/.build-version
sh "$ensure"
test "$(cat "$marker")" = dirty
git init -q
git add packages/core/source
git -c user.name=test -c user.email=test@example.org -c commit.gpgsign=false commit -qm first
echo dist/ >> .git/info/exclude
sh "$ensure"
test "$(cat "$marker")" = "$(git rev-parse HEAD)"
FAIL_BUILD=1 sh "$ensure"
echo second > packages/core/source
git add packages/core/source
sh "$ensure"
test "$(cat "$marker")" = dirty
test "$(cat apps/web/dist/index.html)" = second
git restore --source=HEAD --staged --worktree packages/core/source
sh "$ensure"
test "$(cat apps/web/dist/index.html)" = first
touch apps/web/new.ts
sh "$ensure"
test "$(cat "$marker")" = dirty
rm apps/web/new.ts
sh "$ensure"
git -c user.name=test -c user.email=test@example.org -c commit.gpgsign=false commit -qm second --allow-empty
sh "$ensure"
test "$(cat "$marker")" = "$(git rev-parse HEAD)"
rm apps/web/dist/index.html
if FAIL_BUILD=1 sh "$ensure"; then exit 1; fi
test ! -e "$marker"
sh "$ensure"
test -f apps/web/dist/index.html
