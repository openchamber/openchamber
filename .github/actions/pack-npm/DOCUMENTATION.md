# Release checks

Stable and Canary require two Linux archives and four desktop receipts
from the same run. Each receipt names one immutable artifact. The native
jobs check the binaries on the target architecture. The Windows check also
requires the server to import the transport functions for moves, skills
and model downloads. Shipping a DLL that exports them is insufficient.
Put the previous native npm archive into each Windows SDK as
`previous.tgz` for the installed rollback test. The first native release has
none, and the CLI check then warns that the rollback is unverified.

The npm runner needs Linux x64, Node 24, npm, Bun, jq, Bubblewrap,
util-linux, iproute2 and nested user and network namespaces. The action
packs the SDK once and checks its installed exports offline. Both channels
publish that same archive. The server packer checks the public subpath
inventory before returning a publishable tarball.

## Offline rehearsal

Use the two private pairs produced by `pack.mjs --local-split` and an
independently built `cc3aa12a9` checkout with its installed dependencies.
Keep the reference outside the release checkout. Run from the repository root:

```sh
bash scripts/check-blood-release.sh "$ARCHIVES" "$STABLE" "$CANARY" "$REFERENCE"
```

The command tests both installed packages, then migrates a reference profile
and exercises updates and rollback against an isolated registry. If `/usr/bin/npm`
is absent, set `NPM_ROOT` to the npm package containing `bin/npm-cli.js`.
The registry check also needs OpenSSL. An incomplete API fails the command
even when migration succeeds. This rehearsal does not produce public packages.
