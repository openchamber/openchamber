# Synthetic component gallery

Use the installed `gallery` directory. [The lab guide](../README.md) explains preview and promotion. The shared reader at `../integration/machine.py` reads an absolute external `NSH_LAB_CONFIG` or the default machine map. On the client, set `gallery.ssh`, `gallery.root`, `bb.ssh` and `bb.root`. Each SSH target reads its own default map. The gallery worker needs absolute `local.root`, `local.base` (sealed `ad80162f` source), `local.deps` (prepared dependency tree with matching lockfile), `local.bundle` (`live_bundle`) and `local.chrome` (Chrome executable). Use a dedicated writable installation. The working folders, browser builds, reference assets, results and generated indexes stay outside version control.

## Restore without a build worker

Use the private `gallery` recovery directory from the operator's backup. Keep both it and its `SHA256SUMS` outside the installation. The source pins the inventory digest `1341466cdde3b67160d869227e94b114c50a5d2f544d9761e2197f70873c865e`. The 1,656 files include the sealed web build, golden frames, generated inputs, compiler helper, compiler settings and the search inputs. The web build contains embedded build paths and a synthetic performance transcript. Keep the archive private. No prior sweep, continuation, compiled gallery, SSH credential or candidate is needed.

1. Prepare a fresh installation using [bootstrap](../bootstrap/README.md). Use the read-only source export of tree `ad80162f4a9542c5c01107b6ef5556d1a036c0e0` and a separate writable dependency copy of the same source. In that copy, use the sealed `bun.lock` (SHA-256 `97e9e199736d24116efaf71edac5b2a7702cc75d6ef2b6acb977424b16b6fb3d`) and `bun install --frozen-lockfile` with Bun 1.4.5 on Linux x64, or restore the matching prepared Bun tree. Keep all workspace and root dependency links inside that copy. Use Node 24.22.3, ImageMagick `convert` on PATH and Chrome 158.0.8127.88, executable SHA-256 `4d7a44aee38b1a1aa1f8d52b13b76208c6230098dc9a29b47a65d3f3a9c42998`. The dependency store must include Babel parser and traverse 7.29.0 and pngjs 5.0.0.
2. Set `ARCHIVE` to the absolute recovery directory. Verify it with `python3 -B gallery/src/restore.py verify "$ARCHIVE"` from the lab root. In the bootstrap input kit, copy `tools/live_bundle` to `proof/inputs/minute-loop/live_bundle` with executable permissions. Copy `generated/packages/nsh/.nsh/rust-describe/description.json` and `deps/packages/nsh/.nsh/tsconfig.json` into the corresponding `packages/nsh/.nsh` paths under the prepared dependency root. Use `web` and `logs/web-files.sha256` for `proof/inputs/seal-final/archive/ad80162f/`. Set `local.deps` and `local.bundle` to the resulting installed paths. Never modify a sealed installation in place.
3. After installing the kit, from the installed lab root run:

```sh
python3 -B gallery/src/restore.py gallery "$ARCHIVE"
python3 -B gallery/src/prove-portable.py
cd gallery
bash src/prepare
./lab find tl-open-empty-session --json
./lab sweep
```

The restore step validates the complete archive before copying. It accepts an exact bootstrap web installation or empty destinations. It maps only the pinned dependency and helper digests to local paths and never signs unknown bytes. `prepare` regenerates the React and NSH reference manifests. `sweep` creates a new version 3 identity tied to this installed root, base, dependency paths, selection and compiled bytes. Use only the new sweep's relative folder for `GALLERY_BUILD`, then run `./lab continue "$GALLERY_BUILD"` for a new v3 continuation and `bash src/prove-identity "$GALLERY_BUILD"` for tamper controls. Moving the installation requires repeating these steps in a fresh root. Never edit old identity files or carry over `evidence`.

To restore search alone, run `python3 -B gallery/src/metadata.py "$ARCHIVE/minute-loop"` from the installed lab. The 52 `CARD.json` files retain the exact screen, card path, line numbers, state identifiers and component names used by the extractor. `states/REACH.tsv` preserves the first column in order, including duplicates; `states/count` replaces the script count. `original-sha256.json` identifies the original index, cards, fallback card and reach table. Private notes, host paths and run links are excluded. Reassembly must reproduce `screens.json` SHA-256 `db59d811ca64214932db838846bacfc771f7b90177f2ba0a1094baf5f893972d`.

For a replay worker with the gallery tools installed, `python3 -B gallery/src/restore.py replay "$ARCHIVE"` restores or verifies only the sealed web resources. A replay-only install can use bootstrap's web copy directly.

## Optional search refresh from the original source

On the client, run `python3 -B remote metadata`. The helper reads `local.proof` on the build worker, extracts only screen identifiers, file hints, line numbers and counts from `inputs/minute-loop/screens`, the state script names and `states/REACH.tsv`, and sends the validated metadata to `gallery/src/screens.json` on the gallery worker. It requires the 52 original screen cards. No state script is executed. To inspect extraction locally, pass an absolute minute-loop input directory to `python3 src/screen-meta.py`.

```sh
./lab find tl-open-empty-session --json
./lab import bb:32:tl-open-empty-session
./lab import form-dock:dock-open
```

`find` indexes the base unit registry, paired TSX fixtures, state definitions, translations and available validated observations. The `bb:` selector must map to exactly one synthetic fixture. A label match is a hint. It cannot prove that a full application screen is reachable.

## Prepare rendering

On the Linux worker provide Node 24, Bash, systemd user scopes, ImageMagick, the pinned Chrome and a matching `live_bundle`. Provision the sealed `web/OpenChamber NSH Test` tree, `logs/web-files.sha256`, trusted `logs/resources.json` for the configured paths, and the generated description and i18n inputs under `generated/packages/nsh`. Regression checks also require the sealed `golden` directory (42 JSON/PNG pairs). None of these assets, dependency installations or product sources ship with the tools.

Run `bash src/prepare` once in a fresh installation. It links the configured base, checks the web manifest and lockfile, stages a private `work` tree and builds the two references. `./lab rebuild` refreshes the references for deliberate fixture changes. Golden recording is disabled. `./lab pairs` checks the fixture registry, `./lab compare` includes the sealed app with in-memory responses, and `./lab check` runs the candidate checks. `./lab capture dock-open light` saves a single synthetic comparison. See `./lab --help` for editing and timing commands. `bash examples/run examples/switch OUTPUT` exercises an extra fixture in a disposable copy without promotion.

Use `./lab sweep` to build the broad registry. Keep the printed folder relative to the worker gallery as `GALLERY_BUILD` (the `evidence/discovery/pairs-…` directory containing `compiled`). `./lab continue "$GALLERY_BUILD"` checks compatible observations and retries missing work. Current source identities and version 3 continuation records are required. Archived earlier drivers and runs are excluded.

## Stable paint v8

On the gallery worker export `GALLERY_BUILD` as above. The default path checks the current source identity, build and selection. For an optional third argument (a private build directory), obtain `GALLERY_MANIFEST_SHA256` independently from the trusted producer and export it before running. Never derive it from the build being tested. The producer runs `find bundle react selection.json -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum > artifacts.sha256` in an isolated build folder, checks the inputs and sends the manifest digest through a trusted channel. The runner requires every file under `bundle` and `react` plus `selection.json`, with no redirected or extra files. Input plans have the shape `{"vm1":["UNIT:RECIPE"]}` with unique keys in the compiled registry.

```sh
bash src/stable-paint-v8/run.sh --check
bash src/stable-paint-v8/run.sh --controls
bash src/stable-paint-v8/run.sh plan.json evidence/new-paint
```

The driver waits for a stable unique visible target, checks the geometry across captures and measures the effect of hiding it. The controls exercise moving ancestors, changing crops and invisible graphics. The v8 driver and paint algorithm are preserved; the launcher resolves local binaries from the machine map. The manifests bind the portable helpers and the launcher separately checks the Chrome digest. Use [visual causes](CAUSES.md) to investigate differences.

`src/prove-*` scripts cover fixture provenance, marker ambiguity, visible paint, seal checks and editing. `src/controls.py` and `src/integration.py` use disposable integration stores. Standalone imports, paint observations and visual diagnostics issue no promotion verdict.
