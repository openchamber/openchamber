# The offline kit exposes blood/pkgs. Blood reads the same graph in all modes.
oc_blood_inputs() {
  local server=$1 compiler=$2 version
  version=$("$compiler" --version)
  case "$version" in
    'blood 0.0.29 '*) blood_lock=$server/package.lock; blood_cache=blood/v1/pkgs ;;
    *) echo "Unsupported offline Blood toolchain: $version" >&2; return 1 ;;
  esac
  [[ -s $blood_lock ]] || { echo "Missing Blood lockfile: $blood_lock" >&2; return 1; }
  receipts=$(realpath "${OC_BLOOD_PACKAGES:-${XDG_CACHE_HOME:-$HOME/.cache}/$blood_cache}")
}
