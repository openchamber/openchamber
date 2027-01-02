# Local file access

The caller supplies one authorized, canonical absolute POSIX directory and a
nonempty path relative to it or under it. Use `.` to list the root. Resolve
project aliases and select allowed worktrees or managed roots before calling.
Never derive authority from the path being inspected. The caller owns home
defaults, optional responses and transport. Use `ocfilesearch.list` for Git
ignore filtering and `ocfiles.list` for an unfiltered directory.

Each directory component opens relative to a descriptor with `O_NOFOLLOW`.
Following a link means reading its target and walking those components under
the same boundary. A link cannot leave and reenter the root. The root and its
parents must be real directories. Traversal uses Linux `O_PATH` or Darwin
`O_SEARCH` so a known file stays accessible through a search-only directory.
Only the directory being listed opens for reading. The boundary assumes a trusted root
and mount topology. It does not isolate hard links or mounted trees.

Listings keep the requested path. Broken and denied links remain entries with
both `isDirectory` and `isFile` false. Blood's descriptor listing skips names
that are not UTF-8. `stat` returns the resolved regular file path. Map only
`Permission` to `os-permission`. Optional reads suppress `Missing` only.
Optional stat also handles `NotDirectory`, `NameTooLong` and OS `EINVAL`
after request validation. Reject empty and NUL-containing paths up front.

`read` preserves raw bytes. Set `max_bytes` to a finite response budget.
The cap applies to input bytes, including concurrent growth. Overflow fails
with `TooLarge` and never returns a prefix. `read_text` follows the detection
and empty-read retries in `packages/web/server/lib/fs/text-{encoding,read}.ts`.
Valid UTF-8 with NUL still counts as UTF-8. Treat `unknown` as read-only.

Use `Dep { name: "ocfiles", caps: [.Clock], allow_ffi: true }` and provide
`std.os.Libc` plus `std.sys.Clock` for text reads.

## Project search

`search/` is a separate Blood package, `ocfilesearch`. Add it as an explicit
workspace member alongside `domains/*`. Its consumer declares
`Dep { name: "ocfilesearch", caps: [.Clock, .Env, .Fs], allow_ffi: true }`.
Keep the `git` to `diff` grant. `walk` is a direct dependency, so Blood
rejects an additional `git` to `walk` grant. The calls use `std.os.Libc` and
`std.sys.Clock`. They read no user profile and start no subprocess.

Pass one `Cancel.new()` per request to `list`, `search`, `names` or `find_in_files`.
Call `abort()` on that same token on disconnect and discard `Cancelled`.
The 30-second budget starts when the token is created. Cancellation is
cooperative between directory reads, entries and file blocks. One
blocking syscall, index parse or regex operation can overrun the budget.
`search` fails on timeout. `find_in_files` returns accumulated matches with
`stopped: "deadline"`. Use `.json()` on both result types. Pass `.` to search
the whole authorized root; a selected directory link inside it keeps its
requested prefix in results. Descendant links are skipped.
`find_in_files` needs `std.tasks.Tasks`: it reads folders and searches files on
several threads, and keeps the order of the walk, so a limit stops at the same
lines every time.

The Git rules start at `.git` markers within the authorized root. When the
root lies inside a larger repository, `list` and both searches also apply that
repository's rules, read as `names` reads them. Content search adds the
`.ignore` and `.rgignore` files between that repository and the root, and like
ripgrep it accepts another owner. A root outside any repository, or in one Git
would refuse, uses only the rules below it. Name search
and listing retain tracked entries from a local index, including directories
with tracked children. Content search follows ripgrep's ignore precedence,
including `.ignore` and `.rgignore`, without the index exemption. Ignore
files over 1 MiB and unreadable rule files are skipped. A missing, unsupported
or oversized index above 128 MiB provides no tracked exceptions. A `.git`
file, as in a linked worktree, is followed to its index and shared
`info/exclude`, also outside the root, when the checkout and its Git directories
belong to the server's user. Otherwise it only starts a repository boundary.
Platform configuration and global excludes are never read. Ignore rules are not
access control.

Name ranking uses the web score and UTF-16 lengths. `search` settles ties by
lowercased path. `search_by` takes the caller's order, which must start with
`Candidate.rank`. The server passes ICU collation to match the web's
`localeCompare`. An unreadable nested folder fails name search with `Failed`.

`names` lists what `git ls-files --cached --others --exclude-standard` prints:
untracked paths, then index paths, including deleted ones. It skips nested
repositories and fails above 16 MiB of paths. Ordinary projects require a
repository. Managed Chats use `standalone`: they list local files without Git
and never consult a repository above the session folder. Validate
a lookup with `file_name_query` and pick its 20 matches with `named`. The server
keeps each listing for 30 seconds. When the root and its folders hold no
repository, `names` takes the nearest one above. It reads that repository's
index and ignore files and lists nothing outside the root. Its folder, `.git`
and Git directories must belong to the server's user. It fails for a
checkout whose `.git` file leads to no such repository. `live_named` also drops
files that are gone from disk. A file it may not check stays, because opening it
reports the reason.

`repositories` follows `packages/web/server/lib/fs/git-directories.ts`: three
levels, 3000 folders, repositories outside others first, ignored folders and
linked worktrees of the requested folder left out. `complete` is false when a
folder stayed unread, also when a link leaves the root, since its target is
never looked at. A `.git` file is followed inside the root only. For a git
directory outside it, `<common>/worktrees/<name>` in the path is the evidence.

Content matching uses Blood
`regex`, so diagnostics and some regular expressions can differ from ripgrep.
Content search honors explicit hidden-file inclusions and case-sensitive
`.git` and `node_modules` exclusions. The scanner reads 64 KiB blocks, strips
a leading UTF-8 BOM, and decodes BOM-marked UTF-16 in either byte order
before the NUL check. It buffers the current line and discards a file's
matches on seeing NUL. The result limit may stop it before later
blocks. The limit selects in traversal order before the final path sort.

## Writing

`write_text`, `create` and `make_directory` take a `Root` from `Root.pin`. The
pin holds the device and inode, so a folder that replaced the root at the same
path is refused with `RootChanged`. Pin once at launch and authorize the caller
before each call. Paths may be reached through links inside the root. A link
that leaves it, or points to a name that does not exist, is refused.

`write_text` overwrites the file in place, then cuts the old tail. Mode, inode,
hard links and links to the file stay, and the folder gets no new entry. A crash
or a full disk can leave a partly written file. The file keeps its encoding and
byte order mark. Pass the encoding the client read the file in, or an empty
string. `create` never replaces anything, including a dangling link. Missing
parent folders are created. Existing files above 64 MiB fail with `TooLarge`.

The calls do not order themselves. The server runs saves by ticket, one at a
time, so an earlier save cannot land after a later one.

## Rename and delete

`rename` and `remove` start from a pinned `Root` and take absolute paths. The
final name is never followed: changing a link leaves its target alone. Links in
the parent must stay inside the root. The root itself cannot be moved or
removed. `remove` treats a missing entry as done and never follows links inside
a folder. A failure partway through a folder leaves the rest in place. `keep`
names one entry of the root that neither call may touch, such as the `.git` file
of a worktree. It is matched by identity, so a link back to the root or another
letter case does not get around it.

`rename` never replaces an entry it can see. The check and the rename are two
calls, as on the web, so a file created in between by another program can still
be replaced.

## Restore check

`restore_state` says what writing a file back to a path could destroy, before
OpenCode reverts a message. A folder with anything in it, or a link in the
parent path, is a `Collision`. `Unknown` must refuse the revert. `restore_key`
stands in for the web's composed lowercase path. It has no key for a decomposed
name, which also refuses.

## Upload

`Upload.begin` checks the destination and opens a new `.upload-*` file beside
it. `write` appends to that file, `finish` gives it the final name, `discard`
removes it. Without `replace` the final step is a hard link, which never takes a
name that appeared during the upload. With `replace` it is a rename, so readers
see the old file or the new one, never a mix, and the new file gets default
mode. An upload to a link replaces the file the link names. `finish` resolves
the name again and fails with `Missing` if the folder was moved meanwhile. A
server that is killed mid-upload leaves the `.upload-*` file behind.
