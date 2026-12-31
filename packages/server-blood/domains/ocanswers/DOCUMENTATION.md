# Page and secret answers

Give `Dep { name: "ocanswers", caps: [.Fs] }` one serialized `Runtime.start(root, now_ms)`
per machine profile. The host owns the existing canonical private directory, keeps it
stable, and excludes other writers, including the web server. The only durable page
state is `render-later-pages.json` version 1. Its limit is 64 MiB. Startup quarantines
malformed envelopes and ignores invalid individual rows. Close access on startup
failure. After `needs_reload()` stop serving pages, cancel live waits and reopen from
disk. An I/O error can follow a rename, so recheck the snapshot before retrying.

## Authority and routing

Use the authenticated UI owner and live session access from CALL and SESSION.
`Access.Owner` can read all sessions. `.Session(id)` restricts a local window to
one session. `.Hub(id)` requires a named authorized session and rejects all
three secret routes. Use `.Denied` for everyone else, including agent callbacks.
No field in a request supplies permission. Gate later pages separately in isolated
spaces and check tool enablement before opening a wait.

Call `runtime.apply(access, op, input, now_ms, message_id) { effect => ... }`
with query fields for GET and a JSON object for POST. Enforce body limits before
decoding. Reject ambiguous duplicate keys and unpaired surrogates at ingress.
The host sends `Reply.status` and `Reply.body` as JSON.

| Method and suffix under `/api/openchamber/` | Op | Body limit |
| --- | --- | --- |
| GET `render/later` | `.Later` | |
| GET `secret/fields` | `.Fields` | |
| POST `render/answer` | `.Answer` | 64 KiB |
| POST `secret/answer` | `.Secret` | 512 KiB |
| POST `secret/forget-saved` | `.Forget` | 4 KiB |

The trusted tool registers `Key { session, call }` from its invocation. A key
may belong to one channel. Call `open(page, now_ms)` for `answerLater`, and
`wait(key, kind)` for `.Live`, `.Draw`, `.File` or `.Card(card)`. A false
return refuses registration. Never reuse a call ID. The host owns the live
wait promises, draw timeout and wait notifications. Cancel the matching wait
on abort or timeout with `cancel(key)`. `release(session)` ends live waits
when the turn stops. Only `deleted(session)` removes durable pages.

## Private sink

The callback runs under the same lock as registration and cancellation.
Never log the input or effects. `.Live` and `.Draw` resolve their matching
page waits. Route `.Decline`, `.Write`, `.Submit` and `.Remove` exclusively to
the secret tool for that key. No secret value enters the durable rows, UI
events, synthetic transcript or public result. Only names belong in `Card`:
`fields` are missing, `saved` are optional replacements, `global` and `both`
are subsets of `saved`, and `reused` come from session leases.

For `.Write` use `write_secret(root, random_name, value)` with a fresh 16-byte
random hex name from the host. A non-private `secrets` directory fails closed.
Resolve with only the returned path. On cancellation remove the file before
returning `.Cancelled`. Call `sweep(root, now_ms)` on startup and hourly.
For `.Submit` hand the typed values and preference lists to the private
receiver once. It owns rechecking saved values before command execution,
leases, storage, command authorization and output redaction. `.Remove` needs
an atomic comparison with the saved value originally shown. `.Changed` drops
the stale selection, `.Unavailable` leaves the wait intact for retry.
Return `.Accepted` only after taking responsibility for the effect.

## Delivery

For request-bound delivery use `answer_once` with an authenticated session
and pinned directory. It only returns a ticket to the request that commits
the answer. The optional version 1 row flag `deliveryUnknown` excludes the
message from `next` even after restart. A terminal `ack` removes the flag
and message ID together. Older hosts that ignore the flag can retry pending
messages, so do not open an unresolved profile in such a host.

For a scheduler with its own authority and upstream deduplication:

Supply a fresh OpenCode `msg_` identity on `.Answer`. Drain committed
`openchamber:render-later.updated` events with `drain()` and filter each
by session before broadcast. On UI reconnect fetch `.Later` again.
Start disconnected. Drive `reconnect()` and `disconnect()` from upstream
status and cancel outstanding I/O on disconnect. Poll `next(now_ms)` when
connected. Each ticket reserves one delivery. Recheck access and archive
state for `ticket.key.session` on every attempt. For a known state call
`post(ticket, archived)` under the lock immediately before sending. On
`.Some(body)` POST it to `/api/session/{encoded session}/synthetic`.
Use a 15 second deadline each for archive lookup and delivery. A failed
lookup must send nothing. Finish every attempt with `ack(ticket, status,
now_ms)`, using status 0 for timeout, unknown archive or transport failure.
2xx, 404 and 409 finish the delivery. Other outcomes retry with the same
message ID. Exactly one resume after a lost response relies on upstream
deduplication by that ID. Discard old runtime callbacks on restart.
