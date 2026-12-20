# Project identity

## Ownership

This module decides which key a project's portable data is stored under, keeps
that answer in `<userConfigRoot>/project-identities.json`, and moves the data
when the answer changes. A project is still addressed everywhere by its path id
(`path_<base64url>`, `../projects/project-id.ts`); the identity is a second key
next to it, used only for storage.

Portable data, stored under the identity:

| Data | Owner | Where |
|---|---|---|
| Notes, todos, plans | `../project-context` | `<projectsDir>/<identity stem>/context.json`, `plans/` |
| Project memory and its dreaming state | `../agent-memory` | `<projectsDir>/<identity stem>/memory.json`, `memory-dream.json` |
| Personal project setup (worktree setup, actions, draft starters, shared-setup trust) | `../projects` | `<projectsDir>/<identity stem>/setup.json` |
| Project environment variables and secrets | `../environment` | `environment.json`, `projects[<identity>]` |

Data that stays with one checkout, under the path id: the notes-in-repository
switch, scheduled tasks, scheduled worktree cleanups and loop approvals (`<projectsDir>/<path stem>.json`), the
project's label, icon and color in settings, and the team file
`<repo>/.openchamber/project.json`.

Each store owns its format: this module calls their `adopt*` functions and
never reads or writes their files itself, except to set a moved folder aside.

## Identity format

```ts
type ProjectIdentity =
  | { kind: 'git'; id: string; remote: { name: string; url: string }; subpath: string; upstream?: string }
  | { kind: 'path'; id: string };
```

- `remote.url` is the remote key: `<host>/<path>` with the host lowercased, no
  user, password, port, query or `.git` (`remote-url.ts`). Every transport
  spelling of one repository gives one key (`https://`, `git@host:`, `ssh://`,
  `git://`, `ssh.github.com:443`, the two Azure DevOps spellings). Ports are
  dropped because a self-hosted forge usually serves SSH and HTTPS on
  different ports; two separate forges on one host under different ports
  would share a key. Owner and
  repository names are lowercased on forges that treat them case-insensitively
  (GitHub, GitLab, Bitbucket, Codeberg, Azure DevOps) and kept as written
  elsewhere. An SSH host alias is resolved with `ssh -G` to the host it names.
- `subpath` is the project folder relative to the repository's top level,
  `/`-separated, `''` at the root, so two folders of one monorepo are two
  projects.
- `id` is `git_` + the first 32 hex digits of SHA-256 over the JSON text
  `["<remote.url>","<subpath>"]` (`gitIdentityIdOf`), so no remote key and
  folder pair can spell another pair. It is the storage key and the same on every machine
  with a checkout of that repository folder.
- The remote is `origin`, else `upstream`, else the only remote, else the first
  by name. Remotes that name a folder on this machine (`/srv/repo.git`,
  `file://`, `../repo`) are skipped. When `origin` is followed and an
  `upstream` with a different key exists, its key is kept as `upstream`.
- A folder that is not a repository, or has no remote outside this machine,
  has `{ kind: 'path', id: <its path id> }`: its data stays where it always
  was.

Code that holds a remote URL and looks for the local project computes the id
with `normalizeRemoteUrl` and `gitIdentityIdOf`, then asks
`projectIdsWithIdentity`.

Account sync enumerates the distinct registered identities and subscribes to
completed registry changes so it can retry an item when its checkout appears.
`projectIds` enumerates the registered local path ids. `subscribe` signals
after a changed registry is persisted, so account sync can retry deferred
project data when a checkout is registered.

## Invariants

- The registry is the authority. A failed probe (git missing, timed out, folder
  unreachable) keeps the recorded identity; a project with no record stores
  under its path id. Fetch failure never turns into "no identity".
- `storageIdOf(projectId)` is synchronous and answers from memory, so every
  store keeps building its paths without awaiting git.
- A project is probed again only when its repository's `config` file changed
  (path, mtime and size are recorded); a folder outside git is probed on every
  reconcile, which is one failing `git rev-parse`.
- Reconcile runs once at startup before any route serves project data, and
  again whenever `projects` in settings changes, awaited inside the settings
  write, so a project added through the UI or `POST /api/openchamber/directory`
  has its identity before the response returns.
- When a project's identity changes from A to B, its data moves from A to B
  only when no other listed project stores under A once this reconcile is
  applied (the plan counts every project's probed identity, so a checkout
  added in the same pass keeps A's data). A project with an unfinished move
  finishes it before its identity may change again. The mapping is set
  before the move, so new writes go to B and wait on the stores' locks while
  the move runs. Each store joins by entry id and keeps the target's entry on a
  clash, and keeps the source's copy in the source folder (personal setup
  still in a checkout file is first written there); the source folder is
  then renamed to
  `<projectsDir>/.identity-backup/<stem>-<ms>`, so what a clash dropped can
  still be read there. The server leaves the source directory in place if
  resolving the new context, memory, or dream-state path still traverses it.
  The new identity remains active and its links still work.
  A move that fails is recorded as `pendingFrom`
  with `pendingStep`, the number of stores already moved, and the next
  reconcile resumes at that store, so an edit made after a store moved is not
  overwritten by moving it again. A pending move whose source another listed
  project will use is dropped instead of retried. Environment variables that
  would exceed the limits once joined stay pending under the old key, with a
  warning on every reconcile, until there is room.
- An unreadable registry is set aside as `project-identities.json.unreadable-<ms>`
  and rebuilt by probing every project again. That is safe because the data
  under an identity never moves when the identity is found again.

## Decisions

### Why a second key and not a new project id

The path id names a project in settings, URLs, sessions, drafts and the UI's
own id mirror. Replacing it would touch every one of them and break links to a
checkout. A storage key resolved on the server changes only where data is
kept, and every route keeps taking the path id.

### Why a hash and not the readable remote key

Storage keys become folder names and show up in logs and diagnostics people
share. A hash keeps repository names out of them while staying the same on
every machine. The readable key is kept beside it in the registry. Settings
does not show it: a row a person can neither change nor act on is noise. The
project's General tab shows a section only when this checkout shares its data
with another project in the list, naming those projects.

### Why `origin` wins over `upstream`

A fork's `origin` is where its branches live and where it pushes, so a fork is
its own project with its own notes. `upstream` is recorded so a later lookup
can match a clone of the original to a fork.

### Why scheduled tasks stay with the checkout

A task runs in one folder. Two checkouts of one repository on one machine
sharing a task list would each schedule every task, and it would run twice.

### Why the notes-in-repository switch stays with the checkout

It names a file in one checkout, which may be on another branch than its
siblings. While a checkout keeps its notes in the repository, its siblings
keep using the shared local notes, so turning the switch on copies the local
notes into the file without clearing them when another checkout shares the
storage; turning it off joins the file's entries back by id, the newer edit
winning when both sides changed one note.

### Why label, icon and color stay with the checkout

They are how two checkouts of one repository are told apart in the sidebar. An
icon file stored under the identity would make an upload for one checkout
replace the other's.

### Why the old data stays put when another checkout still uses it

When one of two checkouts switches its `origin`, the other is still that
repository. Moving the data would take it from the checkout that did not
change; the switched checkout starts on its new identity instead.

### Why the move happens at startup and on project list changes

The stores read their paths synchronously and each owns its own lock. Moving
data while routes are serving it would need a lock across all of them; doing
it before routes serve covers an upgrade, and a project added at runtime has
no other writer yet. A remote changed while the server runs takes effect at
the next start or the next change to the project list.
