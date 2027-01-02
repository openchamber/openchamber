# Windows direct archive

Use an offline Linux x64 build namespace with no `packages/web`, a private
HOME, Bash, Bun, Node, Go 1.27 with the modules pinned in `launcher/go.sum`,
GNU patch, Clang and LLVM 18, MinGW headers and Blood 0.0.30. Use new output
paths. Mount the SDK and compiler inputs read-only. `UI` contains `dist` and
`ui-dist.sha256` from `bun run build:blood:ui`. Mount the Blood package cache
with its `.git-*`, `.tag-*` and `.ws-*` receipts at `$HOME/.cache/blood/v1/pkgs`.

```sh
win=packages/server-blood/distribution/windows
arch=x64
bash "$win/prepare.sh" packages/server-blood "$UI" "$HOME/.cache/blood/v1/pkgs" "$STD_STORE" "$STAGE"
bash "$win/check-kit.sh" "$arch" "$KIT" "$CHECKS"
bash "$win/link.sh" "$STAGE" "$KIT" "$arch" "$BIN"
(cd packages/server-blood/integration/cli-native-session && GOOS=windows GOARCH=${arch/x64/amd64} CGO_ENABLED=0 \
  GOPROXY=off GOWORK=off go build -mod=readonly -trimpath -buildvcs=false -o "$BIN/openchamber.exe" .)
node "$win/direct.mjs" "$arch" "$CHECKS" "$UI" "$BIN" "$CORE" "$CORE_SHA256" direct.tar.gz "$BIN/openchamber.exe"
```

The frozen x64 `KIT` supplies `bin/cc`, `bin/lld-link`, `include/`, `lib/` and the Rust
linker at the path recorded in `rust-lld.path`. The target must match the
SDK, including import libraries, DLLs and UTF-8 manifest. The link rejects
unbacked libraries. `std.go` checks the compiler store digest before reading
declarations. `nt.patch` binds four NT calls to `ocdirlock/nt.c` inside the
private stage. No compiler or shared package files change.

`CHECKS` contains a reference PE, target DLLs and eSpeak data. Pin the
approved ZIP digest in `OC_WINDOWS_X64_KIT_SHA256` or
`OC_WINDOWS_ARM64_KIT_SHA256` for the selected architecture. Local builds
and CI with no x64 pin accept only `openchamber-windows-checks-2e2a7053.zip`
and require the matching prebuilt `link/` directory. Supplying `checks_sha256`
selects the raw inputs below instead.
The reference server is only an import list.
The installed server must match the requested PE machine, the fresh workflow
VM and the UI pins. The VM runs in a single-process job with a 256 MiB budget.
The Windows job cannot spawn a compatibility engine.

`CORE` is the standalone Electron bundle for the target, with `node.exe`,
`serve.mjs`, `assets/` and a complete `SHA256SUMS` with relative slash paths.
`CORE_SHA256` pins that manifest. The producer adds the native `launch.exe`
itself. The current registry is empty. A nonempty registry requires building
and pinning the guest packages first. For npm, pass the target's full native
`openchamber.exe` as the last argument. The server launcher cannot replace
that CLI. The desktop archive alone is insufficient for npm.

`link.sh` also builds `oc-cli-commands.exe` from `integration/cli-commands`.
`prepare.sh` leaves out its `calls_posix.blood` and takes the Windows calls
from `overlay/occli`. Blood lets only `std` declare extern services, so
`overlay/std/os/occli.blood` declares them. The launcher passes the command
line through an inherited pipe and gets serve, stop, restart, status and
logs back. `--launch-settings` and `--session-owners` of `openchamber.exe`
serve that program alone.

## Build the Windows transport

Use one pinned checkout and a private offline Linux environment. The x64
producer uses Go 1.27.5 including its vendored `x/sys/windows`, MinGW-w64
GCC 13.2 POSIX, Clang and LLVM 18 and GNU coreutils. ARM64 uses the Zig
Windows GNU target. The Zig linker rejects `--no-insert-timestamp`, so for
ARM64 `build-transport.sh` clears the COFF TimeDateStamp after linking.
Put the cross compiler and `llvm-readobj-18` in `PATH`.
Provide the target `KIT` with `include/git2.h`, `include/git2/`, `lib/git2.lib`,
`bin/git2.dll`, `include/sqlite3.h`, `lib/sqlite3.lib`, `bin/sqlite3.dll`,
`mingw/` and `rust-lld.path` pointing to the same `rust-lld` used to seal the SDK.
Keep the compiler, linker, bootstrap KIT paths and SDK pins identical across
rebuilds. MinGW can change PE import order when the library paths change.
`transport-source.sh` stages the checkout's adapters, Git tool lookup,
discovery and Windows filesystem code in one Go module. No previously
built transport DLL, header or import library is an input.

```sh
for pass in first second; do
  bash "$win/build-transport.sh" "$arch" "$KIT" "$WORK/$pass"
done
cmp "$WORK/first/SHA256SUMS" "$WORK/second/SHA256SUMS"
(cd "$WORK/first" && sha256sum --strict -c SHA256SUMS)
```

For a direct link use a fresh target kit with `ocgittransport.dll` in `bin/`,
`libocgittransport.h` in `include/` and `ocgittransport.lib` in `lib/`, all
from the same pass. Include the DLL, header and their manifest rows in
the Native release before approving its combined manifest. Retain the
producer directory and its original `SHA256SUMS` as `TRANSPORT` for sealing.
`sdk.sh` regenerates the import library from the verified DLL. The producer checks
the Git signatures against current cgo declarations and requires the
non-Git exports in both the DLL and header.

## Prepare the x64 or ARM64 SDK

Use a target-specific Visual Studio Developer PowerShell 7 on the approved
Windows build machine. Select exact versions from the approved toolchain
inventory. `Native` contains the DLLs listed below, `libocgittransport.h`
from the same Windows c-shared build as `ocgittransport.dll`, and their producer's
`SHA256SUMS` with lowercase digests, two spaces and bare filenames. Supply
its approved digest independently. Use `x64` or `arm64` for `$Arch` and keep
the resulting `um`, `ucrt`, `vc`, `dll`, `include`, `versions.txt` and `native.sha256` together.
Use the private SDK only on authorized builders.

```powershell
.\collect-sdk.ps1 -Arch $Arch -WindowsVersion $WindowsVersion -ToolsVersion $ToolsVersion -Native $Native -ManifestSHA256 $Digest -Output windows
```

On Linux x86_64 the same raw SDK directory for either architecture can be
assembled from pinned official sources without a Windows machine:

```sh
bash "$win/native-sdk.sh" arm64 "$WORK/windows" "$WORK/native" "$CACHE"
```

It downloads the official Windows SDK/CRT through xwin, MinGW-w64 headers,
OpenSSL, libgit2, libsodium, SQLite and the sherpa-onnx Windows package, builds
`oc_kokoro.dll` and `ocgittransport.dll` with the recipes below, and writes
`um`, `ucrt`, `vc`, `dll`, `include`, `mingw`, `versions.txt` and
`native.sha256`. `VOICE_SOURCE` and `RUST_LLD` are required; `ICU_INCLUDE`
defaults to `/usr/include/unicode` (ICU 74.2). The ARM64 transport is built
twice and compared before the directory is returned.

The Linux builder takes the following additional inputs inside the approved
SDK archive, whose SHA-256 CI checks **before** extraction:

* `windows/mingw/` contains the target MinGW-w64 UCRT headers, starting at
  `windows.h`. `windows/include/` contains the matching Git, ICU, OpenSSL,
  SQLite and sherpa-onnx headers plus `server-signals.h` alongside the collected
  transport header. The SDK builder checks Git declarations against cgo output
  from `server/git_fetch.go` and `server/git_ssh.go` and checks each DLL export.
  Keep the header and DLL in one approved manifest because the export table
  alone cannot establish the argument count of `oc_rpc_open_push`.
* `windows/dll/$arch/` holds the approved native release files `git2.dll`,
  `libcrypto-3-$arch.dll`, `libsodium-23.dll`, `oc_kokoro.dll`,
  `ocgittransport.dll`, `onnxruntime.dll`, `onnxruntime_providers_shared.dll`,
  `sherpa-onnx-c-api.dll` and `sqlite3.dll`. The transport and voice adapters
  must come from their Windows producers for this architecture. The
  import-library builder cannot convert binaries or supply missing implementations.
* `reference.zip` is the frozen x64 checks archive above. Only its eSpeak
  data and the server import list are used. Include `bin/rust-lld`, its
  shared libraries in `lib/`, Clang 18, `llvm-readobj-18` and `unzip`
  on the build host or in the SDK. Put `bin/` on `PATH` and `lib/` on
  `LD_LIBRARY_PATH` before running the SDK checks.

`oc_kokoro.dll` for Windows x64 or arm64 is built from the current `integration/kokoro-ffi`
sources and the pinned eSpeak/Piper voice source by `kokoro.sh`, using the
pinned Zig 0.17.1 archive that `awslc.sh` downloads. It exports every
`oc_kokoro_*` function declared in `server/sherpa_native.blood` and accepts the
same `VOICE-SOURCE` tree as `prepare-voice.sh`. Put its DLL and import library
into the KIT, then rebuild `checks.zip` from the KIT DLLs before linking:

```sh
bash "$win/kokoro.sh" x64 "$KIT" "$VOICE_SOURCE" "$WORK/kokoro" \
  "$HOME/.cache/openchamber/awslc/zig-0.17.1.tar.xz"
cp "$WORK/kokoro/oc_kokoro.dll" "$KIT/bin/"
cp "$WORK/kokoro/oc_kokoro.lib" "$KIT/lib/"
```

The architecture argument is optional for compatibility and defaults to x64;
use arm64 for the ARM64 DLL. The ARM64 import libraries are made with the
kit's `rust-lld` because MinGW dlltool is x64-only.

The script verifies the pinned eSpeak and Piper manifests and Zig archive. The
Windows build replaces the ICU C++ calls of `frontend.hpp` with the unversioned
ICU C API, and locates `espeak-ng-data` beside the DLL without `dladdr`.

AWS-LC for `domains/occrypt` is built on the same host by `awslc.sh` from its
pinned source with a pinned Zig and NASM, because the published x64 archive
needs the static C runtime of Visual Studio and there is none for arm64. It
needs the network once, `cmake`, `dpkg-deb` and `xz`, and takes a few minutes.
`awslc-compat.c` stands in for the few functions that Zig's runtime would add.
`awslc.sh` builds a cached one again when that file or the script changed, and `link.sh` refuses
an outdated cache with the command to run.

Before sealing the archive, run this twice with different empty `WORK`
directories. Compare `checks.zip` and `link/lib` byte for byte. Pin the
ZIP digest as `checks_sha256` for `win32-$arch` in `OPENCHAMBER_DESKTOP_SDK`.
CI repeats this step from the raw inputs and verifies the pin before linking.
Keep the generated `link` and `checks.zip` out of the raw input archive.

```sh
bash "$win/sdk.sh" "$arch" "$SDK/windows" "$SDK/reference.zip" "$WORK/link" "$WORK/checks.zip"
bash "$win/check-kit.sh" "$arch" "$WORK/link" "$WORK/checks.zip" "$TRANSPORT"
sha256sum "$WORK/checks.zip"
```

The sealing check compares the link header, import library and DLL with
the original producer receipt. CI checks the pinned SDK against the DLL in
`checks.zip` before linking, including for frozen x64. A stale frozen kit
requires a new raw SDK and checks pin. The release also checks the actual
server PE imports for moves, skill repositories and model downloads.

For a manual link, record the absolute `rust-lld` path in
`$WORK/link/rust-lld.path`, use `$WORK/link` as `KIT`, `$WORK/checks.zip`
as `CHECKS` and export the independently approved digest for the target.

## Assemble a release kit

`kit.sh` runs on Linux x86_64 from a clean checkout of the final commit. It
writes `win32-x64.tar.gz` or `win32-arm64.tar.gz` and its `.json` beside the
given staging path, and prints the `OPENCHAMBER_DESKTOP_SDK` entry on stdout:

```sh
bash "$win/kit.sh" arm64 "$OUT/win32-arm64"
```

The kit contains host tools (`bin/blood`, `bin/bun`, `bin/node`, `bin/npm`,
`bin/rust-lld`), `go/`, `gomod/`, `lib/`, `blood/pkgs`, `blood/std` and the
target `core/` with `SHA256SUMS`. x64 also carries the frozen `link/` and
`checks.zip`; arm64 carries the raw `windows/` SDK and `reference.zip`, and the
JSON includes the `checks_sha256` that `sdk.sh` produces from them. Set
`REFERENCE_ZIP`, `BLOOD_PKGS`, `VOICE_SOURCE` and `NPM_ROOT` (or `NPM_BIN`)
when they are not in the default host locations. `PREVIOUS_TGZ` is copied to
`previous.tgz` when supplied. The archive contains Microsoft CRT/SDK files
and belongs only on private release storage, never a public GitHub release.

## Prepare Core for the SDK

On Linux x64 use the checkout with frozen Bun dependencies, Bun 1.5.0,
curl, GNU tar and unzip. Run from the repository root, once per architecture,
before sealing the SDK. `SDK` is the target SDK root, one per architecture.
The output must be new. `CACHE` may be shared across successive builds.

```sh
win=packages/server-blood/distribution/windows
arch=x64 # or arm64
bun "$win/core.mjs" "$arch" "$SDK/core" "$CACHE"
OPENCHAMBER_OPENCODE_SERVER_OFFLINE=1 bun "$win/core.mjs" "$arch" "$REBUILD/core" "$CACHE"
cmp "$SDK/core/SHA256SUMS" "$REBUILD/core/SHA256SUMS"
sha256sum "$SDK/core/SHA256SUMS"
```

Pin the resulting manifest digest separately as `core_sha256` for
`win32-$arch` in `OPENCHAMBER_DESKTOP_SDK`. The offline direct build
checks that pin against the installed files. Refresh the SDK when the
Electron Core sources, dependencies or bundler change.

`core.mjs` verifies every archive before extraction, including cache hits.
Native npm packages use `bun.lock` integrity, ripgrep uses the Windows
release hash from Core 2.6.7, and Node and the Claude SDK peer use the
Node release checksums and npm integrity pinned in the producer. The
Electron bundler then runs offline in a private cache at a fixed relative
path because Bun includes the SDK path in chunk hashes. Only one build
per architecture can own that cache in a checkout.

## Launch and release checks

`bin/openchamber-server.exe` discovers Core before spawning the server. Packaging
has verified the tree, neither start does it again. Electron starts
`libexec/server.exe` directly so the pipe peer is its actual parent. Pass
`OPENCHAMBER_LOCAL_OPENCODE_BINARY` pointing to the bundled `launch.exe`.
For managed tools Blood verifies that path against its own install directory
and starts `node.exe` with the preload and `serve.mjs` directly. Its job and
stdin lease own the same process that opens the private agent pipe. Without
a preload `launch.exe` owns the Node job. Windows never adopts a process by PID.
`check-profile.mjs` uses a loopback model to check unrelated caller refusal,
`session.send` with sender attribution before and after reload, replacement
of the Node process, and `squad.list`.

When policy allows paired computers, a persistent Windows owner without
an explicit server ID uses the public signing key fingerprint from its
profile. Direct pairing needs no running Relay. `check-profile.mjs` compares
the invitation with `/health` and the public key, checks a second profile
and an explicit ID, then verifies the hub can see only itself and loses
access when the owner revokes the issuing desktop. The frozen transport
does not host Relay connections or dial a peer through Relay.

The standalone server registers the shared Pages routes. Received links and
walkthroughs use the same private NTFS folders, ACL checks and file locks as
other profile writes. Sealing, signing and the requests to the relay are
in `server/push_publication.go`, which the transport DLL carries as on Linux
and macOS, so a kit needs a DLL built from the same checkout. The sender
rechecks the administrator-only Windows policy before each request.
`check-profile.mjs` verifies the signature and decrypts both public and PIN
documents on loopback, checks archive persistence,
then updates and revokes the same links after restarting the server.

In npm `--embedded` mode, Node owns the public HTTP listener. The launcher
accepts local byte pipes only from its live parent, then connects each to
Blood's Winsock AF_UNIX listener inside a new user-only directory. This
requires Windows 10 1803 or newer and a socket path below 108 UTF-8 bytes.
An unavailable private transport fails startup. Never substitute a TCP
port: the HTTP host, cookie and callback identity belong to Node. Optional
updater and SSH calls use the parent's inherited standard pipes, separate
from HTTP and the Electron window descriptor. Loss of Node closes the job.

The Windows CLI smoke runs the shared npm consumer against `current.tgz`
before rollback. It starts without callbacks first, then tests updates and
an authenticated forward to a second loopback server. It counts the test
tree's TCP listeners, holds SSE and WebSocket open during another request
and checks that observed descendants exit after shutdown. Run the positive
LAN check only in an isolated network namespace.

The unsigned direct workflow runs on Server 2022 and 2025 x64 and Windows
11 ARM64. For Windows 10 and 11 x64 use separate, network-isolated client
VMs with native x64 Node and npm. Restore the same direct distribution
with its sibling `input/current.tgz` and `input/npm.sha256`. From the
checkout, run the matching command on each VM. The last argument checks
the workstation edition and rejects Server and emulated x64 runs.

```powershell
node packages/server-blood/distribution/windows/check-cli.mjs $env:OPENCHAMBER_DESKTOP_BLOOD_ROOT 10
node packages/server-blood/distribution/windows/check-cli.mjs $env:OPENCHAMBER_DESKTOP_BLOOD_ROOT 11
```

`OPENCHAMBER_LOCAL_PERSISTENT=1` uses `OPENCHAMBER_DATA_DIR` or
`USERPROFILE/.config/openchamber`. The profile and project must be separate.
The drive and ancestors must prevent replacement. The profile must belong to
the current account and grant access only to it, SYSTEM and Administrators.
The server checks NTFS identity, stored names, DACLs and `server.lock`.
Disposable launches still require `Temp/opencode/oc-profile-*`.

Before release, run both target builds on Windows with a fresh NTFS account.
Check first launch, relaunch with saved settings and history, refusal of a
second writer and of a junction or shared profile, managed chat, desktop
channel rotation, ConPTY, voice, workflow execution and process cleanup on
quit and forced exit. Repeat the packaged smoke after signing. The pinned
workflow executable must retain its exact bytes after the server link.
The server uses the transport DLL for session move locks, skill repository
downloads and remote model metadata. Verify all three in the linked server.
Windows still excludes the supervised Account owner, project grants and
Docker transport. Local clone and the guest release mirror still need
Windows implementations.

### Windows check notes

OpenCode starts after the server already takes requests. Node's asynchronous remover handles Windows read-only files and reports the failing leaf. The extension check covers the key the previous server kept for the extension's profile, the key the plugin inside OpenCode received, and native paths written by the previous server; Git's smart protocol over HTTP is reached through a name the server lets extensions come from. `WINE_POWERSHELL` names a folder whose `powershell.exe` does DPAPI because Wine has none; Linux runs need a private Wine prefix and loopback-only network namespace. Folders created under `C:\` are writable by every account, and a commit from somebody else arrives on a branch of its own.
