#!/usr/bin/env bash

set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
failed=0

if ! command -v python3 >/dev/null 2>&1; then
  printf 'Python 3 is required to validate the API response.\n' >&2
  exit 1
fi

response_file="$(mktemp /tmp/naude-api-health.XXXXXX)"
trap 'rm -f -- "$response_file"' EXIT

printf 'Checking local API...\n'

if curl --fail --silent --show-error --max-time 5 \
  --output "$response_file" \
  --write-out 'API HTTP status: %{http_code}\n' \
  http://localhost:5000/api/health; then

  if python3 -c '
import json
import sys

try:
    with open(sys.argv[1], encoding="utf-8") as response:
        data = json.load(response)
except (OSError, ValueError) as error:
    print(f"FAIL: Cannot read API JSON: {error}", file=sys.stderr)
    sys.exit(1)

if not isinstance(data, dict) or data.get("status") != "success":
    print("FAIL: API JSON must contain status=success.", file=sys.stderr)
    sys.exit(1)

print("PASS: API HTTP and JSON checks.")
' "$response_file"; then
    :
  else
    failed=1
  fi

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
