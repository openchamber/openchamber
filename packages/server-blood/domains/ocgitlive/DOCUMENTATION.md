# Live remote branches

Only an explicit `remote=live` request may call `heads`. The server authenticates
the caller, authorizes the canonical worktree and its Git metadata, and supplies
a nonempty scope unique to the profile and authorization generation. Protect
Git configuration, includes and linked checkout pointers from replacement and
use an isolated Git environment. Pass the exact effective fetch URLs approved
for direct anonymous access, including DNS and network policy. Never derive
grants from the checkout, a request or a redacted display URL. Revoke active
calls with `cancel.abort()` on disconnect, stop or loss of access. Run in a
worker. The local libgit2 metadata read is synchronous.

Pass the result to `ocgit.branches_live`. A complete empty advertisement
prunes tracking names. An unreachable remote has `None` and retains its local
names. A configured set with no permitted transport fails with `Unavailable`
for HTTP 501. No configured remotes gives an empty map. Map `Denied` to 403,
`Read` to 500 and discard cancelled requests. Never return remote diagnostics.

libgit2 reads names, effective URLs and tracking refs. The Go transport
reads only smart HTTP v0 advertisements over HTTPS,
or explicit numeric IPv4 loopback HTTP for isolated fixtures. Redirects,
proxies, credentials, SSH and external helpers are unsupported. Each approved
URL gets up to 15 seconds and 4 MiB after `net/http` decodes the response.
A malformed or incomplete response cannot
remove branches. A process shares up to 64 transfers and completed results,
reusing successes for 30 seconds from start while local tracking names match.
The last waiter releases unfinished work. No Git client, fetch or background
refresh runs. Build with thread-safe libgit2 and include `advertisement.h`
beside `native.c`. The [Linux build](../../distribution/DOCUMENTATION.md)
provides `libocgittransport.a`, its generated header and `server-signals.h`.
