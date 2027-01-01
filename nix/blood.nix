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
      sha256 = "634709a5df3dcea0b6922ad6d48c426cfe92987f1457c4a13e678ab4915cf1ab";
    };
    aarch64-linux = {
      name = "linux-arm64";
      sha256 = "db755c912a1de54152ba1cb7bebcc0cf7266356416df4f29e650df3bae96a387";
    };
    aarch64-darwin = {
      name = "macos-arm64";
      sha256 = "302e8fa1c7cdf15822870f8c4577eb7fd1f4796f06beedba6f545f2ac55007ed";
    };
  };
  target = targets.${stdenvNoCC.hostPlatform.system};
  source = fetchurl {
    url = "https://codeload.github.com/anomalyco/blood/tar.gz/c28f09053cb2fdabfd3bd6ee6aa8222ad3614309";
    sha256 = "39f95ef60700209a4df1aeeafbdec9ff245df5aa92a552646ff920bee9222ed2";
  };
  llvm = "${lib.getLib llvmPackages_21.llvm}/lib/libLLVM.so";
in
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "blood";
  version = "0.0.30";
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
