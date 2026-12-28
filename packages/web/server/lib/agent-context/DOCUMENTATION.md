# Context of leads

`compaction.ts` keeps the conversation of a lead under 160k tokens. When a step of a lead ends above that, the server asks OpenCode to compact it (`POST /api/session/:id/compact`, `delivery: 'steer'`). OpenCode takes the request between two steps, one step later when the next has already begun, and a long turn goes on from the summary. Every other session keeps OpenCode's rule: the user's chats, `ownWork` sessions, squad workers and workflow agents, also when such a session leads others itself.

- One request per compaction. A request that led to none is repeated after 10 minutes at the earliest.
- A turn that ends above the limit is left alone the first time: finished work needs no summary. If the session goes on and is still above it, it is compacted.
- The user's `leadsAutoCompact` setting turns this off.
- Sessions on other machines are left to the OpenChamber that runs there.

## Why the server asks and OpenCode's settings stay as they are

OpenCode has one compaction setting for a whole folder, so a lower limit there would also cut the user's own chats. A patch of the bundled OpenCode was built first and dropped: an app connected to a shared `opencode serve --service` never runs the bundled one. The API request works with both.

## Why workers are left alone

The limit first covered every session that works for an agent. On a port with a 432k window (2026-12) one worker compacted 125 times in a day and a half, another 5 times on a reading task without writing anything. A worker needs the code it has read, and a summary drops it. A lead works mostly from short reports.
