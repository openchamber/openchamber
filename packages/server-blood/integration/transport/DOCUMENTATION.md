# Linux transport checks

From the repository root, run `bash packages/server-blood/integration/transport/check.sh`.
Pass `-run TestMove` for session transfers alone. The tests use Go 1.27
under `/usr/local/go`, the Linux development kit's libgit2, Bubblewrap,
Bun and OpenSSH. They reuse compiled objects but always run the tests.

The temporary module links to read-only checkout sources. The only writable
host mount is the Go build cache. `TestMoveStore` holds a real SQLite reader
across a WAL checkpoint. `TestManagedSSH` starts `TestSSHRestart` in another
process with generated test data, so the parent suite skips that entry.

`TestSecretRestart` reopens a temporary profile in a child process after
an interrupted key replacement. Only synthetic service rows cross stdin.
To check offline workflow recovery, point `OC_TEST_WORKFLOW_VM` at an
existing `libexec/oc-workflow-vm` and pass `-run TestWorkflowResume`.
Each slice starts a new process without a JS engine descriptor.

## Relay host channel

`server/push_host_channel.go` carries frames between one relay socket and the
request dispatcher. It follows `packages/web/server/lib/relay` of the public
version, whose clients and hosts must keep working with it.

- `newHostChannel` answers the client's `hello`. `batch`, `flowControl` and
  `compact` are on only when the client sent a literal `true`, and `ready`
  repeats exactly those. The same key again gets the same `ready`; another key
  closes with 1008, other plaintext with 1011, `relay-retire` with 1000.
- Every encrypted message has the next counter. A skipped, repeated, older or
  changed one closes the channel, as does any malformed frame.
- `Receive` answers pings and handles acknowledgements. **The loop that calls it
  must not call `Send`, `Respond` or `Message`, or wait for a request body**: they
  wait for credit that only `Receive` can return. Call `RequestHead` in that loop,
  because later heads refer to earlier ones.
- `Send` copies the payload, queues it and waits while its stream has 64 KiB
  unsent. End a stream's context before `Cancel`, so no late frame can enter a
  number that is used again.
- One writer takes a frame from each stream in turn. The window starts at 64 KiB,
  grows to 1 MiB while the device keeps up and halves when delivery takes 100 ms
  longer than the best seen. When the next frame does not fit, the writer waits
  and does not skip it. Pongs pass both the queue and the window.
- An answer's head and last piece wait up to 2 ms for its end, and a heartbeat up
  to 250 ms, so a small answer costs one relay message. Clients that batch without
  `flowControl` get a repeated stream in steps of 150 ms, as before.
- Limits per channel: 4 MiB and 4,096 frames queued, 1,024 pongs, 16 MiB for one
  WebSocket message in parts, 32 MiB and 256 messages in parts together, 90 s
  without a message from the device, 30 s for its `hello`.

Peers send WebSocket messages of up to 65,565 bytes, which need a 64-bit length.
`relayReader` reads them; `readControlFrame` does not.

## Compact Relay channel

`server/push_host_compact.go` has the parts that `compact` turns on. Without it
every head and answer keeps the older form.

- Request heads may name a header set. The first one sends `headers` with a
  `headerSet` number (0 to 255), later ones send the number alone. Values for a
  single request go in `extraHeaders`. A head has at most 64 headers and all sets
  of a channel hold at most 256 KB. A malformed head or a full table fails that
  request alone.
- `KnownChunks` (frame 14) lists 6-byte big-endian hashes of JSON chunks the
  client holds, at most 16,384 per channel; a torn list closes the channel. A
  request with `x-openchamber-tunnel-reuse` may get the same header back as
  `chunks`. The body is then a SHA-256 of the full body followed by varint tags:
  `length*2` before literal bytes, or `count*2+1` and the first chunk number.
  Bodies over 8 MiB are sent whole.
- Event streams and the event WebSockets use raw deflate, one context per stream,
  one sync flush per read, without the fixed `00 00 ff ff` tail. At most four
  streams of a channel are deflated, because each context holds about 1 MB. The
  others stay plain, which their head says.
- Answers leave out headers that only a browser's network stack reads.

Gzip does not depend on `compact`: a client asks for it per request, and
compressible answers of 1 KB or more use it. The pairing answer holds a new device
token and is never compressed or matched. Clients never send compressed data.

`TestRelayChunksMatchClient` pins values from the client's `body-chunks.ts`;
change both sides together.
