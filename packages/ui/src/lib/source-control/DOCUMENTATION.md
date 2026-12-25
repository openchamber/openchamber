# UI source control

## Invariants

- Applying an identity retains successful provider, transport and author writes
  when another part fails. The author still applies after a transfer failure,
  because a usable partial configuration remains available for repair.
- Identity application checks the captured runtime before further writes and
  reconciliation. Runtime APIs resolve their endpoint on each call, so a switch
  can otherwise write to another machine's repository at the same path.
- Identity replacement leaves non-ready grants for explicit repair. A moved
  endpoint or questioned credential no longer provides the authority needed to
  rewrite that grant. Failure to remove one ready grant leaves other grants intact.
- Granting an identity to an additional remote changes transport alone. The
  repository's provider account and author remain the choices made when applying
  its identity. An explicit grant authorizes its exact endpoint; sharing a host
  alone does not grant access to every repository there.
- Active-identity selection uses the bound account to distinguish profiles with
  the same author. An explicit null account selects System when its author
  matches; author identity alone cannot distinguish those profiles.
- An unconfigured repository's ready System grants still carry the binding
  store's tombstone revision. A later configuration invalidates plans made
  against that revision.
- Repository item reads use the bound project, including an upstream project
  named by a fork's binding. Remotes identify the project only without a binding.
  Cross-repository account contexts authorize reads alone.
- Remembered filters belong to the resolved provider, instance, project and tab.
  Clones resolving to the same repository share filters; a fork resolving through
  its own origin remains separate. Across-repository lists have no filter entry.
- Stored filters validate known state and people values; consumers check whether
  their tab offers those values. Label names stay within the shell's 256-character
  limit so a displayed filter cannot name a label the shell drops.
- Malformed provider-memory and filter-memory entries leave valid siblings
  readable. Blocked or full storage leaves current session state usable; these
  remembered values provide a head start while authoritative reads remain available.
- Review mutations pin `headSha` so a push beyond the revision being reviewed
  refuses the review. The host owns unpublished review drafts, so another device
  or agent reads the same draft.
- Optional provider results preserve uncertainty and partial success. An absent
  stack or permission means it is unknown, while a null stack means none exists.
  An accepted queued merge requires live state to establish completion, and a
  posted verdict can survive failure to post its accompanying text.

### Why account pickers group credentials by person and source

Re-authentication retains older credentials that existing identities can still
use. The current credential represents each person and source in the picker,
because duplicate credentials carry indistinguishable names; CLI and stored
credentials remain separate choices, and opaque credential references stay out
of labels.

### Why repository provider memory stands in during loading

The last authoritative provider is remembered per runtime and project across its
worktrees to prevent host labels from flipping during binding and account loading.
A newer authoritative answer replaces it; the same path on another runtime has
its own entry.

### Why small registry lists use JSON equality

Parsed descriptor lists contain only a handful of entries, so JSON comparison
provides a cheap exact equality check. Keeping equal held objects prevents
selector updates on a no-op refresh without a separate field-by-field comparator.

### Why blocked coloring requires a failure or conflict

The shared sidebar, Git view and reference-picker color marks a PR as blocked
when failed checks or a conflict require repair. Running checks and a provider's
blocked merge state alone keep the open color, because waiting for a required
review does not establish a failure.

## Repository binding authority

`repository-binding.ts` owns binding reads and their lifecycle for the shared UI.
Editors, GitView, PullRequestSection, walkthrough, sidebar discovery and provider
pickers use this owner. MobileChangesSurface mounts the same binding settings;
it does not keep another binding snapshot. Network operation planning still
performs its own fresh safety reads through RuntimeAPIs, outside this UI owner.

- Demand is keyed by runtime identity and exact directory. Only an authoritative
  repository ID joins worktree scopes. Equal paths on different runtimes never
  share state.
- `idle`, `loading`, `ready`, `stale` and `error` distinguish an unresolved read, an actual
  request, successful empty binding and failure. Refresh failure retains the last
  complete `read` as stale, along with the original Error and its metadata.
- A read of a worktree whose checkout is still running waits for its `git-ready`
  phase first and stays `loading` meanwhile. Reading earlier fails, and that
  error would stay until a manual retry. A failed checkout is read at once: it
  is still a repository, and its binding is what the recovery controls
  (Remote, Download again) need to repair it.
- `contexts` grants provider-read demand only while the owner read is ready and
  the selected association's readiness is `ready` with a matching approved fetch
  fingerprint. Aggregate `needs-attention` does not suppress healthy siblings.
  Consumers also check the existing exact-account auth selector. Retained
  binding or account metadata does not authorize provider requests or stale
  provider results after authority is lost.
  Pending picker reads check the captured hook's `isCurrent` before publishing,
  so binding or runtime invalidation rejects completions before React cleanup.
- PR-status arbitration owns status demand only. It cannot accept, reject or
  suppress the binding snapshot used by an editor.
- PR, walkthrough and branch-diff surfaces take provider identity and the primary
  remote from the first ready committed binding context. Repository default
  branches and remote-qualified base hints are accepted only from that remote;
  another configured remote is not reinterpreted through the selected binding.
  Provider capability loading or failure grants no create or merge support.
  Failure remains distinct from an authoritative unsupported result and requires
  an explicit Retry.
- Concurrent reads of a directory share one promise. Mounted consumers subscribe
  to that directory, not a global collection. There is no binding polling timer.
  Retry is explicit; a failed read does not restart itself on render or remount.
  Releasing the last subscriber marks complete data stale; new demand refreshes
  it without discarding the previous snapshot.
- Provider and transport editors capture a mutation scope before sending the
  existing API intent. It includes runtime generation, directory, expected
  repository ID and expected revision. `setMutationResult` rejects mismatched
  repositories and non-advancing or obsolete results, then publishes accepted
  results to all known scopes for that repository. Call `release` in `finally`.
- Reads return committed state, including newer mutation results. A worktree's
  first in-flight read also overlays a newer result already known for its
  repository. Conflict reconciliation waits for older reads, then starts one
  shared fresh read. It never retries a write. A successful reconciliation updates
  all known aliases, including mounted PR and picker consumers.
- Subscribers, pending reads and pending mutations pin their entries. Rendering
  only reads snapshots and never creates or evicts entries. One deferred cleanup
  pass retains at most 64 idle directory entries; live entries may exceed that
  soft limit. Repository indexes disappear with their last directory entry.
- `runtimeEndpointReset.ts` resets the owner before the new runtime is used.
  Generations reject late reads and mutation results even when a later switch
  returns to the same runtime key. No binding data is persisted.

The owner consumes the existing `SourceControlAPI.repositoryBinding`, provider
mutation and confirmed reset, plus `GitAPI.configureTransportBinding`,
`GitAPI.removeTransportBinding`, and `GitAPI.configureAuxiliaryBinding` results. Web, Electron, VS Code,
hosted mobile and Capacitor keep their existing adapters and unsupported/error
behavior. UI sharing does not replace server authorization or CAS enforcement.

Shared account removal requires an exact credential account ID; the web adapter
rejects omitted or padded IDs before transport. Provider mutation receipts expose the
server-derived provider-user identity as `actor.providerAccountId`; request
contexts continue to carry only exact credential and binding authority.

The [binding contract](../../../../web/server/lib/source-control/DOCUMENTATION.md)
defines capability readiness and the strict persisted store contract. `boundGitNetworkOperation`
checks the selected remote's readiness and exact saved fetch/push fingerprints,
not aggregate binding state. Requests carry the current repository config revision;
the binding retains its approved endpoints for independent repair. Provider contexts
and cache keys retain the single overall CAS revision, so stale contexts require a
fresh owner read even when another capability caused the revision change.

## Anonymous transport

Anonymous HTTPS is a transport an identity may carry; identity pickers label it read-only in every locale, without a repeated confirmation modal, and disable it for SSH remotes. A clone URL change re-proposes the identity for the new host. Publish destinations label and disable anonymous grants, and shared request builders reject anonymous push, sync publication and remote deletion before calling the planner. Shared binding and network parsers retain the anonymous tag, never a verified actor or System marker. The connected OpenChamber server remains the authorization owner; clone still reports retained-checkout binding failure as finish-setup rather than success.

## Managed SSH onboarding

`ManagedSshCredentials.tsx` is the key picker inside the identity editor — the one place a managed SSH key is chosen — through the optional `GitAPI.managedSshCredentials` operation. The editor mounts it only while the SSH method is chosen, and mounting reads the inventory so the saved key can be named; it starts no discovery, import, or provider authentication on mount. The editor draws the field's label, so the picker renders only the control column. Inventory returns safe labels, public fingerprints and opaque managed references. Explicit discovery returns short-lived opaque candidates from the connected server. Ready candidates show their exact fingerprint, require a keyboard/touch-capable confirmation checkbox, and keep Import disabled until confirmation. Import selects the returned managed credential in the current local draft when a selector is present, but never saves a repository grant, binds a provider, or changes author identity. Transport Save or clone execution remains the separate authorization action.

Reads distinguish failure from empty success. Failed operations retain data but disable stale inventory selection; explicit buttons remain available for retry. Typed expiry, source-change, mismatch, unavailable, and capacity rejections tell the user to rediscover or repair host state. Runtime-will-change and unmount invalidate pending inventory, discovery, and import results. Runtime changes clear candidates, confirmation, and selection without loading the new host automatically.

The connected OpenChamber server owns discovery and imported copies for web, Electron and both mobile clients. The UI explains that discovery is limited to immediate private-key files in the server user's approved `~/.ssh`, with no recursion, symlink, SSH config, or agent inspection. It points passphrase-protected and agent-only users to explicit unverified System transport. VS Code omits the server inventory capability; its transport is always the user's system Git. All onboarding and error copy is translated in all 11 locales. The [Git module](../../../../web/server/lib/git/DOCUMENTATION.md#exact-ref-transport-authority) owns candidate lifetime, verification, storage, protocol enforcement, rollback, and provisioning constraints.

## Repository identity

One repository works as one identity. `applyIdentity.ts` turns a chosen
`GitIdentityProfile` into the committed state: it adds, replaces, or removes the
provider association through the exact-target mutation, writes the primary
remote's transport grant from the identity's transport (`account`, `ssh`,
`system`, or `anonymous`), and applies the author with
`setGitIdentity(directory, profileId)`. A repository with no remote receives the signature alone.
VS Code mounts no identity surface, so it never applies an identity. The `global` profile is the System
identity — it removes the provider association and clears the repository-local
author so the person's own Git configuration answers, and OpenChamber never
writes the machine's own (global or system) configuration. No choice asks for
confirmation, System included: a repository with no binding already uses this
machine's Git exactly as before. Account and SSH-key identities do write into
the repository's own `.git/config` (the credential helper and
`core.sshCommand`, see the server's git module doc); choosing System or
unbinding removes those entries.

`identityApplicability` keeps identities specific to an instance and a scheme:
an account identity whose instance host differs from the remote host, an
account or anonymous identity on a non-HTTPS remote, or an SSH-key identity on a
non-SSH remote is disabled with a localized reason (`describeIdentityApplicability`)
and never proposed. The instance's separate SSH address (`instanceSshUrl`) counts as
its host for an SSH remote, so a Gitea or Forgejo instance whose `SSH_DOMAIN`
differs from its web address, or a GitLab whose `gitlab_ssh_host` does, still
serves its own repositories.
An SCP remote on an SSH alias (`git@gh-work:owner/repo`) counts as the host the
server resolved it to: binding reads and the repository context carry it as the
remote's `sshHostName`, and `identityApplicability`, `resolveSourceControlTarget`
and the links built from them compare it with the instance's hostname, the
same rule the server's binding check applies. The client never reads SSH
configuration itself; a remote without `sshHostName` (from `/api/git/remotes`,
or a server that does not send it) matches only by its written host, so the
Git panel's header copies the read's value onto its remotes by name and
address (`withRepositorySshHostNames`).
Remote recognition compares the separate SSH address only with SSH remotes,
using normalized hostname and SSH port. SCP, omitted port and explicit port 22
have the same default-port identity. When nothing else matches, an SSH remote
on the host of exactly one instance without a separate SSH address belongs to
that instance whatever its SSH port: GitLab serves SSH on
`gitlab_shell_ssh_port` (`ssh://git@host:2222/...`), and the server matches an
SSH remote by hostname, ignoring case but keeping a trailing dot. An HTTP(S) remote on an SSH-only host
produces neither a provider identity nor a repository link.
SCP detection excludes URLs with a scheme, because an HTTPS URL also has a
colon-separated form that can otherwise look like SCP.
`proposeIdentityForHost` proposes, among applicable identities,
the one whose account answers for the remote host, then the default identity,
then the System identity — the repository as it is. The add screen shows the
repository as it is signed today, its own local author included, and writes
nothing unless the person picked an identity themselves: adding a directory
never rewrites an author or binds an account on its own.

Applying an identity grants its own remote; every other remote follows it
through a grant the server derives on each read and transfer (`inherited: true`
on the binding read, never persisted or used as a mutation target): all of them for the System identity,
those on the identity's host and protocol for any other, so a fork answers
beside its upstream without being named twice and a remote added later is
covered too. Applying an identity removes grants an earlier identity saved on
other remotes so they follow the new one. An address the identity cannot
reach — another instance, a scheme its transport does not speak — keeps no
grant and is offered in the repository configuration with a choice of the
identities that can reach it; a remote's own grant wins over the derived one.
A new branch is pushed to the identity's remote unless someone picks another
in the publish dialog. System Git needs no
confirmation: it is what a repository uses until something else is chosen.
Git in a terminal or the agent's shell follows the same grants through the
repository's own `.git/config`, which the server writes; the UI records no
OpenCode restart for it. The same rule serves the add and clone screens
(`DirectoryExplorerDialog`), the Git panel (`IdentityDropdown` in `GitHeader`),
and the mobile Changes surface.

`getBoundSourceControlReadContexts` names the accounts a repository's change requests and issues are read with: its bound providers first, then the current account of any host its remotes point at (`useSourceControlAuthStore`), so an unbound repository on github.com keeps its PR chip and list. The binding owner asks the auth store for a host it has not read yet and republishes contexts when the accounts change.

`activeIdentityFor` decides which identity a repository is acting as, for the
panel and the mobile Changes surface alike: the repository's own author picks
it, a repository that names none is on the System identity, and an author no
identity carries is shown as itself. The Git panel button shows that identity's
icon and name, drawn from the committed binding read and the repository author,
never from an unsaved choice.
Managed HTTPS presentation comes only from the exact revision-pinned credential
projection in the binding read; account IDs, credential IDs, key paths and tokens
are never labels. Failed reads retain explicitly stale context, not an
authoritative empty binding. VS Code offers no identity switching; the webview
projects repository remotes as a ready System binding.

`RepositoryConfigurationDialog` in `SourceControlBindingSettings.tsx` is reached
from the identity menu and holds what an identity does not decide: the other
addresses it could not serve (`AdditionalRemoteGrants`) and checkout hydration
repair (`AuxiliaryBindingSettings` in `RepositoryBindingEditors.tsx`). There is no
separate reset: choosing the System identity removes the provider association,
the transport grant and the repository-local author. Its draft lifetime ends on
close or runtime/directory scope change; drafts and cancellation do not mutate,
and stale conflicts perform one fresh owner read without retrying the mutation.
Account and profile inventories remain in Git Settings.

`selectableIdentities` is the one place that decides what a repository may be
given: the System identity, always, plus stored identities that are complete.
The System identity is what OpenChamber read from the machine's own Git
configuration — it is stored nowhere, cannot be created or edited, and choosing
it means no override applies here, which is why the completeness rule does not
reach it. `identityDisplayName` names it from the product's own copy
(`gitView.identity.system`) rather than from the record, whose `name` carries
the discovered author as a fallback.

An identity is also not offered once the account it names is disconnected:
`identityAccountConnected` compares the identity's credential against the
accounts the auth store holds for that instance, and an instance that has not
been read yet answers "connected" rather than hiding everything. The identity
menu re-reads the accounts when it opens, the Git Settings row says why the
identity cannot be used, and nothing binds a repository to a credential that
is gone.

`accountUsableByIdentity` decides which listed accounts count. The server uses
a provider's CLI login for Git transport only where the descriptor says so
(`auth.cliTransport`: the gh CLI), and only while that login is usable there:
the account layer states it per account (`usable`), because one host can hold
several gh logins at once and each is a credential of its own. An account from a
server that does not state `usable` keeps the older rule and counts only while
it is current. The OAuth account and the CLI account of the same person are
separate options told apart by their source label. An identity that names a CLI
login the server does not call usable, or one disabled or signed out, is not
offered. `unavailableAccountReason` picks its Git Settings note: switch to the
CLI account in Integrations (`cliAccountInactive`) while no CLI account is
usable, else `accountGone`, since a CLI login in use as another person is not
fixed by switching. A CLI login of a provider without `cliTransport` (the glab
login) is never offered: Git transport reads only the credentials OpenChamber
stores. The account labels name the provider by its descriptor's `label`.

An identity is complete when it has a signature and a way to push:
`isCompleteIdentity` accepts `account` with an account, a managed SSH key,
anonymous HTTPS, or `system` (this machine's Git). The account is optional
except for the `account` transport, so identities for hosts OpenChamber has no
provider for (Bitbucket, a private server) work. The editor creates
nothing else and the server refuses anything else from a client.

Records written before identities carried a transport have none; they read as
`system` identities: choosing one writes the repository's author and leaves
Git to this machine's configuration. Git Settings marks an identity it cannot
use (`incomplete`, `accountGone`, `cliAccountInactive`) and says why.

Checkout repair first runs `checkout-hydration` against a user-selected ready parent fetch remote. The immutable public plan exposes bounded repository-relative submodule/LFS paths and redacted endpoints, never raw URLs, absolute paths, or credential references. Failed hydration stays visible through `GitOperationStatus`. The user selects one discovered endpoint, explicitly chooses System, anonymous HTTPS, managed HTTPS account, or managed SSH key, and saves or removes only that grant through the narrow CAS API. Retry plans a new inspection; it never reclones the retained repository. Missing `git-lfs` has a specific install-and-retry warning. Runtime and directory changes clear all repair drafts, and late mutation results reconcile through the captured binding owner scope.

## Unresolved Git operations

`git-operation-recovery.ts` owns the shared pending-operation guard. The bound
network helpers check writable storage and reserve the runtime/repository scope
before planning, persist the returned reference before execution, and check
durability again immediately before dispatch. A failed reference write may leave
an unexecuted server plan, but never starts its Git process. Planning itself does
not mutate the repository. No recovery path plans or executes an operation. This
includes checkout hydration: a restored reference is queried by ID and never
resumed automatically.

The optional push in Commit and switch carries its original server visit through
destination choice, planning, and the final pre-execute durability write. An
execute request already sent can finish on its server. Its recorded reference
remains available for read-only recovery if the old visit cannot settle it.

The versioned `sessionStorage` record contains at most 64 references. Each holds
the operation ID and kind, server runtime identity, repository ID, and SHA-256
digests of the client runtime key and immutable public target. New records also
hold a digest of the server's durable public target form. It contains no
endpoint URLs, directories, transport credentials or actors, output, error
messages, or result history. Clone uses a null repository ID, not a fabricated
repository or System transport. An unresolved clone conservatively blocks other
clones on that runtime; existing-repository guards use the real repository ID.
The second target digest uses the same public-safe form as durable server
recovery: it omits force-lease SHAs and strips SCP usernames while retaining
endpoint fingerprints, so a restarted operation still matches the marker that
guarded it. The original exact target digest remains authoritative while those
fields are present and keeps existing version-1 references readable.
For the same terminal-only recovery case, HTTP operation tracking accepts the
durable omission of a verified actor; runtime identity, operation ID, transport
mode and verification, endpoint fingerprints, refs, and all non-redacted target
fields must still match.
Anonymous clone/read transport and retained-checkout partial results keep their
existing contracts.

References survive panel unmount and page reload within the same browser tab.
New tabs and separate webview storage contexts are independent. Unavailable or
malformed session storage fails closed. Plain HTTP LAN clients do not need
SubtleCrypto: the recovery owner uses a local FIPS 180-4 SHA-256 fallback when
that API is absent. Native and fallback paths hash the same TextEncoder UTF-8
bytes and produce identical lowercase hex, so v1 references need no migration
and unknown markers remain matched rather than discarded.

These hashes are equality/storage-redaction fingerprints, not authentication,
encryption, a MAC, or tamper-proof storage. They keep literal runtime and Git URLs
out of the record; an unsalted hash does not promise secrecy against guessing.
Recovery independently compares the exact server runtime ID and platform,
repository ID, operation ID and kind, and immutable target fingerprint before
accepting GET or clearing a marker. Runtime adapters and the backend still own
authentication and authorization. The fallback is private to this owner and is
not used for credentials, pairing, signatures, or relay crypto. Existing cache
fingerprints use a different algorithm and cannot match persisted v1 hashes;
preserving SHA-256 avoids a dual-format migration that could strand old guards.

The owner never evicts unresolved references, including other runtimes' entries,
to make room. Capacity rejects new plans. Writes are synchronous, and removals
re-read storage after asynchronous target verification so an intervening write
cannot erase another operation.

`useGitOperationRecovery` resolves the current repository before matching saved
references. Hydration shows unavailable/reconciling state and blocks conflicting
actions. A saved marker is uncertainty, never evidence of a running process or
completed step. Only GET of the original ID can restore live status, with the
captured runtime identity and target checked before accepting it. Mount and
browser-online recovery coalesce overlapping reads; there is no polling timer.
Runtime changes reject late reconciliation and never send old IDs through the
new endpoint. Cancel requires a verified active snapshot on the captured scope.

Known terminal results remove the marker only after the removal is durable.
Removal failure leaves the blocker in place and exposes storage recovery.
`outcome-unknown`, failed reads, authentication failures, and `NOT_FOUND` after a
server restart retain the reference. The UI exposes the ID, Refresh, and external
repository/remote inspection guidance. It does not offer a forget-and-retry
waiver: nothing establishes an unknown transfer's outcome. Full terminal feedback and the local-commit notice remain
mounted-view state, not persisted history.

`git-operation-recovery.test.ts` covers storage failures, reload, capacity,
runtime isolation, unknown/missing outcomes, and anonymous clone references.
`useGitOperationRecovery.test.ts` covers actual React unmount/remount, read-only
hydration, scoped controls and durable guards. These tests do not prove behavior
after browser storage is explicitly cleared or a webview is replaced with a new
storage context.

## Provider registry

GitHub live summaries carry optional `isInMergeQueue`, `mergeQueueEntry` and `autoMergeRequest` fields through tracked-items and the branch-status store. `SourceBoardActions`, shared by the board, tracker and branch preview, reads its PR's tracked state with the reading account and shows the waiting state with Cancel. Existing surfaces retain ownership of visibility-scoped client interest; the actions add no declaration. Background user merge follows belong to the server and do not consume the client's 300-item interest budget. Cancel uses the merge mutation's optional `cancel` intent, sent only when the provider reported waiting-merge fields. Other hosts keep their existing merge controls.

`providers/` owns what the UI knows about each source-control provider. The
connected server describes its providers as plain data
(`SourceControlAPI.providers()`, `GET /api/source-control/providers`);
`descriptor.ts` parses that data, `registry.ts` holds it per runtime, and
`urlMatchers.ts`, `terminology.ts` and `components/sourceControl/ProviderIcon.tsx`
turn it into links, labels and marks. React code reads it through
`useSourceControlProvider(id)`, `useSourceControlProviders()` and
`useChangeRequestTerm(id)`; non-React code receives descriptors as a parameter
and never reads the store itself.

Invariants:

- Service-login metadata reuses the SDK's `sourceControlServiceLoginSchema` from `@openchamber/sdk/schemas`. The UI preserves the server's hint and ignores unknown keys; manifest normalization and strictness stay in the SDK manifest parser.
- `useSourceControlProvider` always returns a descriptor. An id the registry
  does not hold reads as `unknownProviderDescriptor(id)`: its id as the label,
  pull-request wording with `#`, the branch icon, no auth methods, no URL
  patterns and every feature off. It is cached per id, so selectors see one
  stable object, and such a provider still lists through the neutral
  `issuesList` / `changeRequestsList`.
- Provider ids match `^[a-z][a-z0-9-]{0,31}$` and share one namespace with the
  tracker registry: `linear`, `guest`, `link`, `external` and `repository` are
  refused. Tracked items and read-cache keys identify both families by provider;
  older Linear items carry only `provider: 'linear'`, without a kind to distinguish
  the families. One malformed or reserved descriptor is left out of a list and never
  fails the others; a repeated id keeps its first entry. A value a newer server
  may send reads as its closest known meaning: an unknown change-request term as
  `pullRequest`, an unknown CI term as `checks`, an unknown auth method is
  dropped, an unknown settings field kind as `unknown`, a missing feature as off.
- `reviewDismissal.ts` reads the dismissal capability a descriptor publishes.
  `reviewDismiss` names who may dismiss: `others` for a review the
  viewer did not write, `own` for withdrawing the viewer's own approval, absent
  for no dismissal control at all; `reviewUndismiss: true` adds restoring a
  dismissed review, which only the Gitea family does. `reviewSummary.ts` holds the
  review row every surface reads (`RepositoryReferenceReview`), carried by
  `RepositoryReferenceDetail.pull.reviews` and by `ChangeRequestContext.reviews`,
  the path a host without a reference detail sends them on.
  The change-review features (*Change-based review hosts* below) read a
  missing or unknown value as the behavior every older host has:
  `reviewModel: 'verdict'`, `revisions`, `submitRequirements` and
  `createByPush` off, `branchHeads` on. A bad value in one of them never
  drops the provider.
- `SourceControlProvider` is that open id, not a list of known providers.
  Persisted values that name a provider (the change-request status cache,
  comment drafts, message context parts, the remembered repository provider,
  identity accounts) are checked for id syntax only: a value written for a
  provider the server no longer serves still reads, and resolves through the
  fallback descriptor. One malformed entry is dropped, never its neighbours.
- No shared UI source names a provider: `providers/neutrality.test.ts` fails on
  any mention of `gitea` and on any string-literal comparison of a provider
  (`provider === 'x'`, or any value against a served id) outside its
  allowlist, where each entry gives its reason and must still match.
- A failed refresh never becomes an empty list. The registry keeps what it holds
  (`stale`) and reports `error` only when it holds nothing; `holdsList` says
  whether a list (remembered or answered) is held, and until it is, which
  providers are served is unknown, not none. `error` is retried by the
  registry itself after 2 s, doubling to at most a minute, until an answer or
  a runtime switch. An answered empty
  list, as VS Code gives, is authoritative; a server that lists providers none
  of which can be read fails the read in the web adapter instead of answering
  empty.
- The list is remembered per runtime in `localStorage`
  (`openchamber.sourceControlProviders.v1`, at most 16 runtimes, validated on
  read; a corrupt snapshot is ignored) and stands in until the server answers,
  so surfaces do not start generic and then flip. The registry refreshes next
  to `refreshSourceControlAuth` (`App.tsx`, `VSCodeApp.tsx`, `MobileApp.tsx`)
  and `resetForRuntimeSwitch(runtimeKey)` in `runtimeEndpointReset.ts` drops the
  previous runtime's list, shows the next runtime's remembered one, and rejects
  answers to requests started before the switch. `refresh` reads
  `getRuntimeKey()` itself and first switches to that runtime's remembered list
  when it differs from the held key: the store is created at import, before
  the runtime endpoint is initialized. A transient key (`isTransientRuntimeKey`:
  `url:default` outside VS Code, `mobile-disconnected`) is never a snapshot slot.
- The served set can change while the app runs: an extension whose service
  provides `source-control` adds a provider (`ext-<guestId>`, marked with
  `extension: { guestId, name, version }`) when it is approved, enabled or
  updated, and drops it when paused, removed or updated without the role. The
  server announces this as `openchamber:source-control-providers-changed`, a
  payload-free event; `hooks/useSourceControlProviderSync.ts` (mounted in
  `App.tsx` and `MobileApp.tsx`) answers it, and every `event-stream-ready`,
  with `refresh` and a forced auth-store `refreshAll`, because a change during
  a stream gap is never announced to this client. The auth store's instance
  list names only registered providers, so without that re-read a provider
  added mid-session would match no links and show no account status until a
  reload. The event never carries the list: the registry re-reads it, so
  the failure rules above hold. A `refresh` made while a read is out gets one
  more read after that read settles (shared by every such call), never the
  read on the wire: the server may have answered it before the change the
  caller refreshes for. The tracker registry follows the same rule. A malformed `extension` marker is dropped
  without dropping the provider, and nothing renders the marker yet. VS Code
  has no OpenChamber event stream and an empty provider list, so it never
  shows extension providers.
- On window focus, the hook rechecks registered service-login hosts that last
  reported disconnected. If a status read is already pending, focus requests
  one follow-up only when that read still reports disconnected. The auth store
  drops the follow-up if the read or runtime was superseded, or the host was
  removed. The pending read may have sampled the service before sign-in.
- A refresh that answers the list already held keeps the held `ordered` and
  `byId` objects (and the auth store keeps an unchanged `identities` array), so
  a reconnect or resume does not rebuild every sidebar row's link matcher.
- `parseRepositoryItemUrl` resolves a link in this order: a provider whose
  instance the host is known to be (a connected account's instance or the
  provider's default instance), or is an alias of (`instanceAliases`: the link
  then names that instance, so every read and every `context.instance ===
  target.instance` check goes to the instance), else the only provider whose pattern matches,
  else the first by `order`, so an unknown host with `/issues/N` or `/pull/N`
  keeps reading as GitHub-shaped. Patterns name `{owner}` or `{namespace+}`,
  `{repo}` and `{number}`, or `{project+}` (a whole project path, split on its
  last slash) and `{number}`; a pattern that does not name each once is ignored.
  `urls.discussion` patterns are read only while `features.discussions` is on,
  so a link reads as `kind: 'discussion'` only on a host that keeps them; a
  server from before discussions names neither, and both read as off.
- `urls.commit` (`{sha}` in place of `{number}`) and `urls.user` (`/{user}`)
  are where a host keeps commits and people. `repositoryLinks.ts` fills the
  first pattern of each kind to link `#12`, `@someone` and commit ids in item
  text, and reads commit pages back (`commitShaOfUrl`) so a click can open the
  commit locally. Both default to none: a server or extension that names
  neither gets no such links, never a guessed GitHub shape.
- Remotes are recognised on the instances a caller passes:
  `resolveSourceControlTarget`, `getBoundSourceControlReadContexts` and
  `repositoryLinkFromRemotes` take the connected instances plus each
  provider's default instance (`defaultSourceControlIdentities(descriptors)`);
  `identity.ts` names no default of its own. The repository binding owner reads
  the registry for them and republishes contexts when the provider list
  changes, since a list that lands after the accounts changes which remotes are
  a provider's. `repositoryLinkFromRemotes` takes the descriptors too: a
  provider without `repository.nestedNamespaces` names a project by
  owner/name only.
- `GITHUB_SOURCE_CONTROL_IDENTITY` (github.com) is kept for the github.com
  device flow and its legacy auth wire only; no other surface picks a provider
  by it.
- Links are read through one matcher per render
  (`repositoryUrlMatcher.ts`): `useRepositoryUrlMatcher()` memoizes the
  registry's descriptors with the auth store's connected instances, and
  `createRepositoryUrlMatcher` builds the same object for tests and non-React
  callers. Non-React code that reads links (`lib/linkedIssues.ts`,
  `components/references/listBackedReferences.ts`) takes it as a parameter. The
  matcher reads `www.` in front of a default instance's host as that instance.
  An extension may also name `urls.resolve`, a service path. Canonical instances
  keep native template priority; an existing alias uses the converter even when
  its path also matches a native template. A canonical template miss can use it
  too. `resolverFor` supplies deferred conversion through the ordinary guest
  service proxy. Only a composer paste invokes it; `match` and rendering
  remain synchronous. The converted URL is matched against the converting
  descriptor and its instance alone (a built-in provider with the same path on
  the same origin cannot claim it), must be a change request, and goes through
  the native reader.
- `useSourceControlDescriptorOf()` is the lookup for surfaces that name several
  providers in one render, and `useSourceControlProviderServing(id)` gates
  what only a served provider has (change-request diffs, walkthroughs): it is
  `unknown` until a list is held, and those surfaces wait on `unknown` as on
  loading. `useChangeRequestDiffServing(id)` narrows that to the diff: a
  served provider with `features.changeRequestPatch` off reads as
  `not-served`. A descriptor that does not name `changeRequestPatch` reads it
  as on, the one feature not read as off when unnamed: every server older than
  the field served the diff of every provider it listed. Text built outside React (message previews, chat display parts)
  takes the lookup as a parameter; React callers pass
  `useSourceControlDescriptorOf()` and keep it in their memo inputs, so wording
  first drawn with the generic fallback is redrawn when the list arrives.
  `readSourceControlProvider(id)` reads the registry as it is now, for text
  that is not redrawn (toasts, model-facing context text).
- `components/sourceControl/SourceControlAccountControl.tsx` is the connected
  account of a project's host (avatar and switcher), drawn from that host's
  descriptor; a project with no known host shows none.
- An identity's icon key is either a built-in mark (`branch`, `briefcase`, ...)
  or a provider id; the Git header, Git Settings and the identity editor draw a
  provider id with `ProviderIcon`, and the editor offers one mark per served
  provider. Stored keys `github` and `gitlab` therefore keep their marks.
- Settings draws one `SourceControlProviderCard` per served descriptor
  (`components/sections/DOCUMENTATION.md`, "Integrations: provider cards"):
  sign-in methods are the descriptor's `auth.methods` the instance reports
  available, instance input follows `instances` (format, loopback HTTP, port,
  reserved), the token link is `auth.token.createPath` on the instance, and an
  unknown settings field kind asks for an update. The github.com device flow is
  selected by `instances.legacyFlow`, never by id.
- `changeRequestCopy(key, term)` picks a message's wording by the provider's
  `ChangeRequestTerm`, never by provider id: `TERM_COPY` holds one table per
  term other than `pullRequest`, and every table words every message another
  one does (`changeRequestCopy.test.ts` checks the keys exist in English and
  take the same values).
- `ProviderIcon` draws a sprite icon the descriptor names, else the served path
  (path data only, checked by the schema, drawn as a `d` attribute), else the
  branch icon. `providerIconSrc` gives the same mark as a data URI for surfaces
  that mask an icon URL.

### Why a GitLab gap is built and not hidden

GitLab is held to full parity with GitHub, a maintainer decision: every surface
that works for a GitHub pull request works for a GitLab merge request, in
merge-request wording with `!` numbers. When a surface turns out to have no
GitLab path (a missing server route, an unread field), the fix is to build it,
not to hide the surface for GitLab.

### Why descriptors are fetched and not mirrored in the UI

Desktop and mobile connect to servers of other versions. A copy in the UI would
describe the UI's own release rather than the server's, and would have to name
every provider the server may serve. The snapshot covers first paint; only the
very first visit to a runtime shows generic labels until the answer lands.

### Why the registry retries a failed read itself

A first read that fails leaves nothing to show, and the app refreshes the
registry only on connect, a runtime switch or a resume. Left to them, a single
failed read made every gated surface read the provider as unserved for the
rest of the session. The registry owns the failure, so it owns the retry; the
shared snapshot, no-op check and wait live in `providers/runtimeList.ts`, used
by the tracker registry too.

### Why `ChangeRequestTerm` and settings field kinds are closed

Server-supplied text cannot be translated. The descriptor therefore names a
term (`pullRequest`, `mergeRequest` or `change`), a CI term (`checks` or `pipeline`, which
picks the English noun of model-facing context text) and field kinds (`instance-url`,
`personal-access-token`, `username`, `http-password`) that select whole translated sentences in the UI;
product names, prefixes, abbreviations and URLs are literal values that stay
untranslated in every locale. A kind this version does not know asks to update
the app instead of showing an untranslated form.

### Why the older-server fallback lives in the web adapter

A server that predates the providers route answers 404 and serves exactly
GitHub and GitLab. `packages/web/src/api/source-control-providers.ts` answers
with their built-in descriptors, kept identical to the server's, so
`packages/ui` never names a provider. The adapter is the one place that knows
which server versions exist, and it already names the github.com default host
of the repository-reference wire. The same adapter normalizes instances by the
descriptor's `instances.format`. Every provider's server module emits the
neutral DTOs, so the adapter has no provider branches for resources or auth.

## Change-based review hosts

A host that reviews changes patchset by patchset declares it through
descriptor features, never through its id, and the shared UI serves it from
those alone (`neutrality.test.ts` also fails on the first such host's name
anywhere under `packages/ui/src`).

- `terminology.changeRequest: 'change'` words every change-request message
  through `changeRequestCopy` and the term-suffixed key families.
- `features.reviewModel`: `reviewLabelsOf(descriptor, context)`
  (`reviewLabels.ts`) is what the board reviews on. A verdict host gets one
  fixed approval label (`APPROVAL_LABEL`), so `SourceBoardReply` keeps its two buttons and
  sends `{ verdict, body }`; a votes host gets the labels its change's context
  names (`voteLabels`), drawn by `SourceBoardVotes` with the values this
  account may cast, and sends `{ votes, body }`. Votes go on the latest
  revision only.
- `features.revisions`: the context lists the change's revisions, the
  preview offers a picker when there is more than one, and the detail of an
  older one is read with `revision` (`useRepositoryReferenceDetail`), cached
  apart from the latest.
- `reviewerStates` on the context names everyone asked to review and everyone
  who answered, one entry per person; a host that does not say leaves it out, so
  the preview falls back to the requested `reviewers`. A requested reviewer
  missing from `reviewerStates` still shows, without a state. The client skips
  an entry it cannot read (a state a newer server added, a malformed user)
  instead of failing the read, so that person falls back to the roster too.
- `features.submitRequirements`: submit (`MergeMethod` `submit`, alone) waits
  for the context's requirements and stays disabled while one is unmet
  (`sourceBoard/mergeChoice.ts`). Methods this version has no words for are
  dropped (`isKnownMergeMethod`), and submit is never remembered as the merge
  method (`mergeMethodPreference.ts`).
- `features.createByPush`: the Git panel creates a change by pushing for
  review (`runBoundReviewPush`, a `push` operation with a `review` intent to
  `refs/for/<target>` on the provider association's primary remote) and
  uploads a new patchset while the status's `localRevision.uploadedAs` is
  null. The status may also carry the change's chain (`stack`).
- `features.issueEdit` / `features.changeRequestEdit`: the preview offers a
  pencil that replaces an issue's or a change request's title and
  description (`issueUpdate`, `changeRequestUpdate`); a discussion edits under
  `features.discussions`. A host without the flag, a linked item, a detail that
  says `viewerCanUpdate: false`, and a list body cut at 20 000 characters with
  no whole one in the detail all show no pencil.
- `features.branchHeads: false`: the head is a revision's ref, not a branch,
  so nothing offers to stack on it or shows it as a branch, and a worktree
  made from a change gets the branch `change-<number>`, the name the server
  gives it.
- `repository.pathStyle: 'path'`: a project is any path, top-level ones
  included. Selectors keep `{ owner, name }` with an empty owner for a
  top-level project; `projectPath.ts` joins (`owner ? owner/name : name`) and
  splits (on the last slash) the path, and URL patterns name it as one
  `{project+}` token. Keys and labels use the joined path, so every other
  provider's keys stay byte-identical (`projectPath.test.ts`). The web
  adapter refuses an empty owner from a provider whose descriptor says it is
  not path-style, and lets one through from a provider whose descriptor it has
  not read yet, for the server to validate. A one-segment remote path links
  only for a path-style provider.
- Settings field kinds `username` and `http-password`: the card asks for both
  and sends the username with the token (`authSetToken(…, { username })`).

### Why the verdict hosts' review goes through a fixed label

One label model for both kinds of host would have changed the buttons, the
wire and the stored digests of every existing host. The fixed approval
label keeps the verdict branch exactly as it was, and votes stay a branch of
their own that only a votes host reaches.

### Why votes go on the latest revision only

Review hosts refuse votes on an older patchset, and a vote meant for what the
person is reading would land on a revision they did not read. The reply shows
why it offers no votes while an older one is picked.

### Why a push for review never falls back to Publish

Pushing to `refs/heads/*` on a review host creates a branch that bypasses
review. The change flow goes only through the review push, which the server
plans only on a change host's primary remote.

### Why only the checked-out commit gets a Change-Id here

Amending the tip rewrites one commit and leaves its parents alone. An older
commit without one needs a rebase the person should drive, so the push is held
back and the message points at the host's commit-msg hook.

## Tests

`repository-binding.test.ts` covers deferred failure, successful empty, a read
waiting for a worktree checkout, concurrent
demand, mutation overlays, aliases, scope invalidation, conflict reconciliation
and retention. The 100-consumer regression permits one initial request and no
additional requests or notifications for 10,000 warm snapshot reads.
`applyIdentity.test.ts` covers the provider/transport/author writes an identity
produces, that grants an earlier identity saved on other remotes are removed so
they follow the new one, and instance and scheme applicability;
`identity.test.ts` covers remote traits, host proposal, account options and
the gh CLI account rules. Account cases in
`sourceControlOAuthPolling.test.tsx` cover localized retry and runtime switching.
These tests do not validate a packaged runtime, real credentials or browser paint.

`SourceControlBindingSettings.test.tsx` covers the repository dialog's all-locale copy.

`providers/descriptor.test.ts` covers id syntax and reserved ids, per-descriptor
failure, forward-compatible values (the change-review features included), a
change host's descriptor and the fallback; `providers/registry.test.ts`
covers snapshot hydration, a corrupt snapshot, failure keeping the held list,
shared requests and a runtime switch rejecting a late answer;
`providers/urlMatchers.test.ts` covers github.com, GitHub Enterprise, nested
GitLab namespaces, a provider the UI has no code for, known-instance precedence
and the ambiguous case. The web adapter's 404 fallback and format-driven
normalization are covered in `packages/web/src/api/source-control-providers.test.ts`.
