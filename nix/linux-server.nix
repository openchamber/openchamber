{
  lib, stdenv, callPackage, nodejs_24, clang, go, jq, bash, coreutils,
  openssl, libsodium, libgit2, icu, sqlite, patchelf, autoPatchelfHook,
  src, version, bunDeps, blood, ui,
}:
let
  inputs = callPackage ./native-inputs.nix { inherit src blood; };
  libraries = [ openssl libsodium libgit2 icu sqlite stdenv.cc.cc.lib ];
  # Blood clears the compiler environment. Pass the development paths to
  # the release compiler explicitly rather than relying on NIX_CFLAGS_COMPILE.
  flags = lib.concatMapStringsSep " " (p:
    "-isystem ${lib.getDev p}/include -L${lib.getLib p}/lib -Wl,-rpath,${lib.getLib p}/lib"
  ) libraries;
  core = stdenv.mkDerivation {
    pname = "openchamber-core";
    inherit version src;
    nativeBuildInputs = [ inputs.bun nodejs_24 autoPatchelfHook ];
    buildInputs = [ stdenv.cc.cc.lib ];
    OPENCHAMBER_OPENCODE_SERVER_OFFLINE = "1";
    OPENCHAMBER_OPENCODE_SERVER_CACHE = inputs.coreCache;
    buildPhase = ''
      export HOME="$TMPDIR"
      cp -a ${bunDeps}/. .
      chmod -R u+w .
      bun packages/electron/scripts/prepare-opencode-server.mjs
    '';
    installPhase = ''
      # The offline cache contains read-only package directories. Moving
      # across filesystems would try to unlink their contents.
      cp -R packages/electron/resources/opencode-server "$out"
      chmod -R u+w "$out"
    '';
    dontStrip = true;
  };
in stdenv.mkDerivation {
  pname = "openchamber-native";
  inherit version src;
  nativeBuildInputs = [ inputs.bun nodejs_24 blood clang go jq patchelf ];
  buildInputs = libraries;
  OC_BLOOD_PACKAGES = inputs.packages;
  OC_VOICE_SDK = inputs.voice;
  OC_TRANSCRIBE_SDK = lib.optionalString stdenv.hostPlatform.isx86_64 "${inputs.transcribe}";
  OC_OPENSSL_INCLUDE = "${lib.getDev openssl}/include";
  NIX_LDFLAGS = "-rpath ${lib.getLib openssl}/lib";
  BLOOD_THREADS = "3";
  BLOOD_LIBLLVM = blood.llvm;
  GOMAXPROCS = "3";
  OC_NIX_LOADER = stdenv.cc.bintools.dynamicLinker;
  OC_NIX_NODE = "${nodejs_24}/bin/node";
  OC_NIX_LIB = "${stdenv.cc.cc.lib}/lib";
  OC_NIX_SHELL = "${bash}/bin/bash";
  OC_NIX_SHA256SUM = "${coreutils}/bin/sha256sum";
  OC_NIX_FLAGS = flags;
  OC_NIX_WORKFLOW_CC = "${clang}/bin/clang";
  preBuild = ''
    cd packages/server-blood
    # The Nix SDK builds the phonemizers from pinned source with the store
    # toolchain. The Ubuntu binary pins only apply to the release toolchain.
    (cd "$OC_VOICE_SDK" && sha256sum lib/{liboc_espeak,liboc_piper,libonnxruntime,libsherpa-onnx-c-api}.so) > voice-libs
    ${lib.optionalString stdenv.hostPlatform.isx86_64 ''
      # Only the two locally compiled images differ from the Ubuntu SDK.
      grep -vE '  lib/liboc_(espeak|piper)\.so$' distribution/voice.sha256 > upstream
      (cd "$OC_VOICE_SDK" && sha256sum --strict -c -) < upstream
    ''}
    grep '  include/' distribution/voice.sha256 > headers
    export OC_NIX_VOICE_MANIFEST="$TMPDIR/voice.sha256"
    cat headers voice-libs > "$OC_NIX_VOICE_MANIFEST"
    ${lib.optionalString stdenv.hostPlatform.isx86_64 ''
      export OC_NIX_TRANSCRIBE_MANIFEST="$TMPDIR/transcribe.sha256"
      (cd "$OC_TRANSCRIBE_SDK" && sha256sum lib/libtranscribe.so lib/glibc-hwcaps/x86-64-v3/libtranscribe.so) > "$OC_NIX_TRANSCRIBE_MANIFEST"
    ''}
    export OC_VOICE_ARM64_SHA256=$(sha256sum < voice-libs | cut -d' ' -f1)
    cd ../..
  '';
  buildPhase = ''
    runHook preBuild
    export HOME="$TMPDIR" LIBRARY_PATH="${lib.makeLibraryPath libraries}"
    # Blood confines external FFI includes to the compiler's prefix.
    # Materialize libc and its Linux UAPI links there, leaving the
    # compiler's canonical path and dependency checks intact.
    export OC_SYSROOT="$TMPDIR/toolchain"
    mkdir -p "$OC_SYSROOT"/{bin,lib}
    cp -RL ${lib.getDev stdenv.cc.libc}/include "$OC_SYSROOT/include"
    resource=$(realpath "$(clang -print-resource-dir)/include/stddef.h")
    ln -s "$(dirname "$(dirname "$resource")")" "$OC_SYSROOT/lib/clang"
    mkdir -p /tmp/opencode packages/electron/resources
    cp -R ${bunDeps}/. .
    cp -R ${core} packages/electron/resources/opencode-server
    cp -R ${ui}/{dist,ui-dist.sha256} .
    cp -R ${ui}/sdk packages/sdk/dist
    chmod -R u+w .
    # Bun's peer suffix varies with the workspace graph. resources.sh
    # accepts the pinned package cache layout and checks both versions.
    export BUN_INSTALL_CACHE_DIR="$TMPDIR/workflow-inputs"
    mkdir "$BUN_INSTALL_CACHE_DIR"
    for spec in psychoscript@0.20.0 acorn@8.16.0; do
      source=(node_modules/.bun/"$spec"{,+*}/node_modules/"''${spec%@*}")
      for package in "''${source[@]}"; do
        if [[ -d $package ]]; then
          ln -s "$PWD/$package" "$BUN_INSTALL_CACHE_DIR/$spec@@@1"
        fi
      done
    done
    bash packages/server-blood/distribution/build.sh --nix-install "$out" "$PWD/dist"
  '';
  installPhase = ''
    "$out/bin/openchamber" --version | grep -Fx '${version}'
  '';
  # stage.mjs already recorded all executable and UI digests.
  dontFixup = true;
  passthru = { inherit bunDeps ui; };
}
