# Context of agent sessions

`compaction.ts` keeps the conversation of a session that runs for an agent under 160k tokens: a lead, an `ownWork` session, a squad worker and a workflow agent. When a step of such a session ends above that, the server asks OpenCode to compact it (`POST /api/session/:id/compact`, `delivery: 'steer'`). OpenCode takes the request between two steps, one step later when the next has already begun, and a long turn goes on from the summary. The user's own chats keep OpenCode's rule.

- One request per compaction. A request that led to none is repeated after 10 minutes at the earliest.
- A turn that ends above the limit is left alone the first time: finished work needs no summary. If the session goes on and is still above it, it is compacted.
- The user's `leadsAutoCompact` setting turns this off for leads. Every other agent session is always kept under the limit.
- Sessions on other machines are left to the OpenChamber that runs there.

## Why the server asks and OpenCode's settings stay as they are

OpenCode has one compaction setting for a whole folder, so a lower limit there would also cut the user's own chats. A patch of the bundled OpenCode was built first and dropped: an app connected to a shared `opencode serve --service` never runs the bundled one. The API request works with both. Replayed on four days of one project, the limit cuts the input tokens of agent sessions about in half.
