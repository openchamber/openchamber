{
  description = "OpenChamber — web UI for OpenCode sessions";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    bun2nix.url = "github:nix-community/bun2nix";
    bun2nix.inputs.nixpkgs.follows = "nixpkgs";
    # OpenCode CLI, pinned to the tag matching OpenChamber's OpenCode 2.x
    # requirement. Keep in sync with packages/electron/package.json
    # (devDependencies."@opencode/server", the OpenCode the release desktop
    # bundles) and the @opencode/client pin. Bump all together.
    # OpenCode 2.3.0 targets Bun 1.4.4. Built with nixpkgs' Bun 1.4.2 it
    # compiles, then exits on start with "Export named 'extension' not found
    # in module 'ws'" (its ws workaround, anomalyco/opencode#61518), so keep
    # nixpkgs on Bun 1.4.4 or newer.
    opencode.url = "github:anomalyco/opencode/v2.7.0";
  };

  outputs =
    {
      self,
      nixpkgs,
      bun2nix,
      opencode,
    }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
      ];
      version = (builtins.fromJSON (builtins.readFile ./package.json)).version;
      opencodeCliVersion =
        (builtins.fromJSON (builtins.readFile ./packages/electron/package.json)).devDependencies."@opencode/server";
      opencodeTag =
        ((builtins.fromJSON (builtins.readFile ./flake.lock)).nodes.opencode).original.ref or "no-tag";
    in
    {
      overlays.default = final: _prev: {
        openchamber = self.packages.${final.system}.openchamber;
      };

      packages = nixpkgs.lib.genAttrs systems (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          # The desktop's Electron: the major is read from packages/electron
          # devDependencies ("electron": "^45.6.1") at eval time, the same
          # file that pins the bundled OpenCode, so an upstream bump fails
          # evaluation with the next step named instead of reaching the
          # runtime as a startup crash (2.4.0 shipped while the flake still
          # built electron_43, and every desktop launch died on "setZoomMode
          # is not a function"). Only the major is asserted: nixpkgs' minor
          # is allowed to trail the caret range, the same-major headers carry
          # the major's APIs the app's code uses, and they drive the node-pty
          # rebuild either way.
          electronSpec =
            (builtins.fromJSON (builtins.readFile ./packages/electron/package.json)).devDependencies.electron;
          electronMajor = nixpkgs.lib.versions.major (nixpkgs.lib.removePrefix "^" electronSpec);
          electron =
            pkgs.${"electron_${electronMajor}"}
              or (throw "packages/electron pins electron ${electronSpec}, but nixpkgs has no electron_${electronMajor}. Pin an older electron in packages/electron or wait for nixpkgs-unstable to carry the major.");
          opencode-cli =
            nixpkgs.lib.throwIf (opencodeTag != "v${opencodeCliVersion}")
              "flake pins opencode ${opencodeTag}, but packages/electron pins @opencode/server ${opencodeCliVersion}; update the opencode input URL and run nix flake update opencode"
              (
                (pkgs.callPackage "${opencode}/nix/opencode.nix" {
                  node_modules = pkgs.callPackage "${opencode}/nix/node_modules.nix" {
                    rev = opencode.rev or "dirty";
                    # A tag can carry stale hashes: OpenCode's bot refreshes
                    # nix/hashes.json on dev after the release, and v2.2.5
                    # through v2.3.2 all changed dependencies after the last
                    # refresh. Keyed by tag and system; a missing entry falls
                    # back to upstream's. The hash also follows nixpkgs' Bun,
                    # so a nixpkgs update in flake.lock can change it. Empty while
                    # the pinned tag's own hashes are right, as in v2.7.0.
                    hash =
                      { }.${opencodeTag}.${system}
                        or (builtins.fromJSON (builtins.readFile "${opencode}/nix/hashes.json")).nodeModules.${system};
                  };
                }).overrideAttrs
                  (old: {
                    # 2.0.28: build.ts imports NativeArch from the monorepo root,
                    # which their src fileset omits. Upstream fix:
                    # anomalyco/opencode#55494 — droppable once a tag ships it.
                    preBuild = "cp -R ${opencode}/script ./script";
                    postInstall = "";
                    # A Nix-built binary cannot self-update; disable upstream's
                    # auto-updater so it never fights the read-only store.
                    # Upstream fix: anomalyco/opencode#54641 — droppable once a
                    # tag ships it.
                    postFixup = ''
                      wrapProgram "$out/bin/opencode" --set OPENCODE_DISABLE_AUTOUPDATE 1
                    '';
                  })
              );
        in
        (rec {
          blood = pkgs.callPackage ./nix/blood.nix { };
          openchamber = pkgs.callPackage ./nix/package.nix {
            inherit self version blood;
            bun2nix = bun2nix.packages.${system}.default;
            opencodeCli = opencode-cli;
          };
          openchamber-desktop = pkgs.callPackage ./nix/gui.nix {
            inherit self version;
            notifier = if pkgs.stdenv.hostPlatform.isLinux then pkgs.callPackage ./nix/notifier.nix { inherit self version; } else null;
            windowBlur = self.packages.${system}.openchamber-window-blur or null;
            opencodeCli = opencode-cli;
            src = openchamber.passthru.src;
            openchamberCore = openchamber.passthru.core;
            inherit electron;
          };
          gui = openchamber-desktop;
          default = openchamber;
        }
        // nixpkgs.lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
          openchamber-notifier = pkgs.callPackage ./nix/notifier.nix { inherit self version; };
          openchamber-window-blur = pkgs.callPackage ./nix/window-blur.nix { inherit self version; };
        })
        // {
          # The pinned OpenCode CLI that OpenChamber's Nix packages run, exposed
          # on its own so hosts can use the same 2.x build as the system opencode.
          opencode-cli = opencode-cli;
        }
      );

      checks = nixpkgs.lib.genAttrs systems (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          inherit (self.packages.${system}.openchamber) src;
          inputs = pkgs.callPackage ./nix/native-inputs.nix { inherit src; inherit (self.packages.${system}) blood; };
        in
        {
          blood-ui = self.packages.${system}.openchamber.ui;
          # Darwin embeds the server and owner CDHashes in the CLI.
          blood-cli = if pkgs.stdenv.hostPlatform.isDarwin then self.packages.${system}.openchamber.core else pkgs.stdenv.mkDerivation {
            pname = "openchamber-blood-cli";
            inherit version src;
            nativeBuildInputs = [ self.packages.${system}.blood pkgs.clang pkgs.jq ];
            BLOOD_LIBLLVM = self.packages.${system}.blood.llvm;
            buildInputs = [ pkgs.libsodium ];
            buildPhase = ''
              export HOME="$TMPDIR" XDG_CACHE_HOME="$TMPDIR/cache"
              # The commands use packages the server already pins, and a build has no network.
              install -d -m 700 "$XDG_CACHE_HOME/blood/v1"
              cp -R --no-preserve=mode ${inputs.packages} "$XDG_CACHE_HOME/blood/v1/pkgs"
              export LIBRARY_PATH="${pkgs.lib.getDev pkgs.libsodium}/lib:${pkgs.lib.getLib pkgs.libsodium}/lib"
              mkdir cli
              bash packages/server-blood/integration/cli-native-package/build.sh "$PWD/cli"
            '';
            installPhase = ''
              install -Dm755 cli/openchamber-native "$out/bin/openchamber-native"
              install -Dm755 cli/oc-cli-commands "$out/libexec/oc-cli-commands"
              test "$("$out/bin/openchamber-native" --version)" = "${version}"
            '';
          };
          blood-packages = inputs.packages;
          blood-voice = inputs.voice;
          blood-bun = inputs.bun;
          blood-core-cache = inputs.coreCache;
        }
      );

      apps = nixpkgs.lib.genAttrs systems (system: rec {
        openchamber = {
          type = "app";
          program = "${self.packages.${system}.openchamber}/bin/openchamber";
        };
        gui = {
          type = "app";
          program = "${self.packages.${system}.openchamber-desktop}/bin/openchamber-desktop";
        };
        default = openchamber;
      });

      formatter = nixpkgs.lib.genAttrs systems (
        system: nixpkgs.legacyPackages.${system}.nixfmt-rfc-style
      );

      devShells = nixpkgs.lib.genAttrs systems (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
        in
        {
          default = pkgs.mkShell {
            packages = with pkgs; [
              self.packages.${system}.blood
              bun
              nodejs
              git
              python3
              nixfmt-rfc-style
            ];
          };
        }
      );

      nixosModules = {
        openchamber = import ./nix/module.nix self;
        default = self.nixosModules.openchamber;
      };
    };
}
