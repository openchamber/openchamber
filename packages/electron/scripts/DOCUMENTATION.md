# Desktop build and release scripts

## Ownership

These scripts own desktop asset staging, Electron bundling and native-module repair, package validation, update manifests, and signing handoffs. Native runtime behavior belongs to [the desktop shell](../DOCUMENTATION.md). Build commands and release procedures live in [README.md](../README.md).

## Invariants

- The web build carries both patched Windows terminal addons. Electron keeps
  the target's `conpty.node` unpacked and excludes stock copies. The package
  check verifies its PE architecture and digest. The desktop smoke workflow
  starts a real terminal with the installed executable on each Windows CPU.
  The managed OpenCode server has its own separate `@lydell/node-pty`.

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
