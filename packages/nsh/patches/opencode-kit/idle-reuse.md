# kit: keep idle connections for 55 s

The kit dropped a connection after 4 s without a request, so each click after a pause paid a round trip for a new one. It now keeps them for 55 s. The OpenChamber server keeps them for 125 s, a proxy usually for 60 or more.

A network may drop an idle connection without a word. Writing to it still works and nobody answers. So a connection that was idle for more than 4 s is asked `GET /health` first, without a token or a cookie:

- With a `GET` or `HEAD` the question goes in the same breath, so a live connection saves the whole round trip.
- Any other request waits for the answer, which takes as long as a new connection did. It is written only to a connection that has just answered, so it never reaches a server twice.
- No answer within 2 s: the connection and all others of that time are dropped, and the request goes once more over a new one. The limit is for the question alone, so a slow answer to the request itself is waited for as before.

`client/kept.rs`; tests in `ext/openchamber-native/src/idle_reuse_tests.rs`. Event streams, previews and uploads have connections of their own and keep none.
