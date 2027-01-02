# Isolated OpenCode and SDK children

Use `Dep { name: "ocprocess", caps: [.Process, .Fs, .Random, .Clock], allow_ffi: true }`
and `provide { std.sys.Host, std.os.Libc }`. Call `ocprocess.start(binary, profile, timeout_ms)`
and pair each successful call with `defer ocprocess.stop(move child)`. Stopping
requires `std.sys.Process` and `std.os.Libc`.

The host supplies a trusted absolute CLI path and a canonical profile path
inside a private directory it owns. `start` creates the profile with mode 0700
or reopens it after `stop`. Both directories must belong to the effective user
with mode 0700. Every path component is opened without following links.
The parent holds an exclusive nonblocking directory lock through shutdown and
checks device and inode before spawn and after readiness. Linux also uses the
pinned descriptor for the child's working directory. Credentials rotate at
each start. Preserve the profile and its data even on failure.

The host must keep the private tree and ancestors stable for the child's
lifetime. OpenCode reads HOME and XDG paths by name. Directory locks are
advisory and cannot prevent a same-user writer replacing paths. The child
uses the host's OS identity. A fresh environment and separate configuration
do not sandbox filesystem access.

The host must use close-on-exec for all private descriptors. Before spawning,
the module marks any inherited descriptors above stderr `FD_CLOEXEC` in the
parent. They remain open for the parent, but later launches also stop inheriting
them. The launcher has no `closefrom` spawn action. The scan requires
`/proc/self/fd` on Linux or `/dev/fd` on other POSIX hosts. Failure to enumerate
or set flags rejects the launch. Open concurrent descriptors atomically with
`O_CLOEXEC` or serialize their creation with `start` to avoid a race between
the scan and spawn. Never clear those flags concurrently.

A caller can pass `user`, the environment of an OpenCode that works in the
user's own home. It replaces the private HOME, XDG and temporary folders. The
profile directory stays the lock and the working directory. The caller decides
which variables may pass. `RetryPlugin.variables` win over them, except HOME,
and the password and the settings of this launch win over both. Neither can carry
`OPENCHAMBER_*` or those settings in another letter case. As in web, one Google key
fills the blank names among `GOOGLE_GENERATIVE_AI_API_KEY`, `GOOGLE_API_KEY` and
`GEMINI_API_KEY`, and `ARGV0` and the search paths under `APPDIR` are removed.

Only the packaged Linux, macOS and Windows Node entries use `RetryPlugin.preload`. Node imports
it before Core. The compressed source comes in `OPENCHAMBER_PRELOAD_<n>` variables of at most
30000 characters, because Windows limits the command line to 32767. A small loader in argv joins
them and removes them before Core can start children. Never include a credential.
The [managed execution channel](../ocinvocation/DOCUMENTATION.md) checks
the connecting process against the live child handle.

The process contract follows `packages/web/server/lib/opencode/lifecycle.ts`:
`serve --hostname <address> --port 0`, a complete listening line matching
that address from the owned child, and a fresh password for both OpenCode
password variables. The default is `127.0.0.1`. The launch mark includes any
different address. On Linux, only the loopback and IPv4 wildcard listeners
can be adopted after a crash. Other addresses need a new local transport,
so the server retires a proven child and launches a replacement. The host uses
Basic auth with username `opencode`. Keep the password out of logs and public
responses. The startup budget in milliseconds covers waiting for the line,
with a 64 KiB output limit. The supported CLI logs to stderr after announcing
its port. The module discards stderr and does not drain ongoing stdout.

`start_service(directory, profile)` is the Linux SDK path. The service host
verifies the package and approval first. Blood locks the private profile,
sets the service token and data directory without OpenCode passwords, and
runs the sibling Bun with automatic installs and dotenv disabled. The SDK
entry is `service.mjs` in the verified directory. It announces one decimal
port on stdout within five seconds. Keep further logs on stderr. A numeric
line cannot establish OpenCode readiness, and an OpenCode URL cannot
establish service readiness.

`running` polls for exit. The host checks `/api/info` separately before
advertising upstream health. Consume the linear handle with `stop` even after
exit. On POSIX it sends SIGTERM to the owned live leader, waits up to 2 seconds,
then releases pipes and aborts any remaining process group. Startup failures
abort immediately. There is no shared-service discovery, restart policy or
profile migration.

After a crash of the parent the child lives on. With a `launch` mark `start`
writes `openchamber-owner.json` into the profile before the spawn: the hash of
the password, the mark, then the process number with its start time and later
the port. `claim` takes the profile's lock, looks for the one process with that
password and that number, or that port, and returns it as a `Child`, or fails
with `Unowned` when somebody else is there. The command line decides nothing:
OpenCode run by Node sets `process.title`, and on Linux that erases it.
`integration/opencode-real/check.sh` proves this with the real program, as no
stand-in renames itself. The caller compares
`Child.launch` with `launch_mark`, asks the process itself, and ends it with
`retire` if it does not fit. `retire` also ends the commands the process
started. A pidfd tells whether the process still lives, before Linux 5.3 its
folder in /proc. On macOS `darwin.c` reads the same facts from the kernel and a
kqueue stands for the pidfd. The start time is not recorded there. On Windows
the job ends OpenCode with its server, so `claim` finds nothing.

`start` blocks until the port is known. A caller that must be able to give up,
such as the restart in `server/opencode_restart.blood`, uses `begin` and asks
`listening` in short steps. It ends a child that never got ready with `discard`.

Without `OCPROCESS_TEST_BINARY` the isolation test checks lock contention.
With it, Linux also checks the live child's environment, working directory,
disappearance from `/proc` after shutdown and restart with the same profile.

## Managed tool calls

The CLI launcher has no trusted `execute` channel. Use `start` without an
invocation socket. Keep agent callbacks denied and do not attach an
`ocinvocation.Registry` to this process. A PID, generation, bearer or channel
descriptor cannot distinguish the registered tool from another module in the
same runtime. Enabling this requires an isolated execution host that prevents
other modules and descendant commands from using the endpoint.
