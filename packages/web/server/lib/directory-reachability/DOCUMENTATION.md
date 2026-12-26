# Directory reachability

## Ownership

Whether a folder's disk answers at all. A disconnected SMB mapping, a stale NFS
mount or a sleeping NAS makes each file call wait for the operating system's
timeout (17 to 22 seconds on Windows, over a minute on macOS). This module
answers `available`, `missing` or `unreachable` without that wait, for every
server feature that touches a project's disk. What a feature does with the
answer belongs to the feature.

- `index.ts` holds the answers, `probe-process.ts` the helper process. Its `startFilesProcess` also starts the index copy of `../git/ignored-paths.ts`: the same executable and environment, and a program that kills itself when its stdin pipe from the parent closes, which happens when the parent is killed outright too, so a helper blocked on a stalled file call does not outlive the server. A program that runs its file calls asynchronously keeps seeing that pipe while a call blocks. A probe helper whose spawn failed (EMFILE) has no pipes and counts as a helper that cannot run.
- `gate.ts` refuses requests that name an unreachable folder with 503 and
  `DIRECTORY_UNREACHABLE`, for the routes that touch the project's disk.
- `while-reachable.ts` ends a task whose folder stops answering, for requests
  that cover several projects.
- `thread-pool.ts` widens libuv's pool at start.

`../opencode-trust` refuses the same way for OpenCode routes that open a
folder, and `../git/service.ts` checks before it starts git.

## Invariants

- No answer is ever read as deleted or empty. `missing` needs ENOENT or ENOTDIR
  from a disk that answers; when the Windows drive, the UNC share or the macOS
  volume is itself absent, the folder is `unreachable`. Every other error, such
  as Windows' UNKNOWN for a dead share, is `unreachable` too.
- A first question waits 3 seconds at most. A folder already known to be
  unreachable answers within 100 ms and is asked again in the background, so it
  recovers by itself.
- A folder that does not answer makes its parents suspects, up to the one that
  answers. Everything below a suspect is refused without a probe of its own.
- Nothing spawns a process with a working directory, or calls a synchronous
  file function, on a project path that was not checked just before. Starting a
  process waits for its working directory on the calling thread on every
  platform. Git that runs on its own never starts in the project at all: it
  starts in the temporary folder with `-C` (`../git/git-launch.ts`), so a share
  that drops between the check and the start holds only the git process. Most
  of the git service's processes start in the helper of `../git-process`,
  which keeps the same temporary folder and `-C`.

## Decisions

### Why git gets `-C` through a private simple-git list

simple-git starts git in `baseDir` and stats it synchronously, and has no public
option that adds a global git argument. `launchesFrom` appends to its internal
`spawn.args` plugins and throws when they are gone, so an upgrade that removes
them fails every git test instead of silently bringing the freeze back.

### Why a helper process and not the server's own pool

libuv's pool is shared by the whole server, and a hung call keeps its thread. At
most two probes run in the server; once one takes 250 ms the rest go to a Node
process with up to 256 threads, which stops after a minute without work. A call stuck there for
30 seconds is asked again in a fresh process (waits double up to 10 minutes), so
a share remounted at the same path recovers while the old call still hangs. Most users
never start it. A worker thread would delay quitting until its call returns.

### Why the Windows helper starts with 32 threads

libuv 1.52 commits the full 8 MiB stack of each pool thread when the pool
starts on Windows, so 256 threads took 2 GiB of commit charge for a helper that
usually waits on a few folders. There it starts with 32 (256 MiB) and, when more
probes than threads wait, is replaced by one with twice as many, up to 256; the
waiting folders are asked again in the new process. A fixed small pool was
rejected: once dead folders fill it, a live folder waits behind them and reads
as unreachable. libuv 1.53 commits stacks on demand; no Electron release ships
it yet, and the Windows size can go once ours does.

### Why the probe opens the folder and not only stats it

macOS answers `stat`, `access` and `chdir` from its cache for seconds after the
server went silent, so `stat` let git start in a dead folder and froze the
thread. Opening and reading one entry asks the disk. The handle is closed in a
`finally`, because a handle left to the garbage collector is closed on the main
thread and blocks it. Reading one entry keeps the probe short on a folder with
many thousands of entries, where a full listing could outlast the 3-second
deadline.

### Why Windows opens the folder with open and never with opendir

On Windows, libuv's `opendir` reads `GetLastError()` after freeing memory, and
in Electron that free goes through Chromium's allocator. When the error reads
as 0, a folder that could not be opened comes back as a success without a
directory, and Node writes through the null pointer and takes the whole desktop
app down. Crash dumps from Windows users on ARM64 and x64 showed exactly this
(`node::fs_dir::DirHandle::New` from `AfterOpenDir`, write to address 8). A
loop of 20,000 failed opens did not reproduce it on an idle x64 machine, so
the allocator's part is the likely cause, not a proven one.

On Windows the probe opens the folder as a file handle (`fs.promises.open`,
which libuv opens with backup semantics) and closes it: libuv reads that error
right after `CreateFileW`, and the open reaches the share. The
`openchamber/no-opendir` lint rule keeps `opendir` out of server and desktop
code; this module's non-Windows branch is its one exception. A recursive
`fs.cp` still calls `opendir` for each folder it copies; the one in
`../data-dir-migration.ts` runs once at startup on the user's own data folder
and keeps `fs.cp` for its overlap, link and permission handling.

### Why the pool is 32 threads

Calls that passed the check moments before the share died still hang. With four
threads, four of them stop every other file call, settings included. OpenCode's
bundled server gets the same size for the same reason. The variable is set only
until the pool exists, so terminals and git never inherit it.
