#!/usr/bin/env bash
# The daily check: recorded requests against the whole Blood server in memory.
#   daily.sh [--accept] settings|files|quota|speech
#   daily.sh account|machines|opencode|devices
#   daily.sh sessions|knowledge|workflows|fields|load [options of chat/run.ts]
# --accept writes the differences it found into cases/<group>.accepted.tsv. Read them before you commit.
set -euo pipefail
cd "$(dirname "$0")"
group=${1:-settings}
[[ ${1:-} != --accept ]] || group=${2:-settings}
# Every stand and player sees one stable day, away from midnight. Files keep the real time: the disk
# stamps a new folder with it, and the server compares that with its own clock. So does the account:
# its Go part asks the system for the time past the library, and the rest of the server checks that time. The
# OpenCode check lists the environment it hands to OpenCode, so the stand's clock variables stay out of it.
if [[ $group == files || $group == account || $group == opencode ]]; then unset LD_PRELOAD PARITY_CLOCK PARITY_CLOCK_DIR PARITY_CLOCK_SHIFT_MS
elif [[ -z ${PARITY_CLOCK_DIR:-} ]]; then
  eval "$(env -u LD_PRELOAD -u PARITY_CLOCK bun clock.ts env)"
fi
# Every stand runs in its own network with loopback and a DNS trap: there is no internet,
# an unknown address fails at once, and its name reaches the log.
if [[ -z ${PARITY_NET_ISOLATED:-} && -z ${PARITY_NET:-} ]]; then
  [[ -n ${PARITY_DENY_LOG:-} ]] || export PARITY_DENY_LOG=$(mktemp "${TMPDIR:-/tmp}/parity-deny.XXXXXX")
  # A scene gives the server an address that does not exist.
  [[ $group != speech ]] || export PARITY_ABSENT_NAME=nowhere.example
  # These scenes compare what a server says when the address of a provider, a catalog, a plugin or a skill is out of reach.
  [[ $group != opencode ]] || export PARITY_ABSENT_NAME=$'api.anthropic.com\napi.github.com\nexample.invalid\ngit.invalid\ngithub.com\nmine.invalid\nmodels.dev\nregistry.npmjs.org'
  # Every server looks for updates, models and OpenCode versions by itself.
  [[ $group != machines ]] || export PARITY_ABSENT_NAME=$'api.openchamber.dev\nopencode.ai\nregistry.npmjs.org'
  exec "$PWD/netns.sh" bash "$0" "$@"
fi
accept=
if [[ ${1:-} == --accept ]]; then accept=1; shift; fi
# This group keeps connections and time of its own, so it runs the built server.
if [[ $group == sessions || $group == knowledge || $group == workflows || $group == fields || $group == leads || $group == load ]]; then shift; PARITY_GROUP=$group exec ./chat.sh check "$@"; fi
[[ -s cases/$group.jsonl || -s cases/$group.json.gz || -n ${PARITY_RECORD:-} ]] || { echo "No recorded requests for $group" >&2; exit 2; }
if [[ $group == quota || $group == scm || $group == speech ]]; then
  # These groups are about what the server asks others, so they need real connections: one Blood server, a
  # stand-in for OpenCode and one for the providers. PARITY_SERVER names a built server.
  #   PARITY_RECORD=<old checkout> daily.sh $group  writes the answers of the old server again
  export RUN=daily PARITY_VERSION=2.12.1
  scenes=roles,notices,updates,keys,names,walks,usage,logins,resets,saved,providers,extusage
  own=()
  if [[ $group == speech ]]; then
    scenes=speech
    own=(--managed --env=OPENCHAMBER_ALLOW_REMOTE_OPENAI_COMPAT_URLS=true --env=INVENTED_KEY=invented-from-environment)
  fi
  # SCENE=<pattern> plays only the scenes of this name.
  # The mask of a person's shell, so that a token left readable for others shows.
  [[ $group != scm ]] || { scenes=scm-daily; export PARITY_PERSON=1; }
  if [[ $group == scm && -z ${PARITY_RECORD:-} && -z ${PARITY_PART:-} ]]; then
    # Most of the time here is waiting, so shares of the scenes run side by side, each with a server of its own.
    server=${PARITY_SERVER:-$(cd ../../.. && bun run --silent build:blood | grep '^/' | tail -1)}
    [[ -x $server ]] || { echo 'No built server' >&2; exit 2; }
    logs=$(mktemp -d); trap 'rm -rf -- "${logs:?}"' EXIT
    rc=0 pids=()
    for part in 0/3 1/3 2/3 watch; do PARITY_SERVER=$server PARITY_PART=$part bash daily.sh scm > "$logs/${part%/*}" 2>&1 & pids+=($!); done
    for pid in "${pids[@]}"; do wait "$pid" || rc=1; done
    cat "$logs"/*
    grep -q 'requests in [1-9]' "$logs"/* || { echo 'Nothing was compared' >&2; exit 2; }
    exit "$rc"
  fi
  out=$(mktemp -d); stand=
  trap '[[ -z $stand ]] || { kill "$stand" 2>/dev/null || :; wait "$stand" 2>/dev/null || :; }; rm -rf -- "${out:?}"' EXIT
  mode=replay; place=$(cd ../../.. && pwd -P); servers=(--alone)
  if [[ -n ${PARITY_RECORD:-} ]]; then mode=record; place=$PARITY_RECORD; servers=()
  else
    server=${PARITY_SERVER:-$(cd ../../.. && bun run --silent build:blood | grep '^/' | tail -1)}
    [[ -x $server ]] || { echo 'No built server' >&2; exit 2; }
    servers+=("blood=$server")
  fi
  rc=0
  # Logins out of the launch environment need a start of their own for each set of variables.
  kinds=(plain)
  [[ $group != quota ]] || kinds+=(folder token files)
  [[ $group != scm ]] || { kinds+=(watch start); [[ ${PARITY_PART:-} != watch ]] || kinds=(watch start); [[ ${PARITY_PART:-} != */* ]] || kinds=(plain); }
  for kind in "${kinds[@]}"; do
    play=$scenes cases=cases/$group.jsonl more=()
    if [[ $kind == watch ]]; then play=scm-watch-daily cases=cases/scm-watch.jsonl more=(--managed)
    elif [[ $kind == start ]]; then play=scm-start cases=cases/scm-start.jsonl more=(--managed --seed=scenes/scm-start.ts)
    elif [[ $kind != plain ]]; then play=keys cases=cases/$group-$kind.jsonl; mapfile -t more < <(bun scenes/keys.ts "$kind"); fi
    rm -f "$out/state.json"
    bun stand.ts "$out/state.json" "$place" --world "${own[@]}" "${more[@]}" "${servers[@]}" > "$out/log" 2>&1 < /dev/null & stand=$!
    for _ in $(seq 600); do [[ ! -s $out/state.json ]] || break; kill -0 "$stand" 2>/dev/null || { cat "$out/log" >&2; exit 2; }; sleep 0.1; done
    # OpenCode itself starts after the server does.
    [[ $group != speech && $kind != watch && $kind != start ]] || sleep 15
    KEYS=$kind bun scenes.ts "$play" "$mode" "$cases" "$out/state.json" > "$out/one" || rc=$?
    # A pattern may leave nothing for this share.
    [[ -z ${PARITY_PART:-} || $rc != 2 ]] || rc=0
    tail -1 "$out/one"; cat "$out/one" >> "$out/play"
    kill "$stand" 2>/dev/null || :; wait "$stand" 2>/dev/null || :; stand=
  done
  # One line per difference with the first scene that shows it, the most frequent first.
  awk -F '\t' '$1 == "DIFFERENT" { place = substr($3, 1, 240); if (!count[place]++) first[place] = $2 } END { for (place in count) printf "%7d %s  [%s]\n", count[place], place, first[place] }' "$out/play" | sort -rn | head -40
  [[ -z $accept ]] || { grep '^DIFFERENT' "$out/play" | cut -f2-; } > "cases/$group.accepted.tsv" || :
  exit "$rc"
fi
if [[ $group == opencode ]]; then
  # Files, requests to OpenCode and the start of the program itself need running servers too. The steps are in
  # opencode/, the answers of the old server in cases/. The list of accepted differences is empty and stays so.
  #   PARITY_RECORD=<old checkout> daily.sh opencode   compares both servers and writes the answers again
  export PARITY_VERSION=2.12.1
  out=$(mktemp -d); stand= routes= life=
  trap 'for one in $routes $life $stand; do kill "$one" 2>/dev/null || :; done; for one in $routes $life $stand; do wait "$one" 2>/dev/null || :; done; rm -rf -- "${out:?}"' EXIT
  # A signal ends `wait` at once, so both halves go with this script. What was not finished is named.
  stopped() {
    for one in requests:$routes life:$life; do ! kill -0 "${one#*:}" 2>/dev/null || echo "stopped, still playing: ${one%:*}"; done
    cat "$out/life.log" 2>/dev/null || :
    exit "$1"
  }
  trap 'stopped 143' TERM; trap 'stopped 130' INT
  place=$(cd ../../.. && pwd -P); servers=(--alone); mode=--replay
  server=${PARITY_SERVER:-$(cd ../../.. && bun run --silent build:blood | grep '^/' | tail -1)}
  [[ -x $server ]] || { echo 'No built server' >&2; exit 2; }
  if [[ -n ${PARITY_RECORD:-} ]]; then mode=--record; place=$PARITY_RECORD; servers=(); fi
  # The life scenes have folders and servers of their own, so they are played beside the requests. Some of them
  # start OpenCode on a fixed port, which no connection of the other half may take.
  echo 45600-45799 2>/dev/null > /proc/sys/net/ipv4/ip_local_reserved_ports || :
  bun opencode/life.ts "$place" "$server" "$out/life.json" "$mode" cases/opencode-life.json ${PARITY_ONLY:+--only "$PARITY_ONLY"} > "$out/life.log" 2>&1 < /dev/null & life=$!
  bun stand.ts "$out/state.json" "$place" "${servers[@]}" "blood=$server" > "$out/log" 2>&1 < /dev/null & stand=$!
  for _ in $(seq 600); do [[ ! -s $out/state.json ]] || break; kill -0 "$stand" 2>/dev/null || { cat "$out/log" >&2; exit 2; }; sleep 0.1; done
  rc=0
  bun opencode/run.ts "$out/state.json" blood "$out/routes.json" "$mode" cases/opencode.jsonl ${PARITY_ONLY:+--only "$PARITY_ONLY"} < /dev/null & routes=$!
  wait "$routes" || rc=$?; routes=
  # The filter may name scenes of the other half only.
  if [[ -n ${PARITY_ONLY:-} && $rc == 2 ]]; then rc=0; fi
  kill "$stand" 2>/dev/null || :; wait "$stand" 2>/dev/null || :; stand=
  wait "$life" || rc=$?; life=
  cat "$out/life.log"
  [[ $rc == 0 ]] || bun -e 'for (const row of await Bun.file(process.argv[1]).json()) console.log(`${row.scene} | ${row.request.slice(0, 160)}\n  ${row.what}: ${row.old}\n  now: ${row.now}`)' "$out/routes.json" | cut -c1-300 | head -120
  exit "$rc"
fi
if [[ $group == extensions ]]; then
  # Extensions run programs, draw panels over WebSockets and work when nobody asks: the built server again, with
  # a stand-in for GitHub, npm and OpenCode. There is no list of accepted differences.
  #   PARITY_RECORD=<old checkout> daily.sh extensions   compares both servers and writes the answers again
  #   PARITY_ONLY=<regexp>                               plays some scenes
  # With PARITY_STAND a stand of another kind, so record into PARITY_CASES, a file of its own:
  #   --managed --env=OPENCODE_CONFIG=/p/home/own.json   a person's own config file, plugins wait for a restart
  #   --env=OPENCODE_HOST=http://127.0.0.2:9             OpenCode on another computer
  #   --env=OPENCHAMBER_GUEST_UPLOAD_MAX_BYTES=70000000  uploads above 50 MB
  export PARITY_VERSION=2.12.1
  out=$(mktemp -d); stand=
  trap '[[ -z $stand ]] || { kill "$stand" 2>/dev/null || :; wait "$stand" 2>/dev/null || :; }; rm -rf -- "${out:?}"' EXIT
  place=$(cd ../../.. && pwd -P); servers=(--alone); mode=--replay
  server=${PARITY_SERVER:-$(cd ../../.. && bun run --silent build:blood | grep '^/' | tail -1)}
  [[ -x $server ]] || { echo 'No built server' >&2; exit 2; }
  if [[ -n ${PARITY_RECORD:-} ]]; then mode=--record; place=$PARITY_RECORD; servers=(); fi
  # The mask of a person's shell, so that a secret left readable for others shows.
  export PARITY_PERSON=1
  limits=(--env=OPENCHAMBER_PLUGIN_KEY_FILE=/p/home/plugin-key --env=OPENCHAMBER_GUEST_UPLOAD_MAX_BYTES=70000)
  read -ra more <<< "${PARITY_STAND:-}"; limits+=("${more[@]}")
  bun stand.ts "$out/state.json" "$place" --world "${limits[@]}" "${servers[@]}" "blood=$server" > "$out/log" 2>&1 < /dev/null & stand=$!
  for _ in $(seq 600); do [[ ! -s $out/state.json ]] || break; kill -0 "$stand" 2>/dev/null || { cat "$out/log" >&2; exit 2; }; sleep 0.1; done
  rc=0; bun extensions/run.ts "$out/state.json" blood "${PARITY_OUT:-$out/result.json}" "$mode" "${PARITY_CASES:-cases/extensions.jsonl}" ${PARITY_ONLY:+--only "$PARITY_ONLY"} || rc=$?
  exit "$rc"
fi
if [[ $group == devices ]]; then
  # The rules of an organization and connected devices, from the command that starts the server to the last request:
  # each scene is a server of its own in a network of its own with its own /etc/openchamber.
  #   PARITY_RECORD=<old checkout> daily.sh devices   writes down what the old server did
  #   PARITY_ONLY=<regexp>                            plays some scenes
  only=(${PARITY_ONLY:+--only "$PARITY_ONLY"})
  if [[ -n ${PARITY_RECORD:-} ]]; then exec bun devices/run.ts "$PARITY_RECORD" '' --pair old-old --record cases/devices.json.gz "${only[@]}"; fi
  server=${PARITY_SERVER:-$(cd ../../.. && bun run --silent build:blood | grep '^/' | tail -1)}
  [[ -x $server ]] || { echo 'No built server' >&2; exit 2; }
  export PARITY_VERSION=2.12.1
  exec bun devices/run.ts "$(cd ../../.. && pwd -P)" "$server" --replay cases/devices.json.gz --accepted cases/devices.accepted.tsv "${only[@]}"
fi
if [[ $group == machines ]]; then
  # Two computers, the relay between them and a Docker: real connections again, in a network of their own.
  # Both computers run Blood. PARITY_RECORD=<old checkout> writes down what two old ones did.
  server=${PARITY_SERVER:-$(cd ../../.. && bun run --silent build:blood | grep '^/' | tail -1)}
  [[ -x $server ]] || { echo 'No built server' >&2; exit 2; }
  place=${PARITY_RECORD:-$(cd ../../.. && pwd -P)}
# Moves of chats start a real OpenCode on both computers, so a machine without one plays the rest.
  #   PARITY_ONLY=<regexp>   plays some scenes
  machines() {
    local kind=$1; shift
    if [[ -n ${PARITY_RECORD:-} ]]; then set -- old-old --record "cases/$kind.jsonl" "$@"; else set -- blood-blood --replay "cases/$kind.jsonl" --accepted "cases/$([[ $kind == machines-leads ]] && echo machines-leads || echo machines).accepted.tsv" "$@"; fi
    # A server reports how much room its disk has, so the stand gets a memory disk of its own. On the shared one
    # the folders of other stands decide whether it is full.
    unshare -m sh -c 'mount -t tmpfs -o size=16g,mode=1777 tmpfs /dev/shm; exec bun machines/run.ts "$@"' sh "$place" "$server" "$@" ${PARITY_ONLY:+--only "$PARITY_ONLY"}
  }
  # Every part has servers, a relay and a disk of its own, so all of them play at once. A part that ends without its
  # last line did not finish, whatever its code says.
  said=$(mktemp -d "${TMPDIR:-/tmp}/parity-machines.XXXXXX")
  trap 'rm -rf "$said"' EXIT
  parts=(); pids=()
  part() { parts+=("$1"); machines "${@:2}" > "$said/$1" 2>&1 & pids+=($!); }
  if [[ -n ${PARITY_RECORD:-} ]]; then part main machines; else part main-1 machines --share 1/2; part main-2 machines --share 2/2; fi
  part domain machines-domain --domain
  part agents machines-agents --agents
  part leads machines-leads --leads
  # The version the moves were recorded with. A machine whose own OpenCode is another one keeps a copy for the stands.
  for one in "${PARITY_OPENCODE:-}" "${XDG_CACHE_HOME:-$HOME/.cache}/openchamber-parity/opencode" "$HOME/.opencode/bin/opencode"; do
    if [[ -x $one ]]; then export PARITY_OPENCODE=$one; break; fi
  done
  if [[ -x ${PARITY_OPENCODE:-} ]]; then part moves machines-moves --moves; fi
  rc=0
  if [[ ! -x ${PARITY_OPENCODE:-} ]]; then echo 'No OpenCode here, moves of chats not played'; rc=2; fi
  for i in "${!parts[@]}"; do
    code=0; wait "${pids[$i]}" || code=$?
    echo "== ${parts[$i]}"; cat "$said/${parts[$i]}"
    if ! tail -1 "$said/${parts[$i]}" | grep -qE '^[0-9]+ scenes, '; then echo "${parts[$i]} did not finish"; (( code )) || code=2; fi
    (( code == 0 )) || rc=$code
  done
  exit "$rc"
fi
if [[ $group == account ]]; then
  # Two computers of one person and a stand-in for the account service, several pairs at once, each pair in a
  # network of its own. Both run Blood built for the address of the stand-in. There is no list of accepted differences.
  #   PARITY_RECORD=<old checkout> daily.sh account   writes down what three pairs of the old server did
  #   PARITY_CHAINS=sync,kinds PARITY_ONLY="two computers|tasks"   only these chains and scenes; a scene needs the ones that set it up
  place=${PARITY_RECORD:-$(cd ../../.. && pwd -P)}
  chains=${PARITY_CHAINS:-signin,keys,sync,machines,moved,kinds,brought}
  if [[ -n ${PARITY_RECORD:-} ]]; then exec bun account/run.ts "$place" - --pairs old-old --chains "$chains" --record cases/account.jsonl; fi
  server=${PARITY_SERVER:-$(cd .. && ./dev.sh --account-loopback | grep '^/' | tail -1)}
  [[ -x $server ]] || { echo 'No built server' >&2; exit 2; }
  exec bun account/run.ts "$place" "$server" --pairs blood-blood --chains "$chains" --replay cases/account.jsonl ${PARITY_REPORT:+--report "$PARITY_REPORT"} ${PARITY_ONLY:+--only "$PARITY_ONLY"}
fi
log=$(mktemp)
own=
gitwrap=
rc=0
# The tests leave a copy of their program, and it runs again as long as no source
# changed. One program holds the whole server and the checks of settings, signin,
# files and git, so they share one build. The requests are data and are read each
# time. Runs on the same code wait for one build and share it.
cache=${XDG_CACHE_HOME:-$HOME/.cache}
kept=$cache/openchamber-parity
mkdir -p "$kept"; chmod 700 "$kept"
# Scenes of files and git mostly wait for the disk and small programs, so several shares of them run at once.
parts=1
server=$(cd .. && pwd -P)
if [[ $group == files || $group == git ]]; then parts=$(nproc); [[ $parts -le 8 ]] || parts=8; own=$(mktemp -d "$kept/.$group-root.XXXXXX"); fi
filtered=
if [[ -n ${SCENE:-} && $group =~ ^(settings|signin|files|git)$ ]]; then
  inner=${SCENE#^\(}; inner=${inner%\)$}
  filtered="$kept/.filter-$group.$$"
  rm -rf "$filtered"; mkdir -p "$filtered/parity/cases"
  ln -s "$server/parity/scenes" "$filtered/parity/scenes"
  for one in "$server"/parity/cases/*; do
    [[ -e $one ]] || continue
    base=$(basename "$one")
    [[ $base == "$group.jsonl" || $base == "$group.accepted.tsv" ]] && continue
    ln -s "$one" "$filtered/parity/cases/$base"
  done
  [[ -e $server/parity/cases/$group.accepted.tsv ]] && ln -s "$server/parity/cases/$group.accepted.tsv" "$filtered/parity/cases/$group.accepted.tsv"
  if [[ $group == settings || $group == signin ]]; then
    awk -v pat="\"id\":\"($inner)\\\." '{ if ($0 ~ /^\{"group":/) print; else if ($0 ~ pat) print }' "$server/parity/cases/$group.jsonl" > "$filtered/parity/cases/$group.jsonl"
  else
    awk -v pat="^\{\"id\":\"($inner)\"" '{ if ($0 ~ pat) print; else if ($0 !~ /^\{"id":/) print }' "$server/parity/cases/$group.jsonl" > "$filtered/parity/cases/$group.jsonl"
  fi
  [[ -s $filtered/parity/cases/$group.jsonl ]] || { echo "No scene matches $SCENE" >&2; exit 2; }
fi
netconf=$(mktemp -d "$kept/.net.XXXXXX")
trap 'rm -rf "$netconf"; rm -f "$log"; [[ -z ${filtered:-} ]] || rm -rf "$filtered"; [[ -z $own ]] || rm -rf "$own"; [[ -z $gitwrap ]] || rm -rf "$gitwrap"' EXIT
printf 'nameserver 127.53.0.1\noptions timeout:1 attempts:1\n' > "$netconf/resolv.conf"
printf 'passwd: files\ngroup: files\nhosts: files dns\n' > "$netconf/nsswitch.conf"
box=(bwrap --die-with-parent --cap-drop ALL --tmpfs / --ro-bind /usr /usr --ro-bind /etc /etc --ro-bind "$netconf/resolv.conf" /etc/resolv.conf --ro-bind "$netconf/nsswitch.conf" /etc/nsswitch.conf --symlink usr/bin /bin --symlink usr/sbin /sbin
  --symlink usr/lib /lib --symlink usr/lib64 /lib64 --dev /dev --proc /proc --dir /tmp/opencode --bind "$HOME" "$HOME")
if [[ $group == files ]]; then
  # Names, links and modes on disk are compared too, so the server runs where /p is its own folder. A relative path of
  # a request starts in the folder the server was started in, and new names get the modes of the usual mask.
  mask=022
  boxed() { "${box[@]}" --bind "$own/$1" /p --dir /p/project --chdir /p/project --setenv PARITY_ROOT /p --setenv PARITY_CASES "${filtered:-$server}/parity/cases" \
    --setenv OC_PARITY_PART "$1/$parts" "${@:2}"; }
elif [[ $group == git ]]; then
  mask=077
  gitwrap=$(mktemp -d "$kept/.git-wrap.XXXXXX")
  printf '%s\n' '#!/bin/sh' '[ -n "${GIT_AUTHOR_DATE:-}" ] || export GIT_AUTHOR_DATE=2026-01-02T03:04:05Z' \
    '[ -n "${GIT_COMMITTER_DATE:-}" ] || export GIT_COMMITTER_DATE=2026-01-02T03:04:05Z' 'exec /usr/lib/git-core/git "$@"' > "$gitwrap/git"
  chmod 755 "$gitwrap/git"
  boxed() { "${box[@]}" --ro-bind "$gitwrap/git" /usr/bin/git \
    --ro-bind "$PARITY_CLOCK_DIR" /parity-clock --setenv LD_PRELOAD /parity-clock/clock.so --setenv PARITY_CLOCK /parity-clock/clock \
    --bind "$own/$1" /p --dir /p/project --chdir /p/project --setenv OC_PARITY_SERVER "${filtered:-$server}" --setenv PARITY_GIT_ROOT /p --setenv OC_PARITY_PART "$1/$parts" "${@:2}"; }
fi
source ../nosync.sh
code() { (cd .. && find server domains integration distribution dev.sh package.lock workspace.blood -type f ! -path '*/.blood/*' -print0 | sort -z | xargs -0 sha256sum | sha256sum | cut -c1-16); }
# An edit by someone else in the same checkout ends the wait: the build we wait
# for is then of no use, and waiting in line for the next one would never end.
while :; do
  code=$(code)
  program=$kept/parity-$code
  exec 9>"$program.lock"
  if [[ -s $program.$group.args ]] || flock -w 1 9; then break; fi
done
if [[ ! -s $program.$group.args ]]; then
  new=$program.$$
  (cd .. && env -u LD_PRELOAD -u PARITY_CLOCK OC_PARITY_KEEP="$new" bash dev.sh test --show-output \
    server/parity_tests.blood server/parity_files_tests.blood server/parity_git_tests.blood -k 'parity ') > "$log" 2>&1 9>&- || rc=$?
  # Someone else may have edited a source meanwhile. Then this program belongs to neither version.
  if [[ $rc == 0 && -s $new && $(code) == "$code" ]]; then
    chmod 700 "$new"; mv -f "$new" "$program"
    for one in settings signin files git; do mv -f "$new.$one.args" "$program.$one.args"; done
  fi
  rm -f "$new" "$new".*.args
  # Another checkout keeps its programs here too. Keep the newest 12 and whatever may still run.
  find "$kept" -maxdepth 1 -type f -regextype posix-extended -regex '.*/[a-z]+-[0-9a-f]{16}' -printf '%T@ %p\n' | sort -rn | tail -n +13 | cut -d' ' -f2- | while read -r old; do
    [[ -z $(find "$old" -mmin +10) ]] || rm -f "$old" "$old.args" "$old".*.args "$old.lock"
  done || :
  flock -u 9
fi
[[ -s $program.$group.args ]] || { grep -v '^ok: ' "$log" | tail -40; exit 2; }
mapfile -d '' -t args < "$program.$group.args"
touch "$program"
if [[ $parts -gt 1 ]]; then
  pids=()
  for ((i = 0; i < parts; i++)); do
    mkdir -m 700 "$own/$i"
    (oc_nosync; umask "$mask"; boxed "$i" env LD_LIBRARY_PATH= TMPDIR="$kept" "$program" "${args[@]:1}") > "$own/$i.log" 2>&1 & pids+=($!)
  done
  for pid in "${pids[@]}"; do wait "$pid" || rc=$?; done
  cat "$own"/*.log > "$log"
  # Every share has to report, or a share that died unseen would leave a green check.
  [[ $(grep -cE "parity $group: [0-9]+ requests" "$log") == "$parts" ]] || { echo "A share of $group did not finish" >> "$log"; rc=1; }
  grep -E "parity $group: [0-9]+ requests" "$log" | awk -v group="$group" '{ for (i = 2; i <= NF; i++) { split($i, word, ","); sum[word[1]] += $(i - 1) } } END { printf "parity %s: %d requests, %d same, %d different\n", group, sum["requests"], sum["same"], sum["different"] }' >> "$log"
else
  (oc_nosync; cd "${filtered:-$server}" && env LD_LIBRARY_PATH= TMPDIR="$kept" "$program" "${args[@]:1}") > "$log" 2>&1 || rc=$?
fi
# Every difference with its request stays here until the next run.
cp "$log" "$kept/$group.last.log"
grep -vE '^ok: |^ *DIFFERENT' "$log" | tail -12 || :
# One line per difference, the most frequent first.
grep -E '^ *DIFFERENT' "$log" | sort -u | cut -f3 | sort | uniq -c | sort -rn | head -40 || :
# Their names, for a run of these alone: SCENE=<name> daily.sh <group>.
grep -E '^ *DIFFERENT' "$log" | cut -f2 | sort -u | head -50 | sed 's/^/red /' || :
grep -qE "parity $group: [1-9][0-9]* requests" "$log" || { echo 'Nothing was compared' >&2; exit 2; }
if [[ -n $accept ]]; then bun accept.ts "cases/$group.accepted.tsv" < "$log"; exit 0; fi
exit "$rc"
