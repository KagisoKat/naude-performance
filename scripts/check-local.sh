#!/usr/bin/env bash

set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

printf 'Running workflow validation...\n'
bash "$script_dir/check-workflows.sh"

printf '\nRunning script checks and tests...\n'
bash "$script_dir/check-scripts.sh"

printf '\nAll local checks passed.\n'
