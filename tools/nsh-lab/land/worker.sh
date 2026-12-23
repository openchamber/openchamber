#!/usr/bin/env bash
# Build-worker side of `land`. The client runs the version committed at the branch tip.
#   worker.sh verify <commit> <parent> [<gate base>]   gate, package and smoke one commit; leaves builds/<commit>
#   worker.sh publish <commit>           show a verified build in the web preview
#   worker.sh delta <sha256>             print an accepted lab delta with its file contents
#   worker.sh status                     what the preview shows, and free disk
# $NSH_LAND_ROOT/env.sh holds the machine's paths and toolchain (README.md, "Build worker").
set -euo pipefail
umask 077
L=${NSH_LAND_ROOT:?}
verb=${1:?verify, publish, delta or status}
if [[ $verb != delta && $verb != status ]]; then
  commit=${2:?commit}
  [[ $commit =~ ^[0-9a-f]{40}$ ]] || { echo "Expected a full commit id" >&2; exit 64; }
  exec 9>"$L/lock"
  flock -n 9 || { echo "Waiting for the build that is running on the worker"; flock 9; }
fi
if [[ $verb == verify || $verb == publish ]]; then
  # Others build here too. Everybody waits for a landing, so it goes ahead of them.
  sudo -n systemctl set-property --runtime "session-${XDG_SESSION_ID:-none}.scope" CPUWeight=1000 2>/dev/null || true
fi
# shellcheck source=/dev/null
. "$L/env.sh"
app='OpenChamber NSH Test'

free_gib() { df --output=avail -BG "$L" | tail -1 | tr -dc 0-9; }

size_gib() { du -scBG "$@" 2>/dev/null | tail -1 | tr -dc 0-9; }

step() {
  local name=$1 start=$SECONDS rc=0
  shift
  "$@" > "$logs/$name.log" 2>&1 < /dev/null 9>&- || rc=$?
  if ((rc)); then
    printf 'FAILED %s (%ss). Full log on the worker: %s\n' "$name" "$((SECONDS - start))" "$logs/$name.log"
    grep -vE '^warn |Found [0-9]+ warnings and 0 errors|: reaches sync/.*hot path|is not in shared-modules\.json' "$logs/$name.log" | tail -60
    return "$rc"
  fi
  printf 'ok %s %ss\n' "$name" "$((SECONDS - start))"
}

# Older checkouts have no per-test baseline. Require a complete summary on both sides.
nsh_failures() {
  local when=$1 out=$logs/tests.$1 file log failed
  shift
  mkdir -p "$out"
  # A short file first, without a limit: it builds the test runner when Rust changed.
  (cd packages/nsh && ./scripts/nsh test tests/chat/list-scroll-anchor.test.tsx) > /dev/null 2>&1 || true
  # One at a time: files that run together overwrite each other's bundles and fail at random.
  for file in "$@"; do
    log=$out/${file//\//_}
    local rc=0
    (cd packages/nsh && timeout -k 10 90 ./scripts/nsh test "${file#packages/nsh/}") > "$log.log" 2>&1 || rc=$?
    failed=$(sed -nE 's/.* tests?: [0-9]+ passed, ([0-9]+) failed.*/\1/p' "$log.log" | tail -1)
    if [[ -z $failed || $rc -gt 1 ]]; then
      echo "FAILED TEST $file: no complete result on $when"
      tail -12 "$log.log"
      return 1
    fi
    echo "$failed" > "$log.failed"
    echo "== $file ($when)"
    grep -vE '^(warn|src/|tests/.*shared-modules)' "$log.log" || true
  done
}

# Keep the per-file landing rule when tests change their assertions or move
# stack frames. A missing test host or incomplete report always fails the gate.
run_files() {
  local when=$1 tip=$2 loop=${L%/*}/nsh-loop rc=0
  shift 2
  # git clean removes generated unit layouts but leaves the ignored digest.
  rm -f packages/nsh/.nsh/react-layouts.digest || return 1
  NSH_TEST_TIP="$tip" NSH_TEST_NATIVE=1 NSH_TEST_CHANGES="$logs/changes.json" \
    NSH_TEST_BUNDLER="$loop/tools/test_bundle" NSH_TEST_BASELINES="$loop/test-results" NSH_TEST_REPORTS="$logs/$when" NSH_TEST_POOL="$loop/test-pool" \
    python3 -B tools/nsh-lab/loop/tests/run.py "$@" > "$logs/$when.log" 2>&1 || rc=$?
  tail -12 "$logs/$when.log"
  ((rc <= 1 || rc == 5)) && grep -Eq '^[0-9]+ files in [0-9.]+s:' "$logs/$when.log"
}

sealed_tests() {
  local parent=$1 loop=${L%/*}/nsh-loop file existing=() failed=0
  local baseline=$loop/test-results/$parent.json.gz
  shift
  git diff --no-renames --name-only -z "$parent" "$commit" |
    python3 -c 'import json, os, sys; json.dump(os.fsdecode(sys.stdin.buffer.read()).split("\0")[:-1], sys.stdout)' > "$logs/changes.json" || return 1
  run_files reports "$parent" "$@" || return 1
  if [[ ! -s $baseline ]]; then
    for file in "$@"; do
      if git cat-file -e "$parent:$file" 2>/dev/null; then existing+=("$file"); fi
    done
    baseline=-
    if ((${#existing[@]})); then
      git checkout -q -f --detach "$parent" || return 1
      git clean -fdq -- 'packages/nsh/units/*/react.*.layout.json' || return 1
      # On the first landing the parent has neither the driver nor the archived layouts.
      if [[ ! -f tools/nsh-lab/loop/tests/run.py ]]; then
        git restore --source="$commit" --worktree -- tools/nsh-lab/loop/tests packages/nsh/tools/test-layouts || failed=1
        if [[ ! -f packages/nsh/tests/app/screen-providers.ts ]]; then
          git restore --source="$commit" --worktree -- packages/nsh/tests/app/screen-providers.ts || failed=1
        fi
      fi
      run_files parent "$parent" "${existing[@]}" || failed=1
      git checkout -q -f --detach "$commit" || return 1
      ((failed == 0)) || return 1
      local summaries=("$logs"/parent/*/*/results.json.gz)
      ((${#summaries[@]} == 1)) || return 1
      baseline=${summaries[0]}
    fi
  fi
  python3 -B - "$baseline" "$loop/test-results" "$logs/reports" "$parent" "$commit" "$@" <<'PY'
import gzip, json, subprocess, sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, "tools/nsh-lab/loop/tests")
from baseline import gate_failures, inherit, target

baseline, records, reports, parent, commit, *files = sys.argv[1:]
report, = Path(reports).glob("*/*/results.json.gz")
previous = {}
if baseline != "-":
    with gzip.open(baseline) as source:
        previous = json.load(source)
with gzip.open(report) as source:
    current = json.load(source)
if previous and not target(Path(records), parent).exists():
    inherit(previous, files, Path(records), parent)
if set(current) != set(files):
    sys.exit("Missing or unexpected files in the landing report")
failed = False
def active(rows):
    return sum(item["status"] not in ("Skipped", "Todo") for item in rows)

for file in files:
    results = current[file]["results"]
    old = previous.get(file, {}).get("results", [])
    # A previously unbuildable file has no known failures. Require a green run.
    if any(item["name"] == "[file]" for item in old):
        old = []
    missing = Counter(row["name"] for row in old if row["status"] not in ("Skipped", "Todo"))
    missing.subtract(row["name"] for row in results if row["status"] not in ("Skipped", "Todo"))
    if +missing:
        diff = subprocess.check_output(["git", "diff", "-U0", parent, commit, "--", file], text=True)
        removed = [line for line in diff.splitlines() if line.startswith("-") and not line.startswith("---")]
        for name in missing.elements():
            title = name.split(" › ")[-1]
            if not any(quote + title + quote in line for line in removed for quote in ("'", '"', "`")):
                print(f"FAILED TEST {file}: missing case {name}")
                failed = True
    before = sum(item["status"] == "Failed" for item in old)
    now = gate_failures(results, previous.get(file, {}) if old else {})
    if active(results) < active(old):
        print(f"FAILED TEST {file}: ran {active(results)} cases, {active(old)} on the parent")
        failed = True
    if not results or any(item["name"] == "[file]" for item in results) or now > before:
        print(f"FAILED TEST {file}: {now} failed, {before} on the parent")
        failed = True
sys.exit(int(failed))
PY
}

# Tests on the shared harness already fail on the worker, so a file may not fail more than it did
# on the parent; a new file must pass.
touched_tests() {
  local file failed=0 now before nsh=() again=()
  while IFS= read -r file; do
    case $file in
      packages/nsh/*.test.tsx | packages/nsh/*.test.ts) nsh+=("$file") ;;
      packages/ui/*.test.ts | packages/ui/*.test.tsx) timeout -k 10 90 bun test "./$file" || { echo "FAILED TEST $file"; failed=1; } ;;
    esac
  done < <(git diff --name-only --diff-filter=AMR "$1" "$commit")
  ((${#nsh[@]})) || return "$failed"
  if [[ -f tools/nsh-lab/loop/tests/run.py ]]; then
    sealed_tests "$1" "${nsh[@]}" || return 1
    return "$failed"
  fi
  nsh_failures now "${nsh[@]}" || return 1
  for file in "${nsh[@]}"; do
    now=$(< "$logs/tests.now/${file//\//_}.failed")
    if ((now)) && git cat-file -e "$1:$file" 2>/dev/null; then again+=("$file"); fi
  done
  if ((${#again[@]})); then
    git checkout -q -f --detach "$1"
    nsh_failures parent "${again[@]}" || failed=1
    git checkout -q -f --detach "$commit"
  fi
  for file in "${nsh[@]}"; do
    now=$(< "$logs/tests.now/${file//\//_}.failed")
    before=$(cat "$logs/tests.parent/${file//\//_}.failed" 2>/dev/null || echo 0)
    if ((now > before)); then echo "FAILED TEST $file: $now failed, $before on the parent"; failed=1; fi
  done
  return "$failed"
}

# The app script and its lazy chunks load through the page iframe only, so they leave the
# preload list; the compressed copies of the old index go with it.
stitch_fetch() {
  python3 - "$1" <<'PY'
import json, re, sys
from pathlib import Path
index = Path(sys.argv[1]) / "index.html"
text = index.read_text()
def tag(name):
    return re.compile(r'(<script[^>]*id="' + name + r'"[^>]*>)([\s\S]*?)(</script>)')
app = json.loads(tag("nsh-app").search(text)[2])
lazy = {app["code"], *app.get("chunks", {}).values()}
fetch = tag("nsh-fetch")
kept = [item for item in json.loads(fetch.search(text)[2]) if item not in lazy]
body = json.dumps(kept, separators=(",", ":")).replace("<", "\\u003c")
index.write_text(fetch.sub(lambda match: match[1] + body + match[3], text, count=1))
for suffix in (".gz", ".br"):
    index.with_name("index.html" + suffix).unlink(missing_ok=True)
PY
}

clean_up() {
  stop_stand
  for pid in ${checks:-} ${lane:-}; do kill -TERM -- "-$pid" 2>/dev/null || true; done
  rm -rf "$stage"
}

stop_stand() {
  local pid
  for pid in ${stand_pid:-} ${proxy_pid:-}; do kill -TERM -- "-$pid" 2>/dev/null || true; done
  for pid in ${stand_pid:-} ${proxy_pid:-}; do
    for _ in {1..10}; do kill -0 -- "-$pid" 2>/dev/null || break; sleep 0.5; done
    kill -KILL -- "-$pid" 2>/dev/null || true
  done
  stand_pid=''
  proxy_pid=''
  [[ ! -x $L/stop-stand ]] || "$L/stop-stand" "$L/stand"
}

# The stand's own OpenCode answers. When the machine runs out of something, it starts and then hangs.
stand_answers() {
  local path
  for path in '/api/session?limit=1' /api/provider; do
    curl -fsS -m 15 "http://127.0.0.1:$1$path" -o /dev/null || return 1
  done
}

smoke() {
  local site=$1 stand=$L/stand port='' proxy rc=0
  mkdir -p "$stand"
  rm -rf "$stand/tmp"
  rsync -a --delete --exclude '/tmp/' --exclude '/.git' "$FIXTURE/" "$stand/"
  mkdir -p "$stand/tmp/ui-shots"
  cp -a "$FIXTURE/tmp/ui-shots/seed-extra" "$stand/tmp/ui-shots/"
  python3 "$FIXTURE_REBASE" "$FIXTURE/tmp/ui-shots" "$stand/tmp/ui-shots"
  (cd "$stand" && PATH="$STAND_PATH" exec setsid node scripts/design/shots.mjs --hold-only --extra --chrome "$CHROME_BINARY") > "$logs/stand.log" 2>&1 &
  stand_pid=$!
  for _ in {1..120}; do
    port=$(sed -n 's/.*holding: server http:\/\/127\.0\.0\.1:\([0-9]*\).*/\1/p' "$logs/stand.log" | tail -1)
    [[ -z $port ]] || break
    kill -0 "$stand_pid" || { tail -30 "$logs/stand.log"; return 75; }
    sleep 1
  done
  [[ -n $port ]] || { echo "The fixture server did not start"; return 75; }
  stand_answers "$port" || { echo "The stand's OpenCode does not answer"; return 75; }
  proxy=$(PATH="$STAND_PATH" node -e 'const s=require("net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
  PATH="$STAND_PATH" setsid node "$PREVIEW_PROXY" "$proxy" "static:$site" "$port" > "$logs/proxy.log" 2>&1 &
  proxy_pid=$!
  for _ in {1..30}; do curl -fsS "http://127.0.0.1:$proxy/" -o /dev/null 2>/dev/null && break; sleep 0.5; done
  PATH="$STAND_PATH" SMOKE_SCREENSHOT="$logs/app.png" node packages/nsh/scripts/test-build/web-smoke.mjs "http://127.0.0.1:$proxy/" \
    "$stand/tmp/ui-shots/project" 'Повтор запиту спрацьовує після скасування' retry.ts README.md 'A small support inbox' | tee "$logs/verdict" || rc=$?
  if ((rc == 0)) && grep -Fxq 'VERDICT PASS' "$logs/verdict"; then return 0; fi
  stand_answers "$port" || { echo "The stand's OpenCode stopped answering"; return 75; }
  return 1
}

verify() {
  local parent=$1 gate=${2:-$1} build=$L/builds/$commit types site tree failed=0 broken=0 rc tool
  [[ $parent =~ ^[0-9a-f]{40}$ && $gate =~ ^[0-9a-f]{40}$ ]] || { echo "Expected a full parent id" >&2; exit 64; }
  logs=$L/logs/$commit
  stage=$L/builds/.stage
  # Browser profiles and test bundles of earlier runs; the full NSH suite leaves 21 GiB of the latter.
  rm -rf "$logs" "$stage" "$L/repo/packages/nsh/.nsh/test/build"
  find "$TMPDIR" -mindepth 1 -maxdepth 1 -exec rm -rf {} +
  mkdir -p "$logs"
  # The worker's timer runs this copy every five minutes; a landing runs it only when the disk filled up since.
  for tool in disk_sweep.py stop-stand build; do
    if git -C "$L/repo" show "$parent:tools/nsh-lab/land/$tool" > "$L/$tool.new" 2>/dev/null; then
      chmod 700 "$L/$tool.new"
      mv "$L/$tool.new" "$L/$tool"
    fi
  done
  if (($(free_gib) < 55)) && [[ -s $L/disk_sweep.args ]]; then
    python3 "$L/disk_sweep.py" "@$L/disk_sweep.args" || true
  fi
  # Full after one compile it holds 8 GiB, and every new engine patch adds to that. Compiling it again takes two minutes.
  if (($(size_gib "$CARGO_TARGET_DIR/debug" "$CARGO_BUILD_BUILD_DIR/debug") >= 16)); then
    echo "Dropping this worker's native debug cache: over 16 GiB"
    rm -rf "$CARGO_TARGET_DIR/debug" "$CARGO_BUILD_BUILD_DIR/debug"
  fi
  if (($(free_gib) < 18 && $(size_gib "$CARGO_TARGET_DIR" "$CARGO_BUILD_BUILD_DIR") >= 5)); then
    echo "Under 18 GiB free: dropping this worker's Cargo cache, so this run compiles for about seven minutes"
    rm -rf "$CARGO_TARGET_DIR" "$CARGO_BUILD_BUILD_DIR"
  fi
  (($(free_gib) >= 49)) || { echo "Under 49 GiB free on the worker; nothing was built"; exit 75; }
  cd "$L/repo"
  git checkout -q -f --detach "$commit"
  git clean -fdq
  # `nsh` makes its own Cargo locks from this one, and only when they are missing.
  if ! sha256sum -c --status "$L/rust-lock.sha256" 2>/dev/null; then
    rm -f packages/nsh/.nsh/rust/Cargo.lock packages/nsh/.nsh/rust-describe/Cargo.lock
    sha256sum packages/nsh/nsh-rust.lock > "$L/rust-lock.sha256"
  fi
  tree=$(git rev-parse "$commit^{tree}")
  trap clean_up EXIT
  trap 'exit 130' INT TERM HUP
  mkdir -p "$OPENCHAMBER_NSH_HOME/ghostty/$(sed -n 's/^const COMMIT: &str = "\([0-9a-f]*\)";$/\1/p' packages/nsh/ext/ghostty-term/build.rs)"
  step install bun install --frozen-lockfile --ignore-scripts || exit 1
  step packages bash -c 'bun run --cwd packages/sdk build && bun run --cwd packages/account-core build' || exit 1
  # Job control gives each lane its own process group, so a failed gate can stop the build with all it started.
  set -m
  step check-changed bun run check:changed -- --fast --base "$gate" &
  checks=$!
  (
    cd packages/nsh
    step native-check ./scripts/nsh check || exit 1
    step types ../../node_modules/.bin/tsc --noEmit -p tsconfig.json &
    types=$!
    step package ./scripts/nsh package --target web --out "$stage" || { wait "$types"; exit 1; }
    wait "$types"
  ) &
  lane=$!
  set +m
  if ! wait "$checks"; then
    failed=1
    if kill -TERM -- "-$lane" 2>/dev/null; then echo "Stopped the build: the gate failed"; fi
  fi
  checks=''
  wait "$lane" || failed=1
  lane=''
  if ((failed)); then exit 1; fi
  # A merge of main can break a package that neither side changed.
  if [[ $gate != "$parent" ]]; then
    step extensions bash -c '! grep -q "\"extensions:build\"" package.json || bun run extensions:build' || exit 1
    step whole-type-check bun run type-check || exit 1
    step whole-lint bun run lint || exit 1
  fi
  step touched-tests touched_tests "$parent" || exit 1
  # `nsh` rewrites the committed Cargo.lock with this host's unused patches.
  git checkout -q -- .
  site=$stage/$app
  [[ -s $site/index.html ]] || { echo "The package has no index.html"; exit 1; }
  stitch_fetch "$site"
  (cd "$site" && find . -type f -print0 | sort -z | xargs -0 sha256sum) > "$stage/web-files.sha256"
  # A page that is broken fails twice on a stand that answers. A stand that hangs says nothing about the change.
  for _ in 1 2 3 4; do
    rc=0
    step smoke smoke "$site" || rc=$?
    ((rc)) || break
    stop_stand
    ((rc == 75)) || broken=$((broken + 1))
    ((broken < 2)) || exit 1
    echo "Trying the smoke again on a fresh stand"
  done
  ((rc == 0)) || { echo "No smoke could finish on this worker"; exit 75; }
  stop_stand
  printf '{"commit":"%s","parent":"%s","tree":"%s","manifest":"%s","smoke":"PASS","at":"%s"}\n' "$commit" "$parent" "$tree" \
    "$(sha256sum "$stage/web-files.sha256" | cut -d' ' -f1)" "$(date -u +%FT%TZ)" > "$stage/receipt.json"
  rm -rf "$build"
  mv -T "$stage" "$build"
  find "$L/builds" -mindepth 1 -maxdepth 1 -name '[0-9a-f]*' -printf '%T@ %p\n' | sort -rn | tail -n +6 | cut -d' ' -f2- | xargs -r rm -rf --
  find "$L/logs" -mindepth 1 -maxdepth 1 -type d -mtime +3 -exec rm -rf {} +
  echo "verified $commit"
}

# The edit loop opens on the branch tip. A newer landing replaces a seal that still runs.
seal_loop() {
  local loop=${L%/*}/nsh-loop new
  new=$(mktemp -d "$loop/.kit.XXXXXX")
  git -C "$L/repo" archive "$commit:tools/nsh-lab/loop" | tar x -C "$new"
  git -C "$L/repo" show "$commit:tools/nsh-lab/land/build" > "$L/build.new"
  chmod 700 "$L/build.new"
  mv "$L/build.new" "$L/build"
  git -C "$L/repo" show "$commit:tools/nsh-lab/land/disk_sweep.py" > "$L/disk_sweep.py.new"
  mv "$L/disk_sweep.py.new" "$L/disk_sweep.py"
  rsync -a --delete "$new/" "$loop/kit/"
  rm -rf "$new"
  export XDG_RUNTIME_DIR=/run/user/$UID
  echo "$commit" > "$loop/desired.new"
  mv "$loop/desired.new" "$loop/desired"
  if systemctl --user is-active --quiet "nsh-loop-tip_$commit.service"; then return 0; fi
  systemd-run --user --quiet --collect --unit="nsh-loop-tip_$commit" --slice=nshbuilds.slice -p "StandardOutput=append:$loop/seal.log" -p "StandardError=append:$loop/seal.log" \
    python3 -B "$loop/kit/worker.py" seal "$commit"
}

check_site() { printf '%s  %s\n' "$2" "$1" | sha256sum --strict --quiet -c - && (cd "$3" && sha256sum --strict --quiet -c "$1"); }

publish() {
  local build=$L/builds/$commit tree manifest target stage
  [[ -s $build/receipt.json ]] || { echo "No verified build for $commit"; exit 1; }
  read -r tree manifest < <(python3 - "$build/receipt.json" "$commit" <<'PY'
import json, sys
receipt = json.load(open(sys.argv[1]))
if receipt["commit"] != sys.argv[2] or receipt["smoke"] != "PASS":
    sys.exit("The receipt does not confirm this commit")
print(receipt["tree"], receipt["manifest"])
PY
  )
  [[ $tree =~ ^[0-9a-f]{40}$ && $manifest =~ ^[0-9a-f]{64}$ ]]
  check_site "$build/web-files.sha256" "$manifest" "$build/$app"
  seal_loop
  cd "$VIEW"
  target=generations/$commit
  stage=$(mktemp -d generations/.publish.XXXXXXXX)
  # shellcheck disable=SC2064
  trap "rm -rf -- '$VIEW/$stage'" EXIT
  if [[ ! -d $target ]]; then
    mkdir "$stage/next"
    cp -a --reflink=auto "$build/$app" "$build/receipt.json" "$stage/next/"
    mv -T "$stage/next" "$target"
  fi
  check_site "$build/web-files.sha256" "$manifest" "$VIEW/$target/$app"
  cp "$build/web-files.sha256" "$stage/manifest"
  ln -s "$target" "$stage/site"
  mv -Tf "$stage/site" site
  mv -Tf "$stage/manifest" site.web-files.sha256
  find generations -mindepth 2 -maxdepth 2 -name receipt.json -printf '%T@ %h\n' | sort -rn | tail -n +6 | cut -d' ' -f2- \
    | { grep -Fxv "$target" || true; } | xargs -r rm -rf --
  echo "published $commit"
}

delta() {
  python3 - "$LAB_STORES" "${1:?delta}" <<'PY'
import base64, hashlib, json, re, sys
from pathlib import Path
root, key = Path(sys.argv[1]), sys.argv[2]
if not re.fullmatch(r"[0-9a-f]{64}", key):
    sys.exit("Expected the 64-character delta")
stores = [path.parents[1] for path in root.glob("*/*/deltas/" + key)] + [path.parents[1] for path in root.glob("*/deltas/" + key)]
if not stores:
    sys.exit("The lab has no such delta")
def blob(folder, name):
    data = (stores[0] / folder / name).read_bytes()
    if hashlib.sha256(data).hexdigest() != name:
        sys.exit("The lab store does not match its digest: " + name)
    return data
changes = json.loads(blob("deltas", key))["changes"]
base = json.loads((stores[0] / "base.json").read_text())["label"]
files = {path: item and [item[0], base64.b64encode(blob("blobs", item[1])).decode() if item[0] in ("f", "x") else None]
         for path, item in changes.items()}
print(json.dumps({"base": base, "files": files}))
PY
}

case $verb in
  verify) verify "${3:?parent}" "${4:-$3}" ;;
  publish) publish ;;
  delta) delta "${2:-}" ;;
  status)
    cat "$VIEW/site/receipt.json" 2>/dev/null || echo '{}'
    echo "{\"freeGiB\": $(free_gib)}"
    ;;
  *) echo "Unknown command: $verb" >&2; exit 64 ;;
esac
