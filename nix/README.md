# Nix builds

Run the server with `nix run .#openchamber` or build the desktop with `nix build .#openchamber-desktop`.

The flake targets `x86_64-linux`, `aarch64-linux` and `aarch64-darwin`. The CLI and desktop use the same standalone Blood build without the legacy server workspace. On macOS, the desktop output contains `Applications/OpenChamber.app`; `nix run .#gui` starts its executable. The Nix app is ad-hoc signed, not notarized.

Bun dependencies come from `bun.lock`. The pinned bun2nix converter runs in a Nix derivation, and `fetchBunDeps` fetches each package using its lockfile integrity hash. The dependency installation runs offline with lifecycle scripts disabled. Dependency patches listed in `package.json` are applied when building the cache.

The generated dependency expression stays in the Nix store. Changing `bun.lock` requires no generated file or aggregate dependency hash update. Evaluation requires import-from-derivation and may build the converter before returning a result.

OpenCode uses its upstream Nix dependency recipe and upstream hashes at the revision pinned in `flake.lock`. Its Git and non-registry dependencies require prefetching in the current bun2nix converter, so converting that separate repository's dependency installation is outside this packaging change.

When changing the `@opencode/server` version in `packages/electron/package.json` (devDependencies), update the matching OpenCode tag in `flake.nix` and run `nix flake update opencode`.

On Linux the desktop also carries the notification helper the server service runs while no window is open, built from `packages/electron/native/notifier` by `nix/notifier.nix` and exposed as `.#openchamber-notifier`. Its Cargo dependencies come from that crate's `Cargo.lock`.

Validate changes with `nix build --no-link .#openchamber .#openchamber-desktop` and `bash nix/check-installed.sh`. The latter needs Node, curl and a free loopback socket. It installs both outputs into a private profile, restarts the server, checks the UI and rolls back the desktop installation. It then runs the remaining CLI in the foreground with a password file and checks that the API requires authentication. Desktop launch requires a graphical session.

For a persistent installation in a dedicated profile, run these commands from the checkout:

```sh
profile="$HOME/.local/state/nix/profiles/openchamber"
mkdir -p "$(dirname "$profile")"
nix profile add --profile "$profile" .#openchamber .#openchamber-desktop
"$profile/bin/openchamber" start
```

Stop the CLI with `"$profile/bin/openchamber" stop` and quit the desktop before changing generations. After updating the checkout, run `nix profile upgrade --profile "$profile" --all`. To restore the previous generation, run `nix profile rollback --profile "$profile"`. Restart the CLI or desktop after either operation. The application stores settings outside the Nix profile, so a rollback does not restore an earlier copy of the settings.

`nix run .#blood -- --version` checks the compiler in the development shell. `nix flake check` builds the browser UI, verifies `ui-dist.sha256` and checks the native CLI and session helper. The checks also expose the compiler package cache, Bun 1.4.5, voice inputs and the OpenCode server cache separately.

`nix/native-inputs.nix` pins the eSpeak and Piper sources, Sherpa binaries and headers, and OpenCode's native dependencies. On x86_64 Linux the CLI and desktop also share a CPU decoder built from pinned transcribe.cpp sources with `distribution/prepare-transcribe.sh`. Nix verifies the source archive and records the compiled decoder digest before staging.

When `packages/server-blood/package.lock` changes, update the package cache hash after checking the compiler's verification output. Git pack files are excluded from that hash. Linux pins the Nix Node executable and checksum tool before staging. Do not run ELF or shebang fixups after the release manifests have been written.

On Apple silicon `nix/darwin-server.nix` builds the inputs to `distribution/macos/direct.sh` from the locked nixpkgs Apple SDK 27, native libraries and upstream archives. The `mac-deps` collector reads a temporary prefix with versioned library directories, rebases the dylib closure and builds the voice adapters. The Nix input hashes authenticate the components. The locally computed kit and Core manifest hashes check the handoff within the build, not an external CI archive. The build requires macOS 15 or newer with Apple's system code signing tools. The desktop uses `package-blood.mjs --dir` with the store Electron, preserving the direct image signatures. Run the live CLI check on a disposable Mac outside the Nix sandbox as described in `packages/server-blood/distribution/macos/DOCUMENTATION.md`.

The NixOS service runs `serve --foreground` from the account's home directory. With `services.openchamber.uiPasswordFile`, systemd supplies the file through `LoadCredential`. The service passes its path to the CLI and reads the current credential on each service start.

The `nix-eval` workflow evaluates and builds both packages on native runners for all 3 systems. Evaluation may build the bun2nix converter through import-from-derivation, including with `nix flake check --no-build`.
