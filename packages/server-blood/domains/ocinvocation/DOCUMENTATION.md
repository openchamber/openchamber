# Managed execution

`Registry` owns admission and revocation for one managed child at a time. The launcher owns the process handle and the private transport. Serialize registry operations with process replacement and session ownership changes. Keep one instance, never a copy per request.

1. On spawn, bind a fresh private duplex channel to `Child { generation, pid, owner }`. Use a strictly increasing generation even if the OS reuses a PID. Capture that binding in the reader before `attach`. Retire before shutdown, replacement or credential rotation, and on exit, EOF or protocol failure. A restored token cannot restore this channel.
2. Only a trusted `execute(input, context)` wrapper may send an `Execution`. Take `sessionID`, `messageID`, `id` and `signal` from that context, `tool` from registration, and the normalized action and parameters from this execution. Read `signal` immediately to opt into cancellation. Use the same private channel for the reply. Never accept a second body, correlate an HTTP request by ID, or reconstruct a frame from history or event replay.
3. Before `begin(child, scope, execution, access)`, check that the process is still alive and this is its current channel. Resolve `Scope` from current session ownership, directory and claim metadata. Supply `occaller.Access` with `.Denied`, current child credential, presented authorization, local peer evidence and cancellation state. The registry constructs `.Plugin` internally and returns `.Ok(Accepted { ticket, call })`, `.Err(.Denied)` or `.Err(.Refused(reply))`. Dispatch only that returned call once. `current` checks its lifetime, never grants another dispatch.
4. On abort or completion call `end(ticket)` even on error. Cancel downstream work on revocation. Immediately before a write, under the same lock recheck process, target permissions and `current(child, ticket, fresh_scope)`. Consume cancellation frames while work runs. A disconnected or uncertain source must fail closed.

The session, assistant message and call ID identify a single execution within a generation. Reusing the tuple with a different tool or input also fails. To bound replay memory the registry refuses new frames after 65,536 distinct tuples until the child is replaced. Do not clear the registry under a running child.

## Trust boundary

The private channel authenticates the process, not individual plugins inside it. Only enable it for a trusted execution host that prevents unrelated plugins or descendants from writing to the channel. Keep ordinary HTTP callbacks denied.

The standalone Linux and macOS launchers start the packaged Node Core with a
preload. Before spawn the launcher binds a fresh Unix address: abstract on
Linux, in a new 0700 directory under `/private/tmp` on macOS. The preload
connects before loading Core. Linux checks `SO_PEERCRED`, macOS checks
`LOCAL_PEERPID` and `getpeereid` against the child handle and effective UID.
The launcher closes other peers unread. It closes the listener and removes its
path once Core is connected, or on launch failure. The address grants
no rights. The active stream is close-on-exec and belongs to one generation.

A Linux Core keeps running after a server crash. Before it connects, the
preload writes a random key to `openchamber-tools.json` (0600) in the private
`opencode` folder of the profile, with its PID and the name of the address. The
next server that takes over this Core reads the file and listens on the same
name (`duplex_resume`). The preload tries again on each call and otherwise every
0.25 to 2 seconds. That is a new generation, admitted by PID and UID like the first.

- Every connection starts with `{hello}`, a random challenge. The server answers
  with its HMAC under the key and refuses anything sent earlier. A process of
  another user that takes the name while no server runs learns only the challenge.
  The next server then cannot listen, ends the old Core and starts a new one.
- A call that was written when the server died fails with "its result is unknown"
  and is never sent again. A call that was not written yet fails at once, or after
  3 seconds when a server accepts and does not answer.
- Retiring for foreign code deletes the file before that code is evaluated. A later
  server then does not listen, so its tools stay off until Core is replaced.
- The key does not protect from other programs of the same user. They can read the
  profile and the environment of Core anyway.
- One server never listens twice for the same Core. After a protocol error the
  tools stay unavailable until the server or Core is started again.
- `opencode_mark` covers the preload and the action list, so a server never takes
  over a Core whose plugin it does not understand.

On Windows the server recognizes only its installed sibling
`opencode-server/launch.exe`. It starts the adjacent Node process directly
so the PID from `GetNamedPipeClientProcessId` must match the child it owns.
The owner-only, local named pipe has a random name and one instance. The
server pins the live process, checks for pending bytes or disconnect before
dispatch and cancels outstanding I/O on retirement. There is no reconnect.

The preload pins the managed plugin sources and retires the connection
before loading modules outside the bundled runtime and those sources.
It serializes executions across locations. Each line is one call followed
by one reply. While the call runs the only possible input is a cancellation
byte. Any readable data or hangup invalidates the gate immediately, including
during a blocking operation. The plugin waits for the reply before starting
another call even on abort. No frame or reply is retried.

On an isolated test host set `OCPROCESS_TEST_BINARY` to the absolute path
of the packaged `opencode-server/serve.mjs` or Windows `opencode-server/launch.exe` and run the native
`server/local_duplex_tests.blood` test. Without that variable it checks the
listener and, on Linux, the reconnection of a Node process. For the installed macOS app, also have a lead send a
message to a second chat, reload Core and repeat. Check the lead ID in the
target history, one copy per send and refusal from an unrelated session.
