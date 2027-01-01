#!/usr/bin/env bash
set -euo pipefail
umask 077
arch=${TARGET#*-}
kit=$RUNNER_TEMP/desktop-sdk
out=$RUNNER_TEMP/desktop-input
mkdir "$out"
export GOENV=off GOWORK=off GOPROXY=off GOSUMDB=off GOTOOLCHAIN=local GOTELEMETRY=off
export GOMODCACHE="$kit/gomod" BLOOD_CACHE_DIR="$RUNNER_TEMP/blood-cache"
[[ $(blood --version) == 'blood 0.0.29 '* && $(go env GOVERSION) == go1.27.0 && $(bun --version) == 1.4.5 ]]
[[ $(tar --version) == 'tar (GNU tar)'* ]]
git rev-parse HEAD > "$out/source"
node -p 'require("./package.json").version' > "$out/version"
test "$(<"$out/version")" = "$(node -p 'require("./packages/electron/package.json").version')"
if [[ $TARGET == darwin-* ]]; then
  if [[ $OC_MAC_DRY_RUN != 1 ]]; then
    [[ $OC_MAC_TEAM_ID =~ ^[A-Z0-9]{10}$ ]]
    identity=$(security find-identity -v -p codesigning "$RUNNER_TEMP/direct.keychain-db" |
      awk -v team="($OC_MAC_TEAM_ID)" '/"Developer ID Application: / && index($0, team) { print $2 }')
    [[ $identity =~ ^[A-F0-9]{40}$ ]]
    export OC_MAC_IDENTITY=$identity
  fi
  test ! -e data
  cp -R "$kit/data" data
  bash packages/server-blood/distribution/macos/direct.sh "$arch" "$kit" "$NATIVE_SHA256" \
    "$kit/core" "$CORE_SHA256" "$PWD" "$out/direct.tar.gz"
else
  win=$PWD/packages/server-blood/distribution/windows
  work=$RUNNER_TEMP/windows-build
  mkdir -p "$work/packages" "$BLOOD_CACHE_DIR/v1"
  export LD_LIBRARY_PATH="$kit/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
  "$kit/bin/rust-lld" -flavor link --version
  # Existing x64 kits contain the frozen link directory and checks.zip.
  if [[ $arch == arm64 || -n ${OC_WINDOWS_X64_KIT_SHA256:-} ]]; then
    bash "$win/sdk.sh" "$arch" "$kit/windows" "$kit/reference.zip" "$kit/link" "$kit/checks.zip"
    checks_var=OC_WINDOWS_${arch^^}_KIT_SHA256
    echo "${!checks_var}  $kit/checks.zip" | sha256sum --strict -c -
  else
    bash "$win/check-kit.sh" "$arch" "$kit/link" "$kit/checks.zip"
  fi
  # The linker reads an absolute path, which belongs to this runner.
  test -x "$kit/bin/rust-lld"
  printf '%s\n' "$kit/bin/rust-lld" > "$kit/link/rust-lld.path"
  cp -R "$kit/blood/pkgs" "$BLOOD_CACHE_DIR/v1/"
  bash packages/server-blood/distribution/awslc.sh "$BLOOD_CACHE_DIR/v1/pkgs" "windows-$arch"
  # The distribution stage accepts only standalone sources in its package tree.
  cp -R packages/server-blood "$work/packages/"
  bash "$win/prepare.sh" "$work/packages/server-blood" "$PWD" "$BLOOD_CACHE_DIR/v1/pkgs" \
    "$kit/blood/std" "$work/stage"
  bash "$win/link.sh" "$work/stage" "$kit/link" "$arch" "$work/bin"
  if [[ ${RELEASE_CHECKS:-false} == true ]]; then
    llvm-readobj-18 --coff-imports "$work/bin/server.exe" > "$out/server.imports"
  fi
  (
    cd packages/server-blood/integration/cli-native-session
    GOOS=windows GOARCH=${arch/x64/amd64} CGO_ENABLED=0 \
      go build -mod=readonly -trimpath -buildvcs=false -o "$work/bin/openchamber.exe" .
  )
  node "$win/direct.mjs" "$arch" "$kit/checks.zip" "$PWD" "$work/bin" "$kit/core" \
    "$CORE_SHA256" "$out/direct.tar.gz" "$work/bin/openchamber.exe"
  if [[ ${OC_WINDOWS_CLI_SMOKE:-0} == 1 ]]; then
    (
      cd "$out"
      version=$(<version)
      node "$win/../npm/pack.mjs" "$version" direct.tar.gz --local "$(<source)" "$TARGET"
      mv "openchamber-web-$version.tgz" current.tgz
      # The previous private npm archive, when present, is pinned by the SDK digest.
      if [[ -f $kit/previous.tgz ]]; then cp "$kit/previous.tgz" previous.tgz; fi
      sha256sum ./*.tgz > npm.sha256
    )
  fi
fi
sha256sum "$out/direct.tar.gz" | cut -d' ' -f1 > "$out/sha256"
echo "sha256=$(<"$out/sha256")" >> "$GITHUB_OUTPUT"
