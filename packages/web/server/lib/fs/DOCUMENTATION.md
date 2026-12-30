# FS module documentation

## Purpose
Own filesystem API behavior for the web server runtime, including workspace-bound file operations, directory listing, reveal, and command execution.

## Entrypoints and structure
- `packages/web/server/lib/fs/routes.ts`: route registration and runtime-owned state for `/api/fs/*` endpoints.
- `packages/web/server/lib/fs/search.ts`: fuzzy filesystem search for workspace supplements and project icon discovery.
- `canonical-path.ts` resolves existing path aliases and missing descendants without creating folders. Filesystem authorization and chat-directory cleanup share it so a missing child cannot hide its existing ancestor's identity. Permission, symlink-loop and non-directory failures propagate.
- `packages/web/server/lib/fs/content-search.ts`: find in files, run by ripgrep (`GET /api/fs/find-in-files`).
- `packages/web/server/lib/fs/ripgrep.ts`: where the ripgrep binary comes from.
- `folder-change-watch.ts` owns signal-driven fingerprint/settle scheduling for extension packages, custom themes and settings files. A watch may span several roots, each with one watcher, sharing one 30-second safety interval and at most one pending fast check; a dynamic additional-root resolver can re-attach changed target and intermediate link roots without duplicating retained watchers or leaving removed watchers open. Its first fingerprint starts at creation; stop closes all watchers, cancels timers and suppresses in-flight results. A changed fingerprint becomes reported only after its awaited notification succeeds, so a failed publication can be retried.
- `git-directories.ts` is the walk behind `GET /api/fs/git-dirs`: it finds the git repositories below a folder and says whether it read every folder it meant to. The route in `routes.ts` resolves the workspace path and maps errors.
- `text-write.ts` writes the Files panel's text saves for `POST /api/fs/write`: in place, one write per path at a time (see the decision on text writes below). It also creates New File's empty file for `POST /api/fs/create`, with `wx`, in the same per-path queue.
- `text-read.ts` reads a file for `GET /api/fs/read`, retrying a read that comes back empty while `stat` reports bytes, and decodes it in its detected encoding.
- `text-encoding.ts` decides which encoding a text file is in, for `GET /api/fs/read` and for saves: valid UTF-8 is UTF-8, other text that looks like Windows-1252 (which covers ISO-8859-1) is Windows-1252, and anything else is `unknown`. It decodes and encodes Windows-1252 with its own table (see the decision on file encodings below).
- `text-file-routes.ts` registers `POST /api/fs/write` and `POST /api/fs/create`: the workspace checks, missing parent folders, and the order of requests to one path.
- `packages/web/server/lib/fs/exec-command.ts`: runs one command in a workspace directory for `POST /api/fs/exec`. The timeout always answers and closes both output pipes; it signals the command's process group on POSIX and attempts a tree kill on Windows, falling back to the shell alone.

### Why folder change checks retain a safety interval

The interval reopens the watcher before checking, so Linux/Windows folder deletion and recreation recovers even when the old watcher emits nothing. A folder that does not exist yet is waited for on its closest existing parent, so a feature nobody uses costs no polling. The folder is tried once more right after the parent's watcher opens, because it can appear between the two. A failed, errored or closed watcher uses the caller's fast cadence until a safety tick restores it; healthy roots read files only on signals, settling checks and safety ticks.

### Why a timed-out command answers from the timer

The timeout kills the command and then answers from the timer instead of waiting for the child's `close` event. A command the shell started inherits the stdout pipe and can outlive the shell, so `close` may never arrive and the request would hang for as long as that command runs. Do not simplify this back to a `close`-only answer.

A timed-out result carries `success: false`, the timeout error and the output captured until then, within the job's output limit. It has no exit code and no signal name, because the timer answers before the killed process reports either.

### How the timeout stops the command's processes

The shell is only the parent of what it runs. On POSIX the shell is spawned `detached`, so it leads its own process group and the kill can signal that group as a whole. A descendant that moves to a process group of its own (`setsid`, a daemonizing command) is outside it and survives; on Windows the kill runs `%SystemRoot%\System32\taskkill.exe` with `/T /F`. A pid that is missing, not an integer, 0 or 1 kills the shell alone: `kill(-0)` would signal the server's own process group and `kill(-1)` every process the server may signal.

On Windows the tree kill is best effort. When `taskkill.exe` cannot start, or exits nonzero, only the shell is killed, and a command it started can outlive the timeout. The answer never waits for that cleanup.

`detached` also means a signal aimed at the server's group no longer reaches an in-flight command. The module therefore tracks every running command, and graceful shutdown (`../server-frame/shutdown-runtime.ts`) first closes command admission, so a later command in a running batch or a request still resolving its workspace is answered `Server is shutting down` without starting, then kills every running command the same way the timeout does and waits for that, on Windows until `taskkill.exe` and its fallback finish, at most 5 seconds. A hard kill of the server skips this, and an in-flight command then runs until it exits on its own.

## Public exports
- `registerFsRoutes(app, dependencies)` from `routes.js`
  - `runCommandInDirectory({ shell, shellFlag, command, resolvedCwd, maxOutputBytes, spawn, execEnv, commandTimeoutMs })` from `exec-command.js` runs one command and always settles, with at most `maxOutputBytes` of captured output.
  - `stopActiveCommands()` from `exec-command.js` refuses every later command, kills every running command as the timeout does and resolves when the kills finish; graceful shutdown calls it.
  - `killCommandTree(child, spawn, options)` from `exec-command.js` signals the command's POSIX process group, or on Windows runs `taskkill /T /F` with a shell-only fallback, and resolves when that is done. `platform`, `kill` and `systemRoot` are injectable for tests; the async `killProcessTree` in the spaces runner is a separate implementation with its own wait.
  - Registers all filesystem routes:
    - `GET /api/fs/home`
    - `POST /api/fs/mkdir`
    - `GET /api/fs/read` sends the file as UTF-8 text and names the encoding it read in the `X-File-Encoding` header: `utf-8`, `windows-1252`, or `unknown` (shown with replacement characters; the Files view opens it read-only).
    - `GET /api/fs/raw`
    - `GET /api/fs/stat`
    - `GET /api/fs/directory-stat`
    - `POST /api/fs/directory-stats` — the batched form of `directory-stat`:
      one request answers `{ results: [{ path, isDirectory, reason?, realPath?, fileId? }] }` for
      many paths with the same reason codes, isolating per-path failures.
      A directory also carries `realPath`, the path with links followed, when
      `realpath` resolves it: settings store a project under that path, so the
      Add project dialog uses it to show a link to an added project as added.
      `fileId` is the folder's device and file number, equal for every spelling
      that opens one folder. The dialog compares it because `App` and `app` are
      one folder on some volumes and two on others, and neither the path nor the
      platform tells which. A volume that reports no file number sends none.
    - `POST /api/fs/preview`
    - `GET /api/fs/preview/:grant/:path(*)`
    - `POST /api/fs/write` saves `{ path, content, encoding? }` in place, in the encoding the file has on disk; `encoding` is the one the client read the file in (`X-File-Encoding`). A missing file is created in that encoding, UTF-8 when none is given. A UTF-8 file that starts with a byte order mark keeps it when the saved text has none (see the decision on file encodings below). A file that is plain ASCII on disk takes the client's encoding, so a Windows-1252 file whose accents were all deleted and typed again stays Windows-1252. Refusals leave the file as it was: a character the encoding cannot store answers `422` with `reason: 'unencodable'`, `encoding` and `character`; a file of `unknown` encoding answers `422` with `reason: 'unknown-encoding'`; a file whose encoding on disk differs from the client's answers `409` with `reason: 'encoding-changed'`.
    - `POST /api/fs/create` creates the empty file `{ path }` for New File, with missing parent folders, and never replaces anything: an existing file, folder or link at that name answers `409` with `reason: 'already-exists'` and stays as it was. It checks that the entry itself lies in the workspace (canonical parent folder, final name not followed), unlike a save, which follows a link at the name to its target; a link pointing outside the workspace or nowhere is therefore a taken name, not a refusal. See the decision on New File below.
    - `POST /api/fs/upload`
    - `POST /api/fs/delete`
    - `POST /api/fs/reverted-folders/check-restore` takes `{ files }` for the session directory. It checks repository-relative restore paths and answers `{ collision, paths }`. `collision` is the first path occupied by a non-empty directory or reached through a link, or `null`. On success `paths` contains absolute comparison keys for finding overlaps across sessions that share a checkout. An unavailable check fails the revert before any restore request. The web server and VS Code only check files for a verified local OpenCode; a configured loopback address alone can be a port forward.
    - `POST /api/fs/reverted-folders/remove` takes `{ files, turns }` and answers `{ removed }`. `files` lists the paths OpenCode deleted, relative to the repository. `turns` lists `{ since, until }` for each reverted turn, with `until: null` for a running turn. Cleanup removes empty parents of deleted files and empty ignored or untracked directory trees below the project directory. The VS Code extension host shares both operations with the web server.
    - `POST /api/fs/rename` — renames or moves within one workspace root and
      never replaces an existing destination: it returns `409` with
      `reason: 'already-exists'`, except for a case-only rename where the
      destination is the source itself. The check runs before the rename, so
      a file created in between can still be replaced. Moving a folder into
      itself or into one of its subfolders returns `400`; a missing source
      returns `404` with `reason: 'not-found'`.
     - `GET /api/fs/reveal` reports the host's file manager for the project menu, or `null` when it cannot launch one. On macOS the server must be owned by the console user, on Windows it needs an interactive session, and on XDG desktops it needs a display and `xdg-open`.
     - `POST /api/fs/reveal`
     - `POST /api/fs/clone`
     - `POST /api/fs/exec`
    - `GET /api/fs/exec/:jobId`
     - `GET /api/fs/list`
     - `GET /api/fs/search` returns `{ files }` with name, absolute path,
       relative path and extension. It accepts `directory` (active workspace
       when omitted), `query`, `limit` (default 60, clamped to 1..500),
       `includeHidden=true` and `respectGitignore=false`. Paths stay under the
       requested root, including symlink aliases.
    - `GET /api/fs/find-in-files` — find in files, see below.
    - `GET /api/fs/git-dirs` finds the git repositories below a folder for
      the Git surfaces and answers
      `{ path, repositories: [{ path, name }], complete }`. The walk
      (`git-directories.ts`) lists the folders up to 3 levels below the
      requested root with `readdir`, at most 3000 of them, in two
      breadth-first passes with siblings in sorted name order. The first
      pass reads the folders outside repositories: a found repository is
      recorded and its subfolders are set aside. The second pass spends what
      is left of the budget on the set-aside folders, so a repository inside
      a repository is in the same answer. `repositories` therefore holds the
      repositories outside other repositories first, shallower before
      deeper, then the ones inside repositories, and the same tree always
      answers in the same order. A `.git` directory, file, or symlink marks
      a repository, except a linked worktree of the root's own repository:
      a `.git` file whose git directory has the same common directory as
      the root's, neither listed nor walked into. The `gitdir` and
      `commondir` pointers resolve from real paths, as git reads them, so a
      checkout reached through a folder link or with a linked `.git` file
      is recognized too. Submodules (a `.git` file
      into `.git/modules`, no `commondir`) and worktrees of other
      repositories stay listed. The root's own `.git` is never reported: the client
      decides whether the root or a discovered repository is the one a
      surface works in. `node_modules`, `dist`, `build`, `.venv`, `target`
      and `.next` are skipped, and so is every folder the closest
      repository holding it ignores (the root when it is a repository, or a
      discovered one), read once per repository with
      `git ls-files --others --ignored --exclude-standard --directory`. A
      folder that is no repository applies no ignore rules. All reads of
      one request share one check-ignore timeout (2500 ms by default), so a
      slow mount delays the answer by that much at most; a failed read, or
      one past that time, hides nothing. Symlinked directories are followed, each real
      directory is walked once, and repositories are reported under the link
      path. `complete` is `false` when either pass left folders unread
      because the budget ran out, when a folder below the root could not be
      resolved or listed, or when `stat` on a link failed for a reason other
      than `ENOENT`, `ENOTDIR` or `ELOOP`. Folders deeper than the depth
      limit, skipped folders, and links that dangle, loop or lead to a file
      leave it `true`.
  - Returns completed command results on POST and retains recent results for GET by job ID. Background execution is refused.
  - Exec commands run with the terminal's PATH plus the user's and the project's environment variables for their directory (`environmentRuntime`, see `../environment`).
  - Enforces workspace boundary checks with active project + worktree fallback support.
  - The active project directory is validated with `fs.realpath`, so when the project root is itself a symlink the workspace base no longer matches the paths the client sends. Workspace resolution therefore retries against the raw directory the client requested (`requestedDirectory` from `resolveProjectDirectory`) before falling back to worktree roots. Symlinks are still resolved afterwards, and write/exec routes keep their canonical containment check against the resolved base.
- `createFsSearchRuntime({ fsPromises, path, spawn, resolveGitBinaryForSpawn })` from `search.js`
  - Returns `{ searchFilesystemFiles(rootPath, options) }`.
   - Supports fuzzy matching, hidden-file handling, and optional Git ignore filtering.
   - An empty query stops at `limit` candidates. A query walks the tree until it is exhausted or 10,000 files are inspected (`FILE_SEARCH_MAX_VISITED_FILES`): weak shallow matches would otherwise exhaust a candidate budget before exact deeper matches are ever visited. The ceiling mirrors `packages/vscode/src/bridge-fs-helpers-runtime.ts`, and both suites pin the two runtimes' agreement.

### Why workspace search supplements OpenCode

The shared file-search store keeps OpenCode's indexed hits in their original
order, appends unique filesystem hits for non-default toggles, then applies the
caller's result limit. Replacing the index with the icon-discovery walk would
drop normal results. Web, desktop, hosted mobile and Capacitor use this endpoint;
VS Code forwards the same flags to its extension-host search.

Git ignore reads use NUL-delimited paths, preserving Unicode, whitespace and
newlines. Git's quoted line output cannot be compared directly with filesystem
names.

`workspaceSearch: true` searches generated directories such as `build` and
`dist`, excludes only `.git` and `node_modules`, and removes the icon walk's
10,000-file ceiling. A 30-second deadline fails the search rather than returning
an unmarked partial answer. Default icon discovery keeps its existing bounds.

When the client closes the response (a new letter aborted the request) the walk
stops at its next batch, starts no more Git reads, kills the running one and
sends nothing. Typing a name otherwise leaves one whole-tree walk per letter
running at once. VS Code stops its own walk through `api:fs:search:abort`.

### Why a stopped walk kills Git without `taskkill /T`

On Windows the spawned `git.exe` is Git for Windows' launcher, so the kill leaves
the real `git` to finish that one read, about 250 ms in a 20,000-file checkout.
`taskkill` would start one more process per stopped read, on a path that exists
to start fewer. The Git service's untracked listing uses it because that listing
can walk for a minute.

### Why a file-link click checks the disk and not only the cached listing

`/api/fs/find-by-name` answers file links from one cached `git ls-files` listing
per folder (`workspace-file-names.ts`). Lookups during render use only that
listing, so a reply full of paths starts at most one Git process per 30 s. Git
still lists tracked files deleted from the working copy, and the cache misses
files created since, so a click sends `live=true`: its matches are checked on
disk, and when none exists the folder is listed again, unless that listing
already started after the click. Only a file known to be gone is dropped. One
that cannot be checked stays, and opening it reports the reason.

### Why a click walks the folder for a name Git does not list

Git's listing leaves out ignored files and is empty in a folder without Git. When it has no live match or fails, a click reads the folder and keeps files whose path ends with the name. Git answers first, so ignored copies do not make its result ambiguous. Render lookups do not walk because a reply can contain many links.

The walk skips `.git` and `node_modules`, as find-in-files and workspace search do, and follows no links, so a short link never resolves to a file outside the folder. It passes over unreadable subfolders, as Git does. It keeps only files with the link's file name and has no cache, so each click sees the current files. A walk past the 5 s deadline, or one that cannot read the workspace folder, answers 500 and the click shows "Couldn't open". On a Git project with 300,000 ignored build files the walk took 140 ms, and on a 700,000-file workspace 1.6 s, while the server answered other requests within 16 ms.

### Why workspace search reads ignored paths per repository

Workspace search runs `git ls-files --others --ignored --exclude-standard
--directory -z` once per repository in each query. Per-directory `check-ignore`
spawned hundreds of Git processes in a copied checkout; batching its input still
repeated path checks. Git's ignored-path listing keeps tracked files visible,
applies nested ignore and negation rules, and collapses fully ignored directories
so the filesystem walk can prune them. A nested `.git` file or directory starts
a separate read in that repository's context. A wholly ignored search root can
be reported as `./`; it excludes that root's contents. Git keeps directories with
tracked descendants expanded, preserving their tracked exceptions.
The reads live only for the current
query, so later queries see changed ignore rules and cannot share state across
requested roots. Icon discovery retains per-directory `check-ignore` and its
bounded walk.

### Find in files

`GET /api/fs/find-in-files?query=…&regex=true|false&limit=…&includeHidden=true&respectGitignore=false`
searches the active workspace (resolved like every other fs route, from the
`x-opencode-directory` header) for lines containing `query`, as text unless
`regex=true`. ripgrep runs the search (`content-search.js`), so what it covers
is what the file tree shows: `.gitignore` rules apply unless
`respectGitignore=false`, hidden entries stay out unless `includeHidden=true`,
binary files are skipped, and `.git` and `node_modules` never take part. A
lowercase query matches any case; one with a capital letter matches exactly
(`--smart-case`). The user's ripgrep configuration is ignored (`--no-config`).

The answer is `{ matches, stopped }`. Each match is one line:
`{ path, relativePath, line, column, text, ranges, cutStart }`, where `column`
is the 1-based position of the first match in the original line, `text` is the
line without indentation, cut to at most 200 characters, and `ranges` are
`[start, end)` offsets inside `text` (UTF-16 code units, converted from
ripgrep's byte offsets). A match more than 48 characters into a line is shown
with 24 characters before it and `cutStart: true`. ripgrep runs in the
canonical project directory, but `path` is built under the directory the client
requested (`requestedDirectory`), so a project opened through a symlink gets the
same paths as its file tree. Matches are sorted by path,
then line.

`limit` defaults to 200 and is capped at 500; when it is reached the process
is killed and `stopped` is `'limit'`. A search running for 30 seconds is killed
too and answers what it found with `stopped: 'deadline'`. Neither is an error.
When the client closes the response (a new keystroke aborted the request) the
process is killed and nothing is sent. A failed search is never an empty one:
an invalid regular expression answers `400` with `reason: 'invalid-pattern'`
and ripgrep's reason as `error`; a server without ripgrep answers `501` with
`reason: 'search-unavailable'`; any other failure answers `500` with
`reason: 'search-failed'`. ripgrep exits with code 2 after a search that found
matches but could not read every file, which counts as a success.

ripgrep itself (`ripgrep.js`, composed in `feature-routes-runtime.js`) is taken
from, in order: `Resources/ripgrep` in a packaged desktop build, staged for the
target architecture by `packages/electron/scripts/prepare-ripgrep.mjs`; the
`@vscode/ripgrep` platform package, an optional dependency of this package that
npm and Bun install for the current platform; `rg` on the PATH user commands
get. A found binary is kept for the process lifetime; a miss is looked up again
on the next search. The stderr pipe is read to the end, for the reason below.

Both search and directory listing discard Git ignore-read stderr at spawn.
They consume stdout for ignore matches. Never create an unread stderr pipe:
Git diagnostics can fill it and block the child indefinitely, so repeated
searches accumulate live Git processes. Both also kill a Git ignore read
(`check-ignore`, or the `ls-files` of a name that reads as a pattern) that has
not exited within `OPENCHAMBER_GIT_CHECK_IGNORE_TIMEOUT_MS` (default 2500 ms,
`0` disables it) and continue without the answer it would have given.
`git-process.test.js` exercises both
paths with real OS pipes, twelve concurrent checks, and 2 MiB of diagnostics
per child. Successful completion must preserve ignore filtering and reap all
twelve children. Workspace search applies the same timeout and fallback to its
`ls-files` child.

## Composition contract with `index.js`
- `index.js` provides composition-time dependencies only (platform primitives + callbacks such as `resolveProjectDirectory`, `normalizeDirectoryPath`, and `buildAugmentedPath`).
- `index.js` no longer owns FS route handlers or FS exec job state.
- The composition root passes the Git network operation service's `cloneRepository` adapter. The FS module does not construct or spawn Git for clone.

## Invariants

- Missing chat roots retain the existing ancestor's disk casing, so the first directory creation and later OpenCode sessions address the same root.
- Watch signals request fingerprint checks. A changed fingerprint is reported only after 2 consecutive equal checks, so callers observe settled changes.
- An aborted workspace search never publishes results. A killed Git ignore read yields no ignored paths, so publishing that walk could expose an unfiltered answer.
- Repository discovery skips unreadable descendants while root failures reach the route's shared error mapping. A bad subtree cannot hide other discoverable repositories, and the answer then carries `complete: false`.
- Repository discovery lists the repositories outside other repositories first, breadth-first with sorted sibling names, and the ones inside repositories after them. The client auto-selects the first visible repository for a root that is no repository (`chooseAutoNestedRepo` in `packages/ui/src/lib/nestedRepositories.ts`), so a different order changes which repository opens.
- A repository outside other repositories is never missed because of folders inside a repository: the walk reads every folder outside repositories before it spends any of the budget inside one.
- An exec job captures at most 1 MiB of raw output across stdout, stderr and all commands. Each result that loses output reports `outputTruncated: true` in both POST and GET. The marker leaves the command's exit status unchanged.
- Completed exec results expire after 30 idle minutes, even without more requests. The store holds at most 64 results and 16 MiB of encoded response data. It evicts the least recently completed or read result first. The store keeps the JSON body POST sent, encoded once, so the bytes it counts are the bytes on the wire and GET returns the same body. A response too large for the store is returned by POST only.

## Decisions

### Why repository discovery calls a walk cut only by depth complete

`complete` tells the client whether the list covers everything the walk is meant to reach: 3 levels below the root. It turns `false` when the folder budget runs out or a folder cannot be read, because then a repository within those 3 levels may be missing. A link counts as unread only when `stat` fails for a reason other than a dangling, looping or non-directory target: a permission error can hide a folder, a missing target cannot. Folders deeper than 3 levels exist in almost every project, so a flag that counted them would be `false` nearly everywhere and a warning built on it would show on every project; the maintainer decided the UI must not warn about that. The rejected alternative is reporting every cut, depth included. A client that needs a deeper repository asks again with a discovered repository as the root.

### Why repository discovery hides linked worktrees of the root repository

A linked worktree inside the project (`.worktrees/feature`, with a `.git` file pointing back into the root's `.git/worktrees`) is another checkout of the root repository, so listing it gave the Changes panel a second group for the same repository under another name, with its own branch and commit box. The walk compares common git directories (the `commondir` a linked worktree's git directory names) and drops a match together with its subtree, whose submodules are copies of the root's. The check runs on the server, where the `.git` file can be read, rather than in the client, which only sees paths. The rejected alternative is hiding every `.git` file: submodules use one too and are real repositories to commit in. A linked worktree of another repository, or one inside a project folder that is no repository, stays listed: there it is the only checkout the project shows.

### Why repository discovery skips folders a repository ignores

Clones that tools and scripts leave in an ignored folder (`tmp/`, caches, vendored checkouts) are no work of the project, yet each one with changes got its own group in the Changes panel. The maintainer called that a bug, so the walk asks each repository it enters for its ignored folders and does not walk into them; a nested repository's own ignore rules apply below it. The answer comes from one `ls-files --directory` per repository (46 ms on this repository with a 17 GB ignored `tmp/`), which collapses wholly ignored folders and leaves the walk's folder budget for the rest; per-folder `check-ignore` would start a process for every listed folder. The rejected alternative is listing ignored repositories too, for a parent repository that ignores child clones on purpose: rare, and the child is still one click away as a project of its own. A folder that is no repository has no ignore rules to apply, so a plain folder of projects keeps every repository.

### Why repository discovery reads the folders outside repositories first

The walk makes two passes over one folder budget. The first stops at every repository it finds and sets that repository's subfolders aside; the second reads the set-aside folders. A project with many repositories side by side has thousands of folders inside them: 55 repositories with 60 folders each hold 3,300. In a single breadth-first queue those folders come before a repository three levels down beside them (`work/client/project`), the budget ends first, and that repository is missing from the list. Two passes keep every repository outside the others in the answer, in the order the client's auto-select relies on, and the folders inside repositories get only the budget the first pass did not need. The rejected alternative is the single queue, which is shorter and loses a repository the user can see in the file tree. Both passes share one budget: a second budget would double the slowest request for no measured need.

### Why the discovery folder budget is 3000

The budget bounds how long one request can take, and the number comes from timing the walk (Apple M1, macOS, warm file cache; the walk costs about 65 microseconds per folder):

| Tree | Folders listed | Time, Bun / Node | `complete` |
|---|---|---|---|
| A root repository with 26 nested repositories, 60 folders in the first two levels of each, one repository inside another (the shape reported in #6907) | 1,595 | 99 ms / 107 ms | `true` |
| The same shape with 80 nested repositories, which uses up the budget | 3,000 | 187 ms / 204 ms | `false` |
| This repository as a single root | 110 | 8 ms / 8 ms | `true` |

3000 leaves the reported shape almost twice the room it needs and keeps the slowest request near 200 ms. A budget of 4000 takes 253 ms on Bun and 274 ms on Node when used up. A budget of 100 runs out inside a single ordinary repository: this one has 110 folders within 3 levels. The walk stays sequential and uncached, because a plain budget meets the target; caching or parallel listing would add state to invalidate for no measured need.

### Why canonicalization stops at the parent

Write, delete, rename and mkdir canonicalize the parent directory through `canonicalDirectoryPath` and re-check containment against the canonical workspace base, because the lexical resolution above accepts `<workspace>/link/x` for any `link` inside the workspace. Write also canonicalizes an existing target, so writing through a symlink file cannot land outside. The authorized base is canonicalized the same way, through its nearest existing ancestor, so a chats root that does not exist yet and is reached through a home alias still contains its first folder. Mkdir of the authorized base itself follows a link at the base, as `mkdir` does, so a base reached through an alias stays creatable. These checks live in `workspace-target.ts`.

The rejected alternative is canonicalizing the whole target for every route. It reads as stricter, and it changes what delete and rename mean: `realpath` on a symlink returns its target, so deleting `<workspace>/note` would delete the file it points at outside the workspace instead of removing the link, and renaming would move that target. Keeping the leaf as the caller wrote it keeps link semantics while the parent check keeps the operation inside the boundary. The upload route already worked this way, and this is the same shape.

A concurrent swap of the link between canonicalization and the operation can still land outside; closing that needs dirfd-relative operations, which neither this module nor the upload route has.

### Why only a chat's session folder falls back to the chats root

A project such as the home directory can contain the chats root lexically while a link or junction puts the real folder elsewhere. Checked against the project, creating the first chat of a day answers 403. When the workspace check refuses, mkdir and delete of `<chats root>/<YYYY-MM-DD>/session-<id>` therefore repeat the same canonical containment check with the chats root as the base. `containedChatSessionFolder` in `workspace-target.ts` owns that rule. Checking the chats root first would refuse a target behind a day folder that links elsewhere inside the project, which the workspace check allows.

The rejected alternative is picking the deepest root for every route. Rename requires both paths to share a base, so it would refuse moves between a project and a managed folder inside it, and an HTML preview would get a narrower read root.

### Why route inputs retain property and string guards

HTTP bodies and thrown values expose only optional unchecked properties until
their existing tests succeed. Property-access guards accept non-null primitives
as JavaScript does; object-only error checks still exclude primitives and functions.
Directory normalization preserves non-string inputs, so its generic overload
does not promise that an unchecked preview path becomes a string. Exec commands
remain unchecked array elements until each command passes its string test.
The optional file-miss predicate retains the exact four accepted error codes.

`FsRouteDependencies` owns the composition contract. Search accepts a nullable
`resultRoot` because the project resolver can return null and the search already
falls back with `options.resultRoot || rootPath`. Source imports retain `.js`
specifiers, including the converted `../path-realpath-cache.ts` helper.

### Why download filenames retain an ASCII fallback

RFC 5987 clients receive the encoded full name through `filename*`; older clients
receive an ASCII `filename` without control characters, quotes or backslashes.
The ASCII Unicode property expresses the original byte-range filter without a
control-character regular expression.

### Why folder watchers share a timer contract with their test clock

Native timers and the deterministic clock have different handles. The watcher
keeps the handle type supplied by its clock so cancellation uses that same type.
The harness supplies clock advancement and watch signals without OS waits.

### Why search checks pipe and ignore-read occupancy

The spawn options request stdout and, for `check-ignore`, stdin. Missing pipes
follow the existing failed-read fallback. Each workspace ignore map entry holds
the query's pending read before the walk consumes it; an absent entry is an
invariant failure.

### Why the bare Node import test strips types from copied helpers

The test copies helpers as JavaScript into a directory without dependencies or
the source resolver. Removing type syntax from those copies preserves its check
of the packaged JavaScript import graph.

### Why project discovery uses JavaScript realpath and not native realpath

Project probes use the same JavaScript `fs.realpath` as settings. Native realpath also resolves Windows `subst` and mapped drives, changing the identity settings retain and preventing recognition of an already-added project.

### Why Git path reads share a bounded cache and not arbitrary exec results

Repository path metadata stays effectively static during a short TTL, so a shared read absorbs repeated client initialization requests. Only successful allowlisted, side-effect-free `rev-parse` queries enter the cache; transient failures remain retryable, LRU hits preserve the original expiry, and entry-count and byte bounds limit growth in long-lived deployments.

### Why exec keeps draining output after the capture limit

Leaving a pipe unread can block the command on a write. The runner discards bytes beyond the limit and retains each stream's valid UTF-8 prefix. Settling the command ends capture even if a pipe stays open. Completed Git reads enter the cache only if their output is complete, and a hit must fit the remaining budget. In-flight reads share only when their budgets match.

### Why exec result reads also check wall time

The expiry timer releases output when no client reads it. A host can sleep past the wall-clock deadline before that timer fires. GET checks the deadline before refreshing an entry, so it cannot revive an expired result.

### Why repeated Git reads reuse environment state and not refresh commands

Automatic Git path queries reuse the directory's environment variables without rerunning its environment command. Other exec commands may refresh that state while retaining the terminal's augmented PATH.

### Why raw and preview responses serve single ranges

The media viewer's consumers request single spans, so multi-range headers receive the whole file without multipart machinery. Streaming keeps large recordings and PDFs out of server memory; empty files bypass range streams, files open before span headers commit, and response closure destroys the stream because `pipe()` alone can leave a paused source holding its file handle.

### Why text writes overwrite the file in place and not truncate it or rename a temporary file

`/api/fs/write` saves files the user edits in the Files panel, so it writes the way an editor does: it opens the existing file, overwrites its bytes from the start, then truncates the old tail. A reader never sees the file empty, which is what the earlier `O_TRUNC` race broke. A same-directory temporary file renamed over the target was the previous design; it creates and renames entries in the folder, and watchers on the project (watchexec, dev servers) see that as a change of the folder itself, pass it through their extension filters and restart on every save. It also replaced the file with a new one, losing its mode (an executable script lost `+x`) and its hard links. A new file is created with `wx`, so a dangling link cannot create its target outside the workspace. Writes to one path run one after another inside the server, because two interleaved writes would let the later truncate pad or cut the other's bytes. The route also handles saves of one requested path in the order they arrived, path checks included: those checks take varying time, so without that a save could reach the write queue ahead of an earlier one, and the earlier content would end up on disk. The cost is that a reader in the middle of a write can see the new start with the old tail, and a crash or a full disk then leaves a partly written file, as in other editors; the Files panel keeps the draft and shows the save error, so saving again recovers it. The unchanged-content check runs inside the same queue, so it sees the result of every earlier save to that path. OpenChamber's own state files never go through this route and keep their atomic writers. Reads still retry an unexpectedly empty result when the preceding stat reports content, because other programs can truncate between stat and read. New uploads publish a flushed same-directory temporary file through a no-replace hard link so a racing destination remains intact.

### Why a save keeps the file's encoding and not UTF-8

A save that re-encodes a Windows-1252 file as UTF-8 rewrites every accented byte on lines the user never touched, and a file that was read with replacement characters loses those bytes for good. So the write reads the file again, detects its encoding the same way the read did, and encodes in it. Windows-1252 maps each byte it defines to one character and back, so untouched lines keep their bytes. Detection stays conservative: a file that is valid UTF-8 is always UTF-8, and Windows-1252 is rejected when the file has a byte Windows-1252 leaves undefined, a control byte other than tab, line breaks, form feed, end-of-file (`0x1A`) and escape, three non-ASCII letters in a row, which is how Cyrillic, Greek or Japanese text in a legacy code page reads as Windows-1252, or one of `£ ¥ ¯ ³ ¹ ¿` right after a letter, which is how the Polish letters `Ł Ą Ż ł ą ż` of Windows-1250 read (`za¿ó³æ`). Bytes would survive a save of such a file, but its text is shown wrong and its own letters cannot be typed, so it opens read-only. The cost is that a Windows-1252 file writing `m³` opens read-only too; Spanish `¿Qué` stays editable because the `¿` follows no letter. Such a file is `unknown`: shown, never written. The server detects on every write and compares with the encoding the client read the file in, refusing a mismatch: a file read while another program was writing it, or recoded on disk since, would otherwise have its decoded text written back in another encoding. A client that sends no encoding gets the detected one. The Files view's git change marks compare against `getFileDiff` in `../git/service.ts`, which decodes both sides with the same detection, so a Windows-1252 file shows no changed lines it does not have. The table is written here because Node's `TextDecoder` has no encoder for legacy code pages and the project adds no dependency for one. A UTF-8 byte order mark is the first character of the text `GET /api/fs/read` sends, and the browser drops a leading mark when it decodes the response (`Response.text()`), so the Files editor saves its text without the mark. The write therefore puts the mark back in front when the file on disk starts with one and the saved text does not; text that starts with U+FEFF is written as it is. The cost is that no save removes a file's mark, which the editor never shows anyway. Decoding the read with `ignoreBOM` in the client was the alternative: every reader of the files API would then get U+FEFF as the first character of its text.

### Why New File has its own route and not a flag on the save

New File must keep a file whose name is taken, while a save writes over the file it names. A create-only flag on `POST /api/fs/write` would be ignored by a server older than the flag, which would then empty the existing file. So New File calls `POST /api/fs/create`, which a server without it does not have: it passes the unknown path on to OpenCode, and the answer is a `404` or a response without `success: true`. The web client reads either as `reason: 'unsupported'`, the dialog stays open with its name and says that server cannot create files safely, and nothing falls back to `POST /api/fs/write`. A client older than the route still sends New File as a save, so on a current server it keeps the old behavior until the client updates.

### Why content search consumes chunks incrementally and not repeated growing buffers

Minified files can produce lines tens of megabytes long. Pending chunks are joined once per complete line, sorted byte offsets advance through newly decoded bytes only, and stderr keeps draining after the retained diagnostic limit so the child cannot block on a full pipe.

### Why search errors select a diagnostic line and not the whole stderr preamble

Ripgrep's invalid-pattern diagnostics include the pattern and a caret before the useful `error:` line. Search failures show that reason when present and otherwise use the first diagnostic line.

### Why preview annotation uses a parent bridge and byte-preserving injection

The preview's opaque origin prevents direct app access, so only messages from the frame's parent can request evaluation inside the page's existing sandbox permissions. Injection uses a latin1 view to keep byte offsets and preserve ASCII-compatible encodings; placing the script after the document anchor preserves standards mode, and UTF-16 pages remain unchanged.

### Why desktop ripgrep uses a staged binary and not the build host's package

Cross-built desktop apps require the target architecture's staged binary because the optional npm package matches the build host. Failed lookups remain uncached so installing ripgrep makes a later search work without restarting the server.

### Why bare-name lookups share a workspace listing and not one Git process per name

Git startup and Windows untracked-file walks make repeated name lookups expensive, so concurrent requests share a short-lived workspace listing. A deadline and output-size cap bound the work and retained data. A render lookup answers 500 when no listing succeeds: Git fails, the folder is not a repository, or the listing exceeds either limit. A click walks the folder instead and answers 500 only when the walk fails too, so it shows "Couldn't open" and not "not found".

### Why Windows folder reveal uses the default handler and not Explorer selection

Opening a folder through its default handler respects replacement file managers. File selection inside a folder remains Explorer-specific. `windows-shell-open.ts` runs both through PowerShell `Start-Process`, and the desktop app's project header button imports the same helper so every way to open a project folder lands in the same file manager.

### Why Windows folder reveal restores a hidden Explorer window

When Explorer already has a hidden window for a folder, ShellExecute routes the folder to that window without showing it, so clicking a folder link appears to do nothing. After `Start-Process`, `openWindowsFolder` looks in `Shell.Application.Windows()` for a hidden window that belongs to `explorer.exe` and shows the same folder, and calls `Shell.Application.Open(path)`, which shows that window again. Paths are compared decoded, so names with spaces or `#` match.

The check runs only when the `Directory` and `Folder` registrations in `HKEY_CLASSES_ROOT` positively name Explorer: the default verb's whole command is the Windows `explorer.exe`, and its `DelegateExecute`, which Windows prefers over the command, is absent or the shell's own folder handler, which stock Windows registers next to the Explorer command (`STOCK_EXPLORER_DELEGATE_EXECUTE`). Stock Windows gives `Directory` the default verb `none` and no `open`, so `Folder` decides there. A command that only mentions `explorer.exe` can belong to a replacement such as Directory Opus, so any other or unreadable registration leaves the default launch alone.

A failed `Start-Process` ends the script with a nonzero exit, and the caller reports it. Everything after a successful launch is best effort and exits 0, because the folder has already been handed to its handler.

### Why the Windows reveal path travels in an environment variable and not in the command text

PowerShell ends a single-quoted string at `'` and also at the typographic quotes U+2018 to U+201B, which folder names carry after autocorrect. With the path inside the command, `Bob’s app` failed to open, and a folder named `x’;calc;’` ran `calc`. Read from `$env:` the path is never parsed as code, so no escaping rule has to keep up with PowerShell's quote set.

## Legacy clone route

`POST /api/fs/clone` remains for existing clients. It requires `unverifiedConfirmed: true` alongside `remoteUrl`, `destinationPath`, and optional `gitIdentityId`. Without explicit confirmation it returns `409 GIT_NETWORK_OPERATION_REQUIRED` before filesystem or Git work. First-party clients use the planned clone intent instead. If `destinationPath` names an existing directory or ends in a path separator, the route appends the repository name inferred from `remoteUrl`. Otherwise it treats the resolved path as the exact clone target.

The route rejects an existing exact target with `409`. It delegates the resolved target and confirmation to the Git network operation service. A successful response remains `{ success: true, path, output }`; `path` is the exact absolute target and `output` is redacted compatibility output, currently an empty string. A retained checkout after binding or cleanup failure returns HTTP 200 with `{ success: false, state: 'partial', setupRequired: true, path, operationId, error }`. Clients must finish setup on that path, not retry clone. The route never returns raw Git stdout, stderr, credential-bearing endpoints, or private filesystem details in error text.

The Git service validates a selected commit identity before planning or spawning and applies it to the operation-owned temporary checkout. It then exclusively claims the destination and publishes each checkout node with no-replace operations. Failed publication moves the destination root to an operation-private same-parent quarantine before checking recorded identities and contents. Exact operation-owned trees are deleted only from quarantine. Changed trees are restored without overwrite when possible; restore conflicts remain quarantined and make cleanup fail. The temporary checkout follows the same rename-first rule, and recursive deletion never targets either original pathname. See `../git/DOCUMENTATION.md` for the canonical clone protocol, deadline, publication ownership, cleanup, transport, and runtime contracts.

## Notes for contributors
- Keep filesystem policy (workspace root checks, error mapping, exec timeout behavior) inside this module, not in the composition root.
- Keep Git process, transport, credential, cancellation, and clone cleanup policy in the Git network operation service. The legacy clone handler may resolve its compatibility target and map the service result, but must not spawn Git.
- Workspace checks accept, besides the active workspace and its worktrees, the **managed roots**: the OpenChamber config root and the managed chats root (`managedChatsRoot` dependency; `OPENCHAMBER_CHATS_DIR` upstream, default `<config root>/chats`). Chat worktrees may legitimately live outside every project workspace. With no project directory resolved, only the chats roots are accepted: the managed chats root and `<config root>/chats`, each also by its canonical path. A first chat then works on an install with no project; the rest of the config root still needs a resolved project.
- `GET /api/fs/home` preserves `{ home, chatsRoot }` and adds `canonicalChatsRoot` and `canonicalLegacyChatsRoot`, resolved by the server's filesystem. If a root does not exist yet, it resolves the nearest existing ancestor and appends the missing segments, without creating directories. Errors resolving the configured root fail the request. A failed legacy lookup warns and omits only that optional alias, retaining exact legacy matching without blocking an accessible relocated root. Clients use confirmed aliases for exact membership while keeping the original roots as folder/scope identities. `chatsRoot` is the server-resolved managed chats root; clients must use it instead of joining `home` + the well-known segment (a relocated root does not contain that segment).
- The server creates the managed chats root at startup (`ensureChatsDir` in `lib/data-dir-migration.js`, called from `main`). The UI reads that folder as soon as a new chat opens, and OpenCode fails every read of a missing folder, so on a fresh install the sidebar used to report "Could not initialize workspace" until the first chat created it. A root that cannot be created only logs a warning.
- Workspace authorization accepts both the configured managed paths and their filesystem-confirmed canonical roots. Canonical lookup runs only when lexical workspace/managed-root checks fail. One failed managed-root lookup cannot reject an independently authorized root or worktree. Path comparisons remain case-sensitive on POSIX: distinct Linux directories named `chats` and `Chats` never become aliases through string folding. Shared UI keeps exact root membership for classification and directory cleanup.
- Filesystem `EPERM`/`EACCES` failures use the stable `reason: "os-permission"` response marker. Workspace-boundary policy denials must not use that marker because a native folder picker cannot remediate them.
- `GET /api/fs/directory-stat?path=...` uses one `stat` without listing contents or resolving project topology. It follows the same authenticated directory-discovery path policy as `/api/fs/list`, including targets outside the active workspace. A directory returns `{ isDirectory: true }`; `ENOENT` returns `not-found`, and a file or `ENOTDIR` returns `not-directory`. Permission and other failures remain distinct from a missing path. VS Code explicitly returns 501, so the shared client treats its probe as unknown.
- HTML previews are untrusted content. Authenticated `POST /api/fs/preview` takes `{ path }` and returns `{ grant, expiresAt }`. The read root is the project, or the page's own folder for a managed base or a page opened outside the workspace with `allowOutsideWorkspace=true`. The grant expires after ten idle minutes.
- `GET /api/fs/preview/<grant>/<absolute path>` needs no session. Relative URLs carry the grant. Every request, including embeds and inline reads, must stay under the grant's base and resolve inside its canonical read root. Other managed roots confer no access. A boundary violation or invalid grant returns 403. CORS alone cannot protect bytes from a client holding the URL.
- Preview assets use the raw route's single-range stream under the preview sandbox and 100 MiB file limit. HTML always returns the full document because injecting the annotation bridge changes its byte offsets.
- Preview files use `sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads` without `allow-same-origin`, even in a separate tab. `Access-Control-Allow-Origin: null` lets the opaque page fetch permitted assets. The first script in HTML is `preview-bridge.js`. It runs the parent's annotation code in that sandbox and substitutes in-memory storage and an empty cookie for APIs that throw on opaque origins. Injection follows the head, html or doctype anchor to preserve standards mode and skips UTF-16 pages.
- Raw HTML and XHTML download as attachments. Raw HTML, XML, SVG and JavaScript responses carry `sandbox` and `nosniff` even for byte ranges. SVG stays embeddable as an image. Both routes retain the server's frame restrictions.
- `GET /api/fs/raw` answers one `Range: bytes=…` span with `206`, `Content-Range` and a stream from disk (`byte-range.js` reduces the header to a span). Media elements send a span on every seek, and Chromium and WebKit refuse to seek without a `206`, so the viewer's audio and video players depend on this. A whole-file request streams from disk the same way, so a large PDF or recording never sits in server memory. The MIME table (`FILE_MIME_MAP`) is shared with `/api/fs/preview` and covers images, PDF, audio, video, fonts, CSV/TSV and Mermaid.
- File read, raw and stat routes accept outside paths with `allowOutsideWorkspace=true` under the normal server authentication and OS permissions. They do not require a separate file grant. Legacy grant parameters are ignored. Workspace-scoped reads resolve symlinks after checking the requested path. Write, delete, rename and mkdir canonicalize the parent directory, and the existing target for write, before the boundary check, so a directory symlink inside the workspace cannot carry the operation outside it. Renaming or deleting a symlink acts on the link itself, not on its target.
- Read, raw and stat preserve whitespace in absolute file targets. These paths are already resolved filenames; applying pasted-directory cleanup would read a different file. Relative and tilde inputs keep directory normalization, and workspace and symlink authorization remain unchanged.
- `GET /api/fs/stat?optional=true` answers `{ path, exists: false }` without error logging for `ENOENT`, `ENOTDIR`, `EINVAL`, and `ENAMETOOLONG` from the target's `realpath` or `stat`. Chat-token probes can produce invalid paths or invalid ASAR names, so these expected misses stay quiet. Unexpected failures such as `EIO`, `EMFILE`, and internal errors still log and return `500`; OS permission errors remain `403`. Without `optional=true`, a missing path returns `404` and other non-permission failures log and return `500`. VS Code's local filesystem proxy is unchanged and retains its own error mapping.
- If adding new `/api/fs/*` endpoints, add them in `routes.js` and extend this document.
- `routes.js` and the sibling modules it imports load with Node built-ins only: `routes.test.js` imports a copy of them in a bare Node process without `node_modules`, the way a packaged desktop build once failed to load them. A new sibling module goes into that test's copy list and takes its value guards from `../shared/guards.js` rather than from a dependency.
- `GET /api/fs/list?respectGitignore=true` and icon discovery leave out the entries `listIgnoredPathsWithin` in `../git/ignored-paths.ts` names, all reads of one folder within one time limit: each entry is checked against the ignore rules by its own name, and a tracked file or a folder that holds one stays listed. See *Why a name that reads as a pattern gets a second, literal check* in `../git/DOCUMENTATION.md`.
- `GET /api/fs/list` may resolve symlinks with `realpath` to read directory contents, but the response `path` and each entry `path` must stay in the caller's requested path space (`path.join(requestedPath, name)`). Returning real paths breaks file-tree expansion for directories reached through workspace symlinks.
- `POST /api/fs/upload` accepts one `application/octet-stream` body with `path` and optional `overwrite=true` query parameters. The body streams into a same-directory temp file with a 100 MiB default cap configurable through `OPENCHAMBER_FS_UPLOAD_MAX_BYTES`; failed and oversized uploads clean up that temp file. An oversized body is rejected with `413` carrying `reason: 'too-large'` and the effective `maxBytes`, so a client can name the limit it hit. A path that resolves outside the workspace is rejected with `403` carrying `reason: 'outside-workspace'`. New files commit through an atomic no-replace link, existing files return `409` unless overwrite is explicit, directory targets are rejected, and the destination parent resolves before writing so uploads cannot escape through workspace symlinks.

### Why reverted folders are removed by creation time inside the reverted turns

Git snapshots contain no empty folders. Cleanup uses the creation time of the folder and its descendants to remove only empty trees made during one of the reverted turns. One span from the first turn to the last would also remove folders created between turns. Parents of files OpenCode deleted only have to be newer than the first reverted turn: restoring and reverting again can recreate those parents after the turns ended. Parents of removed ignored or untracked folders still use the individual turn windows. Git lists candidates, and the project boundary, canonical paths, creation time support and walk budget limit the cleanup.

An ignored folder can contain files the user added during the same turn, and Git cannot recover them. Cleanup keeps any tree containing a file or a symlink, and removes eligible empty trees with bottom-up `rmdir` so a file arriving after the walk stops its removal. Populated folders can still be deleted explicitly from Files or the editor.

### Why the restore check precedes cleanup

OpenCode may replace a directory when checking out a snapshot file, or remove it recursively if the selected path is absent from the snapshot. Both operations can destroy ignored files before cleanup runs. Check the current filesystem for every restore path before issuing any restore in the cascade. The check does not depend on Git's current ignore rules or on whether a path exists in the target tree.
