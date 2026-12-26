# kit: ask who answers before a credential goes over a new connection

A window signed in to a saved server went on sending its token to that address. When a forwarded port or an address passed to another machine, that machine got the token.

`Server::expecting(id)` makes every new connection ask `GET {base}/health` first. The question carries no token and no cookie. Only a server that gives itself that id gets the request. Another one shows as a refused sign-in (`401`, `WireError::is_another_server`), and one that does not say who it is as a server that is starting (`503`).

- Not asked: over `https`, for an empty id (an older server), and when the saved headers carry a `Cookie`.
- A connection from the pool was asked when it was made.
- A server that closes the connection after each answer is dialled again, and the second connection is not asked.
- The terminal, guest and dictation sockets are not the kit's and do not ask.
- One more round trip for each new connection: about 450 ms instead of 300 for a request at a simulated round trip of 150 ms. Connections are kept for 55 s (`idle-reuse.md`), so only a request after a longer pause pays it. `what_a_request_takes_after_a_pause` measures both.
- Resetting the relay identity gives the server a new id. `Server::renamed` makes every clone expect it, and `sync::switch::server_renamed` keeps it with the saved machine.

Tests: `ext/openchamber-native/src/server_identity_tests.rs`.
