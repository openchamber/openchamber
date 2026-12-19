gallery_setting() {
  local root value
  root=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P) || return
  while [[ $root != / && ! -f $root/integration/machine.py ]]; do root=$(dirname "$root"); done
  [[ $root != / ]] || return 2
  value=$(python3 -B "$root/integration/machine.py" local "$1") || return
  [[ $value == /* && $value != / && /$value/ != */../* ]] || return 2
  printf '%s\n' "$value"
}

gallery_base() {
  local base
  base=$(gallery_setting base) || return
  [[ -d $base/packages/nsh ]] || { echo 'Missing sealed NSH base' >&2; return 2; }
  if [[ ! -e base-e48fb08b ]]; then ln -s "$base" base-e48fb08b; fi
  [[ base-e48fb08b -ef $base ]] || { echo 'Unexpected gallery base' >&2; return 2; }
}

gallery_build() {
  [[ ${GALLERY_BUILD:-} =~ ^evidence/discovery/pairs-[a-zA-Z0-9]+$ ]] ||
    { echo 'Set GALLERY_BUILD to the relative folder from a verified sweep' >&2; return 2; }
  export GALLERY_BUILD
}
