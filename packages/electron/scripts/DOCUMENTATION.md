# Desktop build and release scripts

## Ownership

These scripts own desktop asset staging, Electron bundling and native-module repair, package validation, update manifests, and signing handoffs. Native runtime behavior belongs to [the desktop shell](../DOCUMENTATION.md). Build commands and release procedures live in [README.md](../README.md).

## Invariants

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

- Packaging rebuilds the SDK before the web server is bundled because the server imports its built exports. Asset-copy failure removes partially staged output so a later package cannot consume it.
- `early-startup.mjs` remains a shared runtime import of both main bundles. Inlining it gives entry and main separate handoff slots. The web server and native dependencies remain external: inlining the server can promote bun-pty's guarded dynamic import into a load-time `bun:ffi` import that Node cannot resolve.
- Canary and Stable keep the same app identity, installation, profile, and protocol handler so updates replace each other. Channel-specific icon paths remain complete when the release configuration gains another icon.
- macOS executable UUIDs derive from appId and remain stable across versions so Local Network consent survives updates. Rewriting the UUID precedes signing. ARM64 receives an ad-hoc signature after the rewrite so unsigned builds launch; x64 runs unsigned and its unsigned Electron framework prevents the same codesign operation.
- macOS icon assets for old and new OS versions come from the same icon document and the selected channel's directory.
- Package-content validation checks both accidental inclusions and missing runtime inputs. The UI ships once in Resources/web-dist; helper executables used by git and SSH exist outside ASAR, and the server's package manifest remains available for version reads. Target-specific ripgrep binaries ship in resources while build-host platform packages stay out of the archive.
- Electron repair validates executable architecture as well as version and presence. A same-version binary for another architecture still cannot launch. Repair removes partial extraction and stale path metadata before rerunning postinstall, preferring Bun extraction and retaining the Node fallback. Architecture selection follows Electron's Rosetta behavior.
- Native rebuilding uses the hoisted workspace node_modules and forces relinking against Electron. Prebuilt Node-API addons used by the separate speech worker are not rebuilt. Before electron-builder collects node_modules, `before-pack.cjs` places the target's platform packages of `sherpa-onnx-node` and `piper-phonemize-node` beside their wrappers, from the registry with the sha512 in bun.lock, unless the install already holds them. Every other architecture's package stays out of the archive, and the packaged check requires the target's addons unpacked and reads their headers.
- Bundled OpenCode is pinned by the exact `@opencode/server` development dependency, the package the bundle is built from, so the pin and the bundled code cannot disagree. Development explicitly passes the staged server directory because Electron's development resourcesPath points to Electron's own resources.
- macOS stages the managed OpenCode process probe beside the bundled server. Verification checks its Mach-O architecture and executable mode, inspects a real same-user listener and environment, and checks that a registry lock survives contention and releases when its owner dies. Packaged verification uses the packaged Electron executable in Node mode when it matches the host architecture. Nix puts the probe in the same Resources location. An embedded dev backend can use a staged probe or compile it when the developer has Command Line Tools.
- Cross-built Windows ARM64 executables cannot run on x64 builders. The bundled OpenCode server's `--version` runs on Node there, which needs none of its native code, while header checks of every staged native file still prove the architecture because ARM64 Windows can also run an incorrect x64 binary. Ripgrep archives are verified against the lockfile's platform-specific sha512, including cached archives and architectures absent from the host installation.
- Archive extraction uses paths relative to the destination because GNU tar under Git Bash interprets an absolute Windows drive path as a remote host.
- A macOS update manifest contains both architectures. Otherwise electron-updater can choose Intel files for Apple Silicon through its x64 fallback. Minimum system versions use Darwin kernel versions because electron-updater compares with `os.release()`; Darwin 22 is the floor for Electron 45.
- Release finalization can reconstruct Windows manifests from uploaded installers when earlier manifest artifacts are unavailable. Draft release assets are addressed by release id. Manifest hashes and blockmaps describe the final signed bytes, and Linux feeds contain each supported installer format for their architecture.
- SignPath signs only app-owned executables. The two signing requests bracket the app build and installer build; upstream binaries keep their upstream signatures. The second pass reuses the unpacked app because the signed executable contains its ASAR hash. The sign hook swaps the uninstaller at the point between NSIS generation and embedding.
- `smoke-direct-session.mjs` runs a real Electron session against a local HTTPS auth edge and its own CA: it proves the credentialless baseline is blocked, a login window establishes the proxy cookie, JSON and SSE reach the upstream through the one adapter, a wrong server identity is refused before credentials, the login flow never sees the app token, and ordinary non-opted-in Direct is untouched. The app UI scheme keeps its secure context and same-origin fetch beside the direct schemes in the one privileged registration, and the saved host's session-bound fetch carries the proxy cookie while a non-opted-in host keeps the ordinary path. Through a real preload window it also loads a permitted image, loads a PDF document frame and exercises PDF range 206 and bodyless 416 responses over the capability scheme, refuses an SVG document request before upstream while still serving the same URL as an image, refuses HTML delivered under an image grant, and denies minting from a stranger window, from another partition and from a child frame, then retires a grant on host switch before it can reach upstream. A second window, with no preload in subframes as in the real app, loads a permitted preview tree through the document scheme: its relative script, stylesheet and image reach upstream with the saved cookie and no app credential, a path that decodes outside the grant is refused before upstream, and the frame reads no cookie. A guest package frame loads under the server's own policy with only its package source translated to the grant origin, so its script runs while a live sibling grant is refused by that policy, and a document grant retired by a host switch reaches no upstream. A real WebSocket fixture on the same edge then upgrades a bridged socket with the saved connection's cookie and no saved header, echoes text and binary through the page's preload bridge, closes it with its code, refuses a redirecting upgrade without contacting the login target, refuses a wrong host and a child frame before upstream, and retires a live and a still-pending socket. Through the real dev-tunnel client, imported from web server source, a real HTTP request then reaches a real dev server over the dev-preview tunnel with the saved connection's cookie and no saved header, while a wrong identity, a child frame and a non-opted-in host reach no upstream and host retirement closes the live connection. It trusts the fixture CA only for 127.0.0.1; openssl generates the certificates and xvfb-run provides the display. Run it with `xvfb-run -a packages/electron/node_modules/.bin/electron --no-sandbox packages/electron/scripts/smoke-direct-session.mjs`. The runner holds the scenarios; `smoke-direct-session-upstream.mjs` serves the upstream fixture responses and binary bodies, and `smoke-direct-session-edge.mjs` owns the certificates, the HTTPS edge with its login page, the dev server and the WebSocket fixture.

## Decisions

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
