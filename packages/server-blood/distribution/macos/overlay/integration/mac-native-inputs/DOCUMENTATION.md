# Darwin OFF native inputs

Run from the staged `packages/server-blood` in the verified OFF source archive.
`inventory` follows the release dependencies of `server.main` in this workspace.
It prints each link name and its consumers. It does not certify an SDK.

```
go -C integration/mac-deps build -o "$PWD/mac-deps" .
./mac-deps inventory
go -C integration/mac-deps test -count=1 -run 'Test(Architecture|Kit)' .
```

The architecture check reads the two bun-pty files in the staged Core
`node_modules` without loading them.

## What goes into the link

* The macOS SDK provides `m`, `pthread` and `sqlite3`. The supervisor also links
  `sqlite3`. The separate Go build supplies `libocgittransport.a` and its header.
* Supply arm64 macOS dylibs for `crypto` from OpenSSL 3, `git2`, `sodium`,
  `icuuc`, `icui18n`, `sherpa-onnx-c-api` and `oc_kokoro`. Direct linkage makes
  both voice libraries startup inputs even when no voice data is installed.
* This profile requires separate `oc_piper`, `oc_espeak` and `onnxruntime`
  dylibs in the dependency closure. Include other non-system dependencies
  required by the actual builds, such as a separate ICU data library.
  The staged `include/sherpa.cpp` requires Sherpa 2.0.4.
* `server/catalog.blood` checks the Ukrainian Parakeet and Kokoro directories
  on demand. Kokoro opens `data/espeak-ng-data/phondata` relative to the parent
  of `lib`. Keep these data sets outside the kit. The staged server does not
  link the older `libtranscribe` or use its GGUF file.

## Offline acceptance

Use the disposable Apple Silicon VM specified by the OFF recipe, with
Apple Command Line Tools and macOS SDK 15 or newer. Supply a private read-only
kit of official SDK inputs and the project's matching Darwin adapters. Use
canonical absolute paths. Copy regular files only, with no links. Keep only
headers under `include/` and `lib/libNAME.dylib` files under `lib/`. Each
install name must be `@rpath/libNAME.dylib`. The final image must provide a
private run path for these libraries. This profile rejects static substitutes,
Linux hashes and unresolved non-system install names.

The separate trusted UTF-8 JSON release receipt has two objects:

* `sha256` maps every kit-relative file name, including headers, to its
  lowercase SHA-256 digest.
* `libraries` maps each dylib basename to `release`, `current` and
  `compatibility` strings. `release` is the supplier's version or a numeric
  adapter build ID. The other fields are the exact `LC_ID_DYLIB` versions
  printed by `otool -l`. They need not equal the product version.

An optional `macos` string raises the deployment floor above 15.0 to match the
kit. The SDK and the running macOS must be at least that new. Set
`MACOSX_DEPLOYMENT_TARGET` to the same value for the server and Go builds.

Obtain the receipt digest independently from the approved release record.
Never derive the trusted value from the candidate files. The OFF source
archive contains no approved Darwin receipt or complete arm64 kit.

```
env -i PATH=/usr/bin:/bin ./mac-deps accept \
  "$source_root/native" "$source_root/native.json" "$trusted_sha256"
```

Only a zero exit permits copying the verified `lib` and `include` trees to
empty staging directories before building Go. The check reads Mach-O metadata
with Go's `debug/macho` and links a disposable probe with Apple Clang. It never
runs the probe or loads the inputs. Release identities come from the pinned
receipt. The probe checks selected imports, not the full server ABI, final
loader paths, signing, Core or the supervisor. No check here authorizes launch.
