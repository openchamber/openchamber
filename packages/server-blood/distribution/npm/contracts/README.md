# Server wildcard declarations

These are public declaration inputs for paths without an existing shared
declaration. The reference is `@openchamber/web` 2.12.1, checked against
`cc3aa12a9`. The SHA-256 of the reference tarball is
`467961c88204ff2b9f2102b2d062f94a68c39f4be05a53b83f3899755e693364`.
Only `.d.ts` files under this directory enter `build/server`. Neither the
reference tarball nor a web server checkout participates in the build.

`build-subpaths.mjs` gives these contracts precedence over inferred types
from native bindings. `build-contracts.mjs` rejects duplicate destinations.
Keep named types and overloads here when a boundary gains an implementation.
When moving a contract to a shared client, remove its duplicate here and
check the declaration emitted by the shared build.

The published declarations include unresolved inferred names. Use the
corresponding SDK, provider or callback types for those positions. Keep
ambient declarations opt-in. A standalone import must resolve its own types
without loading unrelated augmentations.

Run `node packages/server-blood/distribution/npm/check-contracts.mjs` with
the Stable and Canary web tarball paths. It checks named imports against the
recorded inventory and compiles isolated consumers with and without the
opt-in declarations. Runtime exports are checked separately by the packer.
