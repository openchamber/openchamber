#!/usr/bin/env bash
# pair.sh WORK ARCHIVE CANARY: private Stable and Canary npm packages from one server build, installed offline and imported.
# ARCHIVE is direct.tar.gz from distribution/build.sh of the same version as package.json. CANARY is a version such as 2.12.2-canary.20270101.1.
# Needs modules.sh. The result is WORK/pair with two pairs of archives and the installations stable/ and canary/.
set -euo pipefail
umask 022
work=$(cd "${1:?work directory}" && pwd -P); archive=$(realpath -e "${2:?direct.tar.gz}"); canary=${3:?canary version}
out=$work/pair; tree=$work/tree; npm=$tree/packages/server-blood/distribution/npm
stable=$(/usr/bin/node -p "require('$tree/package.json').version")
export PATH="$HOME/.local/opt/bun-1.4.5:/usr/local/go/bin:$PATH"
npm_cli=${NPM:-$(command -v npm || echo /opt/node24/bin/npm)}
cache=${GOCACHE:-$HOME/.cache/go-build}
rm -rf "$out"; mkdir -p "$out"/{canary-in,cli-src/packages/server-blood,tmp}; mkdir -m 700 "$out/cli"
export HOME=$work/home TMPDIR=$out/tmp GOCACHE=$cache

# Canary is the same build. Only the version in the launcher and in the CLI differs.
tar -xzf "$archive" -C "$out/canary-in"
[[ $("$out/canary-in/bin/openchamber" --version) == "$stable" ]] || { echo "The archive is not $stable" >&2; exit 1; }
cp -r "$tree/packages/server-blood/integration" "$out/cli-src/packages/server-blood/"
jq --arg v "$canary" '.version=$v' "$tree/package.json" > "$out/cli-src/package.json"
bash "$out/cli-src/packages/server-blood/integration/cli-native-package/build.sh" "$out/cli"
(
  cd "$out/canary-in"
  sed -i "s/\${OPENCHAMBER_VERSION:-$stable}/\${OPENCHAMBER_VERSION:-$canary}/" bin/openchamber-server
  for file in bin/openchamber bin/openchamber-native; do cp --remove-destination "$out/cli/openchamber-native" $file; done
  cp --remove-destination "$out/cli/oc-cli-commands" libexec/oc-cli-commands
  for file in bin/openchamber bin/openchamber-native bin/openchamber-server libexec/oc-cli-commands; do
    chmod 755 $file
    sed -i -E "s#^[0-9a-f]{64}  $file\$#$(sha256sum < $file | cut -c1-64)  $file#" SHA256SUMS
  done
  sha256sum --strict --quiet -c SHA256SUMS
  tar --sort=name --mtime=@0 --owner=0 --group=0 --mode=u+rwX,go+rX,go-w -cf - . | gzip -n1 > "$out/canary.tar.gz"
)
rm -rf "$out"/{canary-in,cli,cli-src}
cd "$out"
/usr/bin/node "$npm/pack.mjs" "$stable" "$archive" --local-split "$(<"$work/revision")" linux-x64 "$work/openchamber.node"
/usr/bin/node "$npm/pack.mjs" "$canary" "$out/canary.tar.gz" --local-split "$(<"$work/revision")" linux-x64 "$work/openchamber.node"
rm canary.tar.gz; sha256sum ./*.tgz | tee SHA256SUMS
name=stable
for version in "$stable" "$canary"; do
  mkdir "$out/$name"; cd "$out/$name"
  echo '{"private":true,"type":"module","allowScripts":{"@openchamber/web":true}}' > package.json
  npm_config_cache=$out/tmp/npm npm_config_offline=true npm_config_audit=false npm_config_fund=false npm_config_update_notifier=false \
    "$npm_cli" install "$out/openchamber-web-$version.tgz" "$out/openchamber-web-linux-x64-$version.tgz" > "../install-$name.log" 2>&1 || { tail -20 "../install-$name.log"; exit 1; }
  [[ $(node_modules/.bin/openchamber --version) == "$version" ]]
  ln -s "$(realpath "$tree/packages/ui/node_modules/vitest")" node_modules/vitest
  /usr/bin/node "$npm/check-inventory.mjs" "$PWD"
  for check in check-exports check-named-exports check-account-routes; do /usr/bin/node --input-type=module - "$tree" < "$npm/$check.mjs"; done
  echo "$name $version installed and imported"
  name=canary
done
rm -rf "$out/tmp"
