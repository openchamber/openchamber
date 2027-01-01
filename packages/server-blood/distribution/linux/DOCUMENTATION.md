# Private Linux CLI

For a standalone installation, use the OFF archive and its SHA256 from a
trusted source. Choose a new absolute directory under a private parent.
Spaces and Cyrillic names work. The loader reserves `:`, `;` and `$`.

```sh
go build -o private distribution/linux/private.go
./private "$prefix" unpack "$archive" "$sha256"
```

Build `private` with Go 1.27 for the same Linux architecture as the archive. The target
needs no compiler, npm, Node, external tar or gzip for extraction. Running
the bundled OpenCode server requires Node 24 at `/usr/bin/node`.
From a project directory, run `"$prefix/bin/openchamber" start` and open
the printed loopback URL. Use `--ui-password` to generate a password or
set `OPENCHAMBER_UI_PASSWORD`. `OPENCHAMBER_UI_PASSWORD_FILE` takes
precedence. `restart` keeps the password of each running instance.
For a password file it records the absolute path and rereads the file
before stopping the server. Replace the file and run `restart` to rotate
the password. A missing, unreadable or blank file leaves the server running.
For other passwords the running server holds an encrypted copy on a sealed
anonymous descriptor. Only the matching one-launch key goes in the private
CLI journal. Stopping the process discards the descriptor. A new `start`
needs its own password.
The CLI creates `~/.config/openchamber` or `OPENCHAMBER_DATA_DIR` with
mode 0700. Keep the project, profile and installed UI separate. When the
shell starts in HOME the CLI uses `~/.local/share/openchamber/chats` as
the working directory. Install outside `/tmp` and other directories
writable by other users. The first browser visit registers the launch
folder as a project if the profile has neither settings nor preferences.
Stop the
CLI before moving or removing the directory. For automatic updates use
the private npm `install` mode described in the parent document instead.

## Linux npm release check

From the repository root, use a verified direct archive from the shared
build. The CLI and launcher must both match the release version.

```sh
node packages/server-blood/distribution/npm/pack.mjs "$version" "$archive" --local
umask g-w,o-w
npm install --global --offline --prefix "$prefix" --allow-scripts=@openchamber/web \
  "./openchamber-web-$version.tgz"
"$prefix/bin/openchamber" --version
"$prefix/bin/openchamber" start
```

Use an absolute, user-owned prefix outside shared writable directories.
Before replacing the package, run `"$prefix/bin/openchamber" stop`.
Install the next archive into the same prefix and start again. Keep the
previous archive for rollback and repeat those steps with it. The data
directory stays outside the prefix. Replacing the package preserves the
selected update channel. For updates through Settings see the
[Linux npm owner](../npm/DOCUMENTATION.md#linux-self-update).

The [local npm archive](../npm/DOCUMENTATION.md) bundles the host component
for offline verification. It stays private. The separate `@openchamber/native`
owner uses pinned offline releases and its own directory layout.

The CLI and server require a compatible CPU, Linux with `/proc` and glibc.
The loader is `/lib64/ld-linux-x86-64.so.2` on x64 and
`/lib/ld-linux-aarch64.so.1` on arm64. The archived launcher uses
`/bin/sh`. The installer checks the archive with GNU `/usr/bin/sha256sum` and asks
the host loader to resolve the actual archive binaries with the bundled
libraries. A missing symbol version or a system substitute for a bundled
library fails installation. This check covers startup dependencies, not
CPU instructions used later or tools needed by individual features.

To check extraction, start, health, stop, missing libraries and incompatible
ELF cleanup, build the test executable on the release host:

```sh
go test -c -o portable distribution/linux/private.go distribution/linux/portable_test.go
```

Mount `portable` at `/portable` and the trusted archive
at `/archive` read-only in a disposable Linux namespace with loopback only.
Use a private `/tmp/opencode` for both HOME and the working directory.
Omit npm and Node from the namespace.

```sh
ARCHIVE_SHA256="$sha256" /portable -test.v
```
