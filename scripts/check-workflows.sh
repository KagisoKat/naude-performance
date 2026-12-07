#!/usr/bin/env bash

set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
project_dir="$(dirname -- "$script_dir")"

if ! command -v actionlint >/dev/null 2>&1; then
  printf 'actionlint is required. Install it and add it to PATH.\n' >&2
  exit 1
fi

cd -- "$project_dir"

printf 'Checking GitHub Actions workflows...\n'
actionlint

printf 'All workflow checks passed.\n'
