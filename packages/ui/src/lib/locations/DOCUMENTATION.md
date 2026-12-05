# Work locations in the shared UI

## Ownership

Where a directory's work happens: on the server this window talks to (`local`), inside one of its isolated spaces (`space`), or on another machine that server forwards to (`node`). `location.ts` turns a directory into a `WorkLocation` and answers which server a directory belongs to (`upstreamKeyOf`). `traits.ts` answers what that means for a feature. `nodes-store.ts` holds the machines the server reports in the `nodes` mark of the global session list, and `liveness.ts` answers whether a directory's server can be asked now. Everything about containers themselves (the journey, grants, Apply) stays in `lib/spaces`.

## Invariants

- `nodes-api.ts` parses the machine inventory, mutations and slot status from the current runtime. The Settings list retains its last successful inventory on a failed read and starts a fresh read after a mutation so a late poll cannot undo it.
- Machine errors use server codes for translated text. An unknown code or an older server without row error codes still shows the server's message. SSH failures and missing OpenChamber commands also retain the server's diagnostic output.
- Code outside `lib/spaces` and `lib/locations` never asks "is this a space directory" or parses a directory. It asks a trait of `traitsOf(directory)`, compares `upstreamKeyOf`, or, when the code is about a space or a machine itself (its Apply button, its journey entry, its browser partition, its name on a row), reads `spaceIdOfLocation` or `nodeIdOfLocation`. The lint rule `openchamber/no-space-directory-checks` refuses an import of `isSpaceDirectory`, `spaceIdOfDirectory` or `spaceDirectoryHeaders` anywhere else.
- A trait means the same for every kind that has it. `ownServer`: requests carry the routing header and streams, terminals and batches are kept per server. `foreignDisk`: the folder is not on the host's disk, so no host probe, reveal, editor or host project lookup. `isolated`: worktrees, move, integrate, push and pull are hidden, Apply is shown. `catalog`: where providers and models come from. `liveness`: which list says the server can be asked. `windowedChildren` and `hostStatusSeed`: host-only sync shortcuts. `preview`: how a dev server opens. `warming`: the keep-warm control.
- A machine directory is the key `/nodes/<nodeId><machine path>`, `nodeId` twelve lowercase hex digits. Anything else, `/nodesX/…` or `/nodes/<not hex>/…` included, is local. A Windows machine path `C:/x` has the key `/nodes/<id>/C:/x`, and the slash before the drive letter is dropped on the way back. A machine path becomes a directory only through `directoryKeyOn(location, machinePath)`, and a key becomes a body value only through `machinePathOf(key)`; nothing else builds or takes apart a key.
- `remoteDirectoryHeaders` names a space or machine directory in `x-opencode-directory`, URI-encoded and marked as such, and nothing in VS Code, which has neither feature.
- The `nodes` mark is optional. A page without it keeps the last known machines; an empty list is authoritative and clears them; a runtime switch forgets them. `loaded` says whether any mark has been applied in this runtime, an empty one included, so "no machines" and "not read yet" stay apart: a draft aimed at a machine that a loaded list no longer holds is unavailable, one read before any list is not. One malformed machine, or a project whose key names another machine, is dropped without dropping the rest. An unchanged mark keeps the same map, so subscribers do not re-render on every head check.
- `isDirectoryOffline` is true for a stopped space and for a machine the mark lists as anything but `online`; an unknown machine is not offline, so a page that has not read the list yet still loads. `isDirectoryListIncomplete` is true while the mark of that space or machine is not `complete`, so authoritative cleanup keeps its sessions.
- A new-session draft aimed at a machine (`composer/state/machineTargetOptions.ts`) keeps that machine as its target whatever the picker lists: the project of a machine that matches no registered project resolves from the `nodes` mark, and a machine folder stays the draft's folder even when its picker entry disappears. While that machine is not `online`, or is gone from a loaded mark, the target shows as unavailable and the draft refuses to send with the reason until it is back or the user picks another place; a stopped space is different, a send starts it. Other unreachable machines are not offered. The draft's project comes from the draft itself (`keptMachineProject`: the id the sidebar gives that key), so a machine leaving the list never turns the draft into this computer's project while its folder stays on the machine. A new isolated space is offered only from a project of this computer (`foreignDisk` is false).
- A machine session's project (Work Status) is the marked project whose folder holds the session; for a worktree outside every marked folder it is the marked project of another session of the same OpenCode project on that machine (`machineProjectOfSession`), the order the sidebar's ownership index uses. With neither, only the machine is named.
- A dropped `openchamber:node-stream` marks the machine `unreachable` and its list stale; a stream that comes back marks it `online` again. The next global head read replaces both with the server's mark.
- A manually picked model is carried to another folder only when both share a catalog (`sharesModelCatalog`): the same server, or two folders that both read the host's providers. A machine has its own catalog, so a model picked on this computer is never carried to a machine, and one picked on a machine stays with that machine's folders. The remembered model of a folder is its own snapshot in the config store, keyed by the directory, which for a machine is the key.
- `useRemoteCatalogDirectory` loads and returns the catalog of a folder on another server (a space or a machine) for pickers that do not follow the active folder. Settings → Providers reads a registered project's folder and so always shows this server's providers.

## Decisions

### Why Settings marks the route kind

The inventory reports the active kind, and may list several addresses for that kind. Settings marks the group and uses the first direct address for the browser action. Direct labels contain only host and port, so the browser action infers the scheme.

### Why traits and not a kind check at each call site

A machine shares some answers with a space (another server, another disk) and differs on others (not isolated, keeps its own catalog, can be warmed). A `kind === 'space'` check at each of the hundred call sites would have to be revisited for every new kind; a trait is decided once per kind in `traits.ts`, and the call site keeps asking the question it actually has.

### Why a machine's key is a path prefix and not a separate field

UI stores, SDK clients and project ids are keyed by the directory string alone, and two machines often share a path. A prefix gives every machine directory a key no other directory has, so every existing per-directory store, cache and request keeps working, and the routing header is the one spaces already use.

### Why the mark is applied from the global list and not read separately

The server puts the machines next to the first page of the global session list, so the machines and their sessions arrive from the same answer and the sidebar never shows a machine's sessions without knowing the machine. `openchamber:node-stream` reads the global head again for the same reason: reach changes only there.
