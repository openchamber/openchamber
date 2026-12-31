# Source in a single Linux build owner, never in the caller's interactive shell.
oc_cleanup() {
  local status=$?
  trap - EXIT
  if (( status && $# == 2 )) && [[ -d $1 && ! -L $1 && $(stat -c '%d:%i' "$1") == "$2" ]]; then
    rmdir -- "$1" 2>/dev/null || :
  fi
  if [[ ! -d $oc_root || -L $oc_root || $(stat -c '%d:%i' "$oc_root") != "$oc_id" ]]; then
    echo "Scratch path changed, refusing cleanup: $oc_root" >&2
    exit 1
  fi
  rm -rf --one-file-system -- "$oc_root" || exit 1
  exit "$status"
}

oc_scratch() {
  [[ $1 =~ ^[a-z-]+$ && ${2:-} =~ ^[a-z]*$ && -z ${oc_root+x} ]] || return 2
  local free
  free=$(df -B1 --output=avail /tmp/opencode | tail -1)
  if (( free < 12*1024*1024*1024 )); then
    echo 'Linux staging needs 12 GiB free under /tmp/opencode' >&2
    return 1
  fi
  if [[ -n ${2:-} ]]; then
    # A fixed name. mkdir fails if another build already owns it.
    oc_root=/tmp/opencode/$1.$2
    mkdir -m 700 "$oc_root" || return 1
  else
    oc_root=$(mktemp -d "/tmp/opencode/$1.XXXXXXXX")
  fi
  oc_id=$(stat -c '%d:%i' "$oc_root")
  readonly oc_root oc_id
  trap oc_cleanup EXIT
  trap 'exit 129' HUP
  trap 'exit 130' INT
  trap 'exit 143' TERM
}

oc_finish() {
  case ${1:-} in
    --keep)
      [[ $# == 1 ]] || return 2
      printf '%s\n' "$oc_root"
      trap - EXIT
      ;;
    --run)
      shift
      [[ $# -gt 0 ]] || return 2
      OC_STAGE="$oc_root" "$@"
      ;;
    *) echo 'Pass --run COMMAND [ARGS...] or --keep' >&2; return 2 ;;
  esac
}
