# Supervision on Darwin

`process.h` gives the managed supervisor, its lease and its children one
interface. Linux keeps pidfds, the parent-death signal and the subreaper.

- Every child stays a direct, unreaped child of the supervisor, so its number
  cannot be reused before `waitpid`. `oc_exit_watch` replaces the pidfd with a
  kqueue. Poll it, never read it. A fork does not inherit it, so native gets
  nothing on fd 8 and opens its own watch from the grant.
- Darwin has no parent-death signal. The Core loads `live-noexec.dylib`, built
  from `noexec.c`. A thread there kills its own process when the supervisor
  exits. Until it runs, an alarm set before exec ends the Core after 30
  seconds. The registry helper guards itself right after the fork. Native
  gets no guard on either platform: it drains and exits when the lease closes.
- `RLIMIT_NPROC` and the sandbox refuse fork, spawn and exec in the Core. The
  library tries all three and exits if one succeeds. A string profile with
  flags 0 works in `sandbox_init` but Apple does not document it.
- Orphans go to launchd, which reports nothing. Native may start Git and
  terminals, so the supervisor refuses a second generation after native has
  exited. The next launch needs a new supervisor and a new profile. Only the
  managed launch compiles here, because the web drain needs a subreaper.
- Confirmed projects travel in an unlinked private file. Native gets a
  read-only description of it, as Darwin has no sealed memory.

A supervisor killed while the Core is suspended leaves that Core until it
resumes. Its channels are already closed then.

Compile `domains/ocruntimebinding/registry.c` with
`-include integration/darwin-process/registry.h`. Build the guard with
`clang -std=gnu11 -O2 -dynamiclib integration/darwin-process/noexec.c -o live-noexec.dylib`.

`bash integration/darwin-process/supervise.sh` runs the real supervisor, lease
and registry against an inert Core and writer. Run it in a disposable macOS 15
VM with Command Line Tools. It needs no network and removes its directory.
