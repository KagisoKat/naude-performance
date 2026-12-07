#!/usr/bin/env bash

set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
test_dir="$(mktemp -d /tmp/naude-runtime-tests.XXXXXX)"

cleanup() {
  rm -f -- "$test_dir/bin/curl"
  rm -f -- "$test_dir/check-runtime-health.sh"
  rm -f -- "$test_dir/check-backup-health.sh"
  rm -f -- "$test_dir/backup-called"
  rmdir -- "$test_dir/bin"
  rmdir -- "$test_dir"
}
trap cleanup EXIT

mkdir -p "$test_dir/bin"
cp -- "$script_dir/check-runtime-health.sh" "$test_dir/"

cat > "$test_dir/bin/curl" <<'CURL'
#!/bin/sh
set -eu

output_file=""

while [ "$#" -gt 0 ]; do
  case "$1" in
    --output)
      output_file="$2"
      shift 2
      ;;
    *)
      shift
      ;;
  esac
done

if [ "$TEST_CURL_STATUS" -ne 0 ]; then
  exit "$TEST_CURL_STATUS"
fi

printf '%s\n' "$TEST_API_BODY" > "${output_file:?Missing output file}"
printf 'API HTTP status: 200\n'
CURL

cat > "$test_dir/check-backup-health.sh" <<'BACKUP'
#!/usr/bin/env bash
set -eu

printf 'called\n' > "$TEST_BACKUP_MARKER"
exit "$TEST_BACKUP_STATUS"
BACKUP

chmod 700 "$test_dir/bin/curl"

assert_case() {
  local label="$1"
  local expected="$2"
  local curl_status="$3"
  local api_body="$4"
  local backup_status="$5"
  local expected_message="$6"
  local actual
  local output

  rm -f -- "$test_dir/backup-called"

  if output="$(
    PATH="$test_dir/bin:$PATH" \
    TEST_CURL_STATUS="$curl_status" \
    TEST_API_BODY="$api_body" \
    TEST_BACKUP_STATUS="$backup_status" \
    TEST_BACKUP_MARKER="$test_dir/backup-called" \
    bash "$test_dir/check-runtime-health.sh" 2>&1
  )"; then
    actual=0
  else
    actual=$?
  fi

  if [[ "$actual" -ne "$expected" ||
        "$output" != *"$expected_message"* ||
        ! -f "$test_dir/backup-called" ]]; then
    printf 'FAIL: %s — expected status %s, received %s\n' \
      "$label" "$expected" "$actual" >&2
    printf 'Expected message: %s\n' "$expected_message" >&2
    printf 'Backup must also have been checked.\n%s\n' "$output" >&2
    exit 1
  fi

  printf 'PASS: %s — exit status %s\n' "$label" "$actual"
}

assert_case "healthy API and backup" \
  0 0 '{"status":"success"}' 0 \
  'All runtime health checks passed.'

assert_case "API connection failure" \
  1 7 '' 0 \
  'FAIL: API HTTP check returned exit status 7.'

assert_case "invalid API JSON" \
  1 0 'not JSON' 0 \
  'FAIL: Cannot read API JSON:'

assert_case "unexpected API status" \
  1 0 '{"status":"error"}' 0 \
  'FAIL: API JSON must contain status=success.'

assert_case "unhealthy backup" \
  1 0 '{"status":"success"}' 1 \
  'FAIL: backup health check returned exit status 1.'

printf 'All five runtime-health tests passed.\n'
