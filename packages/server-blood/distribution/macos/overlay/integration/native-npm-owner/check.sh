#!/bin/bash
# Build the npm owner and exercise local releases in a disconnected VM.
# Linux uses /usr/bin/npm. macOS uses npm from its fixed locations, or a
# stand-in that only unpacks when this system has none.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd -P)
tmp=$(cd /tmp && pwd -P)/opencode
work=$(mktemp -d "$tmp/npm-check.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cc=("${BLOOD_CC:-clang}" -std=gnu11 -O2 -Wall -Wextra -Werror -I"$here/..")
"${cc[@]}" -c "$here/../../server/launch_image.c" -o "$work/channel.o"
"${cc[@]}" "$here/standin.c" "$work/channel.o" -lpthread -o "$work/standin"
mkdir "$work/run"
npm=/usr/bin/npm
if [[ $(uname -s) == Darwin ]]; then
  npm='stand-in'
  mkdir "$work/npm"
  for dir in /usr/local/bin /opt/homebrew/bin; do
    if [[ $npm == stand-in && -x $dir/node && -e $dir/npm ]]; then
      ln -s "$dir/node" "$dir/npm" "$work/npm/"
      npm=$dir/npm
    fi
  done
  if [[ $npm == stand-in ]]; then
    echo '// unused' > "$work/npm/npm-cli.js"
    ln -s npm-cli.js "$work/npm/npm"
    cat > "$work/npm/node" <<'FAKE'
#!/bin/sh
# node npm-cli.js install -g --prefix DIR ... ./package.tgz
set -eu
[ "$2 $3 $4" = 'install -g --prefix' ]
sleep 1
to=$5/lib/node_modules/@openchamber/native
mkdir -p "$to" cache
tar -xzf ./package.tgz -C "$to" --strip-components 1
FAKE
    chmod 700 "$work/npm/node"
  fi
  printf '#!/bin/bash\nexec clang %q "$@"\n' "-DOC_NPM_DIRS=\"$work/npm\"" > "$work/cc"
  chmod 700 "$work/cc"
  export BLOOD_CC=$work/cc
  cp "$here/../mac-package/launcher.sh" "$work/launcher"
  cp "$here/../darwin-channel/local.h" "$here/../darwin-process/process.h" "$here/owner/"
else
  # The Linux launcher is rendered by distribution/stage.mjs. This is its
  # integrity check and owner selection.
  cat > "$work/launcher" <<'RUN'
#!/bin/sh
set -eu
base=$(CDPATH= cd -P -- "${0%/*}/.." && pwd -P)
(cd "$base" && sha256sum --strict --quiet -c SHA256SUMS)
if [ -z "${OPENCHAMBER_UPDATE_OWNER:-}" ]; then exec "$base/libexec/npm-owner" "$base" "$@"; fi
exec "$base/libexec/server" "$@"
RUN
fi
bash "$here/build.sh" "$work"
OC_NPM_STAGE="$work" go -C "$here/../mac-deps" test -count=1 -run '^TestNpmOwner$' .
echo "npm: $npm"
echo "$(uname -sm): npm owner passed"
