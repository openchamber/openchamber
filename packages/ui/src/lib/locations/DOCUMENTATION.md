# Work locations in the shared UI

## Ownership

Where a directory's work happens: on the server this window talks to (`local`), inside one of its isolated spaces (`space`), or on another machine that server forwards to (`node`). `location.ts` turns a directory into a `WorkLocation` and answers which server a directory belongs to (`upstreamKeyOf`). `traits.ts` answers what that means for a feature. Everything about containers themselves (the journey, grants, Apply) stays in `lib/spaces`.

## Invariants

- Code outside `lib/spaces` and `lib/locations` never asks "is this a space directory". It asks a trait of `traitsOf(directory)`, compares `upstreamKeyOf`, or, when the code is about a space itself (its Apply button, its journey entry, its browser partition), reads `spaceIdOfLocation`. The lint rule `openchamber/no-space-directory-checks` refuses an import of `isSpaceDirectory`, `spaceIdOfDirectory` or `spaceDirectoryHeaders` anywhere else.
- A trait means the same for every kind that has it. `ownServer`: requests carry the routing header and streams, terminals and batches are kept per server. `foreignDisk`: the folder is not on the host's disk, so no host probe, reveal, editor or host project lookup. `isolated`: worktrees, move, integrate, push and pull are hidden, Apply is shown. `catalog`: where providers and models come from. `windowedChildren` and `hostStatusSeed`: host-only sync shortcuts. `preview`: how a dev server opens. `warming`: the keep-warm control.
- `locationOf` never produces `node` until a server hands out `/nodes/<id>/…` keys; until then every trait of a directory is what "is a space" said before.

## Decisions

### Why traits and not a kind check at each call site

A machine shares some answers with a space (another server, another disk) and differs on others (not isolated, keeps its own catalog, can be warmed). A `kind === 'space'` check at each of the hundred call sites would have to be revisited for every new kind; a trait is decided once per kind in `traits.ts`, and the call site keeps asking the question it actually has.
