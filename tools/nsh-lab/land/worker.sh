#!/usr/bin/env bash
# Build-worker side of `land`. The client runs the version committed at the branch tip.
#   worker.sh verify <commit> <parent> [<gate base> [check|small]]   gate, package and smoke one commit; leaves builds/<commit>
#   worker.sh warm <commit> <parent> [early]   compile the Rust of one commit beside the rounds, for the round that lands it
#   worker.sh speculate <commit> <parent>   the same for changes on top of one that compiles now, in a second layer. 78: switched off
#   worker.sh unspeculate                drop that layer
#   worker.sh rehearse <commit> <parent>  prepare a base with a commit that changes how bases are made, beside the rounds
#   worker.sh smoke <commit>             open a landed build in Chrome, beside the rounds. 1: the page is broken, 75: no answer
#   worker.sh publish <commit>           show a verified build in the web preview
#   worker.sh delta <sha256>             print an accepted lab delta with its file contents
#   worker.sh status                     what the preview shows, and free disk
# $NSH_LAND_ROOT/env.sh holds the machine's paths and toolchain (README.md, "Build worker").
set -euo pipefail
umask 077
L=${NSH_LAND_ROOT:?}
verb=${1:?verify, warm, publish, delta or status}
if [[ $verb != delta && $verb != status && $verb != unspeculate ]]; then
  commit=${2:?commit}
  [[ $commit =~ ^[0-9a-f]{40}$ ]] || { echo "Expected a full commit id" >&2; exit 64; }
fi
# Which layer this script works in: `warm`, or `spec` for a speculative compile.
layer=${NSH_LAND_LAYER:-warm}
if [[ -n ${NSH_LAND_ABOVE:-} ]]; then
  # In a mount namespace of its own (`above`). It can outlive the script that holds the locks and started it.
  # `cache`: the tests of the parent below the layers, which only the lock of the round guards.
  if [[ $NSH_LAND_ABOVE != cache ]]; then exec 9>"$L/$layer/${verb/#parent-tests/verify}.lock"; flock 9; fi
elif [[ $verb == verify || $verb == publish ]]; then
  exec 9>"$L/lock"
  flock -n 9 || { echo "Waiting for the build that is running on the worker"; flock 9; }
fi
if [[ -z ${NSH_LAND_ABOVE:-} && ($verb == verify || $verb == publish) ]]; then
  # Others build here too. Everybody waits for a landing, so it goes ahead of them.
  sudo -n systemctl set-property --runtime "session-${XDG_SESSION_ID:-none}.scope" CPUWeight=1000 2>/dev/null || true
fi
# The rounds' own Cargo folders are only for `verify` there.
asked=$verb
[[ $verb != compile && $verb != parent-tests ]] || verb=verify
# shellcheck source=/dev/null
. "$L/env.sh"
verb=$asked
# An engine patch then compiles the crates it touches and what uses them, and not the whole engine (scripts/nsh-patches.sh).
export OPENCHAMBER_NSH_ONE_TREE=1
# And of these crates only the parts that change (scripts/nsh).
export OPENCHAMBER_NSH_IN_PARTS=1
# Brotli takes half a minute of every package. The preview gets its compressed copies after the landing (`compress_later`).
export OPENCHAMBER_NSH_UNCOMPRESSED=1
# Never the released JSX compiler in place of one that is missing (scripts/nsh-compiler.sh).
export NSH_COMPILER_REQUIRED=1
app='OpenChamber NSH Test'

free_gib() { df --output=avail -BG "$L" | tail -1 | tr -dc 0-9; }

# Frees what can be made again and waits, because a round that ends here loses its turn for something nobody in it did.
wait_for_disk() {
  local least=$1 free left end=$((SECONDS + ${DISK_WAIT:-900})) began=$SECONDS told=-30 swept=-120
  while free=$(free_gib) && [[ -n $free ]] && ((free < least)); do
    left=$((end - SECONDS))
    ((left > 0)) || break
    if ((SECONDS - told >= 30)); then
      told=$SECONDS
      echo "Waiting for disk for $((SECONDS - began))s, not hung: $free GiB are free and a landing needs $least. It starts by itself."
    fi
    if ((SECONDS - swept >= 120)); then
      swept=$SECONDS
      # It sweeps the loop too. Without the lock of this round: what a sweep starts would keep it.
      [[ ! -s $L/disk_sweep.args ]] || timeout "$left" python3 "$L/disk_sweep.py" "@$L/disk_sweep.args" 9>&- || true
      continue
    fi
    sleep 5
  done
  [[ -n $free ]] && ((free >= least)) || { echo "Under $least GiB free on the worker after $((SECONDS - began))s; nothing was built"; exit 75; }
}

# New Rust takes minutes to compile, and everybody would wait for that round. So it compiles beside the rounds, in a layer
# over their cache at the same paths, which Cargo keeps. The round that lands it runs over that layer too, and only when it
# passed the layer goes into the cache. A round that fails leaves the cache as it was.
#   cache/rust     which Rust the cache holds compiled
#   cache/stamps   the times of its files. Git writes new ones when it changes a file there and back, and Cargo goes by them
#   warm/rust      which Rust the layer holds compiled, warm/below what the cache under it held, warm/commit from which commit
#   warm/landed    its change has landed, but it stays a layer: a speculative compile stands on the cache as it is
# `spec` is a second such layer over the same cache. It holds the changes of `warm` and the next ones together, so nothing depends on
# whether `warm` is done. While it exists the cache stays as it is, and rounds go on over `warm`. In the end one of the two goes into the
# cache whole: `spec` when its round passed, else `warm`.
RUST=(packages/nsh/{nsh.json,scripts/nsh,scripts/nsh-patches.sh,nsh-rust.lock,ext,patches} packages/nsh/tools/i18n/{catalog,codegen}.mjs packages/ui/src/lib/i18n/messages)
rust_of() { git -C "$L/repo" ls-tree -r "$1" -- "${RUST[@]}" | grep -vE '\.(md|d\.ts)$|/Cargo\.lock$' | sha256sum | cut -d' ' -f1; }
said() { cat "$L/$1" 2>/dev/null || true; }

stamps() {
  python3 - "$1" "$L/cache/stamps" "${RUST[@]}" <<'PY'
import hashlib, json, os, sys
from pathlib import Path
do, kept, *roots = sys.argv[1:]
files = {str(path): [hashlib.sha256(path.read_bytes()).hexdigest(), path.stat().st_mtime_ns]
         for root in map(Path, roots) for path in ([root] if root.is_file() else root.rglob("*")) if path.is_file()}
if do == "restore":
    # What differs is forgotten: once it is compiled, the old file is new to Cargo when it comes back.
    known = json.loads(Path(kept).read_text()) if os.path.exists(kept) else {}
    files = {name: known[name] for name, (digest, _) in files.items() if name in known and known[name][0] == digest}
    for name, (_, time) in files.items():
        os.utime(name, ns=(time, time))
Path(kept + ".new").write_text(json.dumps(files))
os.replace(kept + ".new", kept)
PY
}

# `warm-engine` if the Rust in this checkout compiles crates that the whole engine stands on, else `warm`. The two differ in memory: on
# 26 December the first took 6.9 GiB and the others 2.4 to 4.1, and under one name the light ones reserved as much as the heavy one.
# Light are patches that touch only the web page's crate, which nothing else is made of, and crates this machine never compiles.
# What the cache was made of is known by hash only. So a series that changed without a new or changed patch counts as heavy.
kind_of_warm() {
  [[ -d $L/cache/build && -f $L/cache/stamps ]] || { echo warm-engine; return; }
  python3 - "$L/cache/stamps" "$1" <<'PY' || echo warm-engine
import hashlib, json, os, re, sys
from pathlib import Path
known, root = json.loads(Path(sys.argv[1]).read_text()), Path(sys.argv[2])
light = {f"nsh-platform-{name}".encode() for name in ("web", "macos", "ios", "android", "windows")} | {b"nsh-windows-app"}
patches = "packages/nsh/patches/nsh"
def changed(name):
    file = root / name
    return known.get(name, [None])[0] != (hashlib.sha256(file.read_bytes()).hexdigest() if file.exists() else None)
series = [os.path.normpath(f"{patches}/{line}") for line in (root / patches / "series").read_text().split()]
new = [name for name in series if changed(name)]
gone = [name for name in known if re.fullmatch(r"packages/nsh/patches/(nsh/)?[^/]+\.patch", name) and not (root / name).exists()]
settings = [f"{patches}/crates", f"{patches}/cargo-config.toml", *(f"packages/nsh/{name}" for name in ("nsh-rust.lock", "scripts/nsh", "scripts/nsh-patches.sh"))]
crates = {crate for name in new for crate in re.findall(rb"^(?:\+\+\+|---) [ab]/crates/([^/\s]+)/", (root / name).read_bytes(), re.M)}
heavy = gone or any(map(changed, settings)) or crates - light or changed(f"{patches}/series") and not new
print("warm-engine" if heavy else "warm")
PY
}

# In a checkout: before and after its Rust compiles.
begin_rust() {
  # `nsh` makes its own Cargo locks from this one, and only when they are missing.
  if ! sha256sum -c --status "$L/cache/rust-lock.sha256" 2>/dev/null; then
    rm -f packages/nsh/.nsh/rust/Cargo.lock packages/nsh/.nsh/rust-describe/Cargo.lock
    sha256sum packages/nsh/nsh-rust.lock > "$L/cache/rust-lock.sha256"
  fi
  python3 -B -c 'import runpy, sys; from pathlib import Path; runpy.run_path(sys.argv[1])["place_ghostty"](Path.cwd(), Path(sys.argv[2]))' \
    "$L/build" "$OPENCHAMBER_NSH_HOME" ||
    mkdir -p "$OPENCHAMBER_NSH_HOME/ghostty/$(sed -n 's/^const COMMIT: &str = "\([0-9a-f]*\)";$/\1/p' packages/nsh/ext/ghostty-term/build.rs)"
  stamps restore
  [[ $(said cache/rust) == "$1" ]] || echo mixed > "$L/cache/rust"
}
end_rust() { stamps keep && echo "$1" > "$L/cache/rust"; }

# above REPO ARGUMENT...: this script over the layer, with REPO in the place of the checkout.
above() {
  local repo=$1 mount
  shift
  mount='set -e
    layer() { mount -t overlay overlay -o "lowerdir=$1,upperdir=$2/files,workdir=$2/work" "$3"; }
    layer "$1/repo/packages/nsh/.nsh" "$1/$5/dot" "$2/packages/nsh/.nsh"
    layer "$1/cache" "$1/$5/cache" "$1/cache"
    [ "$2" = "$1/repo" ] || mount --rbind "$2" "$1/repo"
    exec setpriv --reuid "$3" --regid "$4" --init-groups "${@:6}"'
  sudo -n unshare -m --propagation private bash -c "$mount" _ "$L" "$repo" "$UID" "$(id -g)" "$layer" \
    env HOME="$HOME" USER="${USER:-}" NSH_LAND_ROOT="$L" NSH_LAND_LAYER="$layer" NSH_LAND_ABOVE=1 DISK_WAIT="${DISK_WAIT:-900}" bash "$0" "$@"
}

# Nobody else uses the layer until this process ends, not even what a killed one left running.
claim_layer() {
  mkdir -p "$L/$layer"
  exec 7>"$L/$layer/lock"
  flock 7
  (flock 6) 6>"$L/$layer/compile.lock"
  (flock 6) 6>"$L/$layer/verify.lock"
}

drop_layer() {
  rm -f "$L/$layer/rust" "$L/$layer/adopting" "$L/$layer/landed"
  sudo -n rm -rf --one-file-system "$L/$layer/cache" "$L/$layer/dot"
}

# Whether the cache is still what the layer was compiled over.
fits_cache() { [[ $(said cache/rust) =~ ^("$(said "$layer/below")")?$ ]]; }

stop_speculation() { XDG_RUNTIME_DIR=/run/user/$UID systemctl --user stop nsh-land-spec 2>/dev/null || true; }

# The speculative layer goes, whatever state it is in. Its script can be about to start the compile, so it is stopped until the lock is free.
drop_spec() (
  [[ -d $L/spec ]] || exit 0
  layer=spec
  stop_speculation
  exec 7>"$L/spec/lock"
  until flock -w 2 7; do stop_speculation; done
  stop_speculation
  claim_layer
  if [[ -e $L/spec/adopting ]]; then
    # A round was killed while this went into the cache. Whoever holds "$L/lock" ends that first: half of it there would look new to Cargo.
    [[ $verb != unspeculate ]] || exit 0
    adopt_layer
  fi
  drop_layer
)

# For whoever holds "$L/lock": no layer is left, and what landed is in the cache. A layer that landed can be older than the cache, when a
# round that took `spec` was killed in between.
settle() {
  drop_spec
  layer=warm
  [[ -e $L/warm/landed ]] || return 0
  claim_layer
  if fits_cache; then touch "$L/warm/adopting"; adopt_layer; fi
  drop_layer
  exec 7>&-
}

# Moves what the layer holds into the cache. It goes on where it was interrupted.
adopt_layer() {
  sudo -n python3 - "$L/$layer/cache/files" "$L/cache" "$L/$layer/dot/files" "$L/repo/packages/nsh/.nsh" <<'PY'
import os, shutil, stat, sys
OPAQUE = "trusted.overlay.opaque"

def remove(path):
    if os.path.isdir(path) and not os.path.islink(path):
        shutil.rmtree(path)
    elif os.path.lexists(path):
        os.unlink(path)

def merge(upper, lower):
    for entry in list(os.scandir(upper)):
        target, info = os.path.join(lower, entry.name), entry.stat(follow_symlinks=False)
        if stat.S_ISCHR(info.st_mode) and info.st_rdev == 0:  # The mark for a deleted file.
            remove(target)
        elif stat.S_ISDIR(info.st_mode):
            opaque = OPAQUE in os.listxattr(entry.path)  # Nothing of the lower folder shows through.
            if opaque or os.path.islink(target) or not os.path.isdir(target):
                remove(target)
                os.mkdir(target)
            if opaque:
                os.removexattr(entry.path, OPAQUE)
            merge(entry.path, target)
            os.chown(target, info.st_uid, info.st_gid)
            os.chmod(target, stat.S_IMODE(info.st_mode))
            os.utime(target, ns=(info.st_atime_ns, info.st_mtime_ns))
        else:
            if os.path.isdir(target) and not os.path.islink(target):
                remove(target)
            os.replace(entry.path, target)

for upper, lower in zip(sys.argv[1::2], sys.argv[2::2]):
    if os.path.isdir(upper):
        merge(upper, lower)
PY
}

trim_cache() {
  # Full after one compile it holds 14 GiB. Compiling it again takes 50 CPU minutes within a round, so first only
  # what nobody used for two weeks goes. A patch of the web crate alone leaves the native programs as old as they were.
  [[ -z ${NSH_LAND_ABOVE:-} && ! -d $L/warm/cache && ! -d $L/spec/cache ]] || return 0
  if (($(free_gib) < 80 || $(size_gib "$CARGO_TARGET_DIR/debug" "$CARGO_BUILD_BUILD_DIR/debug") >= 32)); then
    python3 -B - "$L/build" "$L/cache" <<'PY' || true
import runpy, shutil, sys
from pathlib import Path
for folder in runpy.run_path(sys.argv[1])["replaced"](Path(sys.argv[2]), 14 * 86400):
    shutil.rmtree(folder, ignore_errors=True)
PY
    if (($(size_gib "$CARGO_TARGET_DIR/debug" "$CARGO_BUILD_BUILD_DIR/debug") >= 48)); then
      echo "Dropping this worker's native debug cache: over 48 GiB"
      rm -rf "$CARGO_TARGET_DIR/debug" "$CARGO_BUILD_BUILD_DIR/debug"
    fi
  fi
}

# A round in the cache itself, or over a layer when that has compiled its Rust.
run_round() {
  local rust
  for layer in spec warm; do
    mkdir -p "$L/$layer"
    (flock 6) 6>"$L/$layer/verify.lock"
    if [[ -e $L/$layer/adopting ]]; then claim_layer; adopt_layer; drop_layer; exec 7>&-; fi
  done
  # Of a change that failed or was only checked, in case its author comes again. While it is there, the cache is not trimmed.
  if [[ -n $(find "$L/spec/rust" -mmin +120 2>/dev/null) ]]; then drop_spec; fi
  # Of a speculative compile that failed or was killed.
  if [[ -d $L/spec/cache && ! -e $L/spec/rust ]] && (flock -n 6) 6>"$L/spec/lock"; then drop_spec; fi
  if [[ -e $L/warm/landed ]]; then
    [[ -d $L/spec/cache ]] || settle
  elif [[ -n $(find "$L/warm/rust" -mmin +120 2>/dev/null) ]]; then
    claim_layer; drop_layer; exec 7>&-
  fi
  rust=$(rust_of "$commit")
  if [[ $(said cache/rust) != "$rust" ]]; then
    for layer in spec warm; do
      [[ $(said "$layer/rust") == "$rust" ]] || continue
      claim_layer
      if [[ $(said "$layer/rust") == "$rust" ]] && fits_cache; then
        echo "The Rust of this round is compiled already"
        above "$L/repo" verify "$commit" "$@" || return $?
        # A check never lands, so its Rust stays out of the cache.
        [[ ${3:-} != check ]] || return 0
        if [[ $layer == warm && -d $L/spec/cache ]]; then
          touch "$L/warm/landed"
          # From now on a change waits for that compile. Until here everybody else went before it.
          XDG_RUNTIME_DIR=/run/user/$UID systemctl --user set-property --runtime nsh-land-spec.service CPUWeight=100 2>/dev/null || true
          return 0
        fi
        touch "$L/$layer/adopting"
        adopt_layer
        drop_layer
        # The changes of the first layer are part of the second.
        if [[ $layer == spec ]]; then layer=warm; claim_layer; drop_layer; fi
        # The next layer is often there before the next round, and then nothing is trimmed. The change has passed by now.
        trim_cache || true
        return 0
      fi
      exec 7>&-
    done
    settle  # This round compiles in the cache.
  fi
  layer=warm
  verify "$@"
}

# Every change of our Rust or the engine leaves its own copy of these packages, about 1.5 GiB in both profiles, and Cargo never
# deletes one. The newest 6 stay. A change that is taken back later compiles again at worst.
forget_old_rust() {
  local profile package
  for profile in "$@"; do
    for package in "$profile"/{nsh-,openchamber-,ghostty-}*/; do
      [[ -d $package ]] || continue
      find "$package" -mindepth 2 -maxdepth 2 -name fingerprint -printf '%T@ %h\n' | sort -rn | tail -n +7 | cut -d' ' -f2- | xargs -r -d '\n' rm -rf
    done
  done
}
size_gib() { du -scBG "$@" 2>/dev/null | tail -1 | tr -dc 0-9; }

# The lines of a log without what differs from run to run.
lines_of() { sed -E 's/[0-9]+(\.[0-9]+)?/N/g' "$1" | sort; }

# Whether this log says nothing that the same step does not say on the branch.
nothing_new() { [[ -s $2 ]] && ! comm -23 <(lines_of "$1") <(lines_of "$2") | grep -q .; }

step() {
  local name=$1 start=$SECONDS rc=0
  shift
  "$@" > "$logs/$name.log" 2>&1 < /dev/null 9>&- || rc=$?
  if ((rc)) && [[ -n ${parent:-} && ${mode:-} != check ]] && nothing_new "$logs/$name.log" "$L/known/$parent/$name.log"; then
    printf 'known %s %ss: it fails the same way on the branch, so it does not stop this change\n' "$name" "$((SECONDS - start))"
    return 0
  fi
  if ((rc)); then
    printf '%q ' cd "$PWD" > "$logs/$name.failed"
    printf '&& '  >> "$logs/$name.failed"
    printf '%q ' "$@" >> "$logs/$name.failed"
    printf 'FAILED %s (%ss). Full log on the worker: %s\n' "$name" "$((SECONDS - start))" "$logs/$name.log"
    if [[ $name == check-changed ]]; then python3 -B tools/nsh-lab/loop/findings.py "$logs/$name.log" && return "$rc"; fi
    grep -vE '^warn |Found [0-9]+ warnings and 0 errors|: reaches sync/.*hot path|is not in shared-modules\.json' "$logs/$name.log" | tail -60
    return "$rc"
  fi
  printf 'ok %s %ss\n' "$name" "$((SECONDS - start))"
}

# Whether all that failed here fails on the branch too. Then the round goes again (75), and `step` lets those pass. On 27 December 2929 old
# findings on the branch refused every small change. Without a package there is nothing to publish, `check-changed` and the tests compare
# with the branch themselves.
fails_on_branch() {
  local file name known=$L/known/$parent
  [[ $mode != check && $gate == "$parent" ]] || return 1
  compgen -G "$logs/*.failed" > /dev/null || return 1
  for file in "$logs"/*.failed; do
    name=$(basename "$file" .failed)
    case $name in install | packages | package | check-changed | touched-tests) return 1 ;; esac
    [[ ! -e $known/$name.log ]] || return 1  # Compared already: it says something new.
  done
  if [[ -n $tests ]]; then kill -TERM -- "-$tests" 2>/dev/null || true; wait "$tests" 2>/dev/null || true; tests=''; fi
  echo "Trying the failed steps on the branch without this change"
  git checkout -q -f --detach "$parent" && git clean -fdq || return 1
  { bun install --frozen-lockfile --ignore-scripts && bun run --cwd packages/sdk build && bun run --cwd packages/account-core build; } > "$logs/branch.log" 2>&1 < /dev/null 9>&- || return 1
  rm -rf "$known.new" && mkdir -p "$known.new" || return 1
  for file in "$logs"/*.failed; do
    name=$(basename "$file" .failed)
    ! bash -c "$(cat "$file")" > "$known.new/$name.log" 2>&1 < /dev/null 9>&- || { rm -rf "$known.new"; return 1; }
    nothing_new "$logs/$name.log" "$known.new/$name.log" || { rm -rf "$known.new"; return 1; }
  done
  mkdir -p "$known"
  mv "$known.new"/*.log "$known"/
  rmdir "$known.new"
  find "$L/known" -mindepth 1 -maxdepth 1 -mtime +2 -exec rm -rf {} +
  for file in "$logs"/*.failed; do echo "BROKEN ON THE BRANCH: $(basename "$file" .failed) fails on $parent too"; done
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
  ((rc != 3)) || return 75  # The memory ran out.
  ((rc <= 1 || rc == 5)) && grep -Eq '^[0-9]+ files in [0-9.]+s:' "$logs/$when.log"
}

# compare_tests VERB BEFORE [REPORTS]
compare_tests() {
  python3 -B tools/nsh-lab/land/touched_tests.py "$1" "$2" "$logs/before.json.gz" "$logs/${3:-reports}" "$parent" "$commit" "$logs/unsettled" "${nsh[@]}"
}

# Tests on the shared harness already fail on the worker, so a file may not fail more than it did before; a new file must pass.
# Runs beside the build, so it leaves the checkout alone: `settle_tests` goes to the parent for what stays open here.
touched_tests() {
  local file failed=0 loop=${L%/*}/nsh-loop
  : > "$logs/unsettled"
  while IFS= read -r file; do
    case $file in packages/ui/*.test.ts | packages/ui/*.test.tsx)
      timeout --foreground -k 10 90 bun test "./$file" || { echo "FAILED TEST $file"; failed=1; } ;;
    esac
  done < <(git diff --name-only --diff-filter=AMR "$parent" "$commit")
  ((${#nsh[@]})) || return "$failed"
  git diff --no-renames --name-only -z "$parent" "$commit" |
    python3 -c 'import json, os, sys; json.dump(os.fsdecode(sys.stdin.buffer.read()).split("\0")[:-1], sys.stdout)' > "$logs/changes.json" || return 1
  run_files reports "$parent" "${nsh[@]}" || return $?
  python3 -B tools/nsh-lab/land/touched_tests.py known "$L/logs" "$loop/test-results" "$parent" "$logs/before.json.gz" "${nsh[@]}" || return 1
  compare_tests guess "$logs/before.json.gz" || return 1
  return "$failed"
}

settle_tests() {
  local file nsh=() existing=() before=("$logs/none")
  mapfile -t nsh < "$logs/unsettled"
  for file in "${nsh[@]}"; do
    if git cat-file -e "$parent:$file" 2>/dev/null; then existing+=("$file"); fi
  done
  if ((${#existing[@]})) && [[ -n ${NSH_LAND_ABOVE:-} && $(rust_of "$parent") != "$(rust_of "$commit")" ]]; then
    # The cache below the layer has the parent's Rust, or the layer `warm` has it, when that landed and is not in the cache yet.
    # Here it would have to compile, and then the new one again.
    local over=(NSH_LAND_ABOVE=cache)
    [[ ! -e $L/warm/landed || $(said warm/rust) != "$(rust_of "$parent")" ]] || over=(NSH_LAND_LAYER=warm)
    sudo -n nsenter -t 1 -m setpriv --reuid "$UID" --regid "$(id -g)" --init-groups env HOME="$HOME" USER="${USER:-}" \
      NSH_LAND_ROOT="$L" "${over[@]}" bash "$0" parent-tests "$commit" "$parent" "${existing[@]}" || return $?
    git checkout -q -f --detach "$commit" && stamps restore || return 1
    before=("$logs"/parent/*/*/results.json.gz)
    ((${#before[@]} == 1)) || return 1
  elif ((${#existing[@]})); then
    git checkout -q -f --detach "$parent" || return 1
    git clean -fdq -- 'packages/nsh/units/*/react.*.layout.json' || return 1
    # Two versions of the Rust compile here in turn, so the cache holds neither for sure.
    [[ $(rust_of "$parent") == "$(rust_of "$commit")" ]] || { rm -f "$L/cache/stamps"; echo mixed > "$L/cache/rust"; }
    run_files parent "$parent" "${existing[@]}" || return $?
    git checkout -q -f --detach "$commit" || return 1
    before=("$logs"/parent/*/*/results.json.gz)
    ((${#before[@]} == 1)) || return 1
  fi
  compare_tests guess "${before[0]}" || return 1
  [[ -s $logs/unsettled ]] || return 0
  again_here "${before[0]}"
}

# One failed run here and one that passed on the parent say nothing about a test that comes and goes. On 27 December a lost key press in a test
# that the change did not touch sent a finished landing back after 11 minutes, and it passed in the next round. So the files run here again, up to
# twice, and one refuses the landing if it fails again. The record after the landing looks at all of them once more.
again_here() {
  local before=$1 number file all=() blamed=()
  mapfile -t all < "$logs/unsettled"
  # A new file has to pass, also the first time.
  for file in "${all[@]}"; do git cat-file -e "$parent:$file" 2>/dev/null || blamed+=("$file"); done
  nsh=("${all[@]}")
  for number in 1 2; do
    ((${#blamed[@]} == 0)) || break
    run_files "again$number" "$parent" "${nsh[@]}" || return $?
    compare_tests guess "$before" "again$number" || return 1
    mapfile -t blamed < "$logs/unsettled"
  done
  if ((${#blamed[@]} == 0)); then
    printf 'COMES AND GOES %s: it failed once and passed twice with the same files, so it does not refuse this landing\n' "${all[@]}"
    return 0
  fi
  # A round names every file at fault, with what its first run said.
  nsh=("${blamed[@]}")
  compare_tests judge "$before" || return 1
  [[ ! -s $logs/unsettled ]]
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
  for pid in ${checks:-} ${lane:-} ${tests:-}; do kill -TERM -- "-$pid" 2>/dev/null || true; done
  rm -rf "$stage"
}

stand_at=$L/stand
stop_stand() {
  local pid  # Signalled as well as its group, which is not there before `setsid` has run.
  for pid in ${stand_pid:-} ${proxy_pid:-}; do kill -TERM -- "-$pid" "$pid" 2>/dev/null || true; done
  for pid in ${stand_pid:-} ${proxy_pid:-}; do
    for _ in {1..10}; do kill -0 -- "-$pid" 2>/dev/null || break; sleep 0.5; done
    kill -KILL -- "-$pid" "$pid" 2>/dev/null || true
    { wait "$pid"; } 2>/dev/null || true  # Else Bash prints its whole command as killed, into the author's answer.
  done
  stand_pid=''
  proxy_pid=''
  [[ ! -x $L/stop-stand ]] || "$L/stop-stand" "$stand_at"
}

# The stand's own OpenCode answers. When the machine runs out of something, it starts and then hangs.
stand_answers() {
  local path
  for path in '/api/session?limit=1' /api/provider; do
    curl -fsS -m 15 "http://127.0.0.1:$1$path" -o /dev/null || return 1
  done
}

# Says on which port the stand answers. Its OpenCode needs as long for the first answers as the server to start.
await_stand() {
  local port=''
  for _ in {1..240}; do
    port=$(sed -n 's/.*holding: server http:\/\/127\.0\.0\.1:\([0-9]*\).*/\1/p' "$logs/stand.log" | tail -1)
    [[ -z $port ]] || break
    kill -0 "$stand_pid" || { tail -30 "$logs/stand.log"; return 75; }
    sleep 1
  done
  [[ -n $port ]] || { echo "The fixture server did not start"; return 75; }
  stand_answers "$port" || { echo "The stand's OpenCode does not answer"; return 75; }
  echo "$port" > "$logs/stand.port"
}

# The verdict of the tests. The shell gives it only once.
finish_tests() {
  if [[ -n $tests ]]; then wait "$tests" || tests_rc=$?; fi
  tests=''
  return "$tests_rc"
}

# The stand is always the same, so it is copied and starts while the page is built. Only looking through the copy took 16 s.
start_stand() {
  mkdir -p "$stand_at"
  rm -f "$logs/stand.port"
  : > "$logs/stand.log"  # `await_stand` can look before the stand has opened it.
  # The process group is the stand's from the start, so `stop_stand` ends the copying too.
  NSH_STAND_FROM="$FIXTURE" NSH_STAND_TO="$stand_at" NSH_STAND_REBASE="$FIXTURE_REBASE" NSH_STAND_CHROME="$CHROME_BINARY" STAND_PATH="$STAND_PATH" setsid bash -c '
    set -e
    rm -rf "$NSH_STAND_TO/tmp"
    rsync -a --delete --exclude /tmp/ --exclude /.git "$NSH_STAND_FROM/" "$NSH_STAND_TO/"
    mkdir -p "$NSH_STAND_TO/tmp/ui-shots"
    cp -a "$NSH_STAND_FROM/tmp/ui-shots/seed-extra" "$NSH_STAND_TO/tmp/ui-shots/"
    python3 "$NSH_STAND_REBASE" "$NSH_STAND_FROM/tmp/ui-shots" "$NSH_STAND_TO/tmp/ui-shots"
    cd "$NSH_STAND_TO"
    PATH=$STAND_PATH exec node scripts/design/shots.mjs --hold-only --extra --chrome "$NSH_STAND_CHROME"' > "$logs/stand.log" 2>&1 < /dev/null 9>&- &
  stand_pid=$!
  await_stand > "$logs/stand-ready.log" 2>&1 9>&- &
  ready_pid=$!
}

smoke() {
  local site=$1 stand=$stand_at port proxy rc=0
  wait "$ready_pid" || { cat "$logs/stand-ready.log"; return 75; }
  port=$(< "$logs/stand.port")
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

# What only touches the port leaves the types and the lint of all other packages as they were, see `reaches_others` in the loop.
# A diff that fails or is empty gets the whole check.
how_to_check() {
  local paths path how=--ratchet-only IFS=$'\n'
  paths=$(git -c core.quotePath=false diff --no-renames --name-only "$1" "$2") || paths=
  [[ -n $paths ]] || how=--fast
  set -f  # Called in a subshell, so this ends with it.
  for path in $paths; do
    case $path in packages/nsh/* | tools/nsh-lab/* | *.md) ;; *) how=--fast ;; esac
  done
  echo "$how"
}

verify() {
  local parent=$1 gate=${2:-$1} build=$L/builds/$commit types site tree failed=0 broken=0 tests_rc=0 rc tool nsh rust rehearsal='' mode=${3:-} seen=PASS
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
  trim_cache
  if [[ -z ${NSH_LAND_ABOVE:-} && ! -d $L/warm/cache && ! -d $L/spec/cache ]]; then
    forget_old_rust "$CARGO_BUILD_BUILD_DIR"/{describe,wasm32-unknown-unknown/web}/build || true
  fi
  if (($(free_gib) < 18 && $(size_gib "$CARGO_TARGET_DIR" "$CARGO_BUILD_BUILD_DIR") >= 5)); then
    echo "Under 18 GiB free: dropping this worker's Cargo cache, so this run compiles for about seven minutes"
    rm -rf "$CARGO_TARGET_DIR" "$CARGO_BUILD_BUILD_DIR"
  fi
  # Sealing a tip with new Rust writes 13.5 GiB right after the round. Loop places stop compiling well above this.
  wait_for_disk 35
  cd "$L/repo"
  git checkout -q -f --detach "$commit"
  git clean -fdq
  rust=$(rust_of "$commit")
  begin_rust "$rust"
  tree=$(git rev-parse "$commit^{tree}")
  [[ ${3:-} == check ]] || compile_ahead "$parent"
  trap 'forget_ahead $?; clean_up' EXIT
  trap 'exit 130' INT TERM HUP
  # A small change (`small` in land.py) was opened in Chrome by its own pair, next to React, and its tests ran on the author's tree.
  # It reaches neither the start of the app nor the Rust, so the round only lints, checks types and packages.
  # The page of a landing opens in Chrome after the push (`smoke_landed`): in 858 rounds this step never found a broken one. A check
  # has no after, and a merge of main changes everything at once.
  [[ $mode == check || $gate != "$parent" ]] || seen=LATER
  [[ $seen == LATER ]] || start_stand || exit 75
  step install bun install --frozen-lockfile --ignore-scripts || exit 1
  step packages bash -c 'bun run --cwd packages/sdk build && bun run --cwd packages/account-core build' || exit 1
  [[ ${3:-} == check ]] || rehearse "$parent"
  mapfile -t nsh < <(git diff --name-only --diff-filter=AMR "$parent" "$commit" -- 'packages/nsh/*.test.ts' 'packages/nsh/*.test.tsx')
  # Job control gives each lane its own process group, so a failed gate can stop the others with all they started.
  set -m
  step check-changed bun run check:changed -- "$(how_to_check "$gate" "$commit")" --base "$gate" &
  checks=$!
  (
    cd packages/nsh
    # Without its type check: the next step makes the same one.
    if [[ $mode == small ]]; then
      # What `nsh check` does before the Rust, for the types that the next step reads. Without check-imports.ts: it lists 2929 old
      # findings on the branch, `nsh check` goes on over them in a test build, and here they refused every small change.
      step texts-and-declarations bash -c 'bun tools/i18n/codegen.mjs --if-stale && { ../../node_modules/.bin/tsc -b ../ui/tsconfig.build.json; ../../node_modules/.bin/tsc -p tools/web-api/tsconfig.json; true; }' || exit 1
    else
      step native-check env NSH_TSC=/usr/bin/true ./scripts/nsh check || exit 1
    fi
    : > "$logs/native"
    step types ../../node_modules/.bin/tsc --noEmit -p tsconfig.json &
    types=$!
    step package ./scripts/nsh package --target web --out "$stage" || { wait "$types"; exit 1; }
    wait "$types"
  ) &
  lane=$!
  (
    # The tests run on what the native check has compiled.
    until [[ -e $logs/native ]]; do kill -0 -- "-$lane" 2>/dev/null || exit 1; sleep 0.2; done
    [[ $mode == small ]] || step touched-tests touched_tests
  ) &
  tests=$!
  set +m
  if ! wait "$checks"; then
    failed=1
    if kill -TERM -- "-$lane" "-$tests" 2>/dev/null; then echo "Stopped the build: the gate failed"; fi
  fi
  checks=''
  wait "$lane" || failed=1
  lane=''
  if ((failed)); then
    if fails_on_branch; then exit 75; fi
    exit 1
  fi
  end_rust "$rust"
  # A merge of main can break a package that neither side changed.
  if [[ $gate != "$parent" ]]; then
    step extensions bash -c '! grep -q "\"extensions:build\"" package.json || bun run extensions:build' || exit 1
    step whole-type-check bun run type-check || exit 1
    step whole-lint bun run lint || exit 1
  fi
  site=$stage/$app
  [[ -s $site/index.html ]] || { echo "The package has no index.html"; exit 1; }
  stitch_fetch "$site"
  (cd "$site" && find . -type f -print0 | sort -z | xargs -0 sha256sum) > "$stage/web-files.sha256"
  # A page that is broken fails twice on a stand that answers. A stand that hangs says nothing about the change.
  for _ in 1 2 3 4; do
    rc=0
    if [[ $seen == LATER ]]; then break; fi
    step smoke smoke "$site" || rc=$?
    ((rc)) || break
    stop_stand
    ((rc == 75)) || broken=$((broken + 1))
    ((broken < 2)) || exit 1
    # The tests share the machine and can be what made it slow.
    finish_tests || exit $?
    echo "Trying the smoke again on a fresh stand"
    start_stand || exit 75
  done
  ((rc == 0)) || { echo "No smoke could finish on this worker"; exit 75; }
  stop_stand
  finish_tests || exit $?
  if [[ -n $rehearsal ]]; then step new-base await_rehearsal || exit $?; fi
  if [[ -s $logs/unsettled ]]; then
    step settled-tests settle_tests || exit $?
    grep '^COMES AND GOES' "$logs/settled-tests.log" || true
  fi
  # `nsh` rewrites the committed Cargo.lock with this host's unused patches.
  git checkout -q -- .
  printf '{"commit":"%s","parent":"%s","tree":"%s","manifest":"%s","smoke":"%s","at":"%s"}\n' "$commit" "$parent" "$tree" \
    "$(sha256sum "$stage/web-files.sha256" | cut -d' ' -f1)" "$seen" "$(date -u +%FT%TZ)" > "$stage/receipt.json"
  rm -rf "$build"
  mv -T "$stage" "$build"
  # What failed before this change still does, so the next round need not find out again.
  if grep -qs . "$L/known/$parent"/*.log; then rm -rf "$L/known/$commit"; cp -R "$L/known/$parent" "$L/known/$commit"; fi
  find "$L/builds" -mindepth 1 -maxdepth 1 -name '[0-9a-f]*' -printf '%T@ %p\n' | sort -rn | tail -n +6 | cut -d' ' -f2- | xargs -r rm -rf --
  find "$L/logs" -mindepth 1 -maxdepth 1 -type d -mtime +3 -exec rm -rf {} +
  echo "verified $commit"
}

# The tests of a parent, for a round over the layer that needs to know what failed before it.
parent_tests() {
  local parent=$1
  shift
  logs=$L/logs/$commit
  cd "$L/repo"
  git checkout -q -f --detach "$parent" && git clean -fdq -- 'packages/nsh/units/*/react.*.layout.json' && stamps restore || return 1
  run_files parent "$parent" "$@"
}

# In a layer of its own, so nothing here disturbs a round. The checkout is a copy: rounds change the files of the real one.
warm() {
  local parent=$1 rust rc=0 loop=${L%/*}/nsh-loop
  [[ $parent =~ ^[0-9a-f]{40}$ ]] || { echo "Expected a full parent id" >&2; exit 64; }
  export XDG_RUNTIME_DIR=/run/user/$UID
  systemctl --user stop nsh-land-warm 2>/dev/null || true  # Of a client that went away.
  # `mixed`: two versions of the Rust were compiled there. If that round still runs, it may bring the cache in order.
  # Before the layer is claimed: a round that holds this lock can wait for the layer.
  [[ $(said cache/rust) != mixed ]] || (flock 6) 6>"$L/lock"
  # The queue has no use for a speculative compile that is still there, and this one stands on what has landed.
  if [[ -e $L/warm/landed || -d $L/spec/cache ]]; then (flock 6; settle) 6>"$L/lock"; fi
  claim_layer
  if [[ -e $L/warm/adopting ]]; then echo "A round has to finish its landing first"; exit 75; fi
  rust=$(rust_of "$commit")
  if [[ $(said cache/rust) == "$rust" ]]; then echo "This Rust is compiled already"; return 0; fi
  if [[ $(said cache/rust) == mixed ]] && ! (flock -n 6) 6>"$L/lock"; then echo "A round compiles other Rust now"; exit 75; fi
  if [[ $(said warm/rust) == "$rust" ]] && fits_cache; then
    touch "$L/warm/rust"  # Rounds drop a layer that nobody asked for in two hours.
    echo "This Rust is compiled already"
    return 0
  fi
  drop_layer
  # A layer with an engine patch took 2 GiB, and the early compile of the loop writes 7 at the same time. Under 40 GiB the
  # loop refuses its commands.
  wait_for_disk 50
  compile_in_layer "$parent" "$rust" "${2:-landing}"
}

# The changes that wait on top of those that compile now, together with them, in the layer `spec`. It takes only what nobody else wants:
# whatever is in the way ends it with 75 before it starts, and the queue asks again. A file $1 in nsh-slots with a 1 switches it on.
speculate() {
  local parent=$1 rust loop=${L%/*}/nsh-loop
  [[ $parent =~ ^[0-9a-f]{40}$ ]] || { echo "Expected a full parent id" >&2; exit 64; }
  [[ $(cat "${L%/*}/nsh-slots/speculate" 2>/dev/null) == 1 ]] || { echo "Speculative compiles are switched off"; exit 78; }
  export XDG_RUNTIME_DIR=/run/user/$UID
  layer=spec
  rust=$(rust_of "$commit")
  mkdir -p "$L/spec"
  # Under the lock of the rounds, so none of them puts a layer into the cache while this one begins to stand on it.
  exec 6>"$L/lock"
  flock -n 6 || { echo "A round runs, which goes first"; exit 75; }
  [[ ! -e $L/warm/landed && ! -e $L/warm/adopting && $(said cache/rust) =~ ^[0-9a-f]{64}$ ]] || { echo "The cache has to take the last change first"; exit 75; }
  # Below this the first compile itself soon waits for disk.
  (($(free_gib) >= 60)) || { echo "Only $(free_gib) GiB of disk are free"; exit 75; }
  python3 -B -c '
import sys
sys.path.insert(0, sys.argv[1])
import worker
sys.exit(0 if hasattr(worker.line, "enter_if_free") and not worker.build.separate_builds() and worker.line.has_room("spec", "spec") else 75)' "$loop/kit" ||
    { echo "The memory is not free, or a package for another platform is built"; exit 75; }
  drop_spec
  claim_layer
  mkdir -p "$L/spec/cache/files"
  cp "$L/cache/rust" "$L/spec/below"
  exec 6>&-
  compile_in_layer "$parent" "$rust" spec
}

# compile_in_layer PARENT RUST WHY: `landing`, `early` before the change is in the queue, or `spec`.
compile_in_layer() {
  local parent=$1 rust=$2 why=$3 rc=0 loop=${L%/*}/nsh-loop weight=()
  logs=$L/logs/warm-$commit
  rm -rf "$logs" "$L/$layer/source" "$L/$layer/tmp"
  mkdir -p "$logs" "$L/$layer"/{source,tmp,repo,{cache,dot}/{files,work}}
  chmod --reference="$L/cache" "$L/$layer/cache/files"
  chmod --reference="$L/repo/packages/nsh/.nsh" "$L/$layer/dot/files"
  git -C "$L/repo" archive "$commit" | tar x -C "$L/$layer/source"
  # Without times: a file that is the same keeps its own.
  # The declarations of packages/ui stay, which take half a minute from nothing. tsc goes by the times of the files, so never add -t here.
  rsync -rlpc --delete --exclude node_modules --exclude /packages/nsh/.nsh --exclude /packages/ui/.tsbuild "$L/$layer/source/" "$L/$layer/repo/"
  rm -rf "$L/$layer/source"
  mkdir -p "$L/$layer/repo/packages/nsh/.nsh"
  if [[ -s $L/cache/rust ]]; then cp "$L/cache/rust" "$L/$layer/below"; else rust_of "$parent" > "$L/$layer/below"; fi
  echo "$commit" > "$L/$layer/commit"
  trap 'rc=$?; systemctl --user stop "nsh-land-$layer" 2>/dev/null || true; rm -rf "$L/$layer/tmp"' EXIT
  trap 'exit 130' INT TERM HUP
  # It stands in the line of the loop's commands, before those of authors, and is measured by its unit.
  # A speculative one takes the processor time that is left over.
  [[ $why != spec ]] || weight=(-p CPUWeight=20)
  systemd-run --user --quiet --wait --pipe --collect --unit="nsh-land-$layer" --slice=nshbuilds.slice "${weight[@]}" \
    env NSH_LAND_ROOT="$L" NSH_LAND_LAYER="$layer" python3 -B -c '
import subprocess, sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
try:
    import worker
except ImportError:
    if sys.argv[4] == "spec":
        sys.exit(75)
else:
    warm = Path(sys.argv[2])
    # The cache below goes when the disk is full. Then this compiles everything.
    whole = not (warm.parent / "cache/build").is_dir() or not hasattr(worker, "layer_room")
    place = worker.Place(warm, "spec" if sys.argv[4] == "spec" else sys.argv[3])
    place.early = sys.argv[4] == "early"
    disk = worker.LAYER if whole else worker.layer_room(warm / "repo")
    if sys.argv[4] == "spec":
        if not worker.line.enter_if_free("spec", place, ["nsh-land-spec"], disk=disk):
            sys.exit(print("The memory is not free") or 75)
        # Whoever builds a package for another platform goes first. The end of this process ends all that runs in its unit.
        compiling = subprocess.Popen(sys.argv[5:])
        while True:
            try:
                sys.exit(compiling.wait(5))
            except subprocess.TimeoutExpired:
                switch = warm.parents[1] / "nsh-slots/speculate"
                if not switch.exists() or switch.read_text().strip() != "1":
                    sys.exit(print("Speculative compiles were switched off") or 78)
                if worker.build.separate_builds(waiting=True):
                    sys.exit(print("A package for another platform waits for its turn, so this compile ends") or 75)
    worker.line.enter("seal", place, ["nsh-land-warm"], disk=disk)
sys.exit(subprocess.run(sys.argv[5:]).returncode)' "$loop/kit" "$L/$layer" "$(kind_of_warm "$L/$layer/repo")" "$why" bash "$0" compile "$commit" "$rust" 9>&- || rc=$?
  if ((rc)); then
    # Cargo's output is the first to go when the disk is full, and then the failure says nothing about the change.
    (($(free_gib) >= 20)) || exit 75
    exit "$rc"
  fi
  echo "$rust" > "$L/$layer/rust"
  # Only now: both compile the whole engine, and side by side each took twice as long while a change waited for this one.
  # Before it is in the queue it may never land. Its round starts that one then.
  [[ $why != landing ]] || compile_ahead "$parent"
  echo "warmed $commit"
}

# The steps of a compile reach the two long ones late: `nsh package` describes the app and bundles it before it compiles the engine of the
# page, and the test host comes after the native check. Both need nothing of what is before them but a last small crate. So the commands
# that compiled them the last time start at once, and the steps find the crates there or wait for Cargo's lock. If a command no longer
# fits, the steps do all of it.
#   ahead/web.json, ahead/test.json   such a command, its folder and its environment. Each compile writes them again
remember_cargo() {
  # With other settings the command of the last time would compile everything for nothing, and the steps would wait for it.
  export AHEAD_SETTINGS=$(cat scripts/nsh "$L/env.sh" | sha256sum | cut -d' ' -f1)
  mkdir -p "$TMPDIR/cargo" "$L/ahead"
  cat > "$TMPDIR/cargo/cargo" <<'PY'
#!/usr/bin/env python3
import json, os, shutil, sys
own = os.path.dirname(os.path.abspath(sys.argv[0]))
# Build scripts run again when PATH is another.
os.environ["PATH"] = os.pathsep.join(folder for folder in os.environ["PATH"].split(os.pathsep) if os.path.abspath(folder) != own)
cargo = shutil.which("cargo")
words = [cargo, *sys.argv[1:]]
kind = "" if "build" not in words or "--bin" in words else "web" if words[-2:] == ["--profile", "web"] else "test" if "--profile" not in words and "nsh-app-openchamber-native-test" in words else ""
# A speculative compile runs beside the one that writes these.
if kind and os.environ.get("NSH_LAND_LAYER") != "spec":
    kept = os.path.join(os.environ["NSH_LAND_ROOT"], "ahead", kind + ".json")
    with open(kept + ".new", "w") as file:
        json.dump({"settings": os.environ["AHEAD_SETTINGS"], "words": words, "folder": os.getcwd(), "environment": dict(os.environ)}, file)
    os.replace(kept + ".new", kept)
os.execv(cargo, words)
PY
  chmod +x "$TMPDIR/cargo/cargo"
}
cargo_ahead() {
  [[ -s $L/ahead/$1.json ]] || { echo "No command is known yet"; return 0; }
  # Locked, because the manifests are still those of the Rust before. Cargo would throw out of a new Cargo.lock what they do not name, and
  # the steps would then compile other versions than the committed ones.
  python3 -c '
import json, os, sys
known = json.load(open(sys.argv[1]))
if known["settings"] != os.environ["AHEAD_SETTINGS"]:
    sys.exit(print("The settings of the compile are others now"))
os.chdir(known["folder"])
at = known["words"].index("build") + 1
os.execve(known["words"][0], [*known["words"][:at], "--locked", *known["words"][at:]], {**known["environment"], "TMPDIR": os.environ["TMPDIR"]})' "$L/ahead/$1.json"
}

# The copy that stands in the checkout's place here has no Git. Only 65 says that the change is at fault.
compile() {
  local rust=$1 checks early=() unchecked=0 unpacked=0
  logs=$L/logs/warm-$commit
  export TMPDIR=$L/$layer/tmp
  cd "$L/repo"
  begin_rust "$rust"
  step install bun install --frozen-lockfile --ignore-scripts || exit 75
  step packages bash -c 'bun run --cwd packages/sdk build && bun run --cwd packages/account-core build' || exit 65
  cd packages/nsh
  # Every command first patches the engine and writes what is generated. Once that is done, the two long compiles go side by side.
  step prepare ./scripts/nsh --version || exit 65
  remember_cargo
  if [[ $layer == spec ]]; then
    # One by one and with fewer jobs. Side by side these took 12 GiB, and in its first days the speculative compile never found that much free.
    export CARGO_BUILD_JOBS=8
    unchecked=1 unpacked=1
  else
    step ahead-web cargo_ahead web > /dev/null &
    early+=($!)
    step ahead-test cargo_ahead test > /dev/null &
    early+=($!)
    (
      # Without its type check here and below: the author's gate made it, and the round makes it in the step `types`.
      step native-check env NSH_TSC=/usr/bin/true ./scripts/nsh check || exit 1
      step test-host env PATH="$TMPDIR/cargo:$PATH" ./scripts/nsh test tests/chat/list-scroll-anchor.test.tsx --filter __prepare_host__ || true  # The round builds what is missing.
    ) &
    checks=$!
    step package env PATH="$TMPDIR/cargo:$PATH" ./scripts/nsh package --target web --out "$TMPDIR/out" || unpacked=1
    wait "$checks" || unchecked=1
    wait "${early[@]}" || true  # The steps had the last word.
  fi
  # They share generated files. Only what fails alone too is the change's fault.
  if ((unchecked)); then
    step native-check-alone env NSH_TSC=/usr/bin/true ./scripts/nsh check || exit 65
    step test-host-alone ./scripts/nsh test tests/chat/list-scroll-anchor.test.tsx --filter __prepare_host__ || true
  fi
  if ((unpacked)); then
    step package-alone ./scripts/nsh package --target web --out "$TMPDIR/out-alone" || exit 65
  fi
  cd "$L/repo"
  end_rust "$rust"
}

# New Rust takes the seal ten minutes and more to compile. It starts together with the verification, so that the tip is ready
# soon after the push. The seal waits for it if need be.
compile_ahead() {
  local loop=${L%/*}/nsh-loop paths
  paths=$(git -C "$L/repo" diff --name-only --no-renames "$1" "$commit" -- "${RUST[@]}" | grep -vE '\.(md|d\.ts)$' || true)
  [[ -n $paths && -f $loop/kit/worker.py ]] || return 0
  ahead=1
  XDG_RUNTIME_DIR=/run/user/$UID systemd-run --user --quiet --collect --unit="nsh-loop-ahead_$commit" --slice=nshbuilds.slice \
    -p "StandardOutput=append:$loop/seal.log" -p "StandardError=append:$loop/seal.log" \
    python3 -B "$loop/kit/worker.py" ahead "$commit" || true
}

# A round that changes how bases are prepared prepares its own, with its own kit, before it is pushed. Broken, such a change once
# left everybody without a new base for 50 minutes.
BASE_MAKERS='^(tools/nsh-lab/loop/[^/]+\.(py|ts|mjs|js|conf)|tools/nsh-lab/land/build|packages/nsh/patches/nsh-compiler/.*|packages/nsh/scripts/nsh[^/]*|packages/nsh/nsh\.json)$'
# These only play, compare or measure pages and no base is made with them. An edit of play.mjs once held a round for 3 minutes.
# A new or a deleted one still counts, because the kit is installed whole.
ONLY_PLAY='^tools/nsh-lab/loop/((play|side|driver|motion|probe|profile|wasm-names|native-compare|native-diff|texts)\.mjs|(held-clock|page-kit)\.js|(findings|sweep|load)\.py)$'
base_makers() {
  git -C "$L/repo" diff --name-only --no-renames "$1" "$commit" | grep -E "$BASE_MAKERS" |
    grep -vxF -f <(git -C "$L/repo" diff --name-only --no-renames --diff-filter=M "$1" "$commit" | grep -E "$ONLY_PLAY"; echo ' ') || true
}
rehearse() {
  local loop=${L%/*}/nsh-loop paths
  paths=$(base_makers "$1" | grep -v '\.md$' || true)
  [[ -n $paths && -f $loop/kit/worker.py ]] || return 0
  if grep -qxF "$(base_files)" "$L/rehearsed" 2>/dev/null; then return 0; fi
  ahead=1
  rehearse_alone "$loop" > "$logs/rehearsal.log" 2>&1 < /dev/null 9>&- 8>"$L/rehearse.lock" &
  rehearsal=$!
}

# One at a time, in a round or beside it: they use the same folders. Whoever waited may find it done: its client can lose the connection and
# ask again while the first still runs.
rehearse_alone() {
  local loop=$1 files
  flock 8
  files=$(base_files)
  if grep -qxF "$files" "$L/rehearsed" 2>/dev/null; then echo "A base of $commit can be prepared"; return 0; fi
  rm -rf "$loop/rehearsal-kit"
  mkdir "$loop/rehearsal-kit"
  git -C "$L/repo" archive "$commit:tools/nsh-lab/loop" | tar x -C "$loop/rehearsal-kit"
  git -C "$L/repo" show "$commit:tools/nsh-lab/land/build" > "$L/build.rehearsal"
  chmod 700 "$L/build.rehearsal"
  echo "$L/build.rehearsal" > "$loop/rehearsal-kit/build-path"
  XDG_RUNTIME_DIR=/run/user/$UID systemd-run --user --quiet --collect --wait --pipe --unit="nsh-loop-rehearse_$commit" --slice=nshbuilds.slice \
    -p RuntimeMaxSec=75min python3 -B "$loop/rehearsal-kit/worker.py" rehearse "$commit" 8>&- || true
  grep -Fxq "A base of $commit can be prepared" "$logs/rehearsal.log" || return 0
  { tail -n 49 "$L/rehearsed" 2>/dev/null || true; echo "$files"; } > "$L/rehearsed.new"
  mv "$L/rehearsed.new" "$L/rehearsed"
}

# What makes a base in this commit. One that was prepared beside the rounds is not prepared again in its round, also when the
# branch got other changes meanwhile. What only plays pages counts by its name.
base_files() {
  local files
  files=$(git -C "$L/repo" ls-tree -r "$commit" | awk -F'\t' '$2 !~ /\.md$/ {print $2 "\t" $1}' | grep -E "${BASE_MAKERS%\$}"$'\t')
  { grep -vE "${ONLY_PLAY%\$}"$'\t' <<< "$files" || true; grep -E "${ONLY_PLAY%\$}"$'\t' <<< "$files" | cut -f1 || true; } | sha256sum | cut -d' ' -f1
}

# Only 65 says that the change is at fault.
rehearse_beside() {
  local rehearsal='' ahead='' rc=0
  logs=$L/logs/rehearse-$commit
  rm -rf "$logs"
  mkdir -p "$logs"
  wait_for_disk 35
  trap 'XDG_RUNTIME_DIR=/run/user/$UID systemctl --user stop "nsh-loop-rehearse_$commit" 2>/dev/null || true' EXIT
  trap 'exit 130' INT TERM HUP
  rehearse "$1"
  [[ -n $rehearsal ]] || return 0
  await_rehearsal || rc=$?
  ((rc != 1)) || exit 65
  ((rc == 0)) || exit 75
}

# Its words decide and not its code: systemd reports success for a unit that somebody stopped, and 1 for one that ran out of memory.
await_rehearsal() {
  local log=$logs/rehearsal.log
  wait "$rehearsal" || true
  cat "$log"
  ! grep -Fxq "A base of $commit can be prepared" "$log" || return 0
  if grep -q '^This change breaks the preparing of a base: ' "$log" || { grep -q '^Traceback' "$log" && ! grep -q '^Rehearsing ' "$log"; }; then
    echo "With this change the build server cannot prepare a new base, so nobody could work on top of it."
    return 1
  fi
  echo "The rehearsal was broken off, which says nothing about this change."
  return 75
}

# A landing that did not pass leaves no compiler running.
forget_ahead() {
  (($1)) && [[ -n ${ahead:-} ]] || return 0
  XDG_RUNTIME_DIR=/run/user/$UID systemd-run --user --quiet --collect python3 -B "${L%/*}/nsh-loop/kit/worker.py" forget "$commit" || true
  [[ -z ${NSH_LAND_ABOVE:-} ]] || XDG_RUNTIME_DIR=/run/user/$UID systemctl --user stop "nsh-loop-ahead_$(said "$layer/commit")" 2>/dev/null || true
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

# In a unit of its own: nobody waits for it, and it must not hold the lock of the rounds.
compress_later() {
  local tool=$L/compress.mjs
  git -C "$L/repo" show "$commit:tools/nsh-lab/land/compress.mjs" > "$tool.new" && mv "$tool.new" "$tool" || return 1
  XDG_RUNTIME_DIR=/run/user/$UID systemd-run --user --quiet --collect --slice=nshbuilds.slice -p CPUWeight=10 -p "StandardOutput=append:$L/compress.log" \
    -p "StandardError=append:$L/compress.log" "$(PATH="$STAND_PATH" command -v node)" "$tool" "$1" 9>&-
}

# Beside the rounds, with a stand, a lock and files of its own: a round changes the checkout and drops old builds.
smoke_landed() {
  local build=$L/builds/$commit rc=0 broken=0
  exec 9>"$L/smoke.lock"
  flock 9
  [[ -s $build/receipt.json ]] || { echo "The build of $commit is gone"; exit 75; }
  stand_at=$L/stand-landed
  logs=$L/logs/smoke-$commit
  rm -rf "$logs"
  # A round empties the usual one when it starts.
  export TMPDIR=$L/tmp-smoke
  rm -rf "$TMPDIR"
  # Only Chrome says that a page is broken: 1 from anything before it would blame a landing.
  mkdir -p "$logs/files/site" "$TMPDIR" || exit 75
  trap 'stop_stand; rm -rf "$logs/files"' EXIT
  trap 'exit 130' INT TERM HUP
  cp -a --reflink=auto "$build/$app/." "$logs/files/site/" || exit 75
  git -C "$L/repo" archive "$commit" scripts packages/nsh/scripts/test-build | tar x -C "$logs/files" || exit 75
  cd "$logs/files"
  for _ in 1 2 3 4; do
    rc=0
    start_stand || exit 75
    step smoke smoke "$logs/files/site" || rc=$?
    ((rc)) || { echo "opened $commit"; return 0; }
    stop_stand
    ((rc == 75)) || broken=$((broken + 1))
    ((broken < 2)) || exit 1
  done
  exit 75
}

publish() {
  local build=$L/builds/$commit tree manifest target stage
  [[ -s $build/receipt.json ]] || { echo "No verified build for $commit"; exit 1; }
  read -r tree manifest < <(python3 - "$build/receipt.json" "$commit" <<'PY'
import json, sys
receipt = json.load(open(sys.argv[1]))
if receipt["commit"] != sys.argv[2] or receipt["smoke"] not in ("PASS", "PAIR", "LATER"):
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
    | { grep -Fxv "$target" || true; } | xargs -r rm -rf -- || true  # `compress.mjs` can still write into one.
  compress_later "$VIEW/$target" || echo "The preview goes without compressed copies"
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
  verify)
    if [[ -n ${NSH_LAND_ABOVE:-} ]]; then verify "${@:3}"; else run_round "${3:?parent}" "${4:-$3}" "${5:-}"; fi ;;
  warm) warm "${3:?parent}" "${4:-}" "${5:-}" ;;
  speculate) speculate "${3:?parent}" ;;
  unspeculate) drop_spec ;;
  rehearse) rehearse_beside "${3:?parent}" ;;
  # Internal: these two run apart from the script that started them.
  compile) if [[ -n ${NSH_LAND_ABOVE:-} ]]; then compile "$3"; else above "$L/$layer/repo" compile "$commit" "$3"; fi ;;
  parent-tests) if [[ -n ${NSH_LAND_ABOVE:-} ]]; then parent_tests "${@:3}"; else above "$L/repo" parent-tests "$commit" "${@:3}"; fi ;;
  smoke) smoke_landed ;;
  publish) publish ;;
  delta) delta "${2:-}" ;;
  status)
    cat "$VIEW/site/receipt.json" 2>/dev/null || echo '{}'
    # Only what Cargo made: it is what makes a place large, and all of the others together take 20 s to measure.
    largest=$(cd "${L%/*}/nsh-loop/work" 2>/dev/null && timeout 20 sudo -n du -xsm -- */files/build */files/target 2>/dev/null |
      awk '{split($2, path, "/"); size[path[1]] += $1} END {for (name in size) print size[name], name}' | sort -rn | head -3 |
      awk '{printf "%s[\"%s\", %.1f]", (NR > 1 ? ", " : ""), $2, $1 / 1024}' || true)
    echo "{\"freeGiB\": $(free_gib), \"largest\": [$largest]}"
    ;;
  *) echo "Unknown command: $verb" >&2; exit 64 ;;
esac
