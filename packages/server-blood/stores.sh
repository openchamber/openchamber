# Sourced by dev.sh and lab/blood.sh. Keeps the compiler stores below
# ${XDG_CACHE_HOME}/openchamber within bounds while other agents use them.
# A store is only a cache: losing one costs a slower next run, never data.
# What a running command uses is locked, and a locked slot is never touched.

# Remembers which checkout a store folder belongs to.
oc_store_tree() {
  mkdir -p "$1/trees"
  [[ -f $1/trees/$2 ]] || printf '%s\n' "$3" > "$1/trees/$2"
}

# Seconds since a slot was last taken. Each take touches its lock.
oc_idle() { echo $(($(date +%s) - $(stat -c %Y "$1" 2>/dev/null || date +%s))); }

# oc_drop LOCK PATH...: remove the paths unless someone holds or just took the lock.
oc_drop() (
  exec 7<"$1" && flock -n 7 && (($(oc_idle "$1") > 900)) || exit 1
  bin=$(mktemp -d "$oc_root/.gone.XXXXXXXX")
  for path in "${@:2}"; do [[ ! -e $path ]] || mv "$path" "$bin/"; done
  rm -rf "$bin"
)

oc_gone() {
  local source
  [[ -f $oc_root/trees/$1 ]] && source=$(<"$oc_root/trees/$1") && [[ ! -e $source/dev.sh ]]
}

# One tree keeps 6 GB. Slots beyond that go, the longest unused first.
oc_tree_limit() {
  local tree=$1 total slot
  total=$(du -sm "$tree" 2>/dev/null | cut -f1) || :
  while read -r slot; do
    ((${total:-0} > 6000)) || return 0
    if oc_drop "$slot/lock" "$slot"; then total=$(du -sm "$tree" 2>/dev/null | cut -f1) || :; fi
  done < <(ls -tr "$tree"/*/lock 2>/dev/null | sed 's#/lock$##' | grep -v '/default$')
}

oc_tidy_now() {
  local warm='' mark slot tree idle lock name path hash
  # The newest whole store of this compiler stays for a week: every new slot starts from it.
  for mark in $(ls -t "$oc_root"/blood/*/*/tests.checked 2>/dev/null); do
    if [[ $(<"$mark") == "$oc_kind" ]] && (($(oc_idle "${mark%/*}/lock") < 604800)); then warm=${mark%/*}; break; fi
  done
  for slot in "$oc_root"/blood/*/*/; do
    slot=${slot%/} tree=${slot%/*}
    [[ ${tree##*/} =~ ^[0-9a-f]{16}$ && -f $slot/lock ]] || continue
    idle=$(oc_idle "$slot/lock")
    ((idle > 900)) || continue
    if [[ $slot != "$warm" ]]; then
      if oc_gone "${tree##*/}" || ((idle > 86400)) ||
        { ((idle > 7200)) && [[ ${slot##*/} != default || ! -f $slot/kind || $(<"$slot/kind") != "$oc_kind" ]]; }; then
        oc_drop "$slot/lock" "$slot" || :
        continue
      fi
    fi
    # Left by whole test runs, up to 2 GB. An edit and one test do not read it.
    [[ ! -d $slot/tests/k2-tests ]] || oc_drop "$slot/lock" "$slot/tests/k2-tests" || :
  done
  for tree in "$oc_root"/blood/*/; do
    [[ ${tree%/} =~ /[0-9a-f]{16}$ ]] || continue
    oc_tree_limit "${tree%/}"
    rmdir "$tree" 2>/dev/null || :
  done
  for lock in "$oc_root"/lab/*.lock; do
    [[ -f $lock ]] || continue
    name=${lock%.lock}
    if (($(oc_idle "$lock") > 86400)); then
      oc_drop "$lock" "$name" "$name"-[0-9a-f]* "${name%/*}/src-${name##*/}" || :
      continue
    fi
    for path in "$name"-*/; do
      hash=${path%/}; hash=${hash##*-}
      if [[ $hash =~ ^[0-9a-f]{16}$ ]] && oc_gone "$hash"; then oc_drop "$lock" "${path%/}" || :; fi
    done
  done
  for path in "$oc_root"/trees/*; do
    hash=${path##*/}
    if oc_gone "$hash" && ! compgen -G "$oc_root/blood/$hash" >/dev/null && ! compgen -G "$oc_root/lab/*-$hash" >/dev/null; then rm -f "$path"; fi
  done
  # A killed cleanup leaves its bin behind.
  find "$oc_root" -maxdepth 1 -name '.gone.*' -mmin +60 -exec rm -rf {} + 2>/dev/null || :
}

# oc_tidy ROOT KIND: at most every 10 minutes, in the background, holding none of the caller's locks.
oc_tidy() {
  (
    set +e
    oc_root=$1 oc_kind=$2
    exec 6>>"$oc_root/tidy.lock"
    flock -n 6 || exit 0
    [[ ! -f $oc_root/tidy.last ]] || (($(oc_idle "$oc_root/tidy.last") > 600)) || exit 0
    touch "$oc_root/tidy.last"
    oc_tidy_now
  ) </dev/null >/dev/null 2>&1 8>&- 9>&- &
}

# oc_turn ROOT: a whole compilation of the server needs up to 6.5 GB. Without a
# limit the kernel kills builds of other checkouts. The turn ends with this shell;
# close descriptor 5 for children, or a program they leave behind would keep it.
oc_turn() {
  local turns i told=
  [[ -r /proc/meminfo ]] || return 0
  turns=$(awk '/^MemTotal/ { print int($2 / 1048576 / 6) }' /proc/meminfo)
  ((turns > 0)) || turns=1
  while :; do
    for ((i = 1; i <= turns; i++)); do
      exec 5>>"$1/turn-$i.lock"
      ! flock -n 5 || return 0
    done
    exec 5>&-
    [[ -n $told ]] || { echo "All $turns compilations this machine has memory for are running, waiting for one to end" >&2; told=1; }
    sleep 2
  done
}
