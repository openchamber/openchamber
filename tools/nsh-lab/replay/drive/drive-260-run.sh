#!/usr/bin/env bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd -P)
setting() {
  local value
  value=$(python3 -B "$here/../../integration/machine.py" local "$1") || return
  [[ $value == /* && $value != / && /$value/ != */../* ]] || return 2
  printf '%s\n' "$value"
}
lab=$(setting root)
base=$(setting base)/packages/web
deps=$(setting deps)
chrome=$(setting chrome)
drive=$(setting drive)
replay="$lab/replay"
[[ -x "$chrome" && -x "$drive" && -f "$replay/web-files.sha256" ]]
stage="$lab/replay/${1:?fresh output name}"
[[ $1 =~ ^[a-zA-Z0-9_-]+$ ]]
scenario="${2:-plain}"
[[ "$scenario" == plain || "$scenario" == paragraphs ]]
mkdir "$stage"
output=$stage
stage=$(mktemp -d "$output/runtime-XXXXXXXX")
trap 'find "$stage" -type d -exec chmod u+w {} +; rm -rf -- "$stage"' EXIT
cp "$here/drive-260-proof.cjs" "$stage/"
printf '%s\n' "module.exports=()=>process.env.DRIVE_CHROME;" >"$stage/machine.cjs"
mkdir "$stage/server" "$output/evidence"
cp -a "$base/server/." "$stage/server/"
chmod u+rwx "$stage/server"
mkdir -p "$stage/server/built-in-extensions"
sed '/^const {serve}/d; /^const seed=/d; /^async function proof(/,$d
/^[[:space:]]*if(msg.id)pending.get/i\
      if (["Network.requestWillBeSent","Network.responseReceived","Network.dataReceived"].includes(msg.method)) fs.appendFileSync(path.join(scratch,"cdp-network.jsonl"),JSON.stringify({at:Date.now(),method:msg.method,id:msg.params.requestId,url:msg.params.request?.url,status:msg.params.response?.status,length:msg.params.dataLength})+"\\n");
' "$replay/browser.cjs" > "$stage/browser.cjs"
printf '\nmodule.exports={browser};\n' >> "$stage/browser.cjs"
printf '%s  %s\n' \
  ec9508cf530fc83a9b438eac6e2ce150f8684b557a52c94fa5ee535b4baf26b7 \
  "$drive" | sha256sum -c
timeout --signal=TERM --kill-after=10 200 bwrap \
  --unshare-all --die-with-parent --new-session \
  --ro-bind /usr /usr --symlink usr/bin /bin --symlink usr/lib /lib --symlink usr/lib64 /lib64 \
  --ro-bind "$(dirname "$chrome")" /chrome \
  --proc /proc --dev /dev --tmpfs /tmp \
  --bind "$stage" /sandbox --bind "$output/evidence" /sandbox/evidence \
  --ro-bind "$drive" /sandbox/bin/opencode --ro-bind "$replay/sealed/web" /replay/sealed/web \
  --ro-bind "$replay/web-files.sha256" /replay/web-files.sha256 \
  --ro-bind "$stage/server" /app/packages/web/server \
  --ro-bind "$deps/packages/web/server/built-in-extensions" /app/packages/web/server/built-in-extensions \
  --ro-bind "$base/scripts" /app/packages/web/scripts \
  --ro-bind "$base/package.json" /app/packages/web/package.json \
  --ro-bind "$deps/node_modules" /app/node_modules \
  --ro-bind "$deps/packages/web/node_modules" /app/packages/web/node_modules \
  --ro-bind "$deps/packages/account-core/dist" /app/packages/account-core/dist \
  --ro-bind "$deps/packages/account-core/package.json" /app/packages/account-core/package.json \
  --ro-bind "$deps/packages/sdk/dist" /app/packages/sdk/dist \
  --ro-bind "$deps/packages/sdk/package.json" /app/packages/sdk/package.json \
  --clearenv --setenv HOME /sandbox --setenv PATH /usr/bin --setenv TMPDIR /tmp \
  --setenv NSH_DRIVE_CASE "$scenario" --setenv DRIVE_CHROME "/chrome/${chrome##*/}" \
  --chdir /sandbox /usr/bin/node /sandbox/drive-260-proof.cjs
