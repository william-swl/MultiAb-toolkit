#!/bin/sh
set -eu

sequence_python=${PYTHON_BIN:-.venv/bin/python}
if [ "${MULTIAB_REQUIRE_NUMBERING_TEST_MODELS:-0}" = 1 ]; then
  model_dir=${MULTIAB_NUMBERING_TEST_MODELS:?Set MULTIAB_NUMBERING_TEST_MODELS to the prepared default reference library}
  for file in profiles.json eu-references.json reference.hmm reference.hmm.h3f reference.hmm.h3i reference.hmm.h3m reference.hmm.h3p; do
    if [ ! -s "$model_dir/$file" ]; then
      printf 'Missing default sequence test model: %s\n' "$model_dir/$file" >&2
      exit 1
    fi
  done
fi
if ! "$sequence_python" -c 'import fastapi, uvicorn' >/dev/null 2>&1; then
  printf '%s\n' 'Install apps/sequence_service/requirements.txt in .venv or set PYTHON_BIN to a Python with the service dependencies.' >&2
  exit 1
fi

exec "$sequence_python" -m unittest \
  apps.sequence_service.test_recognize apps.sequence_service.test_scfv_boundary \
  apps.sequence_service.test_eu_numbering apps.sequence_service.test_crossmab \
  apps.sequence_service.test_api "$@"
