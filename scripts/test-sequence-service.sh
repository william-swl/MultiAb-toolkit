#!/bin/sh
set -eu

sequence_python=${PYTHON_BIN:-.venv/bin/python}
if ! "$sequence_python" -c 'import fastapi, uvicorn' >/dev/null 2>&1; then
  printf '%s\n' 'Install apps/sequence_service/requirements.txt in .venv or set PYTHON_BIN to a Python with the service dependencies.' >&2
  exit 1
fi

exec "$sequence_python" -m unittest \
  apps.sequence_service.test_recognize apps.sequence_service.test_scfv_boundary \
  apps.sequence_service.test_eu_numbering apps.sequence_service.test_crossmab \
  apps.sequence_service.test_disulfides apps.sequence_service.test_api "$@"
