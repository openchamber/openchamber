{
  lib, stdenv, callPackage, fetchurl, nodejs_24, apple-sdk_27, file, jq,
  openssl, libsodium, libgit2, icu, llvmPackages_21, src, version, bunDeps, blood, ui,
}:
let
  inputs = callPackage ./native-inputs.nix { inherit src blood; };
  # direct.sh uses Go's vendored x/sys and checks the exact toolchain.
  go = fetchurl {
    url = "https://dl.google.com/go/go1.27.0.darwin-arm64.tar.gz";
    sha256 = "90493b3bbd5e10f91d12153198bf1994fd756399b4fec93b49b0c6e2acdeeb3e";
  };
  # The standalone Core must have a thin Node with only system load commands.
  node = fetchurl {
    url = "https://nodejs.org/dist/v24.24.0/node-v24.24.0-darwin-arm64.tar.xz";
    sha256 = "b44dda7ea8b483f634fc68905757ce3f75f20a52467d748a12dfc364eb605960";
  };
  # mac-deps reads the release from the resolved prefix basename, and
  # follows the Mach-O load commands to copy and rebase the entire closure.
  prefix = name: pkg: ''
    dir="$PWD/prefix/${name}/${pkg.version}"
    mkdir -p "$dir"
    ln -s "$dir" "prefix/opt/${name}"
    ln -s ${lib.getLib pkg}/lib "$dir/lib"
    cp -RL ${lib.getDev pkg}/include "$dir/include"
  '';
in
stdenv.mkDerivation {
  pname = "openchamber-native";
  inherit version src;
  nativeBuildInputs = [ inputs.bun nodejs_24 blood file jq ];
  buildInputs = [ apple-sdk_27 ];
  OPENCHAMBER_OPENCODE_SERVER_OFFLINE = "1";
  OPENCHAMBER_OPENCODE_SERVER_CACHE = inputs.coreCache;
  BLOOD_LIBLLVM = "${lib.getLib llvmPackages_21.llvm}/lib/libLLVM.dylib";
  OC_MAC_DRY_RUN = "1";
  OC_MAC_ARCH = "arm64";
  OC_NIX_MAC_CC = "${stdenv.cc}/bin/clang";
  OC_NIX_SDK_VERSION = apple-sdk_27.version;
  buildPhase = ''
    mac=packages/server-blood/distribution/macos
    deps="$mac/overlay/integration/mac-deps"
    export HOME="$TMPDIR" COPYFILE_DISABLE=1 LC_ALL=C
    tar -xzf ${go}
    export PATH="$PWD/go/bin:$PATH:/usr/bin:/bin"
    export GOENV=off GOWORK=off GOPROXY=off GOSUMDB=off GOTOOLCHAIN=local GOTELEMETRY=off
    cp -R ${bunDeps}/. .
    cp -R ${ui}/{dist,ui-dist.sha256} .
    cp -R ${ui}/sdk packages/sdk/dist
    mkdir -p data prefix/opt
    cp -R ${inputs.voice}/espeak-ng-data data/
    chmod -R u+w .
    (cd data && find espeak-ng-data -type f -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS)
    ${prefix "openssl@3" openssl}
    ${prefix "libsodium" libsodium}
    ${prefix "libgit2" libgit2}
    ${prefix "icu4c@${lib.versions.major icu.version}" icu}
    go -C "$deps" run . libraries "$PWD/kit" --brew "$PWD/prefix" \
      --archives ${inputs.voice}/archives --voice ${inputs.voice} --target-bun ${inputs.bun}/bin/bun \
      --install-name-tool "$(command -v install_name_tool)"
    mkdir kit/blood
    cp -R ${inputs.packages} kit/blood/pkgs
    bun packages/electron/scripts/prepare-opencode-server.mjs
    mv packages/electron/resources/opencode-server kit/core
    tar -xJf ${node} --strip-components=2 -C kit/core node-v24.24.0-darwin-arm64/bin/node
    chmod -R u+w kit
    (cd kit/core && find . -type f -printf '%P\0' | sort -z | xargs -0 sha256sum) > kit/manifest
    mv kit/manifest kit/core/SHA256SUMS
    bash "$mac/direct.sh" arm64 "$PWD/kit" "$(sha256sum <kit/native.json | cut -d' ' -f1)" \
      "$PWD/kit/core" "$(sha256sum <kit/core/SHA256SUMS | cut -d' ' -f1)" "$PWD" "$PWD/direct.tar.gz"
  '';
  installPhase = ''
    mkdir "$out"
    tar -xzf direct.tar.gz -C "$out"
    (cd "$out" && node "$OLDPWD/$mac/direct.mjs" verify)
    "$out/bin/openchamber" --version | grep -Fx '${version}'
  '';
  dontFixup = true;
  passthru = { inherit bunDeps ui; };
}
