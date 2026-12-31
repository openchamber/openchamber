{
  lib,
  stdenv,
  makeWrapper,
  bun,
  bun2nix,
  callPackage,
  nodejs,
  nodejs_24,
  blood,
  git,
  openssh,
  python3,
  cloudflared,
  less,
  bash,
  coreutils,
  gnutar,
  bzip2,
  opencodeCli,
  self,
  version,
}:

let
  # Runtime PATH parity with the Docker image (Dockerfile lines 29-58):
  # the server spawns opencode, git, ssh, python3, and cloudflared. opencode
  # comes from upstream's flake, pinned to the 2.x version OpenChamber
  # requires (nixpkgs' opencode package is the older 1.x line).
  runtimePath = lib.makeBinPath [
    bun
    nodejs
    git
    openssh
    python3
    cloudflared
    less
    bash
    coreutils
    # tar + bzip2: the Docker recipe installs them for local dictation
    # model extraction (a .tar.bz2 unpacked via tar, #2887).
    gnutar
    bzip2
    opencodeCli
  ];

  src = lib.cleanSourceWith {
    src = self;
    filter =
      path: _type:
      let
        name = baseNameOf (toString path);
      in
      !(lib.hasSuffix "/packages/web" path) &&
      !(lib.hasSuffix "/nix" path || name == "flake.nix") && !lib.elem name [
        "node_modules"
        "ui-dist.sha256"
        "dist"
        "build"
        ".tmp"
        ".turbo"
        ".vite"
        ".direnv"
        ".envrc"
        "result"
      ];
  };

  manifests = lib.cleanSourceWith {
    inherit src;
    filter = path: type: type == "directory" ||
      lib.elem (baseNameOf path) [ "package.json" "bun.lock" "bunfig.toml" ] ||
      lib.hasInfix "/bun-patches/" path;
  };
  bunCache = callPackage ./bun-cache.nix { inherit bun2nix; } manifests;

  bunDeps = stdenv.mkDerivation {
    pname = "openchamber-bun-deps";
    inherit version;
    src = manifests;

    nativeBuildInputs = [
      bun
      bun2nix.hook
    ];
    bunDeps = bunCache;
    dontRunLifecycleScripts = true;
    dontUseBunPatch = true;
    bunInstallFlags = [
      "--offline"
      "--frozen-lockfile"
    ];

    configurePhase = ":";
    buildPhase = ":";
    installPhase = ''
      mkdir -p "$out"
      cp -a node_modules "$out/node_modules"
      find packages -maxdepth 2 -type d -name node_modules | while read -r dir; do
        mkdir -p "$out/$(dirname "$dir")"
        cp -a "$dir" "$out/$dir"
      done
    '';

    dontFixup = true;
  };

  ui = stdenv.mkDerivation {
    pname = "openchamber-blood-ui";
    inherit version;
    src = lib.cleanSourceWith {
      inherit src;
      filter = path: _:
        !(lib.hasInfix "/packages/server-blood/" path && !(lib.hasSuffix "/distribution" path ||
          lib.hasSuffix "/distribution/build-ui.sh" path));
    };
    nativeBuildInputs = [ nodejs_24 ];
    configurePhase = ''
      cp -a ${bunDeps}/. .
      chmod -R u+w .
    '';
    buildPhase = "bash packages/server-blood/distribution/build-ui.sh";
    installPhase = ''
      mkdir "$out"
      mv dist ui-dist.sha256 "$out/"
      mv packages/sdk/dist "$out/sdk"
      cd "$out"
      sha256sum --strict --quiet -c ui-dist.sha256
    '';
    dontFixup = true;
  };
  openchamberCore = callPackage (if stdenv.hostPlatform.isDarwin then ./darwin-server.nix else ./linux-server.nix) {
    inherit version src bunDeps blood ui;
  };
in
stdenv.mkDerivation {
  pname = "openchamber";
  inherit version;

  dontUnpack = true;
  dontConfigure = true;
  dontBuild = true;

  nativeBuildInputs = [ makeWrapper ];

  installPhase = ''
    mkdir -p "$out/bin"
    makeWrapper "${openchamberCore}/bin/openchamber" "$out/bin/openchamber" \
      --prefix PATH : "${runtimePath}" --set LANG C.UTF-8
  '';

  passthru = {
    inherit bunDeps src ui;
    core = openchamberCore;
  };

  meta = {
    description = "Web UI and server for OpenCode sessions";
    homepage = "https://github.com/openchamber/openchamber";
    license = lib.licenses.mit;
    mainProgram = "openchamber";
    platforms = [
      "x86_64-linux"
      "aarch64-linux"
      "aarch64-darwin"
    ];
  };
}
