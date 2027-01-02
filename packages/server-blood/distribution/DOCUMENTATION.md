# Local Linux archive

For server edits use [the checkout commands](../DOCUMENTATION.md).
Only package checks and distribution need the steps below.

## Docker on Linux

Use the direct archive for the Docker host's architecture, with the bundled UI
and OpenCode. Put the archive alone in a directory outside the checkout. From
the repository root, with the release digest in `BLOOD_SHA256`, run:

```bash
docker build -f Dockerfile --build-arg BLOOD_ARCHIVE=direct.tar.gz \
  --build-arg BLOOD_SHA256 -t openchamber:blood "$archive_directory"
export OPENCHAMBER_IMAGE=openchamber:blood
mkdir -p -m 700 data/openchamber data/opencode/{share,state,config} data/ssh workspaces
docker compose up -d --pull never --wait
```

For offline builds, cache the three base images and place Debian's
`less_668-1_amd64.deb` or `less_668-1_arm64.deb` in the archive directory as
`less.deb`. Add `--network=none --build-arg LESS_SOURCE=local` to `docker build`.
The image checks the package against the same architecture-specific SHA-256
used for online builds.

Set `OPENCHAMBER_UI_PASSWORD` in the environment first, or use the read-only
password file mount in `docker-compose.yml`. A blank or unreadable file stops
startup even if the environment contains a password. The bind mounts must be
writable by UID 1000. Reuse them across recreations to keep the profile, chat
history, SSH key and projects. For an existing private home and a password
file, `docker-compose.blood.yml` mounts both directly.

Open `http://127.0.0.1:3000`. `OPENCHAMBER_PORT` changes both sides of the
mapping. Docker sends published traffic to the container's network interface.
The image starts `openchamber serve --foreground`, which listens on
`OPENCHAMBER_HOST`, `0.0.0.0` unless set. Without a password it refuses every
address but loopback, unless `OPENCHAMBER_ALLOW_UNAUTHENTICATED_LAN=true`. Blood
checks the profile and enterprise network policy before binding. Keep the published port on host loopback. `OPENCHAMBER_HOST=127.0.0.1`
limits access to clients in the container's network namespace. The health
probe checks the current launch ID and OpenCode readiness.

`OPENCHAMBER_OPENCODE_HOSTNAME` sets the managed Core listener separately
from the UI. It defaults to `127.0.0.1`. Use `0.0.0.0` only on a trusted
container network. Compose publishes only the UI port. Core uses a fresh
password at each launch. A non-loopback bind requires UI authentication
and permission from network policy. Invalid names fall back to loopback.
The server resolves a hostname once and uses the same IP for the listener
and its authenticated requests. An unresolved name stops startup.

Set `OPENCODE_HOST` to the external Core origin, including its port, for
example `http://core:4096` on a private Compose network. Set
`OPENCHAMBER_DOCKER_OPENCODE_PASSWORD` in Compose or `OPENCODE_PASSWORD`
with `docker run` when Core requires authentication. `OPENCODE_SKIP_START=true` also accepts
`OPENCODE_PORT` for a Core in the same network namespace. The container
never starts or restarts another Core in these modes. Mount the same projects
at `/home/openchamber/workspaces` in both containers. For chats without a
project, share `/home/openchamber/.config/openchamber/chats` as well. Keep
the rest of the OpenChamber profile private. The server checks readiness
again after a disconnect.

For a Cloudflare tunnel set `OPENCHAMBER_TUNNEL_PROVIDER=cloudflare` and
`OPENCHAMBER_TUNNEL_MODE=quick`. For `managed-remote` supply
`OPENCHAMBER_TUNNEL_HOSTNAME` and `OPENCHAMBER_TUNNEL_TOKEN`. For
`managed-local` mount the Cloudflare configuration and its credentials
under `/home/openchamber/.cloudflared` and set `OPENCHAMBER_TUNNEL_CONFIG`
if the file is named differently from `config.yml`. Use the tunnel panel
to check status, create a connection link or stop the tunnel. Enterprise
mode blocks public tunnels and external Core selection.

## Private CLI installation

Use the local npm archive from `integration/cli-package-install/pack.sh`
and its trusted SHA256 in a dedicated, new absolute prefix. On Linux x64
with `/usr/bin/npm`, run the installer built with the release host's Go 1.27:

```bash
go build -o private distribution/linux/private.go
./private "$prefix" install "$archive" "$sha256"
```

Keep the profile and project outside the prefix. Run the native CLI through
`"$prefix/current/bin/openchamber"` with the usual local profile environment.
`owner.json` starts with an empty release list. Only the installer operator
supplies local release pins there before launch. The running npm owner keeps
its original executable across updates, so retain every release until stop.
Stop all instances and prevent new launches before running:

```bash
./private "$prefix" uninstall
```

This is the CLI-managed service. The installer uses offline npm and does
not register a systemd unit. See `integration/cli-package-install` for the
isolated lifecycle check.

## Linux build space

With `--cache`, the cache directory also keeps Go packages
under a key for the compilers and system headers.
The workflow host always gets a new Blood store, so old sources can't return.
`build.sh` streams a second reproducible tar and gzip pass into `cmp` before
publishing the archive. Stage marks in stderr include a timestamp in seconds.
To see elapsed seconds per stage:

```sh
awk -F '\t' '$1=="oc-time" {if (last) printf "%.3f  %s\n", $2-last, stage; last=$2; stage=$3}' build.log
```

From `packages/server-blood`, use
`bash distribution/with-stage.sh "$source" "$inputs" bash /src/run.sh`
for a disposable wave. Both directories mount read-only at `/src` and
`/inputs`. Reuse the same verified inputs across waves. Put tools under
`/inputs/bin` and keep dependencies self-contained. Links to host paths
outside the mounts do not work. The wrapper starts in `/work` with an empty
home, private `/tmp/opencode` and loopback networking. Keep writable caches
private. Write final archives and small
proofs to `/output`, whose host path the wrapper prints. Build distribution
archives under `/tmp/opencode` first, then move them to `/output`.

For the offline Linux SDK, pass a dedicated Blood installation directory
and the Bun executable after `--toolchain`. Both mount read-only. The SDK
stays under `/inputs`. The wrapper sets PATH and the distribution paths
for `blood/pkgs`, `sdk` and `sysroot/usr`. Supply any extra build inputs
in the clean export. The host Bun cache is outside this sandbox.

```bash
bash distribution/with-stage.sh --toolchain \
  "$HOME/.local/opt/blood-0.0.30" "$(command -v bun)" \
  "$source" "$HOME/.local/share/openchamber-build/linux-x64-v4" bash /src/run.sh
```

The owner checks for 12 GiB free before staging. It removes its own scratch
on success, failure and handled signals. Pass `--keep` before the two paths
only for an explicit handoff. Record the printed path and the last consumer
responsible for removing it. After SIGKILL or a host crash, check ownership,
mounts and live references before manual cleanup. Never sweep a prefix.

The desktop preparation scripts and direct profile handoff builder take
`--run COMMAND [ARGS...]` after their inputs. The command runs with `OC_STAGE`
set. Use `--keep` instead to print the prepared path for a separate process.
Run `bash distribution/scratch-test.sh` for the small Linux cleanup check.

## Linux release runners

Use an ephemeral native runner with the toolchain below. `runner-kit.sh`
checks `OC_BLOOD_KIT` or `~/.local/share/openchamber-build/linux-ARCH-v5`,
where `ARCH` is `x64` or `arm64`. Supply `SHA256SUMS`, `blood/pkgs`, `sdk`,
`toolchain` and `sysroot/usr` with libraries under `lib/x86_64-linux-gnu` or
`lib/aarch64-linux-gnu`. The host needs `/usr/bin/node` 24 for the installed
server, npm, Go 1.27, Blood 0.0.30 and Bun 1.4.5 on PATH.

On hosted Ubuntu, set `OPENCHAMBER_LINUX_X64_KIT_URL` and
`OPENCHAMBER_LINUX_X64_KIT_SHA256` or their `ARM64` equivalents to an HTTPS
tar.gz and its trusted SHA256. Include the same kit at archive root, plus
`go/bin/go` with its Go tree and `bin` with Blood and its `std-store`, Bun,
Node and npm. The job verifies the archive before extraction. It selects
that Node for `/usr/bin/node` on disposable GitHub hosts only.

### What a Linux package must start on

The app replaced a server that Node 24 ran, so it has to start wherever Node 24
did: glibc 2.28 (Debian 10, Ubuntu 20.04, RHEL 8), kernel 4.18, any 64-bit Intel
or AMD processor, and ARMv8.0 such as a Raspberry Pi 4. `floor.sh` reads every
program and library of the finished package and refuses it when one needs a
newer glibc or was compiled for a newer processor. Copies of the app update
themselves, so raising a limit stops them for good on older systems. That is a
product decision, not a way to get a build through.

What keeps the limit:

* `BLOOD_CPU=generic` in `build.sh`. The compiler's own choice needs AVX2.
* The `toolchain` of a release kit: Clang of the host with the headers and the C
  library of RHEL 8. Blood would otherwise take the newest symbols of the host.
* Libraries from conda-forge, pinned in `libs.lock` and built for glibc 2.17.
* `integration/linux-floor.h` with a fallback for every system call newer than
  Linux 4.18. Add one there before using a new call.

The workflow engine is Bun, whose baseline build needs SSE4.2, a processor from
2009. Everything else starts without it. One prebuilt module of OpenCode needs
glibc 2.30. OpenCode starts without it, as it did in older packages.

The development kit `linux-x64-v4` has no such toolchain, so its packages are
refused. To try one on the machine that built it, set `OC_THIS_MACHINE_ONLY=1`.

### Assemble the release kits on Ubuntu 24.04 x64

Use Ubuntu Clang and Clang++ 18.1.3, `patchelf`, `readelf`, `curl`, `unzip`,
`zstd` and GNU tar. Pass the verified v4 offline inputs below. `linux-kit.sh`
uses only `blood/pkgs` with receipts and the architecture-independent voice
sources and data. It checks their manifests and downloads what `linux-kit.lock`
and `libs.lock` pin. Both kits are made on x64, the arm64 one too.

```bash
for arch in x64 arm64; do
  kit="$HOME/.local/share/openchamber-build/linux-$arch-v5"
  bash packages/server-blood/distribution/linux-kit.sh "$arch" "$inputs" "$kit"
  LC_ALL=C tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner \
    --mode='u+rwX,go-rwx' -C "$kit" -cf - . | gzip -n > "linux-$arch-v5.tar.gz"
  sha256sum "linux-$arch-v5.tar.gz"
done
```

The host that builds a release supplies only Clang 18 or newer, binutils and the
usual shell tools. Headers and libraries come from the kit. The voice libraries
of both kits are pinned in `voice-release.sha256`. Update them together with the
toolchain. For lock updates match the packages of `libs.lock` to the SHA256 in
the `repodata.json` of conda-forge, the Sherpa tarball to the SHA512 in
`bun.lock`, and use the release checksums for Blood, Go, Node and Bun.

## Build from a clean source export

Keep `bun.lock`, `packages/server-blood` and its `integration` sources in
the export. The frozen install accepts `packages/electron` without `packages/web`.
Keep `packages/electron/opencode-server`, its build scripts, `packages/host-shared`
and `scripts/lib` in that export. The Linux package includes the managed OpenCode
bundle under `libexec/opencode-server` and uses `/usr/bin/node` 24. Packaging
is offline. Supply the prefilled `packages/electron/.cache/opencode-server`
directory or point `OPENCHAMBER_OPENCODE_SERVER_CACHE` at an absolute path
to that cache. It contains the pinned Claude Agent SDK, ripgrep and target
native packages used by `bun run --cwd packages/electron prepare:opencode-server`.
The root `build`, `type-check` and `test` commands select Blood when the web
manifest is absent or `OPENCHAMBER_RUNTIME=blood` is set. Otherwise they run
the web workspace commands. To select Blood directly:

```sh
# Clean export, before installing dependencies:
bun run pack:blood:source /tmp/opencode/native.tar.gz
# Installed export, after the SDK and account-core builds:
bun run type-check:blood
bun run test:blood:shared
OPENCHAMBER_HMR_BLOOD=/tmp/opencode/blood OPENCHAMBER_LOCAL_UI_PASSWORD="$password" bun run dev:blood
```

`test:blood:shared` runs the shared source tests without runtime exclusions.
Run the [ordinary Chrome scenarios](../../../scripts/verify/DOCUMENTATION.md#blood-checks)
against a private installation with `OPENCHAMBER_HMR_BLOOD` set.
Check an unpacked Linux archive separately with `bun run test:blood:dev
/tmp/opencode/blood --server-only`. Omit `--server-only` to check Vite too.
For Electron use `bun run --cwd packages/electron package:blood /tmp/opencode/blood --check`.
The interactive Electron dev launcher still needs the web workspace.

No `.git`, `.blood`, `node_modules`, prior
`dist` or OpenCode installation is required. Build as an unprivileged user
with a writable `/tmp/opencode` and only loopback networking. The tested
Linux x86_64 toolchain is Blood 0.0.30 with its standard library, Clang
18.1.3, GCC/G++ 13.3, Go 1.27 with cgo, Node 24.22.3 and Bun 1.4.5.
`build.sh` stops at once if `bun` on PATH is another version, because
`build.sh` ships that executable as `libexec/owner-bun`.
Use GNU tar, gzip, binutils, coreutils, Bash, libgit2, OpenSSL 3, ICU,
SQLite with FTS5 trigram and libsodium development files.

Run from the root of a clean export. Set `inputs` to your own local
directory. It contains `blood/pkgs` with the locked package trees and hidden
`.git-*`, `.tag-*` and `.ws-*` receipts, and `voice` as described below.
Use a populated, writable Bun cache for the lockfile. Set `BUN_INSTALL_CACHE_DIR`
if it is outside `~/.bun/install/cache`. Put `blood` on PATH or set `BLOOD`
to its absolute path. All input paths must be absolute.

```bash
set -eu
inputs="$HOME/.local/share/openchamber-build/linux-x64-v4"
export OC_BLOOD_PACKAGES="$inputs/blood/pkgs"
export OC_VOICE_SOURCE="$inputs/voice"
if [[ -d "$inputs/sysroot/usr" ]]; then export OC_NATIVE_PREFIX="$inputs/sysroot/usr"; fi
if [[ ! -f /usr/include/openssl/ssl.h ]]; then export OC_OPENSSL_INCLUDE=/usr/include/node; fi
out=$(mktemp -d /tmp/opencode/oc-output.XXXXXXXX)
unshare --map-current-user -n --keep-caps bash -ec 'ip link set lo up
exec bash packages/server-blood/distribution/from-source.sh "$1"' _ "$out/native.tar.gz"
```

In a sandbox that already has only loopback, run `bash packages/server-blood/distribution/from-source.sh "$out/native.tar.gz"` directly.
The script installs from the frozen Bun cache with lifecycle scripts disabled,
compiles account-core and builds the Vite UI. It then invokes `build.sh`.
The install and generated files live in a private copy of the clean export.
Reuse that export for another build with a new output directory.
Compare the two archives with `cmp` using the same inputs and toolchain.

If the system lacks development libraries, extract local distribution packages
into `sysroot` with `dpkg-deb -x`. The tested Ubuntu 24.04 prefix uses
libgit2-dev and libgit2-1.7, libhttp-parser2.9, libssh2-1t64 and libsodium-dev.
The Node include fallback requires matching OpenSSL 3 headers and a system
`libcrypto.so.3`. Use `OC_OPENSSL_LIB` for an alternate linker directory.

## Combined Account image

For the managed Account host
pass `--account /absolute/path/to/core/node_modules` before the output
path to `from-source.sh` or `build.sh`. Use the unpacked Linux Core 2.7.0
dependencies, with the eight pinned `skill-*.js` chunks and no `oc-turns.mjs`.
The builder copies the tree and checks the pinned Core chunks byte for byte.
The [native host](../integration/core-native/native/main.blood) loads through
`load.cjs`, a single `require('./core.node');` statement. Bun 1.4.5 cannot
preload the addon directly. Core still runs on `libexec/owner-bun`.
The build also needs jq, SQLite development headers and the isolated Bun
workspace layout. No service URL or credential comes from the environment.
Account is off in this image. The ordinary local entry point still uses
`bin/openchamber-server`. The managed host needs a private mount at
`/opt/openchamber` and a trusted controller. Check both `SHA256SUMS` and
`ACCOUNT.sha256` before mounting the extracted tree read-only.

For the isolated ON test use `--account-loopback` with the same Core input.
Only the fixture API `http://127.0.0.1:28705` and relay `https://relay.test`
are accepted. The package builder records these in `include/oc_account.inc`.
Without either flag, `sources.sh` selects the independent `standalone/`
modules and omits the Account-only files listed in `account-files.txt`.
Keep shared operations in the checkout. Standalone modules must have unique
paths, even when the Account module is excluded from the standalone build.
The development workspace itself uses the managed graph with Account off.
`server/image.c` holds read-only image data. Guest pins, built-in metadata
and UI digests come from the trusted build, never from a runtime profile.

## Voice inputs without recognition or synthesis models

`OC_VOICE_SOURCE` contains these local inputs:

* `espeak-ng-ed530aa113046142eb5115cf2fc9157854d0ffe1/src` from the csukuangfj eSpeak NG fork.
* `phon/src` from csukuangfj/piper-phonemize at `5f92f0be450da6d26bf0321f814411b1369f1e49` and `espeak-ng-data` from its `swift-api-examples` directory.
* `sherpa/sherpa-onnx/c-api/c-api.h` from k2-fsa/sherpa-onnx at `4d40f91e0ddedf4bc7937aee5a2ca5862785a745`.
* `libonnxruntime.so` and `libsherpa-onnx-c-api.so` from the local `sherpa-onnx-linux-x64` 2.0.4 package, directly under `voice`.

The builder checks source and phoneme manifests, builds eSpeak and Piper
and verifies four libraries and two headers against `voice.sha256`.
To reuse the result, run `bash packages/server-blood/distribution/prepare-voice.sh "$OC_VOICE_SOURCE" "$inputs/sdk"` once with a new destination.
`export OC_VOICE_SDK="$inputs/sdk"` takes precedence over source preparation.
Both paths compile the Kokoro bridge from the checkout. The UI includes its
pinned Silero voice activity detector. The archive contains no dictation
or speech synthesis weights.

The host supplies a private profile. `bin/desktop` uses the packaged Core
through normal launcher discovery unless the host supplies `bin/opencode`.
Voice settings downloads the models into `speech-models` of that profile.

## Linux commands from the repository root

`bun run pack:blood:source "$out/native.tar.gz"` runs `from-source.sh` in the
clean export described above. For an existing UI, run
`bun run pack:blood "$out/native.tar.gz"` to call `build.sh` directly with
the root `dist` and `ui-dist.sha256`. Both commands accept `--account`
before the output path. Supply the same offline inputs and loopback isolation
as for the scripts.

For a trusted Linux archive of the same version, refresh just the CLI:

```sh
bun run pack:blood --from-off "$archive" "$trusted_sha256" "$out/native.tar.gz"
```

Use the SHA-256 from the original build record. This mode checks a private
copy before extraction, verifies the installed manifests and builds the C
and Go CLI from this checkout. It runs the same two archive passes and
installation checks as a fresh build. The server, UI, launcher, update
owner and Account configuration stay at the input version. Use a fresh
build for changes to those files. Repacking requires Bun 1.4.5, the built
SDK and Zod for the registry check, but no Blood compiler or web workspace.
CLI refreshes preserve the original `ui-server.sha256` when present. Older
trusted archives remain usable for whole-package rollback and CLI refresh.

To serve the packaged UI without Vite or the web server, set
`OPENCHAMBER_HMR_BLOOD` to the absolute unpacked directory under
`/tmp/opencode` and set `OPENCHAMBER_LOCAL_UI_PASSWORD` to a private password
of at least 32 bytes. `bun run start:blood` is the `dev --server-only`
entry point. It requires a package whose `bin/openchamber-native` supports
`--dev-server`. It uses a disposable profile and prints the
loopback address. `rs` restarts the server with the same profile. Stopping
the launcher removes it. `bun run dev` with the same environment uses Vite.

## Build or reuse the static UI

In a private export with the frozen dependencies installed, run the UI step
of `from-source.sh` on its own:

```sh
bun run build:blood:ui
sha256sum --strict --quiet -c ui-dist.sha256
```

The script compiles account-core and the SDK, then builds the shared Vite
entries, plugins and public assets from `packages/ui/browser`. After the
frozen install it needs no `packages/web`. Start with no root `dist` or
`ui-dist.sha256`. Keep the resulting pair together. The server pins shell
assets from this manifest and builds extensions separately in `builtins.mjs`.

To stage the same UI for either platform, run its command from the root:

```sh
node packages/electron/scripts/build-web-assets.mjs --blood-ui
node packages/mobile/scripts/prepare-web-assets.mjs --blood-ui
```

These commands only stage assets. Electron skips server compilation and
compaction. Capacitor uses `mobile.html` as its index.

With `OPENCHAMBER_RUNTIME=blood` or without `packages/web/package.json`,
`bun run build:electron` and `bun run mobile:build` stage the existing root
`dist` without a flag. Rebuild the UI in a fresh export after source changes.
The same selection applies to mobile sync and native builds. On Linux x64,
`bun run electron:build "$UNPACKED_BLOOD" --check` checks the unpacked
distribution and bundles the Electron shell. Use an absolute path because
the package command runs from `packages/electron`.

The shared asset job transports `dist` and `ui-dist.sha256` together in
`web.tar`. In Blood mode the consumer compares the checkout revision and
root package version with the producer's records, verifies the archive
digest and checks every extracted file against the manifest before replacing
the previous export. The archive digest and the UI manifest digest cover
different bytes. Only the latter belongs in `prepare-blood-release.mjs`.

For local Canary and release preparation, place the producer's `dist` and
`ui-dist.sha256` at the root of a private export. Use the manifest digest
recorded independently for that source and app version. A version change
requires a new UI build. Supply the unpacked Linux distribution produced
with that UI. A fresh server build takes a snapshot of the manifest used to
pin shell assets. After compilation it checks the staged UI against that
snapshot and records the server digest followed by the exact UI manifest in
`ui-server.sha256`. The package's `SHA256SUMS` covers the receipt. Use
trusted build outputs because checksums alone do not establish provenance.

```sh
node scripts/prepare-blood-release.mjs desktop "$UI_MANIFEST_SHA256" "$UNPACKED_BLOOD"
node scripts/prepare-blood-release.mjs android "$UI_MANIFEST_SHA256" "$UNPACKED_BLOOD"
node scripts/prepare-blood-release.mjs ios "$UI_MANIFEST_SHA256" "$UNPACKED_BLOOD"
```

Each command checks the server, its receipt and both UI trees before staging.
An archive without a receipt requires a fresh build for these commands.
Desktop prepares Electron resources. Android runs Capacitor sync for Android
only, including plugin updates. iOS runs `cap copy ios` to stage assets and
configuration without updating CocoaPods. Use a disposable export because
copy and sync can partially update the native
project on failure. Packaging, signing and publication are separate steps.

To package the server with the root `dist` and manifest:

```sh
out=$(mktemp -d /tmp/opencode/oc-output.XXXXXXXX)
bash packages/server-blood/distribution/build.sh "$out/native.tar.gz"
```

Supply a trusted Vite production output, the locked Blood packages and
cache receipts, and local copies of psychoscript 0.20.0 and acorn 8.16.0.
`distribution/sources.sh` selects the release modules from the checkout.
Both modes use the same HTTP source and lock. The script verifies a private
copy of the cache. `distribution/route-ids.mjs` checks each router before
`blood check`. A conflicting ID or unsupported registration stops the build.
For local development libraries outside the system paths set `OC_NATIVE_PREFIX`
to an absolute prefix containing `include` and `lib/x86_64-linux-gnu`.
The compiler and dependency scanner use the prefix only during packaging.
Go builds `integration/git-live-sdk/transport.go` and `server/git_fetch.go`
as one offline C archive. The generated header and `server-signals.h` are
private build inputs. Neither the archive nor Go is needed at runtime.
The shared extension builder writes the built-in registry and packages to
private staging. The SDK validator checks the extracted files.

During `resources.sh`, `builtins.mjs` builds the app's own extensions and
writes `include/oc_builtin.inc`: their public rows, the digest of every
file, the document styles and the frame policy. The files go to
`libexec/built-in-extensions` and into `SHA256SUMS`. An empty registry adds
no folder. A package the native server cannot run stops the build, and so do
built-ins together with reviewed guest packages.

`resources.sh` builds and probes the workflow interpreter before Blood
compilation and pins its digest in the staged server. The default `paired`
mode also pins `oc-workflow-engine` for compatibility. The
[private native build](../integration/workflow-off-merge/off.sh)
sets `OC_PRIVATE_WORKFLOW=native` before staging. Its launcher pins only
`oc-workflow-vm` and rejects programs that require the JavaScript engine.
Removing the engine from a paired image breaks the launcher's digest check.
The workflow choice is independent of Core and the guest catalog.

Set `OC_PRIVATE_WORKFLOW=native` before `with-stage.sh` or inside its
sandbox before invoking `build.sh`. The wrapper forwards only `paired`
or `native`. `build.sh` passes the profile as the last staging argument
because `isolated.sh` clears the environment. The release stage checks the
installed bytes against `include/automation_digest.h` before writing
`SHA256SUMS`. Native staging refuses a leftover engine in either directory.
Before compiling `server.main`, the build checks the VM and supervisor against
their generated pins and the Core addon for its Node-API entry point. The
private `native-inputs.sha256` records the selected binaries under their
installed names. The build compares the installed copies before packing.
For native replay and snapshot behavior, run `blood test runtime_tests.blood`
in `integration/native-workflow-host/src`. This does not exercise installation.

To package local services, pass absolute paths to reviewed, self-contained
SDK directories after the UI directory in `build.sh`, or after the output archive
in `from-source.sh`. For offline URL installs, set `OC_GUEST_RELEASE_POLICY`
to an absolute path outside the source export. List the reviewed directories
in release order, with `snapshot: true`, the same `origin` and each successor's
`previous` directory name in the policy. Without directory inputs no guest
image is authorized.
When reusing directories beside a `catalog.json`, set `OC_GUEST_CATALOG_SHA256`
inside the sandbox to the SHA-256 from the approved release. For new directories
the pin is optional. Both build entry points check the catalog before compiling
and check the staged bytes again. To preview the digest with the same policy
and ordered directories, run `go run integration/guest-launch/package.go --check DIR ...`
from `packages/server-blood`.
The installer uses `integration/guest-launch/package.go` to copy the
manifest, panel and service, and pin the catalog digest.
`integration/cli-native-package/build.sh` compiles the Linux CLI with GCC and
Blood, without `packages/web`. The archive includes the same executable as
`bin/openchamber` and `bin/openchamber-native`. `SHA256SUMS` covers both and
`libexec/oc-cli-commands`, which answers every command except serve, stop,
restart, status and logs. Use the private bin directory to select this CLI.
`check.mjs` runs start, status, logs, projects, restart and stop with an empty PATH.
With reviewed guest packages the installer copies `bun` next to
`libexec/server` and includes it in the checksum manifest. Blood resolves
the sibling runtime and starts the pinned service module directly.
The VM and `guest-packages` also live outside the UI. The host supplies a
private `XDG_STATE_HOME` outside the project and profile for the guest cursor.
Keep the cursor under `XDG_STATE_HOME` (or `HOME` when unset). Changing
the catalog or moving installed SDKs requires a profile migration.

The archive starts on the systems listed in "What a Linux package must start
on". The host supplies glibc, `/lib64/ld-linux-x86-64.so.2` and `/bin/sh`. The launcher works
with an empty `PATH` and preserves the caller's `PATH` for discovery and the server.
The launcher sets `LD_LIBRARY_PATH` for the server and executes it directly
so `/proc/self/exe` resolves to the server rather than the loader. No
launcher reads `SHA256SUMS`: hashing the whole package took one to two seconds
of every start. Checksums diagnose incomplete copies, not authenticity, so they
are checked where a copy is made: packaging on every system, the archive
installer, npm and the npm owner by the digest of the package, and desktop
updates by the digest in their manifest.
Use a private trusted directory. Loader paths cannot contain `:`, `;` or `$`.

Pass absolute `bin/openchamber-server` to HOST and `dist` for UI mode.
The current server accepts only isolated UI paths under `/tmp/opencode`.
`server/built-in-extensions` is separate from the public UI tree.
The script compares two archives from identical staged inputs, extracts one
into a new path with spaces and checks the loader, UI, registry, empty voice
catalog state and refusal to start with a missing library. It publishes the
requested file locally only after the checks pass. This does not test signing,
upgrades or compatibility across different host ABIs.

## Keep compiled objects between builds

Pass a private directory to `with-stage.sh`. It must come before `--toolchain`
and stay the same from one build to the next:

```sh
mkdir -m 700 /tmp/opencode/my-build-cache
bash distribution/with-stage.sh --cache /tmp/opencode/my-build-cache --toolchain ...
```

`build.sh` then keeps the Blood store of `server.main` there and compiles in
`/tmp/opencode/oc-dist.cached`. The fixed path keeps the staged source and
store together. Blood compares content, so a copied store is valid from
another path.

One build can use a cache at a time. Parallel builds need separate directories.
Compilers, the pinned dependency list and system headers and libraries select the
store, so changing any of them starts from an empty one.


### Distribution check notes

Every extension page receives the guest page whether or not a release ships its own extensions. The command needs libsodium, which the server no longer links and a clean system lacks. OpenCode starts after the server already takes requests; only the package has a given binary so the system cannot stand in for it. The address belongs to the launch, not the shell that restarts it; people put addresses in shell profiles or services and the server must start with all of them, while a disposable profile never listens on the network and starts in a home of its own. Addresses of one kind may answer under one ID when the router says so.
