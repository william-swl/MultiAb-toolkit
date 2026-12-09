# Run the editor and sequence API together. Ctrl+C stops both.
dev:
    #!/usr/bin/env bash
    set -eu

    models="${MULTIAB_MODEL_DIR:-reference/sequence-models}"
    export MULTIAB_HMM_DATABASE="${MULTIAB_HMM_DATABASE-$models/reference.hmm}"
    export MULTIAB_HMM_PROFILES="${MULTIAB_HMM_PROFILES-$models/profiles.json}"
    export MULTIAB_EU_REFERENCE="${MULTIAB_EU_REFERENCE-$models/eu-references.json}"

    web_url=http://127.0.0.1:5173/
    health_url=http://127.0.0.1:8274/healthz
    pids=()
    cleanup() {
        for pid in "${pids[@]}"; do
            kill "$pid" 2>/dev/null || true
        done
        wait
    }
    trap cleanup EXIT
    trap 'exit 0' INT
    trap 'exit 143' TERM

    ./node_modules/.bin/vite apps/web --host 127.0.0.1 --port 5173 --strictPort &
    pids+=("$!")
    "${PYTHON_BIN:-.venv/bin/python}" -m uvicorn apps.sequence_service.api:app --host 127.0.0.1 --port 8274 &
    pids+=("$!")

    services_running() {
        kill -0 "${pids[0]}" 2>/dev/null && kill -0 "${pids[1]}" 2>/dev/null
    }
    deadline=$((SECONDS + 10))
    until services_running && curl --noproxy '*' -fs --max-time 1 "$web_url" >/dev/null &&
          curl --noproxy '*' -fs --max-time 1 "$health_url" >/dev/null; do
        if ! services_running || (( SECONDS >= deadline )); then
            curl --noproxy '*' -s --max-time 1 "$health_url" >&2 || true
            printf '\nMultiAb Toolkit failed to start. Check the service logs and MULTIAB_MODEL_DIR (%s).\n' "$models" >&2
            exit 1
        fi
        sleep 0.25
    done
    printf 'MultiAb Toolkit is ready at %s\n' "$web_url"

    while services_running; do sleep 0.5; done
    printf 'A MultiAb service exited. Stopping the other service.\n' >&2
    exit 1

# Verify the running editor and sequence API.
dev-check:
    @curl --noproxy '*' -fsS --max-time 5 http://127.0.0.1:5173/ -o /dev/null
    @curl --noproxy '*' -fsS --max-time 5 http://127.0.0.1:8274/healthz
