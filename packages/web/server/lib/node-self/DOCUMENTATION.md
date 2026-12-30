# What a server answers about itself to a hub

While following an admitted squad turn, the machine carries squad requests
and reports in the hub's outbox. `workflow-agent.pool-reply` answers a pending
request from that hub only. `workflow-agent.pool-notice` delivers to a bound
worker on the same attempt. Turning agents off suppresses both directions.
The outbox rejects entries that exceed one page before writing. It drops
artifact contents on acknowledgement and withholds them from reads when the
administrator blocks file sharing. See `../pools/DOCUMENTATION.md`.

`node.squad.v1` advertises support for worker reports and permission
restrictions. It also names the envelope around Squad starts and follow-ups.
`node.squad.coordinator.v2` adds member-aware waiting to v1 decisions and results.
`node.squad.coordinator.v3` adds peer messaging and team facts.
New hubs require v3 for coordinator turns. New machines still accept v1 and v2 from
older hubs. Members retain `node.squad.v1`.
An older server rejects this action if the machine changes version between
the status read and admission. Existing turns still attach by their saved
request ID, and ordinary workflow requests keep their original format.

## Ownership

`GET /api/openchamber/node/status` and `GET /api/openchamber/node/projects`, and the projects it keeps ready for a hub (*Satellites*): what any OpenChamber server tells a hub that added it as a machine (see `../nodes/`). Both sit behind the normal `/api` auth, so a hub calls them with its `oc_client_` bearer.

It also owns this server's side of delegation: pending starts (`pending-starts.ts`), the results waiting for a hub (`outbox.ts`, `<dataDir>/dispatch-outbox.json`), and the routes `GET /api/openchamber/node/outbox`, `POST /api/openchamber/node/outbox/ack { ids }` and `PUT /api/openchamber/node/slots { total }`. It also runs workflow agents for a hub (`workflow-agents.ts`, `POST /api/openchamber/node/workflow-agent { action, input }` with the actions `workflow-agent.start | follow-up | attach | interrupt | usage`). Those four answer only a caller whose bearer is a client record of kind `hub` (403 `hub_only` otherwise), and the hub they serve is the server id from that record, never a field of the request.

## Invariants

- `status` is `{ v: 1, serverId, name, icon?, version, platform, capabilities, running, resources?, slots, models, satellite, agentsOff }`. `agentsOff` lists the server ids of the hubs whose agents this machine refuses. `models` lists the `provider/model` ids this server's OpenCode offers, read from its own catalog (`readOpenCodeCatalog`) with a one-minute cache, without the ones its settings hide. A draft Auto click uses `status?confirm=1` to bypass the model and resource caches.
- The machine owns its icon in the instance setting `nodeIcon`. Hardware detection only fills an unset value, checked again under the settings write lock. A paired hub can change it with `PUT /api/openchamber/node/icon`. Changes publish the same status event as load changes. Only the icon ID travels to hubs, which retain the last known icon for offline rows.
- The same object goes out on this server's control stream `/api/openchamber/events` as `openchamber:node.status` when `resources`, `running`, `slots`, `satellite` or `agentsOff` change, at most once per 2 seconds (`status-publisher.ts`); a busy or idle change of one of this server's own sessions is what makes it look. `capabilities` lists only what this server implements; a hub uses `node.hub.v1` to tell a machine it can work with from one that needs an update, and `node.update.v1` to tell a machine it can update from one that has to be updated on that computer once.
- `resources` contains CPU load relative to available cores, available memory and free bytes on the projects volume. Below 8 GiB of disk or 4 GiB of memory, or at 90% CPU load, the picker reports pressure. Sampling uses status reads and shares results for two seconds.
- Linux uses the smaller of host `MemAvailable` and the remaining memory in each limited cgroup, counting inactive file cache as reclaimable. CPU uses the higher of normalized host load and measured group usage divided by the smaller of available cores and the group's quota. The first reading uses host load until two counter samples exist. The reader resolves v1 and v2 mounts and membership once, reads limits on each sample and tolerates missing files. macOS uses the one-minute load average and free, inactive and speculative pages. Windows uses CPU time deltas and available physical memory. Missing measurements are null.
- `running` counts busy or retrying root sessions on this computer. Native subagents, other machines and spaces stay out of the count. Older hubs require `slots`: `busy` includes pending starts, `total` is `busy + 1`, and `free` is always 1.
- A hub whose record has `agentsOff` (`../client-auth/`) is refused on every route its agents take, with 403 `AGENTS_OFF` (`../nodes/agent-actions.ts`), so a hub that does not know the setting is refused too. `registerHubAgentGate` lets the user-only Overview, Brief, squad, answer and appearance actions through the control route. It refuses other control actions and the separate agent-action route before execution. A new route for a hub's agents goes into `HUB_AGENT_ROUTES`. The workflow agent route refuses every action but `workflow-agent.attach`. The code is the existing `refused_by_policy`, because an older hub retries a workflow agent forever on a code it does not know.
- A hub with `agentsOff` that attaches to a running workflow agent gets a failed turn in the outbox, and its outbox lists every workflow turn as failed with the `AGENTS_OFF` text and without its answer. A hub ends the agent on that. It ignores a refused attach and would wait for as long as the agents stay off. A result for one of the hub's sessions is listed as a final, failed notice with the `AGENTS_OFF` reason in place of the child's answer, so a parent waiting on it learns why and the hub closes the delegation; once acknowledged, that answer is not listed again when the agents are on. The session itself keeps running. Both routes read `agentsOff` apart from the hub's identity, so anything but a plain `false` counts as off there: a hub revoked between the two reads gets nothing.
- `node.delegation.v1` says this server accepts `remoteOwner` and `requireSlot` and keeps an outbox. `node.project-files.sealed.v1` allows a hub to verify and pin the file key during enrollment. `node.secret-answer.v1` says a hub's window can answer this server's secret cards through the hub (`../machine-work/secret-answer.ts`). `node.session-move-worktree.v1` says this server inspects branch holders during move planning (`plan-target`) and accepts `destination: 'worktree'` in move preparation (`../machine-work/intake.ts`).
- `requireSlot` requests start tracking. The legacy status counts a pending start until its root becomes busy, dispatch fails or 60 seconds pass. After resolving parents, the reader samples activity again before retiring starts. The authenticated legacy `PUT /slots` validates the old request and returns current status without writing anything. Stored `nodeAgentSlots` values are ignored.
- The outbox keeps each ID once. A write announces `openchamber:dispatch.outbox` on the own control stream. A hub pages only its own unacknowledged entries, in insertion order, and acknowledges only its own. Each page fits the hub's 8 MiB response limit and the 1,000-ID ack limit; the cursor still works after that page is acknowledged. A single entry always fits a page, since a result is cut at 50,000 characters. Acknowledged entries are kept a day; unacknowledged entries are kept 30 days.
- A workflow agent for a hub is a session of this server's own `createWorkflowAgentSessions` with `remoteOwner` from the hub's client record. `start` tracks a pending start when requested and answers once the prompt is admitted; this server then follows the turn and writes one outbox entry per turn, id from the hub and `<sessionId>:<afterIdleId>`, with the schema answer its own `openchamber_workflow_answer` took and the usage. `attach` follows a turn again unless it is already followed, so a hub that asks again after either side restarted gets the same entry.
- `<dataDir>/node-workflow-turns/` holds the machine's admission receipts,
  keyed by hub and request id. Each private file records the session,
  pre-prompt idle cursor, and whether OpenCode admitted the prompt. A
  schema answer is written there before the callback accepts it; following
  the turn after a restart reads that answer from the same receipt.
  Squad workers bind their mailbox before the prompt. A new assignment in the
  same session tracks a new start. After the turn enters the durable outbox,
  the receipt records delivery so a delayed attach or cancellation cannot
  take over a later assignment in that session.
- `workflow-agent.cancel-admission` aborts that request's admission if it
  is still running and interrupts the session its receipt names. It is a
  single best-effort call from a hub whose run stopped; nothing is kept for
  a start that arrives later.
- `projects` lists the projects registered in this server's settings with their repository identity (`../projects/repository-identity.ts`), the folder's `prefix` (its path from the repository root, `''` at the root, left out when git cannot tell), the default branch from `origin/HEAD`, and their other worktrees. Paths use forward slashes. A project whose git cannot be read still appears, with no identity and `identityUnread: true`, which tells it from one with no remote. Each carries the `icon` and `color` set here. The answer's `sidebar` (`sidebar.ts`) holds this server's sidebar sections and the hidden ones' ids, which the hub's Separate by machine lists its projects in. Its `chatsRoots` names this server's managed chats roots (the configured root and the config folder's `chats`), so the hub window places this machine's chats in its Chats list; an older hub ignores the field.

- A failed worktree or pin read sets `worktreesUnread: true` on that project. `worktrees` stays an array for older hubs. A successful read, including one with no linked worktrees, omits the flag.

## No transit and the push mark

A request authenticated by a token of kind `hub` is answered from this server's own state only (`../nodes/no-transit.ts`): it gets no merged list of spaces and machines, no injected events, and a directory under `/nodes/` or `/spaces/`, the `/api/spaces/<id>/` prefix, or an upgrade naming one of them is refused with 400 `no_transit` before either dispatcher runs. When such a request admits a prompt, a command or a queued message, the session's metadata records `openchamber.via = { hub, messageId, notified: null }` with the hub's own server id from its client record; a prompt sent here directly clears the mark. The turn-end push waits for it, see *Push notifications* in `../nodes/DOCUMENTATION.md`.

The workflow agent endpoint also checks its JSON `input.directory` for a
machine or space key. Its internal OpenCode calls use the machine's own path.

## Satellites

`satellite.ts` keeps the projects hubs asked this server to keep ready, in `<dataDir>/satellites.json` (the list per hub and the folder each identity was cloned into). `PUT /api/openchamber/node/satellite/projects` takes a hub's whole list (only from a hub token; a clone address that does not normalize to the identity it names, or that git would read as an option or a transport command, is 400 `invalid_clone_url`). The union of all hubs' lists is what this server follows; a project no hub names any more is no longer fetched, and its folder stays.

- A project this server already has under the same identity is used as it is. Otherwise it is cloned into `<nodeProjectsRoot>/<repository name>` (the setting `nodeProjectsRoot`, `~/projects` when empty; a taken folder with another repository gets `-2`, `-3`), with this server's own git and sign-in and no prompt, and registered as a project. A hub project that is a subfolder of its repository sends that folder as `prefix`, and the machine registers `<clone>/<prefix>`, so sessions start in the same folder of each new worktree; a repository without that folder is `failed`.
- The machine verifies the selected remote still matches the bound repository and fetches every 10 minutes. A session start requests the same background refresh when the last success is at least 30 seconds old; starts share a refresh already running. The fetch prunes configured remote-tracking refs and saves the default branch commit in a private ref. It leaves local branches, indexes and checkout files alone. Project registration is an upsert inside the settings write queue. A failed registration is retried against the existing clone before it can become ready. States: `cloning`, `ready`, `needs_sign_in`, `failed`, and the time of the last good fetch. A change publishes `openchamber:node.status`, including the registered project's Git-relative prefix.
- Git signs in the way the Git panel would for a new remote on this machine: the managed SSH key or account of the identity the clone dialog proposes for the URL, and otherwise the machine's existing credentials (`../git/remote-credential.ts`, shared to `satellites-git.ts` once the credential resolver exists). Either way it runs without terminal, askpass, or SSH prompts; a stored key passphrase is handed over by OpenChamber's own askpass helper, not asked. Errors are redacted with the lease's own secrets before they become the status. A clone transfers with `--no-checkout` under the credential, and the checkout runs after the credential is released, with the machine's ordinary environment, so hooks and filters never see the managed one; a remote without any commits is kept without a checkout, while one whose default branch is missing fails to clone. Fetches go to the remote's configured URL, and an address the machine's Git rewrites gets no managed credential. Each network operation has a time limit and stops its process tree on cancellation. Disabling `remoteMachines` cancels current jobs once the policy watcher notices (every 15 seconds) and prevents saved jobs from starting until the policy allows them again. Clone staging is removed after a failure or cancellation.
- Session creation uses the satellite's locally available base, falling back to the checkout's `HEAD`. With no local commit, an implicit start uses the existing directory. An explicitly requested new branch requires a local base, and an explicitly requested start ref must be available locally. The plain `POST /api/session` and the session service both preserve the chosen subfolder when making a worktree. For the plain request, the machine makes the worktree through `shareWorktreeCreation`, waits for checkout setup, and points the request at the new folder before passing it to OpenCode. Failed worktree creation gives `satellite_worktree_failed`; a failed background fetch updates satellite status.
- `GET /api/openchamber/node/projects/files/key` answers a hub with a signed public encryption key, using the same signing identity as `/health`. `POST /api/openchamber/node/projects/files/sealed-copy { sealed }` opens the file payload with the machine's private encryption key after checking the hub token and `remoteMachineFiles`. The handler checks the decoded destination and file list before writing. Its answer splits destination paths into `written` and `kept`. The older `/projects/files` and `/projects/files/copy` handlers remain for older hubs.
- All file copy handlers create missing files only. Files must be relative, ignored by Git and outside Git metadata. The sender, receiver and worktree copier refuse symlinked components. A read opens the file without following a link, refuses one with several hardlinks, checks it against its verified path, and enforces the byte limit while reading. Writes and worktree copies stage into exclusive mode-`0600` files, apply the final permissions, and check the parent's device and inode immediately before and after publication. If the check fails after publication, cleanup unlinks the published entry only if it still names the staged file. The caps are 100 files, 1 MB each and 8 MB together.
- The carry list lives in the checkout's own Git directory as `openchamber-carried-files.json`. The machine writes the list, with the new paths, before writing payloads, so a list it cannot write stops the request before any file. Paths are relative to the Git checkout so a subfolder project carries its files to the same subfolder of a new worktree. Linked checkouts have separate lists. Reads refuse files with multiple hardlinks because an ignored filename could point to Git metadata. The files are copied before setup only if the new worktree ignores them, and existing files are kept. A carry list that cannot be parsed counts as empty.

## Decisions

### Why turning a hub's agents off is not a security boundary

The machine tells a hub's agents from the person there by the route alone, and both arrive with the same token. An agent that runs a shell command on the hub can call the hub's own web API, which the hub forwards as the person, or read the stored token. So the setting stops OpenChamber's agent tools and workflows, and only revoking the hub cuts everything. Text about it says both.

Sessions that already run and schedules keep going. A schedule does not record who made it, so the machine cannot tell an agent's from the person's.

### Why the hub sends files to a separate copy route

The sealed endpoint only accepts ciphertext. Older servers answer with an update requirement and receive no file bytes; older hubs can still use the legacy handlers. The original `/projects/files` replaced destination files on older receivers, so a sender must never fall back to it.

### Known residuals

- Git ignore rules and the `remoteMachineFiles` policy are checked when a write request starts; a `.gitignore` or policy change during that one request does not stop it.
- A hub that rebinds an identity the machine already keeps with another `prefix` keeps the first folder until that satellite is removed and bound again.
- A carry list that names a file a request failed to write leaves that entry behind; a worktree made later skips the missing file.

### Why satellite sessions read the base before refreshing

Resolving a local commit before asking for a refresh lets the agent start while the network is slow or unavailable. Passing the commit as a server-only worktree input skips the ordinary source refresh and keeps the checkout on the chosen revision if refs move. The private ref retains a locally usable base across restarts and covers repositories whose default branch is excluded from their tracking refspecs.

### Why Linux also anchors project file writes to directory handles

Relative paths through Linux's verified `/proc/self/fd` keep staging, publication and cleanup anchored to the same open parent even when its name changes. Where directory-relative operations are unavailable, the server uses the verified parent path and checks its identity again after publication. This detects a late parent change and rolls back a still-identifiable write; it cannot locate a file another local process has moved out of that path.

### Why load counts root sessions

A root and its native subagents represent one assignment. Counting them separately would bias placement against agents that delegate subtasks.

### Why admission stores the idle cursor before sending but answers after

The idle cursor stays the same through a retry even if the first prompt
already finished. OpenCode accepts caller-generated ids for session
creation and prompting. Repeating the same ids lets it reconcile a crash
on either side of admission. OpenCode's native fork generates its own id, so a
restart between the fork and saving its id forks again on retry and leaves
the first fork unused (a known residual).

### Why a plain session create is redirected on the machine and not by the composer

Each client starts a session with `POST /api/session` on whichever server it talks to: the hub's window through the hub, a phone paired with the machine, the machine's own window. Making the worktree on the machine, where the checkout is, gives all of them one rule and keeps the rule where it is enforced; a composer change would cover only the windows that run the new UI and would still need the server refusal for every other caller.
