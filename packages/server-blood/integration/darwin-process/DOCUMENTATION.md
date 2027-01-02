# Darwin process ownership

Run `sh run.sh` here on Linux or on Apple Silicon with Command Line Tools.
The probe compiles the checkout's process and guest handlers in a temporary
directory and substitutes an inert function at the only exec site.
Linux exercises a different reaper.

## What the receipt proves

The supervisor preserves the controlling terminal for hooks. It starts a
private session when opening `/dev/tty` reports ENXIO or ENODEV. The existing
`waitid` with `WNOWAIT` keeps the leader's number reserved through the last
signal. A zero signal after reap only tests existence. Reuse can turn this
check into a false failure. A group signal cannot reach a new session.

The inert Git replacement forks a group member and a trusted guardian. The
guardian starts another session before forking a blocking leaf. Only the Git
replacement holds the lifetime writer. On exit or cancellation its closure
wakes the guardian, which owns the leaf as its sole waiting parent. The leaf
never needs to cooperate. The guardian writes K only after collecting a
SIGKILL status. The probe requires that receipt, EOF from both channels and
the supervisor status. A real host would need private receipt channels per
launch, a readiness barrier, and a deadline that fails on missing receipts.
The test uses stderr only because the whole producer is trusted.

Both children announce readiness before exit 23, control closure or loss of the
last writer in a separate process. A fifth case keeps an escaped child alive
and requires the supervisor to report 255 without signalling it. The Darwin cancellation channel uses
the server FIFO. The supervisor, guardian and probe read in nonblocking
mode before polling because Darwin can miss EOF in poll. The fourth case
requires an unguarded setsid child to answer a challenge after the Git group
has disappeared. It exits after answering. A sibling must answer after all cases.
Every observed child and leader must disappear within 4 seconds of the
trigger. The inert leaves have a 12 second failsafe.
Signal instrumentation rejects a destructive call after a successful reap.
This tests the ordering invariant, without forcing kernel PID recycling.
The probe does not simulate a supervisor or guardian crash, test abrupt
server file cleanup, or establish that arbitrary hooks follow the protocol.

## Darwin contracts

`launchd.plist(5)` describes `AbandonProcessGroup` in terms of processes
with the same process group ID when the job dies. Setting it to false does
not cover a child that called `setsid(2)`. Even the Git group here differs
from the supervisor's group. The probe reads installed manual excerpts and
SDK headers without registering a launchd job.

`kqueue(2)` with `EVFILT_PROC` reports events on a process. `NOTE_FORK`
does not grant a right to stop a child. Do not infer recursive tracking
from a `NOTE_TRACK` constant. Even a notification with a child PID would
leave a race before `kill(2)`. An exit event does not reserve the number.
Process table snapshots and unique ID comparisons have the same gap.
An already held Mach task control port identifies its task, but ordinary
Git launches have no documented guarantee of receiving such a port for
every fork before it can run. This design needs neither private APIs nor
privileged monitoring.

In a private session a foreign caller cannot join Git's group via
`setpgid(2)`. With an inherited terminal the session is shared. As in the
original implementation, a process deliberately joining that same job
group will receive the group signal. Pinning prevents number reuse, not
deliberate membership. Only the single waiting parent can consume the child.
The probe also deliberately reaps an inert command early and requires
`ECHILD` to produce an interruption without any subsequent signal.

## Integration boundary

The ownership change is part of `server/index_process.c`. It leaves command
admission, arguments, stdin, hook policy and cancellation channels intact.
On Darwin every command also gets `core.fsmonitor=false`, because the built-in
monitor starts a daemon that outlives the operation.

The Linux probe defines `OC_INDEX_CONTROL` to test the same ownership checks
as Darwin with a Linux subreaper. Darwin has none, so Git and its
descendants inherit a lifetime pipe. The supervisor reports success only after
the group is gone and the pipe reaches EOF. A descendant that calls `setsid(2)`
and keeps the descriptor turns the result into 255 within about two seconds.
One that also closes inherited descriptors stays undetected. Node may do
this for detached children on macOS.

XNU reports EPERM for a group signal when only the unreaped leader is left.
That error alone is not a failure on Darwin. The group and pipe checks decide.

`/usr/bin/git` on macOS is the Command Line Tools shim. Without the tools it
exits with an error and the operation fails.

`packages/web/server/lib/git/service.ts` stages with `git.raw` and calls
`git.commit` without forcing `--no-verify`. Its POSIX untracked-file timeout
targets the child. Network cancellation in `network-operations.ts` targets
a detached group with a child fallback. Neither path establishes ownership
of arbitrary detached descendants. The probe exercises `ocindex_start`
through `ocindex_step` for normal commit and restricted tree arguments,
including an inert nonzero result and the next command's stdin and output.
It does not run an actual commit. An isolated PTY test requires three writes
through `/dev/tty` on the inherited terminal.

The supervisor reserves 255 for interruption or unconfirmed cleanup. A
control close with confirmed cleanup produces 130 internally. The waiter
has a one second monotonic reap budget, followed on Darwin by the existing
group check. Both `ocindex_step` and `ocindex_free` report failure if cleanup
failed, even if a survivor still holds the output open. The supervisor never
retries signals after reaping. A permission failure can leave a live process.
The test denies both signals before delivery, requires a failure within
3.5 seconds and releases the survivor through a private file. An ordinary exit
of Git is a success even while a child still holds stdout, and that child
goes on. Cancellation sends SIGTERM first, so Git removes its lock files. The 12 second failsafe
is longer than either assertion.

Use `guardian.h` only inside a trusted single-threaded launcher with an
exclusive lifetime writer. It is a separate prototype. The supervisor
cannot insert it into arbitrary third-party Git hooks. Those retain the
existing group cleanup boundary. Never scan for or signal escaped PIDs.

## Guest data removal

`guest.c` exercises `server/guest_remove.c`. Linux uses `openat2`. Darwin opens
one component at a time with `O_NOFOLLOW` and compares device numbers, so
symlinks and mounted volumes are refused. It repeats a directory pass until
nothing is left to remove, within the same 100000 entry budget. On a Mac
`run.sh` attaches a 4 MB disk image below the removed folder and requires a
refusal that keeps the volume's file.
