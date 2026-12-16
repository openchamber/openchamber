# Git status transport

## Ownership

`batch.ts` coalesces HTTP Git status reads from the shared adapter. Stores keep
their own freshness and mutation revisions; the transport settles each directory
as its answer arrives. Web, Electron, hosted mobile and Capacitor use this path
through `runtimeFetch`, including relay. VS Code uses its existing native Git bridge.
`mutation.ts` attributes each status-affecting write to the runtime that sent it.

## Invariants

- Reads admitted in the same event-loop turn share a request only within one runtime, isolated
  space routing context and status mode. Batches contain at most 200 reads.
- At most two status requests are active per client. A single read uses the GET route;
  multiple reads use POST `/api/git/status/batch` with an NDJSON response.
- A server without the batch route (an older OpenChamber reached by a newer
  desktop or Capacitor client) answers 404, 405 or an HTML page. Its reads go
  back to the queue and are sent as single GETs through the same two slots, and
  that runtime and space context skip the batch route from then on. Any other
  failure stays an error.
- A single answer and each batch line pass the same status schema before they
  resolve. A body without the status shape (an older server answered a folder
  that stopped being a repository without `current`) rejects that read; it never
  reaches a store whose readers trust `GitStatus`.
- Each successful line resolves its directory immediately. A per-directory
  failure rejects only that directory. A truncated or malformed stream rejects
  remaining reads and preserves completed results.
- Runtime changes abort the stream and reject queued reads. Cache publication
  remains fenced by the adapter's existing mutation revisions.
- HTTP writes invalidate the sending runtime's adapter and store status, even
  if their replies arrive while the same path is visible on another server.
  The façade supplies invalidation only for the VS Code bridge.
- Losing a relay reply to Revert or Commit invalidates the same owner and marks
  its next successful read for reconciliation. That read uses a single GET
  with `afterIndexWrites=1` in the existing status queue. Servers that support
  the flag wait for the accepted writes before reading Git. Older servers
  return an ordinary fresh snapshot.
- Callers may already hold a background network slot. The transport never
  reacquires that slot; its own connection limit leaves capacity for search.

## Decisions

### Why batch status reads at the HTTP adapter

The command palette and background loaders all use this adapter. Coalescing here
prevents each new loader from creating another unbounded connection burst, while
keeping single-directory store and native bridge contracts intact.

### Why stream each directory

A large repository can take seconds. Waiting for the whole batch would delay
fast directories and prevent their caches and rows from updating independently.
NDJSON crosses the existing authenticated HTTP and relay paths without adding a
persistent connection or reconnect protocol.
