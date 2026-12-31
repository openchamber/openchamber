#!/usr/bin/env bash
set -euo pipefail
umask 022

mode=$1
port=$2
scope=$3
service=$4
source=$5
revision=$6
manager=$7
export PATH="$PATH:$HOME/.local/bin:$HOME/.bun/bin"

fail() { printf '%s\n' "$*" >&2; exit 1; }

[ "$(uname -s)" = Linux ] || fail 'Remote deployment requires Linux'
case "$(uname -m)" in
  x86_64) arch=x64; machine=62 ;;
  aarch64|arm64) arch=arm64; machine=183 ;;
  *) fail "Unsupported architecture: $(uname -m)" ;;
esac
printf 'Remote platform: %s %s\n' "$(uname -s)" "$(uname -m)"

if [ "$scope" = user ]; then
  systemctl_cmd=(systemctl --user)
else
  systemctl_cmd=(systemctl)
fi
if [ -z "$service" ] && command -v systemctl >/dev/null; then
  for candidate_scope in user system; do
    systemctl_cmd=(systemctl)
    if [ "$candidate_scope" = user ]; then systemctl_cmd+=(--user); fi
    if [ "$("${systemctl_cmd[@]}" show -p LoadState --value openchamber.service 2>/dev/null)" = loaded ]; then
      service=openchamber.service
      scope=$candidate_scope
      break
    fi
  done
elif [ -n "$service" ]; then
  [ "$("${systemctl_cmd[@]}" show -p LoadState --value "$service")" = loaded ] ||
    fail "Cannot load $scope service $service"
fi

bun_root=
npm_root=
if command -v bun >/dev/null; then bun_root=$(bun pm ls -g | sed -n '1s/ node_modules (.*$//p'); fi
if command -v npm >/dev/null; then npm_root=$(npm root -g); fi
bun_package="${bun_root:+$bun_root/node_modules/@openchamber/web}"
npm_package="${npm_root:+$npm_root/@openchamber/web}"
if [ -z "$manager" ]; then
  cli=$(command -v openchamber || true)
  selected=$(readlink -f "$cli" 2>/dev/null || true)
  if [ -n "$service" ]; then
    # The service's explicit package or global shim wins over the SSH PATH.
    start=$("${systemctl_cmd[@]}" show -p ExecStart --value "$service")
    if [ -n "$bun_package" ] && [[ "$start" == *"$bun_package/"* || "$start" == *"$(bun pm bin -g)/openchamber"* ]]; then
      selected="$bun_package/"
    elif [ -n "$npm_package" ] && [[ "$start" == *"$npm_package/"* || "$start" == *"$(npm prefix -g)/bin/openchamber"* ]]; then
      selected="$npm_package/"
    fi
  fi
  case "$selected" in
    "$bun_package"/*|"$bun_package"-linux-*/*) manager=bun ;;
    "$npm_package"/*|"$npm_package"-linux-*/*) manager=npm ;;
    *) fail 'Cannot identify the global OpenChamber command; set packageManager for this target' ;;
  esac
fi
if [ "$manager" = bun ]; then
  package_dir=$bun_package
  install=(bun add --global)
else
  package_dir=$npm_package
  install=(npm install --global)
fi
[ -n "$package_dir" ] && [ -f "$package_dir/package.json" ] ||
  fail "No existing global @openchamber/web install for $manager"

restart=("${systemctl_cmd[@]}" restart "$service")
listeners=(ss -H -ltnp)
if [ -n "$service" ] && [ "$scope" = system ] && [ "$EUID" -ne 0 ]; then
  sudo -n true || fail 'System service deployment requires non-interactive sudo'
  restart=(sudo -n "${restart[@]}")
  listeners=(sudo -n "${listeners[@]}")
  if [ "$manager" = npm ] && [ ! -w "$(dirname "$package_dir")" ]; then
    install=(sudo -n "$(command -v npm)" install --global --prefix "$(npm prefix -g)")
  fi
fi
printf 'Global package: %s (%s)\n' "$package_dir" "$manager"

cache="${XDG_CACHE_HOME:-$HOME/.cache}/openchamber/oc-dev"
mkdir -p "$cache"
exec 9>"$cache/install.lock"
flock -n 9 || fail 'Another oc-dev install is running on this host'

if [ "$mode" = source ]; then
  # Keep the tarball available to subsequent Bun global operations.
  stage=$(mktemp -d "$cache/incoming.XXXXXX")
  trap 'rm -rf "$stage"' EXIT
  incoming="$stage/archive.tgz"
  cat > "$incoming"
  [ "$(sha256sum < "$incoming" | cut -d' ' -f1)" = "$8" ] || fail 'Archive SHA256 mismatch'
  tar --no-same-owner -xzf "$incoming" -C "$stage"
  component="$stage/package/node_modules/@openchamber/web-linux-$arch"
  version=$(node -e '
    const [file, revision, arch] = process.argv.slice(1);
    const p = require(file);
    if (p.name !== "@openchamber/web" || p.ocDevRevision !== revision ||
        process.arch !== arch || !p.bundledDependencies?.includes(`@openchamber/web-linux-${arch}`)) process.exit(1);
    console.log(p.version);
  ' "$stage/package/package.json" "$revision" "$arch") ||
    fail "Archive does not match $revision on linux-$arch. Supply --archive with the target packages directory."
  (
    node "$stage/package/select.mjs"
    cd "$component"
    sha256sum --strict --quiet -c SHA256SUMS
    for binary in bin/openchamber libexec/server; do
      [ "$(od -An -tu2 -j18 -N2 "$binary" | tr -d ' ')" = "$machine" ] || fail "Wrong architecture: $binary"
    done
    [ "$(bin/openchamber --version)" = "$version" ] || fail 'Native CLI version mismatch'
  )
  archive="$cache/$revision-$8.tgz"
  mv -f "$incoming" "$archive"
  source=$archive
fi
"${install[@]}" "$source"

export PACKAGE_MANIFEST="$package_dir/package.json"
if [ "$mode" = source ]; then
  [ "$(node -p 'require(process.env.PACKAGE_MANIFEST).ocDevRevision')" = "$revision" ] ||
    fail 'The installed package does not match the requested source revision'
fi
if [ "$manager" = bun ] && { [ "$mode" = source ] || [ -f "$package_dir/select.mjs" ]; }; then
  node "$package_dir/select.mjs"
  link="$(bun pm bin -g)/openchamber"
  if [ ! -e "$link" ]; then ln -s "$package_dir/bin/openchamber.exe" "$link"; fi
  [ "$link" -ef "$package_dir/bin/openchamber.exe" ] || fail "Unexpected global command: $link"
fi
installed_version=$(node -p 'require(process.env.PACKAGE_MANIFEST).version')
printf 'Installed OpenChamber %s\n' "$installed_version"

if [ -z "$service" ]; then
  url="http://127.0.0.1:$port/health"
  if curl -fsS --max-time 2 "$url" >/dev/null 2>&1; then
    printf 'The existing launcher is responding at %s; it may still be running the previous build.\n' "$url"
  fi
  printf 'No systemd service found. Restart with the existing launcher to verify the new build at %s.\n' "$url"
  exit 0
fi

"${restart[@]}"
group=$("${systemctl_cmd[@]}" show -p ControlGroup --value "$service")
expected_package=$(readlink -f "$package_dir")
if [ -x "$package_dir/bin/openchamber.exe" ]; then
  expected_package=$(dirname "$(dirname "$(readlink -f "$package_dir/bin/openchamber.exe")")")
fi

running_installed_package() {
  local listener pid argument
  [ -n "$group" ] || return 1
  while read -r listener; do
    pid=${listener#*pid=}
    pid=${pid%%,*}
    [ -r "/proc/$pid/cmdline" ] || continue
    grep -Fq ":$group" "/proc/$pid/cgroup" || continue
    if [[ "$(readlink -f "/proc/$pid/exe")" == "$expected_package/"* ]]; then return 0; fi
    while IFS= read -r -d '' argument; do
      if [[ "$argument" == /* && "$(readlink -f "$argument")" == "$expected_package/"* ]]; then
        return 0
      fi
    done < "/proc/$pid/cmdline"
  done < <("${listeners[@]}" "sport = :$port" | grep -o 'pid=[0-9]*,')
  return 1
}

for ((attempt = 0; attempt < 60; attempt++)); do
  if running_installed_package && curl -fsS --max-time 2 "http://127.0.0.1:$port/health" 2>/dev/null |
    EXPECTED_VERSION="$installed_version" node -e 'try { const h = JSON.parse(require("fs").readFileSync(0,"utf8")); if (h.status !== "ok" || !h.isOpenCodeReady || h.openchamberVersion !== process.env.EXPECTED_VERSION) process.exit(1); console.log(`Healthy: OpenChamber ${h.openchamberVersion}`); } catch { process.exit(1); }'; then
    "${systemctl_cmd[@]}" is-active "$service"
    exit 0
  fi
  sleep 1
done
fail "$service did not become healthy on port $port"
