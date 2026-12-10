#!/bin/sh
# Proves patches/nsh/0003-load-error-fails-file.patch: a test file that throws
# while it loads (a module it imports awaits at its top level, then throws)
# fails at once with the exception's text, and the other files still run.
# Without the patch `nsh test` waits for that file forever; the alarm below
# ends it after 120 s and the script fails.
#
#   sh tools/host/load-error-proof.sh        # from packages/nsh
set -eu

cd "$(dirname "$0")/../.."
dir=tests/host/load-error-run
rm -rf "$dir"
mkdir -p "$dir"
trap 'rm -rf "$dir"' EXIT INT TERM
printf 'import "../../../App";\n' > "$dir/App.tsx"
printf 'await Promise.resolve();\nthrow new Error("boom at load");\nexport {};\n' > "$dir/throws.ts"
printf 'import "./throws";\nimport { test } from "nsh/test";\n\ntest("never runs", () => {});\n' > "$dir/a-throws.test.tsx"
printf 'import { expect, test } from "nsh/test";\n\ntest("still runs", () => {\n  expect(1 + 1).toBe(2);\n});\n' > "$dir/b-passes.test.tsx"

started=$(date +%s)
status=0
out=$(perl -e 'alarm 120; exec @ARGV' ./scripts/nsh test -j 2 "$dir" 2>&1) || status=$?
elapsed=$(($(date +%s) - started))
printf '%s\n' "$out" | grep -v '^warn' | tail -8

fail() {
  echo "load-error proof FAILED after ${elapsed} s: $1" >&2
  exit 1
}
[ "$status" -ne 142 ] || fail "nsh test still waited for the throwing file (alarm after 120 s)"
[ "$status" -ne 0 ] || fail "nsh test passed although a file failed to load"
printf '%s\n' "$out" | grep -q "error $dir/a-throws.test.tsx: .*boom at load" || fail "the throwing file did not fail with its exception"
printf '%s\n' "$out" | grep -q "✓ $dir/b-passes.test.tsx › still runs" || fail "the other file did not run"
echo "load-error proof passed: the throwing file failed with its exception and the run went on (${elapsed} s, exit ${status})"
