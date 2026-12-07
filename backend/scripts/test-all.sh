#!/bin/sh

set -eu

if [ "${DB_NAME:-}" != "naude_test" ]; then
  printf 'Refusing to run: DB_NAME must be naude_test.\n' >&2
  exit 1
fi

script_dir="$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)"
backend_dir="$(dirname -- "$script_dir")"

cd -- "$backend_dir"

for test_file in test/*.test.js; do
  printf '\nRunning %s\n' "$test_file"
  npm exec -- mocha "$test_file" --exit
done

printf '\nAll backend test suites passed.\n'
