#!/usr/bin/env bash
# Builds the shared parity test program once for the current checkout, so settings, signin,
# files and git start with the binary already in the cache.
set -euo pipefail
cd "$(dirname "$0")"
cache=${XDG_CACHE_HOME:-$HOME/.cache}
kept=$cache/openchamber-parity
mkdir -p "$kept"; chmod 700 "$kept"
log=$(mktemp)
cleanup() { rm -f "$log"; }
trap cleanup EXIT
code() { (cd .. && find server domains integration distribution dev.sh package.lock workspace.blood -type f ! -path '*/.blood/*' -print0 | sort -z | xargs -0 sha256sum | sha256sum | cut -c1-16); }
while :; do
  code=$(code)
  program=$kept/parity-$code
  mkdir -p "$kept"; chmod 700 "$kept"
  exec 9>"$program.lock"
  if [[ -s $program.settings.args && -s $program.signin.args && -s $program.files.args && -s $program.git.args ]]; then
    echo "parity program ready: $program"
    exit 0
  fi
  if flock -w 1 9; then break; fi
done
if [[ -s $program.settings.args && -s $program.signin.args && -s $program.files.args && -s $program.git.args ]]; then
  echo "parity program ready: $program"
  exit 0
fi
new=$program.$$
rc=0
(cd .. && env -u LD_PRELOAD -u PARITY_CLOCK OC_BLOOD_SLOT=parity OC_PARITY_KEEP="$new" bash dev.sh test --show-output \
  server/parity_tests.blood server/parity_files_tests.blood server/parity_git_tests.blood -k 'parity ') > "$log" 2>&1 9>&- || rc=$?
if [[ $rc == 0 && -s $new && $(code) == "$code" ]]; then
  chmod 700 "$new"
  mv -f "$new" "$program"
  for one in settings signin files git; do mv -f "$new.$one.args" "$program.$one.args"; done
fi
rm -f "$new" "$new".*.args
flock -u 9
if [[ $rc != 0 ]]; then
  grep -v '^ok: ' "$log" | tail -40 >&2
  exit "$rc"
fi
[[ -s $program.settings.args && -s $program.signin.args && -s $program.files.args && -s $program.git.args ]] || { echo "parity program was not produced" >&2; exit 1; }
echo "parity program ready: $program"
