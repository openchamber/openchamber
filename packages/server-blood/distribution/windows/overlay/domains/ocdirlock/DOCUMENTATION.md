# Directory lock and owner check

`acquire(path, refused, wait)` pins a private directory, checks who can reach it
and takes the exclusive lock. `refused` is the set of POSIX group and other bits
that must be clear. Destructure `Held` and release `lock` after closing `dir`.
`hold` locks an already pinned directory. `lock_target` only opens the
descriptor to lock, for callers with their own wait loop.

Linux and macOS lock a second descriptor of the directory with `flock`, so these
callers still exclude older builds and C code that lock the directory.

Windows has no directory locks. `LockFileEx` locks `.openchamber.lock` inside
the directory, and nothing may delete that file. `std.os` reports fixed modes
and no owner there. `owned` borrows the kernel handle of the open descriptor and
reads its security descriptor:

* The owner must be the process user or the token's default owner.
* The user, SYSTEM and Administrators may have any access.
* Any other allowed entry fails when `refused` has read bits. Otherwise it fails
  only if it permits changes. Inherit-only entries count too.
* A missing DACL, an unknown entry type or a failed query is refused. FAT
  volumes therefore cannot hold a profile.

`ocdl_refusal` in `windows.c` names the step that refused, with its error code
and without accounts or paths. The Windows checks print it after a failure.

`private_at` and `owned_at` answer the same for a caller that has a path and its
metadata but no descriptor. `std.sys.Fs.open` cannot open a directory on Windows.

`descend(path)` opens an absolute directory component by component and refuses a
link at any step. On Windows it also refuses another case or an 8.3 alias of a
stored name. `reach(path)` does the same for lookups: it accepts the root
and, outside Windows, directories the user may search but not list. A walk with
its own steps starts at `start(path)` and opens each of `names(path)`. Never open
"/" for this. On Windows it means the current drive. `make_private` creates one
directory with mode 0700, or with access for the user, SYSTEM and Administrators
only on Windows, where `mkdir_at_bytes` ignores the mode.

Names the server adds below a confirmed root, such as `projects`, `logs` or
`.agents/loops`, may be stored in another case on Windows. `placed(root, tail)`,
`settled(dir, path, name)` and `own(path)` return the stored spelling when one
listed folder differs in ASCII case only and Windows resolves both names to it.
An 8.3 alias, a link or two candidates fail. Never use them for a path from a
request, a launcher or a file. `prepared(path)` opens a folder and creates its
missing parts with `make_private`. Outside Windows these change no name.

`exclusive_mode(fd, st, mode)` requires the exact private
POSIX mode, and `owned` with a private mask on Windows. Check `numbered(st)`
before storing `stat_ino`, which is zero for IDs above 64 bits.

`rename_at` replaces a file atomically, `rename_new_at` fails when the name is
taken and exists only on Windows. `DirFd.rename_at_bytes` always fails with
ENOSYS on Windows, so `rename.c` renames there through both open directories.
Names must be single components. `rename_at` needs NTFS on Windows 10 1607 or later and
has no fallback. `DirFd.sync` flushes nothing on Windows, so a power loss can
undo a completed rename.

A raw Blood descriptor is not a CRT descriptor on Windows. Never pass one to C.

`installed(path)` reads a file that only administrators may change, for Windows.
`owned` cannot answer that, because it trusts the current user. The file and
every folder above it must belong to SYSTEM or Administrators (folders also to
TrustedInstaller), and nobody else may delete, rename or take them over. Only the
file must also refuse writes: ProgramData lets every user add files. A link in
the path or a second name of the file is refused. All steps use open handles.
`program_data()` reads the folder from the registry, not from the environment.
