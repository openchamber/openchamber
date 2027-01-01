{ lib, stdenv, fetchurl, runCommand, blood, src, git, cacert, unzip, autoPatchelfHook, clang }:
let
  arm = stdenv.hostPlatform.isAarch64;
  mac = stdenv.hostPlatform.isDarwin;
  arch = if arm then "arm64" else "x64";
  platform = if mac then "darwin" else "linux";
  target = "${platform}-${arch}";
  gnu = lib.optionalString (!mac) "-gnu";
  cpu = if arm then "aarch64" else "x64";
  lock = lib.splitString "\n" (builtins.readFile ../bun.lock);
  npm = name: version: hash:
    let
      spec = "${name}@${version}";
      # Use the exact tarball integrity recorded for the native target.
      entry = lib.findFirst (line: lib.hasInfix ''["${spec}",'' line) null lock;
      file = "${baseNameOf name}-${version}.tgz";
    in fetchurl {
      url = "https://registry.npmjs.org/${name}/-/${file}";
      hash = if hash != null then hash else builtins.head (builtins.match ''.*"(sha512-[^"]+)".*'' entry);
    };
  rgTarget = if mac then "aarch64-apple-darwin" else if arm then "aarch64-unknown-linux-gnu" else "x86_64-unknown-linux-musl";
  rg = fetchurl {
    url = "https://github.com/BurntSushi/ripgrep/releases/download/16.0.0/ripgrep-16.0.0-${rgTarget}.tar.gz";
    sha256 = if mac then "5a145656d5067144001bfce6648767fd3254599aa736f1ffdb7fb907760b8ca1"
             else if arm then "0b0bddcfaf42be1f3c56bf929d70defd1a2d96f2577aecbd7029a3734ddb4740"
             else "54268ab4643c00a290a29b0086066d64b3f56236dd805ec64629a86f9bd29fd0";
  };
  es = "espeak-ng-ed530aa113046142eb5115cf2fc9157854d0ffe1";
  espeak = fetchurl {
    url = "https://codeload.github.com/csukuangfj/espeak-ng/tar.gz/ed530aa113046142eb5115cf2fc9157854d0ffe1";
    sha256 = "3606d2bf55b3d7e6f1a0685e5d1a83c24f96197ada93b849a4dbfe7b34baf0d9";
  };
  piper = fetchurl {
    url = "https://codeload.github.com/csukuangfj/piper-phonemize/tar.gz/5f92f0be450da6d26bf0321f814411b1369f1e49";
    sha256 = "706e25a3e185f6ef331b1aff349ce517e329f440267ea3ead58cb65403ed283f";
  };
  header = fetchurl {
    url = "https://raw.githubusercontent.com/k2-fsa/sherpa-onnx/4d40f91e0ddedf4bc7937aee5a2ca5862785a745/sherpa-onnx/c-api/c-api.h";
    sha256 = "584fab7e0a2e5efc2655fcf181f5949bf2fb506fbec0994c042cdf57b3ed277b";
  };
  # Blood looks for the archives of domains/occrypt by hash. See distribution/awslc.sh.
  awslcHash = if mac then "b9ff7f1cbf1bcceb60e4c78c48d214957379593a1989ffe4d21de87d210dc942"
              else if arm then "8d3902b923943a9a4cf76be7bf098371cb8715a414f749769859d94f01a56699"
              else "eca8d3abe9fdde789e2a13c6585b7289cbd0a63378c9756216a3efc41cf80597";
  awslc = fetchurl {
    url = "https://anoma.ly/release/awslc/files/${awslcHash}/awslc-5.19.0-1-${if mac then "macos" else "linux"}-${arch}.tar.gz";
    sha256 = awslcHash;
  };
  # The compiler verifies the package.lock content hashes and creates the
  # git, tag and workspace receipts. Only this fixed-output step needs Git.
  fetched = runCommand "openchamber-blood-packages" {
    nativeBuildInputs = [ blood git cacert ];
    outputHashMode = "recursive";
    outputHash = "sha256-DIH//HjulZSdXo/+3uNuAQN3pturZabbFltSv8+FFl0=";
  } ''
    export HOME="$TMPDIR" XDG_CACHE_HOME="$TMPDIR/cache"
    cd ${src}/packages/server-blood
    blood pkg fetch
    cd "$XDG_CACHE_HOME/blood/v1/pkgs"
    mkdir "$out"
    cp -R .{git,tag,ws}-* [0-9a-f]* "$out/"
  '';
in {
  packages = runCommand "openchamber-blood-packages-native" {} ''
    cp -R ${fetched} "$out"
    chmod u+w "$out"
    mkdir -p "$out/native/${awslcHash}"
    tar -xzf ${awslc} --no-same-owner --strip-components=1 -C "$out/native/${awslcHash}"
    echo ${awslcHash} > "$out/native/${awslcHash}/.archive-sha256"
  '';
  transcribe = stdenv.mkDerivation {
    pname = "openchamber-transcribe";
    version = "e5570b1e4584eacfb075d245366dc22a940e0f6e";
    src = fetchurl {
      url = "https://codeload.github.com/anomalyco/transcribe.cpp/tar.gz/e5570b1e4584eacfb075d245366dc22a940e0f6e";
      sha256 = "bf3057dfcc8f30fb6a65037429923876ac93822a171c4ad92f56b2a7b1fd0b96";
    };
    phases = [ "buildPhase" "fixupPhase" ];
    buildPhase = ''
      tar -xzf "$src" --strip-components=1
      bash ${../packages/server-blood/distribution/prepare-transcribe.sh} "$PWD" "$out"
    '';
  };
  bun = stdenv.mkDerivation ({
    pname = "bun";
    version = "1.4.5";
    src = fetchurl {
      url = "https://github.com/oven-sh/bun/releases/download/bun-v1.4.5/bun-${platform}-${cpu}.zip";
      sha256 = if mac then "b5d6bc2e13caf14e57c89661e89efd073ff16165b41bfe43882616410609cd10"
               else if arm then "18656a3bf0ea5641f5796ae4213b75255579a70a0fded2f337933785568cdf84"
               else "94559b3b528995a49452f9f2404cec74f2efd7d06e0a000a8cd214b02c3666eb";
    };
    nativeBuildInputs = [ unzip ] ++ lib.optional (!mac) autoPatchelfHook;
    buildInputs = lib.optional (!mac) stdenv.cc.cc.lib;
    dontStrip = true;
    installPhase = ''install -Dm755 bun "$out/bin/bun"'';
  } // lib.optionalAttrs mac { dontFixup = true; });
  coreCache = runCommand "openchamber-opencode-server-cache" {} (
    lib.concatMapStrings (args:
      let
        name = builtins.elemAt args 0;
        version = builtins.elemAt args 1;
        hash = builtins.elemAt args 2;
      in ''
        dir="$out/${lib.replaceStrings [ "/" ] [ "+" ] name}@${version}"
        mkdir -p "$dir"
        tar -xzf ${npm name version hash} -C "$dir"
      ''
    ) [
      [ "@anthropic-ai/claude-agent-sdk" "0.3.301" "sha512-mAe4zIFRL9BejcFHQVc+D0gxrMR/7mDt5GgdekfWB2DNWZebHoeGhgP2R3rZ/BcEZnW10nSGV2IwWyywwZw83Q==" ]
      [ "@parcel/watcher-${target}${lib.optionalString (!mac) "-glibc"}" "2.6.0" null ]
      [ "@lydell/node-pty-${target}" "1.2.0-beta.12" null ]
      [ "@ff-labs/fff-bin-${target}${gnu}" "0.10.5" null ]
      [ "@yuuang/ffi-rs-${target}${gnu}" "1.3.7" null ]
      [ "@opencode/pty-${target}${gnu}" "0.6.1" null ]
    ] + ''
      mkdir "$out/ripgrep@16.0.0-${rgTarget}"
      tar --no-same-owner -xzf ${rg} -C "$out/ripgrep@16.0.0-${rgTarget}"
    ''
  );
  voice = if mac then runCommand "openchamber-voice-sources" {} ''
    mkdir -p "$out"/{phon,sherpa/sherpa-onnx/c-api,archives}
    cd "$out"
    tar -xzf ${espeak} ${es}/src
    tar -xzf ${piper} --strip-components=1 -C phon
    mv phon/swift-api-examples/espeak-ng-data .
    cp ${header} sherpa/sherpa-onnx/c-api/c-api.h
    cp ${npm "sherpa-onnx-${target}" "2.0.4" null} archives/sherpa-onnx-${target}-2.0.4.tgz
  '' else stdenv.mkDerivation {
    pname = "openchamber-voice";
    version = "2.0.4";
    dontUnpack = true;
    nativeBuildInputs = [ clang ];
    buildPhase = ''
      mkdir -p phon "$out"/{include/phon/src,include/sherpa-onnx/c-api,lib,data}
      tar -xzf ${espeak} ${es}/src
      tar -xzf ${piper} --strip-components=1 -C phon
      cp -r phon/swift-api-examples/espeak-ng-data "$out/data/"
      cp phon/src/c-api.h "$out/include/phon/src/"
      cp ${header} "$out/include/sherpa-onnx/c-api/c-api.h"
      tar -xzf ${npm "sherpa-onnx-linux-${arch}" "2.0.4" null} --strip-components=1 \
        -C "$out/lib" package/{libonnxruntime,libsherpa-onnx-c-api}.so
      bash ${../packages/server-blood/distribution/phonemizer.sh} "$out/lib"
      cd "$out/data"
      find espeak-ng-data -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum > SHA256SUMS
      echo 'ac9faac0cfdb1234d78d794cda532c0293920f6828038fd257b66417b9ab3875  SHA256SUMS' | sha256sum -c -
    '';
    installPhase = ":";
    dontFixup = true;
  };
}
