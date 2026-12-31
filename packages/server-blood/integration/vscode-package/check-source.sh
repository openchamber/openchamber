#!/usr/bin/env bash
# Build from read-only sources and the local Bun cache. No server or patches.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../../../.."
stage=$(mktemp -d "${TMPDIR:-/tmp}/vscode-package.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
mkdir "$stage"/{tools,home,repo,cache}
cache=${BUN_INSTALL_CACHE_DIR:-$HOME/.bun/install/cache}
find "$cache" -mindepth 1 -maxdepth 1 ! -name .tmp -printf '/inputs/%f\0' |
  xargs -0 -r ln -s -t "$stage/cache" --
for tool in node npm sh dirname; do
  ln -s "/usr/bin/$tool" "$stage/tools/$tool"
done
ln -s /bin/bun "$stage/tools/bun"
mounts=()
for entry in package.json bun.lock bunfig.toml postcss.config.js .gitignore bun-patches packages/*/package.json packages/sdk/examples/*/package.json \
  packages/{ui,sdk,account-core}/{src,tsconfig*.json} packages/ui/browser/vite-locale-slices.ts packages/vscode/{*,.vscodeignore} \
  packages/host-shared/lib packages/server-blood/integration/vscode-package; do
  case "$entry" in
    packages/vscode/dist|packages/vscode/node_modules|*.vsix) continue ;;
    packages/web/package.json|packages/electron/package.json) continue ;;
  esac
  if [[ ! -e $entry ]]; then
    printf 'VS Code packaging needs %s, but it is missing\n' "$entry" >&2
    exit 1
  fi
  mounts+=(--ro-bind "$PWD/$entry" "/repo/$entry")
done
bwrap --unshare-all --die-with-parent --new-session --clearenv \
  --ro-bind /usr /usr --symlink usr/lib /lib --symlink usr/lib64 /lib64 \
  --ro-bind "$(command -v bun)" /bin/bun --symlink /usr/bin/sh /bin/sh \
  --dev /dev --proc /proc --tmpfs /tmp \
  --bind "$stage" /stage --bind "$stage/repo" /repo "${mounts[@]}" \
  --ro-bind "$cache" /inputs --setenv BUN_INSTALL_CACHE_DIR /stage/cache \
  --setenv HOME /stage/home --setenv PATH /stage/tools --setenv RAYON_NUM_THREADS 2 \
  --setenv GOMAXPROCS 2 --setenv NODE_OPTIONS --max-old-space-size=6144 \
  --chdir /repo /bin/sh -ec '
    bun --no-env-file install --frozen-lockfile --ignore-scripts --offline --backend copyfile
    test ! -e packages/web
    node node_modules/.bin/tsc -p packages/account-core/tsconfig.build.json
    node node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json
    cd packages/vscode
    node node_modules/.bin/tsc -p tsconfig.json --noEmit
    cd ../server-blood
    node integration/vscode-package/pack.mjs /stage
  '
if [[ -n ${OC_VSIX_OUTPUT:-} ]]; then
  (set -o noclobber; cat "$stage/openchamber.vsix" > "$OC_VSIX_OUTPUT")
fi
