# Control caller boundary

`admit` checks the caller and the envelope before dispatch. `.Ok` authorizes entry to the named handler only. The handler still owns the action schema, target machine and project permissions, and any resource or session ownership checks. Pass the parsed `Call.input` and canonical `Call.action` separately. Never merge input into the trusted context. `session` identifies the invoking session. `input.sessionId` may select another session.

The HTTP owner maps POST `/api/openchamber/agent-tool`, `/api/openchamber/control` and `/api/openchamber/node/agent-action` to `.Agent`, `.Control` and `.Node`. Enforce the 1 MiB JSON limit before buffering. Reject ambiguous credentials. Set `Authority` from current server evidence only, after authentication and origin, pairing and policy checks. `.Cli` and `.Human` represent authenticated owners. `.Hub` is a paired hub whose standing must still be checked before use. `allow_agents` is the current per-action peer grant.

For `.Plugin`, the host compares the socket source with loopback or the current concrete bind address. Ignore forwarded headers. Supply the active child token only in memory. Rotate it when replacing the child. `Invocation` is the live session, message, call and tool binding from the trusted execution channel. Populate worker state, tool denial, squad and fence from current metadata. If the binding cannot be verified, use `.Denied`. The token alone cannot identify an invoking session. Caller-supplied context overrides do not select a directory or a worker. For a worker report, retain the verified claim outside the request JSON and use the message and call pair as the report identity.

Serialize the final admission and target check with the write or reservation. Recheck after asynchronous work, including rotation, revocation, assignment changes and cancellation. Abort pending work on disconnect or an aborted idle event. Never replay a previous `Call` as proof of permission. `finish` formats public action results, including partial failures. An accepted dispatch does not establish delivery.

`lead.overview` and `lead.refreshOverview` belong to the authenticated panel. The agent can read `lead.board` and change a finish wake with `lead.wake`. Ignore obsolete routing fields on the brief, digest and decision log. Reject obsolete writes before dispatch so a read cannot masquerade as a successful edit. The refusal names every removed field and where its content goes now: `news` to `lead.publish`, `tracks` and `strands` to `lead.board`, `needsYou` to `questions`. An empty `news` list still reaches the lead, whose answer says that news is ignored. An empty value of any other removed or unknown field is refused too, unless the tool shares that field with other actions. An unknown field of a question card is named by its path, such as `questions[0].options[1]`.

An unqualified `squad.status` or `squad.result` with a public squad ID reads the unit. A result page can include 200 tasks. A nested message address selects a destination only. The worker's current claim still identifies the sender.

`session.list` returns ten matches by default, including filtered lists. Continue with the same filters and the last returned ID. Only `allProjects:true` spans confirmed projects. An explicit project or directory takes precedence. `session.stop` interrupts only a verified operator child in its current project. Its last partial answer and assignment stay available.

Code Mode exposes the six schedule actions through `openchamber_schedule`. The plugin expands short names such as `update` to `schedule.update` before admission. Keep the caller's directory in the invocation context. Copying it into the input would prevent the scheduler from finding a task by `taskId` outside that project. An explicit `projectId` or `directory` limits the lookup. A paired hub can probe `schedule.list` with `taskId` through the node route. That lookup returns only `projectId` and `taskId` after the peer access check.

`target(input)` reads where an action should run and returns the message for a malformed value. The handler decides whether its action accepts a target. On the control route a paired hub needs `allow_agents` for `session.create` and `models.search`, as it does for peer actions.

`registry.json` owns the action and parameter lists. Keep the peer and worker grants explicit. From the repository root run the following command and review its output before replacing `catalog.blood`:

```sh
node packages/server-blood/domains/occaller/catalog.mjs
```
