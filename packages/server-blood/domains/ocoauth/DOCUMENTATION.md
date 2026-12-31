# OAuth attempt ownership

Use one serialized `Registry` per OpenCode runtime. Recreate it when the runtime changes. It holds private callback data in memory. Keep addresses, queries and bodies out of logs. All timestamps are integral Unix milliseconds. The adapter owns HTTP, trusted identity, config, port allocation, clocks and cryptography. The package has no capabilities.

## Machine sign-in

`machine-oauth.ts:24` uses the exact Authorization header's digest. Supply an opaque server identity with the same equality semantics in `Scope.auth`. Use the raw directory header, falling back to `query.directory` then `""`. `hub` is the server-side mark from `own-origin.ts`, independent of the hub ID. `local` comes from `isSameMachineUrl` for the upstream.

* `start` returns `Forward` for a normal POST. On `Machine`, POST the original URL and pass status and JSON to `machine`. Apply `Reply.no_store` as `Cache-Control: no-store`. Status 0 denotes transport failure.
* Call `cancel` before forwarding one DELETE, including for non-hub requests. The machine key includes identity, directory, integration and attempt. MCP removes every binding with that attempt ID.
* `claim` accepts the pasted JSON body. Missing bindings and non-hub or remote callers get 410 before body parsing. Mismatches get 400 without consuming the binding. A matching address consumes it before any I/O. GET the original path without `/callback`, retaining the query. Only `pending.confirm(status, body)` can release the destination. Fetch once with redirects disabled and a 5 second timeout, discard the response body and return `delivered(status)`. `Error.status()` maps failures. Use the existing handler's messages for `Mismatch` and `Unreachable`.

## MCP sign-in

`mcp-oauth.ts:409` requires a GET of `/api/integration/:integrationID` with the original search before a POST on `Lookup`. Preserve bytes, status and content type on `Upstream`. `Failure` means 502. Only `Named` requires directory resolution. Prefer `location[directory]`, otherwise decode the header once, preserving malformed text. A named lookup error sets `named_invalid`. Read assignments from a trusted store. A failed read is 502.

`plan` uses a zero-based round and the assignment for the configured port. On a paste policy, call `paste` with the POST result. For `Track` or `Prepare`, including paste fallback, call `supersede` and cancel returned attempts before starting a replacement. Serialize preparation through binding per server. The adapter checks config before and after allocating a free loopback port, excludes assignments, other configs and `ports()`, and replans on change. Reuse an owned free port without a collision. Persist changed assignments then update config, retaining unrelated fields. Setup failure is 502.

Pass the trusted generated assignment and an 8 second deadline to `track`. For each `Step`, DELETE `cancel` if present before following `next`. Retry with delays starting at 250 ms and doubling. `Accepted` preserves successful JSON and status. `Refuse` uses the corresponding `mcp_oauth` error from the handler. For `callback`, supply the decoded route name and raw query without `?`. Fetch the returned absolute URL with no redirects and a 10 second timeout, relaying status, content type and bytes. Listener failure is 502. Never attach credentials to either loopback request.

## Supported inputs

Use canonical HTTP or HTTPS authorization URLs, UTF-8 form parameters, explicit non-default loopback ports and canonical callback paths. The parser compares literal paths and rejects ambiguous loopback authorities, fragments, controls and backslashes. It does not implement browser URL repair, alternate IP spellings or dot segment normalization. MCP routing expects OpenChamber's generated `/api/mcp/oauth/:name/callback` path with a single safe segment. `machine_tests.blood` and `mcp_tests.blood` use synthetic JSON and returned destinations only. HTTP traces require the integrating server.
