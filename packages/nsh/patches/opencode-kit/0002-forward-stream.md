# kit: stream a forwarded GET that does not end

Upstream pull request text for anomalyco/opencode-rune (not opened).

## Title

kit: add Server::forward_stream for event streams read through a connection

## Body

`Server::forward` reads a whole body, which an event stream never ends, and
`Server::preview_stream`, the kit's cancellable byte stream, is built for
previews: it sends no headers of the caller's, waits at most 20 s for the next
read and 120 s in all. A server event stream whose heartbeat comes every 25 or
30 s breaks off on the first quiet stretch, and every stream ends at two
minutes, so a client of it reconnects all the time.

`Server::forward_stream(path, headers, idle, abort, on_head, on_chunk)` reads
the body of a GET of a path of the server (never a URL) with the connection's
credential and the caller's headers minus any `Authorization`, calls
`on_head` with the status and content type, then streams 64 KiB chunks to
`on_chunk` until either returns `false` or the server ends the body. It uses
the preview agent's settings (no redirects, no idle reuse, the same resolve,
connect and header timeouts, the abortable resolver registered in the
`PreviewAbort`) except for the read deadlines: no global one, and `idle`, the
caller's longest wait for the next byte, which it sets above the stream's
heartbeat. `PreviewAbort::abort` shuts it down at once, as for previews.
