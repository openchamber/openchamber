# Git module documentation

## Purpose
This module provides Git repository operations for the web server runtime, including repository management, branch/worktree operations, status/diff queries, commit handling, and merge/rebase workflows.

## Entrypoints and structure
- `packages/web/server/lib/git/`: Git module directory containing all Git-related functionality.
  - `index.js`: Public API entry point imported by `packages/web/server/index.js`.
  - `routes.js`: Express route registration for `/api/git/*` endpoints.
  - `service.js`: Core Git operations (repository, branch, worktree, commit, merge/rebase, status/diff, log).
  - `credentials.js`: Git credentials management.
  - `task-title-session.js`: a worktree task title copied from a session, and following that session's renames.
  - `branch-settings.ts`: the task titles and pins kept in each branch's Git config, read in one `git config` call for the worktree listing.
  - `identity-storage.js`: Git identity profile storage — signature (user.name, user.email, signing) plus the optional provider account and transport the identity authenticates with.
  - `identity-provisioning.js`: creates an identity for each connected provider account, backfills accounts connected before identities carried one, and repoints identities when re-authentication renews a credential.
  - `network-operation-plan.js`: strict, immutable plans for push, fetch, pull, clone, and checkout hydration.
  - `network-operation-registry.js`: bounded process-local operation state, execution joining, progress steps, cancellation, and terminal retention.
  - `network-operations.js`: transport resolution, Git process ownership, redaction, deadlines, clone checkout copying, cleanup, and execution.
  - `auxiliary-transfer.ts`: submodule and LFS transfers with their own audit records, and the choice of the LFS endpoint a hydration downloads from.
  - `managed-transport.ts`: the environment, config resets and SSH key wiring of a managed transfer, shared by planned operations and `remote-credential.ts`.
   - `transport-config.js`: bounded effective Git transport and checkout-hydration configuration hashing for repository authority.
   - `submodule-discovery.js`, `lfs-discovery.js`, and `discovery-endpoint.js`: bounded pure parsers for committed checkout metadata and endpoint resolution.
   - `lfs-publication-scan.ts`: the pre-push LFS pointer scan, narrowed past its limits only by tips the push endpoint lists (*Managed LFS publication*).
  - `contributor-provenance-storage.js`: strict bounded persistence for contributor-fork worktree identity and push-safety authority.
  - `worktree-creation.js`: worktree creation with the server's authority checks, including the change-request pipeline (resolve, exact account, managed head transfer, contributor remote and provenance). `POST /api/git/worktrees` and the session service (`session.create` with `pullRequest`) both create through it; `registerGitRoutes` returns its `createWorktree` for that.
  - `checkout-objects.ts`: the audited network operation that downloads a partial clone's missing checkout objects.
  - `network-phase.ts`: the network operation deadline and the cancellation and timeout helpers its phases share.
  - `worktree-population-recovery.js`: bounded partial-clone promisor object acquisition before worktree population and read-only checkout revalidation for failed pre-checkout bootstraps.
  - `contributor-remote.js`: the `forkRemoteName` rule shared by change-request source construction and contributor transfer. It preserves the `pr-<owner>` normalization and `pr-head` fallback.
  - `credential-resolver.js` and `credential-broker.js`: resolve opaque managed credential references and provide one-operation Git authentication without returning secrets to clients. The resolver takes `readTransportCredential` and `describeProvider` from the source-control provider registry, never a provider's store: an HTTPS reference resolves through its provider's neutral transport credential (`secret`, `user`, identity, status), the instance must be one the descriptor's `managedHttpsInstances` accepts (`any`, or a predicate: GitHub's accepts github.com and Enterprise Cloud tenants on `*.ghe.com`, never an Enterprise Server) and the endpoint must sit on that instance's own origin, and the Git username follows the descriptor's `httpsUsername` (`x-access-token` for GitHub, `oauth2` for GitLab, or the account login). A reference naming a provider id this build does not know parses, because references are persisted, and fails closed with `Managed provider account is unavailable` before any lookup or spawn.
   - `ssh-host-alias.js`: reads the server user's SSH configuration with `ssh -G`, passing the remote's explicit user through `-l` so `Match user` evaluates the same destination as Git. It answers whether a remote's host reaches an instance's host name (`sshHostReaches`, `sshRemoteUrlsReaching` for a list of remote addresses) and which host an alias names (`sshHostNameOf`), so a remote written with an alias (`forgejo:owner/repo.git`, `git@gh-work:owner/repo.git`) can be matched to the origin it reaches. Answers are cached for a minute by lowercase host and case-sensitive user; the configuration is only read for hosts that are not already the instance's own. Resolver instances can select an isolated SSH configuration with `configFile`; the server singleton uses the server user's normal configuration.
  - `redaction.js`: bounded Git output and error redaction.
  - `ignored-paths.ts`: which of a list of paths git ignores, for the server's file list and icon search, the VS Code bridge, Send project, worktree carry and the failed-apply hint in spaces.
  - `helper-launch.js`: how Git reaches this module's helper scripts through `sh`, telling Electron to run as Node inside the command itself.
  - `simple-git-loader.js`: the one runtime import of simple-git. It loads simple-git so that its git processes start in the helper process of `../git-process`; import `simpleGit` from here, never from `simple-git`. `execFileAsync` in `reachable-disk.js` and the untracked-file listing start git through the same helper.
  - `repository-credential-runtime.js` and `repository-credential-helper.js`: the credential helper a repository's own `.git/config` names, so `git push` from any shell acts as the identity the repository was given.

## Invariants

- `ssh-auth-sock.js` asks `gpgconf` for the gpg-agent SSH socket path once per
  process and then only checks that the path is a socket. A server started
  without `SSH_AUTH_SOCK`, such as a systemd unit, otherwise started `gpgconf`
  from the server's own thread before every git command, which on Linux costs
  as much as starting git there (#7872). A `gpgconf` that timed out is asked
  again next time. The answer is kept per home, `GNUPGHOME` and `PATH`, the
  inputs that decide it, so a `PATH` the login shell fills in after startup is
  asked again. One lookup takes a copy of the environment when it starts and
  runs every `gpgconf` of it, the launch and the reread after it, with that
  copy, so a `PATH` that changes meanwhile cannot mix two answers.

- Source TypeScript retains `.js` import specifiers. The Git helper bootstraps
  register the source resolver before loading their runtime modules; emitted
  helpers use ordinary JavaScript resolution.
- Each serial-refresh instance has one request and result type. Runs still
  share one follow-up per key and preserve the widest requested work.
- The submodule control-character expression matches UTF-16 code units 0
  through 31 and 127. Its complement excludes the same units without an inline
  lint suppression.
- Redaction accepts arbitrary input and inspects subprocess output only after
  the existing `Error` check. An error's optional output fields remain
  unchecked until the existing string filter runs.
- LFS discovery keeps its canonical filter names as a closed key set. The
  executable-config check still rejects inherited names such as `constructor`
  and `__proto__`; duplicate canonical-filter acceptance requires an own name.
  Its control-character expression excludes the same UTF-16 code units as the
  submodule parser.
- `service.ts` passes `spawnOptions: { windowsHide: true }` to simple-git.
  Simple-git 4.0.2 declares `SimpleGitOptions.spawnOptions` as
  `Pick<SpawnOptions, 'uid' | 'gid'>`. The folder-local `simple-git.d.ts`
  adds a factory overload for `windowsHide`, which the spawn plugin accepts at
  runtime. The runtime import and options remain unchanged.
  Its log overload also retains explicit `undefined` values for `from`, `to`
  and `file`: simple-git's parser treats those values as absent and excludes
  these recognized option names from raw Git arguments.
- `service-contracts.ts` owns service inputs, injected callbacks and result
  shapes. Bootstrap error metadata remains unchecked: errors can carry arbitrary
  `hydration` and `errorCode` values, and the durable bootstrap store owns their
  validation. An in-memory state must not promise that validation already ran.
  Rebase-parent JSON likewise retains unchecked fields until the existing
  truthiness checks and string conversion.
- Git subprocess output retains its runtime parsing, including numeric exit-code
  checks, optional upstream fields, quoted patch paths and archive schemas.
  Dictionary lookups retain their original truthiness and undefined tests;
  inherited names do not acquire new acceptance or rejection rules.
- Network planning keeps request fields unchecked until their existing parser
  validates them. The sync internal target retains the original remote and ref
  fields rather than substituting the trimmed public target. Those copied fields
  retain the unchecked JSON domain in its inferred return type.
- The planner's recursive freeze preserves input types through an overload.
  Its implementation still copies arrays and plain objects recursively and
  leaves other values untouched. Matched regex captures and occupied selection
  slots have invariant accessors because the strict checker also models absent
  indexed entries.
- Provider-instance normalization declares a string input but already maps a
  non-string to `''` before rejecting it. The planner passes that same empty
  value for unchecked non-string instance fields, preserving its existing
  provider-account error mapping without changing the neighbouring module.
- A nonempty integration queue and a matched Git record establish occupied
  array slots. A missing submodule status field still throws instead of
  returning an apparently clean submodule.
- The service's primitive-string predicate and `shared/guards.js` both preserve
  `typeof value === 'string'`. MIME lookup runs only after the image/office-extension
  check, so its closed key set excludes inherited object names.
- Network execution contracts live in `network-execution-contracts.ts`.
  Sync planning copies the original JSON refs and remote record; execution
  narrows those copied values without trimming or replacing them with the
  normalized public target. Contributor-source resolution remains JSON until
  the existing field comparisons run. Non-null field access establishes no
  promise about a provider response's individual values.
- The operation registry keeps in-memory snapshots separate from validated
  durable snapshots. Runtime identity and transport may be absent before
  persistence validates them, and progress callbacks can return either shape.
  Audit result construction copies the current state without establishing that
  it is terminal; the audit store validates that requirement before writing.
  Registry completion keeps the state-specific optional `has` call and the
  existing plain-object, string and exact-key checks. Its checkout-path
  expression excludes UTF-16 code units 0 through 31 and 127.
- Execution errors retain unchecked metadata and the original thrown value.
  Completion validation remains the registry's responsibility. Redaction
  accepts undefined secret entries because its existing string conversion
  maps them to empty strings and omits them.
- Clone binding receives explicit undefined credential, confirmation and
  provider-account fields. Its owner contract permits these values because
  the binding implementation checks their values, not property presence.
- Local integration retains the host line-ending settings and canonical LFS
  clean filter so a clean checkout stays recognizable during rebase.
- Credential subprocess options and resolver dependencies are declared in
  `credential-contracts.ts`; the snapshot implementation exports `SshKeySnapshot`.
  Endpoint parsing keeps the original prototype-inclusive protocol lookup and
  validates the resulting port as an integer before accepting it.
- Credential error metadata remains unchecked until compared with the existing
  error codes. Membership checks read the error's code once, including when the
  field is a getter. Missing passphrase dependencies retain their property-access
  `TypeError` instead of silently omitting passphrase creation, reading or removal.
  A missing snapshot root still fails after reading the key, with Node's path
  argument `TypeError` and `ERR_INVALID_ARG_TYPE` code.
- SSH key verification ignores stdin `EPIPE`: ssh-keygen may close stdin after
  reading the key, and its exit code and verified output remain authoritative.
  Async directory iteration closes its directory before inventory cleanup;
  cleanup ignores only `ERR_DIR_CLOSED` and preserves every other close failure.
  Import cleanup failures still replace a pending result or failure.

- The 3 process-launched Git helper paths stay JavaScript bootstraps with only
  Node builtin static imports. They register source resolution before loading
  their sibling `*-runtime.js` modules. Electron unpacks both halves so helpers
  launched from `app.asar.unpacked` retain their sibling implementation.
- The repository credential helper validates an endpoint with `new URL` and
  still passes the original JSON field to `http.request`. A single-element URL
  array passes the first step but fails the second with `ERR_INVALID_ARG_TYPE`;
  the two native calls keep separate boundaries so parsing does not validate
  the original field's type. A response's username and password likewise
  remain unchecked JSON until the existing truthiness checks and interpolation.
- `worktreeBootstrapFailureMessage` performs a prototype-inclusive dictionary
  lookup on an unchecked code. Its result can be an inherited Object member,
  so its runtime contract is broader than a string-or-null return. Scrubbing's
  own-key checks are separate and must remain.
- The change request's read context comes from source-control authority. It
  carries the working directory and binding revision. It does not require a
  config revision; the service-login fetch gets that revision from a separate
  repository binding read. Worktree hydration retains the explicit `null`
  authority when there was no binding read.

### Identity and provenance

- Identity records store account references; provider auth stores own the credentials. A disconnected account cannot resolve through a cached secret.
- VS Code imports `isContributorForkGitDirectory` from its implementation.
  Provenance storage imports the typed `../shared/object-guards.js` owner
  directly, so this import does not expose the JavaScript guard entry or
  unrelated repository-service implementations to VS Code's checker.
- Provenance validates `sourceSha` with a coercing regular expression. It stays
  unchecked in the stored record type: a single-element array containing a SHA
  also passes that expression. The regular-expression overload preserves the
  native conversion without promising that the original value is a string.
  The checkout-trust routes narrow it before inspection and before it becomes
  the trusted operation's `headSha`: a non-string answers the same 409
  `STALE_CONFIG` the inspection's strict HEAD comparison already gave, and
  `CheckoutTrustInput.headSha` stays a string.
- Sparse listing inputs retain their undefined slots. Identity resolvers receive
  those slots unchanged; the Git-directory probe's overload preserves the native
  `path.join` argument failure before the filesystem catch.
- Identity-file validation establishes only `id`, `userName`, and `userEmail`,
  so `StoredGitIdentityProfile` types every other field, legacy `sshKey`
  included, as `unknown`. Readers narrow a field before use:
  `toPublicGitIdentityProfile` drops what it cannot read, and
  `prepareGuestGitNetwork` in `../guests/clone.ts` treats a non-string `sshKey`
  as no key, so the clone falls back to the host SSH configuration.
- A stored state is a fresh `{ profiles }` object holding the validated
  profile records themselves, so retained migration fields round-trip
  unchanged.
- Provisioning accepts partial provider account/user metadata. Legacy stored
  account fields remain unchecked until their existing equality comparisons.
  The provider descriptor permits the absent user id passed to `noReplyEmail`.
- Reading a legacy identity file makes it private. Earlier releases use the host's umask, so refusing an existing permissive file would discard usable identities.
- Account provisioning skips providers this build cannot describe and accounts without a usable signature. One incomplete account leaves the other accounts available.
- Provenance listing tolerates an entry whose Git directory no longer resolves; action-time identity reads remain strict. Relative `gitdir:` targets preserve `..` until filesystem resolution so symlink traversal matches Git.

### Route boundary

- Routes parse request strings before the typed service sees them. A query or
  body field that arrives as a non-string, such as a repeated query
  parameter, counts as absent: a required one gets the route's existing 400,
  and an optional one gets the service default.
- Service inputs that the service validates from raw values keep that
  validation and are declared unchecked: integrate plans and states, commit
  summary SHAs, stash refs and options, revert scope, staged paths, commit
  file lists, snapshot refs, archive ids, titles and session ids, and the
  commit-files hash. The routes pass those fields through unchanged.
- The network planner and contributor destination parser take JSON. A body
  that is not JSON, including a missing one, reaches them as `null`, which
  both reject exactly as they reject a missing body.
- `StatusBatchDirectoryResult` distinguishes the non-repository status the
  batch route returns from a repository's full status.

### Network execution and recovery

- The durable network store exports its validated record and snapshot shapes
  from `network-storage-contracts.ts`. Snapshot scrubbing and JSON cloning stay
  unchecked until the existing record parser validates them. Unknown operation
  names retain their opaque JSON targets instead of acquiring a known-operation
  target type. Error-message replacement still requires an own dictionary key;
  state-specific error-code lookup keeps its existing optional method call.
- Stored nullable timestamps keep JavaScript's numeric-null behavior in
  expiration and eviction arithmetic. Persisted input still passes the original
  boolean, integer, endpoint, exact-key and vocabulary checks.
- Server-generated digests are opaque values, never CLI arguments. Base64url digests may begin with `-`, so option-shaped argument validation does not apply to them.
- The transport revision ignores one thing: the value of a command-line `http.extraheader` (global or URL-scoped) whose header is `traceparent` or `tracestate`. A wrapper adds a fresh one to every Git run. The entry's key, header name and position still count, and every other command-scope entry, including trace headers a command-line include loads, still moves the revision.
- Expiring an unstarted operation cancels its durable record before dropping it from memory. Otherwise its persisted `planned` state holds a capacity slot indefinitely.
- Durable recovery identifies the process that claims an operation. Multiple servers can share the data directory, and another live server's operation is still running.
- Structured operation codes and statuses override subprocess details. A subprocess `code` can be an exit status and cannot replace the operation's error code.
- Successful URL-addressed transfers update their local remote-tracking refs explicitly because Git does not update a named remote's refs for those transfers. A bookkeeping failure leaves a stale badge until Fetch and preserves the transfer's success.
- Sync skips publication when its fetch reads the exact push endpoint and ref and that ref already holds the resulting commit. This avoids an unnecessary authenticated connection.
- After Sync integrates, push authority refreshes the HEAD-dependent transport revision while preserving every other planned authority check. Changed submodule, LFS and attribute content can be the integration's own result.
- An existing submodule checkout has its own `.git` entry. Running Git in an uninitialized gitlink's empty directory would resolve the parent's HEAD.
- LFS evidence excludes staged gitlinks because they have no blob content and are outside the committed submodule manifest. Discovery failure inside a newly cloned child leaves that child incompletely hydrated.
- LFS upload interruption alone cannot make Git ref publication `outcome-unknown`; uploading objects does not publish a ref.

### Local mutations and checkout state

- A failed project create command still marks any worktree it leaves behind. A tool-created locked checkout remains removable after that failure.
- Branch metadata writes retry bounded config-lock conflicts because background worktree creation writes the same shared Git configuration concurrently.
- Stash application uses `--index` to preserve the staged/unstaged split. Git can restore some files before returning an error, so Apply never retries without `--index`.
- Batch staging retries unmatched paths individually and skips paths already staged by an earlier queued mutation. One stale selection must not abort every other file in the batch.
- Bootstrap storage persists fixed failure sentences because raw Git messages can contain paths and endpoints. A repaired checkout releases its cached OpenCode location before its failed gate opens, so the next request discovers complete files.
- The proxy checkout gate loads persisted state once per folder and then reads memory to avoid a cross-process lock on every request. A failed initial store read warns and retains the memory answer, and is repeated when the folder did not answer; the store refuses such a folder, gives a path 3 seconds to resolve, counted from the call so queued reads of one hung folder wait together, and takes the lock shared with other processes only after that; the explicit bootstrap-status read still inspects recovery and fails closed on an unreadable store. A bootstrap started during the load takes precedence over the older persisted state.
- Rebase continuation checks for an empty commit before conflict hints. Skipping that commit may reach another conflict, and merge continuation can finish with nothing to commit when resolution selects one side entirely.

## Public API

Extension source-control user IDs may be non-empty strings up to 256 characters. Git identity profiles preserve their exact account references. HTTPS credential references encode and decode the instance-prefixed provider user ID without trimming it; instance, credential ID, key ID and endpoint validation retain their existing rules. This identity metadata grants no CLI credential or managed transport to a service-login account.

The following functions are exported and used by the web server:

### Repository Operations
- `isGitRepository(directory, { strict, failOnGitError })`: Check if a directory is a Git repository. With `failOnGitError: true`, only Git's own "not a git repository", a missing directory or an unsupported root answers `false`; a Git that could not answer (not startable, a refused `safe.directory`, the 30 s timeout) throws `GIT_REPOSITORY_UNREADABLE` with Git's own message (`LC_ALL=C`, so the message is recognised in any locale). `strict: true` implies it and also throws for a missing/inaccessible directory; scheduled tasks use strict mode to prevent an isolation failure from dispatching into the project checkout. `GET /api/git/check`, `GET /api/git/status` (500 `{ error, code }`) and `POST /api/git/projects` (a per-entry `{ directory, error, code }`) use `failOnGitError`, so the client shows "Git couldn't read this folder" with Git's words and a retry instead of "not a repository" and "Initialize Git"; the VS Code bridge's own probe follows the same rule. Other callers keep the default best-effort probe. A repository whose root is the home directory or a filesystem root (`C:\`, `/`) answers `false` (`unsupportedRepositoryRootReason`): such a repository covers the whole disk, every status read would walk it, and it is nearly always an accidental `git init`. All Git surfaces then show the non-repository state for that directory.
- `repository-root.js` owns that home/disk-root rule (`unsupportedRepositoryRootReason`) and `vcsInitRefusal`, which the OpenCode routes and the VS Code bridge use to refuse OpenCode's `POST /api/vcs/init` in those places. It has no Git dependency so the VS Code extension can import it.
- `getGlobalIdentity()`: Get global Git user.name, user.email, and core.sshCommand.
- `getCurrentIdentity(directory)`: Get local Git identity (fallback to global if not set locally).
- `hasLocalIdentity(directory)`: Check that both repository-local `user.name` and `user.email` are configured.
- `setLocalIdentity(directory, profile)`: Set repository-local `user.name` and `user.email`. Explicit SSH commit signing also sets `gpg.format`, `user.signingkey`, and `commit.gpgsign` when `signCommits` is true and `signingKey` is non-empty. Other signing settings remain unchanged.
- `getRemoteUrl(directory, remoteName)`: Get URL for a specific remote.
- `resolveRepositoryGitPaths(directory)`: Resolve the absolute Git directory, shared common directory, and bare-repository state without collapsing linked worktrees into separate repositories.
- `getRepositoryRemoteUrls(directory)`: Read fetch and push URLs through Git for worktree and bare repositories. A remote with no fetch URL, such as a git-annex special remote, is left out: Git reads its name as the URL, and that name would reach repository identity as an endpoint that fails validation and blocks every binding read for the repository. Source-control callers must redact these values before returning them to clients.

Author-profile application never sets or unsets `core.sshCommand` or `credential.helper`. This includes legacy SSH/token/HTTPS fields. Applying the `global` profile is `clearLocalIdentity(directory)`: it unsets repository-local `user.name`, `user.email`, `user.signingkey`, `commit.gpgsign`, and `gpg.format` so the repository falls back to the person's own Git configuration, which OpenChamber reads but never writes. It succeeds on a machine that has no author of its own — "no override applies here" is true either way — and answers with the author it found, or with `profile: null`. Legacy `authType`, `sshKey`, and `host` values may remain in private profile records for migration, but profile routes reject those fields in client input and strip them from every response. Public edits merge into the private record so retained migration data is neither deleted nor accepted back from a client. VS Code `setGitIdentity` enforces the same author-and-signing boundary through both its Git extension API and raw-Git fallback. Web, Electron, hosted mobile, and Capacitor mobile use the server implementation.

An identity is one repository's complete answer: signature, provider account (`account: { provider, instance, accountId }`), and transport (`account`, `ssh` with `sshCredentialId`, or `anonymous`). A client cannot write an identity without an account or with the `system` transport; records written before identities carried an account are still read (absent transport means `system`) but no repository can choose them. Connecting an account creates its identity on the spot, named after the login and qualified by provider or host when that name is already taken — one person with the same username on GitHub and GitLab gets `ada` and `ada (GitLab)`, not `ada 2`. Connecting again after disconnecting reuses the identity that already carries that person's signature on that instance rather than minting a second one (GitHub without a public address gets its own no-reply address); accounts connected earlier are backfilled once, on the first identities read after startup rather than at route registration, so a slow or locked auth store cannot delay server start. The public profile DTO contains only `id`, `name`, `userName`, `userEmail`, `account`, `transport`, `sshCredentialId`, `signCommits`, `signingKey`, `color`, and `icon`. Renderer Git summary routes expose only author name/email, and remote routes expose redacted display URLs. Raw `core.sshCommand` values and remote credentials, query parameters, and fragments remain server-internal.

### Status and Diff Operations

- `GET /api/git/status?afterIndexWrites=1` takes a read-only snapshot after
  accepted Commit and Revert requests for its directory have settled. The
  server follows the writes even if their relay replies are lost. A failed
  write also releases the read so it can show any partial changes. Other
  directories and ordinary status reads do not wait on these requests.
- `POST /api/git/status/batch` accepts `{ directories, mode? }` with 1 to 200 paths and optional `mode: 'light'`. It streams `application/x-ndjson` entries in completion order: `{ directory, isGitRepository, status }` or `{ directory, error, code }`. Up to four directories run at once, using the shared Git service's global status limit. Disconnecting stops admission of remaining directories; already running shared reads finish normally. Backpressure pauses workers, and no-transform disables response buffering through compression. One failed directory leaves other results valid. The shared HTTP adapter coalesces command-palette and background reads into this route; the single-directory GET remains supported.
- `getStatus(directory, { mode })`: Get comprehensive Git status including current branch, tracking, ahead/behind, file changes, diff stats, merge/rebase state. A rename or copy row carries the source path as `previousPath`, which the per-file diff reads need. Every status read that uses file names goes through `readPorcelainStatus` (`status-layout.ts`), which keeps each name exact; simple-git's `status()` trims every record, so `note ` read as `note`. `mode: 'light'` skips the diff stats. A read asks Git each question once: in the desktop app every Git process is forked from the Electron main process, which carries Chromium's open profile files into each fork, and endpoint security scanners rescan those files at every fork (#5481). One `rev-parse` answers three questions before `git status` runs: `--git-dir --show-toplevel`, whether the directory is a supported repository and where its root is (`isGitRepository` runs these two alone); `--path-format=absolute --git-path`, where `MERGE_HEAD`, `MERGE_MSG`, `rebase-merge` and `rebase-apply` live, which are then checked as files, `MERGE_HEAD` resolved only when its file exists; and `--verify --quiet HEAD`, whether the branch has a commit yet, whose id the status returns as `headCommit` (`null` when unborn), so a client notices an amend that changes neither the branch nor its counts. A `rev-parse --verify --quiet` probe through simple-git cannot replace that file check: simple-git reports its silent exit 1 as success. `unborn` is true when that HEAD check exits 1; Git otherwise reports such a branch like an empty one, and clients keep repositories nested under such a root reachable. An unborn branch skips the search for an unpublished branch's base, since `rev-list --count HEAD` fails against any base. Measured per read on macOS (git 2.54) and Windows (Git for Windows 2.55), clean repository with an upstream: 7 processes before the merged probe and 5 after, light mode 4 and 2, unborn 13 and 5; median light read on the OpenChamber checkout 55 → 46 ms on macOS and 243 → 169 ms on Windows. A bare repository, or the `.git` folder of a checkout, has no working tree and no status: `getStatus` rejects it with `GIT_REPOSITORY_UNREADABLE` and does not log it.

#### Why the combined probe checks its own output and does not trust git's version

`--path-format` is git 2.31+, and the repository names no git floor for status. A git without it prints the flag back as a line and the paths relative, and a newline in a path adds lines, so the combined answer is used only when the line count matches the exit code (six lines when HEAD does not resolve, seven when it does) and every path is absolute. Otherwise the read reruns the plain probe and asks HEAD and the paths separately, as before, at one extra process. Reading `git version` first would cost a process on every read to save one on old gits. One read runs per directory at a time and at most four run across directories (`serial-refresh.js`): a call made while a read is running waits for one follow-up read that starts after the call, so no caller gets a snapshot older than its request, and every caller that arrives during one read shares that single follow-up at the widest mode any of them asked for. Clients refresh after every completed agent tool call and from several surfaces at once; on a large repository (a status read is half a dozen or more Git processes walking the working tree) this bound is what keeps identical `git status` processes from piling up side by side. A slot is held only while the read is alive: every process the read spawns is killed after two minutes without output (one minute for the untracked-directory listing, thirty seconds for the repository probe), so a Git process that hangs, which happens on Windows, fails that read instead of holding a slot until someone kills it by hand. On Windows the listing is ended with `taskkill /T`, because the spawned `git.exe` is Git for Windows' launcher and killing it alone leaves the real `git` child walking the tree as an orphan. Untracked files are listed with `-unormal` and each new directory is then expanded to its files with a bounded `ls-files` listing (`UNTRACKED_DIRECTORY_EXPANSION_LIMIT`, 1000): up to that many files the result equals `-uall`; beyond it the directory stays one `dir/` entry, because `-uall` would walk a forgotten build or dependency directory in full on every read. A nested repository stays a `dir/` entry as before. A status read never writes the index (#2229): its commands run with `GIT_OPTIONAL_LOCKS=0`, and the working-tree stats come from `git diff-files -M --numstat`, because `git diff` rewrites a stale index even with that variable set. Otherwise each read holds `.git/index.lock` for as long as refreshing the index takes, and a `git commit` the user runs in a terminal at that moment fails with "index.lock: File exists". The cost is that the server never refreshes stale index timestamps itself, so after many files are touched without changes each read compares their contents until a command the user runs refreshes the index.

#### Why a folder with no working tree is unreadable and not a non-repository

A bare repository, or the `.git` folder of a checkout, is a repository for `isGitRepository` (since #4487 its worktrees are found through it), but it has no working tree to take a status of. The probe finds its git dir and no root, so the read builds its context with `git rev-parse --show-toplevel`, which fails with "this operation must be run in a work tree". Left as it is, that failure logs a stack trace on every poll and answers 500 with Git's text, and the Git panel stays on "Checking repository..." for good. Answering "not a repository" would offer "Initialize Git" in a folder that already is one.

When that context fails, `readStatus` asks `rev-parse --is-inside-work-tree` once (`rejectNoWorkTree` in `status-layout.ts`). A `false` answer throws `GIT_REPOSITORY_UNREADABLE` with a message that says what the folder is and what to open instead. When the question fails or answers anything else, the original error is thrown and logged. The answer is `false` in every language, while the status probe does not force `LC_ALL=C`, so matching Git's own words would miss on a localized Git. The error is the answer for this folder and the client asks again every few seconds, so it is not logged; other unreadable failures, such as a timeout, still are. The client shows its existing "Git couldn't read this folder" state with a retry.
- `getTrackingBranch(directory)`: Upstream of the checked-out branch as `remote/branch` (the same value as `status.tracking`, including an upstream whose remote ref is gone), or `null` when HEAD is detached or unborn or no upstream is configured. Reads refs and config only. Callers that need just the tracking name (GitHub PR status polling, PR creation) use this instead of `getStatus`.
- `getCheckedOutBranch(directory)`: Short name of the checked-out branch, or `''` when HEAD is detached or the directory is not a repository. Other Git failures throw. One ref read; session knowledge calls it on every message a session sends.
- `getPathsWithoutChanges(directory, paths)`: Named paths with no uncommitted changes or which Git cannot resolve. Each path is checked literally with `status --porcelain --untracked-files=all` in the supplied directory, including staged, unstaged, deleted and untracked files.
- `isAncestorOfHead(directory, sha)`: Check whether a commit is reachable from the checked-out `HEAD`.
- `isPatchEquivalentOfHead(directory, sha)`: Check whether a commit has a patch-equivalent commit reachable from `HEAD`, for terminal PR history after a rebase. It runs a short bounded `git cherry` probe. Missing old objects cannot prove an association.
- `getDiff(directory, { path, staged, contextLines, previousPath })`: Get diff output for files or entire working tree with full Git blob identities. Untracked symbolic links are represented as link entries without following their targets. `previousPath` names a rename's source; see the pathspec note below. A path with a merge conflict (unmerged index entries) reads, on both the staged and the working side, as its working file, conflict markers included, against `HEAD`: Git's own answer there is a combined `diff --cc` with `@@@` hunks (working side) or the line `* Unmerged path <file>` (staged side), neither a unified patch, and the UI parser reads both as zero hunks, which showed as an empty diff that replaced the file-versions view a moment after it appeared. The whole-tree read without a path keeps Git's output.
- `getPathDiff(directory, { path, staged, contextLines, previousPath })`: `getDiff` for one path, returning `{ diff, submodule }`. `submodule` is `null` for ordinary paths. For a gitlink it is `{ headCommit, indexCommit, worktreeCommit, hasTrackedChanges, hasUntrackedFiles, hasConflict }`, because a submodule that only gained untracked files shows as modified in status while its patch is empty. `worktreeCommit` is `null` when the submodule is not checked out. An unmerged gitlink has no single index commit, so it reports `hasConflict: true` with `indexCommit: null`. Exposed as `GET /api/git/diff`.
- `getPathDiffs(directory, { paths, staged, contextLines, concurrency })`: `getPathDiff` for many paths of one side, resolving the repository once and running a bounded number of reads at a time. Returns one entry per input path in order, `{ path, diff, submodule }` or `{ path, error, code }` with `code` one of the path error codes below or `null`; one failed path never fails the others. Exposed as `POST /api/git/diffs` (body `{ paths, staged, context }`, at most 1000 paths per request), which the Changes find bar uses to read a working-tree changeset in one request.
- Paths come from an earlier status listing and can stop resolving. Per-path operations reject with `error.code`: `path_not_found` when the path is absent from the working tree, index, and HEAD (for example, a file removed after the listing), `nested_repository` when the path is a directory holding its own `.git` that is not a submodule (status lists it as `dir/`), and `untracked_directory` when the path is a directory status kept as one `dir/` entry because it holds more untracked files than the expansion bound. Staging and committing take such a `dir/` entry as it is (`git add -- dir/`; a commit selection expands it to the status files under it), so Stage all and Commit work on a directory the listing never expanded, unless it holds another repository (`nested_repository`, which `git add` would take as a gitlink); diff reads still reject it. `GET /api/git/diff` and `GET /api/git/file-diff` answer these with 404, 422 and 422 and a `{ error, code }` body instead of 500. Entry existence is read from `ls-files --stage` and `ls-tree` modes, not `cat-file -e`: a gitlink's commit is not in the parent's object store, and simple-git reports that silent exit 1 as success.
- `GET /api/git/diff`, `GET /api/git/file-diff`, and `POST /api/git/diffs` answer a non-repository directory with HTTP 409 and `{ code: 'not_repository', error: 'This directory is not a Git repository.' }`, without warnings or errors in the server log. This applies both to plain folders and repositories whose `.git` disappeared. Request validation still runs first; unrelated Git failures remain 500. The HTTP adapter rejects these reads with the server message, which existing desktop/web and mobile diff error views display. A failed batch has no successful per-path entries.

- `getRangeDiff(directory, { base, head, path, contextLines, includeWorkingTree, previousPath })`: Compare the merge base of the exact selected refs with `head`. With `includeWorkingTree: true`, compare with the checked-out branch's current files instead, including committed, staged, unstaged, and untracked work in one net diff. This mode rejects a head that is not the checked-out branch. Exposed as `GET /api/git/range-diff`; omit `path` for the whole comparison.
- `getRangeFiles(directory, { base, head, includeWorkingTree })`: List changed paths using the same comparison as `getRangeDiff`. A successful empty list means the final files match the merge base, even if staging and working-tree changes cancel each other out. With `includeWorkingTree: true` each entry also carries `revision`: the merge base plus the file's `lstat` signature (size, mtime and ctime in ns, mode, inode; `missing` for a deleted file). It moves exactly when that file's patch can change, so the Changes view re-reads a patch only after the merge base moved or the file was written. A same-size edit with the same line counts still moves it; a status refresh that wrote nothing does not.
- `refreshRemoteRef(directory, ref, { force, fetchBranch })`: Validate `<branch>` as a single literal ref and fetch only `<remote>/<branch>` through the bound Git network transport (or non-interactive `git fetch --no-tags --no-prune --no-prune-tags --no-recurse-submodules --no-write-fetch-head` when no transport executor is injected), returning `{ updated, oid }`. Throttled and in-flight deduplicated per common git directory + remote + branch (2 minutes on success, 1 minute on failure; `force: true` bypasses the cooldown) so linked worktrees share one refresh and offline/unauthorized remotes fail quietly without blocking branch comparisons. Exposed as `POST /api/git/refresh-remote-ref` (`range-routes.ts`).
- `getRangeFileVersions(directory, { base, head, path, previousPath, includeWorkingTree })`: Both versions of one file as `data:` URLs, for documents the viewer compares itself. Exposed as `GET /api/git/range-file-versions`. `previousPath` names a renamed file on the base side, as it does in `getCommitFileDiff`. With `includeWorkingTree` it rejects a head that is not the checked-out branch, or one that moves during the read, as `getRangeDiff` does. The working-tree side is read only from a regular file of up to 50 MiB inside the repository: a symbolic link, a path that resolves outside, or a larger file fails the read, so it never looks like a deleted file. The read lives in `range-file-versions.ts`; `checked-out-branch.ts` holds the branch check it shares with `getRangeDiff`, and `repository-paths.ts` the path checks it shares with `service.ts`.
- `getBlame(directory, path)` (`blame.ts`): `git blame --porcelain` of the working-tree file, with `path` relative to `directory` even when the repository root holds a file of the same name, as `{ kind: 'blame', commits, lines, text }`, where `lines[i]` indexes `commits` and `-1` marks a line not yet committed. The file is read once and those bytes go to Git through `--contents -`; `text` is the same bytes decoded as the file route decodes them, so a caller can tell whether the answer describes the text it shows. Git still runs clean filters on those bytes, so the lines it annotated are compared with the file's; if a filter changed or reordered any (line endings aside), the answer is `{ kind: 'converted' }` with no authors. `--no-textconv` keeps history from being compared in a converted form. A file HEAD does not have returns `{ kind: 'untracked' }`; a Git command that fails is an error, never `untracked`. A file over 1,000,000 bytes or 50,000 lines returns `{ kind: 'too-large' }` without running blame, because porcelain adds a header to every line and a dense file would overrun the output buffer. The parent folder is resolved through links and checked against the repository before the file itself is inspected, and after opening, the open file must still be the one at that path, so a folder swapped for a link in between is refused before any byte is read; a path that is not a regular file inside the repository fails with `path_not_found` (404). The read never contacts a remote (`GIT_NO_LAZY_FETCH`, no allowed protocols), so blame of a partial clone with missing history fails instead of downloading it. Exposed as `GET /api/git/blame` (`range-routes.ts`).
- Both range operations honor refs literally. A local `main` is never replaced with `origin/main`, and an unavailable ref fails rather than choosing a different remote. The UI picker sends qualified refs to distinguish local and remote branches with matching display names.
- A rename is read only when both of its paths are named: Git filters the pathspec first and detects renames among what survives, so the destination alone comes back as a whole new file. Status rows carry the source as `previousPath`; every per-file read above accepts it. Both paths are file names, never patterns: `readDiff` marks each `:(literal)`, and `getRangeDiff` runs every Git command of the read with `--literal-pathspecs` (its temporary-index pass also under `GIT_LITERAL_PATHSPECS`), so a source such as `a[1].txt` never pulls in `a1.txt`. `getFileDiff` takes the old side from where its patch starts: `HEAD:<source>` when staged; otherwise the index entry, which a rename can hold at either path, and `HEAD:<source>` only when the index has no merged entry (a conflict), so an unstaged read never shows what is already staged.
- Working-tree comparisons use the real index read-only. When untracked paths exist, a temporary copy of the index receives intent-to-add entries so Git computes additions, deletions, recreations, and renames together. Current contents come from the working tree, symlinks remain links, ignored files stay excluded, and temporary files are removed on success or failure. An agent can delete a listed file, or commit, between the Git commands of one read, and Git then refuses the whole diff; such a read starts over, up to four times in all.
- `getFileDiff(directory, { path, staged, previousPath })`: Get original and modified file contents for a single file (handles images as data URLs and symbolic links as their link-target text). For a submodule, both sides are Git's `Subproject commit <sha>` text (HEAD against the worktree checkout, or against the index when `staged`) and the result carries the same `submodule` state as `getPathDiff`; other paths return no `submodule`, which the route sends as `null`. A staged read of a path the index does not hold reads as a deletion: its `HEAD` version against an empty modified side. When `HEAD` has the path but its version could not be read, such as an image over the 50 MiB read limit, the read fails with that error. A stale staged row of a path in neither `HEAD` nor the index reads as two empty sides, also before the first commit; a `HEAD` that cannot be listed, or a branch ref that is broken, fails the read. The index lookup matches the exact name through `:(literal)`, and the `HEAD` lookup counts the committed entries that decode to it, under the deepest folder of the path that has no U+FFFD in its name: a UTF-8 name that contains U+FFFD reads like any other, a name that is not UTF-8 never resolves by its U+FFFD spelling, and when `HEAD` holds both, in the file name or in a folder above it, the read is refused, because the request cannot tell them apart. Any other failure of the staged read throws.
- `listUntrackedPaths(directory)`: List individual untracked file paths honoring ignore rules. Much cheaper than `getStatus` when that is all a caller needs. Deliberately not `--directory`: collapsed directory entries end in a slash and are rejected by the per-file diff helpers, so a caller would silently lose every file inside a new directory.
- `getUntrackedDiffs(directory, filePaths, { concurrency, contextLines })`: Diffs for untracked files against an empty tree. Resolves the repository context once instead of per file (`getDiff` re-resolves every call, costing an extra `rev-parse` each time) and bounds how many diff processes run at once. Returns one entry per input path in order; unreadable paths yield `''` rather than failing the batch.
- `collectDiffs(directory, files)`: Collect diff output for multiple files.
- `revertFile(directory, filePath, options)`: Revert a file. Default scope `all` discards staged and working-tree changes; scope `working` discards only unstaged/working-tree changes. Scope `unstaged` reads the live index for that path under the index mutation queue: a still-unmerged path is reverted as `all`, any other as `working`, and an unreadable index fails before anything is written. The mobile Changes row sends it because its cached status can predate a staged conflict resolution.
- `stageFile(directory, filePath)`: Add one file path to the index.
- `unstageFile(directory, filePath)`: Remove one file path from the index while preserving working-tree content.
- Revert, stage, unstage, `commit` and the per-file reads (the tracked check in `readDiff`, the binary check in `getFileDiff`, the `file` filter of `getLog`) name every path to Git as `:(literal)<path>`, so Git matches each name exactly, including names with `[`, `*`, `?`, `\` or a leading `:`. `getFileDiff` ends each `git show <revision>` with `--`: without it Git reads a revision that does not exist, such as the index entry of a new file, as a path pattern when the name has `[`, `*` or `?`, and prints the `HEAD` commit's changes to the files that pattern matches. Turning a requested path into a repository path (`resolveGitFileContext`) treats `\` as a separator only on Windows; on other systems it is a character of the name, so `dir\file.ts` never resolves to `dir/file.ts`. Stage, unstage and `commit` keep each selected name as it is, spaces at either end included. `buildGitEnv` drops the inherited variables that change how Git matches a pathspec (`GIT_LITERAL_PATHSPECS`, `GIT_GLOB_PATHSPECS`, `GIT_NOGLOB_PATHSPECS`, `GIT_ICASE_PATHSPECS`) in any letter case, because Git for Windows reads them that way. With the literal one Git reads the `:(literal)` prefix as part of the name, and stage and revert match nothing. With the glob or the case-insensitive one Git refuses every command run with `--literal-pathspecs`, and the case-insensitive one also lets `:(literal)` match a name in another letter case. The ignore readers below clear the same variables (`clearedPathspecSettings` in `directory-entry.ts`), because `check-ignore` refuses all four.
- `applyHunk(directory, filePath, options)`: Apply a single-hunk patch via `git apply`. `options.action` is `stage` (`git apply --cached`), `unstage` (`git apply --cached --reverse`), or `discard` (`git apply --reverse` in the working tree). Inside the index mutation queue, the server verifies that the complete patch exactly matches one current three-context-line hunk for that file and scope, then runs `--check` before applying. Applicability alone cannot prove an unstaged change: old staged or committed hunks can reverse cleanly too. Stale, historical and multi-file patches fail with a refresh error. Temporary patch files are removed on success and failure; hunk content retains CRLF bytes. A path with a merge conflict is refused before any check: its patch is the conflict view against `HEAD`, not an index-relative change, so staging, unstaging or discarding a hunk of it would act on the wrong base. The diff view hides hunk actions on conflicted files.

#### Why non-repository diffs fail explicitly

A stale status row can outlive its repository. Returning empty contents would replace a real comparison with an apparently successful empty diff and poison the client cache. A quiet 409 preserves the distinction and lets the existing error views explain why the comparison is unavailable.

#### Why per-file actions mark each path `:(literal)` and not `--literal-pathspecs`

`git --literal-pathspecs` sets `GIT_LITERAL_PATHSPECS=1` for everything the command runs, hooks included. A pre-commit hook that picks its files with a pattern, such as `git diff --cached --name-only -- '*.ts'`, then matches nothing and passes without checking anything. The `:(literal)` prefix applies to the one path it marks. simple-git's `commit` also builds its own arguments, so a global flag cannot go before the subcommand there.

#### Why a name that reads as a pattern gets a second, literal check

`check-ignore` skips a path if that path, read as a pattern, matches a tracked file. An ignored `page[1].ts` beside a tracked `page1.ts` can therefore go unreported. `check-ignore` refuses literal pathspec flags, so the first pass keeps the rules from the real index and sends `./<path>` on stdin with `-z`. The prefix protects leading colons; NUL separators preserve the original spelling. On macOS the lookup uses NFC for Git when `core.precomposeUnicode` is enabled and returns the caller's spelling.

If Git rejects a batch, the lookup splits it while time remains. Only paths answered by that first pass get the later checks. A path inside a submodule belongs to that submodule, even when the parent's rules would ignore it.

For pattern-shaped names that a successful batch did not report, the fallback checks literal `ls-files --others --ignored`. An exact match counts. For names still unresolved in an ordinary checkout, `check-ignore --no-index` supplies the rule and a literal `ls-files` read confirms that there is no tracked entry at or below the name. Both literal reads batch pathspecs with a size budget below Windows' command-line limit; the cost is per batch even when most candidates are tracked. A non-ignored folder stays visible even when its untracked children are ignored.

When a sparse checkout leaves a `.gitignore` only in the index, `--no-index` cannot see its rules. After a literal lookup confirms the path is untracked, `update-index --force-remove` removes any conflicting tracked matches from a temporary index copy and leaves the `.gitignore` entries in place. Only a successful `check-ignore` that reports the exact path on that copy counts. These commands do not read candidate contents or run clean filters. Hooks, fsmonitor and split-index writes are disabled on the copy. Its lock belongs to the temporary folder, so a cancelled lookup does not leave the real index locked.

Linked worktrees share one copy process at a time per common Git directory. The copy runs outside the server's file worker pool and stops on cancellation or loss of its parent. Cleanup waits for the last Git read of the copy; a bounded queue retries transient removal failures, such as a Windows lock still held during process termination. A temporary directory or lock can remain after cancellation if cleanup cannot finish, including when the app exits before a retry.

The lookup shares one deadline across Git reads, copying, and waiting for another copy. A failed or cancelled check is not proof that a file is ignored. File lists leave unconfirmed entries visible; Send project and the receiver refuse unconfirmed paths, and a new worktree skips them. A space's failed apply keeps the generic message if the ignore check cannot answer. These checks preserve POSIX backslashes for ignore matching. Opening or selecting a literal path is separate; Send project refuses backslashes so it cannot copy a different file.

### Branch Operations
- `getBranchBase(directory, branch)`: The branch's recorded parent, `branch.<name>.gh-merge-base` (the key `gh pr create` also reads as its default base), while it still names a ref; else a named creation source from the reflog. `createWorktree` records the parent when a new branch starts from another branch, and `rebase` records the branch it lands on (a local or remote-tracking branch; a commit, the branch's own remote copy or a detached HEAD leave the record alone), so a stacked branch keeps its lower layer as its base through a rebase. A rebase made outside OpenChamber (a terminal restack, `rebase --onto`) leaves the record behind, so when the branch's latest rebase landed on a commit the parent never pointed at, the one branch at that commit answers instead (see *Why the latest rebase outranks the record*). Otherwise either answer moves up to a nearer stack layer when one exists (see *Why a stale parent moves up to the nearest stack layer*). After a rebase onto a commit no branch names, the creation source is no longer a current parent record, so return `null` and let the user choose a base. A source that is the branch's own remote copy (`git switch feat` records `Created from refs/remotes/origin/feat`) is not a parent either and also returns `null`. Explicit per-runtime, directory, and branch choices in the shared UI outrank detection.
- `getBranches(directory, { remote })`: Get local branches and remote branches. The default answers from local refs alone, as `git branch -a` does. `remote: 'live'` (route `?remote=live`) also asks each remote with `ls-remote --heads`, described under the branch list below, and runs only when the person asks for it. On a detached HEAD, git's `(HEAD detached at <ref>)` line is left out of `all` and `branches`: listed under the tag or commit name, it looked like a branch, and picking it checked out the same ref again. `current` still carries that name.
- `isExistingBranchAvailableLocally(directory, existingBranch)`: Whether an `existing`-mode checkout would resolve the branch without fetching, matching the exact `refs/heads/` and `refs/remotes/` refs that checkout uses. `getBranches` cannot answer this: its `all` list spells a local branch named `remotes/origin/x` the same as the tracking ref `origin/x`.
- Commit integration is local-only: it may fast-forward to an existing local upstream ref, but never fetches implicitly. Refresh remote-tracking refs through an explicit planned Fetch operation before integration when current remote state is required.
- Commit integration cherry-picks in a detached temporary worktree and moves the target branch once, at the end, only if it is still at the commit the integration started from. It never claims a branch, resets a checkout, or removes a worktree it did not create. A conflict, or a publish that is refused while continuing, keeps the temporary worktree: the resolved commits exist only there until `continueIntegrate` publishes them or `abortIntegrate` drops them. `isIntegrateInProgress` therefore stays true after a pick is committed.
- Ordinary worktree validation and creation from a remote branch that has no local remote-tracking ref fetch that single branch first (`git fetch <remote> +refs/heads/<branch>:refs/remotes/<remote>/<branch>`), because the branch list offers never-fetched remote branches. A failed fetch reports `Remote branch not found`. Upstream setup is local-only. Contributor worktrees retain their dedicated managed transfer and checkout-hydration operations and never take this fetch.
- A satellite's default worktree carries a server-only resolved commit because its own fetch already verified the source. Worktree validation checks that commit locally, and creation uses it without another source fetch or a local-branch fallback. The tracking ref remains available for branch parent and upstream metadata.
- `getUnpushedBranchCounts(directory, branchNames)`: Count commits ahead of each locally known upstream for up to five supplied local branches. One `for-each-ref` identifies local branches with tracking configured. A deleted upstream still appears there, so `rev-list` resolves `branch@{upstream}` itself. This avoids a separate `rev-parse` per branch and prevents a tag with the same short name from standing in for a missing upstream. If the listing fails, try every requested local branch from `git branch` and omit individual counts that fail.
- `createBranch(directory, branchName, options)`: Create and checkout a new branch.
- `checkoutBranch(directory, branchName)`: Checkout an existing branch. A remote-tracking name (`origin/main`, or the `remotes/`-prefixed form) resolves to the local branch of that name, created with `--track` when it does not exist yet, because the branch selector offers remote branches as places to work rather than commits to inspect — a literal checkout of the remote ref would detach HEAD. A local branch whose own name looks like a remote ref wins over that resolution. Any other name goes to git as a ref only (`git checkout <name> --`): git still creates a tracking branch for a name that only one remote has, and fails with `invalid reference` when nothing matches. Without the `--`, git reads such a name as a path and restores that file or folder from the index, discarding its unstaged edits while the checkout reports success. A name starting with `-` is rejected before git runs: git never names a branch that way, and `--` would become the separator and turn the next `--` into a path. The returned `branch` is the branch that was actually checked out, which callers should report instead of the requested name.
- `deleteBranch(directory, branch, options)`: Delete a branch (supports force flag). The name must be a literal local branch: a leading `-` is refused outright (`refs/heads/-D` is a valid ref, but the bare `-D` is an option to `git branch`), and the rest must pass `git check-ref-format refs/heads/<name>`. `--branch` is not used because it expands checkout shorthand such as `@{-1}` into another branch's name. A refused name throws `statusCode: 400` before any branch command runs and `DELETE /api/git/branches` answers it as 400; a check that could not run (a timeout or a failed launch) stays a server error. Scheduled cleanup uses `ifExists: true` so recovery after a completed branch deletion succeeds; only a confirmed missing ref is ignored, while operational Git failures still throw.
- `renameBranch(directory, oldName, newName)`: Rename a branch and preserve upstream tracking.
- `getRemotes(directory)`: Get list of configured remotes.

#### Why integration publishes through the checkout that holds the target

The default target is normally checked out in the main checkout, so refusing a held branch would refuse the common case, and moving the ref with `update-ref` would leave that checkout's index and files behind. `git merge --ff-only` run in the holder moves ref, index and files together and refuses to overwrite local work; ignored files and autostash are covered by explicit flags, which also beat `branch.<name>.mergeOptions`. A branch no checkout uses moves with a local `git fetch . <commit>:refs/heads/<target>`, which accepts only a fast-forward and refuses a branch under rebase or bisect; `git branch --force` would overwrite a tip that arrived meanwhile. A branch held by two checkouts is refused, because only one of them could follow. A symbolic branch is refused too: its ref moves another branch, whose checkout would not be found.

Whether publishing worked is read from the branch tip, because a failing post-merge hook fails a merge that landed. Git writes the holder's files before the ref, so a locked ref stops it partway; the message then says so, and a second run finishes it.

#### Why the temporary checkout is marked in Git's own folder and still listed

`integrate-checkouts.ts` writes `openchamber-integrate` into the checkout's Git administration folder, and `getWorktrees` (and the VS Code listing) reports such a checkout with `integrateCheckout: true`. A match on the name or location would also hide a worktree the user made there. A list of paths in the data folder would outlive the checkout and hide a later worktree at the same path; Git deletes the file together with the checkout. The path counts as marked while the checkout is being created, so no listing sees it bare. Callers that resolve a path to its checkout (file access, session naming) need the row, so it is flagged and clients leave it out.

The file is also the conflict itself: everything Continue and Abort need, so any client restores it (`POST /api/git/integrate/conflicts`) and the browser keeps nothing. Every integrate request also names its folder in `?directory=` (the repository root, or the folder the list is for): the hub's dispatcher routes by the query, not the body, so without it a machine's or a space's folder would run git on the hub. A row is hidden exactly when that list offers its conflict. A record that does not parse, a missing checkout or repository folder, or a run that died before its first conflict leaves the row visible, because nothing else in the app could remove the checkout then. A disk that does not answer is none of those: the row stays hidden, the list offers the conflict with the reason as its message, Continue and Abort refuse, and the file stays. A list that could not be read fails instead of answering empty, and the next status read that finds everything reachable announces a worktree change so clients read it again. A running pick counts while its process lives, for at most ten minutes. When Git refuses to remove the checkout, the file goes and the row appears.

#### Why Continue and Abort trust the record and not the client

Several clients can show one conflict. Start, Continue and Abort run under one lock file in the common Git folder, which also covers a second server on the machine; a client that finds it held is told so. The client sends the checkout and the revision it saw. A checkout without a record is `gone`, and an older revision gets the current state back without acting, so a stale Abort cannot drop picks another client continued. Every stop of Continue raises the revision.

#### Why the server moves the sessions before it removes the checkout

A session on a deleted folder is listed nowhere, so Abort and Continue may not depend on the client that asked: it can close, switch servers or lose the connection. `integrate-sessions.ts` stops each session inside the checkout, archived and child ones included, moves it to the project and reads the list again until none is left; OpenCode only queues a move for a running session. The outcome is written into the record (`finish`) first, so nothing of it is decided twice: while a session does not stop or OpenCode is away, the checkout and its card stay, Continue tries again, and the server retries by itself. The outcome `publishing` with its result commit is written before the branch moves, so a server that died there knows whether it did. A restart continues from the record at startup for every registered project, and on the next listing of a repository's worktrees. Files an agent wrote after the publish keep the checkout, as an ordinary worktree. A disk that does not answer is not an answer: before each round the checkout and the repository must be reachable and the destination known, or no session is stopped or moved, nothing is removed and the record waits. Offline projects rank with the others, recognized by the checkouts Git records for the repository, and the move waits when one of them is the destination; an offline project of another repository holds nothing up. One more pass after the removal catches a session created in between. Moving on the client was replaced for this reason.

#### Why Continue reads its progress from the temporary worktree

The resolving agent is told to run `cherry-pick --continue` itself, so the record can be behind and a moved HEAD does not say which commit was picked. `findUnpickedCommits` matches every planned commit against the commits made since `pickBase` by author, author time and subject, then by authorship alone for a rewritten subject: cherry-pick keeps authorship, and a commit made for another reason does not carry it. A commit with no match is picked again, so an aborted pick cannot be reported as success. Continue itself skips a pick that resolved to nothing and records it in `skippedCommits`. A skip made by hand leaves exactly what an abort leaves (no reflog entry, the same HEAD), so it is picked again too and the message says how to leave the commit out. Every stop returns the updated state, and the UI keeps the panel through plan reloads, because it is the only way to finish or abort.

#### Why a stale parent moves up to the nearest stack layer

The parent record is written once, when OpenChamber makes or rebases the branch. A stack rearranged by hand (`git rebase` in a terminal, an agent's restack) keeps the old record, and comparing against a lower layer shows the middle layer's commits as the branch's own. Rewriting the record on every terminal rebase is impossible, so `findNearerStackLayer` reads the stack from the commits: the nearest local branch whose tip sits on the branch's first-parent line above the recorded (or created-from) parent. It only looks above a named parent, so a branch made on the default branch never picks up an unrelated branch. A branch merged in from the side is off the first-parent line and does not count. A candidate must itself have been made below the branch. Its recorded parent, or a reflog creation source naming another local or remote-tracking branch, says so. A candidate made from `HEAD` (`git checkout -b` on the layer below, the usual way to stack) or a revision such as `HEAD~1` counts only when the commit it started at, the oldest entry of its reflog, is at or below the lower parent, or is a tip the lower parent's own reflog remembers (the whole stack moved onto a newer base rewrites that tip); a backup or a child of the branch started on the branch's own commits above it. Two such names at the nearest commit answer nothing new, and the record stands. Trusting the record alone was the rejected alternative; it was right until the first manual restack. Reading the topology alone, without the record, was rejected too: after OpenChamber moves a branch onto a sibling stack, no layer sits above the old parent, so only the record knows it.

#### Why the latest rebase outranks the record

A restack that does not stack upwards (a branch made on a feature branch and moved onto `main`, or made on `main` and moved onto a layer that branched off an older `main`) leaves no layer above the recorded parent, so `findNearerStackLayer` cannot see it and the stale record would win. Git itself writes where every rebase landed: `rebase (finish): refs/heads/<branch> onto <commit>` in the branch's own reflog. `findRestackedParent` takes the latest such commit that is still in the branch. When the parent points or once pointed there (its tip or reflog, without the entry that created it), the record still holds. Otherwise the parent is the one branch that pointed at that commit by its own movement (a commit, a fetch, a reset in its reflog, or its tip when it has no reflog); a branch created at that commit, such as a backup made afterwards, never was a rebase target and does not count. A local branch and its remote copy count as one, the branch's own remote copy (`pull --rebase`) says nothing, and two or more candidates leave the record standing. All candidates' reflogs are read in one `git log --walk-reflogs` call, since the lookup reruns on every status refresh. The lookup also runs when the old parent is gone or was never named (`Created from HEAD`). Guessing the parent from the nearest branch the head sits on was the rejected alternative: a branch that merged a sibling in, or a backup or child made from the branch, sits nearer than the real parent, and only the reflog says which branch the rebase targeted.

`rebase` records its destination only once the rebase finishes. A rebase stopped on a conflict keeps the pending parent in a file inside git's own `rebase-merge`/`rebase-apply` folder, which `continueRebase` reads; git deletes that folder on finish or abort, so a rebase finished or aborted in a terminal leaves no stale record behind.

### Worktree Operations
- `resolveWorktreeTopLevel(directory)`: `{ root, prefix }` from one `git rev-parse --show-toplevel --show-prefix`: the checkout root and where `directory` sits inside it (`''` at the root, `ai` for `<root>/ai`). When git fails the answer is `{ root: directory }` without `prefix`, so a failed read is never taken for "at the repository root"; `GET /api/git/toplevel` passes that through and callers of `prefix` treat its absence as unknown.
- `readCheckoutGitContext(directory)`: the repository root, prefix and common Git directory from one `git rev-parse`, for the project report another computer reads (`../node-self/projects.ts`), whose parts would otherwise each ask. The report takes it to `getRemotes` and `getWorktrees` and keeps nothing between requests: a cache was rejected because too many changes would have to clear it. `null` means a folder outside any repository, so the report asks nothing more (unknown identity, no worktrees). `undefined` means there is no full answer (bare or missing folder, unreadable repository, Git before 2.31, which prints `--path-format` back as a fourth line), and each part asks by itself, so one failure costs only its own field.
- `getWorktrees(directory)`: List all git worktrees for a repository. A C-locale probe with Git tracing off distinguishes "not a repository" from an unreadable repository. A directory outside any repository (or one that does not exist) is an authoritative empty list; any other git failure throws so callers keep their last known topology instead of clearing it. `GET /api/git/worktrees` answers such a failure with 500. A bare repository has no `--show-toplevel` answer, so the listing runs from the directory itself; the bare entry git lists for the repository's own directory is not a checkout and is left out of the result.
- Task titles: a worktree's task title is its branch's description (`branch.<name>.description`, the first line, at most 120 characters), so every client reads it, `git branch -m` carries it and deleting the branch drops it. `getWorktrees` returns it as `title` from one `git config --get-regexp` read, shared with the pins (below). `setWorktreeTaskTitle(directory, { title, by })` writes it: `by: 'user'` always (an empty title clears it) and forgets the agent's copy; `by: 'agent'` only while the description is empty or still the one the agent set (`branch.<name>.openchamberAgentTitle`), otherwise it answers `applied: false` with the user's title. An agent title copied from a session's own title goes through `setLinkedTaskTitle` (`task-title-session.ts`), which also records that session and the copied title in `branch.<name>.openchamberTitleSession`. When OpenCode reports that session renamed, `followRenamedSession` reads the session's current title and directory and `followSessionTaskTitle` gives the task that title, while the description still equals the copied title and the title is still the agent's. Any other write (`work.name`, a seed from an issue or pull request, the user's rename) changes the description, so the link ends without being cleared. Renames are applied one at a time, in the order they arrive. A detached worktree has no branch and is refused with 409. A worktree made for a pull request or an issue starts with that item's title: `POST /api/git/worktrees` takes it as `taskTitle` and, once the worktree exists, `seedBranchTaskTitle` writes it as the agent's (so the agent may replace it with a short name, and a user's title is never overwritten). A branch whose name OpenChamber generated (Quick worktree's `agile-chipmunk`; the client sends it as `generatedBranchName`) is recorded with `markGeneratedBranchName` (`branch.<name>.openchamberGeneratedName` holds that very name, so a rename, which carries the record along, ends it). The dialog's branch for an issue, discussion or tracker item is generated too (`issue-180-merry-salamander`); the client sends the item part as `generatedBranchPrefix`, recorded in `branch.<name>.openchamberGeneratedPrefix`, and the rename keeps its item key, the way trackers name an issue's branch: the key goes in front of the last path segment of the agent's name (`fix/docs-catalog` → `fix/180-docs-catalog`, Linear's `issue-ENG-12-` → `fix/eng-12-docs-catalog`; a discussion keeps `discussion-12-` whole), and a name that already carries the key stays as it is. The issue number survives, and so does the repository's naming the agent followed. These records are written while a worktree made with `returnAfterDirectoryCreated` is still being set up by git in the background, which locks `.git/config` for its own writes; `writeGitConfigValue` therefore tries a write that hits that lock again for about a second and a half before giving up, else the record was silently lost and the branch never counted as generated. `readRenameableGeneratedBranch` returns the worktree's branch only while that record matches and the branch was never pushed (no upstream, no remote branch of that name): then the session context asks the agent to rename it after the task (`../session-knowledge`), which `work.name` does through `renameGeneratedWorktreeBranch`: it renames only such a branch, to a name `git check-ref-format --branch` accepts and no other branch holds, and answers null for any other branch. A write publishes a topology change so clients list again. `PUT /api/git/worktrees/title` is the user's rename, and the sidebar's Quick worktree move also seeds the agent title with it (`by: 'agent'`, `session`); it calls `setLinkedTaskTitle`.
- Pinned worktrees: the user pins a worktree's task to the top of the sidebar, kept beside its title in the branch's config (`branch.<name>.openchamberPinned`, the time it was pinned), for the same reasons. `getWorktrees` returns it as `pinnedAt` from the same `git config --get-regexp` read as the titles. That read takes Git's exit 1 (no matching key) as none; any other failure fails the listing, so clients keep their last topology instead of dropping every pinned worktree from its list until the next read. A rebase or bisect leaves the worktree on a detached HEAD, which `git worktree list` shows without a branch; for such a row the branch comes from the worktree's own `rebase-merge/head-name`, `rebase-apply/head-name` or `BISECT_START`, and is used only for the title and pin lookups (`branch` stays empty, as Git reports it). `setWorktreePinned` falls back to the same branch, so a pin can be removed mid-rebase. A pin filed in one of the user's pin lists stores the list's id after the time (`<at> <list>`) and is returned as `pinList`; a build that knows no lists reads that value as no pin, so the worktree stays in its project there. `setWorktreePinned(directory, pinned, list)` (`PUT /api/git/worktrees/pin`, body `{ pinned, list? }`) writes or clears it and publishes the topology change; pinning a pinned worktree, or moving it to another list, keeps the first time. A detached worktree is refused with 409.
- `worktree-registry.ts` runs every `git worktree list` and `add` of the server and the VS Code host; nothing else may start them, and nothing runs `git worktree prune` (a project's own create command is the user's). See *Why the worktree list can come from Git's own records*.
- `observeWorktreeTopology(directory)`: Compare the repository's registered linked-worktree set with the last one seen for it and notify `subscribeWorktreeTopologyChanges` listeners when it changed. The set is fingerprinted from the `worktrees` directory under the common Git directory (mtime, entry names and each entry's HEAD, so renaming a checked-out branch from a terminal counts as a change), so the check is a stat and a readdir; the common directory is resolved with `git rev-parse --git-common-dir` once per requested directory and cached. The first observation only records a baseline. Never throws.
- `subscribeWorktreeTopologyChanges(listener)`: Listener receives `{ directories, at }`, where `directories` are every directory of that repository the server has observed, so clients can map them onto registered projects. Returns an unsubscribe function.
- `validateWorktreeCreate(directory, input)`: Validate worktree creation parameters (mode, branchName, startRef, upstream config).
- `waitForActiveWorktreeBootstrap(directory)`: Join this process's tracked checkout, hydration, and setup tasks. It awaits the existing promises, including tasks registered by early-return creation, without polling status. With no tracked task it returns immediately; callers still check `getWorktreeBootstrapStatus` to distinguish success from failure or interrupted recovery. Completion says nothing about OpenCode's agent/config discovery.
- Checkout hydration never names a remote whose fetch or push address is a path on disk. Source control transport leaves such remotes out of every repository context (`isDiskPathRemoteUrl`), so naming one failed the bootstrap of every worktree in a repository cloned from a local path or `file://`. Hydration runs without a parent remote instead. A submodule or Git LFS content that needs that remote then fails hydration as `SUBMODULE_SOURCE_LOCAL` or `LFS_SOURCE_LOCAL`, whose text says it was not fetched and what unblocks the worktree: the repository folder itself, or a new worktree started from a branch whose upstream is a network remote (a new branch takes its checkout remote from the start branch's upstream). Hydration sees only an empty parent remote, so the text names all three causes (a disk remote, no remote, a branch that tracks none). It names no manual Git command, because fetching the content by hand leaves the bootstrap failed and nothing in the app retries it. Reporting it as `AUTHENTICATION_REQUIRED` sent people to set up access that could never help.
- A failed worktree bootstrap keeps the cause it knows: a stale source control binding, repository or configuration, a changed remote, a timeout, a cancellation. A hydration operation that ends without a result hands its error code to the bootstrap (`runHydrationOperation`), so a plan that went stale reads as `STALE_CONFIG`. `UNKNOWN` means Git failed with a message that stays in the server log, because Git's own text can carry private paths and never enters the bootstrap record. `OUTCOME_UNKNOWN` is only for a bootstrap whose end nobody saw (a restart mid-setup, an unreadable or unwritable record), the one case where completion is truly unknown.
- Every new branch (`mode: 'new'`) records the branch it starts from as its parent in `branch.<name>.gh-merge-base`: a local or remote-tracking `startRef`, or, without one, the branch the primary checkout has checked out. Every creation path (the New worktree dialog, the agent tool's `session.create` and `session.moveToWorktree`, multi-run, extensions, scheduled tasks) goes through `createWorktree`, so this record is the one place the base is kept; the UI's in-memory `createdFromBranch` only fills in where a runtime cannot read it. A start at a commit or tag records nothing. A write that fails leaves the reflog to answer and never fails the creation; deleting the branch removes the key with the rest of its config.
- `createWorktree(directory, input)`: Create a new worktree (supports 'new' and 'existing' modes, upstream setup). Population never runs repository hooks or executable content filters. Contributor-fork worktrees also skip stored project setup and request setup commands during creation; they remain Git-ready and require a later exact-checkout digest-bound trust operation before executable checkout content may run. A trusted hook runs only from an operation-private mode-`0700` directory as a verified mode-`0500` content snapshot. The executor never reopens the repository hook pathname after approval, preserves `GIT_DIR`, `GIT_WORK_TREE`, arguments, and working directory in the trust digest, and removes the snapshot under a fresh bounded cleanup deadline even after cancellation.
- A partial clone's selected revision can name promised blobs that are absent locally. Population checks repository-local partial-clone configuration first and skips `rev-list --objects` on full clones. When the repository is a partial clone, population lists missing objects from `--no-walk HEAD` only so ancestor-only historical blobs are never fetched; when all `HEAD` objects are already local (`missing.length === 0`), no network fetch or promisor authority check is needed. When objects are missing, it reads and validates the single repository-local promisor remote URL directly without calling `git remote get-url`, rejecting multiple, duplicate, empty, or valueless promisor declarations, URL rewrite rules (`url.*.insteadOf` / `pushInsteadOf`), repository-local and worktree-scope (`--worktree --no-includes` when `extensions.worktreeConfig` is enabled) command/transport overrides (`core.sshCommand`, `credential.helper`, `http.proxy`, `http.extraHeader`, `http.cookieFile`, `http.saveCookies`, `http.emptyAuth`, `http.delegation`, `http.ssl*`, `remote.*.uploadpack`, `uploadpack.*`, `protocol.*`, `include.*`), and unvalidated protocols (`ext`, `git`, plain HTTP). The local checks and the reset strip inherited `GIT_CONFIG*`, `GIT_SSH*`, `GIT_PROXY_COMMAND` and `GIT_TRACE*` variables case-insensitively. The download itself is a `checkout-hydration` network operation (`transferCheckoutObjects`, `checkout-objects.ts`): it takes its endpoint, transport and credential from the repository binding, refuses a promisor URL that is not the endpoint access was approved for, and records the endpoint fingerprint and transport reference in the audit before it connects. Private HTTPS and SSH use the approved managed credential; a system transport uses the server user's own Git setup. The repository configuration is checked again right before the transfer, so a helper added after planning is refused. The operation runs under the 5-minute network deadline (`NETWORK_OPERATION_TIMEOUT_MS`), logs only object count and endpoint fingerprint, and a failure is stored as `TRANSPORT_FAILED` with a partial-clone download message rather than a checkout hydration message. `configureWorktreeObjectTransfer` connects it at startup; without it a partial clone with missing objects fails population.
- A failed pre-checkout bootstrap at `directory-created`, with `UNKNOWN` or `TRANSPORT_FAILED` and no hydration payload, is rechecked when status or the OpenCode folder gate is read with both the durable store and `disposeInstance` available. Interrupted `git-ready` bootstraps, hydration failures, and checkouts with unhydrated/mismatched/nested submodules (`git submodule status --recursive`), Git LFS configuration or standalone LFS pointer files, shared `.openchamber/project.json` or personal `setupWorktree` commands, carried project files in `gitDir`/`commonDir`, or a configured (or unreadable, fail-closed) primary-project start command remain blocked. The no-network check requires a direct non-symlink `.git` marker, the directory itself as Git's canonical top-level worktree root, a valid `HEAD`, an index matching `HEAD`, and no deleted tracked files while preserving modified and untracked files. The failure must also match `openchamber-checkout-failure.json`, written into the worktree's own Git directory when the bootstrap fails, with the same failure time and `hasSetupCommands: false`. Git deletes that directory with the registration, so a clone or a new worktree at the same path has no such record and stays blocked, as does a failure from before the record existed. Recovery disposes the cached OpenCode location before atomically persisting ready state via `recoverFailure`; a disposal that fails keeps the folder blocked. A check that did not recover is reused for 5 seconds for the same checkout and failure, so a run of proxied requests does not repeat the Git probes. Recovery compares cached failures by logical failure fields so a concurrent status read cannot drop a durable recovery.
- `createWorktree(directory, input)`: Create a new worktree (supports 'new' and 'existing' modes, upstream setup). When the current tracked branch has no unpublished commits, the UI supplies its remote-tracking ref and this operation fetches that branch once before creating the worktree. The fetch stops after 30 seconds and counts as failed, because an SSH agent or credential helper that asks in a dialog holds Git until someone answers it, and creation would wait with it (#7926). A failed fetch falls back to the local branch and reports `sourceFetchFailed`; other remote start refs still require an existing local ref when their fetch fails. After populating the worktree, the repository's `post-checkout` hook runs once with git's standard arguments (null ref as previous HEAD, the checked-out HEAD, and flag `1`) from the worktree directory, mirroring `git worktree add` without `--no-checkout`; a missing or non-executable hook is skipped and a failing hook is logged as a warning, never failing worktree creation or the session bootstrap.
- `removeWorktree(directory, input)`: Remove a worktree (optionally delete local branch). The branch deleted is the one the worktree has checked out. A session move's rollback does not use this option: it deletes only the branch it made, at the commit it made it at (`../machine-work/intake.ts`). The local branch is kept, and the removal still succeeds, when another checkout holds it or a remote's `refs/remotes/<remote>/HEAD` names it as the default branch; the delete dialogs (`canDeleteWorktreeBranch`, `packages/ui/src/lib/worktrees/worktreeStatus.ts`) do not offer the branch toggles for such a branch. `--force` discards uncommitted work, so callers that must keep it snapshot first. A directory that is not a registered worktree is deleted only when it sits inside the data-dir worktree root (`<opencode data>/worktree/<projectID>`), never inside a configured `worktree.directory`, which can be shared with other projects (`".."`); inside a configured folder only a registered worktree that git failed to delete is removed; the VS Code runtime (`packages/vscode/src/gitService.ts`) applies the same guard. A registered linked worktree is released through the caller-injected `input.disposeInstance` hook after the match is confirmed and before `git worktree remove`, while the directory path still resolves; disposal is best-effort, so a failing hook is logged as a warning and never fails the removal. `DELETE /api/git/worktrees` builds that hook from the OpenCode URL/auth helpers injected into `registerGitRoutes`. The hook evicts the worktree root and every running location inside it from `GET /api/debug/location`, because a project opened on a folder of its repository runs its sessions in `<worktree>/ai`, a location of its own; when the list cannot be read it still evicts the root and rethrows the list error. The VS Code bridge does the same. The primary workspace and the orphan fallback never dispose, because neither is a registered linked worktree. From the release until the removal settles the worktree counts as being removed (see *Worktree removal and the folder's OpenCode location*), and a busy failure releases the instance again before the next attempt. A failed `git worktree remove` (run with `-c core.longpaths=true`) that got as far as deleting is followed by a registration check: git drops the registration once it starts deleting, whatever stops it then, a busy folder or a path too long for git even with long paths on (#5734). A worktree git no longer registers is finished as an orphan through `fs.rm`, which handles paths past git's limit; only a still-registered worktree with a busy failure is retried. A refusal before any deletion (a locked worktree) exits 128, as every git `die` does, and is reported as it is without the check: a registration that vanished meanwhile for another reason must not get the untouched folder deleted.
- `removeWorktree` with `input.keepUncommittedChanges` (the delete route sets it unless the client sent `discardChanges: true`) runs `git worktree remove` without `--force`, so Git refuses a worktree with modified or untracked files. Git also refuses every worktree that contains submodules, clean or not. After that refusal the removal loop (`worktree-git-removal.ts`) reads, through `worktree-submodule-work.ts`, what a forced removal would destroy: for each checked-out submodule (a `.gitmodules` path the index holds as a gitlink, with a `.git` entry in its folder), at any depth, uncommitted work (`git status --porcelain --ignore-submodules=dirty` inside it, which a `submodule.<name>.ignore` setting of the parent cannot hide) and commits no remote-tracking ref has (`git rev-list --all --not --remotes`: local branches, tags, stash entries, a detached HEAD), and the second check again for every repository stored under the worktree's `modules` folder that no checkout points at. With nothing found and a clean `git status --porcelain --ignore-submodules=none` of the worktree itself, the removal is repeated with `--force`. Otherwise it fails naming the submodules ("Unpushed commits in vendor/lib would be lost. The worktree was kept.") and deletes nothing. A worktree without submodules gets Git's own refusal unchanged, and a read that fails keeps the worktree. `GET /api/git/worktrees/submodule-work?directory=<worktree>` (`range-routes.ts`) returns the same read as `{ uncommitted, unpushed }` (submodule paths) for the delete dialogs, which warn before the person confirms and then send `discardChanges`. The boundary commits of a shallow clone (its `shallow` file) count as pushed, because only a fetch writes them; without that a `--depth 1` submodule pinned below its branch tip always read as unpushed. A commit of a full clone that only its remote's tag or a pull request holds still counts as unpushed: the read contacts no remote, so it asks. A submodule Git cannot read fails the read, and the dialogs then ask with "Delete anyway".
- `waitForWorktreeRemoval(directory)`: resolves once no removal of a worktree holding `directory` is in progress, at once when none is. The OpenCode proxy awaits it before forwarding a directory-scoped request.
- `snapshotWorktree(directory, { ref })` (`POST /api/git/worktrees/snapshot`): Record the worktree's complete state (HEAD plus staged, unstaged and untracked-but-not-ignored files) as a commit whose parent is HEAD, stored at `ref`. Only `refs/openchamber/runs/<group>/<session>` refs are accepted, so snapshots never appear as branches or tags. A throwaway index (`GIT_INDEX_FILE`) keeps the real index, HEAD, branch and files untouched; the commit uses a fixed OpenChamber identity. Returns `{ ref, commit, head }`. Used by code fusion and by multi-run Keep in runtimes without worktree archives (`packages/ui/src/lib/multirun/DOCUMENTATION.md`); VS Code implements it in the bridge git runtime.
- `isLinkedWorktree(directory)`: Whether `directory` is in a linked worktree rather than the main checkout, at any depth. `worktree-type.ts` holds the Git calls and how their answers are read, for this and for the VS Code host's `isLinkedWorktree` in `packages/vscode/src/gitService.ts`. Two calls, `rev-parse --path-format=absolute --git-dir` and the same with `--git-common-dir`, give the checkout's two Git directories, one path per call so a path holding a newline stays whole; they differ only in a linked worktree. Without the flag, a folder below the checkout's top gets the Git directory as an absolute path and the common directory relative to the folder (`../../.git`). Git before 2.31 does not know the flag: it prints the flag back as a line of its own, then the path in that default form. The reader drops that line and resolves a relative path against the folder's real path, because Git counts from its physical working directory, so a folder of the main checkout reached through a symlink answers `false` on old Git too. A folder that is missing or that Git cannot read answers `false`.

### Worktree create command

A project's personal `createWorktreeCommand` (`../projects/DOCUMENTATION.md`)
reaches `createWorktree` as `input.createCommand` and replaces
`git worktree add --no-checkout` plus the background populate
(`createWorktreeWithCommand`). The VS Code host mirrors it in
`packages/vscode/src/gitService.ts`.

- The branch is made first, the way `worktree add -b`/`-B` would make it
  (`git branch [--no-track] [-f] <branch> <start>`), so every command does one
  thing: check out the existing `$WORKTREE_BRANCH` at `$WORKTREE_PATH`, which
  does not exist yet. It runs from the primary checkout through the setup
  command runner (stdin closed, own process group), stopped after 10 minutes.
- A failure throws `WORKTREE_CREATE_COMMAND_FAILED` with the end of the
  command's output. A branch this attempt made and no checkout holds is
  deleted again; a moved change-request branch goes back to its tip.
- Success requires a registered worktree of this repository on that branch at
  the path's real location. A tool that keeps the checkout in its own store and
  leaves a symlink at the path is adopted at the store path, and that is the
  path the response, the bootstrap record and the client use.
- The command populates the checkout itself, hooks and filters included, so
  the bootstrap skips `populateWorktreeWithLockRecovery` and the post-checkout
  hook; hydration, upstream setup and setup commands run as usual.
- Contributor-fork worktrees never use it: their population must run no
  repository hooks or content filters, which a command cannot promise.
- The worktree's admin folder (`<common dir>/worktrees/<id>`) gets an
  `openchamber-created-by-command` mark. If the command left a Git lock,
  a hard link records that specific lock. Removal lifts only the matching lock
  and restores it if Git refuses. A replacement lock, or a lock from an older
  installation whose ownership cannot be verified, stays in place. The checked
  machine route requires a registered worktree and preserves uncommitted files
  unless the caller explicitly confirms discarding them. The mark holds
  the path the command was given when the tool left a symlink there; removal
  deletes that symlink while it still names the removed worktree, so the name
  is free for the next worktree.

#### Why the request waits for the command

`returnAfterDirectoryCreated` makes the folder before git runs, so the client
can open the session at once. A command needs the path free, and a tool may put
the checkout elsewhere, so the path is not known until it finishes. With a
create command the request waits and answers with the real path. The VS Code
webview sends every create request without the bridge's 30 second timeout: the
source-branch fetch alone may take 30 seconds before git starts, and the host
bounds both the fetch and the command itself.

#### Why a worktree with submodules is forced only after its submodules are read

Git cannot remove a worktree that contains submodules without `--force`, and
with it Git skips every check, the one for the worktree's own files included.
Forcing every removal deleted unpushed submodule commits with the worktree
(#7943); never forcing left a clean worktree with a submodule impossible to
delete (#8914). Reading the
refusal text was rejected: Git translates it, and the server does not pin the
locale. Listing the index to find the gitlinks was rejected too: buffered Git
output stops at 20 MB, which a repository with a few hundred thousand files
exceeds, and the read would fail for every worktree of it. A gitlink without a
`.gitmodules` entry is therefore not seen, and Git's refusal for it stands. So the retry is decided by what is on disk, after Git refused. The read
runs after teardown and right before the forced call, because a teardown
command can change the files, and the dialogs' earlier read is only a warning.

#### Why the lock is overridden only for marked worktrees

Copy-on-write tools lock their worktrees, and `git worktree remove --force`
refuses a locked one, so a worktree made this way could not be deleted from
the app. A lock anyone else set means "do not remove", and removal keeps
refusing it; the mark tells the two apart without reading the lock reason,
which every tool words differently.

#### Why partial-clone objects are fetched before population

Allowing lazy fetch inside `reset --hard` lets checkout choose a transport while materializing repository content. Reading repository-local partial-clone config first skips `rev-list --objects` on full clones, and fetching exact missing `--no-walk HEAD` object ids from the approved endpoint as an audited network operation keeps the reset itself strictly no-network with hooks and filters disabled.

#### Why a repaired failed checkout is rechecked in place

Deleting the failed record by hand or removing the worktree loses the distinction between a usable repair and an incomplete checkout. The read-only Git check proves that the directory is the attached worktree root with `HEAD`, index, and tracked files intact while allowing modified and untracked files. Disposing the OpenCode location before atomic durable compare-and-replace ensures the next request discovers complete files.

### Worktree location
- New worktrees go under OpenCode's `worktree.directory` when it is set: relative paths resolve against the project's canonical checkout, absolute paths are used as-is, and a leading `~` means the user's home directory. OpenCode appends the worktree name to that folder, so only the name is added.
- Both runtimes use `readWorktreeDirectorySetting` in `packages/web/server/lib/opencode/config-files.js` on the canonical checkout, so a linked worktree sees the project's saved value. It merges global configs, `OPENCODE_CONFIG`, then direct and `.opencode` configs from the filesystem root through the checkout, in OpenCode order. Ancestor settings above the repository apply, and relative directories still resolve against the canonical checkout.
- When the setting is absent, or names no usable directory, worktrees keep landing in OpenChamber's data-dir folder keyed by project ID. Changing the setting only affects worktrees created afterwards; nothing is moved.
- `removeWorktree` deletes an unregistered leftover only under the data-dir root, so worktrees created before the setting was set stay removable while a shared configured folder such as `".."` can never make a sibling project eligible for deletion; a config read failure there falls back to the data-dir root instead of blocking the removal. Creation still fails loudly on an unreadable config so a worktree is never created in an unchosen folder.
- Both the web and VS Code readers merge a secondary user config file (`opencode.jsonc` beside `opencode.json`) as an override layer, as OpenCode does, so `worktree.directory` set there applies in every runtime.

#### Why the worktree list can come from Git's own records

`git worktree list`, `add` and `prune` touch the folder of every linked worktree, so one worktree on a share that does not answer held the whole repository for the disk's timeout, over 100 seconds on macOS. A timeout cannot replace this: a Git process stuck there survives SIGKILL until the disk answers, so every listing would leave one behind. The registry probes the recorded folders first (`../directory-reachability`). When one does not answer, it renders the same porcelain from `<common dir>/worktrees` and the refs, which never touch that folder. Its row stays, with its branch and head, and is never `prunable`: an absent volume looks deleted to Git. A listing Git has not answered within 3 seconds is replaced the same way, and one listing runs per repository at a time, so a stuck one is the only one. Reading the records always was the alternative; Git's own answer stays the source while every folder answers. Any read that fails throws.

`worktree add` compares its target's real path with every worktree's, and skips that when the target's parent does not exist yet. A repository whose folders all answer gets plain `worktree add`. Otherwise, on macOS and Linux, Git adds into a fresh sibling folder and the checkout is renamed into place. The rename fails on a folder that holds anything, so Git's refusal of a nonempty target is kept and nothing is merged into it, even when it fills meanwhile. The record is locked between the rename and the rewritten path, so a concurrent prune leaves it. Passing `<parent>/<missing>/../<name>` alone was rejected there: Git looks for an existing target before `<missing>` exists, sees nothing, and writes into a nonempty folder. Windows folds `..` in the text, so Git's own refusal works there (late, after it made the branch, which is why the registry looks first on every platform) and that form is used, with the trailing separator that keeps Git for Windows from resolving the path. The registry does its own already-registered check. Writing the administration folder by hand was rejected: it would depend on the ref format. `git worktree prune` is never run: it drops the record of any checkout that looks missing, so a volume that goes absent between a check and its scan loses its registration. Removal of a folder that is gone forgets only that folder's record, and deletes metadata alone, so a checkout that comes back keeps its files; a half-deleted record of the same name, without the path Git lists it by, goes too. A `prunable` row of Git's listing is checked against the disk again before it is believed. `worktree remove` with the exact listed path touches only that worktree, and removing one that does not answer is refused. A link recorded as a relative path is resolved on disk by every Git enumeration, so adding and removing are refused while such a worktree does not answer.

#### Why preview and creation resolve the parent after creating it

Preview and creation return the filesystem-resolved path Git lists, including when home, `XDG_DATA_HOME` or `worktree.directory` contains a symlink. The parent can be absent for the first worktree, so these operations create it before calling `realpath`. The resolved parent also owns candidate selection and failed-create cleanup. Context resolution leaves the worktree parent untouched. A resolution failure rejects the operation before a candidate is created.

Existing sessions keep their stored directory. Recover an alias-path session through OpenCode's `POST /api/session/{sessionID}/move` with `{"directory":"<real worktree path>"}` on the same OpenCode server that owns it. This creation rule does not move checkout files or rewrite session history.

### Worktree teardown commands

`DELETE /api/git/worktrees` takes an optional `teardownCommand`: the project's
`teardownWorktree` list joined with `&&`, after the client's trust prompt
(`resolveWorktreeTeardownCommands` in
`packages/ui/src/lib/sharedTrustConfirmation.ts`). `POST
/api/git/worktrees/teardown` runs it alone and removes nothing
(`teardownWorktree`). An archive uses that route before it archives any session,
so a failing teardown leaves the sessions alone, and `POST
/api/git/worktrees/archives` then snapshots what the teardown left; a delete
with a remote branch uses it the same way before the remote delete. It runs through the same shell runner as the setup
commands, with the worktree as working directory, stdin closed, and the
project's current environment (both routes are user actions). The request
waits for it, so it is stopped after 5 minutes and the removal fails as for any
other failing command.

- It runs before anything is touched: before the bootstrap record is cleared,
  the OpenCode instance released and `git worktree remove` runs.
- A failing command throws `Worktree teardown command failed, so the worktree
  was kept: <output>` with `code: 'WORKTREE_TEARDOWN_FAILED'` and leaves the
  worktree, its instance and its branch as they were; `<output>` keeps only the
  last 2000 characters. The routes answer 500 with that text and the code. The
  delete toasts (the delete dialogs, mobile and the overview) then offer
  "Delete without teardown", which repeats that delete with the same options
  and no teardown command, and stay until answered or closed. Only that click
  skips a teardown.
- A registered worktree whose folder is already gone skips the teardown, so a
  folder deleted outside the app stays removable. So does a worktree whose
  bootstrap failed: its setup commands never ran, and the teardown would run
  against a checkout that may not have landed. An unregistered leftover never
  runs it.
- A contributor-fork checkout never runs it: the folder holds the
  contributor's code, and a "run" checkout-trust decision is a one-time
  `checkout-actions` operation, not a trust kept on the worktree, so nothing
  tells an approved checkout from one never approved. Setup that a "run"
  started is not torn down. The routes inject `isContributorCheckout`, which
  reads `contributorProvenance`. A read that fails runs nothing and keeps the
  worktree with `WORKTREE_TEARDOWN_FAILED`, so "Delete without teardown" stays
  available. The VS Code host makes the same check from the store file
  (`isContributorForkGitDirectory`).
- The client asks for no trust where the server runs no teardown: a checkout
  whose bootstrap state it has as failed, or whose `provenance.kind` is
  `contributor-fork` (`resolveWorktreeTeardownCommand` in
  `packages/ui/src/lib/worktrees/worktreeManager.ts`). Concurrent deletes in one
  project share one prompt and one answer.
- Only removals the client starts carry it. Server-side cleanups (scheduled-task
  runs, a failed session move) run no teardown: a scheduled run runs no setup
  commands, and a failed move stops the ones it started.
  The client's merged-PR cleanup never opens the trust prompt: untrusted shared
  teardown commands make its archive fail before any session is archived, and
  the worktree waits for a removal by hand. A trusted teardown that fails stops
  that archive at the same point, so the cleanup's retries leave the sessions
  alone.
- A delete that also removes the remote branch checks that the remote is
  ready, then runs the teardown alone, then plans and runs the remote delete,
  then removes the worktree without a teardown command
  (`runBoundRemoteBranchDelete`'s `beforePlan`). A remote that refuses stops
  nothing, and a failing teardown never reaches the remote delete.
- The VS Code runtime applies the same rules in `removeWorktree` and
  `teardownWorktree` (`packages/vscode/src/gitService.ts`) and has no archive.
  It creates no contributor-fork worktree, but one the desktop or web app
  created can be deleted from it, so it reads the server's store file at the
  server's path. Its webview sends both requests without the bridge's 30 second timeout, since the host may run
  the teardown for 5 minutes.

#### Why a failed teardown keeps the worktree

The commands exist to stop what lives in the folder (a Docker stack, a dev
server). Deleting it anyway leaves that process running against a folder that is
gone, or fails `git worktree remove` halfway. A failed removal already restores
the sessions archived for it (`packages/ui/src/lib/worktrees/worktreeRemovalFlow.ts`),
so keeping the worktree fits the existing failure path. The command list is
shared with the whole team, so one broken command must not block a delete:
"Delete without teardown" lets the user go on, and only by hand.

#### Why the client's rollbacks still run teardown

A worktree removed because session creation, a session move or an archive
restore failed right after creating it has run its setup commands, which may
have started what the teardown stops. Skipping the teardown there would leave
that running with nothing on screen; a failing teardown leaves a worktree the
user sees and can delete. A worktree whose bootstrap failed is the exception
above.

### Worktree removal and the folder's OpenCode location

The server and VS Code match Windows paths without regard to case, then
evict each spelling returned by OpenCode, including aliases of the root.
OpenCode keeps separate locations and MCP processes for paths that differ
only by case. Sending only Git's spelling leaves the others running.

Any directory-scoped OpenCode request for a folder inside a worktree starts that
folder's location, with its local MCP servers, whose working directory is the
folder. On Windows a process whose working directory is a folder keeps that
folder from being deleted, so a location started again after the release makes
`git worktree remove` fail with "Permission denied" and leaves the empty folder
behind (#4111). Measured on Windows with OpenCode 2.0.32: the release
(`debug.location.evict`) returns only after the location's MCP servers and their
children have exited, and the location starts again within half a second when
the open chat of that worktree reads its folder in reply to the stop.

- From the release until the removal settles, `waitForWorktreeRemoval` holds
  every request naming a folder inside the worktree. The OpenCode proxy awaits it
  for the directory in the query (`directory`, `location[directory]`) and in the
  header, decoded the way OpenCode decodes it, for at most 60 seconds. Once the
  folder is gone OpenCode answers those requests 404 without starting anything.
- A busy failure releases the location again before the next attempt, for a
  request that reached OpenCode before the hold began.
- The VS Code bridge proxy (`packages/vscode/src/bridge-proxy-runtime.ts`) holds
  the same requests through the extension's own `waitForWorktreeRemoval`.

#### Why hold requests in the proxy and not move the open chat away first

Moving the UI off the worktree before the removal would stop only the reads of
the screen in front of the user, and changes what the user sees while a removal
can still fail. The proxy is the one place every client request passes, so the
hold covers web, desktop and mobile alike and leaves the UI as it is; the held
reads wait a few seconds and the UI moves to the project after the removal as
before.

### Worktree removal with .git directory symlinks

Server removal supports the `.git` directory symlinks used by git-annex. Only a
registered, non-primary worktree qualifies. The resolved target must be a direct
child of this repository's common Git directory's `worktrees` directory. Its
`commondir` must resolve to that common directory, and its `gitdir` backlink must
name this worktree's `.git` entry, not another entry resolving to the same target.

After instance disposal and immediately before native removal, the server saves
the exact link target and writes a complete temporary `gitdir: <metadata>` file.
It atomically moves `.git` to a unique recovery name, then verifies the claimed
entry's identity and target bytes and rechecks the original directories. Only
then does it install the gitdir file by exclusive hardlink creation. A newer
`.git` entry cannot be overwritten. This is not one atomic swap: `.git` is briefly
absent between claiming and installation. The target directory is not written
into. Git performs removal through the existing busy-retry path. Validation
failures never trigger recursive deletion, and branch deletion runs only after
successful removal.

If preparation fails after claiming `.git`, cleanup restores the captured entry
with an exclusive operation while the original directories survive. An unexpected
concurrent file or symlink is preserved rather than replaced with the older link.
Unsupported entry kinds, a newer `.git` entry and failed restoration leave the
claim at its recovery name, which the server logs. Preparation handles this
cleanup itself because it has not yet returned the native-removal rollback hook.

If removal fails, rollback checks the worktree and metadata directory identities
and the temporary file's identity and contents. It then moves `.git` to a unique
recovery name and inspects the claimed entry again. If `.git` disappeared before
that move, rollback leaves it missing. The original symlink is created directly
with an exclusive operation, so a newer `.git` entry cannot be overwritten.
A concurrently changed regular file is put back by exclusive hardlink creation.
A claimed symlink is recreated from its saved target. POSIX preserves the exact
target bytes; Node normalizes Windows separators and absolute-path prefixes.
The symlink's inode, ownership and timestamps are not preserved. The claim is
removed only after rechecking its identity and target bytes. Node detects the
Windows link type from the target, defaulting to a file link if that probe fails.
Unsupported entry kinds and unsafe or failed restorations keep the claim under
its recovery name, and the server logs that path. If original-symlink creation
fails, rollback puts back the gitdir file when safe and keeps the native removal
error as the reported failure. Ordinary successful rollback leaves no recovery
entry behind.

Preparation and rollback recheck directory identities after claiming `.git` and
never create worktree or metadata directories. These safeguards cover changes through
the `.git` path; they are not a filesystem transaction. Writes through file
descriptors opened before the claim, changes to private recovery entries after
the final ownership check, and metadata deletion after the final directory check
are outside this guarantee.

### Worktree archives

An archived worktree is gone from disk but restorable. `archiveWorktree` records
the checkout under `refs/openchamber/archive/<id>`: a snapshot commit of every
change git does not ignore (the run snapshot's throwaway index, so the real
index is untouched), whose first parent is the commit the branch stood on and whose
message is `OpenChamber worktree archive` followed by a JSON record (old path,
branch, task title, time, the session ids the client archived with it). When
the worktree's index differs from that commit, a second parent holds the
index's tree, written from a copy of the index file, and the files are recorded
over the paths of both trees, so a file staged despite `.gitignore`, and one a
staged removal left on disk, are kept. A worktree in the middle of a conflict
has an index git cannot write as a tree, and the archive fails before anything
is removed: archived without its staged side, the version only the index held
would be gone. A submodule in that state fails the archive the same way, with
`WORKTREE_ARCHIVE_SUBMODULE`. A worktree with no index file is read as git reads it, as an empty index, so
every file of the commit is recorded as a staged deletion. It
first waits for the checkout's background population, since a snapshot taken
before the files land records them as deleted, and refuses a checkout whose
files never all landed. A checkout that failed only while fetching submodules
or LFS objects (its bootstrap record carries `hydration`) has every file and
archives like any other. Then the worktree is removed as `removeWorktree` removes it,
keeping the branch. A removal that fails deletes the ref again only when the
worktree is provably whole (still registered, on disk, in the snapshot's very
state): `git worktree remove --force` deletes files before it gives up on a
busy one, so otherwise the archive is kept and the call fails with
`WORKTREE_ARCHIVE_PARTIAL`, the snapshot being the only copy of what went.
Its message says to restore once nothing holds the folder only when the
folder is busy; any other leftover is named by its path with the error that
stopped its deletion.
Only a linked worktree git registers for this repository is archived, never
the primary checkout or a stray folder, and one worktree is archived once at a
time (`WORKTREE_ARCHIVE_IN_PROGRESS` for a second call). A worktree whose folder
was deleted outside the app (git reports it prunable and the folder is absent)
has nothing to record: its snapshot equals the commit it stood on, the removal
drops its registration, and restoring it brings back the branch. A folder that
lost only its `.git` file is prunable too, but its files are still there, so
that archive fails and leaves no ref.

The snapshot holds a submodule only as the commit id of its gitlink, and the
submodule's own repository goes with the checkout (inside its folder, or under
`.git/worktrees/<name>/modules`). So before writing the ref, the archive copies
the work of every submodule it would lose into a bare repository of its own,
`<git common dir>/openchamber/archive/<id>`: for each submodule repository in
the worktree, nested ones included, and each repository git records as a gitlink
(an embedded clone `git add` picked up), a snapshot commit of its uncommitted
files (taken the same way, on top of its HEAD, with a staged parent when its
index differs), its HEAD, every local branch,
every tag and every stash entry. The snapshot's JSON record lists them under
`submodules` (path, HEAD, checked-out branch, snapshot, branches with their
upstream, tags, stash entries, remote URLs), parents before their nested ones; the
listing does not return that key. A submodule that is clean, sits at the commit
the branch records and has no commit its remote-tracking refs lack, with no
saved nested one, is left out, because the next checkout fetches it again; a
submodule that was never initialized has nothing to lose. When the work of a
submodule cannot be copied completely, for example another ref (`git notes`,
a tool's own refs) keeps a commit no remote has, or git fails reading it, the
archive fails with `WORKTREE_ARCHIVE_SUBMODULE` naming the submodule and the
ref, and deletes nothing: no ref, no copy, the worktree untouched. Files git
ignores inside a submodule are not kept, as in the worktree itself; refs other
than branches, tags and the stash whose commits a remote or a kept ref has are
not kept either.

`listWorktreeArchives` reads the refs (`GET /api/git/worktrees/archives`).
`restoreWorktreeArchive` runs in a new checkout of the archive's branch (or of
its head commit, when the branch is gone) that the client created through the
normal worktree creation, so setup commands run. It first waits for that
checkout's background population (`waitForActiveWorktreeBootstrap`) and refuses
a failed one with `WORKTREE_ARCHIVE_NOT_APPLIED`: changes applied while git
still fills the folder raced the checkout. It then `cherry-pick --no-commit`s the snapshot, which applies it on
top of whatever the branch gained since, and unstages it, and deletes the ref.
A snapshot with a second parent goes through `git stash apply --index`
instead, which applies the staged side to the index and the rest to the files,
so the worktree comes back staged as it was. When git cannot apply the staged
side over the branch's newer commits, or applying it ends in a conflict (which
drops the staged side, so the checkout is reset to the branch first), the paths the staged side changes are compared with the snapshot:
when every staged path has the snapshot's entry or is staged as deleted, the
snapshot is cherry-picked against its first parent and unstaged like the
others, as with `git stash apply` without `--index`. A file whose removal was
staged with `git rm --cached` therefore comes back on disk, and only its
removal is no longer staged. Otherwise, as for a change staged and then put
back on disk or edited again, the call fails with `WORKTREE_ARCHIVE_NOT_APPLIED`
and the archive stays: its second parent is the only copy of that version, and
a retry on a branch it applies to brings back both sides. After either way
succeeds, each staged entry of a path the branch has not changed since must be
in the index or on disk; one that is in neither is staged again. That covers
what git leaves out (the pointer of a submodule `.gitmodules` marks
`ignore = all`) and what the files cannot hold (the pointer of a submodule that
is not checked out, an executable bit staged under `core.fileMode=false`), which
the cherry-pick would otherwise unstage for good. A conflict of the cherry-pick
leaves git's conflict state, which holds both sides, and deletes the ref too:
kept, the archive would still claim sessions that are back at work. It loses
nothing, because it runs only when the files hold every staged version. When git refuses to apply anything (files the setup
commands wrote would be overwritten), the ref stays and the call fails with
`WORKTREE_ARCHIVE_NOT_APPLIED`; the client then removes the checkout it made,
so a retry finds the branch free. After the snapshot is applied, each saved
submodule is put back, parents first: a submodule the new checkout has not fetched gets
a new repository with the recorded remotes. The saved commits are fetched from
the archive's copy, missing branches and tags are created, a branch behind the
archived tip is fast-forwarded, and one that moved past it keeps its place. A
ref that diverged, or the checked-out branch when it moved past the archived
commit, leaves the archived tip under `<name>-archived-<short sha>`. HEAD
returns to the recorded commit, on that branch when there was one, the
uncommitted files are applied, through `git stash apply --index` when the
snapshot has a staged parent and unstaged otherwise, and the stash entries are
stored again. A submodule that cannot be put back, or a missing copy, fails the call
with `WORKTREE_ARCHIVE_NOT_APPLIED` naming it, and the archive stays. The copy
is deleted after the ref, on restore and by `deleteWorktreeArchive` (which
deletes the ref and, with `deleteBranch`, the local branch unless a checkout
uses it again). A copy that cannot be deleted then, because another program
holds a file in it, is logged and left: the restore or delete already
happened.
Every failure before the ref is deleted carries `WORKTREE_ARCHIVE_NOT_APPLIED`
(or `WORKTREE_ARCHIVE_NOT_FOUND`), so these two are the answers that say the
archive is still there. A successful reply comes after the ref is gone, so a
client that never receives one must not treat the failure as a refusal.

#### Why the ref is the record

The repository is the only store: every client of it sees the same archives,
nothing can drift from git when branches are cleaned up by hand, and the ref
keeps the snapshot from `gc` until the archive is deleted. `git stash` was the
obvious alternative and was rejected: the stash stack is shared by every
worktree of the repository, so another session could pop or drop the entry.
Files git ignores (`node_modules`, `.env`) and nobody staged are not kept; the
project's setup commands bring them back on restore.

#### Why the staged changes are a second parent

One tree holds one version of each file, so a version that was staged and then
edited again, or staged and then deleted, needs a tree of its own. As a parent
of the snapshot it stays reachable from the same ref and goes with it, and the
commit has the layout `git stash` writes, so `git stash apply --index` puts
both sides back with git's own merge. It runs with `apply.whitespace=nowarn`:
the staged side goes back through `git apply --cached`, and the user's own
`apply.whitespace` would otherwise strip or refuse a staged line with trailing
spaces. Refusing to archive such a worktree was
the alternative, and it would block every partly staged file. An archive with
nothing staged keeps the single parent older archives have and the plain
cherry-pick: `cherry-pick -m 1` refuses a commit with one parent before git
2.21.

The files are recorded in a fresh index that a three-way `read-tree` from the
empty tree fills with the paths of HEAD and of the staged tree, so `git add -A`
updates every file either one tracks. A path both trees hold starts from the
staged side, so a submodule that is not checked out keeps its staged commit.
`git add -A` never runs in the copy of the index file, because it would trust
the copy's stat data and its skip-worktree and assume-unchanged bits. The copy
is newer than every file, so git skips the content check it makes for a file
written in the same second as the index, and an edit made right after a
`git add`, or to a skipped file, would be left out. Run snapshots read only
HEAD and the files, as the VS Code runtime's do, and never get the second
parent: agents read them with `git show`, and git's combined diff of a merge
leaves out every file that matches one of its parents.

#### Why the archive streams the snapshot tree

`git ls-tree -r -z` lists every file even when the snapshot has no submodules.
Buffering the listing can exceed the Git runner's output limit and send megabytes
of file names to the client in an error. The archive keeps only gitlink paths
and waits for the complete listing and a successful exit. A partial scan could
miss a submodule whose only copy of uncommitted work lives in the checkout.

#### Why submodule work goes to a separate bare repository

Submodule commits have no place in the project's history. Fetched into the
project's own object database under a ref, they would be reachable from
`--all`, so the history graph (`getLog` with `all`) and every `git log --all`
would fill with the submodule's commits, and they would stay on disk until a
`gc` after the archive is gone. Keeping them in the main checkout's
`.git/modules/<name>` was rejected too: that copy may not exist, belongs to
another checkout, and has no place for nested submodules. A bare repository
per archive holds only that archive's submodule work, is invisible to the
project's commands, and is deleted with the archive in one `rm`. The ref stays
the record: the archive's message lists what was saved, and restore fails when
the listed copy is missing instead of bringing the worktree back without it.
The archive itself never contacts a remote, so a submodule whose remote is
unreachable is archived like any other; restore depends on the remote only
through the normal checkout setup, which fetches submodules before restore
runs.

### Worktree topology change tracking
There is no filesystem watcher and no polling. The server notices worktree changes in two ways, and both scale with what users are doing rather than with the number of registered projects:
- Its own `createWorktree` and `removeWorktree` publish a change right after `git worktree add` / `git worktree remove` succeed (creation notifies before background population and setup scripts run).
- `GET /api/git/status` for a repository, `GET /api/git/worktrees` with a non-empty listing, and the batched reads `POST /api/git/projects` when it reads status and `POST /api/git/project-worktrees` (worktree list) with a non-empty listing call `observeWorktreeTopology` beside the response. `POST /api/git/projects` always answers the repository check and reads `status` and `root` (primary worktree root) only when the body's `fields` names them, because a status read costs half a dozen or more Git processes and most callers only ask whether a directory is a repository or where its primary root is. The client batches each field separately, so a repository check never waits on a status read. Each batch route reads up to 200 directories and isolates a per-directory failure so one project's error does not erase the others; they are the reads the startup burst uses instead of one request per project. Clients request status while they work in a repository, and a completed agent tool call already triggers a status refresh, so a worktree added by an agent or from a terminal is noticed on the next such request; nothing runs while the app is idle.

`feature-routes-runtime.js` forwards each change to connected control-event clients as `openchamber:worktree-changed` with `{ directories, at }`. A repository nobody sends status or listing requests for is not observed until the next ordinary listing. `git worktree move` rewrites files inside an entry without touching the `worktrees` directory and is not detected. Tracking state is bounded: 500 directory-to-repository entries, 200 repositories, 100 directories per repository, least recently used dropped first.

### Worktree creation from a GitHub pull request
The UI provisions `pr-<owner>` via `ensureRemoteName`/`ensureRemoteUrl`
(HTTPS clone URL preferred over SSH) and checks out
`remotes/pr-<owner>/<head>`. A missing head URL or unreachable fork fails with
a clear error before a worktree is kept. PR worktree requests also carry the
provider's exact head revision; validation and creation reject a local or
remote branch that does not resolve to that revision. A new local PR branch is
created from that immutable revision rather than the mutable remote-tracking ref,
and creation verifies the attached worktree HEAD before bootstrap, removing the
worktree and any branch created by that attempt on mismatch. A local branch of
the same name that an earlier, since removed worktree left behind is reused and
moved to the head (`git worktree add -B`) when it is not checked out elsewhere.
When it only trails the head nothing else happens; when it diverged, because the
head was force-pushed, its old tip is first kept in `<branch>-backup-<short sha>`
and the create result names it in `branchBackup`, which the UI shows in a toast.
A failed attempt puts a moved branch back on its old tip. The head transfer
fetches with a forced refspec, so a force-pushed head replaces the stale
remote-tracking ref instead of failing as non-fast-forward. Failed creation removes
a remote added by that attempt. An existing remote is reused only when its effective
fetch URL (`git remote get-url`) is the requested URL, or what Git's `insteadOf` rules make of it
(read through a remote given only as `-c remote.<probe>.url`, which contacts nobody); a different endpoint returns `CONTRIBUTOR_REMOTE_COLLISION`
and no `remote set-url` command runs. OpenChamber
serializes worktree remote provisioning per repository and remote name so concurrent
creation attempts cannot overwrite each other's rollback. If upstream fetch fails during
bootstrap, tracking is left unset rather than writing `branch.*.remote` /
`branch.*.merge` for a ref that was never fetched. Contributor-fork creation always leaves tracking unset.

#### Why the fork remote is part of the planned authority

Hydration validates the binding and the config revision read before creation,
and creation itself adds `pr-<owner>`, which moves that revision. So the binding
is read with the planned remote (`getRepositoryRemoteUrls`): Git lists the remotes with
`-c remote.<name>.url=<url>`, so `insteadOf`, `pushInsteadOf` and a configured push URL are
in the planned fingerprints exactly as they will be once the remote exists. The
alternative, accepting a config change found at hydration, would have to guess
which differences are the attempt's own. Any other remote change after planning still
refuses a transfer.

Fork creations that add a remote run one at a time per repository up to the point the
worktree is attached (`planned-remotes.ts`), and each records the exact step it made, from the
revision before to its planned one. A hydration refused as stale runs again only along
steps recorded after its own pin, each starting at exactly the revision it held, so two first-time forks at
once both finish while a remote anyone else adds breaks the chain and stays refused. Session-route and
session-move checkouts follow the same steps, so a fork created during their download does not fail them. Hydrating
one at a time was rejected: a create would wait for another checkout's whole download. A checkout that needs no transfer never fails on it:
`hydrateBoundCheckout` reports a stale parent source only when the
inspection finds something to fetch. Any transfer found later still validates the pinned authority.

#### Why a second create resumes a failed checkout

A failed setup keeps its worktree, because the person can repair it in place
(**Download again**) and may have put files there. Creating the worktree from the same
change request again resumes that checkout (`resumeFailedChangeRequestWorktree`)
when its recorded setup failed, nothing is running for it, its tracked files are in place, its HEAD is the requested head, and its
contributor provenance is this change request's (or absent for a same-repository
head). Anything else stays `Branch is already checked out`. A resume never populates, so edits survive; a checkout with no index is refused.
A same-repository head also needs a failure recorded before the setup commands (phase
`directory-created`, outcome known) and after this checkout's Git directory was made, so commands never run twice or in a
checkout that replaced the failed one. Fork checkouts are tied by provenance and run no setup commands. Before the record turns `git-ready` the
folder's OpenCode locations are evicted, as for any repair. Removing the failed
checkout was rejected: it would delete the repair path and the person's files.
Validation marks `branch_in_use` with `setupFailed` for such a checkout, so the
New worktree picker lets the change request be chosen again.

The agent tool's `session.create` with `pullRequest: <number>` makes the same
worktree without a client: `feature-routes-runtime.js` builds the change-request
source on the server (`source-control/change-request-worktree.js`) and hands it
to the same `worktree-creation.js` pipeline, so the remote, provenance, missing
upstream and Publish destination chooser are the dialog's. VS Code has no
contributor worktrees and no agent tool, so the parameter does not exist there;
a server without the pipeline answers 501 and never falls back to a plain
branch worktree.

Providers with service-only login, such as Codebase, fetch MR heads through the selected primary remote's existing transport using the ordinary network-operation planner and executor. This path accepts only same-repository heads, never requests an exported provider credential, and leaves the managed contributor-transfer path unchanged for providers offering token login. The provider revalidates the requested head after fetch; existing worktree creation verifies the exact revision before attaching the checkout. Hydration uses the primary remote URL that supplied the objects. Public operation snapshots retain the ordinary `fetch` schema.

The agent tool's `session.moveToWorktree` makes a plain branch worktree
through `createWorktree` for a session that already exists
(`../openchamber-sessions/worktree-move.js`): a new branch, or with
`existingBranch` an `existing`-mode checkout of a local or remote branch. It
checks every named carry path for uncommitted changes in the session's directory
before creating anything, rejecting unchanged or unresolvable paths with 400. It
then moves the uncommitted changes of the files the agent named over with
`stashPush` (`paths`, resolved against the session directory to absolute literal pathspecs),
`stashApply` by commit hash once, and then `stashDrop` by commit hash when that
drop is available; a refused or unconfirmed Drop is reported in `stashNotDropped`.
If the move fails after worktree creation, the mover keeps the worktree and
reports its path. See [Session invariants](../openchamber-sessions/DOCUMENTATION.md)
for the rollback rules.

### Commit and Remote Operations
- `commit(directory, message, options)`: Create a commit from the current index. An applied identity writes the repository's own `user.name` and `user.email`, and those decide. A repository on the System identity has none on purpose — it says no override applies — so the machine's own author answers, the way Git itself resolves it, and the panel names that author before the commit. With no author anywhere the commit is refused with the two ways to set one. `options.stageFiles` may be provided with `options.files` by older callers to stage only selected unstaged rows before committing, but the shared Git panel now stages/unstages explicitly before commit. With `stageFiles`, the other staged paths are set aside for the commit and put back after it (`index-snapshot.ts`): their index entries are read, they are set to their HEAD entries, and both lists go back to `git update-index` on stdin, so any number of paths stays under the argument limit. A path in neither the index nor HEAD, or one holding a NUL or a byte that is not UTF-8 (read back as U+FFFD), fails the commit before anything is written, as `git restore --staged` did for an unmatched pathspec: `update-index` would otherwise skip such a path silently and commit the file it should have set aside. Git matches every entry against every pathspec, so a listing narrowed by thousands of pathspecs costs their product (15,000 staged paths took seconds per command); past 64 paths the reads list the whole index or HEAD tree once and filter in the server.
- `removeRemote(directory, options)`: Remove a configured remote (except `origin`).
- `deleteRemoteBranch(directory, options)`: Delete a remote branch.

## Network operation architecture

`createNetworkOperations` is in the OpenChamber server runtime authoritative for Git network execution. The service owns planning, operation state, credential resolution, every Git transfer process, cancellation, redaction, and cleanup. Its HTTP lifecycle is:

- `POST /api/git/network-operations` validates an exact operation schema, rejects unknown fields, stores an immutable internal plan, and returns the immutable public plan with `201`.
- `POST /api/git/network-operations/:id/execute` accepts an empty body and starts or joins execution.
- `GET /api/git/network-operations/:id` returns the current snapshot.
- `POST /api/git/network-operations/:id/cancel` accepts an empty body and requests idempotent cancellation.

Public snapshots contain `operationId`, `runtimeIdentity`, transport verification and optional verified actor, the redacted target, completed steps, state, and a stable redacted terminal error when applicable. A manual checkout-hydration plan retains the established parent-source transport shape for client compatibility, but that field proves only the selected source authority and is not child-transfer attribution. The internal automatic checkout-hydration operation uses `null` for operation-level transport because its child transfers use independent auxiliary grants; callers receive its bounded hydration result rather than the operation snapshot. Hydration audit records ignore parent transport metadata and use only exact child grant references. URL display endpoints contain no userinfo, query, or fragment; strict SCP displays remain supported. Endpoint fingerprints still cover the normalized transport authority, including query and fragment data when present in repository configuration, without exposing that data. Raw endpoints, repository and temporary paths, credential IDs, and pinned SHAs stay in the process-local internal plan. The default registry holds at most 256 records, expires unstarted plans after 15 minutes, retains terminal records for one hour, and evicts only terminal records for capacity. Restarting the server drops that process-local registry, but `network-operation-storage.js` keeps a bounded durable copy of each public snapshot, without the optional verified actor, in `git-network-operations.json` under `OPENCHAMBER_DATA_DIR`. After a restart the same-ID read returns the persisted terminal snapshot; a `planned` record recovers as `cancelled`, a `running` record recovers as `outcome-unknown` with a restart message and never expires, and other terminal records expire after the configured durable retention window. A record naming an operation this build does not plan is kept rather than invalidating the file, with one warning per record and store instance, for as long as the record stays in the file, naming what could not be read; the warning prints only the operation, step and error-code names the parser validated as bounded names, never values from the target. Its snapshot envelope, lifecycle state and public-value bounds are still validated. Its completed steps and every terminal error code, including those of ordered sync results, may be bounded names instead of known ones; the ordered sync results themselves still have to be exactly `fetch`, `pull` and `push`. Its target is checked for opaque bounded content rather than for this build's shape rules, so no endpoint, absolute path, credential or process output rides in on a name it does not know. It resolves through the same restart rule and is never resumed. Claiming and updating stay strict, so this build writes no operation, step or error code it does not plan. The local VS Code extension never reads this file or the audit log: its webview sends Git and worktree requests through the extension host bridge (`bridge-git-runtime.ts`) to its own `gitService.ts`.

### Exact-ref transport authority

Push, fetch, pull, remote-branch deletion, and sync accept only full refs. Sources are `refs/heads/*` or `refs/tags/*` (and a change host's `refs/changes/*` for a single-ref fetch, see *Review refs on a change host*); push destinations are heads or tags, deletion destinations are heads, fetch destinations are remote refs, heads, or tags, and pull destinations are heads. Sync narrows its fetch destination to `refs/remotes/*`, names its checked-out pull destination, and requires that destination to equal the exact push source. Planning accepts authoritative HTTPS, `ssh://`, and strict SCP endpoints only, under the same endpoint rule as Clone. Plain HTTP passes in two cases. A loopback host (`localhost`, `127.0.0.0/8`, `::1`) passes when a registered provider allows loopback HTTP instances (Gitea's and Gerrit's local development sites). A private-network host (`../source-control/private-network-host.js`) passes only when the endpoint's exact origin, scheme, host and port, is one the user allowed: the planner's `listConfirmedHttpOrigins`, which the server wires to the provider registry's `confirmedHttpOrigins`, the plain-HTTP private-network instances a built-in provider has stored (an instance is stored only after the user's allowance, `../source-control/DOCUMENTATION.md`). The list is read when each plan is made, for every transport mode, so an unconfirmed private host stays refused for System transport too. A managed credential additionally reaches a plain-HTTP endpoint only when that origin is its own provider's instance (`endpointIsInstanceOrigin`): a loopback one of a provider that allows loopback HTTP, or a private-network one the provider's normalizer accepts; every caller then reads the stored account of that exact instance, which is the confirmation. Managed transport turns redirects off, so the token never follows one. The durable operation store accepts both kinds of endpoint by shape. The terminal credential helper (`repository-credential-runtime.js`) answers shell Git for a loopback endpoint under the same managed-credential rule and never for a private-network one, so managed transport is the only way that token reaches Git over plain HTTP; plain HTTP to any other host, a public one included, is refused everywhere. Anonymous transport stays HTTPS-only. A refused push's error leads with the remote's `! [remote rejected]` and `remote: error` lines, redacted, without the progress and hints around them. An `ssh://` endpoint may name its login user, and so may an HTTP(S) endpoint of a repository on System transport (*Why an HTTPS name passes only on System transport*); any other HTTP(S) userinfo, any password, and query or fragment data fail before plan registration or Git argv construction. A repository remote refused for userinfo on a non-SSH URL answers with its own public code, `REMOTE_URL_USERINFO`, so the client can tell the user to remove the name before `@`; the message never repeats the userinfo, which may be a token. Every other refused endpoint keeps the generic `INVALID_REQUEST` reason. The SSH user stays in the internal raw endpoint: display URLs and fingerprints drop it, and URL display endpoints with userinfo fail. Planning validates the repository ID, binding and config revisions, remote, redacted endpoint fingerprint and display URL, transport mode, and opaque credential reference against source-control authority before resolving refs. Execution repeats authority validation before any subprocess or credential resolution and again immediately before each transfer Git process starts. It also compares a server-internal transport revision derived from effective system, global, local, worktree, and included Git configuration. The revision covers credential helpers and URL-scoped credential settings, SSH commands, URL rewrites, HTTP settings, and remote proxies. Command-scope trace headers are left out (*Why the transport revision leaves trace headers out*). Values and origin paths never enter public plans or errors.

Push resolves and stores the source commit SHA while planning, rechecks it during both execution authority passes, and sends exactly `<pinned-sha>:<destination-ref>`. New-branch publication can request local upstream configuration; only after push success does the executor write the exact branch remote and merge ref, and a local configuration failure returns `partial`. An optional force lease is exactly `--force-with-lease=<destination-ref>:<expected-remote-sha>`. Remote deletion sends exactly `:<destination-ref>` and has the same uncertain-outcome rules as push. Fetch sends exactly `<source-ref>:<destination-ref>` with `--no-tags`. Pull pins the checked-out full HEAD ref and its commit SHA during planning, rechecks both before authentication, before fetch, and before merge, fetches to `refs/openchamber/network/<operationId>`, merges the fetched SHA with `--no-edit --no-verify`, then deletes the temporary ref. Remote names select authority; Git receives only the server-resolved raw endpoint.

Remote-branch deletion never deletes the remote's default branch. Right before the push, the executor asks the remote with `ls-remote --symref <endpoint> HEAD` through the same transport, and refuses with `INVALID_REQUEST` when HEAD names the destination. Some hosts refuse that deletion and some carry it out, so the check cannot be left to the remote. A worktree can end up on `main`, and deleting its branch would then delete main.

### Why the transport revision leaves trace headers out

The revision is compared between planning and execution, so it has to stay the same while the repository does. Some `git` wrappers add a W3C trace context header (`http.extraheader=traceparent: ...`) with a fresh ID to every invocation, through `-c` or `GIT_CONFIG_*`. Hashed as is, that value changes on every read and refuses every planned transfer with `REMOTE_CHANGED` although nothing changed. `git config --null --show-scope --show-origin` puts each record's scope, origin, and key with value in NUL-terminated fields, so the read replaces the header value with nothing in exactly the records whose scope is `command`, whose origin is `command line:` (both `-c` and `GIT_CONFIG_*` report it), whose key is `http.extraheader` or `http.<url>.extraheader`, and whose header name is `traceparent` or `tracestate`. The record itself stays in place with its key and header name: Git picks which extra headers to send by their URL scope and order, so adding, removing or moving even a trace entry can change the other headers and still moves the revision. A trace value only labels the request and moves no authority. Everything else stays in the revision, including command-scope values: a proxy, SSH command, credential helper, other extra header, or any setting a command-line include loads (Git reports those as scope `command` with a `file:` origin, trace headers included) still stops a planned transfer when it changes. Output that does not split into whole records is hashed unfiltered.

### Why the remote is asked and not `refs/remotes/<remote>/HEAD`

The local symref is written by clone and by fetch on recent git only, and it goes stale when the remote changes its default. A deletion that trusted it could take the real default branch. Worktree removal keeps the local branch on the local symref alone: it runs offline, and a deleted local branch can be fetched back.

### Why a space passes in an endpoint path

Azure DevOps puts the project and repository names in the URL path, and those names may contain spaces, which Git and the server accept as `%20`. The endpoint checks (planner, operation registry and storage, worktree bootstrap storage, checkout discovery, and the renderer's `gitApiHttp.ts`) decode the path and refuse control characters (U+0000–U+001F, U+007F), backslashes and dot segments, but not U+0020: Git runs without a shell and gets the URL as one argument, so a space cannot split it. Refusing it, the earlier rule, failed Fetch, Pull and Sync with "Git endpoint is invalid" for such a repository. The relaxation covers encoded spaces in URL-style paths only. The planner checks the URL as typed before parsing it, because `new URL()` encodes a literal space and drops tabs and newlines while Git receives the original string: a remote URL with a literal space or control character is refused, and the `%20` form is the one to use. Checkout discovery still refuses a literal space anywhere in a raw remote, and an SCP-style path (`user@host:path`) with a space, encoded or not, because Git does not percent-decode it. Discovery joins a relative submodule URL onto the parent's raw path, so every escape of the parent (`%20`, `%25`) reaches the child unchanged before the result is parsed again.

### Why an HTTPS name passes only on System transport

Git hands the name before `@` to the credential helper, which picks the stored credential by it. Azure DevOps puts the organization there for that reason, and a person with one token per organization cannot authenticate without it. On System transport the person's own Git and helpers authenticate, so the planner passes the URL as the repository has it: `https://org@host/path`, the name limited to the characters an SSH user may have. Refusing every HTTP(S) name, the earlier rule, made Pull and Sync unusable for such a repository and protected nothing: the URL already sits in the repository's config, display URLs and fingerprints drop the name, and Git's output is redacted before it reaches a client, so a token pasted there does not surface. Managed and anonymous transport keep the refusal: there OpenChamber supplies the credential or none, and a name in the URL would compete with it. A password is refused on every transport. Checkout hydration reads the same remote as the parent of submodules and LFS: discovery (`discovery-endpoint.js`, `ownRemote`) accepts the name on the repository's own remote and drops it, so a relative submodule URL and the derived LFS endpoint never inherit it and a child transfer on managed or anonymous transport stays name-free. A name on an endpoint the checkout's content names is still refused.

Sync is one server-owned execution under one deadline, extended only by the post-integration LFS hydration transfers described under *Why each submodule clone gets its own deadline*; the push continues under that extended deadline only when an LFS transfer ran. Its immutable plan has separate fetch and push remote targets, endpoint metadata, transport modes, credentials, source refs, and destination refs. Planning rejects a detached HEAD, a missing target, or a pull destination that differs from the push source. It never reads upstream configuration, chooses `origin`, or chooses the first remote. Execution fetches the exact fetch refspec, merges that fetched commit into the pinned checked-out branch, then resolves and pins the resulting local commit immediately before sending the exact push refspec. It revalidates fetch authority before fetch and push authority before push, so a successful local integration followed by stale or failed push authority remains visible rather than switching targets.

Managed HTTPS strips ambient AskPass, SSH, uppercase and lowercase proxy variables, Git/Curl trace destinations, TLS overrides, injected Git-config variables, and custom CA/client-certificate environment variables. It disables system Git config and points global Git config at the platform null file, or, when the person's own system or global config trusts directories with `safe.directory`, at a private file holding only those entries (`createTrustedDirectoriesConfig`, rewritten before every operation). Git reads `safe.directory` only from those files, so without the copy a repository Git does not consider the user's own (a WSL checkout opened from Windows, a container mount, a clone another account made) failed every managed transfer at "dubious ownership" while System Git worked. Before issuing a broker lease, it enumerates effective repository-local `http.*` and `credential.*` keys, including local includes, then revalidates repository authority. Command-local config clears every discovered auth-bearing key by its exact name, clears generic and exact-endpoint transport settings, disables hooks and redirects, enforces TLS verification, and installs the operation helper as the sole credential helper. Git's standard trust store remains available. The helper makes one `POST http://127.0.0.1:<ephemeral-port>/credential` request with `x-openchamber-git-nonce: <32-byte-base64url-nonce>` and `x-openchamber-git-operation: get`. The loopback broker permits one use before expiry and returns credentials only when the normalized protocol, host, port, and repository path match the lease. An LFS lease also answers for the endpoint's repository path, `/info/lfs` stripped, because git-lfs requests credentials for a repository URL rather than for the LFS endpoint. git-lfs asks about the Git remote's own URL when it shares the endpoint's scheme and host, so when hydration derived the endpoint from a selected HTTPS remote that lacks `.git`, the lease also answers for that remote's path without `.git`. A configured endpoint (`lfs.url`, `.lfsconfig`, `remote.<name>.lfsurl`) never gains that alias, and custom LFS endpoints without the `/info/lfs` suffix keep exact matching.

Managed SSH records live separately in mode-`0600` `git-ssh-credentials.json` under `OPENCHAMBER_DATA_DIR`. A record contains an ID, absolute private-key path, SHA-256 fingerprint, and optional `passphraseCredentialId`. Credential resolution realpaths the selected key, opens it with `O_NOFOLLOW`, copies bytes from that handle to the exclusive operation-owned `git-ssh-operation-keys/<operationId>.key`, sets mode `0600`, derives its public key, and verifies the stored fingerprint. Existing version-1 records remain readable, including operator-provisioned records outside the managed key directory. Git invokes `ssh-wrapper.js`; the key path stays in `OPENCHAMBER_GIT_SSH_KEY`. The wrapper uses `-F none`, `IdentityFile=none`, the one verified key, `IdentitiesOnly=yes`, `IdentityAgent=none`, and strict host-key checking. Batch mode is disabled only for a resolved passphrase; password and keyboard-interactive authentication remain disabled. It retains system known-hosts files but has no SSH config, agent, interactive prompt, or alternate-key fallback.

`ssh-passphrases.js` owns passphrase storage through OpenCode's credential API under integration ID `openchamber-git-ssh`. Each key names an exact credential ID; creation uses `activate: false` and never changes provider accounts. The managed key copy remains encrypted. Passphrases have OpenCode's credential storage protections; this does not promise encryption at rest. Verification and app transfers use an operation-owned AskPass helper with the secret in the child environment only. Helper files and argv contain no secret, transfer diagnostics redact it, and snapshot cleanup also removes the helper. A missing credential makes the key unavailable; an API failure fails the read. Failed imports before record commit remove both the owned key copy and the new credential.

### Why keep the encrypted key and a separate OpenCode credential

Account sync's `importCredential` compares the current record under the inventory lock and registers a verified key with its original ID. The importer prepares a private file and optional passphrase before registration, and cleans both up if registration fails. It leaves local key files in place when a synced registration is removed. `importProfile` checks the current profile under the identity lock, preserves its ID and local-only fields, and writes the portable fields through the normal atomic writer.

OpenCode already owns persistent credentials. Keeping a reference avoids a second plaintext secret store in OpenChamber and preserves the original encrypted key bytes. Saved passphrases apply only to app-managed Git actions. Terminal and agent-run Git commands use the repository's persistent `core.sshCommand`, which does not retrieve saved passphrases. An encrypted managed key therefore cannot authenticate through that terminal path.

### Why encrypted keys use native Windows OpenSSH

Native Windows OpenSSH starts AskPass through `CreateProcessW`, which cannot execute a `.cmd` file directly. Its command-line support lets an operation-owned `.ps1` run through PowerShell with `-WindowStyle Hidden`; the script reads the passphrase only from its environment and writes UTF-8. Encrypted-key verification and transfers both select `%SystemRoot%/System32/OpenSSH`, because Git for Windows' MSYS OpenSSH does not share that AskPass command-line contract. The Windows OpenSSH client must be installed. Unencrypted keys keep their existing PATH-based behavior.

`credentials.js` owns managed SSH inventory and onboarding through `GitAPI.managedSshCredentials` and `POST /api/git/managed-ssh-credentials`. Explicit `inventory` reads at most 256 store records under a ten-second verification budget. It verifies each actual private key through the same private snapshot verifier as execution, cleans the snapshot, and returns only an opaque credential reference, the safe `SSH` label, stored public fingerprint, and ready/unavailable capability. Missing keys, encrypted or unverifiable keys, and fingerprint mismatches have distinct safe reason codes; one unavailable key does not hide healthy records. Store, inspection infrastructure, deadline, and cleanup failures fail the request rather than returning authoritative empty inventory. Responses use `Cache-Control: no-store`.

Explicit `discover` inspects only immediate entries in the server-approved root, configured by server composition as the server user's `~/.ssh`. It reads at most 128 entries, never recurses, rejects the root and entries when they are symbolic links, and does not parse SSH config, certificates, public-key files, known-hosts files, environment paths, or agent state. Candidate files must be regular, at most 128 KiB, contain a private-key marker, and on POSIX grant no group or other permissions. The operation opens each source with `O_NOFOLLOW`, snapshots bytes from that handle, derives the public key from the actual private key using the optional supplied passphrase, and fingerprints that public key. Keys with missing or incorrect passphrases and permissive keys appear with a safe unavailable reason; unreadable likely filenames may appear without a fingerprint; other unreadable or non-key files are omitted. The public result contains only a safe basename label and, for ready candidates, a random opaque ID plus public fingerprint. It never contains a host path, passphrase, or key content.

Ready candidates live only in the server process and retain no passphrase. The registry holds at most 256 candidates, expires each after five minutes, and may evict the oldest candidate to remain bounded. Restarting the server, expiry, or eviction invalidates the ID. `import` accepts the opaque candidate ID, its exact expected fingerprint, literal `confirmed: true`, and an optional passphrase supplied again by the client. It reopens and re-realpaths the same immediate file, requires the original file identity and timestamps, snapshots and derives the fingerprint again, and rejects changed, expired, unavailable, or mismatched candidates without writing the store. Concurrent reuse of one candidate is rejected. The UI clears the passphrase and candidates after import or a runtime switch; editing it requires new discovery and confirmation.

A successful import exclusively copies the verified operation snapshot to a random operation-owned filename under mode-`0700` `OPENCHAMBER_DATA_DIR/git-ssh-private-keys`, sets the file to mode `0600`, and appends an opaque version-1 record through the store's cross-process file lock. The new record contains only the managed copy path, never the original host path. A failed pre-commit store append removes the owned copy; cleanup failure fails the request. If the atomic store replacement commits but lock cleanup fails, import retains the copy and passphrase credential so the committed record stays valid and fails the request for operator recovery. Import returns the verified resulting inventory and selected credential, but does not bind a provider, repository, remote, or author profile. Existing records remain compatible. Configure trusted known-hosts records separately; this flow does not alter known-host verification. Agent-only keys require explicit unverified System transport, and managed execution never falls back to it.

After credential resolution, managed HTTPS snapshots expose actor metadata as `{ kind: "provider", provider, instance, accountId, login? }`; `accountId` is the stable provider-user ID, never the opaque credential ID, and `login` is omitted when unavailable. Managed SSH exposes `{ kind: "ssh-key", fingerprint }`. System transport has no verified actor and reports `{ status: "unverified", reason: "system-credentials" }` because it inherits the server process's Git and SSH environment.

System push and remote-deletion planning need no separate acknowledgement: System Git is what a repository uses when nothing else was chosen, so the plan records the unverified transport and proceeds. A repository with no binding record plans every remote as a ready System grant against the store's tombstone revision (`binding-service.js` `validateGitTransportContext`), so an unconfigured repository pushes, pulls and fetches exactly as it did before bindings existed, and a later configuration invalidates a plan made against the unbound state.

The raw endpoint is an internal transport value. It never appears in public plans or results. Provider account bindings, Git transport credentials, and commit identities remain separate. In particular, `gitIdentityId` configures repository-local `user.name` and `user.email`; it is not a transport credential.

### Review refs on a change host

A host whose descriptor declares `capabilities.createVia: 'push'` (Gerrit) creates a change from a push to `refs/for/<branch>` and serves each revision at `refs/changes/NN/<change>/<revision>`. These refs open only on a remote that is the primary remote of a ready provider association with such a host: the binding service lists those providers in the transport authority (`primaryOf`), and `isChangeReviewRemote` checks it at planning and again before every transfer, so an association removed after planning stops the push with `REMOTE_CHANGED` before Git runs. Anywhere else the planner refuses with `400 INVALID_REQUEST`, because `refs/for/*` on another host would create an ordinary branch.

A push for review is `operation: 'push'` with `review: { target, topic?, wip?, private?, hashtags? }`; a `destinationRef`, when sent, must be exactly `refs/for/<target>`, and `forceWithLease`, `configureUpstream` and `destinationSelectionId` are refused. The source must be a branch. The target passes the exact-ref rule as `refs/for/<target>`, must not contain `%` or `,`, and must come back unchanged from `git check-ref-format --branch`. Topic and hashtags match `^[A-Za-z0-9._-]{1,128}$` (at most 16 hashtags, deduplicated), so they need no encoding. The server composes the refspec `<pinned-sha>:refs/for/<target>%topic=…,wip,private,t=…` and keeps it in the internal plan; the public target, the durable snapshot and the audit record carry only `destinationRef: refs/for/<target>`. A review push writes no remote-tracking ref and no upstream.

A single-ref fetch may take `refs/changes/NN/<change>/<revision>` as its source under the same gate, where `NN` is the change number's last two digits. Its destination follows the ordinary fetch rule.

A worktree made from such a change (`worktree-creation.js`) fetches its revision ref into `refs/remotes/<primary remote>/change-<number>` and checks it out on the local branch `change-<number>`, whatever branch name the caller asked for. The ref is accepted only from the same repository of a provider whose descriptor has `createVia: 'push'`; any other head that is not a branch is refused with `409 INVALID_REQUEST` before a transfer.

`POST /api/git/change-id` (the Change-Id preflight, `../source-control/change-id.js`) is a local commit rewrite: it moves the branch only by compare-and-swap from the caller's `expectedHead`, sends nothing over the network, and is not audited.

### Remote Fetch

Everyday Fetch uses `operation: 'fetch', fetchScope: 'remote'` with the selected remote, repository/binding/config revisions, endpoint metadata, and transport mode. It accepts no caller-supplied refs, refspecs, force flag, or command options. The shared helper selects this mode before checking current branch or upstream. Detached HEAD, unpublished branches, and remotes unrelated to tracking need no branch picker. A remote needs its own transport grant, not a provider account.

The runtime reads effective `remote.<selected-name>.fetch` values through a bounded, NUL-delimited local config query. It supports exactly one `refs/heads/*:refs/remotes/<selected-name>/*` mapping, optionally prefixed with `+`. Missing, empty, duplicate, negative, single-branch, tag, mirror, and custom-destination mappings fail explicitly. The public target records `fetchScope: 'remote'` and the resolved boolean `force`; the configured refspec stays internal. Planning pins the mapping. Execution rereads it before credentials and immediately before transfer alongside the existing endpoint, revision, and credential checks.

Remote Fetch sends the pinned mapping to the authoritative endpoint with `--atomic --no-tags --no-prune --no-prune-tags --no-recurse-submodules --refmap=`. It refreshes advertised heads into only the selected remote's tracking namespace, including new branches and configured forced updates. It does not prune deleted branches, auto-follow tags, recurse into submodules, integrate commits, or configure upstream. Atomicity covers ref updates; existing lifecycle errors, cancellation, cleanup, and terminal metadata remain in force. Menu rendering and branch listing start no transfer. Planning validates local state only; execution starts the remote transfer after the user selects Fetch.

Exact-ref Fetch, like Pull, passes `--no-recurse-submodules` on every transport. System transport keeps the person's Git configuration, where `fetch.recurseSubmodules` would otherwise fetch a populated submodule whose gitlink the fetched commit advances, with no authority check or audit record of its own. Child repositories are transferred by checkout hydration, which validates and audits each endpoint.

Exact-ref Fetch also accepts `fetchScope: 'ref'`. Existing callers that omit the field retain the shipped exact-ref schema and must provide both full refs. Pull, contributor transfers, and Sync retain their existing behavior. Remote Fetch audit targets add only the scope and resolved force boolean to the selected remote name and endpoint fingerprint; they contain no raw URL or configured refspec. Existing version-1 audit records remain readable.

### Pull integration

Pull and Sync replay the local branch onto the fetched commit with `git rebase --fork-point --onto <fetched> <tracking ref>`, the way `git pull --rebase` does: only the commits made since the remote copy was last seen (its fork point in the tracking ref's reflog) are replayed. A remote branch its host rewrote, such as GitHub rebasing a stacked branch after the layer below it merged, then lands without its old commits replayed on top of their rewritten selves. With no tracking ref the fetched commit itself is the base, as before.

#### Why the rebase reads line endings from the person's configuration and does not autostash

Before replaying, `git rebase` refuses a working tree with unstaged changes, and it decides that by comparing files with the index under its own configuration. The integration context reads no system file and, of the global one, only the copy of the person's `safe.directory` entries, so on Windows, where Git for Windows sets `core.autocrlf=true` system-wide, and in any repository with LFS files, a tree the person's Git and the panel call clean failed Sync with "cannot rebase: You have unstaged changes" (#5887). Autostash would hide that, and it would also stash and replay real edits the person has not committed, so the rebase keeps `--no-autostash` and gets the settings that decide the comparison instead. Those settings are data or a local hashing filter; credential helpers, proxies and URL rewrites stay out, and the rebase runs after the transfer's credential is revoked. Other custom clean filters stay off, since running an arbitrary configured program is what the context exists to prevent, so a repository that relies on one can still see this refusal.

### Clone

Clone is the one parent raw-endpoint input boundary because a new checkout has no repository binding. It accepts HTTPS URLs, SSH URLs, and SCP-style SSH endpoints only. It rejects other protocols, local paths, remote helpers, option-shaped values, control characters, URL query/fragment data, HTTP(S) userinfo other than a name on System transport, passwords, and unsafe path components. An HTTPS endpoint on a default instance, or on the instance of the selected credential or provider account, of a provider whose descriptor sets `appendDotGitToHttpsClone` (GitLab: `gitlab.com` and self-managed instances) gains a `.git` suffix when it lacks one: GitLab redirects the bare address, and managed and anonymous transfers never follow redirects. The plan, the transfer, and the `origin` written by the clone all use that address. Planning resolves one absolute destination and an operation-owned sibling temporary directory; both must be absent. Optional auxiliary grants contain only a kind, redacted endpoint metadata, transport mode, and endpoint-specific credential ID. They never contain the discovered raw endpoint.

Every clone intent chooses `transportMode` explicitly. System requires `unverifiedConfirmed: true`, and managed HTTPS requires an independently selected `credentialAccount` with provider, instance, and exact credential ID. The planner checks the account instance against the approved HTTPS endpoint, reads that exact valid persisted credential without active-account or CLI fallback, and constructs a host-owned `ocgit:v2` reference pinned to its immutable ID and revision. Reauthentication or replacement cannot retarget the plan or the binding created after checkout. Managed SSH requires a selected existing host `sshCredentialId`, validated against the managed inventory and an SSH endpoint before planning. It rejects provider accounts; HTTPS, anonymous and System requests reject SSH references. Execution derives the actual key fingerprint again. Parent `credentialId`, tokens, and key paths are not accepted from clients. Provider associations and author profiles never choose clone transport. Anonymous HTTPS clone selects only `transportMode: 'anonymous'`, with no account or System confirmation. The same exact-endpoint callback persists the chosen grant at revision 1, and binding failure retains the completed checkout as partial.

Git clones with `--no-checkout`, hooks disabled, and `GIT_LFS_SKIP_SMUDGE=1` into the temporary directory. The shared UI requires transport selection before planning and sends no operation on cancellation before planning. Closing during planning cancels the returned plan before execution; closing during execution requests cancellation of that operation ID. The older filesystem route remains an explicitly confirmed System compatibility adapter. A selected commit identity is validated before plan registration or spawn, then applied as repository-local `user.name` and `user.email` in that checkout. The host resolves a global author independently of managed transport's isolated Git configuration. The operation performs a filter-disabled forced checkout, attempts bounded submodule and LFS hydration, and then claims the absent destination with an exclusive `mkdir` and copies checkout entries with no-replace operations. Successful or unnecessary hydration returns success. Incomplete non-cancelled hydration publishes the checked-out repository as `partial` so setup can be repaired in place. This is not an atomic rename or atomic publication. Before each publication filesystem mutation it checks cancellation and the operation deadline, then waits for that mutation to settle and records any new ownership before returning a timeout or cancellation result. Directory ownership identifies a pathname by device and inode, plus creation time where the filesystem keeps a real one. The operation establishes that by changing each directory it creates on purpose, again up to four times while the change time has not moved yet, and checking that the reported creation time sits still; Node otherwise fills that field from the change time, which every clone moves as it writes its own checkout. Where creation time holds, a directory removed and recreated in place is detected even though Linux reuses the inode number. Where it does not, ownership falls back to device and inode rather than failing every clone. Cleanup mutations run after terminal intent and are also awaited to settlement.

After publication, `bindClonedRepository` resolves the new repository and compares both actual `origin` fetch and push endpoints with the captured approved endpoint, including fingerprints. Only an exact match permits a revision-zero CAS creating binding revision 1 with the selected System grant or exact managed credential reference. The binding also retains only auxiliary grants that matched an endpoint and kind actually discovered during this hydration attempt; unused client grants are discarded. Provider associations remain empty and local authorship stays separate. Persistence is awaited to settlement. Endpoint verification or binding persistence failure returns `partial` with `checked-out`, a redacted finish-setup message, and the completed destination retained. Later cleanup failure also returns partial when checkout is complete. The shared parser rejects partial clone results without `checked-out`; the dialog registers the retained project and opens Git setup with warning feedback, not clone success or full failure. Retry uses setup on that checkout, never another clone into its existing destination. Temporary cleanup still runs, and incomplete publication retains the operation-owned cleanup rules below.

Clone publication creates every directory, file, and symlink exclusively and records each node's identity and content metadata immediately. On failure, cleanup atomically renames the destination root into a fresh same-parent operation-private quarantine before inspection. It recursively deletes only the quarantined tree when the root, complete entry set, identities, and file or link contents match the operation's records. A changed or replacement tree is restored only by an atomic rename from quarantine. If the original path is occupied or rename fails, cleanup leaves the complete tree in quarantine and returns a redacted `UNKNOWN` cleanup failure. Temporary checkout cleanup uses the same rename-first rule and deletes only a quarantined root with the operation-owned identity. No recursive deletion targets the original destination or temporary pathname.

#### Why clone and repository identity share the birthtime probe

`directory-birthtime.js` owns the stability check used by clone ownership and saved repository IDs. Both must reject a positive birthtime that follows ctime, or normal Git writes look like a replaced directory. The probe uses exclusive temporary-directory creation and removes only that empty directory, so existing checkout entries cannot be overwritten or recursively deleted by the check. A probe that leaves ctime unchanged is inconclusive rather than failed: Linux moves ctime on a kernel clock tick, so a probe in the same tick as the last write shows no change. The check then probes again, up to four probes 10 ms apart, and gives up only if ctime still has not moved. Clone ownership falls back to device and inode when the probe fails or stays inconclusive. Source control permits that fallback only without an established identity record; an uncertain replacement must not regain an old credential grant.

### Why failed secret encoding retains earlier variants

URI encoding can reject an unpaired surrogate. Redaction keeps the raw secret
and every variant encoded before the failure, so a failed encoding cannot
prevent removal of the original secret.

### Why relative discovery URLs treat repositories as directories

Git's relative submodule URL rule resolves against the repository endpoint
itself, including its final path component. Filesystem-style parent resolution
would choose a different repository.

### Anonymous reads

`anonymous` is a distinct credential-free HTTPS read mode for fetch, pull, and clone. Push, remote-branch deletion, and a sync with an anonymous push target fail before plan registration or transfer. A sync may use an anonymous fetch target only with a separately authorized non-anonymous push target. Anonymous requests reject credential references and credential accounts. SSH is unsupported, including public-key or agent fallback.

Anonymous execution uses managed HTTPS environment and exact-key local HTTP sanitation, but never calls the credential resolver or starts a broker. It disables credential helpers, AskPass, cookies, delegation, automatic client certificates, redirects, recursive fetches, and non-HTTPS protocols. An isolated home and removal of `NETRC` prevent Curl from finding host credentials outside Git config. Managed HTTPS uses the same isolated home, so an ambient `~/.netrc` entry cannot authenticate as an account other than the selected one; managed SSH keeps the host home. TLS verification stays enabled in production. Repository URL rewrites return `RUNTIME_UNSUPPORTED` rather than redirecting the approved endpoint. On Git/Curl builds that reject an empty client-certificate reset, an existing local client-certificate setting can still make the read fail; there is no retry with ambient authentication.

Public transport is `{ mode: 'anonymous', verification: { status: 'anonymous' } }`, with no actor. Audit transport is `{ kind: 'anonymous' }` and has no provider account. Auxiliary endpoints still need independent exact grants, even on the same host. An exact anonymous auxiliary grant may fetch only an HTTPS submodule or LFS endpoint under the same credential-free environment isolation; it never starts the credential resolver or broker. Missing grants remain authorization-required. Explicit managed auxiliary grants cannot replace the parent's anonymous metadata.

The loopback HTTPS canary exercises real clone, fetch, pull and an authentication challenge with test-only self-signed TLS acceptance. It checks local included headers, cookies, helpers, AskPass, netrc, proxy and client-certificate isolation. These tests do not establish native Windows or packaged-runtime behavior.

### Checkout hydration

`submodule-checkout-clone.js` owns a new child clone from transport acquisition through exact gitlink checkout and cleanup. The operation executor keeps discovery, recursive traversal, and authority checks and supplies the audited transport operations.

The operation executor reads `.gitmodules` from the selected commit with `git config --blob --null` and pairs it with mode-`160000` entries from `git ls-tree`. An entry whose path has no gitlink at that commit is skipped. Relative URLs resolve against the exact parent fetch endpoint that produced the checkout. Worktree hydration carries that source from the fetch itself; it never infers one from provider bindings, upstream configuration, `origin`, or remote order. If no exact source can be proved, hydration returns `AUTHENTICATION_REQUIRED` before starting a child process. The executor never invokes `git submodule update`, recursive update, or repository-defined update commands. Children initialize sequentially with `clone --no-checkout --no-tags`, hooks and LFS smudge disabled, and a forced detached checkout of the exact gitlink. When the clone lacks the gitlink commit, because no branch contains it, the executor fetches that commit by ID before the checkout. Each child HEAD must equal that gitlink before success is recorded or recursion starts. Recursion, paths, modules, command output, pointer samples, and public results have hard limits.

A fresh child clone can borrow objects from the shared `<common>/modules/<name>` store or a reachable checkout of the same submodule path in another worktree. The server looks at the primary checkout and at most 16 linked-worktree records from the registry reader, within a 1-second lookup budget per child. It checks reachability before inspecting a sibling's submodule path. `--reference-if-able` lets Git ignore an unavailable reference, and `--dissociate` copies borrowed objects into the new clone before hydration can succeed. The child stays usable after the sibling is deleted or archived or the shared store prunes its objects.

Managed and anonymous HTTPS can use reference-assisted clones. An audited `ls-remote` supplies the branch tips Git can check for local completeness, and the `noop` negotiator sends no local `have` tips, including ancestors of the advertised tips. System Git and SSH use the ordinary clone. The probe and assisted clone share at most 30 seconds or half the remaining hydration time, whichever is shorter. The assisted clone writes to a private directory on the target filesystem. The server installs its `.git` only after Git succeeds; on a recoverable failure it waits for the process to close and removes the private directory before retrying with an ordinary clone, its own audit entry, and a fresh transport context. Cancellation and the child's own deadline still stop retries.

`checkout-hydration` is an existing-repository planned operation. Planning pins repository ID, binding and config revisions, exact parent remote and endpoint fingerprint, HEAD, and the bounded transfers found through local inspection. Existing exact submodule checkouts are inspected recursively but do not become transfer requirements. The server resolves each transfer-capable endpoint's auxiliary grant during planning and pins only grants that validate against the discovered raw endpoint; missing grants remain authorization failures and a grant added after planning cannot retarget the operation. A child checkout the run clones itself did not exist during planning, so the submodule and LFS endpoints read inside it cannot be pinned; execution checks each of them against the repository authority planning pinned, binding revision included, so a grant added after planning still cannot authorize one. Planning starts no network process. Execution repeats repository, inspection, and exact auxiliary-grant checks before transfer. Public plans and results contain only repository-relative paths and redacted endpoint metadata. Process-local operation recovery stores the operation ID, but restart reconciliation never executes or resumes hydration automatically.

Each submodule endpoint needs an auxiliary grant, its own exact record or the one it inherits from the parent remote ([Git transport authority](../source-control/DOCUMENTATION.md#git-transport-authority)). Cross-host children never receive the parent credential. The executor resolves every credential by the child endpoint's own opaque ID, checks the discovered endpoint against the grant before credential resolution and again before spawn, and redacts raw endpoints, paths, credentials, and process errors. One child failure does not erase completed siblings. Cancellation between children prevents later children from starting. Every existing component of a submodule checkout path must be a real directory; symbolic links fail before auxiliary authorization or transfer. After authorization, the executor checks the path components again and creates missing parent directories one level at a time before it creates the child checkout. Repair accepts an already-present child only when its HEAD exactly equals the committed gitlink, then inspects it recursively without another clone. A child directory created by the current failed transfer is quarantined and removed only when its filesystem identity still matches the operation's record.

LFS discovery combines effective attributes, bounded object batches, committed `.lfsconfig`, effective `lfs.url` and remote LFS URLs (Git configuration wins over `.lfsconfig`, and `lfs.url` over `remote.<name>.lfsurl`, as in Git LFS), and executable filter and transfer configuration. It streams gitlinks from the commit tree and stage-zero index entries for LFS object metadata, so their total output has no byte limit. It holds one incomplete record and one file batch at a time. A listing that is not valid UTF-8 or ends mid-record fails under the `invalid` status with `INVALID_REQUEST`. It queries attributes in batches of at most 1,024 paths and resolves the sizes of those entries' object IDs through `cat-file --batch-check`, then reads only pointer-sized blobs through `cat-file --batch`. A complete ordinary repository is not rejected merely for exceeding 256 or 1,024 files, LFS files included: every pointer-sized blob is validated, but the scan keeps at most 256 attribute records and 256 pointer samples as evidence, so memory does not grow with the number of LFS files. `discoverLfs` therefore returns `attributePaths` and `pointers` as bounded samples; hydration reads only whether LFS is needed. Query-output, record, and pointer-byte limits remain enforced. Submodule discovery limits keep `INVALID_REQUEST`. Incomplete or malformed discovery fails closed, never as `not-needed`. Custom transfer agents and non-canonical executable LFS filters fail before LFS execution. An HTTPS Git remote without an explicit LFS endpoint uses the remote with `.git` added when its path lacks it, then `/info/lfs`, the address Git LFS builds, for downloads and uploads alike. When LFS is needed, an SSH Git remote without an explicit LFS endpoint derives the same-host HTTPS endpoint Git LFS falls back to when the server does not answer `git-lfs-authenticate`: the SSH port is dropped, `.git` is added to a repository path that lacks it, and the result must still pass the HTTPS endpoint checks. When the SSH server names another HTTPS endpoint, hydration moves to it under a grant and an audit record of its own (*Why hydration asks the SSH server for LFS credentials itself and not through Git LFS*). The effective HTTPS LFS endpoint needs an auxiliary grant of its own under managed SSH, because the parent's SSH key is never lent to it. Hydration runs explicit `git lfs fetch <selected-parent-remote> HEAD` and `git lfs checkout` under registry process ownership. A required missing client returns `GIT_LFS_CLIENT_MISSING` with `client-missing` instead of a generic clone failure.

Local worktree hydration first inspects local content. Git-route and OpenChamber-session creation both use the server's one durable bootstrap store and always invoke this inspection, including for repositories without a source-control binding. Both pass the repository authority from the binding read, so an unbound repository resolves its checkout remote and submodule endpoints as System grants against the store's tombstone revision, the same way it pushes and fetches. A checkout needing neither submodule nor LFS transfer requires no parent remote; required hydration without an exact source persists path-specific authorization data rather than choosing `origin` or reporting setup ready. Its operation-private durable marker carries no fabricated repository or remote authority and cannot complete a retained-checkout repair blocker. Managed pull and sync integration use a credential-free local execution context with network protocols, lazy fetching, hooks, content filters, fsmonitor, autostash, and recursive submodule operations disabled. Two things come from the person's own Git configuration as their Git reads it in that repository: the line-ending settings (`core.autocrlf`, `core.eol`, `core.safecrlf`, `core.attributesFile`) and the LFS clean filter when it is the canonical `git-lfs clean -- %f`, no `lfs.extension.*` is configured (git-lfs would run an extension's program), and the repository's own configuration sets no `filter.lfs.process`, because any `process` value, an empty one included, keeps Git from running `clean`. Required post-integration hydration uses explicit grants; failure preserves the completed local update and skips sync publication.

Checkout discovery and publication preparation accept repeated effective Git filter entries only when each value is identical and canonical: `filter.lfs.clean=git-lfs clean -- %f`, `filter.lfs.smudge=git-lfs smudge -- %f`, `filter.lfs.process=git-lfs filter-process`, and `filter.lfs.required=true`. Conflicting values, all other duplicate effective keys, and duplicate committed `.lfsconfig` keys remain invalid.

#### Why each submodule clone gets its own deadline

The 5-minute network window bounds one transfer. Hydration runs one transfer per submodule clone and one per LFS fetch, sequentially, so the deadline extends to a full window at each submodule, at each checkout visit and LFS scan, and at each LFS fetch, instead of one deadline covering the whole tree. The submodule extension runs before the code knows whether that child needs a clone, so traversing already-present children extends it too; the local phases between transfers get the same treatment so a clone that finishes at the end of its window does not leave the checks after it no time. A shared deadline cancelled the last submodule of a 31-submodule checkout after the first 29 clones had succeeded, and every retry failed at the same 5 minutes (#8960). Scaling one deadline by the submodule count was rejected because the count is only known level by level as fresh children are inspected, and a cap on the scaled total brings the same failure back for a larger tree. Cloning children in parallel was rejected because it changes credential, audit and disk behaviour for every hydration to fix a bound that is simply attached to the wrong unit. A single hung transfer or local phase still times out inside its own window. Cancellation and an LFS timeout stop hydration before the next child starts, the same as a submodule timeout. Cleanup always runs after a transfer, and its failure is reported only when nothing interrupted hydration: replacing a timeout or cancellation with the cleanup error would let the next child start. A clone operation publishes its hydrated checkout under a full window of its own, and Sync continues to its push under the extended deadline only if hydration ran an LFS transfer; a renewed window for local scans alone stays inside hydration. Total hydration time grows linearly with the number of transfers. The worktree bootstrap absorbs that as a background pending state, and it offers the person no way to cancel a hydration that is running; that gap predates this change and remains.

#### Why LFS hydration checks the clean filter before fetching

`git lfs checkout` exits 0 without replacing pointers when the clean filter is absent. When the scan finds pointers, or cannot cover every file, checkout hydration checks for the filter before fetching and uses the existing missing-client repair path. Its failure keeps a safe endpoint so a retained clone can save the exact grant for repair. An endpoint outside the public limits cannot suppress the setup error.

#### Why only submodule URLs allow a trailing slash

Git accepts a single trailing slash in absolute HTTPS and SSH submodule URLs, so submodule discovery and resolution (the `trailingSlash` endpoint option, for the module URL and its parent remote) accept one. The check runs on the original URL before URL parsing can drop empty `?`/`#` delimiters, treat a backslash as a path separator, or resolve literal and encoded dot segments; only then is the slash removed from the pathname, so the endpoint and decoded path share one canonical form. Empty segments, multiple trailing slashes, delimiters, backslashes, and dot segments remain invalid. LFS endpoints and SCP paths keep the stricter rule: widening LFS endpoint policy is a separate decision. Git-relative resolution is unchanged; its join already skips empty segments, including the one after a trailing slash.

#### Why invalid submodule URLs retain their checkout path

The manifest parser attaches the already-validated module path to an unsafe URL error, and resolution attaches it only when the module's own URL fails; a parent endpoint failure stays the parent's. Hydration qualifies the path against the owning checkout and validates it with the operation registry's public checkout-path rule. The existing `submodules[].path` field then identifies the entry in live, saved-operation, and bootstrap results while fixed-message redaction removes unsafe URL and credential details. A manual hydration plan whose inspection fails this way still registers an operation, with no transfer, so Source Control can show the path. A nested manifest failure leaves its parent incomplete and adds a path-specific diagnostic only in the room real modules leave in the public-result bound, so a diagnostic never stops a sibling's transfer. Other failure messages and persisted schemas remain unchanged.

#### Why endpoints inside a freshly cloned child are checked during execution and not planned in a second pass

Planning reads `.gitmodules` and LFS configuration only from checkouts that exist, and a fresh worktree has no submodule checkouts yet. Refusing every endpoint planning did not pin made a submodule of a submodule, or LFS inside a submodule, fail on every fresh worktree (#6003). A second planned pass per nesting level would need the bootstrap and the client to plan again after each level. Execution validates the pinned repository authority and binding revision, then persists a separate bounded audit record for each newly discovered transfer before spawning it. A failed audit plan or start write prevents that transfer; completed siblings remain intact. The record contains the endpoint kind, fingerprint, and exact validated transport reference, and receives a compact terminal result. Authority is checked again after the audit writes. No client replanning is required.

An in-flight audit start write settles before cancellation or timeout closes the record, so a late write cannot leave it running after hydration stops.

#### Why an SSH Git remote derives its HTTPS LFS endpoint

Git LFS already reads an SSH checkout's objects from the same host over HTTPS; `git lfs pull` works in an SSH clone with no `lfs.url`. Refusing to derive that endpoint made worktree hydration fail with `INVALID_REQUEST` for an ordinary SSH clone, even though the person's own Git LFS could hydrate it. Discovery now builds the endpoint Git LFS falls back to when the server does not answer `git-lfs-authenticate`: same host, SSH port dropped, `.git` added when the repository path lacks it, and each decoded path segment encoded again before the URL parser sees it. The result goes through the same HTTPS checks as an explicit `lfs.url`, so plain HTTP, userinfo, query, fragment, and unsafe paths still fail. A remote-specific or committed LFS endpoint still wins, and an SSH checkout that needs no LFS transfer keeps the unresolved state. An SSH host alias has no HTTPS address of its own, so it works only when the SSH server names the endpoint; otherwise it needs an explicit `lfs.url`. Deriving the endpoint does not relax the executable checks: custom transfer agents and non-canonical filters still fail before any transfer.

#### Why hydration asks the SSH server for LFS credentials itself and not through Git LFS

With `lfs.url` set, Git LFS skips `git-lfs-authenticate`, so a System checkout whose only credential is an SSH key could not download LFS objects (#9016). Leaving `lfs.url` unset restores that login, but Git LFS then sends the batch request to whatever address the SSH server answers with, while the grant and the audit record name the derived endpoint. Hydration therefore runs `git-lfs-authenticate` itself (`lfs-ssh-authentication.ts`) with the person's own SSH program right before the fetch, inside the derived endpoint's audited transfer: for an endpoint found after planning, a failed audit write stops the SSH request too. `lfs.url` is always pinned to the endpoint the request goes to, and the issued headers apply to that endpoint's `objects/batch` address only, through the environment, so they reach neither the process arguments nor object storage.

The answer often names another endpoint: GitHub answers `https://lfs.github.com/<owner>/<repo>`, and Bitbucket Cloud has been reported to answer a path of IDs on `bitbucket.org`. GitLab answers the project's own HTTPS address, which is the derived one. A named endpoint goes through the same auxiliary grant check as any other, without `derivedFromRemote`. When that gives a System grant, which a System parent remote extends to every host, the fetch gets an audit record of its own naming that endpoint, and only then runs there with the headers. Nothing is sent to the derived endpoint in that case, and its own record, when it has one, ends without the `transferred` step. A failed audit write stops the fetch. Keeping every fetch at the derived endpoint was rejected because a private GitHub repository reached only by SSH key then never gets its files; a fixed list of host pairs was rejected because the grant check already decides which hosts a remote may reach, and a list would leave out GitHub Enterprise, Bitbucket and self-hosted servers.

The headers are dropped and the fetch goes to the derived endpoint without them when the named endpoint has no grant or a managed or anonymous one, when it is not a safe HTTPS address (plain HTTP included), and when the SSH answer failed or is unreadable. Public repositories and people whose credential helper serves the derived endpoint still work there; without such access the fetch fails and hydration reports it. Managed and anonymous grants and configured endpoints never contact the SSH server.

The command runs through a Git shell alias, so `GIT_SSH_COMMAND`, `core.sshCommand` and `GIT_SSH` apply in Git's own order and in Git's own shell on Windows. A submodule's address comes from the repository: a destination that SSH could read as an option, or a path with characters the remote shell interprets, skips the question.

#### Why an HTTPS remote's LFS endpoint gets `.git` added

Git LFS builds an HTTPS remote's endpoint by adding `.git` when the remote's path lacks it, then `/info/lfs`. GitHub answers the address without `.git` with 422 Unprocessable Entity, so a repository cloned from the URL in the browser bar failed every worktree setup and Sync once it used LFS (#7311). Downloads and uploads build the endpoint with one helper, so the two cannot drift apart again. An explicit LFS grant saved at the old `<remote>/info/lfs` address keeps serving the new one when discovery derived the endpoint from that remote (the checkout's own or a submodule's, never a configured endpoint) and the grant still holds: it is ready, and a managed credential still serves HTTPS. A saved grant that can't be carried over makes the new endpoint ask for a grant of its own (`GIT_AUXILIARY_AUTHORIZATION_REQUIRED`) instead of inheriting the parent remote's account, because silently swapping the account the person picked for LFS is worse than asking once. Saving a grant for the new endpoint in Settings replaces that record and deleting removes it, so a deleted choice never returns; for the checkout's own LFS endpoint Settings offers Delete for the carried-over record too. Without a saved grant the derived endpoint inherits its remote's grant as before. Configured and cross-host endpoints keep matching exactly.

#### Why `git lfs checkout` gets the clean filter on its command line

The checkout runs in the LFS download's transport. Every transport but System reads no system Git configuration and, of the global one, only `safe.directory`, while `git lfs install` puts the LFS filters in the global one. Without `filter.lfs.clean`, git-lfs takes itself for not installed: it prints "Git LFS is not installed", writes nothing and exits 0, so worktree setup reported ready with every LFS file still a pointer (#7723). Discovery reads the person's filter as their own Git sees it, and the checkout gets it with `-c filter.lfs.clean=git-lfs clean -- %f` when it is that canonical value. As in local integration, it is left out when an `lfs.extension.*` is configured, since git-lfs runs an extension's program while it cleans and smudges. Running the checkout in the person's own environment, like the other local hydration commands, was the alternative. It was rejected because the checkout has to read the objects from the storage the download wrote to, and a global `lfs.storage` would send it elsewhere. A person whose Git has no LFS filter gets the missing-client setup failure before any download (see the clean-filter check above), never a ready checkout of pointers.

#### Why a `.gitmodules` entry without a gitlink is skipped and not rejected

Git builds submodules from the gitlinks in the tree, so `git submodule` ignores an entry whose path has no gitlink. Replacing a submodule with its own files through `git rm --cached` leaves such an entry behind, and rejecting it failed every worktree setup, Pull, and Sync in that repository with `INVALID_REQUEST` (#7148). The parser looks up the gitlink first and skips an entry without one before any of its values are checked, because nothing reads that entry. An entry with a gitlink keeps every check, and a gitlink without an entry still fails, because there is no URL to clone it from.

#### Why a gitlink commit no branch contains is fetched by ID and not by cloning tags

The child clone brings branches only. A project can pin a submodule to a commit that only a tag contains, or to one that no ref contains and the host still serves by ID. Either one failed every worktree setup in that repository (#7310). Cloning tags would cover only the first. The executor fetches the missing commit by ID, as `git submodule update` does when its clone lacks the commit, which covers both and transfers only what that commit needs. The fetch takes a credential lease of its own after the clone's is revoked, because the broker serves a managed credential to one Git process. It is a separate network transfer, so it gets its own auxiliary audit record before it starts, even for a submodule planning already knew; a failed audit write stops it. Its transport context reads the effective config of the child checkout it runs in, while the grant checks stay tied to the original repository and endpoint, and it runs with `--no-recurse-submodules` on every transport.

### Managed LFS publication

Before managed Git ref publication, the executor scans objects reachable from the pinned source commit, including historical pointers but excluding unrelated refs. When that scan exceeds its limits, it leaves out history under the branch and tag tips the exact push endpoint lists right then, and scans again. Required LFS objects upload through `git lfs push --object-id openchamber-lfs <selected-oids>` in an operation-private bare repository. The HTTPS LFS endpoint is resolved independently from pinned committed configuration, effective LFS settings, and the exact selected Git push endpoint. It needs its own ready managed auxiliary grant and credential; an SSH parent key is never reused for HTTPS LFS.

Source, configuration, and grant authority are revalidated before upload. Missing client or grant blocks Git ref transfer. Once the scan finds pointers, a `url.*` rewrite in the repository fails the push with `RUNTIME_UNSUPPORTED` before the LFS credential, audit record, private directory or upload. The ref push refuses such a rewrite too, but only after the upload, which runs in a repository of its own and never reads it. The check reads the repository configuration in the environment the ref push uses. Cancellation and timeout retain the existing operation deadline, process ownership, credential cleanup, and private-directory cleanup. Parent Git credentials are acquired after LFS preparation to avoid expiring their lease during a long upload. LFS upload success followed by Git push failure is not operation success and reports the already-uploaded objects. Sync retains completed integration as a partial result when publication preparation fails.

The upload path supports managed HTTPS Git and SSH Git with a separately configured HTTPS LFS endpoint. Pure SSH LFS, System auxiliary upload, and anonymous LFS are unsupported. Live git-lfs authentication and server-returned upload URL/redirect behavior require the real-client integration fixture; fake child responses do not establish those guarantees.

Public hydration results contain one bounded record per discovered submodule and repository LFS scope. Statuses are `succeeded`, `authorization-required`, `invalid`, `client-missing`, `failed`, `cancelled`, or `not-needed`. Records contain only repository-relative paths, redacted endpoint metadata, and stable errors. Successful auxiliary credential resolution and child transfer advance the same durable operation steps as other network operations; a checkout that needs no transfer records neither `authenticated` nor `transferred`. A non-cancelled clone hydration failure publishes and binds the checked-out repository as `partial`; repair never reclones it. Worktree bootstrap receives hydration through an injected operation-owned callback, so `service.js` starts no hydration network process. It advances to `git-ready` only after hydration succeeds and retains the stable top-level error code plus bounded hydration result on failure. A later successful `checkout-hydration` operation atomically updates only a retained hydration-owned failure to `ready`/`setup-ready`; unrelated bootstrap failures remain unchanged.

#### Why the publication scan leaves out history the push remote already has

The scan listed every object the source commit reaches. Past its limits, 16 MiB of object IDs or 256 LFS objects, a push of one commit failed in any repository with a long enough history, with Git LFS or without (#8003). A scan within the limits still covers the whole history, so a push that fits needs no extra network request. Past the limits, `lfs-publication-scan.ts` runs `ls-remote --heads --tags` against the plan's exact push endpoint, through the same managed transport and under the push operation's own audit record, and scans again with the listed tips that exist locally excluded through `rev-list --stdin`. Local remote-tracking refs are never evidence: they may come from a separate fetch URL, from the remote's earlier URL, or name a branch the server has deleted since. When the listing fails, lists nothing usable, or the second scan still exceeds a limit, publication fails before any LFS upload or ref transfer. A first push to an empty remote therefore still fails past the limits. Like Git LFS's own pre-push scan, the exclusion assumes the LFS objects under commits the Git server already has were uploaded with them.

### Results and cancellation

Operation states are `planned`, `running`, `succeeded`, `partial`, `conflicted`, `failed`, `cancelled`, and `outcome-unknown`. Completed steps may include `validated`, `authenticated`, `transferred`, `updated-local-repository`, `checked-out`, and `cleaned-up`. Every terminal sync snapshot also returns ordered `fetch`, `pull`, and `push` step results. Each step is exactly `succeeded`, `skipped`, `conflicted`, `failed`, or `cancelled`; failed or interrupted steps include a redacted structured error, and unstarted downstream steps are `skipped`. Fetch success followed by push failure is `partial`. A pull conflict is `conflicted` and skips push. Cancellation between steps marks the next step `cancelled` and skips later work. If cancellation interrupts a spawned push, the push step is `cancelled` while the operation is `outcome-unknown`, because remote acceptance cannot be proved.

Planning and execution each use one absolute five-minute deadline by default; the deadline does not reset between authority, credential, filesystem, fetch, and integration phases or between child processes. The legacy `cloneRepository` adapter starts one deadline before identity validation and carries it through planning and execution. Duplicate execute requests join the first process-local promise and its deadline.

Cancellation before execution becomes terminal without spawning. Cancellation and timeout terminate every attached process tree, with forced escalation after one second by default. Fetch and clone interruption return `cancelled` with `CANCELLED` or `TIMEOUT`. Once push transfer starts, interruption returns `outcome-unknown` because the remote may have accepted the update. Pull interruption during merge returns `conflicted` when `MERGE_HEAD` remains, otherwise `outcome-unknown` because the local result cannot be proved. Terminal cancellation returns the existing snapshot.

A broker lease's nonce reaches the helper only through the `OPENCHAMBER_GIT_CREDENTIAL_NONCE` environment variable the lease returns in `env` (the operation merges it into the Git process environment); the helper command line carries the loopback URL only, because argv is readable by other local users.

The service revokes broker leases and managed credential snapshots on terminal paths. A successful operation becomes `failed` if required credential or temporary-ref cleanup fails. Pull temporary-ref deletion gets a fresh bounded five-second cleanup deadline, even when the operation deadline expired or cancellation was requested; no other Git command bypasses cancellation.

### Audit trail

The web server writes one logical source-control audit record for each Git network operation and approved checkout-action execution through `source-control-audit.json`, separate from the process-local operation registry and provider mutation replay storage. The service registers an operation in memory, persists its audit record before returning the plan, and cancels the unexposed operation if audit persistence fails. An operation-ID collision fails before audit planning and does not alter the existing audit record. Execution marks the record running and writes the compact terminal result after the registry settles; duplicate execute calls join one audited execution. Cancelling an unstarted plan records cancellation without spawning.

Git audit targets copy only operation names, remote names, endpoint fingerprints, full refs, and clone destination display metadata from the immutable public plan. Checkout hydration instead records a bounded kind-plus-endpoint-fingerprint target for each discovered transfer-capable requirement and no parent remote. Its transport reference contains only the matching server-validated auxiliary grants, one exact managed credential reference, System marker, or anonymous marker per kind and endpoint. Missing grants have no transport entry, and hydration that needs no transfer records `null` transport. Every transfer found inside a child the run cloned gets its own audit record before the network process starts, including nested submodules and nested LFS. These records use the existing audit schema, retention and count bounds, with one auxiliary target and transport entry each. Hydration never attributes the parent credential or a single provider account to its independent child transfers. Audit records omit endpoint display URLs as well as internal directories, repository-relative hydration paths, temporary paths, pinned SHAs, process output, hydration payloads, and error messages. A managed single-path operation stores its exact opaque `credentialId`; a system operation stores `system-credentials`. Sync stores separate fetch and push entries so mixed transport and distinct managed credentials remain visible. The schema permits credential reference strings only, never resolved usernames, passwords, tokens, SSH key paths, or other credential payloads. Managed HTTPS operations derive provider account identity from the separately encoded provider-user ID only when the strict reference parser proves it. They never publish the opaque credential ID as provider identity; legacy v2 references without provider-user attribution, SSH, unresolved, differing sync authority, and checkout hydration record `null`. Approved local checkout actions use `local-checkout-actions`, register through the audited path, and contain no remote. Runtime and repository identity come from the immutable plan, and clone uses a `null` repository ID because no repository exists during planning. Current managed entrypoints always record `user` as initiator and `openchamber-server-git` as executor.

### Legacy route gate

`POST /api/git/push`, `POST /api/git/pull`, `POST /api/git/fetch`, and `DELETE /api/git/remote-branches` are fail-closed compatibility routes. They always return `409 GIT_NETWORK_OPERATION_REQUIRED`; a missing binding or tombstone never restores ambient System Git execution. First-party network actions use the planned operation API.

Contributor-fork provenance is stored under `OPENCHAMBER_DATA_DIR`, keyed by the common-repository identity plus the linked worktree Git-directory filesystem identity. The strict bounded store uses atomic mode-`0600` writes and compare-and-swap revisions; malformed, insecure, or unreadable state fails closed. A worktree of an unbound repository records binding revision 0, the revision its change request was read under. Creation persists provenance before reporting success and removes the attached worktree if that write fails. Worktree listing reads one bounded authoritative store snapshot instead of reparsing the store once per worktree. Only a contributor-fork record can mark a listed worktree, so a store without one answers the whole listing as no provenance without running Git; otherwise the listing resolves the listed identities at most four at a time, because each identity read starts several Git processes, and does so after releasing the store lock, so a long listing does not hold off a write from another process (#6084). A marking record names its worktree's Git directory, so the listing skips the identity read of a listed worktree whose own `.git` entry, a directory or a regular `gitdir:` file, names a different directory; every other listed worktree, including one whose `.git` entry cannot be read that way, still has its identity read, and that read decides the match. A `.git` file above Git's own 1 MiB limit, or one that grows past the size just checked, counts as unreadable, so the listing never holds more of it in memory than that limit. A record written before `gitDirectory` existed names none, and then the listing reads every listed identity. A record is keyed by the repository and worktree identity alone, so provenance lookups take the ID-only resolver (`resolveRepositoryId`): one `rev-parse` per directory, with no remote or transport-configuration reads. Binding reads such as `GET /api/source-control/binding` still resolve the full repository identity, because they compare its remotes and revisions. Public worktree reads expose only `{ kind, revision, trust, push }`, never paths, source SHAs, or raw endpoints.

Legacy push, pull, fetch, and remote-branch deletion reject contributor worktrees before Git execution. System-credential contributor transfer is also rejected by managed planning. Same-repository GitHub Enterprise Server PRs use the ordinary fetch plan when the primary remote names the validated head repository on the connected host. Owner and repository names compare case-insensitively, as GitHub treats them, both when the source resolver classifies the head and when worktree creation matches the remote. A username-only HTTPS remote matches under System Git, which accepts it for its credential helper; an embedded password never does. The plan uses the remote’s configured transport, and worktree creation still checks the fetched commit against the PR head SHA. A GitHub Enterprise Cloud PR, same-repository or fork, transfers its head the way a github.com PR does: through the managed HTTPS credential of the account bound for that tenant, pinned to the tenant's own origin. Contributor publish entrypoints first ask the server whether the worktree has contributor provenance. A contributor that is behind runs an exact managed pull against its tracked source, then opens the destination chooser and creates the push selection from the post-merge state; a push-only contributor opens the chooser immediately. Push requires a one-use, 15-minute server-issued destination selection that pins linked-worktree/provenance identity, repository/binding/config revisions, current source SHA, remote endpoint fingerprint, and destination ref. Every current managed remote is eligible, including the contributor fork itself when its push endpoint has an exact managed binding. The server classifies candidates as contributor fork, own fork, bound repository, or other only from provenance, provider binding, and exact account authority; remote names alone do not establish ownership.

### Runtime parity

Existing repositories configure parent and auxiliary transport in the Git panel through `GitAPI.configureTransportBinding` and `GitAPI.configureAuxiliaryBinding`. The source-control binding service owns their exact repository/revision/fingerprint validation and narrow record updates, documented in [Repository binding routes](../source-control/DOCUMENTATION.md#repository-binding-routes). Explicit System setup, anonymous HTTPS, selected-account managed HTTPS, and selected-existing-key managed SSH use the server in web, Electron, hosted mobile, and Capacitor mobile. Setup performs no transfer and never derives a credential grant from provider selection. The managed SSH inventory also provides a source-control read projection that verifies the exact key record and returns only its public fingerprint, never its record ID or private path. These server-backed runtimes expose explicit inventory, bounded host discovery, and confirmed import; none run automatically. VS Code omits this capability entirely: its webview projects repository remotes as a ready System-transport binding and offers no transport configuration.

Web, Electron, hosted mobile, and Capacitor mobile use the connected OpenChamber server and its runtime identity. The identity is `{ id: "server_<uuid>", platform: "web" | "desktop" }`; clients do not choose it, and the durable store accepts no other platform. Electron does not start a renderer-owned Git process. System credentials belong to the connected server host, which may differ from the client device.

VS Code runs existing-repository network operations as plain Git commands on the extension host with the user's own Git credentials. The webview maps the shared operation lifecycle onto the standard `api:git/push`, `api:git/pull`, `api:git/fetch` and `api:git/remote-branches` bridge messages and keeps operation snapshots in webview memory; nothing is audited or persisted. Managed transport, contributor destination selection, clone, checkout hydration, and auxiliary grant configuration are unsupported there. See `packages/vscode/src/DOCUMENTATION.md`.

### Log Operations
- `getLog(directory, options)`: Get commit history with stats (supports maxCount, from, to, file filters). A `file` history follows the file across renames, and so do its stats. With `from`, it lists `from..to`: only the commits `to` adds, matching the VS Code runtime. A missing target revision reports `revision_not_found`; `/api/git/log` returns it as HTTP 404 without logging a server failure. When `HEAD` has no commit yet, a `to` that names `HEAD`'s symbolic ref (`refs/heads/<branch>`, `<branch>`, or `HEAD`) answers `{ all: [], latest: null, total: 0 }` instead. That check runs only after Git fails to resolve `to`, so a tag with the unborn branch's short name still returns the tag's history.
- `getCommitFiles(directory, commitHash)`: Get file changes for a specific commit relative to its first parent, or the empty tree for a root commit. NUL-delimited paths preserve whitespace; renamed files return their destination in `path` and source in `previousPath`.
- `getCommitDiff(directory, { hash, path, previousPath, contextLines })`: Get the same commit's patch, with optional file filtering and context depth. `previousPath` keeps a rename's old and new paths in the per-file patch. Reads committed objects only, never the working tree. Exposed as `GET /api/git/commit-diff`; an unavailable hash fails rather than returning an empty diff.
- `getCommitFileDiff(directory, hash, filePath, isBinary)`: Get before/after content for a specific file in a commit. Returns `{ original, modified, isBinary }`. Runs `git show <hash>^:<path>` and `git show <hash>:<path>` in parallel; returns empty strings on failure (added/deleted/root-commit edge cases). With `isBinary`, an image or office document comes back as two `data:` URLs instead of `isBinary`, so Changes shows its two versions; the image carries its own media type.

### Merge and Rebase Operations
- `rebase(directory, options)`: Start a rebase onto a target branch.
- `abortRebase(directory)`: Abort an in-progress rebase.
- `continueRebase(directory)`: Continue a rebase after conflict resolution.
- `merge(directory, options)`: Merge a branch into current branch.
- `abortMerge(directory)`: Abort an in-progress merge.
- `continueMerge(directory)`: Continue a merge after conflict resolution.
- `getConflictDetails(directory)`: Get detailed conflict information including operation type, unmerged files, and diff.

### Stash Operations
- `listStashes(directory)`: List stash entries with ref, message, relative time, and hash.
- `listStashesWithActions(directory)`: List stash entries plus `hashActions`, whether Drop and Pop by hash are available (`multiple-stashes`, `git-too-old` with the version, or `git-version-unknown` otherwise); the Git view uses it for the reason shown beside the disabled actions.
- `countStashFiles(directory, refs)`: Batch-count tracked and untracked files for stash refs with bounded concurrency.
  `stash show --include-untracked --name-only` includes the third parent's files
  in the same Git process per ref; the VS Code runtime uses the same command.
- `stashPush(directory, options)`: Stash changes, always including untracked files, with optional message.
- `stashApply(directory, options)`: Apply a stash by ref without removing it; available for every stash, including when several are listed or Git is older than 2.33.1.
- `stashPop(directory, options)`: Requires a full commit hash. Under the checked transaction below, apply the single listed stash once and commit its deletion. A deletion failure after a successful apply marks the error `applied: true`.
- `stashDrop(directory, options)`: Requires a full commit hash. Delete through the checked transaction below or refuse without changing the list.

#### Why the Stashes dialog names a stash by commit hash and not by `stash@{N}`

All worktrees of a repository share one stash list, and `stash@{N}` is a position
git resolves when the command runs. A stash pushed from another worktree while
the dialog is open takes position 0, so Drop and Pop by position hit it (#7942).
Drop and Pop reject missing and positional refs with 400. Apply accepts a
position or full hash, and an omitted Apply ref defaults to `stash@{0}`.
`listStashes` reads the message as
the last field, so a separator inside it cannot shift the ref or hash, and the
dialog disables every action of a row without a full hash. The VS Code bridge
shares these stash operations.

#### Why Drop and Pop by hash require one stash and a checked Git transaction

`git stash apply <hash>` never mutates the stash list and works for any listed
stash, so Apply is always available and simply restores the changes; it keeps
the entry. Drop and Pop mutate `refs/stash`, and `git stash drop` accepts only a
position. A hash-to-position lookup followed by `git stash drop` can remove a
different entry when another worktree pushes or drops between the lookup and the
command. `stashDrop` and `stashPop` therefore never convert a hash into a
position and never write under `.git` directly. A hash Drop or Pop is available
only when exactly one stash is listed and Git is 2.33.1 or later, read through
the same `startGit` wrapper as the transaction. Older or unreadable Git and
several listed entries refuse before applying or changing anything, with a
message naming the reason; `listStashesWithActions` gives the UI the same facts
so Pop and Drop are disabled with a visible reason while Apply remains usable.

When the single-stash rule holds, Drop and Pop run `git update-ref --stdin` with
`start`, `delete refs/stash <hash>` and `prepare`. Git 2.33.1 and later report
`prepare: ok` only after the ref lock is held, so the drop re-reads the stash
list under that lock, requires exactly one entry with the same hash and label,
and then commits; a changed list, a different label, an unreadable list, a
refusing hook, a failed prepare or a timeout aborts and leaves every stash
listed. The deletion removes the ref and its reflog through Git's own
transaction, with no temporary files or direct reflog edits. Pop applies once
after the locked recheck, so concurrent Pops cannot both apply before deletion.
An apply error aborts deletion and keeps the stash. Drop and Pop wait for Git's
commit acknowledgement because a committed hook can still run after the ref
has been deleted. A missing acknowledgement leaves the outcome unconfirmed;
after a successful Apply, Pop marks that error `applied: true`. Update branch
and session moves apply by hash separately from Drop so they can restore
changes even when safe deletion is unavailable.

#### Why a refused drop names the remaining stash instead of forcing it

With several stashes or an older Git, the safe state is to leave the entry
listed rather than guess a position or rewrite the shared stack. The Stashes
dialog keeps Apply enabled and disables Drop and Pop with the reason; a move
succeeds with the changes already applied and reports the stash it kept, and a
failed move restores the changes and names the stash that remains. The person
can still remove a listed stash through Git once one entry is left or after
updating Git, or recover any commit with Git's own tools.

## Git from any shell

Planned operations own every transfer OpenChamber starts, and they run with a
scrubbed environment so no ambient credential can reach them. A `git push`
typed in a terminal or in the agent's shell is a different process: it reads
the repository's own configuration and the machine's credential helpers. A
repository given an identity with an account therefore names OpenChamber in
its own `.git/config`, so that push acts as the same account from anywhere.

- `configureRepositoryTransport(directory, { credentialHelper, sshCommand })`
  in `service.js` writes and removes what OpenChamber names there: an empty
  `credential.helper` (Git's way of saying the entries before it do not apply
  to this repository) followed by the launcher for an account grant, and
  `core.sshCommand` naming `ssh-wrapper.js` with the key for a managed-key
  grant. With the helper it also turns on `credential.useHttpPath` (unless
  the person set that key; the `openchamber.credentialUseHttpPath` marker
  records ownership) so Git sends the repository path. It removes only its
  own entries: the helper and the empty reset directly before it; a helper or
  empty reset the person configured stays. `source-control/routes.js` calls it after every transport grant
  change, so choosing the System identity removes both.
- `repository-credential-runtime.js` answers Git. On every server start it
  writes `bin/git-credential-openchamber` (a launcher pinning this executable,
  which tells Electron to run as Node) and `git-credential-endpoint.json`
  (the callback URL and a fresh secret, mode `0600`) under
  `OPENCHAMBER_DATA_DIR`, so a repository configured against an earlier start
  keeps working. `POST /api/git/repository-credential` takes the helper's
  working directory and Git's query and answers only for that repository's own
  binding, selecting the grant by host and repository path (a git-lfs sub-path
  counts as its repository): a managed HTTPS grant resolves to a credential
  for this one request, a System grant or an endpoint no grant names is handed
  back to the machine, and a managed grant that is not ready (account
  disconnected, remote changed) or whose credential is gone answers nothing,
  so a shell push never silently falls to another account. A query without a
  path (a repository configured before path matching) is answered only when
  every grant on the host agrees.
- `repository-credential-helper.js` is what Git runs. When the server says
  System, or when the server is not running at all, it asks the person's own
  credential chain by running `git credential fill` from outside the
  repository, so the local entries that name it are not consulted. A closed
  app never blocks a push; it only means the machine's own account answers.

The route is exempt from the UI session guard because it carries the secret
from the endpoint file and refuses any peer that is not this machine
(`agent-tool/callback-address.js`: loopback, or the bound address when the
listener is bound to one concrete address). The helper has no UI session and
cannot obtain one, so the guard would make a repository's account silently
unusable wherever a UI password is set, which Docker requires.

Anyone who can run Git in the repository under the same user gets that
account's credential, exactly as with `gh auth setup-git` or a credential
manager. The agent's shell is one such place, which is the point: the agent
pushes as the identity the repository was given, without a tool of its own.
OpenChamber offers no managed transfer actions to the agent and does not
intercept its shell; `gh` and `glab` are its own to run when they are
installed.

## Managed credential for a remote without a binding

`remote-credential.ts` serves Git runs OpenChamber starts outside planned
operations on a URL no repository binding names yet: a satellite's clone and
fetch (`../nodes/satellites-git.ts`) and an extension install with a selected
identity (`../guests/clone.ts`). `proposeRemoteIdentity` picks the identity the
clone dialog proposes for that URL (`proposeIdentityForHost` in the shared UI):
one whose account is on the URL's host, else the default identity
(`defaultGitIdentityId`), counting only identities whose transport fits the URL
(an account needs HTTPS, a managed key needs SSH). It does not read an
instance's separate SSH address, so an account on a self-hosted instance whose
SSH host differs is matched only as the default identity. No identity, or the
System one, leaves the run to the person's own Git setup.

A leased run is prepared the way a planned managed transfer is, from
`managed-transport.ts`: the managed environment (no system or global config,
no ambient askpass, SSH, proxy, TLS or trace variables), hooks, askpass and
credential helpers off, no recursive submodule transfer, and for an account
the isolated home and the reset of every `http.*` and `credential.*` key the
working directory configures, URL-scoped ones included, so a repository's
`http.<url>.sslVerify=false` cannot release the token over an unverified
connection. A managed key runs SSH through `ssh-wrapper.js` with a snapshot of
the key; an account gets a one-use broker lease. Both are resolved through the
same credential resolver as planned operations and released after the run.
These resets travel as `GIT_CONFIG_COUNT`/`GIT_CONFIG_KEY_n`/`GIT_CONFIG_VALUE_n`
rather than `-c key=value`, because Git splits `-c` at the first `=` and a URL
with `=` in its path would abort the run; planned operations keep their `-c`
form (`managedHttpsConfigArgs`). A working directory that configures a `url.*`
rewrite gets no managed credential at all, since the rewrite could send it to
another host; the run falls back to the person's own Git setup. A satellite
also refuses the lease when the person's Git (global or system config) rewrites
the address, and transfers to the remote's configured URL rather than its name. The lease returns its secrets (the
token, key paths, a stored passphrase, the broker nonce and URL), and the
caller redacts the run's output with them before it reaches status or logs.

Planned managed and anonymous transfers check `url.*` in the effective repository configuration before resolving credentials. A rewrite fails with `RUNTIME_UNSUPPORTED`. Git also enforces the approved protocol during transfer: SSH for a key, HTTPS for an account, with HTTP available only for an approved HTTP endpoint. The command disables the external transport even when repository settings enable it.

## Internal Helpers

The following functions are internal helpers used by exported functions:
- `buildGitEnv(directory)`: Build Git environment with the directory's variables from Settings laid over the inherited environment (`../environment`, wired through `configureGitEnvironment`; the names simple-git refuses, see `createGit`, and the repository-location variables `GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE`, ... are left out of that overlay), SSH_AUTH_SOCK resolution and `GIT_TERMINAL_PROMPT=0` (unless the server was started with it set; a Settings variable cannot turn it back on): the server has no terminal a user could answer, so a Git command that would ask for a username or password fails instead of waiting forever on a console nobody sees. Credential helpers, including GUI ones, still run before Git would prompt. Inside a Linux AppImage it also drops what the AppImage launcher added to `PATH`, `LD_LIBRARY_PATH`, `GSETTINGS_SCHEMA_DIR` and `XDG_DATA_DIRS` (`stripAppImageLauncherEnv`, #4177), so hooks run with the user's values.
- `createGit(directory, { extraEnv })`: Create simple-git instance with the `buildGitEnv(directory)` environment plus `extraEnv` (a temporary `GIT_INDEX_FILE`, for example). simple-git ignores an `env` constructor option, so the env goes through `.env()`, once: simple-git 4 refuses a `GIT_*` name that is not in `allowEnvironment`, so a variable added later with `.env(name, value)` makes the command throw. simple-git 4 passes git only what `allowEnvironment` names among `GIT_*` variables and the variables that run a program (`EDITOR`, `VISUAL`, `PAGER`, `GIT_SSH_COMMAND`, `GIT_ASKPASS`, `SSH_ASKPASS`, `PREFIX`, `GIT_CONFIG_GLOBAL`, ...), and it rejects a command whose env holds a program-running variable unless that variable's `allowUnsafe*` category is on. `simpleGitEnvOptions` names every variable of the built env in `allowEnvironment`, and turns on the category of each program-running variable whose value is the server's own, unchanged: git would inherit it without an explicit env anyway, and users rely on them for custom SSH keys, GUI credential prompts and alternative global config files. A program-running variable OpenChamber sets or changes keeps its category off and is still refused. Those categories also guard `-c` and other arguments, so a server started with `EDITOR` set accepts `-c core.editor=...` in simple-git arguments; OpenChamber builds those arguments itself and never passes such a key. A server-inherited `GIT_CONFIG_COUNT` entry whose key simple-git guards (`credential.helper`, `core.sshCommand`, ...) makes simple-git commands fail with simple-git's message; simple-git 3 passed it through. `SIMPLE_GIT_REFUSED_ENV_CATEGORIES` copies the table of program-running names in `@simple-git/argv-parser`; compare it on every simple-git update, because a name missing from the copy makes every simple-git command fail on a machine whose environment sets it. `service.test.js` ("git environment through simple-git") sets every name in the copy except `GIT_CONFIG`, and fails on the first one simple-git refuses. `GIT_CONFIG` stays out because Git then refuses `git config --local` and `--global` ("only one config file at a time"), which breaks the author check before a commit on simple-git 3 and 4 alike.
- `normalizeDirectoryPath(value)`: Normalize directory paths (supports ~ expansion).
- `cleanBranchName(branch)`: Remove refs/heads/ or refs/ prefixes.
- `parseWorktreePorcelain(raw)`: Parse `git worktree list --porcelain` output.
- `resolveWorktreeProjectContext(directory)`: Resolve project context (projectID, requestedDirectory, primaryWorktree, worktreeRoot, legacyWorktreeRoot); `requestedDirectory` is the folder the worktree was requested from, where the project start command is read; `worktreeRoot` honors OpenCode's `worktree.directory` and falls back to the data-dir folder keyed by project ID.
- `resolveCandidateDirectory(...)`: Generate unique worktree directory candidates.
- `resolveBranchForExistingMode(...)`: Resolve branch for existing-mode worktree creation.
- `applyUpstreamConfiguration(...)`: Set upstream tracking for new branches.
- `buildWorktreePopulateCommand(directory)`: Inspect effective content-filter keys and construct the filter-neutral, hook-neutral, no-network reset command used for initial population.
- And various other internal helpers for Git command execution and parsing.

### Why helper commands carry Electron mode and not only a server environment variable

Git launches credential and SSH helpers through `sh`, including commands saved in a repository's config and invoked from another shell. The command carries `ELECTRON_RUN_AS_NODE=1` when Electron hosts the server, so the executable runs the helper without opening another app; the launcher omits `exec` because the leading variable assignment would be interpreted as the executable name.

### Why editor-free continuation uses direct Git and not simple-git

Setting `GIT_EDITOR` through simple-git requires an unsafe-editor category that also permits editor configuration arguments. Direct Git supplies the no-op editor while preserving the full Git environment, including PATH, because NixOS cannot find `true` through the default `/bin:/usr/bin` search.

### Why a task follows a session by its id and not by matching titles
A rename event carries only the new title, so the old one is unknown after a server restart, and a worktree holds several sessions. The id written at the copy says which session the task came from and survives restarts and branch renames. Keeping the copied title beside it ends the link on any other write, so `setWorktreeTaskTitle` needed no change.

### Why log bases prefer a local ref and not its origin copy

A supplied log base retains the local ref whenever it resolves, so a stale or divergent remote copy cannot change the requested comparison. An absent local ref may use `origin/<from>`; if neither exists, the original request reaches Git and reports its failure.

### Why an SSH host alias is resolved through `ssh -G` and not compared as written

Every provider accepts an SSH alias only when its effective `HostName` directly equals the instance's hostname (GitHub: a trusted GitHub host). `HostKeyAlias` and a shared resolved address do not establish which Git service the remote names, so neither grants a match. `ssh -G` handles `Include`, `Match` and `Host *` rules without opening an SSH connection; parsing the config file directly would miss those rules. Completed answers, including failures, expire after one minute, concurrent callers share a pending read, and the cache holds at most 256 hosts. HTTPS remotes and SSH hosts already equal to the instance's hostname require no lookup. The remote endpoint keeps its original alias. The binding check and each provider's repository reader (Gitea and Forgejo, GitLab, GitHub) resolve aliases the same way, so a remote the binding accepts is one its reader can read. Binding reads and the repository context resolve every SCP remote's host to publish `sshHostName`, so an SSH configuration whose `Match exec` runs a slow command delays those reads by that command, at most the five-second timeout and once a minute per host; skipping hosts that look direct was rejected because an alias may carry any name, `github.com` included.

## Response Contracts

### Status Response
- `current`: Current branch name.
- `tracking`: Upstream branch (e.g., 'origin/main').
- `ahead`: Number of commits ahead of upstream. Without an upstream, a full read counts the commits missing from the base branch instead (`origin/HEAD`, then `origin/main`, `origin/master`, `main`, `master`). A full read counts the same way when the upstream's remote branch is gone, because Git then reports nothing ahead; with no base ref found, it counts the commits missing from every remote-tracking branch. When that count fails, the status read fails, because `ahead: 0` next to a `tracking` name reads as everything pushed.
- `behind`: Number of commits behind upstream.
- `aheadBase`: The base ref `ahead` was counted against when there is no upstream or its remote branch is gone: the branch's parent from `getBranchBase` (the base Changes compares with, so a branch made on a feature branch does not count that branch's commits), else `origin/HEAD`, `origin/main`, `origin/master`, `main` or `master`; commits already on any remote-tracking branch are not counted either, so a contributor's PR checkout, whose head arrives as a fork remote branch, starts at `ahead: 0`. `null` when no base ref was counted against (an upstream whose remote branch exists, light mode, or no base ref found). A branch without an upstream then has no count, so `ahead: 0` alone never means nothing is unpublished.
- `upstreamComparison`: Optional comparison against `upstream/<current-branch>`, with `{ remote, branch, ahead, behind }`.
- `files`: Array of file objects with `path`, `index`, `working_dir` status codes.
- `isClean`: Boolean indicating if working tree is clean.
- `diffStats`: Scope-aware per-file line stats, `{ staged, working }`. `staged` is HEAD → index (`git diff --cached --numstat -z`), `working` is index → working tree (`git diff-files -M --numstat -z`). A partially staged file appears in both maps with its own scope's counts; the two are never summed together. Untracked and working-tree-added files are counted into `working`; files added to the index are counted into `staged`.
- `mergeInProgress`: Object with `{ head, message }` if merge in progress.
- `rebaseInProgress`: Object with `{ headName, onto }` if rebase in progress.

#### Why a gone upstream keeps its `tracking` name

After its remote branch is deleted and pruned, Git still names the branch's upstream and reports 0 ahead and 0 behind, so that `ahead: 0` says nothing about what is pushed. Reporting `tracking: null` for such a branch would send it down the no-upstream path everywhere, but PR status polling and the Git panel's Push and Sync read that name (`getTrackingBranch` returns the same value). So `tracking` keeps the name, and only `ahead` and `aheadBase` are counted the no-upstream way. simple-git's status parser drops Git's `[gone]` mark, so a full read of a branch level with its upstream asks `rev-parse --verify --quiet @{upstream}^{commit}` to tell a gone upstream from one in sync: one more Git process for such a read.

### Branches Response
- `all`: Local branches plus remote-tracking refs, formatted as `remotes/<remote>/<branch>`. Listing performs no remote query, so a branch deleted on the remote stays listed and a branch pushed elsewhere is absent until a Fetch or a live listing.
- With `remote: 'live'`, `all` is local branches plus every branch each reachable remote reports via `ls-remote --heads`. This is a union: local remote-tracking refs deleted on the remote are pruned, and branches that exist on the remote without a local tracking ref (never fetched) are still included. A remote that fails to answer keeps its locally known branches in the list: "we could not ask" must not be reported as "these branches are gone", because callers use this list to decide whether a base branch exists at all. Each remote's answer is reused for 30 seconds while that remote's local tracking refs are unchanged (a push or fetch from here changes them and reads again), and concurrent listings share one round trip. A remote that did not answer is asked again on the next live listing.
- `current`: Current branch name.
- `branches`: Per-branch detail keyed by branch name, as reported by `git branch`. Remote-only entries in `all`, the branches `ls-remote` reported that were never fetched, have **no** entry here, because `git branch` never saw them. Consumers must treat a missing detail entry as normal and read the name from `all`.
- Never-fetched remote-only branches also have no local ref, so any operation that resolves one locally has to account for that: `checkoutBranch` fetches the single branch (`git fetch <remote> <branch>`) before creating the tracking branch, and the range helpers (`getRangeDiff`, `getRangeFiles`) do the same for an unresolvable `<remote>/<branch>` on a configured remote (the base of a stacked pull request in a fresh worktree is the usual case). A ref still unresolved after that, or one that names no configured remote, is rejected with `Ref "<ref>" is not available locally. Fetch it before comparing.` instead of surfacing git's "ambiguous argument".
- `defaultBranches`: Each remote's locally known default branch, keyed by remote name and read only from the local `remotes/<name>/HEAD` symbolic ref. A remote without that symref is absent rather than triggering an implicit network probe, and consumers fall back to conventional branch names. Omitted entirely by runtimes that do not provide this Git metadata.

### Why listing branches stays local and asks the remotes only on request

The branch list used to ask every remote by default, so a branch a collaborator just pushed showed up without a fetch. Over SSH each ask is a connection the person's key or agent may have to approve: a hardware key asked for its PIN on every new chat and every Git panel open, and again after a cancel, because a failed answer is not cached and closing the PIN window refocuses the app. Reads a person did not ask for now stay local. Live discovery stays on New worktree's "Fetch branches" button, and the Git panel's Fetch updates the refs themselves.

### Runtime availability of range diffs
- `GET /api/git/range-diff` is served by the OpenChamber web server, so it is available to web, desktop, and mobile clients. The shared `GitAPI.getGitRangeDiff` is therefore optional: web supplies the HTTP implementation, and VS Code does not implement it because the extension host serves Git through its own bridge rather than these routes. Features built on range diffs (currently the AI diff walkthrough) are not offered in VS Code.
- Commit comparison uses the same server boundary through optional `GitAPI.getGitCommitDiff`. Desktop Changes, mobile Changes, and the existing walkthrough surface share branch/commit comparison semantics. Mobile Changes uses the same selectors and `useGitComparison` file-list owner, with a read-only list-to-detail flow. VS Code keeps its existing modes because its Git bridge does not provide these comparison operations. The HTTP operations are available to web, Electron, hosted mobile, and Capacitor clients.

### Staged and unstaged change handling
- Desktop Changes floats a compact action capsule after each hunk's last changed row,
  including single-hunk files. Whole-file controls remain in the Git panel.
  `getPatchHunkAnchors` uses the canonical patch's final changed row and side, so a hunk
  ending in deletions is anchored after those deletions rather than above them.
  Zero-height Pierre annotation slots anchor the capsule over following context
  without a separate band. At EOF the capsule lifts inside the code column;
  a one-line code column has a minimum hit-target height. React controls mount only
  for currently rendered slots and only after their rendered diff and anchor
  identities match the current props. Comment annotations remain independent.
- The canonical three-line-context action patch stays separate from the full-file
  display patch. Their bytes must be identical, or their file headers and full
  blob identities must match, including when reusing a cached action patch.
  Mismatch leaves actions unavailable until Retry obtains a matching pair.
  Successful hunk mutations invalidate
  every mounted view of that path through `sessionEvents.requestGitRefresh`.
  Actions remain unavailable until the refresh succeeds. Last turn, Branch and
  Commit snapshots never expose hunk mutations. Mobile uses its separate Changes
  surface and VS Code does not mount these controls.
- Untracked patches from `getDiff` and `getUntrackedDiffs` use `git diff --no-index` with separate stdout, stderr, and process exit status. Exit codes 0 and 1 return stdout only, so line-ending warnings never become patch text or request failures. Other exits and process failures reject the single-file request; the batch keeps an empty entry for the failed path and preserves the other results.
- Patch-producing calls (`getDiff`, `getPathDiff`, `getRangeDiff`, untracked `--no-index` diffs, conflict summaries, `getCommitDiff`) pass `--no-ext-diff` and `--src-prefix=a/ --dst-prefix=b/`, so an external diff driver configured by the repository or the session (`diff.external`, `GIT_EXTERNAL_DIFF`, difftastic) cannot replace unified patch text with the driver's own format, and `diff.mnemonicPrefix` or `diff.noprefix` cannot alter unified diff header prefixes. The UI parses patches as unified diffs; numstat and name-only queries never run external diffs and need no flag.
- `status.files` exposes both `index` and `working_dir` codes. Shared UI uses these as separate scopes: staged rows are derived from non-empty `index` statuses, while unstaged rows are derived from `working_dir` statuses and untracked files.
- `status.diffStats` follows the same scopes (`staged`, `working`), so a staged row shows HEAD → index counts and an unstaged row shows index → working-tree counts. A file with edits in both scopes reports each part in its own row instead of one combined total.
- `status.diffStats` is keyed by the exact path bytes `status.files[].path` reports. Both numstat reads run with `-z`, so Git keeps path bytes verbatim — no `core.quotepath` quoting for non-ASCII names, none for names with quotes or control characters — and a rename's old and new path arrive as their own fields, with the counts landing on the destination path, the one status reports. `core.quotepath=false` alone would cover neither the always-quoted names nor rename records, so the records are read NUL-terminated instead, the same shape `getCommitFiles` uses.
- A file with both staged and unstaged changes can appear in both UI sections. Staged rows request diffs with `staged: true`; unstaged rows request normal working-tree diffs.
- The shared Git panel exposes explicit staging actions. Unstaged rows use `stageFile`, staged rows use `unstageFile`, and commits operate on the current staged index.
- `stageFiles` remains supported for callers that need to stage a selected unstaged subset as part of commit. In that mode the server temporarily unstages unrelated index entries, stages `stageFiles`, commits from the index, then puts the unrelated entries back exactly as they were staged (mode and blob read with `ls-files --stage` before unstaging, written back through `update-index -z --index-info` on stdin, since a mode, blob and path per entry on the command line overflows the argument limit with thousands of staged files), on success and on failure. Re-adding them from disk would stage unstaged edits made since. A rename's source path is unstaged and restored with its destination, so its deletion stays out of the commit, unless the source is itself a selected file.
- A commit of selected `files` that Git cannot match (a selected new file whose staging was undone, a file ignored since the panel loaded) fails. It never falls back to committing the whole index, so HEAD stays and other staged files stay staged.
### Worktree Create/Remove Response
- `head`: HEAD commit SHA.
- `name`: Worktree name.
- `branch`: Local branch name.
- `path`: Absolute path to worktree directory.
- `directoryCreated`: Present when create returned after the target directory exists while background Git/bootstrap work continues.
- `branchCreated`: `true` when the create made the local branch (`new` mode, or `existing` mode from a remote branch), `false` when it checked out a local branch that already existed. A fast create, which returns before the branch exists, and a resumed change-request checkout leave it out.
- `bootstrapStatus`: Background setup state. The legacy `status` remains `pending`, `ready`, or `failed`, while `phase` reports `directory-created`, `git-ready`, or `setup-ready`. Fast create starts at `pending`/`directory-created`; filter-neutral population, explicit checkout hydration, and upstream Git completion advance to `pending`/`git-ready` before setup/start scripts; completed setup is `ready`/`setup-ready`. Failed states retain a stable top-level `errorCode` and bounded per-submodule/LFS `hydration` results. A `worktree add -b` that fails while the new name clashes with an existing branch (the same name, one it sits inside, or one inside it) records `BRANCH_NAME_CONFLICT` with its fixed sentence. The clash is read from `for-each-ref`, not from Git's message, because Git translates its diagnostics with the user's locale. Durable state is authoritative. A directory with no record was never populated by this server and reads as `ready`/`setup-ready`, the same rule the OpenCode proxy's checkout gate applies; the Git panel asks this for every open repository, so treating an absent record as a repair blocker refused every ordinary one. A pending record without a matching active process, a crash mid-population, still becomes an `UNKNOWN` repair blocker, and an unreadable store fails closed the same way rather than reading as absent. A worktree whose record was lost, for example to capacity eviction, therefore reads as ready. Clients continue to accept legacy status responses that omit `phase`.
- `bootstrapStatus`: Background setup state. The legacy `status` remains `pending`, `ready`, or `failed`, while `phase` reports `directory-created`, `git-ready`, or `setup-ready`. Fast create starts at `pending`/`directory-created`; population and upstream Git completion advances to `pending`/`git-ready` before setup/start scripts; completed setup is `ready`/`setup-ready`. A missing in-memory state falls back to `ready`/`setup-ready`; clients continue to accept legacy status responses that omit `phase`.
- `sourceFetchFailed`: Present when the automatic source-branch fetch failed and creation fell back to the tracked local branch.
- Fast-create background failures remove OpenCode sandbox metadata for directories that never became Git worktrees, and remove the pre-created directory only if it is still empty. User-created files are never recursively deleted by this cleanup.
- Worktree bootstrap storage fingerprints the canonical checkout identity, so symlink and platform path aliases share one durable record. Removal resolves both the requested and canonical checkout paths, then waits for any active create/bootstrap task before listing or deleting the worktree. After the wait it removes durable bootstrap state before filesystem mutation, so storage failure leaves the checkout intact and later filesystem failure cannot leave a removed checkout recorded as ready. This also prevents aliases from bypassing the wait and stops a background Git or setup task from restoring removed state or racing filesystem cleanup. A removal with `cancelSetup: true` (server-side code only; the Git route never sets it) first stops the setup commands, so that wait ends even for a command that never exits. Off Windows each command leads its own process group and the whole group gets `SIGKILL`; on Windows `taskkill /T` ends the tree. A process that left the group by itself, a daemon calling `setsid`, is out of reach. The commands no longer stop with a Ctrl+C in the server's terminal, because they are outside its foreground group.
- Worktree bootstrap retries transient `index.lock` conflicts. If the lock remains byte-for-byte and metadata-identical across the retry window, it is treated as stale, removed, and population continues automatically; changing locks are left untouched and reported as failures.
- Worktree population enables Git `core.longpaths` (local repo config plus `-c core.longpaths=true` on `git reset --hard`) so deeply nested checkouts under the managed data-dir worktree root do not fail on Windows MAX_PATH with "Filename too long". The reset disables hooks, lazy fetch, network protocols, recursive submodules, LFS smudge, and every effective executable content filter before materializing checkout files. Path-component limits that the filesystem itself rejects still fail bootstrap, with a clearer path-length guidance message.

#### Why missing failed checkouts are pruned by path

Failed records protect incomplete checkouts, so capacity eviction keeps them. Fast-create rollback removes the failed attempt's durable record once its empty directory is gone, but keeps that failure in memory: the attempt's watcher and its git-ready and setup-ready waiters must still read `failed`, with the recorded code and sentence, even when rollback finished before their first poll. Reads never prune such a rolled-back failure; the next bootstrap of the path replaces it, and a restart forgets it. Status reads and the first proxy-gate load prune any other failed record when no local bootstrap is active and `lstat` confirms the path is missing (`ENOENT`, or `ENOTDIR` when a parent became a file). The proxy gate applies the same rule to the failure it answers from memory: it stats that folder once, and a folder that is gone never holds the gate. The store checks the current status and path under its write lock; a newer pending record, an existing entry (including a dangling symlink), or a filesystem error preserves the record. Memory is cleared only after durable cleanup succeeds and only if no newer state replaced it.

The store persists path fingerprints, so it cannot scan old records for missing directories at startup. Old failures are reclaimed when their path is read. A directory recreated before that read keeps its repair blocker because its previous checkout cannot be distinguished safely.

### Log Response
- `all`: Array of commit objects with hash, date, message, author info, stats.
- `latest`: Latest commit object or null.
- `total`: Total number of commits.

## Notes for Contributors

### Adding a New Git Operation
1. Add the function to `packages/web/server/lib/git/service.js`.
2. Export the function if it's part of the public API.
3. Use `createGit(directory)` to get a simple-git instance with the correct environment. `directory` is required (`baseDir`); never omit it so commands cannot inherit `process.cwd()`.
4. Use `runGitCommand(cwd, args)` for direct git command execution with better error handling.
5. Use `runGitCommandOrThrow(cwd, args, fallbackMessage)` for commands that must succeed.
6. Return consistent error messages; use `parseGitErrorText(error)` to extract meaningful git errors.
7. Update this file with the new function in the appropriate API section.

### SSH Key Handling
- Managed SSH transport owns key validation and operation-local selection as described under Transport authority. Author profiles do not build SSH commands.
- SSH_AUTH_SOCK is automatically resolved via `resolveSshAuthSock` (`ssh-auth-sock.ts`; checks GPG agent, gpgconf).

### Why a gpg agent launch that leaves no SSH socket is not retried

`buildGitEnv` runs for every Git command, and only a local read (`runGitCommand` with `local`, as the ignore checks run it) skips the agent lookup. Without `SSH_AUTH_SOCK`, on a machine with GnuPG whose agent does not serve SSH, `gpgconf --launch gpg-agent` took about a second and never produced the socket, so every status, stage and unstage paid it again. The server tries the launch once per socket path and environment; the cheap `--list-dirs` check still runs each time, so an agent the user starts later is found.

### Why gpgconf runs with a timeout

The lookup is awaited before Git is spawned, so it sits inside no Git timeout. Where the agent socket accepts connections but never answers (a forwarded socket in a dev container, #7590), `gpgconf --launch gpg-agent` never returns, and without a limit every Git request hung with it. Each `gpgconf` call is bounded to 5 seconds, several times a healthy launch. It runs in a process group of its own, and the deadline kills that group with SIGKILL, so the stalled `gpgconf` and every child it started stop, even one that ignores SIGTERM; a `gpg-agent` that daemonized has left the group and keeps running. The deadline answers without waiting for the output pipe. A timeout counts as no socket: the remaining candidates are not tried, since they are usually the same binary, and the launch is recorded like any other launch that left no socket.

Concurrent Git commands share one launch per socket path and environment: the first one starts it and the rest await the same promise, so a cold burst of requests starts `gpgconf --launch` once and pays the deadline at most once.

### Working directory (simple-git)
- Repository operations always pass an explicit `baseDir` (the opened project/directory path) into simple-git. Omitting `baseDir` would default to `process.cwd()`, which breaks when the server was launched from a neutral directory (e.g. `$HOME`) while the opened project lives elsewhere.
- Global identity reads use the user home directory as `baseDir` (they do not need a repository).
- A `GitError` / non-repository result from status or check must not abort project/session enumeration: routes return a soft non-repo payload and log a warning.

### Worktree Naming
- `PUT /api/git/worktrees/title` accepts optional `by`, defaulting to `user` for existing callers. A session move sends `agent` to seed the new worktree from a generated session title; explicit `workTitle.by: 'user'` carries user ownership. Both cases use `setWorktreeTaskTitle` and its ownership protection.
- Worktree names are slugified via `slugWorktreeName`.
- Random names use adjectives/nouns from `OPENCODE_ADJECTIVES` and `OPENCODE_NOUNS` lists.
- Branches created for new worktrees use `openchamber/<worktree-name>` pattern.

### Cross-Platform Considerations
- `GIT_BINARY`, then `OPENCHAMBER_GIT_BINARY`, picks the Git executable on every platform when it names an executable file; otherwise Git comes from `PATH`, and on Windows from the Git for Windows install folders after that. Windows caches the first answer because the folder search is slow; elsewhere both resolvers read the override on each call, though the push, pull and fetch runtime asks once when the server starts. `resolveGitBinaryForSpawn` in `../opencode/env-runtime.js` makes the same choice for Git started outside this module (push, pull and fetch, file search, extension installs), so a change to one goes to both.
- Use `normalizeDirectoryPath` for all directory inputs to handle `~` and path separators.
- Use `canonicalPath` for path comparisons to handle case-insensitive filesystems (Windows).
- MSYS2 Git can return `/c/repos/project` on Windows. Pass Git filesystem-path output through `normalizeGitOutputPath` before resolving it or using it with Node filesystem and process APIs. It converts drive mounts to `C:/repos/project` on Windows and preserves other paths, including POSIX paths on Linux and macOS.
- Apply this conversion to repository roots, Git metadata paths, and worktree list paths. Repository-relative filenames, diff content, and user-supplied paths keep their existing handling. Custom MSYS mount points are outside this conversion.
- A patch names a file in its `diff --git`, `---`, `+++` and `rename` lines in quotes, with C escapes, when the name has a byte outside ASCII, a double quote, a backslash or a control character (`"caf\303\251.ts"`), and a `---` or `+++` line for a name with a space ends in a tab. `patch-paths.ts` reads them. `readGitName` returns the name, decoded as UTF-8, and its key, git's text without the quotes; the name is `null` when the bytes are not UTF-8, because git's escaped text would then read like a file literally named with backslashes. The key is unique per file, so the Walkthrough builds hunk ids from it and shows the name, or git's quoted text (`"bad\200.ts"`) when there is none. `parseDiffHeaderPaths` reads both names of a `diff --git` line: when a name is quoted, the other is everything around it, and when neither is, a line that names the same file twice (`a/x b/y.sh b/x b/y.sh`) is split in the middle, as git does. `splitPatchByFile` (the Gerrit and Gitea change request split) starts a file at a `diff --git` line, splits at line feeds alone, takes names only from the file's header, before its first `@@`, and leaves out a file whose name is not UTF-8. `patchLinePath` reads the name of a `---` or `+++` line for hunk staging, here and in VS Code, and `conflictedPaths` in `spaces/patch-conflicts.ts` reads the `+++` names of a space's result the same way.
- On Windows, `buildGitEnv` appends `noglob` to the child process's `MSYS` options so MSYS2 passes revision arguments such as `HEAD^{commit}` and `branch@{upstream}` literally. Other options and the parent environment remain unchanged. Local simple-git and direct Git commands use this environment. Commands that reach a remote drop `noglob` through `withoutNoglob` (`network-env.ts`; the `network` option of `runGitCommand` and `createGit`): Git runs an SSH command from `GIT_SSH_COMMAND` or `core.sshCommand` through its shell, and with `noglob` ssh receives the host still in quotes. A new fetch, push or `ls-remote` needs that option; a command with `^{commit}` or `@{upstream}` must stay without it.
- Git for Windows' `cmd\git.exe` is a launcher that starts the real `mingw64\bin\git.exe`, so each call shows as a pair of processes (each with a hidden conhost). Keep spawning the launcher: calling the mingw binary directly drops `usr/bin` from `PATH` and breaks ssh and hooks, and needs validation on Windows before anyone tries it.
- simple-git commands get the same inherited editor, pager, askpass, SSH-command and Git-config variables as direct Git commands (see `createGit`). Matching of these names is case-insensitive. Only the project overlay from Settings leaves them out.

### Error Handling
- All exported functions should throw errors with descriptive messages.
- Use `console.error` for logging Git operation failures.
- Return structured objects for operations that need partial success reporting (e.g., merge/rebase conflicts).

### Testing
- Run `bun run type-check`, `bun run lint`, and `bun run build` before finalizing changes.
- Consider edge cases: non-Git directories, missing remotes, conflict states, concurrent worktree operations.
