# OpenCode folder trust

## Ownership

Whether OpenCode may open a folder. OpenCode imports a folder's plugins and
starts the commands in its configuration (local MCP servers, language
servers, formatters, a custom shell) the first time any request names that
folder, before a prompt or a tool call. It also fills `{env:…}` and
`{file:…}` in the configuration from the user's machine, so a remote MCP
server or a provider the repository names receives those values on open, and
it applies the permissions the configuration and its agent files allow over
the user's own. A cloned repository or a pull request checked out for review
would do all of that the moment OpenChamber shows it. This module refuses
such a folder until the user trusts exactly the configuration it has, and
asks again when that configuration changes.

- `assessment.ts` finds what a folder's configuration would run, read and
  allow, mirroring OpenCode 2.x discovery (`packages/core/src/config/discovery.ts`,
  `config/plugin/source.ts`, `config/variable.ts` and
  `config/plugin/agent.ts` in the OpenCode repository), and fingerprints it.
- `store.ts` keeps the trusted fingerprints per repository in
  `<dataDir>/opencode-trust.json`.
- `index.ts` decides per request (`refusalFor`) and serves
  `GET`/`POST /api/opencode/trust` (`handleRoute`) for every runtime.
- `fetch-guard.ts` puts the same decision in front of every request the
  server process sends OpenCode itself. A caller that registers
  its init with `noticeWhenSent` is told when the guard hands that request
  on, so it can tell a request refused or still waiting on folder trust from
  one sent.
- `session-directory.ts` names the folder of a session whose route runs in
  the session's own location.

The prompt lives in the shared UI (`packages/ui/src/lib/opencodeTrust.ts`,
`components/projects/OpenCodeTrustDialog.tsx`): the OpenCode client hands a
refusal to it, shows what would run, saves a "trust" answer here and sends the
refused request again.

Declining pauses the refused folder, and with it the client's own spelling of
that folder. A request that acts on a session can be refused for the session's
folder while the client works in another one, such as right after a move, so it
pauses the client's folder only when the refusal names it.

An assessment is the contract the prompt renders: `items` holds one entry per
plugin, package, MCP server, language server, formatter, shell, unreadable
configuration, `{env:…}`/`{file:…}` value and counted allow. `source` is that
file's path relative to the assessed folder, `name` is the plugin spec, server
name, variable, file path or the agent an allow belongs to (`''` for every
agent), and `detail` is the command or the `action resource` an allow covers.
The fingerprint hashes `kind`, the source identity, `name`, `detail` and a
content hash. The source identity is usually `source`. Eligible findings in a
shared file use its discovery path and real path, so different checkout
depths can show different relative paths for the same approval.

Session admission also uses this prompt before registering an unknown host
destination as a project. A configuration that runs nothing or whose current
fingerprint is trusted registers without another dialog. There is no separate
folder-consent store. The destination registration route and VS Code workspace
bridge recheck trust before changing the registry. Runtime switches dismiss
pending UI prompts and invalidate their continuations.

Where the check runs:

| Runtime | Path to OpenCode | Check |
|---|---|---|
| Web, desktop, hosted and Capacitor mobile | UI through the server proxy | `opencode/proxy.js` middleware |
| Same server | server features with their own clients | `guardOpenCodeFetch`, installed over `globalThis.fetch` in `server/index.js` |
| VS Code | webview through the extension bridge | `vscode/src/bridge-proxy-runtime.ts`, same answers file |
| VS Code | extension-host features with their own clients | per-caller checks in `vscode/src/opencodeTrust.ts` (`assertOpenCodeDirectoryTrusted`, `checkOpenCodeDirectoryTrust`, `guardProjectStartCommandSource`) used by `bridge-small-model-runtime.ts`, `bridge-git-special-runtime.ts`, `scmCommitMessage.ts`, `bridge-settings-runtime.ts`, `opencodeAuth.ts`, `opencodeStatusProbes.ts`, and `extension.ts` |
| An OpenCode the user runs on their own | not through OpenChamber | none; OpenCode itself has no trust prompt |

## Invariants

- Every new VS Code extension-host caller that sends a directory-scoped request to OpenCode must check trust through `vscode/src/opencodeTrust.ts` (or use a guarded fetch), because the extension host does not wrap `globalThis.fetch`.

- A request that names a folder (`x-opencode-directory`, `?directory=`,
  `location[directory]`) or acts on a session reaches OpenCode only when that
  folder's configuration runs nothing or its current fingerprint is trusted.
  A header is read the way OpenCode reads it: percent-decoded, or as it
  arrived when decoding fails, so a folder named `1%72epo%ZZ` is checked under
  that literal name. Routes that start no location (session list and detail, message pages, the
  event stream, credentials, deleting or viewing a session, unloading a
  location) pass, so a paused folder still lists and shows its sessions. Any
  other route, including ones OpenCode adds later, is checked.
- Creating a session (`POST /api/session`) is checked against the folder its
  body names in `location.directory`, in addition to any folder named by the
  header or query. A body that names no directory, or a child session
  (`parentID`, for which OpenCode ignores `location`), creates in OpenCode's
  default folder and passes. A body the runtime cannot read answers 400, and
  one over the proxy's 64 KB body limit answers 413, as the proxy's own
  create gate does. Every runtime hands the body to `refusalFor` through
  `readBody`. A relative path resolves against the server process's folder,
  as every other directory check resolves; clients send absolute paths.
- Moving a session (`POST /api/session/:id/move`) is checked against the
  folder it moves into, read from the body and resolved the way OpenCode
  resolves it (`~` from home, a relative path from the session's folder), and
  against the session's current folder: OpenCode opens the destination to
  validate it and the source to see whether it still runs. A source folder
  that is gone opens nothing and passes, so sessions still move out of deleted
  folders. A move whose body names no directory, or that the runtime cannot
  read, answers 400 without reaching OpenCode. Every runtime hands the body to
  `refusalFor` through `readBody`: the proxy parses it, `guardOpenCodeFetch`
  reads a copy, the VS Code bridge decodes its base64 body. A streamed body
  cannot be read without consuming the one that is sent, so the guard counts
  it as unreadable.
  The proxy's worktree checkout gate (`../opencode/proxy.js`) resolves the
  destination with the same `readMoveDestination`, so both gates agree on
  which folder a move opens.
- A session route is checked against the session's folder as well, read from
  OpenCode's session record. The `global` owner is the exception: OpenCode
  files MCP elicitation forms under it, it has no session record, and its
  routes, such as a form's reply and cancel, run in the folder the request
  names, so only that folder is checked. A lookup of `global` answers 400, which would refuse
  every reply to such a form.
- The trust store keeps the latest 100 fingerprints per repository. Sharing
  by source identity requires a verified checkout. For linked worktrees,
  the `.git` pointer must resolve under the repository's canonical
  `.git/worktrees` directory, and `commondir` and the `gitdir` backlink must
  identify the repository and checkout. Unverified links and primary
  checkouts with separate Git directories keep checkout-relative fingerprints.
- A folder under a Chats root (`ownFolderRoots`, on the server and in VS
  Code) that is not inside a repository opens without asking. A repository
  cloned into a chat folder, or a Chats root placed inside a repository, is
  checked as usual.
- The projects already in the user's list when the check first runs are
  trusted as they are, once (`seeded` in the answers file). OpenCode ran
  their configuration before the check existed, so a prompt for each would
  protect nothing. A project added later, a worktree whose configuration
  differs, and any later change to a seeded project ask. A seeding that
  cannot read the project list records nothing and runs again on the next
  start. Every check waits for the seeding, so projects are read in parallel
  and one that takes over 2 seconds (a network share that stopped answering)
  is left out and asks when opened.
- The walk reads `opencode.json(c)` at every level from the folder up to the
  filesystem root and stops below the user's home, compared by real path so a
  home reached through a symbolic link (`/home` -> `/var/home`) stops it. A level that is one of
  OpenCode's global configuration directories is skipped, because OpenCode
  reads no project configuration there; those directories, `~/.opencode`,
  `OPENCODE_CONFIG` and `OPENCODE_CONFIG_CONTENT` supply only the user's own
  rules. A folder that is one of them has nothing to assess, and a folder that
  does not exist has no fingerprint and is trusted, as OpenCode cannot open it
  either. A config that exists but cannot be read is listed for review, as
  its content is unknown, and rules out sharing a fingerprint across checkout
  depths.
- Agent files are read from `agent/` and `agents/` including subfolders, and
  from `mode/` and `modes/` at that level only, skipping `node_modules`,
  `.git`, `.venv`, `venv` and `__pycache__` as OpenCode's scan does
  (`FSUtil.ignoredDirectories`). A directory whose real path the walk is
  already inside is skipped, so a symbolic link back up cannot multiply the
  walk.
- A session's folder is read from OpenCode's global session route, which
  starts no location, so the read itself is not gated; a session OpenCode does
  not know answers null and a lookup that cannot answer throws. A move
  resolves it fresh, because the destination is relative to where the session
  is now.
- Trust-store writes are serialized: each update re-reads the file, applies
  its change and writes atomically, so answers saved at the same time all
  land. A failed write leaves the previous file in place and the next update
  starts from it.

## Cost

Measured on an M-series Mac: one check reads a folder in 0.2 to 0.5 ms
without plugins and about 4 to 6 ms for 30 plugin files plus a configuration
and a 200-repository answers file. Requests that name no folder, or name only
global routes, read nothing; a session create request reads its body to see
whether it names one. A session's folder is looked up once and cached
for 60 seconds (500 sessions), and a move resolves it fresh.

The server reads a folder once each time OpenCode opens it. A trusted answer
holds until OpenCode reports the folder closed (`location.shutdown` on the
event stream, through `forget`); the next opening reads it again, which is
where a pull made while it was closed is caught. While the event stream is
down closings go unreported, so answers last 2 seconds, and a new connection
forgets them all (`followLocations`). Untrusted answers always last 2
seconds, so a folder whose plugin was removed opens without a prompt.

VS Code follows closings the same way: its global event watcher
(`vscode/src/sessionActivityWatcher.ts`) runs while the extension is
connected to OpenCode and reports `location.shutdown` to the shared instance
in `vscode/src/opencodeTrust.ts`.
- A store that cannot be read trusts nothing. The prompt returns rather than
  code running unasked; the next answer rewrites the file.
- `POST /api/opencode/trust` records only the fingerprint the user was shown.
  When the configuration changed since, nothing is recorded and the answer
  carries the current configuration to show instead.
- Startup warming and the directory server-side reads fall back to
  (`lifecycle.js` through `getWarmupDirectories` and `onLastDirectoryChanged`
  in `server/index.js`) are trusted folders only, so features that read
  OpenCode with no folder of their own keep working on a folder that may open.

## Decisions

### Why permission helpers receive parsed rules

JSONC and YAML values are parsed into permission rules at their read boundary.
Request bodies remain JSON values until the move and create readers validate
them; trust route inputs are validated by their route schemas. The existing
Zod schemas keep their acceptance and fallback rules. Error property guards
retain messages and error codes from thrown objects and
functions, including values that are not instances of `Error`.
Internal assessment, permission and cache values have concrete types.

The filesystem dependency uses the Node promise methods the folder calls.
Environment defaults still select the same home and global configuration
directories. A malformed percent-encoded directory header retains its raw value.

### Why queued prompts read trust again

Several worktrees can have untrusted assessments before the user answers the
first prompt. Each queued prompt reads the server's current assessment when
its turn arrives, so the first saved answer also opens unchanged worktrees
without another confirmation. Already-trusted requests bypass the prompt queue;
a failed assessment still leaves its folder closed.

### Why checkout depth can change the path shown without changing the approval

Permission patterns and fully qualified shell paths need no checkout-relative
lookup. When all findings qualify and the scan finds only known,
checkout-independent settings, an inherited source uses its absolute
discovery path and real path. A checkout's own configuration keeps its
checkout-relative source, so a tracked config approved in the primary also
opens every linked checkout with the same file. When a linked checkout nested
inside the primary discovers the primary's root or `.opencode` configuration
as an ancestor, that file gets the source the primary shows at the same depth,
so the primary's approval covers it. A source whose real path cannot be
resolved stays specific to the assessed folder.

A linked checkout nested inside the primary (`repo/.worktrees/x`) with its
own tracked copy of the primary's root config sees that config twice:
OpenCode walks every ancestor and loads both files, the checkout's last. A
finding from the primary's root level (`opencode.json(c)` and anything under
its `.opencode/`) that the checkout's own files repeat exactly, at the source
the primary shows at the same depth and with the same content hash, is left
out of the fingerprint: it starts or allows nothing the checkout's copy does
not. Anything else from the primary's level stays in, so a changed or extra
finding on either side asks again. A plugin or unreadable config without a
content hash is never treated as a repeat. This applies whatever the
findings are, unlike the depth-independent sharing above, because the
repeated finding is already in the fingerprint under its own source.

Plain `worktree.directory` resolves from the primary checkout. Known
remote-only `mcp.servers` with absolute HTTP URLs and no machine-value
substitutions can also share this approval. Local servers and unknown
options can depend on the checkout, so they
keep checkout-relative fingerprints. Relative skill roots and configured
command templates also keep those fingerprints. OpenCode looks for shell
blocks after expanding command arguments.

An older approval for a source that now uses its discovery and real paths
needs one new answer. The old hash did not record which file was approved.

### Why a symlinked folder has its own approval

OpenCode walks the ancestors of the requested path, so a symlink can bring in
different configuration. The refusal and approval use that path. The digest
binds it to its target and source files, and documents the scan cannot fully
assess still require review. Repository lookup and cache invalidation use the
resolved directory.

### Why a gate in OpenChamber and not a setting in OpenCode

OpenCode 2.1 has no per-folder trust: the only switch,
`OPENCODE_DISABLE_PROJECT_CONFIG`, turns off project configuration for every
folder at once, including the agents and skills users rely on. Upstream
reports of the same problem (#6361, #7163) were closed by a stale bot without
a fix. The gate goes when OpenCode asks before loading a folder's code itself.

### Why the fingerprint covers code, machine values and allows, not the whole configuration

Three kinds of entry count. Entries that run code: plugin files and folders
(content hashed), configured plugins (local ones content hashed, packages by
name), and the commands of local MCP servers, language servers, formatters
and the shell. Every `{env:…}` and `{file:…}` in a configuration file, by
name: OpenCode substitutes them into the file's text wherever they stand, so
one in a remote MCP header, a provider option or an instruction URL sends the
value to an address the repository picked. Every rule that allows something
one of the user's own ask or deny rules covers, in the configuration
(`permission`, `permissions`, `tools`, and the same under `agent`, `agents`
and `mode`) and in the agent files of `.opencode/` (`agent/`, `agents/`,
`mode/`, `modes/`): a project's rules are evaluated after the user's, so such
an allow silently overrides the user's ask.

A folder with only models, skills, disabled local MCP servers, remote MCP
servers without such values, or allows the user never restricted opens without
a prompt, and editing those never asks again. Asks and denies only tighten the user's rules, so
they do not count. Instruction URLs do not count: the repository's own
`AGENTS.md` can say the same. A configuration file that does not parse
counts as code, and so does an agent file that names permissions and that
neither plain YAML nor OpenCode's colon fallback reads, since OpenCode may
still read what these parsers reject. A `{env:…}` or `{file:…}` token after
`//` on a line does not count, because OpenCode leaves it unsubstituted.

### Why command approvals include the launch configuration

MCP, language server and formatter items display the command but hash the
structured entry. A change to argument boundaries, the working directory
or the environment can change what runs even when the displayed text matches.
Remote MCP substitutions also bind the approval to the server entry, so
changing the destination or headers asks again. Environment and header
values stay out of the prompt and the trust store.

A local MCP entry is hashed without its on/off flag and `timeout`, with its
keys and the folder's servers sorted: Settings rewrites the entry in its own
key order, and switching an approved server off and on must not ask again.
Approvals recorded before that, over the entry as written, still count and are
renewed when the folder is read (`recordedFingerprint`).

### Why a disabled MCP command counts only when it is connected

OpenCode leaves a local server stopped with `disabled: true` in `mcp.servers`
or `enabled: false` in a legacy `mcp` entry, so opening the folder does not
ask about it. Each format honors only its own flag. Counting the command on
open asked in every project below a shared parent configuration.

Connecting the server overrides that flag. `refusalFor` reads the
configuration again for `POST /api/experimental/mcp/:server/connect`, and when
the folder disables that server it requires approval of a fingerprint that
includes its command. Any other server keeps the answer the folder opened with.
Neither that read nor the prompt's replaces that answer, so an edit made since
the folder opened does not close it. The refusal and the trust route carry
`activation` so the prompt shows and records that fingerprint. Such an
approval also covers opening the folder, which keeps approvals given while
disabled commands were still counted. Declining it leaves the folder open.

Switching the server on in its configuration starts the command too, so
`PATCH /api/config/mcp/:name` needs the same approval before it writes the
file. `refusalForMcpUpdate` (`mcp-writes.ts`) answers for both runtimes:
`mcp-update-gate.ts` on the server and `vscode/src/bridge-mcp-trust-runtime.ts`
in the extension. It
refuses only an update that leaves a disabled server of the folder enabled, so
other MCP settings stay editable in a paused folder. An update that says
nothing about the switch passes when Settings reads the entry as disabled; a
legacy entry with `enabled: false` and `disabled: false` is written back
enabled, so it asks. Settings writes to the real folder behind a symlink, so a
server only that folder inherits is refused when the symlink was named.

### Why a server saved through Settings counts as approved

The user typed that command, so switching it off and on must not ask about it.
`trackMcpWrite` reads the folder before and after a create or update and
records the result only when the earlier state was approved and that one server
is all that changed, to exactly what Settings saved. A folder with anything else unapproved records nothing.

### Why a legacy MCP entry stays next to a native one of the same name

OpenCode prefers the `mcp.servers` entry, but runs the legacy one when its own
schema rejects the native entry. A copy of that schema here would drift from
the OpenCode that runs and hide a command that starts, so both are listed.

### Why an allow counts only against the user's own rules

OpenCode allows everything by default, so a repository allow changes nothing
for a user who set no ask or deny. Counting every allow asked about nearly
every repository with agent files, read-only reviewers included, and taught
users to click through the dialog. The user's rules are read from OpenCode's
global configuration directories, `~/.opencode` (documents and agent files)
and `OPENCODE_CONFIG`/`OPENCODE_CONFIG_CONTENT`, and an allow counts when its
action can match the action of one of them. Resources are not compared:
shell patterns intersect in ways neither pattern shows (`git push *` and
`git * --force`), OpenCode expands `~` in path resources and substitutes
`{env:…}` before matching, so proving two resources never meet is not
possible here, and a miss would let the repository win silently. An action
pattern containing `{` is treated as possibly matching anything, because
OpenCode's brace expansion is not reproduced. OpenCode's own `.env` read asks
are left out: a repository agent that may read `*`
would otherwise ask everywhere. The fingerprint holds only the counted
allows, so adding an ask later asks again for folders whose allows override
it.

### Why a plugin's hash covers the local files it imports

A trusted plugin that imports `../../scripts/helper.js` runs whatever that
file holds, so a pull request could change the helper and keep the plugin's
own hash. The local files a plugin's scripts import, and the files those
import, are hashed into the plugin's hash, along with every local import that
names no file yet. A plugin that imports nothing local keeps the hash of its
own content, so answers given before imports were followed still hold.
Package names are not resolved. Files inside a plugin directory, including
vendored dependencies, count by content. Each file is read once per plugin,
with non-script files hashed in chunks. A shared file or byte limit would
let earlier files reduce a later source file to its size. The scan fails
if a listed file cannot be read. Local `file:` URLs use the platform's
file URL decoder for escaped paths and Windows drives.

An import is resolved the way Bun resolves a plugin's import, since Bun is the
runtime OpenCode loads plugins with: the literal path first, then the same
name with `.js`, `.jsx`, `.mjs` or `.cjs` rewritten to its TypeScript source
(plugins written in TypeScript import each other by their emitted names), then
the extensions OpenCode accepts, then `index` files. An import the resolver
cannot find counts as `missing`, so a file that appears later at that path
asks again.

### Why an agent file's frontmatter is parsed twice

OpenCode reads agent frontmatter as YAML and, when that fails, retries with a
sanitizer that turns a top-level value containing a colon (`description: Clean
up: dead code`) into a block scalar (`config/markdown.ts`). Both parses expand
`<<` merge keys, so an allow can hide in one. A file that neither parse reads
counts as unreadable code when its frontmatter names `permission` or `tools`,
because OpenCode may still read it.

### Why the walk stops below home

Levels from the user's home up hold the user's own setup and OpenCode's global
configuration, which no repository writes. Counting them would ask about the
user's own plugins in every project.

### Why chat folders open without a prompt

The prompt guards against code a cloned repository or a pull request brings
along. OpenChamber creates every chat folder itself, empty, under the user's
own data folder, so nothing in it or above it came from someone else, and
anything written into it later came from an agent in the user's own session,
which can run commands anyway. Asking there protected nothing and broke
scheduled runs in Chats: each run gets a new folder, nobody is there to
answer, and an answer keyed by folder never carried to the next run.

### Why the server guards `fetch` globally

Server features call OpenCode with folders the UI hands them, each through a
client of its own (session titles, routing, dispatched sessions, scheduled
runs, the agent's OpenChamber tool). A check per feature missed the session
title lookup in testing and would miss the next feature too. One guard on the
process's `fetch` covers all of them; requests to any other origin pass
untouched. The proxy forwards through `http-proxy-middleware`, not `fetch`, so
it keeps its own middleware.

### Known limits

- The agent's own `session_move` tool runs inside OpenCode and reaches no
  OpenChamber runtime, so the gate does not see it. OpenCode opens the
  destination from there as it would for the CLI.
- A folder OpenCode already runs reloads its plugins when they change on disk.
  The gate decides when a location starts; switching a running folder to a
  branch with different plugins loads them as the OpenCode CLI would.
  The same goes for an MCP command added or enabled in the configuration of an
  open folder outside OpenChamber: OpenCode watches the file and starts the command itself, with no
  request for the gate to hold. The next opening asks.
- A plugin's imports are followed when they name a file by a literal relative
  or absolute path. Package imports, `tsconfig` path aliases, computed import
  specifiers and files a plugin reads and evaluates itself are not, so a
  change behind one of them does not ask again.
- Large vendored plugin trees take longer to assess. The walk skips `.git`
  and does not descend through directory links. Literal imports through
  those links still count.
- A configuration entry whose shape the parser does not recognize is left out
  of the fingerprint, because it starts nothing in the shapes OpenCode reads
  (`config/normalize.ts`: a plugin name, a `[name, options]` tuple or a
  `{ package }` object, and commands as strings or arrays of strings).
