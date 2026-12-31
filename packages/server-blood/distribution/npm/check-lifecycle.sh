#!/usr/bin/env bash
# Two pairs of --local-split archives, with the same layout as the public registry.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
archives=$(realpath "${1:?archive directory}")
stable=${2:?stable version}
canary=${3:?canary version}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
openssl req -new -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=registry.npmjs.org \
  -addext subjectAltName=DNS:registry.npmjs.org -keyout "$tmp/key" -out "$tmp/cert" 2>"$tmp/openssl.log"
echo '127.0.0.1 localhost registry.npmjs.org' >"$tmp/hosts"
args=(--unshare-all --uid 0 --gid 0 --cap-add CAP_NET_BIND_SERVICE --die-with-parent --clearenv
  --ro-bind /usr /usr --ro-bind /etc /etc --symlink usr/lib /lib --symlink usr/lib64 /lib64
  --symlink usr/bin /bin --proc /proc --dev /dev --tmpfs /tmp --tmpfs /run
  --ro-bind "$tmp/hosts" /etc/hosts --ro-bind "$tmp/cert" /etc/ssl/certs/ca-certificates.crt
  --bind "$tmp" /work --ro-bind "$here/check-lifecycle.mjs" /work/check-lifecycle.mjs
  --setenv HOME /work --setenv PATH /usr/bin:/usr/local/bin --setenv LANG C.UTF-8
  --setenv npm_config_cafile /work/cert --setenv npm_config_update_notifier false --chdir /work)
for version in "$stable" "$canary"; do
  for file in "$archives/openchamber-web-$version.tgz" "$archives"/openchamber-web-linux-*-"$version.tgz"; do
    args+=(--ro-bind "$file" "/work/${file##*/}")
  done
done
# A standalone Node installation can lack the system npm required by the owner.
if [[ -n ${NPM_ROOT:-} ]]; then
  args+=(--ro-bind "$NPM_ROOT" /npm --tmpfs /usr/bin --ro-bind /usr/bin /cmd --symlink /npm/bin/npm-cli.js /usr/bin/npm)
  # On hosted runners /usr/bin/node points outside /usr into the build kit.
  args+=(--ro-bind "$(realpath -e /usr/bin/node)" /usr/bin/node)
  for cmd in env sh bash tar gzip ps cat readlink mkdir chmod dirname realpath rm cp ls tr uname; do
    args+=(--symlink "/cmd/$cmd" "/usr/bin/$cmd")
  done
fi
# Fail the candidate's launcher after the exchange, then exercise a diagnostic
# before the restored server announces readiness. Keep the real integrity check.
cat >"$tmp/checksum" <<'SH'
#!/bin/sh
set -eu
/work/sha256sum "$@"
if [ -f /work/reject-version ] && [ "${OPENCHAMBER_UPDATE_OWNER:-}" = 1 ]; then
  read -r rejected </work/reject-version
  if [ "$OPENCHAMBER_VERSION" = "$rejected" ]; then
    echo "$OPENCHAMBER_VERSION" >/work/rejected
    exit 1
  fi
  echo 'Recovering the previous server' >&2
fi
SH
chmod 700 "$tmp/checksum"
args+=(--ro-bind /usr/bin/sha256sum /work/sha256sum --ro-bind "$tmp/checksum" /usr/bin/sha256sum)
legacy=()
if [[ -n ${4:-} ]]; then
  # Mount the whole reference tree so relative dependency links still resolve.
  reference=$(realpath "$4")
  package=$(realpath --relative-to="$reference" "$reference/${5:-.}")
  [[ $package != .. && $package != ../* ]]
  # npm chmods the target of its global bin link, even when it is executable.
  # Keep the supplied installation read-only and give npm a disposable inode.
  cp "$reference/$package/build/bin/cli.js" "$tmp/cli.js"
  args+=(--ro-bind "$reference" /legacy --bind "$tmp/cli.js" "/legacy/$package/build/bin/cli.js")
  legacy+=("/legacy/$package")
fi
bwrap "${args[@]}" node check-lifecycle.mjs "$stable" "$canary" "${legacy[@]}"
