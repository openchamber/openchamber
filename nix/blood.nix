{
  lib,
  stdenvNoCC,
  fetchurl,
  stdenv,
  patchelf,
  binutils,
  clang,
  lld,
  llvmPackages_21,
}:
let
  # SHA256SUMS.txt from the compiler release, in flake system names.
  targets = {
    x86_64-linux = {
      name = "linux-x86_64";
      sha256 = "9b79537d6096747979ea1d63d92a14aacd4a041ab8e1b4c6e8e74329ab421083";
    };
    aarch64-linux = {
      name = "linux-arm64";
      sha256 = "7d89c373b932ae318c022644e7101fa9a2cd792ff293e76012c19abcc5b51025";
    };
    aarch64-darwin = {
      name = "macos-arm64";
      sha256 = "f9d08c66232ecf20ac9b57653e9556fd1f21e956e72cae2ba7cf829e303e7e86";
    };
  };
  target = targets.${stdenvNoCC.hostPlatform.system};
  source = fetchurl {
    url = "https://codeload.github.com/anomalyco/blood/tar.gz/e81cbcb1b714fe58b5f7105029795fb684385674";
    sha256 = "90adacb565a097a8334c38196e44e5acce0dad83fdae1f8d8205342981e063e9";
  };
  llvm = "${lib.getLib llvmPackages_21.llvm}/lib/libLLVM.so";
in
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "blood";
  version = "0.0.29";
  src = fetchurl {
    url = "https://github.com/anomalyco/blood/releases/download/v${finalAttrs.version}/blood-${finalAttrs.version}-${target.name}.tar.gz";
    inherit (target) sha256;
  };
  nativeBuildInputs = lib.optionals stdenvNoCC.hostPlatform.isLinux [ patchelf binutils clang lld ];
  dontFixup = true;
  dontBuild = true;
  sourceRoot = ".";
  installPhase = ''
    # Keep the standard library store and migrations beside the real executable.
    compiler=$(find . -type f -name blood)
    test -x "$compiler"
    mkdir -p "$out/bin" "$out/libexec/blood"
    cd "$(dirname "$compiler")"
    cp -R blood blood-dev share std-store LICENSE THIRD-PARTY-NOTICES.md UNICODE-LICENSE.txt "$out/libexec/blood/"
    for tool in blood blood-dev; do
      ln -s "../libexec/blood/$tool" "$out/bin/$tool"
    done
    ${lib.optionalString stdenvNoCC.hostPlatform.isLinux ''
      # K2 seals the compiler digest. Changing PT_INTERP invalidates the
      # upstream seal, so build it again with the installed compiler.
      for tool in blood blood-dev; do
        patchelf --set-interpreter ${stdenv.cc.bintools.dynamicLinker} \
          --set-rpath ${stdenv.cc.libc}/lib "$out/libexec/blood/$tool"
      done
      mkdir checkout
      tar -xzf ${source} -C checkout --strip-components=1
      cd checkout
      export HOME="$TMPDIR" BLOOD_THREADS=3 BLOOD_DB="$TMPDIR/compiler-db" BLOOD_LIBLLVM=${llvm}
      chmod -R u+w "$out/libexec/blood/std-store"
      rm -r "$out/libexec/blood/std-store"
      "$out/bin/blood" build --std-store "$out/libexec/blood/std-store"
    ''}
  '';
  passthru = lib.optionalAttrs stdenvNoCC.hostPlatform.isLinux { inherit llvm; };
  doInstallCheck = true;
  installCheckPhase = ''
    export HOME="$TMPDIR"
    "$out/bin/blood" --version | grep -F 'blood ${finalAttrs.version} '
  '';
  meta.platforms = builtins.attrNames targets;
})
