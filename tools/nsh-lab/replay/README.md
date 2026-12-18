# Differential replay

Run in the installed `replay` directory. Read [the lab guide](../README.md) for integration. The adapter resolves `../integration/machine.py` from its own location. Set `NSH_LAB_CONFIG` to an absolute file outside the lab or use the default machine map. The worker needs `local.root` (installed lab), `local.proof` (toolchain), `local.base` (sealed `ad80162f` export), `local.deps` (prepared dependency tree), and `local.chrome` for browser checks. Use absolute paths. The dependency tree must already have the UI and web dependencies, Babel parser 7.29.0 and esbuild 0.28.0 in the Bun store layout. No install runs here.

## Prepare and compare

```sh
node prepare.cjs
./lab check
./lab strict
./lab run queue --disk
./lab check --scenario "$PWD/examples/order.cjs"
```

Prepare once, with no candidate environment. It replays the four synthetic scenarios against the sealed source and writes a new read-only `baseline.json` only when **all** trace and effect hashes match `expected.json`. It refuses to replace a baseline. Never update expectations to accept an edit. Keep generated files outside version control.

`check` compares with the pinned behavior, including any pre-existing differences. `strict` and `run` fail on a difference between React and NSH. `draft`, `queue`, `reconnect` and `activity` use isolated module instances, controlled time and synthetic stores. `--disk` on `queue` exercises HTTP and persistence. `control` drops an edit to check the detector. `proof`, `bench`, `restart`, `scale` and `isolate` are worker experiments. Use `./lab --help` for arguments. Exit 1 identifies a regression or divergence; setup failures exit 2.

An external CommonJS scenario is trusted code outside the candidate. Export a short `name` and async `run` using the supplied virtual clock, queue request helper and labeled `expect` calls. See [the order example](examples/order.cjs). For composed runs use the parent CLI's `replay --from-run` route. Only the integration checker supplies the candidate digest, changed paths and base source. An input hash or an imported file alone cannot earn coverage. `coverage.cjs`, `delta.cjs` and `probe.cjs` check eligible expressions and require the instrumented trace to match the ordinary run. `prove-slots.cjs`, `prove-multi.py`, `prove-delta.py` and `prove-identity.py` exercise coverage, input immutability and minimization.

## Synthetic browser and Drive

Provision `web-files.sha256` and `sealed/web/OpenChamber NSH Test` separately. The manifest is pinned by `site.cjs`. Use only synthetic inputs. `./lab browser --site "$PWD/sealed/web/OpenChamber NSH Test"` checks delivery and recovery; `activity-browser` checks live status. `serve` exposes the fixture on loopback until stopped. These commands do not measure a candidate UI.

The OpenCode **2.6.0** Drive scenario now lives in [drive/](drive/). On the replay worker, configure `local.drive` as the absolute path of the pinned Linux executable and `local.chrome` as the Chrome executable in its own installation directory. Use Node 24, Bubblewrap, GNU coreutils and the prebuilt dependency tree including SDK, account-core and built-in extensions.

```sh
bash drive/drive-260-run.sh stream-paragraphs paragraphs
bash drive/drive-260-run.sh stream-plain plain
node drive/check-buffering.cjs stream-plain/evidence/plain/result.json
```

Run the last command separately after `plain` exits 1. Keep that exit code: streaming requires all three pre-finish frames. The separate control describes the sealed renderer's buffering. It accepts only three exact ordered deltas on one part before finish, zero visible fragments at the three checkpoints, then one exact answer on screen and in the stored assistant message. A missing delta, a browser error, a partial render, duplicate reply or a successful stream fails the buffering control. Keep the screenshots and both verdicts.

For an independent Linux x64 installation, obtain `opencode-linux-x64.tar.gz` from the official `anomalyco/opencode` GitHub release `v2.6.0`. Verify archive SHA-256 `140fc95561a32f527cd2508b5e4929df080c218d49865e8b87e11676e0d54541`, extract only `opencode` and verify executable SHA-256 `ec9508cf530fc83a9b438eac6e2ce150f8684b557a52c94fa5ee535b4baf26b7`. The simulated provider uses the public OpenAI-compatible URL intercepted by Drive 2.6.0. A placeholder host bypasses interception. Keep `--unshare-all`, loopback verification, `OPENCODE_SIMULATE=1` and the dummy key; never supply credentials.

Use a fresh output name each time. The launcher checks the binary SHA-256, extracts the CDP helper from `browser.cjs`, and runs in a private namespace with loopback only, an in-memory database and a simulated provider. It checks the CLI version and all 1,476 sealed assets. No download, real provider or user configuration is needed. Raw process logs stay in sandbox tmpfs. Inspect `OUTPUT/evidence/CASE/result.json`, the three pre-finish images, the final image and network timestamps. `paragraphs` completes one block per chunk. `plain` can fail the pre-finish assertion if the renderer holds an incomplete paragraph. Successful delivery alone does not establish visible streaming. Remove the private evidence when finished.
