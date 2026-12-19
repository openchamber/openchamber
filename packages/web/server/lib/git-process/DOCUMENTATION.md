# Git process helper

## Ownership

Where the server's git processes start. On Linux, Node starts a process with
`fork()`, which copies the page tables of the whole server on the server's own
thread, so each git command holds the event loop for a time that grows with the
server's memory. Measured on an 8-core Linux VM with Node 24: about 2 ms per
start at 50 MB RSS, 38 ms median and up to 385 ms at 490 MB. A sidebar of 40
repositories starts a few hundred git processes, which held every other request
for tens of seconds (#7872).

This module starts git in a small Node helper process instead, so the fork
copies the helper's few megabytes on the helper's thread. With the same 480 git
commands on a 490 MB server, the run took 0.9 s instead of 10 to 14 s, and the
event loop delay fell from 115 to 154 ms p99 to 9 to 20 ms.

- `index.ts` holds the helper program, the host that talks to it, and
  `execGit` / `spawnGit`, which callers use in place of `execFile` / `spawn`.
  `StartGit` is the type of a function that starts git; code that takes its
  spawn as a dependency, such as the network operations, takes a `StartGit`
  and gets `spawnGit` by default.
- Every git the server starts goes through here: the git service, simple-git,
  network operations (push, fetch, clone, checkout hydration and their
  `safe.directory` read), Change-Id lookups, the transport configuration
  revision, extension installs and update checks, and the skills catalog.
- `../git/simple-git-loader.ts` points simple-git's own `spawn` at `spawnGit`.
- `globals.d.ts` types the two global names that bridge simple-git to this
  module.

What git runs and in which folder stays with `../git`: callers still pass the
binary, `-C <project>` and the environment, and still check that the folder
answers (`../directory-reachability`) before starting git.

## Invariants

- `execGit` answers the way `util.promisify(execFile)` does: the same `stdout`
  and `stderr`, and on failure an `Error` with execFile's `code`, `killed`,
  `signal` and `cmd`, plus `stdout` and `stderr`. The helper runs Node's own
  `execFile`, so timeouts, `maxBuffer` and encodings behave exactly as before.
- `deadline` (an absolute `Date.now()` time) is checked where git starts, in
  the helper or in the server: once it has passed, `execGit` rejects with
  `killed`, `spawnGit` reports an `error` with `killed` (under Bun it throws
  that error, as the server's own `spawn` throws for a command it refuses),
  and no git runs;
  before it, `execGit` gives git the time left as its `timeout`. A helper that
  starts late or a message that waits in its queue therefore cannot start a
  read its caller has already given up on.
- `signal` stops an `execGit` git: one already aborted makes `execGit` reject
  with `killed` and no git runs, and a later abort kills the git it started
  with `SIGKILL` (in the helper through a `kill` message, because a signal
  cannot cross the IPC channel). `execGit` still settles when that git has
  exited, so a caller can wait for files the git held.
- `spawnGit` returns an object with a `ChildProcess`'s streams, `pid` (set once
  the helper reports it), `exitCode`, `signalCode`, `kill()`, and its `error`,
  `exit` and `close` events in Node's order: `close` fires after both output
  streams ended. `detached` works as in Node, so `process.kill(-pid)` from the
  server stops the whole group.
- Pausing an output stream pauses the stream in the helper, so git stops
  writing as it would on a pipe. What the server buffers is bounded by the
  messages already on their way, about 20 MB in a test that read 300 MB slowly,
  where a plain stream would have held all of it.
- A git command never waits forever on a helper that died or answered with
  something unreadable. When the helper's channel closes, every running
  `execGit` rejects with code `EGITHELPER`, every `spawnGit` closes (with an
  `error` event when it has a listener), the server kills the git processes the
  helper had reported, so none keeps writing after its caller saw a failure, and
  the next command starts a new helper. A command Node refuses to start, such as
  one with a NUL in an argument, fails alone; the helper keeps running.
- The helper keeps the server alive only while a command runs, and stops after
  a minute without work. When the server exits, however it exits, the helper's
  IPC channel closes; the helper then kills the git processes it started and
  exits. The server never kills the helper on its own exit, because that would
  leave those git processes running.
- Under Bun, both functions start git in the server directly: Bun starts
  processes with `vfork`, so there is no copy to move out.

## Decisions

### Why a helper process and not a worker thread

A worker thread shares the server's address space, so its `fork()` copies the
same page tables, and Linux holds the memory map lock for the copy, which stalls
the main thread's allocations anyway. A separate process has its own small
address space.

### Why the helper runs execFile itself

Rebuilding `execFile` on top of the streamed protocol would have to reproduce
its timeout, `maxBuffer`, encoding and error fields by hand. Running Node's
`execFile` in the helper and sending back its result and error fields keeps
every caller's error handling unchanged.

### Why simple-git is redirected with a resolve hook

simple-git calls `spawn` imported from `node:child_process` and has no option
for a spawn of its own. A patched copy would not reach users who install the
package from npm, and replacing `child_process.spawn` for the whole process
would move terminals, OpenCode and every other child into the helper. The
loader registers a resolve hook only for simple-git's entry file, imports
simple-git, and removes the hook, so no other module is affected. The hook
answers with a `data:` module, which loads the same from sources, the built
server, the desktop bundle and tests, and reaches `spawnGit` through a global,
because a `data:` module cannot import a relative file.

The loader is the one place that imports simple-git at runtime. If simple-git
was loaded before it, the hook cannot apply; the loader logs a warning and git
keeps working in the server process.

### Why the messages use the advanced serialization

Git output is binary for `git show` of images and archives. The advanced
serialization sends `Buffer`s as bytes, where JSON would need base64 and
another copy of every chunk on the server's thread.
