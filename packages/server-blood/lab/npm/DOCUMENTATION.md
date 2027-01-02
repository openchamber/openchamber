# npm package lab

Build the modules of `@openchamber/web`, compare them with npm 2.12.1 and pack a private Stable and Canary pair. Linux x64, after `../setup.sh`. Bun 1.4.5 must be on `PATH` or where `setup.sh` puts it.

```sh
lab=packages/server-blood/lab/npm
bash $lab/modules.sh /tmp/npm-lab
bash $lab/reference.sh /tmp/npm-lab base cc3aa12a9c3dffddcc1dc313845407c6b20800d9
bash $lab/reference.sh /tmp/npm-lab main ee5b826bb2
bash $lab/compare.sh /tmp/npm-lab
bash $lab/pair.sh /tmp/npm-lab /tmp/opencode/direct.tar.gz 2.12.2-canary.20270101.1
```

| Step | Result in the work directory |
|---|---|
| `modules.sh` | `tree` with a frozen copy of the checkout, `openchamber.node`, `inst` as an installed package, `missing.txt`. `OC_KEEP_ADDON=1` keeps an addon already built, use it when nothing under `distribution/npm/native` changed |
| `reference.sh` | The JS server built from the public history |
| `compare.sh` | `results`. Arguments such as `server/lib/git` limit the run |
| `pair.sh` | `pair` with four archives and the installations `stable` and `canary`. The archive comes from `distribution/build.sh` and must have the version of `package.json`. `NPM` names another npm |

## References

`base` is the commit whose exports `distribution/npm/check-inventory.mjs` pins. The published 2.12.1 is 103 commits older. It misses fixes such as removing the UI password from the environment of OpenCode, so do not compare behavior with it. `main` is the upstream commit this tree was merged with.

To list exports against the published package, take `https://registry.npmjs.org/@openchamber/web/-/web-2.12.1.tgz`. It has 1,622 JS paths and all of them exist here. 21 names in 8 modules are gone because `main` removed them.

## How the comparison works

`layout.mjs` puts the baseline's test files beside its own build and beside our package, and Vitest runs both the same way. A test counts only when it passes on the baseline. Files with a difference run again with the tests of `main`, on `main` and on our package.

`@opencode/client` stays external in `inst`, because the tests replace it. The package from `pair.sh` bundles it.

The report puts every JS path in one group:

- `same`: imported by a test, no difference.
- `as main`: differs from 2.12.1 the way newer `main` does, or the test also fails on `main`.
- `own difference`: a defect or a test that cannot apply. Many tests replace calls of Node's `fs` or `child_process` that native code never makes.
- `not tested directly`: no test imports it. Only its import, names and types are checked. Many have a `check-*.mjs` in `distribution/npm` that takes our server directory and the reference's, `WORK/base/packages/web/build/server`.

`node report.mjs WORK ours git/routes` prints the failures of one run, `base`, `ours`, `main` or `ours-main`.

Tests with timers can fail once on a busy machine. Repeat the file before looking for a cause. Tests that start Bun need `OC_TEST_PATH` with its directory.

The scripts ran on 31 December 2026 from a fresh clone of the public repository with the working tree on top. `pair.sh` ran with an older server archive, not yet with one from the current sources. `setup.sh` was not part of that run, its tools were already on the machine.

### Layout and report notes

`layout.mjs` places test files and helpers that no build contains beside a built server, accepts either a reference or installed `packages/web` directory, and keeps test paths relative to `server/` one level deeper in a build. Types-only dependencies ship in the package and would hide the real ones from tests. `report.mjs` maps each test file to the longest module path its name starts with or its first import, and classifies tests as gone or changed in main, passing with their version of the test, or failing on main itself.
