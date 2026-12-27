# Area maps

An area map tells a worker where the code of one area is, so it does not search
for it: files with a line on what each does, rules quoted with their source, how
to run and check, traps. Finding code took 35 to 42% of a worker's tokens
(measured 2026-12).

## Ownership

This module owns the maps, their freshness, the corrections workers send back
and the text a worker gets. `../orchestrator/` owns the tables. `../pools/` puts
the text into a squad task's prompt and hands over the `map` part of a worker's
report. `control.ts` wraps the control service: it runs `map.*`, expands `area`
of `session.create` and takes `map` out of an ownWork session's `report.send`.

## Invariants

- A map belongs to the primary checkout, so every worktree of a repository
  shares it. Paths are from the repository root.
- Freshness compares the map's commit with HEAD of the folder the worker starts
  in. When that folder does not exist yet (a new worktree, another branch) or is
  on another machine, and on any git failure, it reads as `unknown`, never as
  fresh.
- A path is saved only as git lists it. A pathspec that matches nothing makes
  `git diff` report no change, which would read as fresh forever.
- A git failure while finding the project is an error, never "no maps": the
  caller would look under, or write to, the worktree's own path.
- A write moves the commit to HEAD only when nothing changed or the write covers
  every changed file. A write of one file must not vouch for the others.
  `commit:"HEAD"` is the explicit way to confirm the rest.
- A worker sees at most 6,000 characters per map, corrections included.
- Only a lead, an ownWork session and a squad worker write. A subagent carries a
  copy of its parent's metadata, so `parentID` is checked first.

- `checked` holds the session that checked the map, its model and the commit it
  compared with. `map.read` gives a `checkId` over the content, the corrections
  and HEAD at that moment. A check sends it back, so it cannot vouch for a line
  or a commit the checker did not read. Fixes go in the same call.
- `writers` are the sessions that wrote since the last check, and none of them
  may check. A later edit marks the check edited, `replace` drops it, and open
  corrections refuse a check that changes nothing. Without a check, or after an
  edit, the worker is told to confirm a line before it builds on it.

## Decisions

### Why a map says who checked it, and when one is worth writing

In a trial on real fixes of a port (2026-12, nine pairs), light models wrote maps
that were accurate on the whole but shallow, with some false lines. Authors with a
map used 19% fewer tokens, all of it from fewer returns. With reviews and map
writing counted, the map side used 3% more. So the lead is told to map an area
only when five or more items queue there.

### Why the size limit has a gap

Models cannot count characters. The tool asks for 4,000 and refuses above 4,800,
naming the largest part. The remaining 1,200 hold the freshness line and the
newest corrections. Cutting a longer map on display was rejected: the worker
would not know what it lost.

### Why files merge and the other parts are replaced

A worker corrects one file and sends one file. Replacing the list would silently
drop the rest. Rules, traps and `run` have no key to merge by.

### Why a write clears the corrections and returns them

The next `map.write` is where they are folded in. A correction can arrive between
the writer's read and its write, so the answer lists what left. A bare
`commit:"HEAD"` changes no text and clears nothing.

### Why other machines only report

Maps live on the machine that owns the work. On another machine `map.*` would
read and write that machine's store, so it is refused there with a pointer to the
report. A remote squad report already reaches the owner's server. A remote
ownWork report travels as text, so its corrections join the summary for the lead
to fold in.

### Why a session's areas are in a table

The report comes from another call than the start. The session's own metadata
would have needed a new option through every layer of session creation. Rows older
than 90 days are removed when a new session starts with a map.
