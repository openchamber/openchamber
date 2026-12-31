# Verified images on macOS

Linux copies the workflow host into a sealed memfd, checks SHA-256 and calls
fexecve. Darwin has neither call. Here the kernel's code identity carries the
check. The launcher hashes the installed file, starts it suspended, reads the
cdhash and signing flags of that process with `csops` and compares them with
build constants before resuming it. No request byte is written earlier. On
arm64 the kernel checks each faulted page against the same CodeDirectory, and
`hard,kill` ends the process on a mismatch.

`csops` is exported by libSystem but has no public header. Any failure or an
unknown flag set refuses the launch.

| Linux | Darwin |
|---|---|
| Sealed memfd, fexecve | File SHA-256, then cdhash of the suspended process |
| PR_SET_PDEATHSIG | A guardian watches the server with kqueue. The image watches the guardian. The orphaned process group ends a stopped image |
| no_new_privs | Deny-default sandbox: no files, network, fork or exec |
| close_range | POSIX_SPAWN_CLOEXEC_DEFAULT with fds 0, 1 and optionally 3 |
| RLIMIT_DATA 256 MiB | A footprint check every 1 ms, plus RLIMIT_DATA where xnu accepts a usable value |
| Engine image on fd 3 | A control socket on fd 3. The guardian passes a fresh socket to each verified engine |
| pidfd of the owner | kqueue with NOTE_EXIT and NOTE_EXEC |

The footprint check samples, so a fast allocation can briefly exceed the
limit. If the server and guardian are both killed at the same instant while
the JavaScript engine is spinning, only its 10 second CPU limit ends it. The
native host has its own watchdog.

The image exits with 70 when its watchdog cannot start or the exchange fails,
71 when the sandbox is refused, 72 when it is not enforced, 76 over the memory
budget, 77 when its parent is gone and 79 when a data limit fails for another
reason than EINVAL.

## Build

Sign first, then pin. `codesign -f` after pinning changes both values and the
server refuses the image. This includes a packager that re-signs nested code.
Run `build.sh "$stage"` in place of the Linux `distribution/resources.sh`.
It writes `automation_digest.h` with `OCWF_CDHASH`, `automation_digest[32]`
and `automation_cdhash[20]`. Without `OCWF_CDHASH` the launcher returns zero.

For the supervisor:

```sh
codesign -s - -f -o runtime,hard,kill managed   # before chmod 500
./mac-deps owner "$PWD/managed"
```

The three printed lines are single compiler arguments for `managed-cc`.
Without `OC_OWNER_CDHASH` the owner check refuses.

An engine image is accepted by `./mac-deps workflow` with no entitlement other
than `allow-jit`. The direct producer signs and pins both images. The disposable
Account build uses only the native host. Darwin confines the host before main
and forbids fork. Replay and its nested search save and restore the mutable
nesting flags, check the deadline before accepting a result and use the outer
guardian's hard deadline for a step that never returns.

## Checks

`go -C integration/mac-deps test -count=1 -run 'Test(Image|Supervisor)' .` needs macOS 15+ arm64
and Command Line Tools. It works in a private temporary directory, uses
ad-hoc signatures and no network. `build.sh` runs it first.

On Linux the same command uses `sim/darwin.h` in a disposable PID namespace. It covers
the pipe, deadline, process and revocation logic. It says nothing about XNU,
signing or the sandbox.
