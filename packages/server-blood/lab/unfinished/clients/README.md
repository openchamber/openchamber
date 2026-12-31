# Main files outside the client packages

The client packages are merged with main at `ee5b826bb2`. The merge did not cover `packages/host-shared` completely, nor `scripts`. `main-files.tsv` lists 105 files whose changes on main are not fully here.

| State | Meaning |
|---|---|
| missing here | main has the file, this branch does not |
| merges cleanly | main's change applies to our version without a conflict |
| N conflicts | main and this branch changed the same lines; part of main's change may already be here in another form |
| main deleted it, still here | remove it after checking that nothing here calls it |

The merged clients type-check and pass their tests without these files. Start with `packages/host-shared`: the server and the desktop app use it. Most of `scripts/perf` and `scripts/verify` is measuring and test tooling. Some of it starts the old `packages/web` server and needs a Blood launch instead.

## Next step

Merge one file at a time. `70a9cfbab2` is the common base.

```bash
file=scripts/anti-slop.mjs   # path here
main=$file                   # third column of main-files.tsv when it is filled
git show 70a9cfbab2:$main > /tmp/base
git show ee5b826bb2:$main > /tmp/main
git merge-file --diff3 "$file" /tmp/base /tmp/main
```

Imports of `packages/web/server/lib` become `packages/host-shared/lib`. Run the file's own test afterwards. The list covers `scripts`, root configuration and the server modules clients share. It does not cover `.github`, `.agents`, `nix` or root documents.

## Gate configuration

- `oxlint.anti-slop.config.ts`: main ignores `scripts/habit-bench/project/**`. Add that line only together with `scripts/habit-bench`, which this branch does not have. Our version also applies the rules to `packages/host-shared`, keep that.
- `knip.json`: nothing to take. Main's entries point at `packages/web/src`, which lives in `packages/ui/browser` here.

## Settled, do not merge again

- `bun.lock`: package versions follow main, checked by install.
- `package.json`: package versions follow main.
- `packages/web/package.json`: packages/web keeps only what the Blood tree needs.
- `packages/web/scripts/bundle-server-runtime.mjs`: taken from main, @babel/core is resolved through packages/ui.
- `packages/host-shared/lib/nodes/windows.ts`: merged by hand with the login check.
- `packages/host-shared/lib/relay/relay-fixture.test-support.js`: the copy in packages/web is used.
- `packages/host-shared/lib/openchamber-control/secret-stand.test-support.js`: only a test of the old server needs it.
