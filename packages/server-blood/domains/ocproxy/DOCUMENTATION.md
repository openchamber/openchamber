# OpenCode session proxy

`server` authenticates the caller, validates the configured directory and supplies
the loopback port and upstream credentials. Pass GET requests to `plan` and
POST requests to `post`. They build the URL, payload and non-credential headers. A rejected plan
must stop there. Never fall back to forwarding the original URL or headers.

On `GET /api/session`, `x-openchamber-roots-only: 1` asks for the host roots
and archived children. Decide whether the upstream cursor is exhausted before
filtering. Apply the local archive overlay before removing direct children
and locally linked workflow or operator sessions. The child index itself
always reads unfiltered pages.

Work status reads `GET /api/experimental/session/{id}/asset` for both the
distinct image count and the expanded gallery. Preserve repeated type filters,
the opaque cursor and Core's response, including errors when indexing is off.
An unavailable index is different from a session with no images.

The directory pins the location selector. It does **not** isolate the records
in a shared OpenCode instance. Session IDs resolve their own locations, and
the event feed and unfiltered session list are global. The launcher must start a
private disposable OpenCode home and database for each directory and grant the
caller access to that entire instance. Only then may it set
`OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE=1` on the Blood server. This is a trusted
launcher assertion. The proxy cannot detect a shared database behind that port.

Creation pins `location.directory` and removes OpenChamber's `auto` marker.
Only a concrete model choice goes upstream. With a valid private profile the
server records an Auto switch locally. When the classifier is unavailable, the
next prompt uses the explicit `routing.json` fallback. A missing fallback stops
the send with 400. Without a valid profile the switch returns 501 and leaves
the previous model selected.

Auto sends its question through `classification_ask` to the source in the
private profile, see `domains/occlassify/DOCUMENTATION.md`. The request has a
four-second deadline, follows no redirect and carries only that source's key.
The question comes from `ocrouting`, not the original send. Only `ocrouting`
interprets categories, confidence and fallback. `jev_body` and `jev_reply` now
serve only the `ocrouting` probe.

For each available Auto question the server reads up to eight 50-message pages
from the selected session in descending order, using the authorized directory
and a shared 2500 ms budget. `History` belongs to that read only. Failures,
repeated cursors and an unfinished latest answer discard both history and the
last model. The adapter checks trust before each read and before and after the
classifier call. It also checks that the caller is still signed in, or that the
queued message may still go. A refusal stops the send, including fallback.

`History` follows web session-assist: retain the latest three turns, oldest
first. Only text blocks count as assistant text. Tool output, reasoning and
background job results are excluded. Explicit quotes, terminal attachments
and non-job synthetic context can appear in the user text. `ocrouting` limits
each user excerpt to its first 600 UTF-16 units and each answer to its first
and last 300, plus omission markers. Last model and completion time stay local
for cache decisions. `HistoryTurn.shown` is the user text without synthetic parts
that carry no attachment, such as instructions the app added. The recap and
suggestion gate sends that one.

OpenCode accepting a prompt into its inbox does
not prove which model will receive it. A competing switch must wait for the
server's check of the actual assistant model.

Prompt files must be inline data URIs.
The proxy preserves stable message IDs and never retries a write. OpenCode owns
admission, deduplication and execution. A successful prompt response confirms
admission. Read the inbox and history and follow execution events for the result.

After admission of a steer in a busy session, the client can ask Core to move
blocking work into the background. The same applies when history confirms a
waiting steer after a lost response. The server checks the current session
folder and forwards each bodyless `POST /api/session/{id}/background` once.
Core chooses the jobs because tool events can lag. Failure of this separate
request never changes prompt admission or causes the prompt to be resent.

The server passes requests to `http.PipeLane.Live`. Each belongs to one
downstream connection. The lane applies backpressure, cancels the upstream on
disconnect and aborts a truncated response. Event reads need a streaming timeout
without a total deadline. `/api/global/event` maps to `/api/event` and the
upstream owns the SSE framing. This stream does not merge space events.

Session lists and `Buffers.hide` share one registry per runtime and root.
Use a fresh `Buffers` when either changes. Hidden IDs stay out of subsequent
list and active projections. Neither this filter nor the archive overlay authorizes
access. The archive comes only from `sessions-archive.json` in an explicitly
validated disposable profile. An absent profile never selects a default home.
A null entry clears the upstream timestamp. Lists, active snapshots, session
details and opted-in `v1` message pages use `Buffers` on the live pipe. A blocking
worker cannot cancel an in-flight read when the browser disconnects. The pipe
keeps the upstream socket cancellable while it holds the JSON head and body.
Key buffers by the full connection ID including generation. On disconnect,
forget the pending head and buffers and cancel that ID in the live lane.

Each refill permits one 16 KiB piece per ready connection. This keeps large
pages below the pipe queue limit. The registry admits 64 reads with up to 64 MiB
of retained payload across them, 16 MiB per input and 32 MiB per output.
Only reads enter the registry. A browser disconnect never sends an interrupt
for an admitted prompt.
