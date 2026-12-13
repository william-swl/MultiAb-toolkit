# Run the editor and sequence API together. Ctrl+C stops both.
[parallel]
dev: web api

web:
    ./node_modules/.bin/vite apps/web --host 127.0.0.1 --port 5173 --strictPort

api:
    MULTIAB_SERVE_WEB=0 "${PYTHON_BIN:-.venv/bin/python}" -m uvicorn apps.sequence_service.api:app --host 127.0.0.1 --port 8274 --reload --reload-dir apps/sequence_service

# Install dependencies. Git supplies the default sequence library.
setup:
    @command -v hmmscan >/dev/null || { echo 'Install HMMER 3.4 first (e.g. brew install hmmer).' >&2; exit 1; }
    npm ci
    sh scripts/setup-sequence-service.sh

# Verify the running editor and sequence API.
dev-check:
    @curl --noproxy '*' -fsS --max-time 5 http://127.0.0.1:5173/ -o /dev/null
    @curl --noproxy '*' -fsS --max-time 5 http://127.0.0.1:8274/healthz

# Serve the built editor and sequence API at http://127.0.0.1:8274/.
start:
    sh scripts/ensure-web-build.sh
    "${PYTHON_BIN:-.venv/bin/python}" -m uvicorn apps.sequence_service.api:app --host 127.0.0.1 --port 8274

# Check the single-port editor and API.
check:
    @curl --noproxy '*' -fsS --max-time 5 http://127.0.0.1:8274/ -o /dev/null
    @curl --noproxy '*' -fsS --max-time 5 http://127.0.0.1:8274/healthz

# Run the VitePress docs dev server.
docs:
    npm run docs:dev -- --host 127.0.0.1

# Build the VitePress docs site.
docs-build:
    npm run docs:build

# Build and preview the VitePress docs site locally.
docs-preview:
    npm run docs:build
    npm run docs:preview -- --host 127.0.0.1
