# Terminal ownership

The server authenticates every request and upgrade, validates the canonical
directory, owns the socket and passes unmasked binary messages to `receive`.
The registry defaults to the launch directory. The server may pass a freshly
authorized directory to create or restart a terminal. The registry checks it
against the request and stores it per terminal for restart, action deduplication,
listing and cleanup. Only share it between clients entitled to all its
terminals. The directory is a launch location, not a filesystem sandbox.

The managed `openchamber_terminal` tool requires `agentTerminalToolEnabled`
at registration and on each call. `terminal.list` uses the caller's folder
unless given a directory. It never uses the unfiltered HTTP listing. Each
entry includes `terminalId` and the older `sessionId`. `terminal.read` prefers
`terminalId` and returns the last 32768 bytes of plain text by default, up to
262144. It skips partial UTF-8 characters and a partial first line when a
following line remains. `retainedBytes` counts the stored replay before text
conversion. Either history eviction or the byte limit sets `truncated`.
Inside Code Mode a refusal throws so a script can stop or catch it.

The registry serializes PTY access and queues the snapshot under the same lock
as live events. `poll` returns one binary payload, `None` when idle and an
empty payload when the server should close the socket. Call `disconnect` even
on transport errors. Keep calling `tick` without sockets to drain output,
advance partial writes, reap exited shells and retire idle sessions. The last
`release` consumes remaining PTYs. Explicit `shutdown` also stops admission
through outstanding shares.

Launch uses `EnvPolicy.Clear` and an allowlist. Adding a parent variable here
exposes its value to every terminal command. The POSIX shell and PATH come
from the server launch environment. `create_request` and `restart` accept a
prepared environment in its place, built from `host_env` and the project's
variables. The registry still sets TERM, COLORTERM, COLORFGBG and SHELL.
`create_request` accepts interactive and command launches, validates the requested directory against the grant and
deduplicates live project actions by action ID within that directory. Only a
successful launch retires exited action records. The command stays private.
Only interactive terminals restart. The registry replaces the child after a
successful spawn and emits `restarted` on the existing sequence.

An attachment requesting `z: 1` gets a gzip snapshot tagged `0x02` when the
encoded JSON is at least 4096 bytes. Other frames use `0x01`. Replay omits
terminal queries. Raw output still includes them. The registry answers colour,
device and mode queries even without an attachment.

On Windows the PTY driver runs each shell in a ConPTY and a Job Object. Close,
restart, force-kill and shutdown terminate the Job, so descendants end with the
shell and get no grace period. Exit is reported only after the driver sees EOF:
ConPTY can flush the last lines after the process is gone. `prepare` stores the
folder without a verbatim prefix, and folder comparison ignores slash direction
and ASCII case. The shell search accepts only fully qualified `.exe` files.

`touch` refreshes idle time and `force_kill` skips the grace period. A session ID
takes precedence over a directory; with neither, it ends every terminal.

Linux job control can leave background process groups behind after shell exit.
The PTY driver reaps the leader. At that boundary `cleanup_jobs` checks the
session and process start time in `/proc` before signaling remaining jobs.
The signal goes through a `pidfd` opened before that check, so a PID reused in
between cannot redirect it to another process. macOS, and Linux without
`pidfd_open`, check immediately before `kill` and keep a very short window.
Close and natural exit leave jobs in a different POSIX session alone. During
server shutdown, a verified descendant remains owned even after `setsid` or
subsequent reparenting. A daemon already reparented before the first snapshot
has no proven link to this terminal and must be left alone. All owned workloads
share a 20-second SIGTERM deadline. The Linux native test checks the shell and
a separate group ignoring HUP and TERM.

macOS follows the same rules through `libproc` and `getsid` in
`process_table.c`. Close, restart, idle cleanup and natural exit kill whatever
is left in the shell's session. Shutdown follows descendants across `setsid`.
The kernel hides processes of other users from `libproc`, so a root child
started with `sudo` is neither found nor waited for.
