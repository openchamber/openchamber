# Git network operations

`ocgitnet` owns clone and existing-checkout transfer plans, their durable state,
credential destination checks and local follow-up commands. The server
owns authentication, source-control bindings, contributor provenance,
secret storage, audit, process supervision and HTTP. Link `ocgitnet` and
`ocrepo` with `allow_ffi: true`, include `ocknowledge` and `ocrepo/native.c`
with thread-enabled libgit2, and provide `ocrepo.Native` and `std.os.Libc`.
The journal uses `ocdirlock` for directory locks and atomic publication.

## Plan, execute and observe

* Clone can start outside a repository. Scope its journal to the pinned
  root, keeping the destination path and selected credential reference
  only in memory. Resolve credentials again at execution. Once `checked-out`
  is durable, failed setup leaves a partial checkout. Reopening its result
  must not replay the clone or remove files.
* Sync validates the fetch and push grants separately. Persist the pull
  and the public push target as one operation. Read the integrated commit
  from the checkout transaction before releasing its private tip. Hydrate
  before publication, then verify the branch still points to that commit.
  A failed hydration leaves the integrated tree in place and skips push.

* Authenticate the owner and resolve the trusted canonical root and Git
  admin paths before binding `ocrepo.Checkout`. Check the request against
  the authorized live binding, including the direction-specific effective
  endpoint, transport revision and credential reference. Supply `Authority`
  from that lookup. `Target` is public and persisted. Never put tokens,
  internal paths or unredacted input in it. The source OID for push and the
  checked-out destination OID for pull come from verified refs. For deletion
  determine the default branch independently and refuse an unknown default.
  Remote-scope fetch requires the exact standard heads-to-tracking mapping
  with the approved `force` bit. Recompute the same facts before each effect.
* Use `issue(id, authority, body, now)` for POST contributor destinations.
  Keep the resulting selection in a private owner/worktree map for at most
  15 minutes. Return its `snapshot()`. For POST network operations use
  `admit(id, authority, body, now, mut selection)` and atomically consume
  the selection from that map. `plan` is for trusted internal calls without
  contributor publication. Use fresh opaque random IDs and Unix milliseconds.
  Persist the plan and audit before replying with `snapshot().body` and 201.
* Pass the single owner-scoped slot to `apply(mut slot, action, id, body,
  live, now)`. `.Get` observes, `.Execute` admits once and `.Cancel`
  revokes the lease. Supply `{}` for an absent body. A returned `.Transfer`
  means admission only. Join duplicate executions to the original result.
  Return the settled snapshot to the execute caller. A running cancellation
  returns `.Stop` once. Interrupt the attached process group, wait for exit
  and reconcile before settling or releasing its write ticket.
* Serialize state changes per operation. Serialize Git effects with the
  `common_dir` mutex and `ocrepo.Writes` on `git_dir`. Keep cancellation
  accessible during I/O. Call `finish(ticket)` after effect cleanup and
  persistence. A status read with `afterIndexWrites=1` must wait for
  `visible(barrier)` on the same queue.

## Storage and recovery

Use a private 0700 directory on a local filesystem per owner and runtime.
Keep the directory stable, exclude its contents from static serving, and
fence the previous server before `restart(root, runtime, id)`. Call
`op.save(root)` after each transition **before** dispatching any resulting
effect or acknowledging it. This includes `command()` and `integration()`.
The writer holds a directory lock, compares the previous checkpoint and
syncs the new 0600 file and directory. `.pending` names belong to this
writer. A stale copy, invalid record or failed write blocks dispatch.
On failure after a process started, stop it and check the actual refs.
When the disk outcome is uncertain, fence the writer and recover from disk.

The host inventories `*.json`, bounds admission and may prune only records
whose `evictable()` is true. Recovering a plan cancels it. A running record
becomes `outcome-unknown`, even across further restarts. `observed` compares
the current remote tip against the persisted publication, or checks verified
absence for deletion. Pass `.None` for a failed read and `.Some("")` only
for confirmed absence. An observed match cannot identify the writer. Never
automatically retry, evict or convert an unknown outcome to success. The
native per-operation journal is separate from the web JSON registry.

## Transport

Validate the endpoint and configured protocols through server policy.
The host must reject URL rewrites, untrusted includes, helpers, proxy,
headers, executable transport overrides, recursive transfers and lazy
fetches. Use a sanitized environment and argv with a trusted Git executable,
no shell, no prompts, no hooks, no tracing and a bounded deadline. Isolate
system, managed and anonymous credentials. The command builder accepts
canonical HTTPS and SSH, `git@host:path`, and explicit IPv4 loopback HTTP
for approved fixtures. Encoded paths and unsupported address forms fail
closed. Check the symbolic HEAD, exact refs, checkout trust and binding
again before local effects. Never log argv or raw stderr.

1. Mark `validated`. For managed HTTPS use `lease` with a fresh random
   256-bit base64url nonce. Host the private POST helper on loopback,
   restrict it to `get`, enforce a 64 KiB limit and `no-store`. `consume`
   requires the live authority, exact query and nonce. It returns a
   credential reference once within 120 seconds. Resolve it in memory only.
   `permits` alone is not authorization. Revoke external grants on completion
   or cancellation. Mark `authenticated` for managed credentials.
2. `command(live)` gives a single transfer argv, including the source OID
   and any explicit force lease. `.None` forbids a launch. Save before
   starting. On success mark `transferred` and revoke transport access
   before local integration. For pull resolve the temporary
   `refs/openchamber/network/<id>` to `fetched` and recheck HEAD. Run
   `integration(live, fetched)` commands in order, stopping on failure.
   Mark `updated-local-repository` after rebase or upstream setup. Always
   attempt pull `cleanup(fetched)` with the observed OID under the same lock.
3. Call `settle` with verified results. `.Rejected` is a confirmed conflict,
   `.NonFastForward` is an ordinary push rejection without a force lease,
   `.RebaseAborted` is a conflicting in-memory pull with an unchanged worktree,
   `.Partial` records successful publication with failed local setup,
   `.Failed` requires a known failure, `.Lost` covers ambiguous delivery.
   A cancelled publication after launch stays unknown. Save the outcome
   before replying, updating audit or notifying readers.

## Other routes

`auxiliary(ctx, route, body, run)` rejects the four legacy transfer routes,
protects origin removal, computes local branch push counts and handles
refresh, credential and destination requests. `Request.Local` returns
stdout on success. `Refresh` must go through a fresh bound fetch plan for
`refs/heads/<branch>` to `refs/remotes/<remote>/<branch>`. The host joins
in-flight refreshes and applies the web cooldown by common directory and
branch. Return the serialized `{updated,oid}` result. `Context.candidates`
must contain only ready managed bindings with both live fingerprints and
verified provider classifications. Set `provenance` to `.None` on read
failure. `Ssh` calls the trusted inventory, discovery or confirmed import
service and returns its public JSON. For repository credentials authenticate
the same-machine bearer before dispatch, pass the single unambiguous grant,
and set `system_allowed` only on confirmed system fallback. `Resolve` returns
private helper JSON. Never cache or log either credential route.

The module covers fetch, pull, push, checkout hydration and remote-branch
deletion for existing checkouts. A manual hydration request names a parent
remote but no transport mode or refs. The host pins HEAD and the discovered
requirements at planning and checks them again at execution. Only the host
may download children, each with a separate endpoint grant. The public
record retains relative paths and stable errors. An incomplete download
fails a manual attempt but leaves an integrated pull `partial`.
Cancelling a child after integration retains the updated commit and completed
steps. The host stops the matching download process group, discards private
staging and records `cancelled` in both the operation and the auxiliary
audit record. Each download records its own endpoint fingerprint and
transport reference, never its URL, checkout path, key path or process output.

Clone, composite sync, review-specific refs, LFS transfers,
provider calls, actual SSH key discovery/import and listener lifetimes
require separate host capabilities. Do not route these through a plain push
or fetch.
