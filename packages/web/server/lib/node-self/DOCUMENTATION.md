# What a server answers about itself to a hub

## Ownership

`GET /api/openchamber/node/status` and `GET /api/openchamber/node/projects`: what any OpenChamber server tells a hub that added it as a machine (see `../nodes/`). Both sit behind the normal `/api` auth, so a hub calls them with its `oc_client_` bearer.

## Invariants

- `status` is `{ v: 1, serverId, name, version, platform, capabilities, slots, models, satellite }`. `models` lists the `provider/model` ids this server's OpenCode offers, read from its own catalog (`readOpenCodeCatalog`) at most once a minute, without the ones its settings hide.
- The same object goes out on this server's control stream `/api/openchamber/events` as `openchamber:node.status` when `slots` or `satellite` change, at most once per 2 seconds (`status-publisher.ts`); a busy or idle change of one of this server's own sessions is what makes it look. `capabilities` lists only what this server implements; a hub uses `node.hub.v1` to tell a machine it can work with from one that needs an update.
- `slots.total` is the setting `nodeAgentSlots` (1 to 64) or, unset, `max(1, min(floor(cores / 2), floor(memory GiB / 4)))`. `slots.busy` counts busy sessions without a native parent: a subagent rides on its root and takes no slot. A session's parent is read once and kept, since it never changes.
- `projects` lists the projects registered in this server's settings with their repository identity (`../projects/repository-identity.ts`), the default branch from `origin/HEAD`, and their other worktrees. Paths use forward slashes. A project whose git cannot be read still appears, with no identity.

## No transit and the push mark

A request authenticated by a token of kind `hub` is answered from this server's own state only (`../nodes/no-transit.ts`): it gets no merged list of spaces and machines, no injected events, and a directory under `/nodes/` or `/spaces/`, the `/api/spaces/<id>/` prefix, or an upgrade naming one of them is refused with 400 `no_transit` before either dispatcher runs. When such a request admits a prompt, a command or a queued message, the session's metadata records `openchamber.via = { hub, messageId, notified: null }` with the hub's own server id from its client record; a prompt sent here directly clears the mark. The turn-end push waits for it, see *Push notifications* in `../nodes/DOCUMENTATION.md`.

## Decisions

### Why slots count root sessions and not every busy session

A subagent runs inside its root's turn and adds little load of its own; counting it would make a machine with one busy agent and three subagents look full. The measured basis for the default is four writing agents on a 10-core, 16 GB laptop, which the memory term gives.
