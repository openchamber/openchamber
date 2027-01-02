# Desktop build and release scripts

## Blood package

From `packages/electron`, set `OPENCHAMBER_DESKTOP_BLOOD_ROOT` to an absolute unpacked
distribution directory. `bun run bundle:main` verifies the distribution and writes the shell
to `dist-bundle`. `bun run package --check` checks the same inputs in a temporary project
without starting Electron or running builder. Omit `--check` for installers or use `--dir`
for an unpacked app. Keep the installation under directories writable only by the owner or root.
Use the full `distribution/build.sh` tree with its matching UI and standalone Core, or the
`--account` variant with its private dependencies and `ACCOUNT.sha256`.
Both checks require the producer's `ui-server.sha256` receipt binding `libexec/server` (`libexec/server.exe` on Windows)
to the entire `dist` tree. Use an older intact package directly for rollback.
The native server owns Git through libgit2, speech libraries, OpenCode and built-in extensions.
Builder uses a separate app manifest with bundled shell dependencies. Its `afterPack` hook copies
the distribution intact to `resources/openchamber-native`, checks the copied files and links
`web-dist` to the same UI. Windows copies the verified UI because installer links
need privileges and absolute junctions break on relocation. The Blood build resolves the desktop's shared helper imports
directly to `packages/host-shared/lib`, including machine policy and settings writes.
It rejects inputs from `packages/web` and external packages left in the shell bundle.
Install the shared workspace dependencies before bundling. No web build or source is required.
Build the SDK with `bun run --cwd packages/sdk build` from the repository root
if this checkout did not produce the UI. The registry check imports the compiled SDK.
The installer build also needs Rust for the Linux notification helper and `rpmbuild`.
`bun run verify:linux-appimage` extracts the image and checks the desktop entry, icons,
Electron, notification helper, OpenCode, native release receipts and the UI link.
Use FUSE 2 for the normal launch. If using `APPIMAGE_EXTRACT_AND_RUN=1`
without FUSE, give each concurrent invocation a separate private `TMPDIR`.
The bundled AppImage runtime derives its extraction path from the image digest.
A second invocation in the same directory removes the first one's files on exit.

Stable and Canary use `build-shared-web.yml` for both Linux architectures.
Without the web workspace each native job must produce its own `direct.tar.gz`
from the shared UI. Electron and Docker check the digest and ELF machine before
use. A failed native build blocks release. In a mixed checkout, runner labels
`OPENCHAMBER_LINUX_BLOOD_RUNNER` for x64 and `OPENCHAMBER_LINUX_ARM64_BLOOD_RUNNER`
for arm64 opt each architecture into direct packaging independently. Otherwise
the workspace release path still applies. See the
[Linux kit requirements](../../server-blood/distribution/DOCUMENTATION.md#linux-release-runners).
Only Linux x64 has passed a native desktop run. Set `OPENCHAMBER_TARGET_ARCH`
for a single target. Linux requires a matching host, macOS and Windows can
package the other architecture from a matching direct image. Both require
`libexec/version`, a persistent profile and the authenticated desktop channel.

For Stable and Canary, `OPENCHAMBER_DESKTOP_RUNTIME=blood` selects the native
path while the web workspace is present. Without the workspace this is automatic.
`build-desktop-direct.yml` compiles from the selected commit. Stable and Canary
restore the shared UI by artifact ID and digest. Canary applies its version
before restoring the UI. Standalone smoke jobs build the UI from that checkout.
Electron and npm download the same archives by immutable ID and verify the
producer digest, source, version and UI pair. npm waits for both Electron
matrices and requires `bin/openchamber` or `bin/openchamber.exe`. The JS API
comes from the npm job's checkout. A Mac-only retry needs only the two Mac SDKs.

Set `OPENCHAMBER_DESKTOP_SDK` to a JSON object keyed by `darwin-x64`,
`darwin-arm64`, `win32-x64` and `win32-arm64`. Each entry pins `url` (HTTPS
tar.gz), `sha256` (archive) and `core_sha256` (the manifest in `core/`).
Use lowercase SHA-256 digests. Update these inputs when the SDK, native
dependencies or pinned Core change. Extract directly at the archive root.
Include the host `bin/` tools (Blood 0.0.30, Bun 1.4.5, Node, npm, GNU tar
and coreutils), `go/` (1.27.0), offline `gomod/` and `blood/pkgs/` receipts.

- Both [Mac targets](../../server-blood/distribution/macos/DOCUMENTATION.md)
  build on Apple silicon. Pin `apple_sdk_build` from
  `xcrun --sdk macosx --show-sdk-build-version` and `native_sha256` for
  `native.json`. Include `native/`, the target `bun`, `data/` with eSpeak and
  `SHA256SUMS`, and the standalone target Core in `core/`. Developer ID
  signing runs before the workflow pair is pinned. Release dry runs use
  ad hoc signatures without a certificate, timestamp or notarization.
- Both [Windows targets](../../server-blood/distribution/windows/DOCUMENTATION.md)
  cross-build on Ubuntu x64 with `blood/std/`, `bin/rust-lld`, its LLVM
  runtime in `lib/`, MinGW headers, LLVM 18 tools and `core/`. For x64
  supply `link/` and `checks.zip` with the digest in `pack.go`. ARM64
  generates both from `windows/` and `reference.zip` and verifies the
  independent `checks_sha256` pin before linking.
  The SignPath workflow builds its own commit on GitHub-hosted runners and
  keeps the existing app and installer signing passes.
- Linux smoke uses the same native Linux SDKs and `pack:blood` as release.

`smoke-packaged-blood.mjs` runs under the installed Electron executable with
`ELECTRON_RUN_AS_NODE=1`. Pass the resources directory, a directory containing
the models in `smoke-models.sha256` or `--download`, and the target architecture.
It starts `app.asar/dist-bundle/service.mjs` with a temporary profile. Two
control clients replace the window on the same Blood process. The check covers
token acknowledgement, old URL grants and streams, notification delivery,
normal shutdown and abrupt service loss. Windows passes the bundled check as
the fourth argument because its installer runner has no workspace dependencies.
The embedded launcher then checks terminal output and exit status, imports the
models, synthesizes speech and dictates it over the desktop socket. Pass
`--channel-only` in place of the model directory to skip the speech round trip.
The smoke runs in a disposable OS account. It does not automate the renderer.

- macOS needs the relocatable signed image from `distribution/macos/direct.sh`.
  Electron Builder skips re-signing `openchamber-native` so that the server,
  Core and managed owner retain their exact bytes through app signing. The desktop uses
  `Contents/Resources`, the `Contents/MacOS` executable, the Swift notifier,
  launch agent, vibrancy addon and the app-specific executable UUID.
- Windows needs `bin/openchamber-server.exe`, the native DLLs beside
  `libexec/server.exe`, `data/SHA256SUMS` and a standalone Core bundle with
  its target's `launch.exe` and `node.exe`. Use the direct archive from
  `packages/server-blood/distribution/windows/direct.mjs`.
  The second SignPath pass uses the signed tree without rebuilding the app.

The regular desktop build uses the two-manifest layout of Electron Builder. When the web
workspace exists, `postinstall` links it for source runs. The package's `dev` and `test`
scripts also restore this link after an install with scripts disabled.
In workspace mode `bundle:main` stages the shell and a production manifest with the web dependency
under `.cache/web-app`. Only the regular builder config extends `scripts/web-asar.json`.
Blood uses its own temporary project and copies native resources after packaging.
The regular in-process server and shell must share a single instance of the
policy and token modules. The workspace bundle resolves those imports through
the server package. Blood includes the shared modules directly.

On Windows, verify the entire distribution tree before packaging and again
before direct launch. Checking only manifest entries would miss extra DLLs.
Keep the pinned server and managed owner out of the signing pass because
signing changes their hashes. System installs must let the desktop user read
and run files produced under `umask 077` without granting write access.

To ship the stock Linux x64 OpenCode executable, point the build at the
unpacked `@opencode/cli-linux-x64@2.7.0` package:

```sh
OPENCHAMBER_BLOOD_OPENCODE_CLI=/absolute/path/to/package/bin/opencode \
  bun run package:blood /absolute/path/to/unpacked-distribution --check
```

Keep the variable set when building the app. It takes precedence over staged
server bundles. The build checks the ELF architecture and pinned SHA256 before
bundling and again after copying. Update the digest with the OpenCode pin.
This input needs neither a download nor a staged `resources/opencode-server`.
The stock executable lacks the conversation-only rewind capability of the
prepared server bundle.

## Ownership

These scripts own desktop asset staging, Electron bundling and native-module repair, package validation, update manifests, and signing handoffs. Native runtime behavior belongs to [the desktop shell](../DOCUMENTATION.md). Build commands and release procedures live in [README.md](../README.md).

## Invariants

- `scripts/windows-pty/build.mjs` writes the patched Windows terminal addons
  into `packages/host-shared/lib/terminal/conpty`. The web build copies both.
  In a workspace build Electron keeps
  the target's `conpty.node` unpacked and excludes stock copies. The package
  check verifies its PE architecture and digest. The desktop smoke workflow
  starts a real terminal with the installed executable on each Windows CPU.
  Blood runs ConPTY through its native PTY driver. The managed OpenCode
  server has its own separate `@lydell/node-pty`.

- The macOS vibrancy addon uses the Node-API headers from the build Node
  installation. `afterPack` compiles for the target architecture into Resources
  before signing. Development loads its separate build from `.cache`.

- Packaging requires both each unpacked Git helper bootstrap and its sibling
  runtime. The helpers are launched from their physical unpacked paths.

- Development preloads the web package's `register-server-sources.mjs` before
  the launcher and Electron entry load. It resolves converted source modules
  behind `.js` specifiers; packaged builds continue to read emitted JavaScript.

- The web package contributes `build/server` and `build/bin` to the archive.
  Its original source trees stay out. Server source maps remain packaged while
  maps from other dependencies are stripped. The ASAR desktop build compacts emitted
  server JavaScript and chains its source maps without changing module paths.
  The published web package, development and extension continue to use their
  normal server builds. Nix builds use a plain `resources/app` tree with
  TypeScript stack-trace mapping enabled and keep the same server layout as the CLI.

- Local packaging rebuilds the SDK before bundling the web server because the server imports its built exports. Linux and Windows release and Canary jobs restore the verified web build after installation and use the SDK that their own postinstall built. Asset-copy failure removes partially staged output so a later package cannot consume it.
- `early-startup.mjs` and `linux-window-blur-start.mjs` remain shared runtime imports of the main bundles. Inlining them gives entry and main separate handoff slots, and the start failure and log lines recorded before main loads never reach it. The web server and native dependencies remain external: inlining the server can promote bun-pty's guarded dynamic import into a load-time `bun:ffi` import that Node cannot resolve.
- Canary and Stable keep the same app identity, installation, profile, and protocol handler so updates replace each other. Channel-specific icon paths remain complete when the release configuration gains another icon.
- macOS executable UUIDs derive from appId and remain stable across versions so Local Network consent survives updates. Rewriting the UUID precedes signing. ARM64 receives an ad-hoc signature after the rewrite so unsigned builds launch; x64 runs unsigned and its unsigned Electron framework prevents the same codesign operation.
- macOS icon assets for old and new OS versions come from the same icon document and the selected channel's directory.
- Package-content validation checks both accidental inclusions and missing runtime inputs. The UI ships once in Resources/web-dist; helper executables used by git and SSH exist outside ASAR, and the server's package manifest remains available for version reads. Target-specific ripgrep binaries ship in resources while build-host platform packages stay out of the archive.
- Electron repair validates executable architecture as well as version and presence. A same-version binary for another architecture still cannot launch. Repair removes partial extraction and stale path metadata before rerunning postinstall, preferring Bun extraction and retaining the Node fallback. Architecture selection follows Electron's Rosetta behavior.
- Native rebuilding uses the hoisted workspace node_modules and forces relinking against Electron. Prebuilt Node-API addons used by the separate speech worker are not rebuilt. Before electron-builder collects node_modules, `before-pack.cjs` places the target's platform packages of `sherpa-onnx-node` and `piper-phonemize-node` beside their wrappers, from the registry with the sha512 in bun.lock, unless the install already holds them. Every other architecture's package stays out of the archive, and the packaged check requires the target's addons unpacked and reads their headers.
- Bundled OpenCode is pinned by the exact `@opencode/server` development dependency, the package the bundle is built from, so the pin and the bundled code cannot disagree. Development explicitly passes the staged server directory because Electron's development resourcesPath points to Electron's own resources.
- Run `node scripts/check-opencode-pins.mjs` from the repository root before staging. Blood and desktop use the same server. The check compares Electron's server and build dependencies with the root overrides and the clients and schemas in the root, UI, host-shared and VS Code manifests.
- The development launcher and behavior stand check the staged bundle's
  fingerprint of the OpenChamber prepare scripts as well as the OpenCode
  version and target. A patch can change the server contract while all
  upstream version and native target fields stay the same. The stand rebuilds
  stale artifacts; the launcher reports the command to restage them.
- macOS stages the managed OpenCode process probe beside the bundled server. Verification checks its Mach-O architecture and executable mode, inspects a real same-user listener and environment, and checks that a registry lock survives contention and releases when its owner dies. Packaged verification uses the packaged Electron executable in Node mode when it matches the host architecture. Nix puts the probe in the same Resources location. An embedded dev backend can use a staged probe or compile it when the developer has Command Line Tools.
- Cross-built Windows ARM64 executables cannot run on x64 builders. The bundled OpenCode server's `--version` runs on Node there, which needs none of its native code, while header checks of every staged native file still prove the architecture because ARM64 Windows can also run an incorrect x64 binary. Ripgrep archives are verified against the lockfile's platform-specific sha512, including cached archives and architectures absent from the host installation.
- Archive extraction uses paths relative to the destination because GNU tar under Git Bash interprets an absolute Windows drive path as a remote host.
- A macOS update manifest contains both architectures. Otherwise electron-updater can choose Intel files for Apple Silicon through its x64 fallback. Minimum system versions use Darwin kernel versions because electron-updater compares with `os.release()`; Darwin 22 is the floor for Electron 45.
- Release finalization can reconstruct Windows manifests from uploaded installers when earlier manifest artifacts are unavailable. Draft release assets are addressed by release id. Manifest hashes and blockmaps describe the final signed bytes, and Linux feeds contain each supported installer format for their architecture.
- SignPath signs only app-owned executables. The two signing requests bracket the app build and installer build; upstream binaries keep their upstream signatures. The second pass reuses the unpacked app because the signed executable contains its ASAR hash. The sign hook swaps the uninstaller at the point between NSIS generation and embedding.

## Decisions

### Why local macOS builds prefer Apple Development

macOS can tie privacy grants to the exact bytes of an ad-hoc build. Local builds select a valid Apple Development identity by fingerprint so changed builds satisfy the same signing requirement. Without one they use ad-hoc signing. Neither needs notarization. CI and explicit signing settings keep their own selection.

Local signing passes `timestamp=none` because the default makes a network request for each signed file, including Electron locale packs. The signing requirement macOS uses for privacy grants stays the same.

### Why release builds reuse only the portable web output

The release and Canary matrices can share emitted server and CLI JavaScript and browser assets for the same source commit and web package version. Each target still compacts the server locally and stages its own bundled OpenCode and native dependencies. macOS packages through the existing local build path, so a macOS-only release recovery needs no shared artifact.

Windows and Linux jobs start together with the shared web build. They install, stage OpenCode and rebuild native modules first, then `.github/actions/await-shared-web` waits for the producer job of the same run and takes its newest artifact. The artifact name carries the digest that the restore step checks. Listing the producer under `needs` was simpler, but every build then sat idle until the web build ended.

### Why the Intel Mac app is built on Apple Silicon

The hosted Intel runner was the slowest part of a release. The Canary builds the same app on an Apple Silicon runner, and the release does too. An arm64 Node would check only the file headers of an Intel app, so the release job then runs the packaged check under an Intel Node, where Rosetta starts the packaged executable itself.

### Why Linux packages compress on every core

fpm compresses the `.deb` with single-threaded xz. `package.mjs` sets `XZ_DEFAULTS`, which adds threads and leaves the level to fpm, because fpm overwrites `XZ_OPT`. The `.deb` grows by about 1% because each block is compressed on its own. The `.rpm` already uses threads, but its level 9 works in 192 MB blocks, so more than four cores do not help it. A lower level would be faster and would change the download size.

### Why executable headers and not installation metadata alone

Version files and path metadata can survive a partial or wrong-architecture Electron installation. Reading Mach-O, ELF, and PE headers verifies the binary that actually launches, including Rosetta and cross-build cases.

### Why archive validation and not packaging patterns alone

Electron Builder configuration changes can duplicate UI output or exclude a required runtime file. Checking the resulting ASAR header proves the package contains the intended runtime inputs independently of the pattern configuration.

### Why server staging resolves packages from their parent

Bun's isolated store places a package's dependencies beside it in the same `node_modules`. Walking upward from the importing package and resolving its real directory finds those dependencies as well as hoisted workspace packages.

### Why server assets come from target packages

The registry supplies the target platform's native packages because the host installation can contain a different architecture. The staging rules and loader rewrites follow OpenCode's Node build; the [bundled server documentation](../../web/opencode-server/DOCUMENTATION.md) owns their runtime contract. Node-pty ships as a whole package because its JavaScript entry loads a binding from `prebuilds`. Windows `.pdb` debug symbols are excluded because runtime loading does not use them. On macOS its `spawn-helper` starts shells and needs its executable mode restored after npm tarball extraction.

### Why the Claude Agent SDK is fetched separately

OpenCode's Claude Agent provider imports the optional peer version named by `@opencode/core`. Its JavaScript is bundled from the registry because installing it as a dependency would also fetch a 240 MB Claude Code platform binary. The provider starts the user's own `claude`, so that binary is unused.

### Why speech addons are staged before packing and not installed for the target

A cross-arch build (Windows arm64 on an x64 runner, macOS x64 on an arm64 runner) installs only the build host's platform packages, so the app shipped the host's addon and the speech worker could not load it. Installing for the target with `bun install --cpu` would also swap the native tools the build itself runs, such as Rollup and esbuild. The `beforePack` hook gets the target architecture from electron-builder and runs for every way the app is packaged: `package.mjs`, the SignPath build, and the direct electron-builder call of the macOS release. `smoke-packaged-speech.mjs` proves an installed build at run time: it speaks a sentence with local TTS and transcribes it with local dictation through the app's own worker, and the desktop smoke workflow runs it on Windows x64 and on a Windows on ARM runner.

### Why Linux version verification runs on Node

The staged server answers `--version` without loading native code, so Node can verify any target architecture. The packaged executable is used on macOS and Windows when the host can run it. Linux verification uses Node because the app executable loads GTK before reading `ELECTRON_RUN_AS_NODE`, and CI runners may lack GTK. Native-file header checks still verify the target architecture independently of the version probe.

### Why the desktop server build keeps split chunks and the shared module graph

The ASAR desktop build bundles the server runtime after emitting its original files. It keeps the modules Electron imports and their dependency trees outside the bundle, so the shell and HTTP server share state such as file grants. Packages stay external so both parts of the main process share dependencies such as zod and Node can load optional native packages on demand. Lazy server imports stay split; one large chunk increased the process's peak RSS in Node despite bringing down the reported JS heap. The original modules stay available for worker and CLI entrypoints and for ASAR-unpacked helpers. The build works from the real path of the server folder: Bun reports each importer by its real path, so a folder reached through a symlink (macOS `/var` is `/private/var`) would match none of the kept modules and inline them, forking the state they share.

### Packaging and smoke-check notes

Development packaging skips per-file checksums with `contents: false` because it starts the same unpacked package repeatedly. electron-builder 26.8.1 refuses a `checksums` field, so packaging verifies against the release's own checksum list. The packaged smoke check expects ConPTY to also set the window title (OSC 0) after output and interactive `/bin/sh` on macOS to print `exit` before the PTY closes. Resolving a build-tree native module retires the managed tool channel. OpenCode 2.6.7 reconciles inbox and promoted messages by session and type only, so the bundle checks the PR payload too and authorizes only a first `InboxEnqueued` event.
