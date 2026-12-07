#!/usr/bin/env bash

set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
failed=0

printf 'Checking local API...\n'

if curl --fail --silent --show-error --max-time 5 \
  --output /dev/null \
  --write-out 'API HTTP status: %{http_code}\n' \
  http://localhost:5000/api/health; then
  printf 'PASS: API HTTP check.\n'
else
  api_status=$?
  printf 'FAIL: API HTTP check returned exit status %s.\n' "$api_status" >&2
  failed=1
fi

printf '\nChecking development database backup...\n'

if bash "$script_dir/check-backup-health.sh" naude; then
  printf 'PASS: backup health check.\n'
else
  backup_status=$?
  printf 'FAIL: backup health check returned exit status %s.\n' "$backup_status" >&2
  failed=1
fi

if (( failed != 0 )); then
  printf '\nRuntime health checks failed.\n' >&2
  exit 1
fi

printf '\nAll runtime health checks passed.\n'
