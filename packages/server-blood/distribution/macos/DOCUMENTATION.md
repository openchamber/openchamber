# Portable macOS direct image

`direct.sh` produces one standalone desktop archive per target. Use an Apple
silicon build host with Xcode 16.3 or newer selected, Go 1.27.0, Blood 0.0.30, Bun 1.4.5,
Node, GNU tar and GNU coreutils on PATH. Intel is a cross target. Use a clean
checkout with the locked Bun dependencies and `packages/sdk/dist` built.

Every file of the package starts on macOS 13, like the app itself. Blood builds
for macOS 14.4 or newer, because its threads wait with `os_sync_wait_on_address`.
`cc/clang` is the compiler Blood gets here: it names macOS 13 as the target and
links `cc.c`, which has the same calls for older systems. The native libraries
come from `../libs.sh` and need macOS 11. `mac-deps floor` reads the finished
package and refuses it when a file names a newer macOS, or when one of our
programs takes a symbol that is not in `system-symbols.txt`. Add a symbol only
after checking that macOS 13.0 has it: in the headers it is marked
`macos(13.0)` or lower, or it is in the `.tbd` files of the macOS 12 SDK.
Raising the limit stops self-updating copies on older Macs, so it is a product
decision.

Prepare each approved kit separately. `ARCH` is `x64` or `arm64`. Supply the
libraries of the target from `../libs.sh darwin-$ARCH NEW-DIRECTORY` (on Linux), original `sherpa-onnx-darwin-$ARCH` npm tarball, the
voice sources described below and a thin target Bun 1.4.5. From the repo root:

```sh
mac=packages/server-blood/distribution/macos
OC_MAC_ARCH="$ARCH" go -C "$mac/overlay/integration/mac-deps" run . libraries \
  "$KIT" --archives "$ARCHIVES" --libs "$LIBS" --voice "$VOICE" --target-bun "$TARGET_BUN"
mkdir "$KIT/blood"
cp -R "$BLOOD_PACKAGES" "$KIT/blood/pkgs"
```

`kit.sh` assembles the whole release kit, the archive that an entry of
`OPENCHAMBER_DESKTOP_SDK` names. Everything that needs no Apple tool happens on
Ubuntu x64, for both targets. Downloads are pinned in `kit.lock`.

```sh
# Ubuntu x64, clean checkout of the release commit with its dependencies installed:
bash "$mac/kit.sh" prepare x64 "$HOME/.local/share/openchamber-build/linux-x64-v4" "$OUT/x64"
# Apple silicon Mac, same commit, with the copied directory and the libraries of the target:
bash "$mac/kit.sh" finish "$IN/x64" "$LIBS"
```

`finish` prints the JSON entry with every digest. Only `url` is left to fill in.
Core carries the fingerprint of its sources, so make the kits from the commit
that is released. The Intel target uses the baseline Bun, which needs no AVX2.
`finish` has not run on a Mac yet.

Use the corresponding offline Blood package receipts. The native receipt
covers the target Bun, headers and complete dylib closure. Stage the matching
standalone Electron `prepare:opencode-server` output in `CORE_DIR` and add a
thin, standalone Node executable as `node`. Record all files including Node
in `CORE_DIR/SHA256SUMS`, using `sha256sum` with relative paths without `./`.
Obtain the two manifest digests from the independently approved input record.
`UI_ROOT` supplies `dist/`, `ui-dist.sha256` and `data/` with its manifest
and eSpeak data. The checkout supplies the built-in registry.

On an authorized signing host set `OC_MAC_IDENTITY` to the Developer ID
Application identity and `OC_MAC_TEAM_ID` to its ten-character team identifier.
Signing requires Apple's timestamp service.

```sh
bash "$mac/direct.sh" "$ARCH" "$KIT" "$NATIVE_SHA256" "$CORE_DIR" "$CORE_SHA256" \
  "$UI_ROOT" "$OUTPUT/direct.tar.gz"
```

The server pins the signed workflow pair. Signing it again invalidates those
pins. The standalone server starts managed Core with the adjacent Node and
uses the native npm update owner only under a private owner installation.
Both direct and public npm installations run the signed `bin/openchamber`
from the component beside its server. `bin/openchamber-native` is the same
file. `libexec/oc-cli-commands` answers every command except serve, stop,
restart, status and logs. Public npm updates on macOS
require stopping the server and installing the new package with npm.
The Account supervisor belongs to the separate Account build below.

The CLI records the signed image's CDHash, start time, project and log in
the private profile. It watches exit with kqueue. The daemon accepts stop
on its private Unix socket and signals itself, so a reused PID cannot be
signalled. Protected restarts keep the encrypted password in daemon memory
and its one-launch key in the profile. A password file is read again before
stopping the old server. The session helper checks the accepted TCP socket
with libproc before sending a request.
The producer unpacks the archive in a different path, verifies the complete
UI pair, native signatures, architecture, data and runtime checksums, and
runs Core's version check on a matching host before publishing the local file.
On the matching architecture it also runs the shared CLI lifecycle check
under `/private/tmp/opencode`, including login after protected restart. To
repeat it, unpack there and set `OC_MAC_CHECK_CLI=1` for `verify`.
On the other architecture, unpack the trusted archive and run
`OC_MAC_ARCH="$ARCH" OC_MAC_TEAM_ID="$TEAM" node /absolute/path/to/direct.mjs verify`
from the extracted directory. Exercise both installed apps on native hosts:
start a fresh persistent profile outside temporary storage, open a chat, use
Git, a PTY, dictation and synthesis, reconnect a window, restart the service,
check the same profile and ensure no old process remains.

## Disposable Account development input

`source.sh` prepares a disposable build input on Linux. It uses the completed
OFF build's package and UI manifest, the sibling `linux-x64-v4` dependency kit,
`lane/tools/bun-1.4.5`, jq and the Go distribution in `/usr/local/go`. It reads
only `package.json` and `packages/server-blood` from the checkout. The empty
built-in registry is the only supported configuration.

```sh
build=$HOME/.local/share/openchamber-build
bash packages/server-blood/distribution/macos/source.sh "$PWD" "$build/full-0447" "$build/mac-input"
```

Keep the printed SHA-256 of `FILES` with the source snapshot. The manifest
covers the scripts, prepared sources, assets and offline receipts. Transfer
the directory intact, including `.blood`, to a disconnected disposable
Apple silicon VM with Xcode 27 selected, macOS SDK 27, Go 1.27.0, Bun 1.4.5
and Blood 0.0.30 on PATH. Use a fresh ordinary account.
The native kit is a separate trusted input. It contains `core/`, `core.json`,
`native/` and `native.json`. Supply both manifest digests from the approved
kit record. There is no fetch step.

The input includes the verified `voice/` sources and Sherpa header. To
prepare a new kit on an offline disposable arm64 Mac, supply a local Homebrew
prefix and the original npm archives for `@opencode/pty-darwin-arm64`,
`@parcel/watcher-darwin-arm64` and `sherpa-onnx-darwin-arm64`. Versions and
digests are pinned in `integration/mac-deps/deps.lock`. From `mac-input`:

```sh
go -C packages/server-blood/integration/mac-deps run . collect \
  "$KIT" --archives "$ARCHIVES" --brew "$BREW_PREFIX" --voice "$PWD/voice"
```

For the standalone check, start in the directory containing `mac-input`:

```sh
cd mac-input
shasum -a 256 FILES
bash mac.sh --disposable-vm "$KIT" "$CORE_SHA256" "$NATIVE_SHA256"
```

`mac.sh` verifies the manifest, builds and signs the paired images before
pinning them, then checks the standalone server over loopback and restarts it
with the same disposable profile. The image contains absolute install paths.
It is for this check only and is removed on exit.

Linux and Darwin share the server, Core, guard, supervisor and Go transport.
`prepare.sh` selects Darwin's workflow VM, transport and guard build script.
It rejects any other collision with `overlay/`. The supervisor uses the periodic lease
check without epoll. Managed launch stays closed on descriptor 6.

Local clone walks the trusted directory with `O_NOFOLLOW_ANY`, checking the
volume at every step. libgit2 canonicalizes path components separately, so
both its bare snapshot and checkout use a private directory in the root-owned
sticky `/private/tmp`. A complete Darwin file-ID path identifies the held
destination stage for cross-volume copies and cleanup. If the volume cannot
resolve that path to the held directory, the
request returns 501. No user-controlled pathname replaces it. Publication
rechecks the destination parent and stage before `renameatx_np` with
`RENAME_EXCL`. The VM check requires a successful
checkout, a matching origin, refusal of a linked destination and preservation
of an occupied directory on retry.

### otool notes

`otool -L` lists a dylib's own `LC_ID_DYLIB` before its dependencies.
