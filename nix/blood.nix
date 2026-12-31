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
      sha256 = "22bc7b4896607dfc0d69dab91db54416b94367b81646e77d12054f682866ec9a";
    };
    aarch64-linux = {
      name = "linux-arm64";
      sha256 = "d91624e00ac7560d213b17b6e0e44bd147710971a15a4fbd6985bf6efb506d7e";
    };
    aarch64-darwin = {
      name = "macos-arm64";
      sha256 = "f211878a859e2c230a952092a10b07979783afc18d68ab321f4ea927c3e34355";
    };
  };
  target = targets.${stdenvNoCC.hostPlatform.system};
  source = fetchurl {
    url = "https://codeload.github.com/anomalyco/blood/tar.gz/f3fc22cb0beab5bef698feaf274a7d472deb61af";
    sha256 = "c60354962c04f70e8a442c07977edf244d5383e2d626469df023f9e4fc55b4f9";
  };
  llvm = "${lib.getLib llvmPackages_21.llvm}/lib/libLLVM.so";
in
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "blood";
  version = "0.0.23";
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
