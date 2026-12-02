#!/bin/sh
set -eu

venv_dir=${1:-.venv}
python312=${PYTHON312:-python3.12}

if ! "$python312" -c 'import sys; sys.exit(sys.version_info[:2] != (3, 12))'; then
  printf '%s\n' 'Python 3.12 is required. Install python3.12 or set PYTHON312 to its executable.' >&2
  exit 1
fi
if [ -e "$venv_dir" ] || [ -L "$venv_dir" ]; then
  if ! "$venv_dir/bin/python" -c 'import sys; sys.exit(sys.version_info[:2] != (3, 12) or sys.prefix == sys.base_prefix)'; then
    printf 'Move %s aside and rerun setup to create a Python 3.12 virtual environment.\n' "$venv_dir" >&2
    exit 1
  fi
else
  "$python312" -m venv -- "$venv_dir"
fi

"$venv_dir/bin/python" -m pip install -r apps/sequence_service/requirements.txt
exec "$venv_dir/bin/python" -m unittest -v \
  apps.sequence_service.test_api.EvidenceContractTests.test_real_anarci_insertions_partial_coverage_and_no_hit
